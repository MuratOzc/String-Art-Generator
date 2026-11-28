import type { Shape } from './geometry';

export interface Crop {
  /** Centre of the crop in image space, 0..1 of width / height. */
  cx: number;
  cy: number;
  /** 1 = the image's shorter side exactly fills the board. */
  zoom: number;
}

export interface Adjust {
  /** -100..100 */
  brightness: number;
  /** -100..100 */
  contrast: number;
}

export const DEFAULT_CROP: Crop = { cx: 0.5, cy: 0.5, zoom: 1 };
export const DEFAULT_ADJUST: Adjust = { brightness: 0, contrast: 0 };

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not read that image.'));
    img.src = src;
  });
}

/** Downscale a picked file so projects stay small enough to autosave. */
export async function fileToDataUrl(file: Blob, maxSide = 1400): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const k = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k);
    c.height = Math.round(img.naturalHeight * k);
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.9);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Clamp a crop so the board never shows past the image edges. */
export function clampCrop(crop: Crop, w: number, h: number): Crop {
  const zoom = Math.min(8, Math.max(1, crop.zoom));
  const side = Math.min(w, h) / zoom; // visible square in image px
  const hx = side / 2 / w;
  const hy = side / 2 / h;
  return {
    zoom,
    cx: Math.min(1 - hx, Math.max(hx, crop.cx)),
    cy: Math.min(1 - hy, Math.max(hy, crop.cy)),
  };
}

/** Draw the cropped image into a size×size context. */
export function drawCrop(g: CanvasRenderingContext2D, img: CanvasImageSource & { width: number; height: number }, crop: Crop, size: number) {
  const w = img.width;
  const h = img.height;
  const side = Math.min(w, h) / crop.zoom;
  const sx = crop.cx * w - side / 2;
  const sy = crop.cy * h - side / 2;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, sx, sy, side, side, 0, 0, size, size);
}

/** Grayscale luminance 0..1 of the cropped, adjusted image, size×size. */
export function luminance(img: HTMLImageElement, crop: Crop, adjust: Adjust, size: number): Float32Array {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, size, size);
  drawCrop(g, img, crop, size);
  const px = g.getImageData(0, 0, size, size).data;
  const out = new Float32Array(size * size);
  const b = adjust.brightness / 100;
  const k = Math.tan(((adjust.contrast / 100 + 1) * Math.PI) / 4); // 0 → 1, ±100 → 0 / ∞
  for (let i = 0; i < out.length; i++) {
    const r = px[i * 4], gg = px[i * 4 + 1], bb = px[i * 4 + 2];
    let v = (0.2126 * r + 0.7152 * gg + 0.0722 * bb) / 255;
    v = (v - 0.5) * k + 0.5 + b;
    out[i] = v < 0 ? 0 : v > 1 ? 1 : v;
  }
  return out;
}

/**
 * What the solver should darken (dark thread on a light board) or lighten
 * (light thread on a dark board), 0..1, with everything off the board zeroed.
 */
export function toTarget(lum: Float32Array, size: number, shape: Shape, lightThread: boolean): Float32Array {
  const t = new Float32Array(size * size);
  const c = (size - 1) / 2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      if (shape === 'circle' && (x - c) ** 2 + (y - c) ** 2 > c * c) continue;
      t[i] = lightThread ? lum[i] : 1 - lum[i];
    }
  }
  return t;
}

/** Gaussian-ish blur of a size×size grid: three box passes of radius r px. */
export function blur(src: Float32Array, size: number, r: number): Float32Array {
  const rad = Math.max(0, Math.round(r));
  if (rad === 0) return src.slice();
  let a = src.slice();
  let b = new Float32Array(src.length);
  const n = 2 * rad + 1;
  const at = (v: number) => (v < 0 ? 0 : v >= size ? size - 1 : v);
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < size; y++) {
      const row = y * size;
      let s = 0;
      for (let x = -rad; x <= rad; x++) s += a[row + at(x)];
      for (let x = 0; x < size; x++) {
        b[row + x] = s / n;
        s += a[row + at(x + rad + 1)] - a[row + at(x - rad)];
      }
    }
    [a, b] = [b, a];
    for (let x = 0; x < size; x++) {
      let s = 0;
      for (let y = -rad; y <= rad; y++) s += a[at(y) * size + x];
      for (let y = 0; y < size; y++) {
        b[y * size + x] = s / n;
        s += a[at(y + rad + 1) * size + x] - a[at(y - rad) * size + x];
      }
    }
    [a, b] = [b, a];
  }
  return a;
}

/** Unsharp mask with the given radius in pixels. */
export function sharpen(lum: Float32Array, size: number, amount: number, radius: number): Float32Array {
  const soft = blur(lum, size, radius);
  const out = new Float32Array(lum.length);
  for (let i = 0; i < out.length; i++) {
    const v = lum[i] + amount * (lum[i] - soft[i]);
    out[i] = v < 0 ? 0 : v > 1 ? 1 : v;
  }
  return out;
}

/** Stretch tones so `pct`% of board pixels clip at each end. */
export function stretch(lum: Float32Array, size: number, shape: Shape, pct: number): Float32Array {
  if (pct <= 0) return lum;
  const c = (size - 1) / 2;
  const vals: number[] = [];
  for (let y = 0; y < size; y += 2)
    for (let x = 0; x < size; x += 2) if (shape !== 'circle' || (x - c) ** 2 + (y - c) ** 2 <= c * c) vals.push(lum[y * size + x]);
  vals.sort((a, b) => a - b);
  const lo = vals[Math.floor((vals.length - 1) * pct / 100)];
  const hi = vals[Math.ceil((vals.length - 1) * (1 - pct / 100))];
  if (hi <= lo) return lum;
  return lum.map((v) => Math.min(1, Math.max(0, (v - lo) / (hi - lo))));
}

/** Average k×k blocks of a size×size grid (size must be a multiple of k). */
export function downsample(src: Float32Array, size: number, k: number): Float32Array {
  if (k === 1) return src;
  const n = size / k;
  const out = new Float32Array(n * n);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      let t = 0;
      for (let j = 0; j < k; j++) for (let i = 0; i < k; i++) t += src[(y * k + j) * size + x * k + i];
      out[y * n + x] = t / (k * k);
    }
  return out;
}

/** Luminance → an image canvas (for previews and the Photo view). */
export function lumToCanvas(lum: Float32Array, size: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const data = g.createImageData(size, size);
  for (let i = 0; i < lum.length; i++) {
    const v = Math.round(lum[i] * 255);
    data.data[i * 4] = data.data[i * 4 + 1] = data.data[i * 4 + 2] = v;
    data.data[i * 4 + 3] = 255;
  }
  g.putImageData(data, 0, 0);
  return c;
}
