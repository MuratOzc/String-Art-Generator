//! Greedy string-art solver.
//!
//! The photo becomes a square grid of target darkness values (0 = white,
//! 1 = black). Each step looks at every nail reachable from the current one,
//! scores the straight string to it by how much it would reduce the error
//! between the target and the thread laid so far, and lays the best one.
//!
//! The model:
//! - Strings are rasterised with anti-aliasing: each sample is split across
//!   the two nearest pixels on the minor axis, so a thin thread is partial
//!   cover of a pixel.
//! - Thread is opaque, so overlapping strings saturate toward black: a string
//!   covering `a` of a pixel that is `d` dark makes it `d + (1 − d)·a` dark.
//!   (Adding darkness linearly instead makes the solver think dark areas are
//!   finished far too early.)
//! - Error is squared, but a pixel already darker than the target counts at
//!   `over` (< 1) of the weight, so strings may cross light areas a little to
//!   build up dark ones.
//! - Candidates are ranked by a one-read-per-pixel estimate and the few best
//!   are scored exactly (see [`Solver::choose`]).
//!
//! The crate is built as a dependency-free `cdylib` for `wasm32-unknown-unknown`
//! and exposes a tiny C ABI (see the bottom of this file), so the browser can
//! load it with plain `WebAssembly.instantiate`: no bindgen, no glue code.

/// Weight of the squared error where the thread is darker than the target.
pub const DEFAULT_OVER: f32 = 0.3;

pub struct Solver {
    res: usize,
    /// Row length of the grids: one spare column (and one spare row) so the
    /// anti-aliasing neighbour of an edge pixel is always a valid index.
    stride: usize,
    /// Per pixel: target − darkness, i.e. how much darker it should still
    /// get (negative = too dark).
    want: Vec<f32>,
    /// Per pixel: 1 − darkness, the uncovered share left.
    open: Vec<f32>,
    /// Per pixel: how much its error counts (1 = normal). Lets faces, eyes
    /// and mouths pull more strings than background.
    importance: Vec<f32>,
    /// Per pixel: weighted error reduction if a string covered it fully (w = 1).
    /// Thread covers only a small share of a pixel, so a string's effect is
    /// almost exactly proportional to w, and Σ w·unit ranks candidates with
    /// one read per pixel. The finalists are then scored exactly.
    unit: Vec<f32>,
    nails: Vec<(f32, f32)>,
    /// Bitmask of the board edges each nail sits on (square boards).
    /// Two nails sharing an edge would make a string lying flat along the
    /// frame, so such pairs are never chosen. Round boards use 0.
    edges: Vec<u8>,
    min_skip: usize,
    /// Share of a pixel one string covers when it passes fully through it.
    weight: f32,
    over: f32,
    used: Vec<u64>,
    current: usize,
}

/// How many of the best approximate candidates are re-scored exactly.
const FINALISTS: usize = 8;

impl Solver {
    #[allow(clippy::too_many_arguments)]
    pub fn new(
        res: usize,
        target: &[f32],
        importance: Option<&[f32]>,
        nails: &[(f32, f32)],
        edges: &[u8],
        min_skip: usize,
        weight: f32,
        over: f32,
        start: usize,
    ) -> Solver {
        assert_eq!(target.len(), res * res, "target must be res*res");
        assert_eq!(nails.len(), edges.len(), "one edge mask per nail");
        let n = nails.len();
        let stride = res + 1;
        // Padding pixels want nothing and are uncovered.
        let len = stride * (res + 1) + 1;
        let mut want = vec![0.0f32; len];
        for y in 0..res {
            want[y * stride..y * stride + res].copy_from_slice(&target[y * res..(y + 1) * res]);
        }
        let open = vec![1.0f32; len];
        // Padding pixels count normally.
        let mut imp = vec![1.0f32; len];
        if let Some(m) = importance {
            assert_eq!(m.len(), res * res, "importance must be res*res");
            for y in 0..res {
                imp[y * stride..y * stride + res].copy_from_slice(&m[y * res..(y + 1) * res]);
            }
        }
        let unit = want.iter().zip(&imp).map(|(&x, &k)| k * (err(x, over) - err(x - weight, over))).collect();
        Solver {
            res,
            stride,
            want,
            open,
            importance: imp,
            unit,
            nails: nails.to_vec(),
            edges: edges.to_vec(),
            min_skip,
            weight,
            over,
            used: vec![0; (n * n + 63) / 64],
            current: start.min(n.saturating_sub(1)),
        }
    }

    fn pair_bit(&self, a: usize, b: usize) -> usize {
        let (lo, hi) = if a < b { (a, b) } else { (b, a) };
        lo * self.nails.len() + hi
    }

    fn is_used(&self, a: usize, b: usize) -> bool {
        let bit = self.pair_bit(a, b);
        self.used[bit / 64] & (1 << (bit % 64)) != 0
    }

    fn mark_used(&mut self, a: usize, b: usize) {
        let bit = self.pair_bit(a, b);
        self.used[bit / 64] |= 1 << (bit % 64);
    }

    /// Whether the pair (a, b) may be strung at all.
    pub fn allowed(&self, a: usize, b: usize) -> bool {
        let n = self.nails.len();
        let d = a.abs_diff(b);
        let ring = d.min(n - d);
        ring >= self.min_skip.max(1) && self.edges[a] & self.edges[b] == 0 && !self.is_used(a, b)
    }

    /// Visit every pixel the segment a→b covers, with its coverage weight.
    ///
    /// Walks one pixel at a time along the major axis; each sample is split
    /// between the two pixels straddling it on the minor axis. Nails lie
    /// inside the grid, so the walk never leaves it; the minor-axis neighbour
    /// can step one past the last row/column, which the padding absorbs.
    #[inline(always)]
    fn trace(&self, a: usize, b: usize, mut visit: impl FnMut(usize, f32)) {
        let (x0, y0) = self.nails[a];
        let (x1, y1) = self.nails[b];
        let (dx, dy) = (x1 - x0, y1 - y0);
        let stride = self.stride;
        // Major axis step (in index space) and minor axis step.
        let (p0, p1, q0, dp_idx, minor_idx, dq) = if dy.abs() > dx.abs() {
            (y0, y1, x0, if dy > 0.0 { stride as isize } else { -(stride as isize) }, 1usize, dx / dy.abs())
        } else {
            (x0, x1, y0, if dx > 0.0 { 1 } else { -1 }, stride, dy / dx.abs())
        };
        let steep = minor_idx == 1;
        let pi = (p0 + 0.5) as usize; // round (p0 >= 0)
        let steps = pi.abs_diff((p1 + 0.5) as usize);
        let mut q = q0;
        // Index of (major = pi, minor = 0).
        let mut base = (if steep { pi * stride } else { pi }) as isize;
        for _ in 0..=steps {
            // Rounding the major axis can nudge q a hair outside [0, res-1].
            let qc = q.max(0.0);
            let qi = qc as usize; // floor
            let f = qc - qi as f32;
            let i0 = base as usize + qi * minor_idx;
            visit(i0, 1.0 - f);
            visit(i0 + minor_idx, f);
            base += dp_idx;
            q += dq;
        }
    }

    /// How much laying a→b would reduce the error, exactly. A pixel wanting
    /// x more darkness that receives δ = k·w·open goes from E(x) to E(x − δ);
    /// see [`err`].
    pub fn score(&self, a: usize, b: usize) -> f32 {
        let (k, over, want, open, imp) = (self.weight, self.over, &self.want, &self.open, &self.importance);
        let mut gain = 0.0f32;
        self.trace(a, b, |i, w| {
            let x = want[i];
            gain += imp[i] * (err(x, over) - err(x - k * w * open[i], over));
        });
        gain
    }

    /// Fast estimate of [`score`](Self::score): Σ w·unit.
    fn estimate(&self, a: usize, b: usize) -> f32 {
        let unit = &self.unit;
        let mut gain = 0.0f32;
        self.trace(a, b, |i, w| gain += w * unit[i]);
        gain
    }

    /// Lay a string a→b: darken the pixels it covers and remember the pair.
    pub fn lay(&mut self, a: usize, b: usize) {
        let (k, over) = (self.weight, self.over);
        let mut hits: Vec<(usize, f32)> = Vec::with_capacity(self.res * 3);
        self.trace(a, b, |i, w| hits.push((i, w)));
        for (i, w) in hits {
            // Saturating: the string covers k·w of what is still uncovered.
            let d = k * w * self.open[i];
            let x = self.want[i] - d;
            let o = self.open[i] - d;
            self.want[i] = x;
            self.open[i] = o;
            self.unit[i] = self.importance[i] * (err(x, over) - err(x - k * o, over));
        }
        self.mark_used(a, b);
        self.current = b;
    }

    /// Re-apply an existing sequence (to continue solving from it).
    pub fn replay(&mut self, seq: &[u16]) {
        if let Some(&first) = seq.first() {
            self.current = first as usize;
        }
        for w in seq.windows(2) {
            self.lay(w[0] as usize, w[1] as usize);
        }
    }

    /// The string [`step`](Self::step) would lay next: rank every allowed
    /// nail by the fast estimate, score the best few exactly, take the winner.
    /// `None` once no string would reduce the error.
    pub fn choose(&self) -> Option<usize> {
        let a = self.current;
        // Top candidates by estimate, best first.
        let mut top = [(f32::MIN, usize::MAX); FINALISTS];
        for b in 0..self.nails.len() {
            if !self.allowed(a, b) {
                continue;
            }
            let e = self.estimate(a, b);
            if e > top[FINALISTS - 1].0 {
                let mut j = FINALISTS - 1;
                while j > 0 && top[j - 1].0 < e {
                    top[j] = top[j - 1];
                    j -= 1;
                }
                top[j] = (e, b);
            }
        }
        let mut best = None;
        let mut best_score = 0.0f32;
        for &(_, b) in top.iter().filter(|(_, b)| *b != usize::MAX) {
            let s = self.score(a, b);
            if s > best_score {
                best_score = s;
                best = Some(b);
            }
        }
        best
    }

    /// Pick and lay the next string.
    pub fn step(&mut self) -> Option<usize> {
        let b = self.choose()?;
        self.lay(self.current, b);
        Some(b)
    }

    pub fn current(&self) -> usize {
        self.current
    }

    /// Thread darkness of a pixel (0 = untouched, → 1 = fully covered).
    pub fn darkness(&self, x: usize, y: usize) -> f32 {
        1.0 - self.open[y * self.stride + x]
    }
}

/// Squared error of a pixel that wants `v` more darkness: v² when it is
/// still too light, `over`·v² when it is already too dark. Written as a
/// select rather than a branch, because which way it goes is unpredictable.
#[inline(always)]
fn err(v: f32, over: f32) -> f32 {
    let k = if v < 0.0 { over } else { 1.0 };
    k * v * v
}

// ---------------------------------------------------------------------------
// C ABI for WebAssembly. All pointers refer to the module's linear memory;
// the host allocates input buffers with `sa_alloc` and frees them with
// `sa_free`.

/// Allocate `len` bytes (8-byte aligned).
#[no_mangle]
pub extern "C" fn sa_alloc(len: usize) -> *mut u8 {
    let mut buf: Vec<u64> = Vec::with_capacity(len.div_ceil(8));
    let ptr = buf.as_mut_ptr() as *mut u8;
    std::mem::forget(buf);
    ptr
}

/// Free a buffer from `sa_alloc`. `len` must match the allocation.
///
/// # Safety
/// `ptr` must come from `sa_alloc(len)` and not be freed twice.
#[no_mangle]
pub unsafe extern "C" fn sa_free(ptr: *mut u8, len: usize) {
    drop(Vec::from_raw_parts(ptr as *mut u64, 0, len.div_ceil(8)));
}

/// Create a solver. `target` holds res*res f32 darkness values,
/// `importance` res*res f32 weights (or null for all 1), `nails` n (x, y)
/// f32 pairs in pixel space, `edges` n u8 masks.
///
/// # Safety
/// Pointers must reference buffers of the stated sizes.
#[no_mangle]
pub unsafe extern "C" fn sa_new(
    res: usize,
    target: *const f32,
    importance: *const f32,
    nails: *const f32,
    edges: *const u8,
    n: usize,
    min_skip: usize,
    weight: f32,
    over: f32,
    start: usize,
) -> *mut Solver {
    let target = std::slice::from_raw_parts(target, res * res);
    let importance = (!importance.is_null()).then(|| std::slice::from_raw_parts(importance, res * res));
    let flat = std::slice::from_raw_parts(nails, n * 2);
    let nails: Vec<(f32, f32)> = flat.chunks_exact(2).map(|c| (c[0], c[1])).collect();
    let edges = std::slice::from_raw_parts(edges, n);
    Box::into_raw(Box::new(Solver::new(res, target, importance, &nails, edges, min_skip, weight, over, start)))
}

/// # Safety
/// `s` must come from `sa_new`; it is invalid afterwards.
#[no_mangle]
pub unsafe extern "C" fn sa_drop(s: *mut Solver) {
    drop(Box::from_raw(s));
}

/// # Safety
/// `s` from `sa_new`; `seq` references `len` u16 values.
#[no_mangle]
pub unsafe extern "C" fn sa_replay(s: *mut Solver, seq: *const u16, len: usize) {
    (*s).replay(std::slice::from_raw_parts(seq, len));
}

/// Run up to `max` steps, writing chosen nails to `out`. Returns how many
/// were written; fewer than `max` means the image is done.
///
/// # Safety
/// `s` from `sa_new`; `out` has room for `max` u16 values.
#[no_mangle]
pub unsafe extern "C" fn sa_step(s: *mut Solver, max: usize, out: *mut u16) -> usize {
    let out = std::slice::from_raw_parts_mut(out, max);
    for (k, slot) in out.iter_mut().enumerate() {
        match (*s).step() {
            Some(b) => *slot = b as u16,
            None => return k,
        }
    }
    max
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ring(n: usize, res: usize) -> Vec<(f32, f32)> {
        let c = (res as f32 - 1.0) / 2.0;
        (0..n)
            .map(|i| {
                let a = i as f32 / n as f32 * std::f32::consts::TAU;
                (c + c * a.cos(), c + c * a.sin())
            })
            .collect()
    }

    fn solver(res: usize, target: &[f32], nails: &[(f32, f32)], min_skip: usize, weight: f32, over: f32) -> Solver {
        Solver::new(res, target, None, nails, &vec![0; nails.len()], min_skip, weight, over, 0)
    }

    #[test]
    fn trace_weights_sum_to_length() {
        let res = 101;
        let s = solver(res, &vec![0.0; res * res], &[(0.0, 0.0), (100.0, 30.0)], 1, 1.0, 1.0);
        let mut total = 0.0;
        s.trace(0, 1, |_, w| total += w);
        assert!((total - 101.0).abs() < 1e-3, "got {total}");
    }

    #[test]
    fn picks_the_dark_line() {
        // A dark horizontal band through the middle: nail 0 (right) must go to
        // the nail directly opposite (left).
        let res = 64;
        let mut t = vec![0.0f32; res * res];
        for x in 0..res {
            for y in 30..34 {
                t[y * res + x] = 1.0;
            }
        }
        let mut s = solver(res, &t, &ring(16, res), 2, 0.5, DEFAULT_OVER);
        assert_eq!(s.step(), Some(8));
    }

    #[test]
    fn score_matches_error_reduction() {
        // The branchy closed form must equal E(before) − E(after), measured
        // directly by laying the string.
        let res = 48;
        let t: Vec<f32> = (0..res * res).map(|i| ((i * 7919) % 101) as f32 / 100.0).collect();
        let nails = ring(20, res);
        let mut s = solver(res, &t, &nails, 3, 0.6, 0.3);
        for _ in 0..15 {
            s.step();
        }
        let err = |s: &Solver| -> f64 {
            s.want.iter().map(|&x| if x >= 0.0 { (x * x) as f64 } else { (0.3 * x * x) as f64 }).sum()
        };
        let a = s.current();
        let b = (0..20).find(|&b| s.allowed(a, b)).unwrap();
        let predicted = s.score(a, b) as f64;
        let before = err(&s);
        s.lay(a, b);
        let actual = before - err(&s);
        assert!((predicted - actual).abs() < 1e-3 * actual.abs().max(1.0), "{predicted} vs {actual}");
    }

    #[test]
    fn overlapping_strings_saturate_below_black() {
        let res = 40;
        let nails = ring(20, res);
        let mut s = solver(res, &vec![1.0; res * res], &nails, 1, 0.9, DEFAULT_OVER);
        for a in 0..20 {
            for b in 0..20 {
                if a != b {
                    s.lay(a, b);
                }
            }
        }
        for y in 0..res {
            for x in 0..res {
                assert!(s.darkness(x, y) <= 1.0 + 1e-6);
            }
        }
        // The centre is crossed many times: nearly black, but not past it.
        assert!(s.darkness(res / 2, res / 2) > 0.95);
    }

    #[test]
    fn softer_over_penalty_lays_more_strings() {
        let res = 64;
        let nails = ring(24, res);
        let count = |over: f32| {
            let mut s = solver(res, &vec![0.2; res * res], &nails, 3, 0.5, over);
            std::iter::from_fn(|| s.step()).take(500).count()
        };
        assert!(count(0.2) > count(1.0));
    }

    #[test]
    fn never_repeats_a_pair_or_breaks_skip() {
        let res = 64;
        let nails = ring(24, res);
        let mut s = solver(res, &vec![1.0; res * res], &nails, 3, 0.05, DEFAULT_OVER);
        let mut seq = vec![0usize];
        while let Some(b) = s.step() {
            seq.push(b);
            if seq.len() > 400 {
                break;
            }
        }
        let mut seen = std::collections::HashSet::new();
        for w in seq.windows(2) {
            let d = w[0].abs_diff(w[1]);
            assert!(d.min(24 - d) >= 3);
            assert!(seen.insert((w[0].min(w[1]), w[0].max(w[1]))), "pair repeated");
        }
    }

    #[test]
    fn edge_and_corner_nails_stay_in_bounds() {
        // Square frame with nails exactly on the edges and corners, every
        // pair traced and laid: any out-of-range index would panic.
        let res = 50;
        let m = (res - 1) as f32;
        let mut nails = Vec::new();
        for i in 0..40 {
            let t = i as f32 / 10.0;
            let (side, f) = (t as usize, t.fract());
            nails.push(match side {
                0 => (f * m, 0.0),
                1 => (m, f * m),
                2 => (m - f * m, m),
                _ => (0.0, m - f * m),
            });
        }
        // Same-edge pairs allowed here (edge masks 0), to hit flat lines.
        let mut s = solver(res, &vec![1.0; res * res], &nails, 1, 0.01, DEFAULT_OVER);
        for a in 0..40 {
            for b in 0..40 {
                if a != b {
                    s.score(a, b);
                    s.lay(a, b);
                }
            }
        }
    }

    #[test]
    fn stops_when_image_is_white() {
        let res = 32;
        let mut s = solver(res, &vec![0.0; res * res], &ring(12, res), 2, 0.5, DEFAULT_OVER);
        assert_eq!(s.step(), None);
    }

    #[test]
    fn same_edge_pairs_are_forbidden() {
        let res = 32;
        let nails = [(0.0, 0.0), (15.0, 0.0), (31.0, 0.0), (31.0, 31.0)];
        let edges = [0b0001, 0b0001, 0b0011, 0b0010];
        let s = Solver::new(res, &vec![1.0; res * res], None, &nails, &edges, 1, 0.5, DEFAULT_OVER, 0);
        assert!(!s.allowed(0, 1));
        assert!(!s.allowed(1, 2));
        assert!(s.allowed(0, 3));
    }
    #[test]
    fn finalists_find_the_exact_best_string() {
        // Brute force: compare each pick with the exactly best string.
        let res = 80;
        let t: Vec<f32> = (0..res * res)
            .map(|i| {
                let (x, y) = ((i % res) as f32 / res as f32, (i / res) as f32 / res as f32);
                (0.5 + 0.5 * (7.0 * x).sin() * (5.0 * y).cos()).clamp(0.0, 1.0)
            })
            .collect();
        let nails = ring(60, res);
        let mut s = solver(res, &t, &nails, 5, 0.12, DEFAULT_OVER);
        let (mut exact, mut close, mut steps) = (0, 0, 0);
        for _ in 0..150 {
            let a = s.current();
            let best = (0..60).filter(|&b| s.allowed(a, b)).map(|b| s.score(a, b)).fold(f32::MIN, f32::max);
            let Some(b) = s.choose() else { break };
            let got = s.score(a, b);
            steps += 1;
            exact += (got == best) as usize;
            close += (got >= 0.99 * best) as usize;
            s.lay(a, b);
        }
        assert!(steps >= 100, "ran {steps} steps");
        assert!(close == steps, "picks within 1% of best: {close}/{steps}");
        assert!(exact * 100 >= steps * 95, "exact best picked: {exact}/{steps}");
    }

    #[test]
    fn importance_pulls_strings_toward_weighted_areas() {
        // Two equally dark bands; weighting the lower one must make the first
        // string go through it instead of the upper one.
        let res = 64;
        let mut t = vec![0.0f32; res * res];
        let mut w = vec![1.0f32; res * res];
        for x in 0..res {
            for y in 18..22 {
                t[y * res + x] = 1.0;
            }
            for y in 42..46 {
                t[y * res + x] = 1.0;
                w[y * res + x] = 4.0;
            }
        }
        let nails = ring(32, res);
        let pick = |imp: Option<&[f32]>| {
            let mut s = Solver::new(res, &t, imp, &nails, &[0; 32], 2, 0.5, DEFAULT_OVER, 6);
            let b = s.step().unwrap();
            // y of the string's midpoint
            (nails[6].1 + nails[b].1) / 2.0
        };
        assert!(pick(Some(&w)) > 32.0, "weighted pick should cross the lower band");
    }
}
