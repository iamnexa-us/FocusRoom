// Forest: layered pine silhouettes on rolling ground, canopy light, and wandering fireflies.
import { TAU, rand, clamp } from './util.js';

function pine(c, x, y, tw, th, color) {
  c.fillStyle = color;
  for (let i = 0; i < 3; i++) {
    const apexY = y - th + i * th * 0.22;
    const baseY = apexY + th * 0.45;
    const hw = tw * (0.45 + i * 0.28);
    c.beginPath();
    c.moveTo(x, apexY);
    c.lineTo(x - hw, baseY);
    c.lineTo(x + hw, baseY);
    c.closePath();
    c.fill();
  }
  c.fillRect(x - tw * 0.06, y - th * 0.1, tw * 0.12, th * 0.12);
}

export function createForest() {
  let w = 0;
  let h = 0;
  let dpr = 1;
  let bg = null;
  const bugs = [];

  const newBug = () => ({
    bx: rand(0, w),
    by: rand(h * 0.35, h * 0.95),
    r: rand(1.1, 2.2),
    p1: rand(0, TAU),
    p2: rand(0, TAU),
    p3: rand(0, TAU),
    s1: rand(0.15, 0.4),
    s2: rand(0.3, 0.7),
    s3: rand(0.5, 1.4),
    blink: rand(0.4, 1.3),
    a1: rand(30, 80),
    a2: rand(10, 30),
    drift: rand(-4, 4),
  });

  function buildBg() {
    bg = document.createElement('canvas');
    bg.width = Math.max(1, Math.round(w * dpr));
    bg.height = Math.max(1, Math.round(h * dpr));
    const c = bg.getContext('2d');
    c.setTransform(dpr, 0, 0, dpr, 0, 0);

    const light = c.createLinearGradient(0, 0, 0, h);
    light.addColorStop(0, 'rgba(160,230,170,0.10)');
    light.addColorStop(0.5, 'rgba(80,160,100,0.03)');
    light.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = light;
    c.fillRect(0, 0, w, h);

    const layers = [
      { y: 0.58, color: 'rgba(22,52,36,0.75)', treeH: [0.045, 0.1], step: [18, 40] },
      { y: 0.68, color: 'rgba(16,40,28,0.9)', treeH: [0.08, 0.17], step: [26, 60] },
      { y: 0.8, color: '#0a1a11', treeH: [0.13, 0.29], step: [40, 110] },
    ];
    for (const L of layers) {
      const baseY = h * L.y;
      // ground with a soft upper edge
      c.fillStyle = L.color;
      c.beginPath();
      c.moveTo(0, h);
      c.lineTo(0, baseY + 30);
      for (let x = 0; x <= w + 20; x += 20) c.lineTo(x, baseY + 30 + Math.sin(x * 0.004 + L.y * 10) * 10);
      c.lineTo(w, h);
      c.closePath();
      c.fill();
      const edge = c.createLinearGradient(0, baseY - 30, 0, baseY + 34);
      edge.addColorStop(0, 'rgba(0,0,0,0)');
      edge.addColorStop(1, L.color);
      c.fillStyle = edge;
      c.fillRect(0, baseY - 30, w, 64);
      let x = rand(-20, 10);
      while (x < w + 20) {
        const th = rand(L.treeH[0], L.treeH[1]) * h;
        pine(c, x, baseY + rand(-6, 6), th * 0.42, th, L.color);
        x += rand(L.step[0], L.step[1]);
      }
    }

    const floor = c.createLinearGradient(0, h * 0.8, 0, h);
    floor.addColorStop(0, 'rgba(120,180,140,0)');
    floor.addColorStop(1, 'rgba(120,180,140,0.07)');
    c.fillStyle = floor;
    c.fillRect(0, h * 0.8, w, h * 0.2);
  }

  function resize(W, H, D = 1) {
    w = W;
    h = H;
    dpr = D;
    buildBg();
    const n = Math.round(clamp((w * h) / 38000, 18, 60));
    bugs.length = 0;
    for (let i = 0; i < n; i++) bugs.push(newBug());
  }

  function step(dt) {
    for (const b of bugs) {
      b.bx += b.drift * dt;
      if (b.bx < -40) b.bx = w + 40;
      if (b.bx > w + 40) b.bx = -40;
    }
  }

  function draw(ctx, W, H, t) {
    if (bg) ctx.drawImage(bg, 0, 0, w, h);
    ctx.globalCompositeOperation = 'lighter';
    for (const b of bugs) {
      const x = b.bx + Math.sin(t * b.s1 + b.p1) * b.a1 + Math.sin(t * b.s3 + b.p3) * 8;
      const y = b.by + Math.cos(t * b.s2 + b.p2) * b.a2 + Math.sin(t * b.s1 * 1.7 + b.p3) * 6;
      const br = Math.pow(Math.max(0, Math.sin(t * b.blink + b.p1)), 4);
      if (br < 0.02) continue;
      const glow = ctx.createRadialGradient(x, y, 0, x, y, b.r * 9);
      glow.addColorStop(0, `rgba(210,255,130,${br * 0.55})`);
      glow.addColorStop(1, 'rgba(210,255,130,0)');
      ctx.fillStyle = glow;
      ctx.beginPath();
      ctx.arc(x, y, b.r * 9, 0, TAU);
      ctx.fill();
      ctx.fillStyle = `rgba(245,255,210,${br})`;
      ctx.beginPath();
      ctx.arc(x, y, b.r, 0, TAU);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';
  }

  return { resize, step, draw };
}
