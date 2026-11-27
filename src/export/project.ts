import { DEFAULT_ADJUST, DEFAULT_CROP } from '../image';
import { DEFAULT_SETTINGS, type Project, type Settings } from '../store';

const APP = 'string-art';

export interface ProjectFile {
  app: typeof APP;
  version: 2;
  settings: Settings;
  image: Project['image'];
  seq: number[];
  step: number;
}

export function toFile(p: Project): ProjectFile {
  return { app: APP, version: 2, settings: p.settings, image: p.image, seq: p.seq, step: p.step };
}

const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

function cleanSeq(seq: unknown, nails: number): number[] {
  if (!Array.isArray(seq)) return [];
  const out = seq.map(Number);
  return out.every((n) => Number.isInteger(n) && n >= 0 && n < nails) ? out : [];
}

/**
 * Read a project file: the current format, or a file / share link from the
 * old app (which numbered nails from 3 o'clock and called strings "steps").
 */
export function fromData(data: unknown): Project {
  if (!data || typeof data !== 'object') throw new Error('not a project');
  const d = data as Record<string, any>;

  if (d.app === APP && d.version === 2) {
    const settings: Settings = { ...DEFAULT_SETTINGS, ...d.settings };
    const seq = cleanSeq(d.seq, settings.nails);
    return {
      settings,
      image: d.image?.src ? { name: '', ...d.image, crop: d.image.crop ?? DEFAULT_CROP, adjust: d.image.adjust ?? DEFAULT_ADJUST } : null,
      seq,
      step: Math.min(num(d.step, 0), Math.max(0, seq.length - 1)),
    };
  }

  // Old app: exported JSON has `settings` + `sequence`; share links had flat keys.
  const legacy = d.settings ?? d;
  const rawSeq = d.sequence ?? d.seq;
  if (!Array.isArray(rawSeq) && legacy.nails === undefined) throw new Error('not a project');
  const shape = legacy.shape === 'square' ? 'square' : 'circle';
  let nails = num(legacy.nails, 200);
  // The old square layout dropped the remainder of nails / 4.
  if (shape === 'square') nails = Math.floor(nails / 4) * 4;
  const settings: Settings = {
    ...DEFAULT_SETTINGS,
    shape,
    nails,
    lines: num(legacy.steps, 2000),
    minSkip: num(legacy.minDist ?? legacy.dist, 20),
    threadMm: num(legacy.thickness, 0.5),
    boardCm: num(legacy.canvasSize ?? legacy.size, 60),
    startDeg: 0,
  };
  const src = d.rawImageUrl || d.processedImageUrl;
  return {
    settings,
    image: typeof src === 'string' ? { src, name: '', crop: DEFAULT_CROP, adjust: DEFAULT_ADJUST } : null,
    seq: cleanSeq(rawSeq, nails),
    step: 0,
  };
}

// ---- Share links -----------------------------------------------------------
// The link carries settings and the sequence, not the photo. Format:
// #p=<base64url(deflate-raw(JSON))>

const b64url = (bytes: Uint8Array) => {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
};

const unb64url = (s: string) => {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
};

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream) {
  const out = new Response(new Blob([bytes as BlobPart]).stream().pipeThrough(stream));
  return new Uint8Array(await out.arrayBuffer());
}

export const MAX_LINK = 60_000;

export async function toShareHash(p: Project): Promise<string> {
  const json = JSON.stringify({ app: APP, version: 2, settings: p.settings, image: null, seq: p.seq, step: 0 });
  const packed = await pipe(new TextEncoder().encode(json), new CompressionStream('deflate-raw'));
  return `#p=${b64url(packed)}`;
}

export async function fromShareHash(hash: string): Promise<Project | null> {
  if (hash.startsWith('#p=')) {
    const json = await pipe(unb64url(hash.slice(3)), new DecompressionStream('deflate-raw'));
    return fromData(JSON.parse(new TextDecoder().decode(json)));
  }
  if (hash.startsWith('#project=')) {
    // Old app: base64 of UTF-8 JSON.
    const bytes = Uint8Array.from(atob(decodeURIComponent(hash.slice(9))), (c) => c.charCodeAt(0));
    return fromData(JSON.parse(new TextDecoder().decode(bytes)));
  }
  return null;
}
