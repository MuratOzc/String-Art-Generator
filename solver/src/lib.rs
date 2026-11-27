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
    residual: Vec<f32>,
    nails: Vec<(f32, f32)>,
    /// Bitmask of the board edges each nail sits on (square boards).
    /// Two nails sharing an edge would make a string lying flat along the
    /// frame, so such pairs are never chosen. Round boards use 0.
    edges: Vec<u8>,
    min_skip: usize,
    weight: f32,
    used: Vec<u64>,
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
        Solver {
            res,
            residual: target.to_vec(),
            nails: nails.to_vec(),
            edges: edges.to_vec(),
            min_skip,
            weight,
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
    #[inline]
    fn trace(&self, a: usize, b: usize, mut visit: impl FnMut(usize, f32)) {
        let (x0, y0) = self.nails[a];
        let (x1, y1) = self.nails[b];
        let (dx, dy) = (x1 - x0, y1 - y0);
        let steep = dy.abs() > dx.abs();
        // Walk one pixel at a time along the major axis.
        let (len, mut p, mut q, dp, dq) = if steep {
            (dy.abs(), y0, x0, dy.signum(), dx / dy.abs())
        } else {
            (dx.abs(), x0, y0, dx.signum(), dy / dx.abs())
        };
        let steps = len.ceil() as usize;
        let max = (self.res - 1) as f32;
        for _ in 0..=steps {
            let pi = p.round().clamp(0.0, max) as usize;
            let qf = q.clamp(0.0, max);
            let q0 = qf.floor();
            let f = qf - q0;
            let q0 = q0 as usize;
            let q1 = (q0 + 1).min(self.res - 1);
            let (i0, i1) = if steep {
                (pi * self.res + q0, pi * self.res + q1)
            } else {
                (q0 * self.res + pi, q1 * self.res + pi)
            };
            visit(i0, 1.0 - f);
            if f > 0.0 {
                visit(i1, f);
            }
            p += dp;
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
        let r = &self.residual;
        let k = self.weight;
        let mut gain = 0.0f32;
        self.trace(a, b, |i, w| {
            let d = k * w;
            gain += d * (2.0 * r[i] - d);
        });
        gain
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

    pub fn residual(&self) -> &[f32] {
        &self.residual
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
