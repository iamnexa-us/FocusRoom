// App shell: theme/view switching, tasks panel, immersion, zen mode, mute, keyboard shortcuts.
import { $, $$, setIcon, isTyping } from './dom.js';
import { isModalOpen } from './modal.js';
import { setTheme, setView, setTasksOpen, toggleTasksHidden, toggleMuted, setLayerVolume } from '../core/actions.js';
import { THEME_META, DEFAULT_LAYER_VOLUME } from '../core/constants.js';
import { computeStats } from '../features/stats.js';
import { fmtMinutes } from '../core/format.js';
import { toast } from './toast.js';
import { icon } from './icons.js';

const THEME_KEYS = { 1: 'cozy', 2: 'rainy', 3: 'forest', 4: 'minimal' };

export function createAppShell({ store, engine, audio, renderer, journal, openSettings, tasksView }) {
  const app = $('#app');
  const themeBtns = $$('.theme-btn');
  const viewBtns = $$('.view-btn');
  const sections = $$('section[data-view]');
  const soundToggle = $('#soundToggle');
  const zenBtn = $('#zenBtn');
  const settingsBtn = $('#settingsBtn');
  const tasksToggle = $('#tasksToggle');
  const tasksClose = $('#tasksClose');
  const backdrop = $('#backdrop');
  const todayEl = $('#todaySummary');
  const metaTheme = $('meta[name="theme-color"]');
  const mqMobile = matchMedia('(max-width: 960px)');

  /* ---------- theme ---------- */
  let suppressThemeToast = false;
  function applyTheme(theme, { initial = false } = {}) {
    document.documentElement.dataset.theme = theme;
    for (const b of themeBtns) {
      const on = b.dataset.themeChoice === theme;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-checked', String(on));
    }
    renderer.setTheme(theme);
    if (metaTheme) metaTheme.content = THEME_META[theme].color;
    if (initial || suppressThemeToast) return;
    const preset = THEME_META[theme].preset;
    const hasLayers = Object.keys(store.get().mixer.layers).length > 0;
    if (preset && !hasLayers) {
      audio.ensure();
      setLayerVolume(store, preset, DEFAULT_LAYER_VOLUME);
    }
    toast(`${THEME_META[theme].label} · ${THEME_META[theme].tagline}`, { iconName: THEME_META[theme].icon, duration: 2200 });
  }
  for (const b of themeBtns) b.addEventListener('click', () => setTheme(store, b.dataset.themeChoice));

  /* ---------- view ---------- */
  function applyView(view) {
    for (const b of viewBtns) {
      const on = b.dataset.viewChoice === view;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-checked', String(on));
    }
    for (const sec of sections) {
      const on = sec.dataset.view === view;
      sec.hidden = !on;
      sec.classList.toggle('is-active', on);
    }
    if (view === 'journal') journal.render(store.get());
  }
  for (const b of viewBtns) b.addEventListener('click', () => setView(store, b.dataset.viewChoice));

  /* ---------- tasks panel ---------- */
  const tasksPanel = $('#tasksPanel');
  // Off-screen or faded-out panels must not be reachable by Tab or screen readers.
  function syncPanelInert() {
    const immersed = app.classList.contains('is-immersed');
    const hidden = mqMobile.matches ? !app.classList.contains('tasks-open') : !!store.get().ui.tasksHidden;
    tasksPanel.inert = immersed || hidden;
  }
  function applyTasksOpen(open) {
    app.classList.toggle('tasks-open', open);
    backdrop.hidden = !open;
    tasksToggle.classList.toggle('is-active', open);
    syncPanelInert();
  }
  function applyTasksHidden(hidden) {
    app.classList.toggle('tasks-hidden', hidden);
    syncPanelInert();
  }
  mqMobile.addEventListener?.('change', syncPanelInert);
  function openTasks() {
    if (mqMobile.matches) setTasksOpen(store, true);
    else {
      if (store.get().ui.tasksHidden) toggleTasksHidden(store);
      tasksView.focusInput();
    }
  }
  tasksToggle.addEventListener('click', () => {
    if (mqMobile.matches) setTasksOpen(store, !store.get().ui.tasksOpen);
    else toggleTasksHidden(store);
  });
  tasksClose.addEventListener('click', () => setTasksOpen(store, false));
  backdrop.addEventListener('click', () => setTasksOpen(store, false));

  /* ---------- immersion ---------- */
  let idleTimer = null;
  function setImmersed(on) {
    app.classList.toggle('is-immersed', on);
    syncPanelInert();
  }
  function scheduleIdle() {
    clearTimeout(idleTimer);
    idleTimer = null;
    const running = engine.snapshot().status === 'running';
    if ((running && store.get().settings.immersion) || document.fullscreenElement) {
      idleTimer = setTimeout(() => setImmersed(true), 8000);
    }
  }
  function activity() {
    if (app.classList.contains('is-immersed')) setImmersed(false);
    scheduleIdle();
  }
  for (const evt of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart']) {
    window.addEventListener(evt, activity, { passive: true });
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (b) b.blur();
  });

  zenBtn.addEventListener('click', () => {
    if (document.fullscreenElement) document.exitFullscreen?.().catch(() => {});
    else document.documentElement.requestFullscreen?.().catch(() => toast('Fullscreen is not available', { iconName: 'alert' }));
    setImmersed(true);
  });
  document.addEventListener('fullscreenchange', () => setIcon(zenBtn, document.fullscreenElement ? 'minimize' : 'maximize'));

  /* ---------- settings ---------- */
  settingsBtn.addEventListener('click', () => openSettings());

  /* ---------- mute ---------- */
  soundToggle.addEventListener('click', () => {
    audio.ensure();
    toggleMuted(store);
  });

  /* ---------- keyboard ---------- */
  function togglePlay() {
    const s = engine.snapshot();
    if (s.status === 'running') engine.pause();
    else {
      audio.ensure();
      engine.start();
    }
  }
  window.addEventListener('keydown', (e) => {
    if (e.repeat || isTyping(e.target) || isModalOpen() || e.metaKey || e.ctrlKey || e.altKey) return;
    switch (e.key) {
      case ' ':
        e.preventDefault();
        togglePlay();
        break;
      case 'r':
      case 'R':
        engine.reset();
        break;
      case 's':
      case 'S':
        engine.skip();
        break;
      case '1':
      case '2':
      case '3':
      case '4':
        setTheme(store, THEME_KEYS[e.key]);
        break;
      case 't':
      case 'T':
        tasksToggle.click();
        break;
      case 'j':
      case 'J':
        setView(store, store.get().ui.view === 'room' ? 'journal' : 'room');
        break;
      case 'm':
      case 'M':
        audio.ensure();
        toggleMuted(store);
        break;
      case 'n':
      case 'N':
        e.preventDefault();
        openTasks();
        break;
      case ',':
        e.preventDefault();
        openSettings();
        break;
      case 'Escape':
        if (app.classList.contains('is-immersed')) setImmersed(false);
        else if (app.classList.contains('tasks-open')) setTasksOpen(store, false);
        break;
      default:
    }
  });

  /* ---------- today summary ---------- */
  function renderToday(state) {
    const st = computeStats(state.sessions);
    const text = st.todaySessions
      ? `${st.todaySessions} session${st.todaySessions === 1 ? '' : 's'} · ${fmtMinutes(st.todayMin)} today`
      : 'No focus time yet today';
    todayEl.innerHTML = `${icon('clock', 16)}<span>${text}</span>`;
  }

  /* ---------- store wiring ---------- */
  const syncMute = (s) => {
    setIcon(soundToggle, s.mixer.muted ? 'volume-x' : 'volume');
    soundToggle.setAttribute('aria-pressed', String(s.mixer.muted));
    const label = s.mixer.muted ? 'Unmute ambience (M)' : 'Mute ambience (M)';
    soundToggle.title = label;
    soundToggle.setAttribute('aria-label', label);
  };
  store.on('theme', (s) => applyTheme(s.theme));
  store.on('view', (s) => applyView(s.ui.view));
  store.on('tasks:open', (s) => applyTasksOpen(s.ui.tasksOpen));
  store.on('tasks:hidden', (s) => applyTasksHidden(s.ui.tasksHidden));
  store.on('mixer', syncMute);
  store.on('sessions', renderToday);
  store.on('settings', () => scheduleIdle());

  /* ---------- lightning ---------- */
  audio.on('thunder', () => {
    if (store.get().theme === 'rainy') renderer.flash();
  });
  setInterval(() => {
    const s = store.get();
    if (s.theme === 'rainy' && !((s.mixer.layers.thunder || 0) > 0) && Math.random() < 0.5) renderer.flash();
  }, 40000);

  return {
    applyTheme,
    applyView,
    applyTasksOpen,
    applyTasksHidden,
    openTasks,
    activity,
    renderToday,
    syncMute,
    togglePlay,
    /** Switch theme without the announcement toast (deep links). */
    setThemeSilent(theme) {
      suppressThemeToast = true;
      try {
        setTheme(store, theme);
      } finally {
        suppressThemeToast = false;
      }
    },
  };
}
