// Minimal event emitter used by the store, the audio engine and the app shell.
export function createBus() {
  const map = new Map();

  function on(evt, fn) {
    if (!map.has(evt)) map.set(evt, new Set());
    map.get(evt).add(fn);
    return () => off(evt, fn);
  }

  function off(evt, fn) {
    map.get(evt)?.delete(fn);
  }

  function emit(evt, payload) {
    const set = map.get(evt);
    if (!set) return;
    for (const fn of [...set]) {
      try {
        fn(payload);
      } catch (err) {
        console.error(`[bus] listener for "${evt}" failed`, err);
      }
    }
  }

  return { on, off, emit };
}
