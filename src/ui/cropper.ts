import type { Shape } from '../geometry';
import { clampCrop, DEFAULT_ADJUST, DEFAULT_CROP, luminance, lumToCanvas, type Adjust, type Crop } from '../image';
import { Field } from './field';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

/** Opens the crop & adjust dialog. Resolves with the new values, or null on cancel. */
export function openCropper(img: HTMLImageElement, shape: Shape, crop: Crop, adjust: Adjust): Promise<{ crop: Crop; adjust: Adjust } | null> {
  const dialog = $<HTMLDialogElement>('cropper');
  const canvas = $<HTMLCanvasElement>('cropCanvas');
  const preview = $<HTMLCanvasElement>('cropPreview');
  const W = img.naturalWidth;
  const H = img.naturalHeight;
  let c = clampCrop({ ...crop }, W, H);
  let a = { ...adjust };
  let frame = 0;

  preview.classList.toggle('square', shape === 'square');

  const fieldEls = dialog.querySelectorAll<HTMLElement>('.field');
  const spec = (key: string): ConstructorParameters<typeof Field>[1] =>
    key === 'zoom'
      ? { min: 1, max: 8, step: 0.05, get: () => c.zoom, set: (v) => { c = clampCrop({ ...c, zoom: v }, W, H); draw(); } }
      : {
          min: -100, max: 100, step: 1,
          get: () => a[key as keyof Adjust],
          set: (v) => { a = { ...a, [key]: v }; draw(); },
        };
  const fields = [...fieldEls].map((el) => new Field(el, spec(el.dataset.key!)));

  const geometry = () => {
    const size = canvas.clientWidth;
    const inset = size * 0.08;
    const board = size - inset * 2;
    const k = board / (Math.min(W, H) / c.zoom); // canvas px per image px
    return { size, inset, board, k };
  };

  function paint() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const { size, inset, board, k } = geometry();
    canvas.width = canvas.height = Math.round(size * dpr);
    const g = canvas.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = '#777';
    g.fillRect(0, 0, size, size);
    g.drawImage(img, size / 2 - c.cx * W * k, size / 2 - c.cy * H * k, W * k, H * k);
    // Dim everything off the board.
    g.beginPath();
    g.rect(0, 0, size, size);
    if (shape === 'circle') g.arc(size / 2, size / 2, board / 2, 0, Math.PI * 2, true);
    else g.rect(inset + board, inset, -board, board);
    g.fillStyle = 'rgba(15,15,17,.62)';
    g.fill('evenodd');
    g.strokeStyle = 'rgba(255,255,255,.9)';
    g.lineWidth = 1.5;
    g.beginPath();
    if (shape === 'circle') g.arc(size / 2, size / 2, board / 2, 0, Math.PI * 2);
    else g.rect(inset, inset, board, board);
    g.stroke();

    const S = 240;
    const lum = luminance(img, c, a, S);
    preview.getContext('2d')!.drawImage(lumToCanvas(lum, S), 0, 0, preview.width, preview.height);
    fields.forEach((f) => f.sync());
  }

  function draw() {
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(paint);
  }

  // Drag to pan, wheel / pinch to zoom.
  const pointers = new Map<number, { x: number; y: number }>();
  let pinch = 0;
  const onDown = (e: PointerEvent) => {
    canvas.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  };
  const onMove = (e: PointerEvent) => {
    const prev = pointers.get(e.pointerId);
    if (!prev) return;
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.size === 2) {
      const [p, q] = [...pointers.values()];
      const d = Math.hypot(p.x - q.x, p.y - q.y);
      if (pinch) c = clampCrop({ ...c, zoom: c.zoom * (d / pinch) }, W, H);
      pinch = d;
    } else {
      const { k } = geometry();
      c = clampCrop({ ...c, cx: c.cx - (e.clientX - prev.x) / k / W, cy: c.cy - (e.clientY - prev.y) / k / H }, W, H);
    }
    draw();
  };
  const onUp = (e: PointerEvent) => {
    pointers.delete(e.pointerId);
    pinch = 0;
  };
  const onWheel = (e: WheelEvent) => {
    e.preventDefault();
    c = clampCrop({ ...c, zoom: c.zoom * Math.exp(-e.deltaY * 0.0015) }, W, H);
    draw();
  };
  const onReset = () => {
    c = clampCrop({ ...DEFAULT_CROP }, W, H);
    a = { ...DEFAULT_ADJUST };
    draw();
  };
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerup', onUp);
  canvas.addEventListener('pointercancel', onUp);
  canvas.addEventListener('wheel', onWheel, { passive: false });
  $('cropReset').addEventListener('click', onReset);

  dialog.returnValue = '';
  dialog.showModal();
  draw();

  return new Promise((resolve) => {
    dialog.addEventListener(
      'close',
      () => {
        canvas.removeEventListener('pointerdown', onDown);
        canvas.removeEventListener('pointermove', onMove);
        canvas.removeEventListener('pointerup', onUp);
        canvas.removeEventListener('pointercancel', onUp);
        canvas.removeEventListener('wheel', onWheel);
        $('cropReset').removeEventListener('click', onReset);
        fieldEls.forEach((el) => (el.innerHTML = ''));
        resolve(dialog.returnValue === 'apply' ? { crop: c, adjust: a } : null);
      },
      { once: true },
    );
  });
}
