// Stream: burbling band-passed noise over a soft body.
import { loopNoise, filt, gain, chain, lfo, makeStop } from '../noise.js';

export function createStream(ctx, out) {
  const stops = [];
  const track = (node) => {
    stops.push(() => node.stop());
    return node;
  };

  const g1 = gain(ctx, 0.4);
  g1.connect(out);
  const bp1 = filt(ctx, 'bandpass', 1100, 0.8);
  chain(ctx, track(loopNoise(ctx, 'white')), bp1, g1);
  track(lfo(ctx, 0.21, 350, bp1.frequency));

  const g2 = gain(ctx, 0.18);
  g2.connect(out);
  chain(ctx, track(loopNoise(ctx, 'white')), filt(ctx, 'bandpass', 3600, 1.2), g2);
  track(lfo(ctx, 0.13, 0.1, g2.gain));

  const body = gain(ctx, 0.2);
  body.connect(out);
  chain(ctx, track(loopNoise(ctx, 'brown')), filt(ctx, 'lowpass', 500), body);

  return { stop: makeStop(stops) };
}
