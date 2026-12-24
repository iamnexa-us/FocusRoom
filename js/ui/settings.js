// Settings modal: timer durations, auto-start, alerts, immersion, data backup, shortcuts.
import { el } from './dom.js';
import { icon } from './icons.js';
import { openModal } from './modal.js';
import { setSettings, exportData, importData, resetAll } from '../core/actions.js';
import { toast } from './toast.js';
import { clamp, dayKey } from '../core/format.js';

function section(title, hint, children) {
  return el(
    'section',
    { class: 'settings-section' },
    el('h3', { class: 'settings-title', text: title }),
    hint && el('p', { class: 'settings-hint', text: hint }),
    el('div', { class: 'settings-grid' }, ...children),
  );
}

function stepper({ field, label, value, min, max, unit = 'min', onChange }) {
  let v = clamp(value, min, max);
  const val = el('span', { class: 'stepper-value', text: `${v} ${unit}`, 'aria-live': 'polite' });
  const dec = el('button', { class: 'stepper-btn', type: 'button', 'aria-label': `Decrease ${label}`, text: '−' });
  const inc = el('button', { class: 'stepper-btn', type: 'button', 'aria-label': `Increase ${label}`, text: '+' });
  const update = (d) => {
    v = clamp(v + d, min, max);
    val.textContent = `${v} ${unit}`;
    dec.disabled = v <= min;
    inc.disabled = v >= max;
    onChange(v);
  };
  dec.addEventListener('click', () => update(-1));
  inc.addEventListener('click', () => update(1));
  dec.disabled = v <= min;
  inc.disabled = v >= max;
  return el('div', { class: 'field', dataset: { field } }, el('span', { class: 'field-label', text: label }), el('div', { class: 'stepper' }, dec, val, inc));
}

function toggle({ field, label, hint, checked, onChange }) {
  const input = el('input', { type: 'checkbox', checked });
  input.addEventListener('change', async () => {
    // onChange may return the effective value (e.g. a permission was denied).
    const result = await onChange(input.checked);
    if (typeof result === 'boolean') input.checked = result;
  });
  return el(
    'label',
    { class: 'field toggle', dataset: { field } },
    el('div', { class: 'field-text' }, el('span', { class: 'field-label', text: label }), hint && el('span', { class: 'field-hint', text: hint })),
    el('span', { class: 'switch' }, input, el('span', { class: 'switch-track' })),
  );
}

const SHORTCUTS = [
  ['Space', 'Start / pause'],
  ['R', 'Reset session'],
  ['S', 'Skip to next'],
  ['1 – 4', 'Switch environment'],
  ['T', 'Toggle tasks'],
  ['J', 'Room / Journal'],
  ['M', 'Mute ambience'],
  ['N', 'New task'],
  [',', 'Settings'],
  ['Esc', 'Leave immersion'],
];

export function openSettings({ store, requestNotify }) {
  const s = store.get().settings;
  const apply = (patch) => setSettings(store, patch);

  const download = () => {
    const blob = new Blob([exportData(store)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = el('a', { href: url, download: `focus-room-${dayKey()}.json` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast('Backup downloaded', { iconName: 'download' });
  };

  const fileInput = el('input', { type: 'file', accept: 'application/json,.json', hidden: true });
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files?.[0];
    fileInput.value = '';
    if (!f) return;
    const res = importData(store, await f.text());
    if (!res.ok) toast(`Import failed: ${res.error}`, { iconName: 'alert', duration: 5000 });
    // success is announced by the app's rehydrate()
  });

  let armed = false;
  const resetBtn = el('button', { class: 'btn danger', type: 'button', html: `${icon('trash')}<span>Reset all data</span>` });
  resetBtn.addEventListener('click', () => {
    if (!armed) {
      armed = true;
      resetBtn.classList.add('is-armed');
      resetBtn.querySelector('span').textContent = 'Click again to confirm';
      setTimeout(() => {
        armed = false;
        resetBtn.classList.remove('is-armed');
        resetBtn.querySelector('span').textContent = 'Reset all data';
      }, 6000);
      return;
    }
    resetAll(store);
    handle.close(); // success is announced by the app's rehydrate()
  });

  const content = el(
    'div',
    { class: 'settings' },
    section('Timer', 'Durations in minutes. A session already running keeps its length.', [
      stepper({ field: 'focus', label: 'Focus', value: s.focus, min: 1, max: 180, onChange: (v) => apply({ focus: v }) }),
      stepper({ field: 'shortBreak', label: 'Short break', value: s.shortBreak, min: 1, max: 180, onChange: (v) => apply({ shortBreak: v }) }),
      stepper({ field: 'longBreak', label: 'Long break', value: s.longBreak, min: 1, max: 180, onChange: (v) => apply({ longBreak: v }) }),
      stepper({ field: 'longBreakInterval', label: 'Long break every', value: s.longBreakInterval, min: 1, max: 12, unit: 'sessions', onChange: (v) => apply({ longBreakInterval: v }) }),
      toggle({ field: 'autoStartBreaks', label: 'Auto-start breaks', hint: 'Begin the break as soon as a focus session ends', checked: s.autoStartBreaks, onChange: (v) => apply({ autoStartBreaks: v }) }),
      toggle({ field: 'autoStartFocus', label: 'Auto-start focus', hint: 'Begin the next focus session as soon as the break ends', checked: s.autoStartFocus, onChange: (v) => apply({ autoStartFocus: v }) }),
    ]),
    section('Alerts', null, [
      toggle({ field: 'chime', label: 'Chime', hint: 'Soft bell when a session ends', checked: s.chime, onChange: (v) => apply({ chime: v }) }),
      toggle({
        field: 'notifications',
        label: 'Desktop notifications',
        hint: 'Notify me when a session ends, even in another tab',
        checked: s.notifications,
        onChange: async (v) => {
          if (v) {
            const perm = await requestNotify();
            if (perm !== 'granted') {
              toast('Notifications are blocked by the browser', { iconName: 'alert' });
              v = false;
            }
          }
          apply({ notifications: v });
          return v;
        },
      }),
    ]),
    section('Experience', null, [
      toggle({ field: 'immersion', label: 'Immersion mode', hint: 'Fade the interface away while the timer runs', checked: s.immersion, onChange: (v) => apply({ immersion: v }) }),
    ]),
    section('Data', 'Everything is stored in this browser. Export a backup to move devices.', [
      el('div', { class: 'btn-row' }, fileInput,
        el('button', { class: 'btn ghost', type: 'button', html: `${icon('download')}<span>Export JSON</span>`, onclick: download }),
        el('button', { class: 'btn ghost', type: 'button', html: `${icon('upload')}<span>Import JSON</span>`, onclick: () => fileInput.click() }),
        resetBtn),
    ]),
    section('Keyboard shortcuts', null, [
      el('ul', { class: 'shortcuts' }, ...SHORTCUTS.map(([k, l]) => el('li', {}, el('kbd', { text: k }), el('span', { text: l })))),
    ]),
  );

  const handle = openModal({ title: 'Settings', content, className: 'modal-settings' });
  return handle;
}
