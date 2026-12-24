// Birds: synthesized chirp phrases (sweeping whistles or rapid trills), randomly timed and panned.

export function createBirds(ctx, out) {
  let running = true;
  let timer = null;
  const bus = ctx.createGain();
  bus.gain.value = 0.9;
  bus.connect(out);

  function chirp(at, f0, f1, dur, level) {
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(f0, at);
    o.frequency.exponentialRampToValueAtTime(f1, at + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(level, at + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    if (typeof ctx.createStereoPanner === 'function') {
      const p = ctx.createStereoPanner();
      p.pan.value = Math.random() * 1.6 - 0.8;
      o.connect(g);
      g.connect(p);
      p.connect(bus);
    } else {
      o.connect(g);
      g.connect(bus);
    }
    o.start(at);
    o.stop(at + dur + 0.02);
  }

  function phrase() {
    const start = ctx.currentTime + 0.05;
    if (Math.random() < 0.3) {
      const n = 6 + Math.floor(Math.random() * 8);
      const f = 1800 + Math.random() * 1200;
      for (let i = 0; i < n; i++) chirp(start + i * 0.09, f, f * 1.08, 0.06, 0.18);
    } else {
      const n = 2 + Math.floor(Math.random() * 4);
      const base = 2200 + Math.random() * 2300;
      let t = start;
      for (let i = 0; i < n; i++) {
        const f0 = base * (0.9 + Math.random() * 0.2);
        const f1 = f0 * (0.7 + Math.random() * 0.6);
        const dur = 0.06 + Math.random() * 0.1;
        chirp(t, f0, f1, dur, 0.22);
        t += dur + 0.05 + Math.random() * 0.12;
      }
    }
  }

  function loop() {
    if (!running) return;
    phrase();
    timer = setTimeout(loop, 1200 + Math.random() * 4500);
  }
  loop();

  return {
    stop: () => {
      running = false;
      clearTimeout(timer);
    },
  };
}
