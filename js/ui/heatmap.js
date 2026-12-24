// GitHub-style contribution heatmap, theme-aware, with a custom tooltip.
import { el, clear } from './dom.js';
import { heatmapData } from '../features/stats.js';
import { dayKey, fmtDateLong, fmtMinutes } from '../core/format.js';

export function renderHeatmap(container, { sessions, today = new Date(), focusMin = 25, weeks = 53 }) {
  const data = heatmapData(sessions, { today, focusMin, weeks });
  const todayKey = dayKey(today);
  container.style.position = 'relative';

  // The tooltip lives outside the scrolling box so it is never clipped.
  const tip = el('div', { class: 'hm-tooltip', hidden: true });
  const showTip = (cell, d) => {
    tip.hidden = false;
    tip.replaceChildren(
      el('strong', { text: fmtDateLong(d.key) }),
      el('span', {
        text: d.min > 0 ? `${d.sessions} session${d.sessions === 1 ? '' : 's'} · ${fmtMinutes(d.min)}` : d.future ? 'Upcoming' : 'No focus time',
      }),
    );
    const r = cell.getBoundingClientRect();
    const host = container.getBoundingClientRect();
    const half = tip.offsetWidth / 2;
    const left = Math.min(Math.max(r.left - host.left + r.width / 2, half + 2), host.width - half - 2);
    tip.style.left = `${left}px`;
    tip.style.top = `${r.top - host.top - 6}px`;
  };
  const hideTip = () => {
    tip.hidden = true;
  };

  const months = el(
    'div',
    { class: 'hm-months', 'aria-hidden': 'true' },
    data.months.map((m) => el('span', { class: 'hm-month', style: { left: `${(m.index / weeks) * 100}%` }, text: m.label })),
  );
  const weekdays = el(
    'div',
    { class: 'hm-weekdays', 'aria-hidden': 'true' },
    ['Mon', '', 'Wed', '', 'Fri', '', 'Sun'].map((l) => el('span', { text: l })),
  );
  const grid = el('div', { class: 'hm-grid', 'aria-hidden': 'true' });
  let activeDays = 0;
  let best = null;
  for (const col of data.columns) {
    for (const d of col) {
      if (d.min > 0) {
        activeDays++;
        if (!best || d.min > best.min) best = d;
      }
      const c = el('div', {
        class: `hm-cell${d.future ? ' is-future' : ''}${d.key === todayKey ? ' is-today' : ''}`,
        dataset: { level: String(d.level) },
      });
      c.addEventListener('mouseenter', () => showTip(c, d));
      c.addEventListener('mouseleave', hideTip);
      grid.append(c);
    }
  }
  const summary = best
    ? `Focus heatmap: ${activeDays} active days in the last year, best day ${fmtDateLong(best.key)} with ${fmtMinutes(best.min)}.`
    : 'Focus heatmap: no focus time in the last year.';

  const hm = el('div', { class: 'hm', role: 'img', 'aria-label': summary }, months, weekdays, grid);
  clear(container).append(el('div', { class: 'hm-scroll' }, hm), tip);
}
