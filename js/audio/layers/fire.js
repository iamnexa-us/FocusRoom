// Fireplace: a low brown-noise roar with a flickering gain, plus random crackles.
import { loopNoise, filt, gain, chain, lfo, makeStop, noiseBuffer } from '../noise.js';

export function createFire(ctx, out) {
  const stops = [];
  let running = true;
  let timer = null;
  const track = (node) => {
    stops.push(() => node.stop());
    return node;
  };

  const roar = gain(ctx, 0.5);
  roar.connect(out);
  const roarSrc = loopNoise(ctx, 'brown');
  chain(ctx, roarSrc, filt(ctx, 'lowpass', 160), roar);
  stops.push(() => roarSrc.stop());
  track(lfo(ctx, 0.9, 0.12, roar.gain));
  track(lfo(ctx, 0.23, 0.1, roar.gain));

  const white = noiseBuffer(ctx, 'white');
  function pop(level = 0.7) {
    const t0 = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = white;
    const hp = filt(ctx, 'highpass', 900 + Math.random() * 1500);
    const g = gain(ctx, 0.0001);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.5 * level * (0.4 + Math.random() * 0.6), t0 + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.03 + Math.random() * 0.08);
    src.connect(hp);
    hp.connect(g);
    g.connect(out);
    src.start(t0, Math.random() * 2, 0.15);
    src.stop(t0 + 0.16);
  }
  function loop() {
    if (!running) return;
    if (Math.random() < 0.4) pop(Math.random() < 0.08 ? 1.6 : 0.7);
    timer = setTimeout(loop, 30 + Math.random() * 140);
  }
  loop();
  stops.push(() => {
    running = false;
    clearTimeout(timer);
  });

  return { stop: makeStop(stops) };
}
