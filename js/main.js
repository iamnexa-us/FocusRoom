// Focus Room — bootstrap. Wires store, timer engine, audio, scenes and views together.
import { createStore } from './core/store.js';
import * as A from './core/actions.js';
import { createPomodoro } from './features/timer.js';
import { createAudioEngine } from './audio/engine.js';
import { createSceneRenderer } from './scenes/renderer.js';
import { mountIcons, $, prefersReducedMotion } from './ui/dom.js';
import { createTimerView } from './ui/timer-view.js';
import { createMixerView } from './ui/mixer.js';
import { createTasksView } from './ui/tasks-view.js';
import { createJournalView } from './ui/journal.js';
import { createAppShell } from './ui/app.js';
import { openSettings } from './ui/settings.js';
import { toast } from './ui/toast.js';
import { notify, requestNotifyPermission } from './core/notify.js';
import { fmtClock, fmtMinutes } from './core/format.js';
import { MODE_META, LAYERS, THEME_META } from './core/constants.js';

mountIcons(document);

const store = createStore();
const audio = createAudioEngine();
const renderer = createSceneRenderer($('#scene'), { reducedMotion: prefersReducedMotion() });

const engine = createPomodoro({
  settings: store.get().settings,
  hooks: {
    onChange: (snap) => {
      timerView.render(snap);
      A.saveTimer(store, snap);
      updateTitle(snap);
      shell.activity();
    },
    onTick: (snap) => {
      timerView.render(snap);
      updateTitle(snap);
    },
    onComplete: handleComplete,
    onAbandon: handleAbandon,
  },
});

const stage = $('section[data-view="room"]');
const journalRoot = $('section[data-view="journal"]');
const tasksView = createTasksView({ root: $('#tasksPanel'), store });
const journalView = createJournalView({ root: journalRoot, store });
const timerView = createTimerView({ root: stage, store, engine, onPickTask: () => shell.openTasks() });
const mixerView = createMixerView({ root: $('#mixer'), store, audio });

const shell = createAppShell({
  store,
  engine,
  audio,
  renderer,
  journal: journalView,
  tasksView,
  openSettings: () => openSettings({ store, requestNotify: requestNotifyPermission }),
});

/* ---------- sessions ---------- */
function handleComplete(info) {
  const s = store.get();
  const task = s.tasks.find((t) => t.id === s.activeTaskId);
  const isFocus = info.mode === 'focus';
  A.addSession(store, {
    mode: info.mode,
    startedAt: info.startedAt,
    endedAt: info.endedAt,
    plannedMin: info.plannedMin,
    elapsedMin: info.plannedMin,
    taskId: isFocus && task ? task.id : null,
    taskTitle: isFocus && task ? task.title : '',
    theme: s.theme,
    completed: true,
  });
  if (isFocus && task) A.incrementTaskSpent(store, task.id);

  const snap = engine.snapshot();
  timerView.render(snap);
  A.saveTimer(store, snap);
  updateTitle(snap);

  if (s.settings.chime) audio.chime(isFocus ? 'focus-end' : 'break-end');
  stage.classList.remove('is-celebrating');
  void stage.offsetWidth; // restart the animation
  stage.classList.add('is-celebrating');
  setTimeout(() => stage.classList.remove('is-celebrating'), 1400);
  if (isFocus) {
    const next = MODE_META[info.nextMode].label.toLowerCase();
    if (s.settings.notifications) notify('Focus session complete', `Time for a ${next}.`);
    toast(`${info.plannedMin} min focused · time for a ${next}`, { iconName: 'target', duration: 6000 });
  } else {
    if (s.settings.notifications) notify('Break over', 'Ready for the next focus session?');
    toast('Break over · ready to focus?', { iconName: 'coffee', duration: 6000 });
  }
  shell.activity();
}

function handleAbandon(info) {
  if (info.mode !== 'focus' || info.elapsedMs < 60000) return;
  const s = store.get();
  const task = s.tasks.find((t) => t.id === s.activeTaskId);
  const min = Math.round(info.elapsedMs / 60000);
  A.addSession(store, {
    mode: 'focus',
    startedAt: info.startedAt,
    endedAt: info.endedAt,
    plannedMin: info.plannedMin,
    elapsedMin: min,
    taskId: task?.id ?? null,
    taskTitle: task?.title ?? '',
    theme: s.theme,
    completed: false,
  });
  toast(`Logged ${fmtMinutes(min)} of an unfinished session`, { iconName: 'history' });
}

/* ---------- title ---------- */
function updateTitle(snap) {
  const base = 'Focus Room';
  if (snap.status === 'running') document.title = `${fmtClock(snap.remainingMs)} · ${MODE_META[snap.mode].label} — ${base}`;
  else if (snap.status === 'paused') document.title = `⏸ ${fmtClock(snap.remainingMs)} · ${MODE_META[snap.mode].label} — ${base}`;
  else document.title = base;
}

/* ---------- audio sync (needs a user gesture the first time) ---------- */
function syncAudio() {
  if (!audio.ready) return;
  const m = store.get().mixer;
  for (const name of LAYERS) audio.setLayer(name, m.layers[name] || 0);
  audio.setMaster(m.master, { muted: m.muted });
}
const unlock = () => {
  audio.ensure();
  syncAudio();
};
window.addEventListener('pointerdown', unlock, { once: true });
window.addEventListener('keydown', unlock, { once: true });
store.on('mixer', syncAudio);

/* ---------- initial render ---------- */
function paintAll() {
  const s = store.get();
  shell.applyTheme(s.theme, { initial: true });
  shell.applyView(s.ui.view);
  // The panel always starts closed (state and UI agree).
  if (s.ui.tasksOpen) A.setTasksOpen(store, false);
  else shell.applyTasksOpen(false);
  shell.applyTasksHidden(s.ui.tasksHidden);
  timerView.render(engine.snapshot());
  timerView.renderTask(s);
  tasksView.render(s);
  mixerView.render(s);
  shell.renderToday(s);
  shell.syncMute(s);
  updateTitle(engine.snapshot());
}

paintAll();
// May complete a session that ended while the tab was closed (handled above).
const restored = engine.restoreFrom(store.get().timer);
if (restored.status === 'running') toast('Timer restored — keep going', { iconName: 'history', duration: 2400 });

// Deep link: ?theme=rainy opens straight into an environment.
const linkTheme = new URLSearchParams(location.search).get('theme');
if (linkTheme && linkTheme !== store.get().theme && Object.hasOwn(THEME_META, linkTheme)) shell.setThemeSilent(linkTheme);

// Debug/E2E handle (read-only access to the running app).
Object.defineProperty(window, 'focusRoom', { value: { store, engine, audio, renderer }, enumerable: false });

store.on('settings', (s) => engine.updateSettings(s.settings));
store.on('import', () => rehydrate('Backup imported'));
store.on('reset', () => rehydrate('Fresh start'));

function rehydrate(message) {
  const s = store.get();
  engine.updateSettings(s.settings);
  engine.restoreFrom(s.timer);
  paintAll();
  syncAudio();
  toast(message, { iconName: 'check' });
}

setInterval(() => engine.tick(), 250);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) engine.tick();
});
window.addEventListener('beforeunload', () => store.flush());
