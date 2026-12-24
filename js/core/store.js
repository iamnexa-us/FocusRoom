// Central store: mutable state + typed commits + debounced persistence + events.
import { createBus } from './bus.js';
import { loadState, saveState, browserStorage } from './storage.js';
import { dayKey, debounce } from './format.js';

export const THEMES = ['cozy', 'rainy', 'forest', 'minimal'];
export const MODES = ['focus', 'shortBreak', 'longBreak'];

export const DEFAULT_SETTINGS = Object.freeze({
  focus: 25,
  shortBreak: 5,
  longBreak: 15,
  longBreakInterval: 4,
  autoStartBreaks: false,
  autoStartFocus: false,
  chime: true,
  notifications: false,
  immersion: true,
});

export const DEFAULT_MIXER = Object.freeze({
  master: 0.7,
  muted: false,
  selected: 'rain',
  layers: {},
});

export function defaultState() {
  return {
    version: 1,
    settings: { ...DEFAULT_SETTINGS },
    theme: 'cozy',
    tasks: [],
    activeTaskId: null,
    sessions: [],
    mixer: { ...DEFAULT_MIXER, layers: {} },
    timer: null,
    ui: { view: 'room', tasksOpen: false, tasksHidden: false },
  };
}

const num = (v, fallback = 0) => (Number.isFinite(Number(v)) ? Number(v) : fallback);
const clampNum = (v, lo, hi, fallback) => Math.min(hi, Math.max(lo, num(v, fallback)));

/** Merge raw (possibly old/partial/corrupt) data with defaults. */
export function hydrate(raw) {
  const base = defaultState();
  if (!raw || typeof raw !== 'object') return base;

  const s = { ...base, ...raw };

  s.settings = { ...base.settings, ...(raw.settings && typeof raw.settings === 'object' ? raw.settings : {}) };
  for (const k of ['focus', 'shortBreak', 'longBreak']) s.settings[k] = clampNum(s.settings[k], 1, 180, base.settings[k]);
  s.settings.longBreakInterval = clampNum(s.settings.longBreakInterval, 1, 12, 4);
  for (const k of ['autoStartBreaks', 'autoStartFocus', 'chime', 'notifications', 'immersion']) s.settings[k] = !!s.settings[k];

  s.theme = THEMES.includes(raw.theme) ? raw.theme : base.theme;

  const today = dayKey();
  s.tasks = Array.isArray(raw.tasks)
    ? raw.tasks
        .filter((t) => t && typeof t === 'object' && typeof t.title === 'string' && t.title.trim())
        .map((t) => ({
          id: String(t.id ?? Math.random().toString(36).slice(2)),
          title: t.title.slice(0, 200),
          done: !!t.done,
          day: typeof t.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(t.day) ? t.day : today,
          estimate: clampNum(t.estimate, 1, 12, 1),
          spent: clampNum(t.spent, 0, 999, 0),
          createdAt: num(t.createdAt, Date.now()),
          completedAt: t.completedAt ?? null,
          order: num(t.order, 0),
        }))
    : [];

  s.sessions = Array.isArray(raw.sessions)
    ? raw.sessions
        .filter((x) => x && typeof x === 'object' && Number.isFinite(Number(x.startedAt)))
        .map((x) => ({
          id: String(x.id ?? Math.random().toString(36).slice(2)),
          mode: MODES.includes(x.mode) ? x.mode : 'focus',
          startedAt: Number(x.startedAt),
          endedAt: num(x.endedAt, Number(x.startedAt)),
          plannedMin: clampNum(x.plannedMin, 0, 600, 0),
          elapsedMin: clampNum(x.elapsedMin, 0, 600, 0),
          taskId: x.taskId ?? null,
          taskTitle: typeof x.taskTitle === 'string' ? x.taskTitle : '',
          theme: THEMES.includes(x.theme) ? x.theme : 'cozy',
          completed: !!x.completed,
        }))
    : [];

  s.activeTaskId = s.tasks.some((t) => t.id === s.activeTaskId && !t.done) ? s.activeTaskId : null;

  const rawMixer = raw.mixer && typeof raw.mixer === 'object' ? raw.mixer : {};
  s.mixer = {
    ...base.mixer,
    ...rawMixer,
    master: clampNum(rawMixer.master, 0, 1, base.mixer.master),
    muted: !!rawMixer.muted,
    layers: rawMixer.layers && typeof rawMixer.layers === 'object' ? rawMixer.layers : {},
  };

  s.ui = { ...base.ui, ...(raw.ui && typeof raw.ui === 'object' ? raw.ui : {}) };
  s.ui.view = s.ui.view === 'journal' ? 'journal' : 'room';

  s.timer = raw.timer && typeof raw.timer === 'object' ? raw.timer : null;
  return s;
}

export function createStore({ storage = browserStorage() } = {}) {
  const bus = createBus();
  let state = hydrate(loadState(storage));
  const persist = debounce(() => saveState(storage, state), 150);

  /**
   * Mutate state through a recipe, then persist and emit `<type>` and `change`.
   * @template T
   * @param {string} type
   * @param {(s: T) => void} recipe
   */
  function commit(type, recipe) {
    recipe(state);
    persist();
    bus.emit(type, state);
    bus.emit('change', { type, state });
    return state;
  }

  return {
    get state() {
      return state;
    },
    get: () => state,
    commit,
    on: bus.on,
    /** Replace the whole state (import / reset). */
    replace(next, type = 'replace') {
      state = hydrate(next);
      persist.cancel();
      saveState(storage, state);
      bus.emit(type, state);
      bus.emit('change', { type, state });
    },
    flush() {
      persist.flush();
    },
  };
}
