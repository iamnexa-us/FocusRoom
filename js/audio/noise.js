// Shared noise buffers + node helpers for the procedural soundscape.
const cache = new WeakMap();

/** Looping noise buffer (white / brown / pink), 4 s stereo, cached per AudioContext. */
export function noiseBuffer(ctx, kind = 'white') {
  let m = cache.get(ctx);
  if (!m) {
    m = {};
    cache.set(ctx, m);
  }
  if (m[kind]) return m[kind];

  const len = ctx.sampleRate * 4;
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  // Fade the loop seam of integrated noises so they do not click every 4 s.
  const seam = kind === 'white' ? 0 : Math.floor(ctx.sampleRate * 0.25);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let last = 0;
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (kind === 'brown') {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.5;
      } else if (kind === 'pink') {
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856;
        b4 = 0.55 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.016898;
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
        b6 = w * 0.115926;
      } else {
        d[i] = w;
      }
    }
    for (let i = 0; i < seam; i++) {
      const t = i / seam;
      d[i] *= t;
      d[len - 1 - i] *= t;
    }
  }
  m[kind] = buf;
  return buf;
}

export function loopNoise(ctx, kind = 'white') {
  const src = ctx.createBufferSource();
  src.buffer = noiseBuffer(ctx, kind);
  src.loop = true;
  src.start(0, Math.random() * 2);
  return src;
}

export function filt(ctx, type, freq, q = 0.7) {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = freq;
  f.Q.value = q;
  return f;
}

export function gain(ctx, value = 1) {
  const g = ctx.createGain();
  g.gain.value = value;
  return g;
}

/** Connect nodes in sequence; returns the last node. */
export function chain(ctx, ...nodes) {
  for (let i = 0; i < nodes.length - 1; i++) nodes[i].connect(nodes[i + 1]);
  return nodes[nodes.length - 1];
}

/** Slow oscillator modulating an AudioParam. Returns the oscillator (call .stop()). */
export function lfo(ctx, rate, depth, target) {
  const o = ctx.createOscillator();
  o.frequency.value = rate;
  const g = ctx.createGain();
  g.gain.value = depth;
  o.connect(g);
  g.connect(target);
  o.start();
  return o;
}

/** Collects cleanup callbacks into an idempotent stop(). */
export function makeStop(stops) {
  let done = false;
  return () => {
    if (done) return;
    done = true;
    for (const s of stops) {
      try {
        s();
      } catch {
        /* already stopped */
      }
    }
  };
}
