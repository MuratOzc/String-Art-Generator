import type { Shape } from './geometry';
import { DEFAULT_ADJUST, DEFAULT_CROP, type Adjust, type Crop } from './image';
import type { Lang } from './i18n';

export interface Settings {
  shape: Shape;
  nails: number;
  lines: number;
  minSkip: number;
  /** Thread diameter in millimetres. */
  threadMm: number;
  /** Board diameter (or side) in centimetres. */
  boardCm: number;
  /** Light thread on a dark board instead of dark on light. */
  darkBoard: boolean;
  /** Where nail 0 sits; only differs from -90 for version 1 projects. */
  startDeg: number;
  /** Solver grid size in pixels (200, 300 or 600). */
  grid: number;
  /** Error weight where the thread is darker than the photo. */
  over: number;
  /** Sharpening amount applied to the photo before solving. */
  sharpen: number;
  /** How much darker the solver may make the picture: each string counts as 1/density of its real darkness. */
  density: number;
  /** Contrast stretch: % of board pixels clipped to black and to white (0 = off). */
  levels: number;
  /** Photo gamma before solving (> 1 darkens mid-tones). */
  gamma: number;
}

export type StyleParams = Pick<Settings, 'grid' | 'over' | 'sharpen' | 'density' | 'levels' | 'gamma'>;

export interface Style extends StyleParams {
  id: string;
}

const PLAIN: StyleParams = { grid: 300, over: 0.3, sharpen: 1.2, density: 1, levels: 0, gamma: 1 };

/** Solver styles offered by "Try variations"; the first is the default. */
export const STYLES: Style[] = [
  { id: 'balanced', ...PLAIN },
  { id: 'detailed', ...PLAIN, grid: 600, over: 0.6 },
  { id: 'contrast', ...PLAIN, grid: 600, over: 1, levels: 2 },
  { id: 'dense', ...PLAIN, density: 2.5 },
  { id: 'light', ...PLAIN, over: 1, gamma: 0.7 },
  { id: 'shadows', ...PLAIN, gamma: 1.6 },
  { id: 'edges', ...PLAIN, grid: 600, over: 0.6, sharpen: 3 },
  { id: 'soft', ...PLAIN, grid: 200, sharpen: 0 },
  { id: 'denseContrast', ...PLAIN, density: 2.5, levels: 2 },
  { id: 'heavy', ...PLAIN, density: 4 },
  { id: 'fine', ...PLAIN, grid: 600, density: 1.5 },
  { id: 'graphic', ...PLAIN, grid: 600, over: 1, sharpen: 2, levels: 4 },
  { id: 'airy', ...PLAIN, over: 1, gamma: 0.6, levels: 1 },
  { id: 'dramatic', ...PLAIN, over: 0.6, gamma: 1.4, levels: 2 },
  { id: 'portrait', ...PLAIN, grid: 600, over: 0.6, sharpen: 2, gamma: 1.2 },
  { id: 'darkSoft', ...PLAIN, grid: 200, sharpen: 0, density: 2, gamma: 1.3 },
];

export interface ImageState {
  src: string;
  name: string;
  crop: Crop;
  adjust: Adjust;
}

export interface Project {
  settings: Settings;
  image: ImageState | null;
  /** Nail indices, 0-based; seq[0] is where the thread is tied on. */
  seq: number[];
  /** Build progress: strings done (0..seq.length-1). */
  step: number;
  /** Solver model the sequence was made with (see MODEL). */
  model?: number;
}

/**
 * Bump when the solver or its defaults change enough that saved sequences
 * should be re-solved.
 */
export const MODEL = 4;

export type View = 'thread' | 'photo' | 'split' | '3d';
export type Mode = 'design' | 'build';
export type Theme = 'light' | 'dark';

export interface Prefs {
  lang: Lang;
  theme: Theme;
  view: View;
  voice: boolean;
  /** Seconds per string when auto-advancing. */
  speed: number;
  /** Detect faces and spend more strings on eyes, nose and mouth. */
  faces: boolean;
}

export interface Solve {
  running: boolean;
  ms: number;
  exhausted: boolean;
  error: string | null;
}

export interface State {
  project: Project;
  prefs: Prefs;
  mode: Mode;
  playing: boolean;
  solve: Solve;
}

export const DEFAULT_SETTINGS: Settings = {
  shape: 'circle',
  nails: 400,
  lines: 2500,
  minSkip: 33,
  threadMm: 0.5,
  boardCm: 60,
  darkBoard: false,
  startDeg: -90,
  ...PLAIN,
};

export const LIMITS = {
  nails: [60, 600, 4],
  lines: [200, 12000, 100],
  minSkip: [1, 80, 1],
  threadMm: [0.05, 1.5, 0.01],
  boardCm: [15, 150, 1],
} as const;

type Listener = (s: State, prev: State) => void;

const KEY = 'string-art:v2';

function load(): Partial<{ project: Project; prefs: Prefs }> {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? '{}');
  } catch {
    return {};
  }
}

export function createStore(initialPrefs: Prefs) {
  const saved = load();
  // Projects from an older model keep their photo and board, take the
  // current thread defaults and are re-solved.
  if (saved.project && saved.project.model !== MODEL) {
    const { nails, lines, minSkip, threadMm } = DEFAULT_SETTINGS;
    saved.project = {
      ...saved.project,
      settings: { ...saved.project.settings, nails, lines, minSkip, threadMm, ...PLAIN },
      seq: [],
      step: 0,
      model: MODEL,
    };
  }
  let state: State = {
    project: {
      model: MODEL,
      settings: { ...DEFAULT_SETTINGS, ...saved.project?.settings },
      image: saved.project?.image
        ? { ...saved.project.image, crop: saved.project.image.crop ?? DEFAULT_CROP, adjust: saved.project.image.adjust ?? DEFAULT_ADJUST }
        : null,
      seq: saved.project?.seq ?? [],
      step: saved.project?.step ?? 0,
    },
    prefs: { ...initialPrefs, ...saved.prefs },
    mode: 'design',
    playing: false,
    solve: { running: false, ms: 0, exhausted: false, error: null },
  };
  const listeners = new Set<Listener>();
  let saveTimer = 0;

  const persist = () => {
    clearTimeout(saveTimer);
    saveTimer = window.setTimeout(() => {
      try {
        localStorage.setItem(KEY, JSON.stringify({ project: state.project, prefs: state.prefs }));
      } catch {
        // Storage full or blocked: the session still works, it just won't survive a reload.
      }
    }, 300);
  };

  return {
    get: () => state,
    set(patch: Partial<State> | ((s: State) => Partial<State>)) {
      const prev = state;
      state = { ...state, ...(typeof patch === 'function' ? patch(state) : patch) };
      if (state.project !== prev.project || state.prefs !== prev.prefs) persist();
      listeners.forEach((l) => l(state, prev));
    },
    project(patch: Partial<Project>) {
      this.set((s) => ({ project: { ...s.project, ...patch } }));
    },
    settings(patch: Partial<Settings>) {
      this.set((s) => ({ project: { ...s.project, settings: { ...s.project.settings, ...patch } } }));
    },
    prefs(patch: Partial<Prefs>) {
      this.set((s) => ({ prefs: { ...s.prefs, ...patch } }));
    },
    subscribe(l: Listener) {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
}

export type Store = ReturnType<typeof createStore>;
