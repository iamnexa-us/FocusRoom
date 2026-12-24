// Rainy: slanted rain streaks over a faint mist, with a lightning flash on demand.
import { rand, clamp } from './util.js';

export function createRainy() {
  let w = 0;
  let h = 0;
  let flashA = 0;
  const drops = [];

  const newDrop = (initial) => ({
    x: rand(-50, w + 50),
    y: initial ? rand(0, h) : rand(-220, -20),
    len: rand(10, 28),
    speed: rand(650, 1200),
    a: rand(0.12, 0.42),
    lw: rand(0.7, 1.4),
  });

  function resize(W, H) {
    w = W;
    h = H;
    const n = Math.round(clamp((w * h) / 7000, 90, 300));
    drops.length = 0;
    for (let i = 0; i < n; i++) drops.push(newDrop(true));
  }

  const windAt = (t) => Math.sin(t * 0.2) * 40 - 50;

  function step(dt, t) {
    const wind = windAt(t);
    for (const d of drops) {
      d.y += d.speed * dt;
      d.x += wind * dt * (d.speed / 900);
      if (d.y > h + 30) Object.assign(d, newDrop(false));
    }
    flashA = Math.max(0, flashA - dt * 2.2);
  }

  function draw(ctx, W, H, t) {
    const mist = ctx.createLinearGradient(0, 0, 0, h);
    mist.addColorStop(0, 'rgba(120,160,200,0.08)');
    mist.addColorStop(0.5, 'rgba(90,130,170,0.03)');
    mist.addColorStop(1, 'rgba(60,90,130,0)');
    ctx.fillStyle = mist;
    ctx.fillRect(0, 0, w, h);

    const wind = windAt(t);
    ctx.lineCap = 'round';
    for (const d of drops) {
      const k = d.len / d.speed;
      ctx.strokeStyle = `rgba(200,225,245,${d.a})`;
      ctx.lineWidth = d.lw;
      ctx.beginPath();
      ctx.moveTo(d.x, d.y);
      ctx.lineTo(d.x - wind * k, d.y - d.len);
      ctx.stroke();
    }

    if (flashA > 0) {
      const a = flashA * (0.3 + 0.3 * Math.abs(Math.sin(flashA * 25)));
      ctx.fillStyle = `rgba(220,235,255,${a})`;
      ctx.fillRect(0, 0, w, h);
    }
  }

  return { resize, step, draw, flash: () => void (flashA = 1) };
}
