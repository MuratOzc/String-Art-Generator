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
  /** Where nail 0 sits; only differs from -90 for imported old projects. */
  startDeg: number;
}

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
}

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
  nails: 240,
  lines: 3500,
  minSkip: 20,
  threadMm: 0.25,
  boardCm: 60,
  darkBoard: false,
  startDeg: -90,
};

export const LIMITS = {
  nails: [60, 400, 4],
  lines: [200, 8000, 100],
  minSkip: [1, 60, 1],
  threadMm: [0.1, 1.5, 0.05],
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
  let state: State = {
    project: {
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
