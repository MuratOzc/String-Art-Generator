export type Shape = 'circle' | 'square';

export interface Nail {
  /** Position in unit board space: 0..1 on both axes, y pointing down. */
  x: number;
  y: number;
  /** Bitmask of the square-board edges this nail sits on (0 on a circle). */
  edges: number;
}

/**
 * Nail layout. Nail 0 sits at the top (12 o'clock) of a round board, or the
 * top-left corner of a square one, and numbering runs clockwise. `startDeg`
 * exists only so projects from the old app (which started at 3 o'clock) still
 * line up.
 */
export function layoutNails(shape: Shape, count: number, startDeg = -90): Nail[] {
  const nails: Nail[] = [];
  if (shape === 'circle') {
    const start = (startDeg * Math.PI) / 180;
    for (let i = 0; i < count; i++) {
      const a = start + (i / count) * Math.PI * 2;
      nails.push({ x: 0.5 + 0.5 * Math.cos(a), y: 0.5 + 0.5 * Math.sin(a), edges: 0 });
    }
    return nails;
  }
  // Square: spread evenly along the perimeter, clockwise from the top-left
  // corner. Edge bits: 1 top, 2 right, 4 bottom, 8 left.
  for (let i = 0; i < count; i++) {
    const t = (i / count) * 4;
    const side = Math.floor(t);
    const f = t - side;
    const corner = f < 1e-9;
    let x: number, y: number;
    switch (side) {
      case 0: x = f; y = 0; break;
      case 1: x = 1; y = f; break;
      case 2: x = 1 - f; y = 1; break;
      default: x = 0; y = 1 - f;
    }
    const bit = 1 << side;
    const prev = 1 << ((side + 3) % 4);
    nails.push({ x, y, edges: corner ? bit | prev : bit });
  }
  return nails;
}

/** Length of thread in metres for the first `steps` strings of `seq`. */
export function threadLength(nails: Nail[], seq: ArrayLike<number>, boardCm: number, steps = seq.length - 1): number {
  let units = 0;
  for (let i = 1; i <= steps && i < seq.length; i++) {
    const a = nails[seq[i - 1]];
    const b = nails[seq[i]];
    if (a && b) units += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return (units * boardCm) / 100;
}

/** How many strings wrap each nail in the first `steps` strings. */
export function nailUsage(count: number, seq: ArrayLike<number>, steps = seq.length - 1): Uint32Array {
  const use = new Uint32Array(count);
  for (let i = 0; i <= steps && i < seq.length; i++) {
    const n = seq[i];
    if (n < count) use[n]++;
  }
  return use;
}

/** Ring distance between two nails. */
export function ringDistance(a: number, b: number, count: number): number {
  const d = Math.abs(a - b);
  return Math.min(d, count - d);
}
