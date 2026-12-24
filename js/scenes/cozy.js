// Cozy: a flickering hearth glow at the bottom, embers rising, dust motes drifting.
import { TAU, rand, clamp } from './util.js';

export function createCozy() {
  let w = 0;
  let h = 0;
  const embers = [];
  const motes = [];

  const newEmber = (initial) => ({
    x: rand(0, w),
    y: initial ? rand(0, h) : h + rand(0, 60),
    vx: rand(-6, 6),
    vy: -rand(14, 46),
    r: rand(0.8, 2.6),
    life: initial ? rand(0, 8) : 0,
    maxLife: rand(6, 14),
    phase: rand(0, TAU),
    hue: rand(18, 40),
  });
  const newMote = () => ({
    x: rand(0, w),
    y: rand(0, h),
    vx: rand(-4, 4),
    vy: rand(-3, 3),
    r: rand(0.6, 1.6),
    phase: rand(0, TAU),
    a: rand(0.04, 0.12),
  });

  function resize(W, H) {
    w = W;
    h = H;
    const n = Math.round(clamp((w * h) / 38000, 24, 80));
    embers.length = 0;
    for (let i = 0; i < n; i++) embers.push(newEmber(true));
    motes.length = 0;
    for (let i = 0; i < Math.round(n * 0.6); i++) motes.push(newMote());
  }

  function step(dt, t) {
    for (const e of embers) {
      e.life += dt;
      e.x += (e.vx + Math.sin(t * 0.9 + e.phase) * 12) * dt;
      e.y += e.vy * dt;
      if (e.y < -20 || e.life > e.maxLife) Object.assign(e, newEmber(false));
    }
    for (const m of motes) {
      m.x += (m.vx + Math.sin(t * 0.3 + m.phase) * 3) * dt;
      m.y += (m.vy + Math.cos(t * 0.25 + m.phase) * 3) * dt;
      if (m.x < -10) m.x = w + 10;
      if (m.x > w + 10) m.x = -10;
      if (m.y < -10) m.y = h + 10;
      if (m.y > h + 10) m.y = -10;
    }
  }

  function draw(ctx, W, H, t) {
    const flick = 0.26 + 0.04 * Math.sin(t * 6.3) + 0.03 * Math.sin(t * 11.7 + 1.3) + 0.02 * Math.sin(t * 23.1);
    const radius = Math.max(1, Math.max(w, h) * 0.75);
    const g = ctx.createRadialGradient(w * 0.5, h * 1.08, 0, w * 0.5, h * 1.08, radius);
    g.addColorStop(0, `rgba(255,160,80,${flick})`);
    g.addColorStop(0.45, `rgba(255,120,60,${flick * 0.35})`);
    g.addColorStop(1, 'rgba(255,100,40,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    ctx.globalCompositeOperation = 'lighter';
    for (const m of motes) {
      ctx.fillStyle = `rgba(255,230,200,${m.a})`;
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.r, 0, TAU);
      ctx.fill();
    }
    for (const e of embers) {
      const p = clamp(e.life / e.maxLife, 0, 1);
      const a = Math.sin(Math.PI * p);
      if (a <= 0.01) continue;
      const glow = ctx.createRadialGradient(e.x, e.y, 0, e.x, e.y, e.r * 7);
      glow.addColorStop(0, `hsla(${e.hue}, 100%, 65%, ${a * 0.5})`);
      glow.addColorStop(1, `hsla(${e.hue}, 100%, 60%, 0)`);
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.r * 7, 0, TAU);
      ctx.fill();
      ctx.fillStyle = `hsla(${e.hue}, 100%, 82%, ${a})`;
      ctx.beginPath();
      ctx.arc(e.x, e.y, e.r, 0, TAU);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  return { resize, step, draw };
}
