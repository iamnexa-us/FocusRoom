// Web Audio engine: lazy context (needs a user gesture), master/ui buses, fadeable layers, chime.
import { createBus } from '../core/bus.js';
import { clamp } from '../core/format.js';
import { createRain } from './layers/rain.js';
import { createFire } from './layers/fire.js';
import { createWind } from './layers/wind.js';
import { createBirds } from './layers/birds.js';
import { createStream } from './layers/stream.js';
import { createThunder } from './layers/thunder.js';
import { createBrown } from './layers/brown.js';

const FACTORIES = {
  rain: createRain,
  fire: createFire,
  wind: createWind,
  birds: createBirds,
  stream: createStream,
  thunder: createThunder,
  brown: createBrown,
};

export function createAudioEngine() {
  const bus = createBus();
  /** @type {AudioContext|null} */
  let ctx = null;
  let master = null;
  let ui = null;
  let masterVolume = 0;
  let masterMuted = false;
  /** name → { gain, node, fadeTimer } */
  const layers = new Map();

  /** Create/resume the context. Must be called from a user gesture the first time. */
  function ensure() {
    if (!ctx) {
      const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
      if (!AC) return null;
      ctx = new AC();
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -18;
      comp.knee.value = 20;
      comp.ratio.value = 4;
      comp.attack.value = 0.005;
      comp.release.value = 0.25;
      comp.connect(ctx.destination);
      master = ctx.createGain();
      master.gain.value = masterMuted ? 0 : masterVolume;
      master.connect(comp);
      ui = ctx.createGain();
      ui.gain.value = 0.9;
      ui.connect(comp);
      bus.emit('ready');
    }
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    return ctx;
  }

  function setMaster(volume, { muted = false } = {}) {
    masterVolume = clamp(Number(volume) || 0, 0, 1);
    masterMuted = muted;
    if (!ctx) return;
    const target = masterMuted ? 0 : masterVolume;
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.setTargetAtTime(target, ctx.currentTime, 0.08);
  }

  function setLayer(name, volume) {
    const factory = FACTORIES[name];
    if (!factory) return;
    const v = clamp(Number(volume) || 0, 0, 1);
    if (!ctx || ctx.state !== 'running') {
      if (v <= 0 && !ctx) return;
      ensure();
      if (!ctx) return;
    }
    let entry = layers.get(name);
    if (!entry) {
      const g = ctx.createGain();
      g.gain.value = 0;
      g.connect(master);
      entry = { gain: g, node: null, fadeTimer: null };
      layers.set(name, entry);
    }
    if (v > 0) {
      if (entry.fadeTimer) {
        clearTimeout(entry.fadeTimer);
        entry.fadeTimer = null; // the node was never stopped: reuse it
      }
      if (!entry.node) entry.node = factory(ctx, entry.gain, { onStrike: () => bus.emit('thunder') });
      entry.gain.gain.cancelScheduledValues(ctx.currentTime);
      entry.gain.gain.setTargetAtTime(v, ctx.currentTime, 0.3);
    } else if (entry.node) {
      entry.gain.gain.cancelScheduledValues(ctx.currentTime);
      entry.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.12);
      const node = entry.node; // stopped later unless the layer comes back first
      entry.fadeTimer = setTimeout(() => {
        try {
          node.stop();
        } catch {
          /* ignore */
        }
        if (entry.node === node) entry.node = null;
        entry.fadeTimer = null;
      }, 900);
    }
  }

  function bell(at, freq, dur, level) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(level, at + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 5000;
    g.connect(lp);
    lp.connect(ui);
    for (const [ratio, amp] of [[1, 1], [2.76, 0.25], [5.4, 0.08]]) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = freq * ratio;
      const og = ctx.createGain();
      og.gain.value = amp;
      o.connect(og);
      og.connect(g);
      o.start(at);
      o.stop(at + dur + 0.05);
    }
  }

  /** Soft three-note bell. Goes to the UI bus, so it is heard even when ambience is muted. */
  function chime(kind = 'focus-end') {
    if (!ensure()) return;
    const t = ctx.currentTime + 0.02;
    const seq = kind === 'focus-end' ? [[523.25, 0], [659.25, 0.16], [783.99, 0.32]] : [[783.99, 0], [659.25, 0.2], [523.25, 0.4]];
    for (const [f, d] of seq) bell(t + d, f, 1.8, 0.35);
  }

  return {
    ensure,
    setMaster,
    setLayer,
    chime,
    on: bus.on,
    get ready() {
      return !!ctx;
    },
    get state() {
      return ctx ? ctx.state : 'none';
    },
  };
}
