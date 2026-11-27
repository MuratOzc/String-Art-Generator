// Face detail: find faces with MediaPipe Face Landmarker (runs on the device,
// nothing is uploaded) and turn the landmarks into an importance map, so the
// solver spends more strings on eyes, brows, nose and mouth.

import type { FaceLandmarker, NormalizedLandmark } from '@mediapipe/tasks-vision';
import wasmLoaderPath from '@mediapipe/tasks-vision/vision_wasm_internal.js?url';
import wasmBinaryPath from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url';

/** Google's published model (Apache 2.0), fetched once and cached by the browser. */
const MODEL = 'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task';

let landmarker: Promise<FaceLandmarker> | undefined;

function load(): Promise<FaceLandmarker> {
  landmarker ??= import('@mediapipe/tasks-vision').then(({ FaceLandmarker }) =>
    FaceLandmarker.createFromOptions(
      { wasmLoaderPath, wasmBinaryPath },
      { baseOptions: { modelAssetPath: MODEL, delegate: 'CPU' }, runningMode: 'IMAGE', numFaces: 6 },
    ),
  );
  landmarker.catch(() => (landmarker = undefined)); // allow a retry later
  return landmarker;
}

// Face-mesh landmark indices.
const OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
const FEATURES = [
  [33, 7, 163, 144, 145, 153, 154, 155, 133, 173, 157, 158, 159, 160, 161, 246], // left eye
  [263, 249, 390, 373, 374, 380, 381, 382, 362, 398, 384, 385, 386, 387, 388, 466], // right eye
  [70, 63, 105, 66, 107, 55, 65, 52, 53, 46], // left brow
  [300, 293, 334, 296, 336, 285, 295, 282, 283, 276], // right brow
  [168, 6, 197, 195, 5, 4, 1, 19, 94, 2, 98, 327, 129, 358, 64, 294, 48, 278, 45, 275, 220, 440], // nose
  [61, 146, 91, 181, 84, 17, 314, 405, 321, 375, 291, 409, 270, 269, 267, 0, 37, 39, 40, 185], // lips
];

/** Extra weight: whole face +0.8, features +2.2 (so features count up to 4×). */
const FACE_GAIN = 0.8;
const FEATURE_GAIN = 2.2;

function hull(pts: [number, number][]): [number, number][] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lo: [number, number][] = [];
  const up: [number, number][] = [];
  for (const q of p) {
    while (lo.length >= 2 && cross(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop();
    lo.push(q);
  }
  for (const q of p.reverse()) {
    while (up.length >= 2 && cross(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop();
    up.push(q);
  }
  return lo.slice(0, -1).concat(up.slice(0, -1));
}

/** Render filled shapes into a soft 0..1 mask. */
function mask(size: number, blurPx: number, draw: (g: CanvasRenderingContext2D) => void): Float32Array {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = '#000';
  g.fillRect(0, 0, size, size);
  g.filter = `blur(${blurPx}px)`;
  g.fillStyle = g.strokeStyle = '#fff';
  g.lineJoin = 'round';
  draw(g);
  const d = g.getImageData(0, 0, size, size).data;
  const out = new Float32Array(size * size);
  for (let i = 0; i < out.length; i++) out[i] = d[i * 4] / 255;
  return out;
}

function shape(g: CanvasRenderingContext2D, face: NormalizedLandmark[], idx: number[], size: number, grow = 0) {
  const pts = hull(idx.map((i) => [face[i].x * size, face[i].y * size]));
  g.beginPath();
  pts.forEach(([x, y], k) => (k ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
  g.fill();
  if (grow) {
    g.lineWidth = grow;
    g.stroke();
  }
}

export interface FaceMap {
  faces: number;
  /** size×size weights ≥ 1, or null when no face was found. */
  weights: Float32Array | null;
}

/** Detect faces in a square crop and build the importance map at `size`. */
export async function faceMap(crop: HTMLCanvasElement, size: number): Promise<FaceMap> {
  const fl = await load();
  const faces = fl.detect(crop).faceLandmarks;
  if (!faces.length) return { faces: 0, weights: null };
  const blur = size / 200; // ~3 px at 600
  const face = mask(size, blur * 1.3, (g) => faces.forEach((f) => shape(g, f, OVAL, size)));
  const feat = mask(size, blur, (g) =>
    faces.forEach((f) => {
      // Grow features with the face so eye sockets and lip edges are included.
      const width = Math.hypot(f[454].x - f[234].x, f[454].y - f[234].y) * size;
      for (const set of FEATURES) shape(g, f, set, size, width * 0.06);
    }),
  );
  const weights = new Float32Array(size * size);
  for (let i = 0; i < weights.length; i++) weights[i] = 1 + FACE_GAIN * face[i] + FEATURE_GAIN * feat[i];
  return { faces: faces.length, weights };
}
