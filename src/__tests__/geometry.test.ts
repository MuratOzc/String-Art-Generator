import { describe, expect, it } from 'vitest';
import { layoutNails, nailUsage, ringDistance, threadLength } from '../geometry';

describe('layoutNails', () => {
  it('starts a round board at 12 o’clock and runs clockwise', () => {
    const n = layoutNails('circle', 4);
    expect(n[0].x).toBeCloseTo(0.5);
    expect(n[0].y).toBeCloseTo(0);
    expect(n[1].x).toBeCloseTo(1); // 3 o'clock next = clockwise on screen
    expect(n[1].y).toBeCloseTo(0.5);
  });

  it('places exactly the requested number of nails on a square', () => {
    for (const count of [60, 101, 240, 333]) expect(layoutNails('square', count)).toHaveLength(count);
  });

  it('gives corner nails both edges and keeps every nail on the frame', () => {
    const n = layoutNails('square', 8);
    expect(n[0]).toMatchObject({ x: 0, y: 0, edges: 0b1001 }); // top + left
    expect(n[2]).toMatchObject({ x: 1, y: 0, edges: 0b0011 }); // top + right
    for (const p of layoutNails('square', 97)) {
      expect(p.x === 0 || p.x === 1 || p.y === 0 || p.y === 1).toBe(true);
    }
  });

  it('can reproduce the old app’s 3 o’clock start', () => {
    const n = layoutNails('circle', 4, 0);
    expect(n[0].x).toBeCloseTo(1);
    expect(n[0].y).toBeCloseTo(0.5);
  });
});

describe('measurements', () => {
  it('measures thread across the board diameter', () => {
    const n = layoutNails('circle', 4);
    // 0 → 2 is a full diameter: 60 cm board = 0.6 m.
    expect(threadLength(n, [0, 2], 60)).toBeCloseTo(0.6);
    expect(threadLength(n, [0, 2, 0], 60, 1)).toBeCloseTo(0.6);
  });

  it('counts wraps per nail and ring distance', () => {
    expect([...nailUsage(4, [0, 2, 0, 1])]).toEqual([2, 1, 1, 0]);
    expect(ringDistance(1, 239, 240)).toBe(2);
  });
});
