import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPomodoro } from '../js/features/timer.js';

const MIN = 60000;

function setup({ settings = {}, hooks = {} } = {}) {
  let t = 1_700_000_000_000;
  const now = () => t;
  const advance = (ms) => {
    t += ms;
  };
  const engine = createPomodoro({
    settings: {
      focus: 25,
      shortBreak: 5,
      longBreak: 15,
      longBreakInterval: 4,
      autoStartBreaks: false,
      autoStartFocus: false,
      ...settings,
    },
    now,
    hooks,
  });
  return { engine, advance, now };
}

test('initial state is an idle 25:00 focus session', () => {
  const { engine } = setup();
  const s = engine.snapshot();
  assert.equal(s.mode, 'focus');
  assert.equal(s.status, 'idle');
  assert.equal(s.totalMs, 25 * MIN);
  assert.equal(s.remainingMs, 25 * MIN);
  assert.equal(s.nextMode, 'shortBreak');
  assert.equal(s.cycleLength, 4);
});

test('start anchors the end time and ticks count down', () => {
  const { engine, advance, now } = setup();
  engine.start();
  assert.equal(engine.snapshot().status, 'running');
  assert.equal(engine.snapshot().endAt, now() + 25 * MIN);
  advance(1000);
  engine.tick();
  assert.equal(engine.snapshot().remainingMs, 25 * MIN - 1000);
  assert.equal(engine.snapshot().elapsedMs, 1000);
});

test('pause freezes the remaining time and resume continues from it', () => {
  const { engine, advance, now } = setup();
  engine.start();
  advance(10_000);
  engine.pause();
  const frozen = engine.snapshot().remainingMs;
  assert.equal(frozen, 25 * MIN - 10_000);
  assert.equal(engine.snapshot().status, 'paused');
  advance(5 * MIN);
  engine.tick();
  assert.equal(engine.snapshot().remainingMs, frozen, 'paused timer must not drift');
  engine.start();
  assert.equal(engine.snapshot().endAt, now() + frozen);
  advance(5000);
  engine.tick();
  assert.equal(engine.snapshot().elapsedMs, 15_000);
});

test('reset while idle reports nothing; reset after 90s reports an abandoned session', () => {
  const abandoned = [];
  const { engine, advance } = setup({ hooks: { onAbandon: (i) => abandoned.push(i) } });
  engine.reset();
  assert.equal(abandoned.length, 0);
  engine.start();
  advance(90_000);
  engine.reset();
  assert.equal(abandoned.length, 1);
  assert.equal(abandoned[0].elapsedMs, 90_000);
  assert.equal(abandoned[0].mode, 'focus');
  assert.equal(abandoned[0].reason, 'reset');
  assert.equal(engine.snapshot().status, 'idle');
  assert.equal(engine.snapshot().remainingMs, 25 * MIN);
});

test('completing a focus session moves to a short break and counts the cycle', () => {
  const events = [];
  const { engine, advance } = setup({ hooks: { onComplete: (i) => events.push(i) } });
  engine.start();
  advance(25 * MIN);
  engine.tick();
  assert.equal(events.length, 1);
  assert.equal(events[0].mode, 'focus');
  assert.equal(events[0].plannedMin, 25);
  assert.equal(events[0].completed, true);
  assert.equal(events[0].nextMode, 'shortBreak');
  assert.equal(events[0].endedAt, events[0].startedAt + 25 * MIN);
  const s = engine.snapshot();
  assert.equal(s.mode, 'shortBreak');
  assert.equal(s.status, 'idle');
  assert.equal(s.totalMs, 5 * MIN);
  assert.equal(s.completedFocus, 1);
});

test('the long break arrives after the configured interval', () => {
  const events = [];
  const { engine, advance } = setup({ hooks: { onComplete: (i) => events.push(i) } });
  for (let i = 1; i <= 4; i++) {
    engine.start();
    advance(25 * MIN);
    engine.tick();
    assert.equal(events[i - 1].nextMode, i < 4 ? 'shortBreak' : 'longBreak');
    if (i < 4) engine.skip();
  }
  assert.equal(engine.snapshot().mode, 'longBreak');
  assert.equal(engine.snapshot().totalMs, 15 * MIN);
  assert.equal(engine.snapshot().completedFocus, 4);
});

test('skipping does not complete a session but abandons an active one', () => {
  const completed = [];
  const abandoned = [];
  const { engine, advance } = setup({ hooks: { onComplete: (i) => completed.push(i), onAbandon: (i) => abandoned.push(i) } });
  engine.skip();
  assert.equal(completed.length, 0);
  assert.equal(abandoned.length, 0, 'idle skip is a plain mode switch');
  assert.equal(engine.snapshot().mode, 'shortBreak');
  engine.setMode('focus');
  engine.start();
  advance(30_000);
  engine.skip();
  assert.equal(abandoned.length, 1);
  assert.equal(abandoned[0].reason, 'skip');
  assert.equal(abandoned[0].elapsedMs, 30_000);
  assert.equal(engine.snapshot().completedFocus, 0);
});

test('auto-start settings drive the transition after a completion', () => {
  const a = setup({ settings: { autoStartBreaks: true } });
  a.engine.start();
  a.advance(25 * MIN);
  a.engine.tick();
  assert.equal(a.engine.snapshot().mode, 'shortBreak');
  assert.equal(a.engine.snapshot().status, 'running');

  const b = setup({ settings: { autoStartFocus: true } });
  b.engine.setMode('shortBreak');
  b.engine.start();
  b.advance(5 * MIN);
  b.engine.tick();
  assert.equal(b.engine.snapshot().mode, 'focus');
  assert.equal(b.engine.snapshot().status, 'running');
});

test('settings apply to idle sessions only', () => {
  const { engine } = setup();
  engine.updateSettings({ focus: 50, shortBreak: 5, longBreak: 15, longBreakInterval: 4 });
  assert.equal(engine.snapshot().totalMs, 50 * MIN);
  engine.start();
  engine.updateSettings({ focus: 10, shortBreak: 5, longBreak: 15, longBreakInterval: 4 });
  assert.equal(engine.snapshot().totalMs, 50 * MIN, 'running session keeps its duration');
});

test('restore: a running session continues, a finished one completes, a paused one stays paused', () => {
  const now = () => 1_000_000;
  const changes = [];
  const hooks = { onChange: (s) => changes.push(s.status) };
  const continuing = createPomodoro({ settings: { focus: 25, shortBreak: 5, longBreak: 15, longBreakInterval: 4 }, now, hooks });
  continuing.restoreFrom({ mode: 'focus', status: 'running', totalMs: 25 * MIN, remainingMs: 25 * MIN, elapsedMs: 5 * MIN, endAt: now() + 20 * MIN, startedAt: now() - 5 * MIN, completedFocus: 2 });
  assert.equal(continuing.snapshot().status, 'running');
  assert.equal(continuing.snapshot().remainingMs, 20 * MIN);
  assert.equal(continuing.snapshot().elapsedMs, 5 * MIN, 'elapsed is derived from the absolute end time');
  assert.equal(continuing.snapshot().completedFocus, 2);
  assert.ok(changes.includes('running'), 'restore announces the change so the UI repaints');

  const done = [];
  const finished = createPomodoro({ settings: { focus: 25, shortBreak: 5, longBreak: 15, longBreakInterval: 4 }, now, hooks: { onComplete: (i) => done.push(i) } });
  finished.restoreFrom({ mode: 'focus', status: 'running', totalMs: 25 * MIN, remainingMs: 25 * MIN, elapsedMs: 0, endAt: now() - 1, startedAt: now() - 25 * MIN, completedFocus: 0 });
  assert.equal(done.length, 1);
  assert.equal(done[0].endedAt, now() - 1);
  assert.equal(finished.snapshot().mode, 'shortBreak');
  assert.equal(finished.snapshot().status, 'idle');

  const paused = createPomodoro({ settings: { focus: 25, shortBreak: 5, longBreak: 15, longBreakInterval: 4 }, now });
  paused.restoreFrom({ mode: 'longBreak', status: 'paused', totalMs: 15 * MIN, remainingMs: 7 * MIN, elapsedMs: 8 * MIN, startedAt: 1 });
  assert.equal(paused.snapshot().status, 'paused');
  assert.equal(paused.snapshot().remainingMs, 7 * MIN);

  const garbage = createPomodoro({ settings: { focus: 25, shortBreak: 5, longBreak: 15, longBreakInterval: 4 }, now });
  garbage.restoreFrom({ status: 'running' });
  assert.equal(garbage.snapshot().status, 'idle');

  // null → fresh idle session (used after "reset all data")
  const fresh = createPomodoro({ settings: { focus: 25, shortBreak: 5, longBreak: 15, longBreakInterval: 4 }, now });
  fresh.restoreFrom({ mode: 'focus', status: 'paused', totalMs: 25 * MIN, remainingMs: 3 * MIN, elapsedMs: 22 * MIN, completedFocus: 3 });
  assert.equal(fresh.snapshot().status, 'paused');
  fresh.restoreFrom(null);
  assert.equal(fresh.snapshot().status, 'idle');
  assert.equal(fresh.snapshot().remainingMs, 25 * MIN);
  assert.equal(fresh.snapshot().completedFocus, 0);
});

test('a corrupt running snapshot (no end time) is reported as an abandoned session', () => {
  const abandoned = [];
  const { engine } = setup({ hooks: { onAbandon: (i) => abandoned.push(i) } });
  engine.restoreFrom({ mode: 'focus', status: 'running', totalMs: 25 * MIN, remainingMs: 25 * MIN, elapsedMs: 7 * MIN, startedAt: 1 });
  assert.equal(engine.snapshot().status, 'idle');
  assert.equal(abandoned.length, 1);
  assert.equal(abandoned[0].elapsedMs, 7 * MIN);
  assert.equal(abandoned[0].reason, 'restore');
});

test('skipping the 4th focus leads to a short break, not a long one', () => {
  const { engine, advance } = setup();
  for (let i = 0; i < 3; i++) {
    engine.start();
    advance(25 * MIN);
    engine.tick();
    engine.skip(); // back to focus
  }
  assert.equal(engine.snapshot().completedFocus, 3);
  engine.skip();
  assert.equal(engine.snapshot().mode, 'shortBreak');
  engine.skip();
  engine.start();
  advance(25 * MIN);
  engine.tick();
  assert.equal(engine.snapshot().mode, 'longBreak', 'the completed 4th focus still earns the long break');
});

test('pausing after the deadline completes the session instead of freezing at 00:00', () => {
  const completed = [];
  const { engine, advance } = setup({ hooks: { onComplete: (i) => completed.push(i) } });
  engine.start();
  advance(25 * MIN + 1000);
  engine.pause();
  assert.equal(completed.length, 1);
  assert.equal(engine.snapshot().mode, 'shortBreak');
  assert.equal(engine.snapshot().status, 'idle');
});
