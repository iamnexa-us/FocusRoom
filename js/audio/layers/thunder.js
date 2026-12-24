// Thunder: distant rumbles every 18–70 s. Emits onStrike() first so the sky flashes before the sound.
import { filt, gain, noiseBuffer } from '../noise.js';

export function createThunder(ctx, out, { onStrike } = {}) {
  let running = true;
  let timer = null;
  const brown = noiseBuffer(ctx, 'brown');
  const white = noiseBuffer(ctx, 'white');

  function rumble(at, dur, level, cutoff0, cutoff1) {
    const src = ctx.createBufferSource();
    src.buffer = brown;
    src.loop = true; // rumbles outlast the 4 s buffer
    const lp = filt(ctx, 'lowpass', cutoff0, 0.5);
    lp.frequency.setValueAtTime(cutoff0, at);
    lp.frequency.exponentialRampToValueAtTime(cutoff1, at + dur);
    const g = gain(ctx, 0.0001);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(level, at + 0.12);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    src.connect(lp);
    lp.connect(g);
    g.connect(out);
    src.start(at, Math.random() * 2, dur + 0.1);
    src.stop(at + dur + 0.1);
  }

  function crack(at) {
    const src = ctx.createBufferSource();
    src.buffer = white;
    const hp = filt(ctx, 'highpass', 800);
    const g = gain(ctx, 0.0001);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(0.5, at + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.25);
    src.connect(hp);
    hp.connect(g);
    g.connect(out);
    src.start(at, Math.random() * 2, 0.3);
    src.stop(at + 0.3);
  }

  function strike() {
    if (!running) return;
    onStrike?.();
    const at = ctx.currentTime + 0.25 + Math.random() * 0.6;
    const near = Math.random() < 0.45;
    if (near) {
      crack(at);
      rumble(at, 4 + Math.random() * 2, 0.9, 500, 60);
      rumble(at + 0.5, 5 + Math.random() * 3, 0.45, 200, 50);
    } else {
      rumble(at, 5 + Math.random() * 3, 0.6, 180, 45);
      rumble(at + 1.2, 4 + Math.random() * 3, 0.35, 140, 40);
    }
    timer = setTimeout(strike, (near ? 25 : 18) * 1000 + Math.random() * 45 * 1000);
  }
  timer = setTimeout(strike, 3000 + Math.random() * 5000);

  return {
    stop: () => {
      running = false;
      clearTimeout(timer);
    },
  };
}
