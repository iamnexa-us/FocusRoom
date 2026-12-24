// Session statistics — pure functions over the sessions array (no DOM).
import { dayKey, startOfDay, addDays } from '../core/format.js';

export const isFocus = (s) => s.mode === 'focus';
const dayOf = (s) => dayKey(new Date(s.startedAt));

export function focusSessions(sessions) {
  return sessions.filter((s) => isFocus(s) && s.elapsedMin > 0);
}

/** Map<dayKey, { min, sessions }> — focus minutes only by default. */
export function minutesByDay(sessions, { focusOnly = true } = {}) {
  const map = new Map();
  for (const s of sessions) {
    if (focusOnly && !isFocus(s)) continue;
    const min = Number(s.elapsedMin) || 0;
    if (min <= 0) continue;
    const k = dayOf(s);
    const e = map.get(k) || { min: 0, sessions: 0 };
    e.min += min;
    e.sessions += 1;
    map.set(k, e);
  }
  return map;
}

export function computeStats(sessions, today = new Date()) {
  const focus = focusSessions(sessions);
  const byDay = minutesByDay(sessions);
  const t = byDay.get(dayKey(today)) || { min: 0, sessions: 0 };

  let weekMin = 0;
  for (let i = 0; i < 7; i++) weekMin += (byDay.get(dayKey(addDays(today, -i))) || { min: 0 }).min;

  const totalMin = focus.reduce((a, s) => a + (Number(s.elapsedMin) || 0), 0);

  // Streak: consecutive days with focus, ending today (today is optional until it's over).
  let streak = 0;
  const cursor = startOfDay(today);
  if (!((byDay.get(dayKey(cursor)) || { min: 0 }).min > 0)) cursor.setDate(cursor.getDate() - 1);
  while ((byDay.get(dayKey(cursor)) || { min: 0 }).min > 0) {
    streak++;
    cursor.setDate(cursor.getDate() - 1);
  }

  let best = null;
  for (const [k, v] of byDay) if (v.min > 0 && (!best || v.min > best.min)) best = { key: k, min: v.min };

  const activeDays = [...byDay.values()].filter((v) => v.min > 0).length;
  return {
    todayMin: t.min,
    todaySessions: t.sessions,
    weekMin,
    totalMin,
    totalSessions: focus.length,
    streak,
    best,
    activeDays,
    avgPerActiveDayMin: activeDays ? Math.round(totalMin / activeDays) : 0,
  };
}

/** Intensity 0–4 relative to one focus block (25 min → 1 / 25 / 50 / 100 min thresholds). */
export function levelFor(min, focusMin = 25) {
  if (min <= 0) return 0;
  if (min < focusMin) return 1;
  if (min < focusMin * 2) return 2;
  if (min < focusMin * 4) return 3;
  return 4;
}

/**
 * GitHub-style heatmap: `weeks` columns × 7 rows (Monday first), last column contains `today`.
 * Future cells get level -1.
 */
export function heatmapData(sessions, { weeks = 53, today = new Date(), focusMin = 25 } = {}) {
  const byDay = minutesByDay(sessions);
  const end = startOfDay(today);
  const endIdx = (end.getDay() + 6) % 7; // Mon = 0
  const lastWeekStart = addDays(end, -endIdx);
  const first = addDays(lastWeekStart, -7 * (weeks - 1));

  const columns = [];
  const months = [];
  let lastMonth = -1;
  for (let c = 0; c < weeks; c++) {
    const weekStart = addDays(first, 7 * c);
    const m = weekStart.getMonth();
    if (m !== lastMonth) {
      months.push({ index: c, label: weekStart.toLocaleDateString([], { month: 'short' }) });
      lastMonth = m;
    }
    const days = [];
    for (let r = 0; r < 7; r++) {
      const d = addDays(weekStart, r);
      const key = dayKey(d);
      const e = byDay.get(key) || { min: 0, sessions: 0 };
      const future = d > end;
      days.push({ key, date: d, min: e.min, sessions: e.sessions, future, level: future ? -1 : levelFor(e.min, focusMin) });
    }
    columns.push(days);
  }
  return { columns, months };
}

/** Last `days` days, oldest → newest. */
export function weeklyBars(sessions, { days = 7, today = new Date() } = {}) {
  const byDay = minutesByDay(sessions);
  const out = [];
  for (let i = days - 1; i >= 0; i--) {
    const d = addDays(today, -i);
    const key = dayKey(d);
    const e = byDay.get(key) || { min: 0, sessions: 0 };
    out.push({
      key,
      date: d,
      min: e.min,
      sessions: e.sessions,
      isToday: i === 0,
      label: d.toLocaleDateString([], { weekday: 'short' }),
    });
  }
  return out;
}

/** Sessions grouped by day, newest first. */
export function groupSessionsByDay(sessions) {
  const groups = new Map();
  for (const s of sessions) {
    const k = dayOf(s);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(s);
  }
  return [...groups.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([key, items]) => ({ key, items: items.slice().sort((a, b) => b.startedAt - a.startedAt) }));
}
