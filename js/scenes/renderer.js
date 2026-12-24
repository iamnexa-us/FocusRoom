// Canvas loop manager: crossfades between theme scenes, pauses when hidden, honors reduced motion.
import { createCozy } from './cozy.js';
import { createRainy } from './rainy.js';
import { createForest } from './forest.js';

const FACTORIES = { cozy: createCozy, rainy: createRainy, forest: createForest };

export function createSceneRenderer(canvas, { reducedMotion = false } = {}) {
  const ctx = canvas.getContext('2d');
  let w = 0;
  let h = 0;
  let dpr = 1;
  let current = null;
  let outgoing = null;
  let outgoingAlpha = 0;
  let raf = null;
  let last = 0;
  let theme = null;
  let resizeRaf = null;

  function resize() {
    const d = Math.min(2, window.devicePixelRatio || 1);
    w = window.innerWidth;
    h = window.innerHeight;
    dpr = d;
    canvas.width = Math.round(w * d);
    canvas.height = Math.round(h * d);
    ctx.setTransform(d, 0, 0, d, 0, 0);
    current?.resize?.(w, h, d);
    outgoing?.resize?.(w, h, d);
    if (raf == null) draw(0, performance.now() / 1000);
  }

  // Incoming scene at full strength, outgoing scene fading on top: no mid-fade dip.
  function draw(dt, t) {
    ctx.clearRect(0, 0, w, h);
    if (current) {
      current.step?.(dt, t);
      current.draw(ctx, w, h, t);
    }
    if (outgoing) {
      outgoingAlpha = Math.max(0, outgoingAlpha - dt / 0.9);
      if (outgoingAlpha <= 0) {
        outgoing = null;
      } else {
        ctx.save();
        ctx.globalAlpha = outgoingAlpha;
        outgoing.step?.(dt, t);
        outgoing.draw(ctx, w, h, t);
        ctx.restore();
      }
    }
    if (!current && !outgoing) stop();
  }

  function frame(t) {
    raf = requestAnimationFrame(frame);
    const dt = last ? Math.min(0.05, (t - last) / 1000) : 0.016;
    last = t;
    draw(dt, t / 1000);
  }

  function start() {
    if (reducedMotion) {
      draw(0, performance.now() / 1000);
      return;
    }
    if (raf != null || (!current && !outgoing)) return;
    last = 0;
    raf = requestAnimationFrame(frame);
  }

  function stop() {
    if (raf != null) cancelAnimationFrame(raf);
    raf = null;
  }

  function setTheme(name) {
    if (name === theme) return;
    theme = name;
    // A switch mid-fade keeps the mix the user is seeing right now.
    outgoingAlpha = outgoing ? 1 - outgoingAlpha : 1;
    outgoing = current;
    if (reducedMotion) {
      outgoing = null;
      outgoingAlpha = 0;
    }
    current = FACTORIES[name] ? FACTORIES[name]() : null;
    current?.resize?.(w, h, dpr);
    start();
  }

  const onVisibility = () => (document.hidden ? stop() : start());
  const onResize = () => {
    if (resizeRaf != null) return;
    resizeRaf = requestAnimationFrame(() => {
      resizeRaf = null;
      resize();
    });
  };
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('resize', onResize);
  resize();

  return {
    setTheme,
    resize,
    start,
    stop,
    flash: () => current?.flash?.(),
    destroy() {
      stop();
      if (resizeRaf != null) cancelAnimationFrame(resizeRaf);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('resize', onResize);
    },
    get theme() {
      return theme;
    },
  };
}
