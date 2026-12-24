// All state mutations live here as small, testable functions: `action(store, …)`.
import { dayKey, uid, clamp } from './format.js';
import { defaultState, THEMES } from './store.js';
import { DEFAULT_LAYER_VOLUME } from './constants.js';

/* ---------- theme, settings, UI ---------- */

export function setTheme(store, theme) {
  if (!THEMES.includes(theme)) return;
  store.commit('theme', (s) => {
    s.theme = theme;
  });
}

export function setSettings(store, patch) {
  store.commit('settings', (s) => {
    Object.assign(s.settings, patch);
  });
}

export function setView(store, view) {
  store.commit('view', (s) => {
    s.ui.view = view === 'journal' ? 'journal' : 'room';
  });
}

export function setTasksOpen(store, open) {
  store.commit('tasks:open', (s) => {
    s.ui.tasksOpen = !!open;
  });
}

export function toggleTasksHidden(store) {
  store.commit('tasks:hidden', (s) => {
    s.ui.tasksHidden = !s.ui.tasksHidden;
  });
}

/* ---------- tasks ---------- */

const byOrder = (a, b) => a.order - b.order || a.createdAt - b.createdAt;

export function tasksForDay(state, day = dayKey()) {
  return state.tasks.filter((t) => t.day === day).sort(byOrder);
}

export function backlogTasks(state, today = dayKey()) {
  return state.tasks.filter((t) => !t.done && t.day < today).sort(byOrder);
}

export function openTasks(state) {
  return state.tasks.filter((t) => !t.done);
}

export function addTask(store, { title, estimate = 1, day = dayKey() } = {}) {
  const clean = String(title || '').trim().slice(0, 200);
  if (!clean) return null;
  let created = null;
  store.commit('tasks', (s) => {
    const maxOrder = s.tasks.filter((t) => t.day === day).reduce((m, t) => Math.max(m, t.order), 0);
    created = {
      id: uid(),
      title: clean,
      done: false,
      day,
      estimate: clamp(Math.round(estimate) || 1, 1, 12),
      spent: 0,
      createdAt: Date.now(),
      completedAt: null,
      order: maxOrder + 1,
    };
    s.tasks.push(created);
    const hasActive = s.tasks.some((t) => t.id === s.activeTaskId && !t.done);
    if (!hasActive) s.activeTaskId = created.id;
  });
  return created;
}

export function toggleTask(store, id) {
  store.commit('tasks', (s) => {
    const t = s.tasks.find((x) => x.id === id);
    if (!t) return;
    t.done = !t.done;
    t.completedAt = t.done ? Date.now() : null;
    if (t.done && s.activeTaskId === id) {
      const next = openTasks(s).filter((x) => x.day === dayKey()).sort(byOrder)[0] || null;
      s.activeTaskId = next ? next.id : null;
    }
  });
}

/** @returns the removed task (for undo) */
export function deleteTask(store, id) {
  let removed = null;
  store.commit('tasks', (s) => {
    const i = s.tasks.findIndex((x) => x.id === id);
    if (i >= 0) {
      removed = s.tasks[i];
      s.tasks.splice(i, 1);
      if (s.activeTaskId === id) s.activeTaskId = null;
    }
  });
  return removed;
}

export function restoreTask(store, task) {
  if (!task) return;
  store.commit('tasks', (s) => {
    if (!s.tasks.some((t) => t.id === task.id)) s.tasks.push({ ...task });
  });
}

export function setActiveTask(store, id) {
  store.commit('tasks', (s) => {
    s.activeTaskId = s.tasks.some((t) => t.id === id && !t.done) ? id : null;
  });
}

export function renameTask(store, id, title) {
  const clean = String(title || '').trim().slice(0, 200);
  if (!clean) return;
  store.commit('tasks', (s) => {
    const t = s.tasks.find((x) => x.id === id);
    if (t) t.title = clean;
  });
}

export function setTaskEstimate(store, id, n) {
  store.commit('tasks', (s) => {
    const t = s.tasks.find((x) => x.id === id);
    if (t) t.estimate = clamp(Math.round(n) || 1, 1, 12);
  });
}

export function incrementTaskSpent(store, id, n = 1) {
  if (!id) return;
  store.commit('tasks', (s) => {
    const t = s.tasks.find((x) => x.id === id);
    if (t) t.spent += n;
  });
}

/** Move task `from` before task `to` (or to the end when `to` is null) within `day`. */
export function reorderTask(store, { day, from, to }) {
  if (!from || from === to) return;
  store.commit('tasks', (s) => {
    const list = s.tasks.filter((t) => t.day === day).sort(byOrder);
    const fromIdx = list.findIndex((t) => t.id === from);
    if (fromIdx < 0) return;
    const [moved] = list.splice(fromIdx, 1);
    let toIdx = to ? list.findIndex((t) => t.id === to) : list.length;
    if (toIdx < 0) toIdx = list.length;
    list.splice(toIdx, 0, moved);
    list.forEach((t, i) => {
      t.order = i + 1;
    });
  });
}

export function clearCompleted(store, day = dayKey()) {
  store.commit('tasks', (s) => {
    s.tasks = s.tasks.filter((t) => !(t.day === day && t.done));
  });
}

export function bringBacklogToToday(store) {
  const today = dayKey();
  store.commit('tasks', (s) => {
    const backlog = s.tasks.filter((t) => !t.done && t.day < today);
    let maxOrder = s.tasks.filter((t) => t.day === today).reduce((m, t) => Math.max(m, t.order), 0);
    for (const t of backlog) {
      t.day = today;
      t.order = ++maxOrder;
    }
  });
}

/* ---------- sessions ---------- */

export function addSession(store, session = {}) {
  let created = null;
  store.commit('sessions', (s) => {
    created = {
      id: uid(),
      mode: 'focus',
      startedAt: Date.now(),
      endedAt: Date.now(),
      plannedMin: 0,
      elapsedMin: 0,
      taskId: null,
      taskTitle: '',
      theme: s.theme,
      completed: true,
      ...session,
    };
    s.sessions.push(created);
  });
  return created;
}

export function deleteSession(store, id) {
  store.commit('sessions', (s) => {
    s.sessions = s.sessions.filter((x) => x.id !== id);
  });
}

/* ---------- mixer ---------- */

export function setLayerVolume(store, layer, volume) {
  const v = clamp(Number(volume) || 0, 0, 1);
  store.commit('mixer', (s) => {
    if (v <= 0) delete s.mixer.layers[layer];
    else {
      s.mixer.layers[layer] = v;
      s.mixer.selected = layer;
    }
  });
}

/** @returns {boolean} whether the layer is now active */
export function toggleLayer(store, layer, volume = DEFAULT_LAYER_VOLUME) {
  let active = false;
  store.commit('mixer', (s) => {
    if ((s.mixer.layers[layer] || 0) > 0) {
      delete s.mixer.layers[layer];
      active = false;
    } else {
      s.mixer.layers[layer] = clamp(Number(volume) || DEFAULT_LAYER_VOLUME, 0, 1);
      s.mixer.selected = layer;
      active = true;
    }
  });
  return active;
}

export function selectLayer(store, layer) {
  store.commit('mixer', (s) => {
    s.mixer.selected = layer;
  });
}

export function setMaster(store, volume) {
  const v = clamp(Number(volume) || 0, 0, 1);
  store.commit('mixer', (s) => {
    s.mixer.master = v;
    if (v > 0) s.mixer.muted = false;
  });
}

export function toggleMuted(store) {
  store.commit('mixer', (s) => {
    s.mixer.muted = !s.mixer.muted;
  });
}

export function clearLayers(store) {
  store.commit('mixer', (s) => {
    s.mixer.layers = {};
  });
}

/* ---------- timer persistence ---------- */

export function saveTimer(store, snapshot) {
  store.commit('timer', (s) => {
    s.timer = snapshot;
  });
}

/* ---------- data ---------- */

export function exportData(store) {
  return JSON.stringify({ app: 'focus-room', version: 1, exportedAt: new Date().toISOString(), ...store.get() }, null, 2);
}

export function importData(store, text) {
  try {
    const data = JSON.parse(text);
    if (!data || typeof data !== 'object' || (!data.settings && !Array.isArray(data.tasks) && !Array.isArray(data.sessions))) {
      throw new Error('Not a Focus Room backup');
    }
    store.replace(data, 'import');
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export function resetAll(store) {
  store.replace(defaultState(), 'reset');
}
