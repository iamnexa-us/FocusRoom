// Journal: stat cards, heatmap, weekly bars and grouped session history.
import { $, el } from './dom.js';
import { icon } from './icons.js';
import { computeStats, weeklyBars, groupSessionsByDay } from '../features/stats.js';
import { deleteSession } from '../core/actions.js';
import { fmtMinutes, fmtTime, fmtDayLabel, fmtDateLong } from '../core/format.js';
import { MODE_META, THEME_META } from '../core/constants.js';
import { renderHeatmap } from './heatmap.js';
import { confirmDialog } from './modal.js';

function statCard(label, value, hint, iconName) {
  return el(
    'div',
    { class: 'card stat' },
    el('span', { class: 'stat-icon icon', html: icon(iconName, 20) }),
    el('div', { class: 'stat-text' },
      el('span', { class: 'stat-value', text: value }),
      el('span', { class: 'stat-label', text: label }),
      el('span', { class: 'stat-hint', text: hint })),
  );
}

export function createJournalView({ root, store }) {
  const statsGrid = $('#statsGrid', root);
  const heatmap = $('#heatmap', root);
  const heatmapTotal = $('#heatmapTotal', root);
  const weekBars = $('#weekBars', root);
  const historyList = $('#historyList', root);
  const historyCount = $('#historyCount', root);

  function row(s) {
    const partial = !s.completed;
    const isFocus = s.mode === 'focus';
    return el(
      'li',
      { class: `hist-row${isFocus ? '' : ' is-break'}${partial ? ' is-partial' : ''}` },
      el('span', { class: 'hist-icon icon', html: icon(isFocus ? 'target' : 'coffee', 16) }),
      el(
        'div',
        { class: 'hist-main' },
        el('span', { class: 'hist-title', text: isFocus ? s.taskTitle || 'Focus session' : MODE_META[s.mode].label }),
        el('span', {
          class: 'hist-meta',
          text: `${fmtTime(s.startedAt)} – ${fmtTime(s.endedAt)}${partial ? ' · interrupted' : ''}`,
        }),
      ),
      el('span', { class: `theme-dot theme-${s.theme}`, title: THEME_META[s.theme]?.label ?? s.theme }),
      el('span', { class: 'hist-min', text: fmtMinutes(s.elapsedMin) }),
      el(
        'button',
        {
          class: 'icon-btn sm hist-del',
          type: 'button',
          'aria-label': 'Delete entry',
          html: icon('x', 16),
          onclick: async () => {
            const ok = await confirmDialog({
              title: 'Delete this session?',
              message: 'It will be removed from your history and stats. This cannot be undone.',
              confirmLabel: 'Delete',
              danger: true,
            });
            if (ok) deleteSession(store, s.id);
          },
        },
      ),
    );
  }

  function render(state) {
    const stats = computeStats(state.sessions);
    statsGrid.replaceChildren(
      statCard('Today', fmtMinutes(stats.todayMin), stats.todaySessions ? `${stats.todaySessions} session${stats.todaySessions === 1 ? '' : 's'}` : 'No sessions yet', 'sun'),
      statCard('Streak', `${stats.streak} day${stats.streak === 1 ? '' : 's'}`, stats.streak ? 'Keep it going' : 'Focus today to start one', 'trophy'),
      statCard('This week', fmtMinutes(stats.weekMin), 'Last 7 days', 'calendar'),
      statCard('All time', fmtMinutes(stats.totalMin), `${stats.totalSessions} sessions across ${stats.activeDays} day${stats.activeDays === 1 ? '' : 's'}`, 'clock'),
    );

    renderHeatmap(heatmap, { sessions: state.sessions, focusMin: state.settings.focus });
    heatmapTotal.textContent = stats.best ? `Best day: ${fmtMinutes(stats.best.min)}` : '';

    const bars = weeklyBars(state.sessions);
    const max = Math.max(state.settings.focus, ...bars.map((b) => b.min));
    weekBars.replaceChildren(
      ...bars.map((b) =>
        el(
          'div',
          { class: `bar-col${b.isToday ? ' is-today' : ''}`, title: `${fmtDateLong(b.key)} · ${b.min ? fmtMinutes(b.min) : 'No focus time'}` },
          el('div', { class: 'bar-track' }, el('div', { class: 'bar', style: { height: `${b.min ? Math.max(6, Math.round((b.min / max) * 100)) : 0}%` } }, el('span', { class: 'bar-value', text: b.min ? String(b.min) : '' }))),
          el('span', { class: 'bar-label', text: b.label }),
        ),
      ),
    );

    const groups = groupSessionsByDay(state.sessions);
    historyCount.textContent = state.sessions.length ? `${state.sessions.length} entries` : '';
    if (!groups.length) {
      historyList.replaceChildren(
        el('div', { class: 'empty' }, el('span', { class: 'icon', html: icon('history', 28) }), el('p', { text: 'No sessions yet.' }), el('p', { class: 'muted', text: 'Finish a focus session and it will show up here.' })),
      );
      return;
    }
    historyList.replaceChildren(
      ...groups.map((g) =>
        el(
          'section',
          { class: 'hist-group' },
          el('h4', { class: 'hist-day', text: fmtDayLabel(g.key) }),
          el('ul', { class: 'hist-list' }, ...g.items.map(row)),
        ),
      ),
    );
  }

  store.on('sessions', (s) => {
    if (!root.hidden) render(s);
  });
  // Heatmap levels and the bar scale depend on the focus length.
  store.on('settings', (s) => {
    if (!root.hidden) render(s);
  });

  return { render };
}
