// Deep focus: plain brown noise, barely breathing.
import { loopNoise, filt, gain, chain, lfo, makeStop } from '../noise.js';

export function createBrown(ctx, out) {
  const stops = [];
  const g = gain(ctx, 0.65);
  g.connect(out);
  const lp = filt(ctx, 'lowpass', 380);
  const src = loopNoise(ctx, 'brown');
  chain(ctx, src, lp, g);
  stops.push(() => src.stop());
  const sweep = lfo(ctx, 0.03, 60, lp.frequency);
  stops.push(() => sweep.stop());
  return { stop: makeStop(stops) };
}
