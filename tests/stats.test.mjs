import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeStats,
  heatmapData,
  levelFor,
  weeklyBars,
  groupSessionsByDay,
  minutesByDay,
} from '../js/features/stats.js';
import { dayKey, addDays, startOfDay } from '../js/core/format.js';

const today = new Date(2026, 11, 22, 14, 0, 0); // Tue Dec 22 2026
const at = (date, h = 10) => new Date(date.getFullYear(), date.getMonth(), date.getDate(), h).getTime();
const session = (date, elapsedMin, extra = {}) => ({
  id: Math.random().toString(36).slice(2),
  mode: 'focus',
  startedAt: at(date),
  endedAt: at(date) + elapsedMin * 60000,
  plannedMin: elapsedMin,
  elapsedMin,
  completed: true,
  ...extra,
});

test('minutesByDay sums focus minutes and ignores breaks', () => {
  const map = minutesByDay([
    session(today, 25),
    session(today, 25),
    session(today, 5, { mode: 'shortBreak' }),
  ]);
  assert.equal(map.get(dayKey(today)).min, 50);
  assert.equal(map.get(dayKey(today)).sessions, 2);
});

test('computeStats aggregates today, week, total and the streak', () => {
  const sessions = [
    session(today, 25),
    session(today, 25),
    session(addDays(today, -1), 50),
    session(addDays(today, -2), 30),
    session(addDays(today, -3), 10),
    session(addDays(today, -10), 120),
  ];
  const stats = computeStats(sessions, today);
  assert.equal(stats.todayMin, 50);
  assert.equal(stats.todaySessions, 2);
  assert.equal(stats.weekMin, 50 + 50 + 30 + 10);
  assert.equal(stats.totalMin, 260);
  assert.equal(stats.totalSessions, 6);
  assert.equal(stats.streak, 4);
  assert.equal(stats.best.min, 120);
  assert.equal(stats.activeDays, 5);
  assert.equal(stats.avgPerActiveDayMin, 52);
});

test('streak still counts when today has no sessions yet', () => {
  const sessions = [session(addDays(today, -1), 25), session(addDays(today, -2), 25)];
  assert.equal(computeStats(sessions, today).streak, 2);
  assert.equal(computeStats([], today).streak, 0);
});

test('levelFor scales with the focus block', () => {
  assert.equal(levelFor(0), 0);
  assert.equal(levelFor(1), 1);
  assert.equal(levelFor(24), 1);
  assert.equal(levelFor(25), 2);
  assert.equal(levelFor(49), 2);
  assert.equal(levelFor(50), 3);
  assert.equal(levelFor(99), 3);
  assert.equal(levelFor(100), 4);
  assert.equal(levelFor(10, 10), 2);
  assert.equal(levelFor(40, 10), 4);
});

test('heatmapData builds 53 Monday-first columns ending this week', () => {
  const sessions = [session(today, 75), session(addDays(today, -3), 20)];
  const hm = heatmapData(sessions, { today });
  assert.equal(hm.columns.length, 53);
  const last = hm.columns[52];
  assert.equal(last.length, 7);
  const todayCell = last.find((d) => d.key === dayKey(today));
  assert.ok(todayCell, 'today must be in the last column');
  assert.equal(todayCell.level, 3);
  assert.equal(todayCell.sessions, 1);
  const future = last.filter((d) => d.future);
  assert.ok(future.every((d) => d.level === -1));
  assert.equal(future.length, 6 - ((today.getDay() + 6) % 7));
  const firstMonday = hm.columns[0][0].date;
  assert.equal((firstMonday.getDay() + 6) % 7, 0, 'rows start on Monday');
  assert.ok(hm.months.length >= 12);
  assert.equal(hm.months[0].index, 0);
  const threeDaysAgo = hm.columns.flat().find((d) => d.key === dayKey(addDays(today, -3)));
  assert.equal(threeDaysAgo.level, 1);
});

test('weeklyBars returns the last 7 days oldest → newest', () => {
  const bars = weeklyBars([session(today, 25), session(addDays(today, -6), 40)], { today });
  assert.equal(bars.length, 7);
  assert.equal(bars[0].key, dayKey(addDays(today, -6)));
  assert.equal(bars[6].key, dayKey(today));
  assert.equal(bars[6].isToday, true);
  assert.equal(bars[0].min, 40);
  assert.equal(bars[6].min, 25);
  assert.equal(bars[3].min, 0);
});

test('groupSessionsByDay groups and sorts newest first', () => {
  const groups = groupSessionsByDay([
    session(addDays(today, -1), 25),
    session(today, 25),
    { ...session(today, 50), startedAt: at(today, 8) },
  ]);
  assert.deepEqual(groups.map((g) => g.key), [dayKey(today), dayKey(addDays(today, -1))]);
  assert.equal(groups[0].items.length, 2);
  assert.ok(groups[0].items[0].startedAt >= groups[0].items[1].startedAt);
});

test('startOfDay strips time and addDays crosses month boundaries', () => {
  const d = startOfDay(new Date(2026, 11, 22, 23, 59));
  assert.equal(d.getHours(), 0);
  assert.equal(dayKey(addDays(d, 10)), '2027-01-01');
});
