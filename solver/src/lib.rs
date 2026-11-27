//! Greedy string-art solver.
//!
//! The image is a square grid of "darkness still wanted" values (residual).
//! Each step looks at every nail reachable from the current one, scores the
//! straight line between them by the mean residual it crosses, takes the best
//! line and subtracts that line's darkness from the residual. Lines are
//! rasterised with anti-aliasing (each sample is split across the two nearest
//! pixels on the minor axis), so thin threads are modelled as partial cover.
//!
//! The crate is built as a dependency-free `cdylib` for `wasm32-unknown-unknown`
//! and exposes a tiny C ABI (see the bottom of this file), so the browser can
//! load it with plain `WebAssembly.instantiate` — no bindgen, no glue code.

pub struct Solver {
    res: usize,
    /// Row length of `residual`: one spare column (and one spare row) so the
    /// anti-aliasing neighbour of an edge pixel is always a valid index.
    stride: usize,
    residual: Vec<f32>,
    nails: Vec<(f32, f32)>,
    /// Bitmask of the board edges each nail sits on (square boards).
    /// Two nails sharing an edge would make a string lying flat along the
    /// frame, so such pairs are never chosen. Round boards use 0.
    edges: Vec<u8>,
    min_skip: usize,
    weight: f32,
    used: Vec<u64>,
    w2_cache: Vec<std::cell::Cell<f32>>,
    current: usize,
}

impl Solver {
    pub fn new(
        res: usize,
        target: &[f32],
        nails: &[(f32, f32)],
        edges: &[u8],
        min_skip: usize,
        weight: f32,
        start: usize,
    ) -> Solver {
        assert_eq!(target.len(), res * res, "target must be res*res");
        assert_eq!(nails.len(), edges.len(), "one edge mask per nail");
        let n = nails.len();
        let stride = res + 1;
        let mut residual = vec![0.0f32; stride * (res + 1) + 1];
        for y in 0..res {
            residual[y * stride..y * stride + res].copy_from_slice(&target[y * res..(y + 1) * res]);
        }
        Solver {
            res,
            stride,
            residual,
            nails: nails.to_vec(),
            edges: edges.to_vec(),
            min_skip,
            weight,
            used: vec![0; (n * n + 63) / 64],
            w2_cache: vec![std::cell::Cell::new(-1.0); n * n],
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
    /// can step one past the last row/column, which `stride`/padding absorbs.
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

    /// How much laying a→b would reduce the squared error between the image
    /// and the thread. A pixel wanting r more darkness that receives d = weight·w
    /// goes from r² to (r − d)², a gain of d·(2r − d): positive where the image
    /// is still too light, negative where the string would over-darken. That
    /// keeps long strings from cutting through light areas just because the
    /// rest of their length is dark.
    pub fn score(&self, a: usize, b: usize) -> f32 {
        // gain = Σ d(2r − d) with d = k·w  =  2k·Σ w·r − k²·Σ w².
        // Σ w² depends only on the line, so it is cached per nail pair.
        let r = &self.residual;
        let mut wr = 0.0f32;
        self.trace(a, b, |i, w| wr += w * r[i]);
        let k = self.weight;
        2.0 * k * wr - k * k * self.w2(a, b)
    }

    fn w2(&self, a: usize, b: usize) -> f32 {
        let bit = self.pair_bit(a, b);
        let cached = self.w2_cache[bit].get();
        if cached >= 0.0 {
            return cached;
        }
        let mut sum = 0.0f32;
        self.trace(a, b, |_, w| sum += w * w);
        self.w2_cache[bit].set(sum);
        sum
    }

    /// Lay a string a→b: subtract it from the residual and remember the pair.
    pub fn lay(&mut self, a: usize, b: usize) {
        let weight = self.weight;
        let mut hits: Vec<(usize, f32)> = Vec::with_capacity(self.res * 3);
        self.trace(a, b, |i, w| hits.push((i, w)));
        for (i, w) in hits {
            self.residual[i] -= weight * w;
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

    /// Pick and lay the next string. `None` once no line would darken
    /// anything that still needs darkening.
    pub fn step(&mut self) -> Option<usize> {
        let a = self.current;
        let mut best = None;
        let mut best_score = 0.0f32;
        for b in 0..self.nails.len() {
            if !self.allowed(a, b) {
                continue;
            }
            let s = self.score(a, b);
            if s > best_score {
                best_score = s;
                best = Some(b);
            }
        }
        let b = best?;
        self.lay(a, b);
        Some(b)
    }

    pub fn current(&self) -> usize {
        self.current
    }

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

/// Create a solver. `target` holds res*res f32 darkness values, `nails`
/// holds n (x, y) f32 pairs in pixel space, `edges` holds n u8 masks.
///
/// # Safety
/// Pointers must reference buffers of the stated sizes.
#[no_mangle]
pub unsafe extern "C" fn sa_new(
    res: usize,
    target: *const f32,
    nails: *const f32,
    edges: *const u8,
    n: usize,
    min_skip: usize,
    weight: f32,
    start: usize,
) -> *mut Solver {
    let target = std::slice::from_raw_parts(target, res * res);
    let flat = std::slice::from_raw_parts(nails, n * 2);
    let nails: Vec<(f32, f32)> = flat.chunks_exact(2).map(|c| (c[0], c[1])).collect();
    let edges = std::slice::from_raw_parts(edges, n);
    Box::into_raw(Box::new(Solver::new(res, target, &nails, edges, min_skip, weight, start)))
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

    #[test]
    fn trace_weights_sum_to_length() {
        let res = 101;
        let s = Solver::new(res, &vec![0.0; res * res], &[(0.0, 0.0), (100.0, 30.0)], &[0, 0], 1, 1.0, 0);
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
        let nails = ring(16, res);
        let mut s = Solver::new(res, &t, &nails, &[0; 16], 2, 0.5, 0);
        assert_eq!(s.step(), Some(8));
    }

    #[test]
    fn never_repeats_a_pair_or_breaks_skip() {
        let res = 64;
        let nails = ring(24, res);
        let mut s = Solver::new(res, &vec![1.0; res * res], &nails, &[0; 24], 3, 0.05, 0);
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
        let mut edges = Vec::new();
        for i in 0..40 {
            let t = i as f32 / 10.0;
            let (side, f) = (t as usize, t.fract());
            nails.push(match side {
                0 => (f * m, 0.0),
                1 => (m, f * m),
                2 => (m - f * m, m),
                _ => (0.0, m - f * m),
            });
            edges.push(0u8); // allow same-edge pairs too, to hit flat lines
        }
        let mut s = Solver::new(res, &vec![1.0; res * res], &nails, &edges, 1, 0.01, 0);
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
        let mut s = Solver::new(res, &vec![0.0; res * res], &ring(12, res), &[0; 12], 2, 0.5, 0);
        assert_eq!(s.step(), None);
    }

    #[test]
    fn same_edge_pairs_are_forbidden() {
        let res = 32;
        let nails = [(0.0, 0.0), (15.0, 0.0), (31.0, 0.0), (31.0, 31.0)];
        let edges = [0b0001, 0b0001, 0b0011, 0b0010];
        let s = Solver::new(res, &vec![1.0; res * res], &nails, &edges, 1, 0.5, 0);
        assert!(!s.allowed(0, 1));
        assert!(!s.allowed(1, 2));
        assert!(s.allowed(0, 3));
    }
}
