import { describe, expect, it } from 'vitest';
import { fromData, fromShareHash, toFile, toShareHash } from '../export/project';
import { DEFAULT_SETTINGS, type Project } from '../store';

const project: Project = {
  settings: { ...DEFAULT_SETTINGS, nails: 200 },
  image: null,
  seq: Array.from({ length: 3001 }, (_, i) => (i * 37) % 200),
  step: 12,
};

describe('project files', () => {
  it('round-trips the current format', () => {
    const back = fromData(JSON.parse(JSON.stringify(toFile(project))));
    expect(back).toEqual(project);
  });

  it('drops a sequence that references nails the board does not have', () => {
    const bad = { ...toFile(project), seq: [0, 5, 999] };
    expect(fromData(bad).seq).toEqual([]);
  });

  it('imports an old-app JSON export', () => {
    const old = {
      app: 'String Art Pro',
      settings: { shape: 'circle', nails: 180, steps: 1500, minDist: 25, thickness: 0.3, canvasSize: 40, stackingDepth: 0.5 },
      sequence: [0, 90, 10],
      rawImageUrl: 'data:image/png;base64,AAAA',
    };
    const p = fromData(old);
    expect(p.settings).toMatchObject({ nails: 180, lines: 1500, minSkip: 25, threadMm: 0.3, boardCm: 40, startDeg: 0 });
    expect(p.seq).toEqual([0, 90, 10]);
    expect(p.image?.src).toBe(old.rawImageUrl);
  });

  it('rounds old square boards down to the nails they really had', () => {
    expect(fromData({ settings: { shape: 'square', nails: 203 }, sequence: [] }).settings.nails).toBe(200);
  });

  it('rejects things that are not projects', () => {
    expect(() => fromData({ hello: 1 })).toThrow();
    expect(() => fromData(null)).toThrow();
  });
});

describe('share links', () => {
  it('round-trips settings and sequence, compactly', async () => {
    const hash = await toShareHash(project);
    expect(hash.startsWith('#p=')).toBe(true);
    expect(hash.length).toBeLessThan(8000);
    const back = await fromShareHash(hash);
    expect(back?.seq).toEqual(project.seq);
    expect(back?.settings).toEqual(project.settings);
    expect(back?.step).toBe(0);
  });

  it('still opens links made by the old app', async () => {
    const json = JSON.stringify({ v: 1, nails: 200, steps: 2000, dist: 20, size: 60, thickness: 0.5, shape: 'circle', seq: [0, 100] });
    const back = await fromShareHash('#project=' + btoa(json));
    expect(back?.seq).toEqual([0, 100]);
    expect(back?.settings.startDeg).toBe(0);
  });
});
