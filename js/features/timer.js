// Pomodoro engine — pure logic, no DOM, injectable clock for tests.
//
// Status machine: idle → running ⇄ paused → (complete | abandon) → idle
// Time is anchored to an absolute endAt so timers survive sleep/refresh without drifting.
const MIN = 60000;

export const MODE_ORDER = ['focus', 'shortBreak', 'longBreak'];
const DURATION_KEY = { focus: 'focus', shortBreak: 'shortBreak', longBreak: 'longBreak' };

const toMs = (min) => Math.max(1, Math.round(Number(min) || 0)) * MIN;

/**
 * @param {{ settings: object, now?: () => number, hooks?: object }} opts
 * hooks: onStart, onPause, onChange(snapshot), onTick(snapshot),
 *        onComplete(info), onAbandon(info)
 */
export function createPomodoro({ settings, now = () => Date.now(), hooks = {} } = {}) {
  if (!settings) throw new Error('createPomodoro: settings are required');

  let mode = 'focus';
  let status = 'idle';
  let totalMs = toMs(settings.focus);
  let remainingMs = totalMs;
  let baseElapsed = 0; // ms accumulated in finished run segments (and current one when idle/paused)
  let runStartedAt = null; // when the current running segment began
  let endAt = null; // absolute end of the current running segment
  let sessionStartedAt = null; // when the session (first) started
  let completedFocus = 0; // focus sessions completed in the current cycle

  const durationFor = (m) => toMs(settings[DURATION_KEY[m]]);
  const interval = () => Math.max(1, Math.round(Number(settings.longBreakInterval) || 4));
  const nextAfterFocus = (n) => (n > 0 && n % interval() === 0 ? 'longBreak' : 'shortBreak');
  const nextModeFor = (m) => (m === 'focus' ? nextAfterFocus(completedFocus + 1) : 'focus');

  function remaining() {
    return status === 'running' ? Math.max(0, endAt - now()) : remainingMs;
  }

  function elapsedMs() {
    return status === 'running' ? Math.min(totalMs, baseElapsed + (now() - runStartedAt)) : baseElapsed;
  }

  function snapshot() {
    return {
      mode,
      status,
      totalMs,
      remainingMs: remaining(),
      elapsedMs: elapsedMs(),
      endAt: status === 'running' ? endAt : null,
      startedAt: sessionStartedAt,
      completedFocus,
      cycleLength: interval(),
      nextMode: nextModeFor(mode),
      plannedMin: Math.round(totalMs / MIN),
    };
  }

  function toIdle(m) {
    mode = m;
    totalMs = durationFor(m);
    remainingMs = totalMs;
    baseElapsed = 0;
    endAt = null;
    runStartedAt = null;
    sessionStartedAt = null;
    status = 'idle';
  }

  function abandonInfo(prev, elapsed, reason) {
    return {
      mode: prev.mode,
      status: prev.status,
      startedAt: prev.startedAt,
      endedAt: now(),
      elapsedMs: elapsed,
      plannedMin: prev.plannedMin,
      reason,
      completed: false,
    };
  }

  function start() {
    if (status === 'running') return snapshot();
    if (status === 'idle') {
      remainingMs = totalMs;
      baseElapsed = 0;
      sessionStartedAt = now();
    }
    runStartedAt = now();
    endAt = runStartedAt + remainingMs;
    status = 'running';
    hooks.onStart?.(snapshot());
    hooks.onChange?.(snapshot());
    return snapshot();
  }

  function pause() {
    if (status !== 'running') return snapshot();
    if (now() >= endAt) return complete();
    remainingMs = Math.max(0, endAt - now());
    baseElapsed = Math.min(totalMs, baseElapsed + (now() - runStartedAt));
    status = 'paused';
    endAt = null;
    runStartedAt = null;
    hooks.onPause?.(snapshot());
    hooks.onChange?.(snapshot());
    return snapshot();
  }

  function reset({ silent = false } = {}) {
    const prev = snapshot();
    const elapsed = elapsedMs();
    const active = status !== 'idle' && elapsed > 0;
    toIdle(mode);
    if (active) hooks.onAbandon?.(abandonInfo(prev, elapsed, 'reset'));
    if (!silent) hooks.onChange?.(snapshot());
    return snapshot();
  }

  function setMode(m, { reason = 'switch' } = {}) {
    if (!MODE_ORDER.includes(m)) return snapshot();
    const prev = snapshot();
    const elapsed = elapsedMs();
    const active = status !== 'idle' && elapsed > 0;
    toIdle(m);
    if (active) hooks.onAbandon?.(abandonInfo(prev, elapsed, reason));
    hooks.onChange?.(snapshot());
    return snapshot();
  }

  /** Skip the current session without credit. A skipped focus always leads to a short break. */
  function skip() {
    return setMode(mode === 'focus' ? 'shortBreak' : 'focus', { reason: 'skip' });
  }

  function complete() {
    const info = {
      mode,
      plannedMin: Math.round(totalMs / MIN),
      startedAt: sessionStartedAt,
      endedAt: endAt,
      elapsedMs: totalMs,
      completed: true,
      reason: 'complete',
    };
    if (mode === 'focus') completedFocus += 1;
    const next = mode === 'focus' ? nextAfterFocus(completedFocus) : 'focus';
    toIdle(next);
    hooks.onComplete?.({ ...info, nextMode: next, completedFocus });
    const autoStart =
      (info.mode === 'focus' && !!settings.autoStartBreaks) || (info.mode !== 'focus' && !!settings.autoStartFocus);
    if (autoStart) start();
    else hooks.onChange?.(snapshot());
    return snapshot();
  }

  /** Call periodically (e.g. every 250ms). Completes the session when the clock runs out. */
  function tick() {
    if (status !== 'running') return snapshot();
    if (now() >= endAt) return complete();
    hooks.onTick?.(snapshot());
    return snapshot();
  }

  /** Apply new settings. A running/paused session keeps its duration; the next one uses the new value. */
  function updateSettings(next) {
    settings = next;
    if (status === 'idle') {
      totalMs = durationFor(mode);
      remainingMs = totalMs;
      hooks.onChange?.(snapshot());
    }
  }

  /** Restore a persisted snapshot (null/garbage → fresh idle focus session). A session that ended while away is completed (and reported). */
  function restoreFrom(saved) {
    if (!saved || typeof saved !== 'object' || !MODE_ORDER.includes(saved.mode)) {
      completedFocus = 0;
      toIdle('focus');
      hooks.onChange?.(snapshot());
      return snapshot();
    }
    const m = saved.mode;
    completedFocus = Number.isFinite(saved.completedFocus) ? Math.max(0, Math.floor(saved.completedFocus)) : 0;
    const valid = Number.isFinite(saved.totalMs) && saved.totalMs > 0 && Number.isFinite(saved.remainingMs);
    const base = Number.isFinite(saved.elapsedMs) ? Math.max(0, saved.elapsedMs) : 0;
    const hasEnd = Number.isFinite(saved.endAt);

    if (saved.status === 'running' && (!valid || !hasEnd)) {
      // Unfinishable running session (corrupt snapshot): keep the honest partial record.
      const elapsed = Math.min(valid ? saved.totalMs : Infinity, base);
      toIdle('focus');
      if (elapsed > 0) {
        hooks.onAbandon?.({
          mode: m,
          status: 'running',
          startedAt: Number.isFinite(saved.startedAt) ? saved.startedAt : null,
          endedAt: now(),
          elapsedMs: elapsed,
          plannedMin: valid ? Math.round(saved.totalMs / MIN) : 0,
          reason: 'restore',
          completed: false,
        });
      }
      hooks.onChange?.(snapshot());
      return snapshot();
    }
    if (saved.status === 'running' && valid && hasEnd) {
      mode = m;
      totalMs = saved.totalMs;
      remainingMs = saved.remainingMs;
      baseElapsed = Math.max(0, saved.totalMs - (saved.endAt - now()));
      sessionStartedAt = Number.isFinite(saved.startedAt) ? saved.startedAt : now();
      status = 'running';
      runStartedAt = now();
      endAt = saved.endAt;
      if (endAt <= now()) return complete();
      hooks.onChange?.(snapshot());
      return snapshot();
    }
    if (saved.status === 'paused' && valid) {
      mode = m;
      totalMs = saved.totalMs;
      remainingMs = Math.min(saved.totalMs, Math.max(0, saved.remainingMs));
      baseElapsed = base || Math.max(0, saved.totalMs - saved.remainingMs);
      sessionStartedAt = Number.isFinite(saved.startedAt) ? saved.startedAt : null;
      status = 'paused';
      hooks.onChange?.(snapshot());
      return snapshot();
    }
    toIdle(m);
    hooks.onChange?.(snapshot());
    return snapshot();
  }

  return { start, pause, reset, setMode, skip, tick, updateSettings, restoreFrom, snapshot };
}
