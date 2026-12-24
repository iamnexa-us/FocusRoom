// Wind: brown noise through a slowly sweeping lowpass with gusts, plus a faint whistle.
import { loopNoise, filt, gain, chain, lfo, makeStop } from '../noise.js';

export function createWind(ctx, out) {
  const stops = [];
  const track = (node) => {
    stops.push(() => node.stop());
    return node;
  };

  const g = gain(ctx, 0.5);
  g.connect(out);
  const lp = filt(ctx, 'lowpass', 400, 0.7);
  chain(ctx, track(loopNoise(ctx, 'brown')), lp, g);
  track(lfo(ctx, 0.05, 250, lp.frequency));
  track(lfo(ctx, 0.08, 0.3, g.gain));

  const w = gain(ctx, 0.08);
  w.connect(out);
  const bp = filt(ctx, 'bandpass', 700, 2);
  chain(ctx, track(loopNoise(ctx, 'white')), bp, w);
  track(lfo(ctx, 0.11, 0.07, w.gain));
  track(lfo(ctx, 0.07, 200, bp.frequency));

  return { stop: makeStop(stops) };
}
