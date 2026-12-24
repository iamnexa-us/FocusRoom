import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStore, hydrate, defaultState } from '../js/core/store.js';
import { memoryStorage, saveState, STORAGE_KEY } from '../js/core/storage.js';
import * as A from '../js/core/actions.js';
import { dayKey, fmtClock, fmtMinutes, debounce } from '../js/core/format.js';

const make = (storage = memoryStorage()) => createStore({ storage });

test('hydrates garbage into safe defaults', () => {
  const s = hydrate({ settings: { focus: 'abc', longBreakInterval: 99 }, tasks: [{ title: 'ok' }, null, { title: 42 }], sessions: [{ foo: 1 }], theme: 'nope', mixer: { master: 7 }, ui: { view: 'xxx' } });
  assert.equal(s.settings.focus, 25);
  assert.equal(s.settings.longBreakInterval, 12);
  assert.equal(s.tasks.length, 1);
  assert.equal(s.tasks[0].day, dayKey());
  assert.equal(s.sessions.length, 0);
  assert.equal(s.theme, 'cozy');
  assert.equal(s.mixer.master, 1);
  assert.equal(s.ui.view, 'room');
  assert.deepEqual(hydrate(null), defaultState());
});

test('tasks: add → auto-active, toggle, delete + undo, reorder, backlog', () => {
  const store = make();
  const a = A.addTask(store, { title: '  Write report  ' });
  const b = A.addTask(store, { title: 'Read chapter', estimate: 3 });
  assert.equal(a.title, 'Write report');
  assert.equal(store.get().activeTaskId, a.id);
  assert.equal(b.estimate, 3);
  assert.equal(A.addTask(store, { title: '   ' }), null);

  A.setActiveTask(store, b.id);
  A.toggleTask(store, b.id);
  assert.equal(store.get().tasks.find((t) => t.id === b.id).done, true);
  assert.equal(store.get().activeTaskId, a.id, 'active moves to the next open task');

  A.reorderTask(store, { day: a.day, from: b.id, to: a.id });
  assert.deepEqual(A.tasksForDay(store.get()).map((t) => t.id), [b.id, a.id]);

  const removed = A.deleteTask(store, a.id);
  assert.equal(removed.id, a.id);
  assert.equal(A.tasksForDay(store.get()).length, 1);
  A.restoreTask(store, removed);
  assert.equal(A.tasksForDay(store.get()).length, 2);
  A.renameTask(store, a.id, 'Write the report');
  assert.equal(store.get().tasks.find((t) => t.id === a.id).title, 'Write the report');
});

test('backlog tasks move to today', () => {
  const store = make();
  const old = A.addTask(store, { title: 'Old', day: '2020-01-01' });
  assert.equal(A.backlogTasks(store.get()).length, 1);
  A.bringBacklogToToday(store);
  assert.equal(A.backlogTasks(store.get()).length, 0);
  assert.equal(A.tasksForDay(store.get())[0].id, old.id);
});

test('sessions are recorded with theme and deletable', () => {
  const store = make();
  A.setTheme(store, 'forest');
  const s = A.addSession(store, { startedAt: 1, endedAt: 2, elapsedMin: 25, plannedMin: 25 });
  assert.equal(s.theme, 'forest');
  assert.equal(store.get().sessions.length, 1);
  A.deleteSession(store, s.id);
  assert.equal(store.get().sessions.length, 0);
});

test('mixer: toggle, volume, mute', () => {
  const store = make();
  assert.equal(A.toggleLayer(store, 'rain'), true);
  assert.equal(store.get().mixer.layers.rain, 0.6);
  assert.equal(store.get().mixer.selected, 'rain');
  assert.equal(A.toggleLayer(store, 'rain'), false);
  assert.equal(store.get().mixer.layers.rain, undefined);
  A.setLayerVolume(store, 'fire', 0.3);
  assert.equal(store.get().mixer.layers.fire, 0.3);
  A.setLayerVolume(store, 'fire', 0);
  assert.equal(store.get().mixer.layers.fire, undefined);
  A.setMaster(store, 5);
  assert.equal(store.get().mixer.master, 1);
  A.toggleMuted(store);
  assert.equal(store.get().mixer.muted, true);
});

test('state persists to storage and reloads', () => {
  const storage = memoryStorage();
  const store = createStore({ storage });
  A.addTask(store, { title: 'Persisted' });
  store.flush();
  assert.ok(storage.getItem(STORAGE_KEY).includes('Persisted'));
  const again = createStore({ storage });
  assert.equal(again.get().tasks[0].title, 'Persisted');
});

test('export / import round-trip and reset', () => {
  const store = make();
  A.addTask(store, { title: 'Exported' });
  A.setTheme(store, 'rainy');
  const json = A.exportData(store);
  const other = make();
  A.addTask(other, { title: 'Will be replaced' });
  assert.equal(A.importData(other, json).ok, true);
  assert.equal(other.get().tasks.length, 1);
  assert.equal(other.get().tasks[0].title, 'Exported');
  assert.equal(other.get().theme, 'rainy');
  assert.equal(A.importData(other, '{nope').ok, false);
  assert.equal(A.importData(other, '{"hello":1}').ok, false);
  A.resetAll(other);
  assert.deepEqual(other.get().tasks, []);
  assert.equal(other.get().theme, 'cozy');
});

test('commits emit typed events and persist lazily', () => {
  const storage = memoryStorage();
  const store = createStore({ storage });
  const seen = [];
  store.on('tasks', (s) => seen.push(s.tasks.length));
  A.addTask(store, { title: 'One' });
  assert.deepEqual(seen, [1]);
  assert.equal(storage.getItem(STORAGE_KEY), null, 'not yet flushed');
  store.flush();
  assert.ok(storage.getItem(STORAGE_KEY));
});

test('format helpers', () => {
  assert.equal(fmtClock(25 * 60000), '25:00');
  assert.equal(fmtClock(25 * 60000 - 400), '25:00');
  assert.equal(fmtClock(0), '00:00');
  assert.equal(fmtClock(61 * 60000), '1:01:00');
  assert.equal(fmtMinutes(45), '45 min');
  assert.equal(fmtMinutes(75), '1 h 15 min');
  assert.equal(fmtMinutes(120), '2 h');
  assert.equal(dayKey(new Date(2026, 0, 5)), '2026-01-05');
});

test('debounce flush runs pending calls', async () => {
  let calls = 0;
  const d = debounce(() => calls++, 50);
  d();
  d.flush();
  assert.equal(calls, 1);
  await new Promise((r) => setTimeout(r, 80));
  assert.equal(calls, 1);
  saveState(memoryStorage(), { a: 1 });
});
