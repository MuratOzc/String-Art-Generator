import type { Nail } from '../geometry';
import type { Settings, View } from '../store';

export interface BoardProps {
  settings: Settings;
  nails: Nail[];
  seq: number[];
  /** Strings to draw (seq.length - 1 for everything). */
  upto: number;
  /** Build mode: emphasise the string in progress and number the nails. */
  guide: boolean;
  view: Exclude<View, '3d'>;
  /** Grayscale preview of the cropped photo, or null. */
  photo: HTMLCanvasElement | null;
}

const css = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** The board as a flat, physically scaled drawing on a 2D canvas. */
export class Board2D {
  readonly canvas = document.createElement('canvas');
  private props?: BoardProps;
  private frame = 0;
  private split = 0.5;
  private box = { x: 0, y: 0, size: 0 };

  constructor(private host: HTMLElement) {
    this.canvas.className = 'board-canvas';
    host.append(this.canvas);
    new ResizeObserver(() => this.draw()).observe(host);
    this.bindSplitDrag();
  }

  update(props: BoardProps) {
    this.props = props;
    this.draw();
  }

  /** Board rectangle in CSS pixels, relative to the host. */
  rect() {
    return this.box;
  }

  draw() {
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(() => this.paint());
  }

  /** Render the thread alone at a given size (for PNG/PDF export). */
  static snapshot(props: BoardProps, size: number): HTMLCanvasElement {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff'; // JPEG/PDF have no transparency: keep the corners white
    g.fillRect(0, 0, size, size);
    const pad = Math.round(size * 0.03);
    paintBoard(g, { ...props, guide: false, view: 'thread' }, pad, pad, size - pad * 2, 1, 0.5, false);
    return c;
  }

  private paint() {
    const p = this.props;
    if (!p) return;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = this.host.clientWidth;
    const h = this.host.clientHeight;
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    this.canvas.style.width = `${w}px`;
    this.canvas.style.height = `${h}px`;
    const g = this.canvas.getContext('2d')!;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, w, h);

    const narrow = w < 720;
    const margin = p.guide ? (narrow ? 36 : 44) : narrow ? 14 : 32;
    const size = Math.max(80, Math.min(w, h) - margin * 2);
    const x = (w - size) / 2;
    const y = (h - size) / 2;
    this.box = { x, y, size };
    paintBoard(g, p, x, y, size, dpr, this.split, true);
  }

  private bindSplitDrag() {
    let dragging = false;
    const at = (e: PointerEvent) => {
      const r = this.canvas.getBoundingClientRect();
      return (e.clientX - r.left - this.box.x) / this.box.size;
    };
    const near = (e: PointerEvent) => this.props?.view === 'split' && Math.abs(at(e) - this.split) * this.box.size < 24;
    this.canvas.addEventListener('pointerdown', (e) => {
      if (!near(e)) return;
      dragging = true;
      this.canvas.setPointerCapture(e.pointerId);
    });
    this.canvas.addEventListener('pointermove', (e) => {
      this.canvas.style.cursor = dragging || near(e) ? 'ew-resize' : '';
      if (!dragging) return;
      this.split = Math.min(1, Math.max(0, at(e)));
      this.draw();
    });
    const stop = () => (dragging = false);
    this.canvas.addEventListener('pointerup', stop);
    this.canvas.addEventListener('pointercancel', stop);
  }
}

function boardPath(g: CanvasRenderingContext2D, round: boolean, x: number, y: number, s: number) {
  g.beginPath();
  if (round) g.arc(x + s / 2, y + s / 2, s / 2, 0, Math.PI * 2);
  else g.rect(x, y, s, s);
}

function paintBoard(
  g: CanvasRenderingContext2D,
  p: BoardProps,
  x: number,
  y: number,
  size: number,
  dpr: number,
  split: number,
  decorate: boolean,
) {
  const { settings: st, nails, seq } = p;
  const round = st.shape === 'circle';
  const boardFill = st.darkBoard ? css('--board-dark') || '#151515' : css('--board-light') || '#fff';
  const threadColor = st.darkBoard ? '#f4f1ea' : '#16161a';
  const accent = css('--accent') || '#2f6bff';
  const rim = size * 0.025; // board extends a little past the nails

  // Board
  g.save();
  if (decorate) {
    g.shadowColor = 'rgba(0,0,0,.10)';
    g.shadowBlur = 40;
    g.shadowOffsetY = 18;
  }
  g.fillStyle = boardFill;
  boardPath(g, round, x - rim, y - rim, size + rim * 2);
  g.fill();
  g.restore();
  if (decorate && st.darkBoard) {
    // Keep a dark board visible against a dark page.
    g.strokeStyle = 'rgba(255,255,255,.12)';
    g.lineWidth = 1;
    boardPath(g, round, x - rim, y - rim, size + rim * 2);
    g.stroke();
  }

  const showPhoto = p.photo && (p.view === 'photo' || p.view === 'split');
  const showThread = p.view === 'thread' || p.view === 'split';

  if (showPhoto && p.photo) {
    g.save();
    boardPath(g, round, x, y, size);
    g.clip();
    if (p.view === 'split') {
      // Photo on the left of the divider only.
      g.beginPath();
      g.rect(x - rim, y - rim, size * split + rim, size + rim * 2);
      g.clip();
    }
    g.drawImage(p.photo, x, y, size, size);
    g.restore();
  }

  if (showThread && seq.length > 1) {
    g.save();
    if (p.view === 'split' && p.photo) {
      g.beginPath();
      g.rect(x + size * split, y - rim, size, size + rim * 2);
      g.clip();
    }
    // Physical width: thread mm relative to board mm, in device pixels.
    const widthPx = (st.threadMm / (st.boardCm * 10)) * size * dpr;
    g.strokeStyle = threadColor;
    g.lineCap = 'round';
    g.lineWidth = Math.max(widthPx, 1) / dpr;
    g.globalAlpha = widthPx >= 1 ? 0.92 : Math.max(0.06, widthPx * 0.92);
    const last = Math.min(p.upto, seq.length - 1);
    // One stroke per string: strings inside a single path are composited
    // once, so crossings wouldn't darken the way real thread does.
    for (let i = 1; i <= last; i++) {
      const a = nails[seq[i - 1]];
      const b = nails[seq[i]];
      if (!a || !b) continue;
      g.beginPath();
      g.moveTo(x + a.x * size, y + a.y * size);
      g.lineTo(x + b.x * size, y + b.y * size);
      g.stroke();
    }
    g.restore();
  }

  if (p.view === 'split' && p.photo && decorate) {
    const sx = x + size * split;
    g.save();
    g.strokeStyle = accent;
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(sx, y - rim - 8);
    g.lineTo(sx, y + size + rim + 8);
    g.stroke();
    g.fillStyle = accent;
    g.beginPath();
    g.arc(sx, y + size / 2, 9, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#fff';
    g.font = '600 10px system-ui';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText('‹›', sx, y + size / 2 + 0.5);
    g.restore();
  }

  if (!decorate) return;

  // Nails
  const spacing = (round ? Math.PI * size : size * 4) / Math.max(1, nails.length);
  const r = Math.min(2.2, Math.max(0.8, spacing * 0.18));
  g.fillStyle = st.darkBoard ? '#8a8a8a' : '#9a9a9f';
  for (const n of nails) {
    g.beginPath();
    g.arc(x + n.x * size, y + n.y * size, r, 0, Math.PI * 2);
    g.fill();
  }

  if (!p.guide || seq.length < 2) return;

  // Build guide: current string, target nail and nail numbers.
  const step = Math.min(Math.max(p.upto, 0), seq.length - 1);
  const fromIdx = seq[step];
  const toIdx = seq[step + 1];
  const from = nails[fromIdx];
  const to = toIdx !== undefined ? nails[toIdx] : undefined;
  g.save();
  if (from && to) {
    g.strokeStyle = accent;
    g.lineWidth = 2;
    g.setLineDash([6, 5]);
    g.beginPath();
    g.moveTo(x + from.x * size, y + from.y * size);
    g.lineTo(x + to.x * size, y + to.y * size);
    g.stroke();
    g.setLineDash([]);
  }
  if (from) {
    g.fillStyle = accent;
    g.beginPath();
    g.arc(x + from.x * size, y + from.y * size, 4, 0, Math.PI * 2);
    g.fill();
  }
  if (to) {
    g.strokeStyle = accent;
    g.lineWidth = 2.5;
    g.beginPath();
    g.arc(x + to.x * size, y + to.y * size, 9, 0, Math.PI * 2);
    g.stroke();
  }

  // Numbers around the edge (1-based, the way people count nails).
  const every = nails.length > 200 ? 10 : 5;
  const cx = x + size / 2;
  const cy = y + size / 2;
  g.font = `500 ${size < 420 ? 9 : 11}px "Geist Mono Variable", ui-monospace, monospace`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const label = (i: number, color: string, weight = '') => {
    const n = nails[i];
    const px = x + n.x * size;
    const py = y + n.y * size;
    const dx = px - cx;
    const dy = py - cy;
    const len = Math.hypot(dx, dy) || 1;
    const off = round ? rim + 14 : rim + 14;
    let lx = px + (dx / len) * off;
    let ly = py + (dy / len) * off;
    if (!round) {
      // Push labels straight out from the side they sit on.
      lx = n.x <= 0 ? px - off : n.x >= 1 ? px + off : px;
      ly = n.y <= 0 ? py - off : n.y >= 1 ? py + off : py;
    }
    if (weight) g.font = weight;
    g.fillStyle = color;
    g.fillText(String(i + 1), lx, ly);
  };
  const muted = css('--muted') || '#86868b';
  const n = nails.length;
  for (let i = 0; i < n; i += every) {
    // Leave room around the highlighted target number.
    if (toIdx === undefined || Math.min(Math.abs(i - toIdx), n - Math.abs(i - toIdx)) > 2) label(i, muted);
  }
  if (toIdx !== undefined) label(toIdx, accent, `700 ${size < 420 ? 12 : 14}px "Geist Mono Variable", ui-monospace, monospace`);
  g.restore();
}
