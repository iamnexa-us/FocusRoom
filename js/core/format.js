// Formatting and small date/time helpers (pure, no DOM).

export const pad2 = (n) => String(n).padStart(2, '0');

/** Milliseconds → "MM:SS" (or "H:MM:SS" when ≥ 1h). Uses ceil so 25:00 only hits 00:00 at the end. */
export function fmtClock(ms, { hours = false } = {}) {
  const total = Math.max(0, Math.ceil(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0 || hours) return `${h}:${pad2(m)}:${pad2(s)}`;
  return `${pad2(m)}:${pad2(s)}`;
}

/** Minutes → "45 min" / "1 h 15 min" / "2 h" */
export function fmtMinutes(min) {
  const m = Math.round(Number(min) || 0);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  const r = m % 60;
  return r ? `${h} h ${r} min` : `${h} h`;
}

/** Local calendar key "YYYY-MM-DD" */
export function dayKey(d = new Date()) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function parseDayKey(key) {
  const [y, m, d] = String(key).split('-').map(Number);
  return new Date(y, m - 1, d);
}

export function startOfDay(d = new Date()) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

export function addDays(d, n) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

export function fmtTime(ts) {
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function fmtDayLabel(key, today = dayKey()) {
  if (key === today) return 'Today';
  if (key === dayKey(addDays(parseDayKey(today), -1))) return 'Yesterday';
  return parseDayKey(key).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' });
}

export function fmtDateLong(key) {
  return parseDayKey(key).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
}

export function uid() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36);
}

export const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));

/** Debounce with .cancel() and .flush() */
export function debounce(fn, ms) {
  let t = null;
  let lastArgs = null;
  const wrapped = (...args) => {
    lastArgs = args;
    if (t) clearTimeout(t);
    t = setTimeout(() => {
      t = null;
      fn(...lastArgs);
    }, ms);
  };
  wrapped.cancel = () => {
    if (t) clearTimeout(t);
    t = null;
  };
  wrapped.flush = () => {
    if (!t) return;
    clearTimeout(t);
    t = null;
    fn(...lastArgs);
  };
  return wrapped;
}
