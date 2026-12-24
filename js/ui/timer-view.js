// Timer view: progress ring, digits, mode tabs, controls, cycle dots, "focusing on".
import { $, $$ } from './dom.js';
import { icon } from './icons.js';
import { fmtClock } from '../core/format.js';
import { MODE_META } from '../core/constants.js';

const RADIUS = 184;
const CIRC = 2 * Math.PI * RADIUS;

export function createTimerView({ root, store, engine, onPickTask }) {
  const time = $('#time', root);
  const ring = $('#ringProgress', root);
  const sub = $('#timerSub', root);
  const playBtn = $('#playBtn', root);
  const resetBtn = $('#resetBtn', root);
  const skipBtn = $('#skipBtn', root);
  const modeBtns = $$('.mode-btn', root);
  const dots = $('#cycleDots', root);
  const focusOn = $('#focusOn', root);
  const focusTitle = $('#focusOnTitle', root);
  const focusEst = $('#focusEst', root);

  ring.style.strokeDasharray = String(CIRC);
  let lastText = '';
  let lastDots = '';
  let lastIcon = '';
  let lastTitle = '';

  function render(snap) {
    const text = fmtClock(snap.remainingMs);
    if (text !== lastText) {
      time.textContent = text;
      lastText = text;
    }
    const frac = snap.totalMs > 0 ? snap.remainingMs / snap.totalMs : 1;
    ring.style.strokeDashoffset = String(CIRC * (1 - frac));
    // A full circle with round caps would overlap itself at 12 o'clock.
    ring.style.strokeLinecap = frac > 0.999 ? 'butt' : 'round';

    root.dataset.mode = snap.mode;
    root.dataset.status = snap.status;
    for (const b of modeBtns) {
      const on = b.dataset.mode === snap.mode;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-checked', String(on));
    }

    const n = snap.cycleLength;
    let filled = snap.completedFocus % n;
    if (snap.mode !== 'focus' && filled === 0 && snap.completedFocus > 0) filled = n;
    const dotsKey = `${n}:${filled}`;
    if (dotsKey !== lastDots) {
      lastDots = dotsKey;
      dots.replaceChildren(
        ...Array.from({ length: n }, (_, i) => {
          const d = document.createElement('span');
          d.className = `dot${i < filled ? ' is-filled' : ''}`;
          return d;
        }),
      );
    }

    if (snap.mode === 'focus') {
      sub.textContent = n > 1 ? `Focus · session ${Math.min(filled + 1, n)} of ${n}` : 'Focus';
    } else {
      sub.textContent = MODE_META[snap.mode].label;
    }

    const running = snap.status === 'running';
    const iconName = running ? 'pause' : 'play';
    if (iconName !== lastIcon) {
      lastIcon = iconName;
      playBtn.innerHTML = icon(iconName);
    }
    const label = running ? 'Pause (Space)' : snap.status === 'paused' ? 'Resume (Space)' : 'Start (Space)';
    if (label !== lastTitle) {
      lastTitle = label;
      playBtn.title = label;
      playBtn.setAttribute('aria-label', label);
    }
    playBtn.classList.toggle('is-play', !running);
  }

  function renderTask(state) {
    const t = state.tasks.find((x) => x.id === state.activeTaskId);
    root.classList.toggle('has-task', !!t);
    focusTitle.textContent = t ? t.title : 'Pick a task';
    focusEst.textContent = t ? `${t.spent}/${t.estimate} sessions` : '';
  }

  playBtn.addEventListener('click', () => {
    const s = engine.snapshot();
    if (s.status === 'running') engine.pause();
    else engine.start();
  });
  resetBtn.addEventListener('click', () => engine.reset());
  skipBtn.addEventListener('click', () => engine.skip());
  for (const b of modeBtns) {
    b.addEventListener('click', () => engine.setMode(b.dataset.mode));
  }
  focusOn.addEventListener('click', () => onPickTask?.());

  store.on('tasks', renderTask);

  return { render, renderTask };
}
