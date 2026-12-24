// Rain: a soft body, a brighter "patter" hiss and a low rumble, breathing slowly.
import { loopNoise, filt, gain, chain, lfo, makeStop } from '../noise.js';

export function createRain(ctx, out) {
  const stops = [];
  const track = (node) => {
    stops.push(() => node.stop());
    return node;
  };

  const body = gain(ctx, 0.45);
  body.connect(out);
  chain(ctx, track(loopNoise(ctx, 'white')), filt(ctx, 'lowpass', 5200), filt(ctx, 'highpass', 350), body);
  track(lfo(ctx, 0.06, 0.1, body.gain));

  const hiss = gain(ctx, 0.2);
  hiss.connect(out);
  chain(ctx, track(loopNoise(ctx, 'white')), filt(ctx, 'bandpass', 2800, 0.6), hiss);
  track(lfo(ctx, 0.17, 0.05, hiss.gain));

  const rumble = gain(ctx, 0.3);
  rumble.connect(out);
  chain(ctx, track(loopNoise(ctx, 'brown')), filt(ctx, 'lowpass', 220), rumble);

  return { stop: makeStop(stops) };
}
