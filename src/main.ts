import './styles.css';
import { printBanner } from './banner';
import { layoutNails, nailUsage, threadLength, type Nail } from './geometry';
import { detectLang, num, setLang, t, translate, type Key } from './i18n';
import { icons } from './icons';
import { fileToDataUrl, loadImage, luminance, lumToCanvas, sharpen, stretch, toTarget, clampCrop, downsample, drawCrop, DEFAULT_ADJUST, DEFAULT_CROP } from './image';
import { faceMap, type FaceMap } from './faces';
import { Board2D } from './render/board2d';
import type { Board3D } from './render/board3d';
import { Cancelled, SolverClient, type SolveResult } from './solver/client';
import { createStore, LIMITS, MODEL, STYLES, type Project, type Settings, type State, type StyleParams, type View } from './store';
import { Field } from './ui/field';
import { openCropper } from './ui/cropper';
import { canSpeak, speak } from './voice';
import { download, exportPdf, exportPng, exportSvg } from './export/files';
import { fromData, fromShareHash, MAX_LINK, toFile, toShareHash } from './export/project';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
const app = $('app');

/** Size of the photo and face grids; solver grids divide it evenly. */
const RES = 600;
const PHOTO_RES = 640;

const store = createStore({
  lang: detectLang(),
  theme: document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
  view: 'thread',
  voice: false,
  speed: 4,
  faces: true,
});
setLang(store.get().prefs.lang);

// ---- Derived data, recomputed only when its inputs change ------------------

let nails: Nail[] = [];
let nailsKey = '';
function getNails(s: Settings) {
  const key = `${s.shape}/${s.nails}/${s.startDeg}`;
  if (key !== nailsKey) {
    nailsKey = key;
    nails = layoutNails(s.shape, s.nails, s.startDeg);
  }
  return nails;
}

let photoImg: HTMLImageElement | null = null;
let photoSrc = '';
let photoLoad: Promise<HTMLImageElement> | null = null;
let photoCanvas: HTMLCanvasElement | null = null;
let photoKey = '';
let targetLum: Float32Array | null = null;
/** Face map for the current crop; resolves to null weights if none/failed. */
let faces: Promise<FaceMap> | null = null;
let faceState: 'idle' | 'finding' | 'done' | 'failed' = 'idle';
let faceCount = 0;

/** Detect faces in the current crop (in colour, at solver resolution). */
function findFaces(img: HTMLImageElement, crop: ReturnType<typeof clampCrop>) {
  const c = document.createElement('canvas');
  c.width = c.height = RES;
  const g = c.getContext('2d')!;
  g.fillStyle = '#fff';
  g.fillRect(0, 0, RES, RES);
  drawCrop(g, img, crop, RES);
  faceState = 'finding';
  const job = faceMap(c, RES).then(
    (m) => {
      if (faces === job) {
        faceState = 'done';
        faceCount = m.faces;
        render(store.get());
      }
      return m;
    },
    () => {
      if (faces === job) {
        faceState = 'failed';
        render(store.get());
      }
      return { faces: 0, weights: null };
    },
  );
  faces = job;
}

/** Load the project image and rebuild the grayscale versions when it changes. */
async function refreshPhoto(p: Project) {
  if (!p.image) {
    photoImg = photoCanvas = targetLum = null;
    photoSrc = photoKey = '';
    photoLoad = null;
    return;
  }
  if (p.image.src !== photoSrc) {
    photoSrc = p.image.src;
    photoImg = null;
    photoLoad = loadImage(p.image.src);
  }
  // Concurrent callers share one load instead of racing past a half-loaded image.
  const img = await photoLoad;
  if (p.image.src !== photoSrc) return; // superseded while loading
  photoImg = img;
  const key = `${photoSrc.length}:${photoSrc.slice(-32)}/${JSON.stringify(p.image.crop)}/${JSON.stringify(p.image.adjust)}`;
  if (key !== photoKey && photoImg) {
    photoKey = key;
    const crop = clampCrop(p.image.crop, photoImg.naturalWidth, photoImg.naturalHeight);
    photoCanvas = lumToCanvas(luminance(photoImg, crop, p.image.adjust, PHOTO_RES), PHOTO_RES);
    targetLum = luminance(photoImg, crop, p.image.adjust, RES);
    faces = null;
    faceState = 'idle';
    if (store.get().prefs.faces) findFaces(photoImg, crop);
    const thumb = $<HTMLCanvasElement>('thumb');
    thumb.getContext('2d')!.drawImage(photoCanvas, 0, 0, thumb.width, thumb.height);
  }
}

// ---- Solving ---------------------------------------------------------------

const solver = new SolverClient();
let solveTimer = 0;
let progressFrame = 0;

/** Sharpening radius in mm. */
const SHARPEN_MM = 2;

/** A solve job for the given board settings, in the given style. */
function buildJob(s: Settings, style: StyleParams, lum: Float32Array, importance: Float32Array | null) {
  const grid = RES % style.grid === 0 ? style.grid : RES;
  const k = RES / grid;
  const mmPerPx = (s.boardCm * 10) / grid;
  let photo = stretch(downsample(lum, RES, k), grid, s.shape, style.levels);
  if (style.gamma !== 1) photo = photo.map((v) => Math.pow(v, style.gamma));
  if (style.sharpen > 0) photo = sharpen(photo, grid, style.sharpen, SHARPEN_MM / mmPerPx);
  const ns = getNails(s);
  const scale = grid - 1;
  return {
    res: grid,
    target: toTarget(photo, grid, s.shape, s.darkBoard),
    nails: Float32Array.from(ns.flatMap((n) => [n.x * scale, n.y * scale])),
    edges: Uint8Array.from(ns.map((n) => n.edges)),
    minSkip: s.minSkip,
    // Share of a grid pixel one string covers: thread width ÷ pixel width.
    weight: Math.min(1, s.threadMm / mmPerPx / style.density),
    over: style.over,
    importance: importance ? downsample(importance, RES, k) : null,
    lines: s.lines,
    prefix: Uint16Array.of(0),
  };
}

function scheduleSolve(delay = 180) {
  clearTimeout(solveTimer);
  solveTimer = window.setTimeout(runSolve, delay);
}

async function runSolve() {
  const { project } = store.get();
  await refreshPhoto(project);
  if (!targetLum) return;
  const useFaces = store.get().prefs.faces;
  if (useFaces && !faces && photoImg && project.image) findFaces(photoImg, clampCrop(project.image.crop, photoImg.naturalWidth, photoImg.naturalHeight));
  const importance = useFaces && faces ? (await faces).weights : null;
  if (store.get().project !== project) return; // changed while detecting; a newer solve is scheduled
  const job = buildJob(project.settings, project.settings, targetLum, importance);
  store.set({ solve: { running: true, ms: 0, exhausted: false, error: null } });
  try {
    const result = await solver.run(job, (seq) => {
      cancelAnimationFrame(progressFrame);
      progressFrame = requestAnimationFrame(() => store.project({ seq: [...seq], step: 0 }));
    });
    cancelAnimationFrame(progressFrame);
    store.set((st) => ({
      project: { ...st.project, seq: result.seq, step: 0, model: MODEL },
      solve: { running: false, ms: result.ms, exhausted: result.exhausted, error: null },
    }));
  } catch (e) {
    if (e instanceof Cancelled) return;
    store.set({ solve: { running: false, ms: 0, exhausted: false, error: (e as Error).message } });
  }
}

// ---- Guarding build progress ------------------------------------------------

function confirmReset(): Promise<boolean> {
  const { project } = store.get();
  if (project.step === 0) return Promise.resolve(true);
  const dialog = $<HTMLDialogElement>('confirm');
  if (dialog.open) return Promise.resolve(false);
  $('confirmBody').textContent = t('confirmResetBody', { n: num(project.step) });
  dialog.returnValue = '';
  dialog.showModal();
  return new Promise((r) => dialog.addEventListener('close', () => r(dialog.returnValue === 'ok'), { once: true }));
}

/** Apply a change that invalidates the sequence, asking first if a build is under way. */
async function changeDesign(apply: () => void) {
  if (!(await confirmReset())) {
    render(store.get());
    return;
  }
  stopPlaying();
  apply();
  store.project({ step: 0 });
  scheduleSolve();
}

// ---- Images ----------------------------------------------------------------

async function useImageFile(file: File) {
  if (!file.type.startsWith('image/')) return toast(t('badImage'));
  try {
    const src = await fileToDataUrl(file);
    await changeDesign(() =>
      store.project({ image: { src, name: file.name || 'image', crop: DEFAULT_CROP, adjust: DEFAULT_ADJUST }, seq: [] }),
    );
  } catch {
    toast(t('badImage'));
  }
}

$('fileInput').addEventListener('change', (e) => {
  const input = e.target as HTMLInputElement;
  const f = input.files?.[0];
  input.value = '';
  if (f) useImageFile(f);
});
const pickImage = () => $('fileInput').click();
$('chooseBtn').addEventListener('click', pickImage);
$('replaceBtn').addEventListener('click', pickImage);
$('emptyPick').addEventListener('click', pickImage);

/** Public-domain sample (Mona Lisa) so the app can be tried without a photo. */
async function useSample() {
  const blob = await fetch(`${import.meta.env.BASE_URL}sample.jpg`).then((r) => r.blob());
  const src = await fileToDataUrl(blob);
  await changeDesign(() =>
    store.project({ image: { src, name: 'Mona Lisa', crop: { cx: 0.5, cy: 0.37, zoom: 1.7 }, adjust: { brightness: 5, contrast: 25 } }, seq: [] }),
  );
}
$('sampleBtn').addEventListener('click', useSample);

$('cropBtn').addEventListener('click', async () => {
  const { project } = store.get();
  if (!project.image) return;
  await refreshPhoto(project);
  if (!photoImg) return;
  const result = await openCropper(photoImg, project.settings.shape, project.image.crop, project.image.adjust);
  if (result) {
    await changeDesign(() => store.project({ image: { ...store.get().project.image!, ...result } }));
  }
});

// Drag & drop and paste anywhere.
let dragDepth = 0;
window.addEventListener('dragenter', (e) => {
  if (!e.dataTransfer?.types.includes('Files')) return;
  dragDepth++;
  $('dropOverlay').hidden = false;
});
window.addEventListener('dragleave', () => {
  if (--dragDepth <= 0) {
    dragDepth = 0;
    $('dropOverlay').hidden = true;
  }
});
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => {
  e.preventDefault();
  dragDepth = 0;
  $('dropOverlay').hidden = true;
  const f = e.dataTransfer?.files[0];
  if (!f) return;
  if (f.name.endsWith('.json')) openProjectFile(f);
  else useImageFile(f);
});
window.addEventListener('paste', (e) => {
  const item = [...(e.clipboardData?.items ?? [])].find((i) => i.type.startsWith('image/'));
  const f = item?.getAsFile();
  if (f) useImageFile(f);
});

// ---- Design controls --------------------------------------------------------

const settingFields = [...document.querySelectorAll<HTMLElement>('#designPanel .field')].map((el) => {
  const key = el.dataset.key as keyof typeof LIMITS;
  const [min, max, step] = LIMITS[key];
  return new Field(el, {
    min, max, step,
    get: () => store.get().project.settings[key],
    set: (v) => {
      if (v === store.get().project.settings[key]) return;
      // Every setting changes which strings win, so all of them re-solve.
      changeDesign(() => store.settings({ [key]: v }));
    },
  });
});

const speedField = new Field(document.querySelector<HTMLElement>('#buildPanel .field')!, {
  min: 1, max: 20, step: 0.5,
  get: () => store.get().prefs.speed,
  set: (v) => {
    store.prefs({ speed: v });
    if (store.get().playing) startPlaying();
  },
});

document.querySelectorAll<HTMLButtonElement>('#shapeSeg button').forEach((b) =>
  b.addEventListener('click', () => {
    const shape = b.dataset.shape as Settings['shape'];
    if (shape !== store.get().project.settings.shape) changeDesign(() => store.settings({ shape, startDeg: -90 }));
  }),
);
document.querySelectorAll<HTMLButtonElement>('#boardSeg button').forEach((b) =>
  b.addEventListener('click', () => {
    const darkBoard = b.dataset.dark === '1';
    if (darkBoard !== store.get().project.settings.darkBoard) changeDesign(() => store.settings({ darkBoard }));
  }),
);
document.querySelectorAll<HTMLButtonElement>('#views button').forEach((b) =>
  b.addEventListener('click', () => store.prefs({ view: b.dataset.view as View })),
);
document.querySelectorAll<HTMLButtonElement>('.mode-switch button').forEach((b) =>
  b.addEventListener('click', () => setMode(b.dataset.mode as State['mode'])),
);

function setMode(mode: State['mode']) {
  if (mode === 'build' && store.get().project.seq.length < 2) return toast(t('nothingYet'));
  if (mode === 'design') stopPlaying();
  store.set({ mode });
}

$('primaryBtn').addEventListener('click', () => setMode(store.get().mode === 'design' ? 'build' : 'design'));

$('langBtn').addEventListener('click', () => {
  store.prefs({ lang: store.get().prefs.lang === 'en' ? 'tr' : 'en' });
});
$('themeBtn').addEventListener('click', () => {
  store.prefs({ theme: store.get().prefs.theme === 'dark' ? 'light' : 'dark' });
});

// Bottom sheet on phones.
$('sheetHandle').addEventListener('click', () => $('inspector').classList.toggle('open'));

// ---- Build mode -------------------------------------------------------------

let playTimer = 0;

function goTo(step: number, announce = true) {
  const { project } = store.get();
  const last = Math.max(0, project.seq.length - 1);
  const s = Math.min(last, Math.max(0, step));
  if (s === project.step) return;
  store.project({ step: s });
  if (announce && store.get().prefs.voice && s < last) speak(String(project.seq[s + 1] + 1));
}

function startPlaying() {
  clearInterval(playTimer);
  const { project } = store.get();
  if (project.step >= project.seq.length - 1) goTo(0, false);
  store.set({ playing: true });
  const tick = () => {
    const st = store.get();
    if (st.project.step >= st.project.seq.length - 1) return stopPlaying();
    goTo(st.project.step + 1);
  };
  playTimer = window.setInterval(tick, store.get().prefs.speed * 1000);
}

function stopPlaying() {
  clearInterval(playTimer);
  if (store.get().playing) store.set({ playing: false });
}

const togglePlay = () => (store.get().playing ? stopPlaying() : startPlaying());
$('playBtn').addEventListener('click', togglePlay);
$('prevBtn').addEventListener('click', () => { stopPlaying(); goTo(store.get().project.step - 1); });
$('nextBtn').addEventListener('click', () => goTo(store.get().project.step + 1));
$('nextNum').addEventListener('click', () => goTo(store.get().project.step + 1));
$('scrub').addEventListener('input', (e) => { stopPlaying(); goTo(Number((e.target as HTMLInputElement).value), false); });
$('restartBtn').addEventListener('click', () => { stopPlaying(); goTo(0, false); });
$<HTMLInputElement>('voiceToggle').addEventListener('change', (e) => store.prefs({ voice: (e.target as HTMLInputElement).checked }));
$<HTMLInputElement>('faceToggle').addEventListener('change', (e) => {
  const on = (e.target as HTMLInputElement).checked;
  changeDesign(() => store.prefs({ faces: on }));
});
if (!canSpeak()) $('voiceToggle').closest('label')!.hidden = true;

window.addEventListener('keydown', (e) => {
  const tag = (e.target as HTMLElement).tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || document.querySelector('dialog[open]')) return;
  if (e.key === 'Escape') closeMenu();
  if (store.get().mode !== 'build') return;
  if (e.key === ' ') { e.preventDefault(); togglePlay(); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); goTo(store.get().project.step + 1); }
  else if (e.key === 'ArrowLeft') { e.preventDefault(); stopPlaying(); goTo(store.get().project.step - 1); }
});

// ---- Export menu --------------------------------------------------------------

const menu = $('exportMenu');
const menuBtn = $('exportBtn');
function closeMenu() {
  menu.hidden = true;
  menuBtn.setAttribute('aria-expanded', 'false');
}
menuBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  menu.hidden = !menu.hidden;
  menuBtn.setAttribute('aria-expanded', String(!menu.hidden));
  if (!menu.hidden) menu.querySelector('button')?.focus();
});
document.addEventListener('click', (e) => { if (!menu.contains(e.target as Node)) closeMenu(); });

menu.addEventListener('click', async (e) => {
  const kind = (e.target as HTMLElement).closest<HTMLElement>('[data-export]')?.dataset.export;
  if (!kind) return;
  closeMenu();
  const { project } = store.get();
  if (kind === 'open') return $('projectInput').click();
  if (kind === 'save') {
    return download(`string-art-project.json`, new Blob([JSON.stringify(toFile(project))], { type: 'application/json' }));
  }
  if (project.seq.length < 2) return toast(t('nothingYet'));
  if (kind === 'pdf') await exportPdf(project);
  else if (kind === 'svg') exportSvg(project);
  else if (kind === 'png') exportPng(project);
  else if (kind === 'link') {
    const hash = await toShareHash(project);
    if (hash.length > MAX_LINK) return toast(t('linkTooLong'));
    const url = location.origin + location.pathname + hash;
    await navigator.clipboard.writeText(url).then(() => toast(t('linkCopied')), () => prompt('', url));
  }
});

async function openProjectFile(f: File) {
  try {
    loadProject(fromData(JSON.parse(await f.text())));
  } catch {
    toast(t('badFile'));
  }
}
$('projectInput').addEventListener('change', (e) => {
  const input = e.target as HTMLInputElement;
  const f = input.files?.[0];
  input.value = '';
  if (f) openProjectFile(f);
});

async function loadProject(p: Project) {
  if (!(await confirmReset())) return;
  stopPlaying();
  store.set({ project: p, mode: 'design', solve: { running: false, ms: 0, exhausted: false, error: null } });
  await refreshPhoto(p);
  if (p.seq.length < 2 && p.image) scheduleSolve(0);
  render(store.get());
}

// ---- Variations ---------------------------------------------------------------

const variationClient = new SolverClient();
let variationRun = 0;

interface Variation {
  label: string;
  params: StyleParams;
  /** Already solved (the card "More like this" was opened from). */
  done?: SolveResult;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round2 = (v: number) => Math.round(v * 100) / 100;
/** Standard normal sample (Box–Muller). */
const gauss = () => Math.sqrt(-2 * Math.log(1 - Math.random())) * Math.cos(2 * Math.PI * Math.random());

/** A random style near `p`. */
function mutate(p: StyleParams): StyleParams {
  const grids = [200, 300, 600];
  return {
    grid: Math.random() < 0.6 ? p.grid : grids[Math.floor(Math.random() * grids.length)],
    over: round2(clamp(p.over * Math.exp(0.5 * gauss()), 0.1, 1)),
    sharpen: round2(clamp(p.sharpen + 0.6 * gauss(), 0, 3)),
    density: round2(clamp(p.density * Math.exp(0.35 * gauss()), 0.6, 4)),
    levels: clamp(Math.round((p.levels + gauss()) * 2) / 2, 0, 5),
    gamma: round2(clamp(p.gamma * Math.exp(0.2 * gauss()), 0.5, 2)),
  };
}

const styleName = (p: StyleParams) => {
  const st = STYLES.find((t) => (['grid', 'over', 'sharpen', 'density', 'levels', 'gamma'] as const).every((k) => t[k] === p[k]));
  return st ? t(`style_${st.id}` as Key) : null;
};

async function openVariations(list?: Variation[]) {
  const { project } = store.get();
  await refreshPhoto(project);
  if (!targetLum) return toast(t('nothingYet'));
  const lum = targetLum;
  const dialog = $<HTMLDialogElement>('variations');
  const grid = $('variationsGrid');
  const s = project.settings;
  const run = ++variationRun;
  variationClient.cancel();
  const items: Variation[] = list ?? STYLES.map(({ id, ...params }) => ({ label: t(`style_${id}` as Key), params }));

  grid.innerHTML = '';
  grid.scrollTop = 0;
  const cards = items.map((item) => {
    const card = document.createElement('div');
    const isCurrent = (['grid', 'over', 'sharpen', 'density', 'levels', 'gamma'] as const).every((k) => item.params[k] === s[k]);
    card.className = 'variation' + (s.shape === 'square' ? ' square' : '') + (isCurrent ? ' current' : '');
    const pick = document.createElement('button');
    pick.type = 'button';
    pick.className = 'variation-pick';
    pick.disabled = true;
    const c = document.createElement('canvas');
    c.width = c.height = 400;
    pick.append(c);
    pick.insertAdjacentHTML('beforeend', `<b>${item.label}</b><small>${t('variationsSolving')}</small>`);
    const p = item.params;
    pick.title = `grid ${p.grid} · over ${p.over} · sharpen ${p.sharpen} · density ${p.density} · levels ${p.levels} · gamma ${p.gamma}`;
    const more = document.createElement('button');
    more.type = 'button';
    more.className = 'link muted';
    more.textContent = t('moreLikeThis');
    more.disabled = true;
    card.append(pick, more);
    grid.append(card);
    return { item, pick, more, c };
  });
  if (!dialog.open) {
    dialog.returnValue = '';
    dialog.showModal();
    dialog.addEventListener('close', () => { variationRun++; variationClient.cancel(); }, { once: true });
  }

  const importance = store.get().prefs.faces && faces ? (await faces).weights : null;
  const ns = getNails(s);
  let n = 0;
  for (const card of cards) {
    if (variationRun !== run || !dialog.open) return;
    let result = card.item.done;
    if (!result) {
      try {
        result = await variationClient.run(buildJob(s, card.item.params, lum, importance), () => {});
      } catch (e) {
        if (e instanceof Cancelled) return;
        throw e;
      }
    }
    if (variationRun !== run) return;
    const done = result;
    const snap = Board2D.snapshot({ settings: s, nails: ns, seq: done.seq, upto: done.seq.length - 1, guide: false, view: 'thread', photo: null }, 400);
    card.c.getContext('2d')!.drawImage(snap, 0, 0);
    card.pick.querySelector('small')!.textContent = `${num(done.seq.length - 1)} ${t('stringsWord')} · ${num(threadLength(ns, done.seq, s.boardCm))} m`;
    card.pick.disabled = card.more.disabled = false;
    card.pick.addEventListener('click', async () => {
      dialog.close();
      if (!(await confirmReset())) return;
      stopPlaying();
      store.set((st) => ({
        project: { ...st.project, settings: { ...st.project.settings, ...card.item.params }, seq: done.seq, step: 0, model: MODEL },
        solve: { running: false, ms: done.ms, exhausted: done.exhausted, error: null },
      }));
    });
    card.more.addEventListener('click', () => {
      const base = card.item;
      const seen = new Set([JSON.stringify(base.params)]);
      const kids: Variation[] = [];
      for (let tries = 0; kids.length < 8 && tries < 100; tries++) {
        const params = mutate(base.params);
        const key = JSON.stringify(params);
        if (seen.has(key)) continue;
        seen.add(key);
        kids.push({ label: `${base.label} · ${kids.length + 1}`, params });
      }
      openVariations([{ ...base, done }, ...kids]);
    });
    n++;
  }
  return n;
}
$('variationsBtn').addEventListener('click', () => openVariations());

// ---- Toast ------------------------------------------------------------------

let toastTimer = 0;
function toast(msg: string) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => el.classList.remove('show'), 2600);
}

// ---- Rendering ----------------------------------------------------------------

const board2d = new Board2D($('layer2d'));
let board3d: Board3D | null = null;
let loading3d = false;

async function ensure3d() {
  if (board3d || loading3d) return;
  loading3d = true;
  const { Board3D } = await import('./render/board3d');
  board3d = new Board3D($('layer3d'));
  loading3d = false;
  render(store.get());
}

function setSelected(selector: string, pick: (b: HTMLElement) => boolean) {
  document.querySelectorAll<HTMLElement>(selector).forEach((b) => b.setAttribute('aria-selected', String(pick(b))));
}

let lastLang = '';
function render(st: State) {
  const { project: p, prefs, mode } = st;
  const s = p.settings;
  const ns = getNails(s);
  const total = Math.max(0, p.seq.length - 1);
  const build = mode === 'build';

  // Language + theme
  if (prefs.lang !== lastLang) {
    lastLang = prefs.lang;
    setLang(prefs.lang);
    translate();
    settingFields.forEach((f) => f.translate());
    speedField.translate();
    $('langBtn').textContent = prefs.lang === 'en' ? 'TR' : 'EN';
  }
  document.documentElement.dataset.theme = prefs.theme;
  $('themeBtn').innerHTML = prefs.theme === 'dark' ? icons.sun : icons.moon;
  $('themeBtn').title = t(prefs.theme === 'dark' ? 'themeLight' : 'themeDark');

  app.dataset.mode = mode;
  app.dataset.board = s.darkBoard ? 'dark' : 'light';
  setSelected('.mode-switch button', (b) => b.dataset.mode === mode);
  setSelected('#views button', (b) => b.dataset.view === prefs.view);
  setSelected('#shapeSeg button', (b) => b.dataset.shape === s.shape);
  setSelected('#boardSeg button', (b) => (b.dataset.dark === '1') === s.darkBoard);
  $('primaryBtn').textContent = t(build ? 'backToDesign' : 'buildThis');

  // Image section
  const hasImage = !!p.image;
  $('imageRow').hidden = !hasImage;
  $('chooseBtn').hidden = hasImage;
  $('chooseBtn').innerHTML = `${icons.image}<span>${t('choosePhoto')}</span>`;
  $('imageName').textContent = p.image?.name || '—';
  $('faceRow').hidden = !hasImage;
  $<HTMLInputElement>('faceToggle').checked = prefs.faces;
  $('faceInfo').textContent = !prefs.faces
    ? ''
    : faceState === 'finding'
      ? t('facesFinding')
      : faceState === 'failed'
        ? t('facesFailed')
        : faceState === 'done'
          ? faceCount === 0
            ? t('facesNone')
            : t(faceCount === 1 ? 'facesFound' : 'facesFoundMany', { n: faceCount })
          : '';
  $('empty').hidden = hasImage || p.seq.length > 1;

  settingFields.forEach((f) => f.sync());
  speedField.sync();

  // Result stats
  if (total > 0) {
    const use = nailUsage(ns.length, p.seq);
    let busiest = 0;
    for (let i = 1; i < use.length; i++) if (use[i] > use[busiest]) busiest = i;
    $('statThread').textContent = `${num(threadLength(ns, p.seq, s.boardCm))} m`;
    $('statNails').textContent = `${num(use.filter((u) => u > 0).length)} / ${num(ns.length)}`;
    $('statBusiest').textContent = `#${busiest + 1} · ${use[busiest]}×`;
    $('statStyle').textContent = styleName(s) ?? t('styleCustom');
  } else {
    ['statThread', 'statNails', 'statBusiest', 'statStyle'].forEach((id) => ($(id).textContent = '–'));
  }

  // Status chip (design mode)
  const status = $('status');
  if (st.solve.error) status.innerHTML = `<span class="err">${st.solve.error}</span>`;
  else if (st.solve.running) {
    const pct = Math.round((total / s.lines) * 100);
    status.innerHTML = `<span class="spin"></span>${t('solving')} <b>${pct}%</b>`;
  } else if (total > 0) {
    const parts = [`<b>${num(total)}</b>&nbsp;${t('stringsWord')}`, `<b>${num(threadLength(ns, p.seq, s.boardCm))} m</b>`];
    if (st.solve.ms) parts.push(t('solvedIn', { s: `<b>${num(st.solve.ms / 1000, 1)} s</b>` }));
    if (st.solve.exhausted) parts.push(t('stoppedEarly', { n: num(total) }));
    status.innerHTML = parts.join('<span style="opacity:.4">·</span>');
  } else status.innerHTML = '';

  // Build panel + player
  const step = Math.min(p.step, total);
  const next = p.seq[step + 1];
  const done = step >= total;
  $('nextNum').textContent = done ? '✓' : String(next + 1);
  $('nextFrom').textContent = done ? t('finished') : t('fromNail', { n: p.seq[step] + 1 });
  $('queue').innerHTML = p.seq.slice(step + 2, step + 8).map((n) => `<span>${n + 1}</span>`).join('');
  $('stepText').textContent = t('stepOf', { a: num(step), b: num(total) });
  $('stepBar').style.width = `${total ? (step / total) * 100 : 0}%`;
  $<HTMLInputElement>('voiceToggle').checked = prefs.voice;
  $('playerNext').textContent = done ? '✓' : String(next + 1);
  $('playerFrom').textContent = done ? t('finished') : t('fromNail', { n: p.seq[step] + 1 });
  $('playBtn').innerHTML = st.playing ? icons.pause : icons.play;
  $('playBtn').setAttribute('aria-label', t(st.playing ? 'pause' : 'play'));
  $('prevBtn').innerHTML = icons.prev;
  $('nextBtn').innerHTML = icons.next;
  const scrub = $<HTMLInputElement>('scrub');
  scrub.max = String(total);
  scrub.value = String(step);
  scrub.style.setProperty('--fill', `${total ? (step / total) * 100 : 0}%`);
  $('scrubText').textContent = `${num(step)} / ${num(total)}`;

  // Board
  const upto = build ? step : total;
  const is3d = prefs.view === '3d';
  $('layer2d').hidden = is3d;
  $('layer3d').hidden = !is3d;
  if (is3d) {
    ensure3d();
    board3d?.start();
    board3d?.update({ settings: s, nails: ns, seq: p.seq, upto });
  } else {
    board3d?.stop();
    board2d.update({
      settings: s,
      nails: ns,
      seq: p.seq,
      upto,
      guide: build,
      view: prefs.view === '3d' ? 'thread' : prefs.view,
      photo: photoCanvas,
    });
  }
}

store.subscribe((st, prev) => {
  if (st.project.image !== prev.project.image) refreshPhoto(st.project).then(() => render(store.get()));
  render(st);
});

// ---- Boot ---------------------------------------------------------------------

$('empty').querySelector('.empty-icon')!.innerHTML = icons.image;
document.querySelector('.brand-mark')!.innerHTML = icons.logo;
document.querySelector('#exportBtn .chev')!.innerHTML = icons.chevron;
printBanner();

(async () => {
  const shared = await fromShareHash(location.hash).catch(() => null);
  if (shared) {
    history.replaceState(null, '', location.pathname + location.search);
    await loadProject(shared);
    return;
  }
  const { project } = store.get();
  await refreshPhoto(project).catch(() => store.project({ image: null }));
  render(store.get());
  if (project.image && project.seq.length < 2) scheduleSolve(0);
  if (new URLSearchParams(location.search).has('sample')) useSample();
})();
