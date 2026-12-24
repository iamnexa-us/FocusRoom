// Reusable Chrome DevTools Protocol driver: launches Chrome, exposes real input helpers and screenshots.
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export class CDP {
  constructor(url) {
    this.ws = new WebSocket(url);
    this.id = 0;
    this.pending = new Map();
    this.listeners = new Set();
    this.opened = new Promise((resolve, reject) => {
      this.ws.onopen = resolve;
      this.ws.onerror = () => reject(new Error('websocket error'));
    });
    this.ws.onmessage = (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id) {
        const p = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (!p) return;
        msg.error ? p.reject(new Error(`${p.method}: ${msg.error.message}`)) : p.resolve(msg.result);
      } else {
        for (const l of [...this.listeners]) l(msg);
      }
    };
  }
  send(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++this.id;
      this.pending.set(id, { resolve, reject, method });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  waitFor(method, timeout = 15000) {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.listeners.delete(listener);
        reject(new Error(`timeout waiting for ${method}`));
      }, timeout);
      const listener = (msg) => {
        if (msg.method !== method) return;
        clearTimeout(timer);
        this.listeners.delete(listener);
        resolve(msg.params);
      };
      this.listeners.add(listener);
    });
  }
}

const KEYMAP = {
  ' ': { code: 'Space', vk: 32, text: ' ' },
  Enter: { code: 'Enter', vk: 13, text: '\r' },
  Escape: { code: 'Escape', vk: 27 },
  ArrowRight: { code: 'ArrowRight', vk: 39 },
  ArrowLeft: { code: 'ArrowLeft', vk: 37 },
  ',': { code: 'Comma', vk: 188, text: ',' },
  ...Object.fromEntries('abcdefghijklmnopqrstuvwxyz'.split('').map((c, i) => [c, { code: `Key${c.toUpperCase()}`, vk: 65 + i, text: c }])),
  ...Object.fromEntries('1234567890'.split('').map((c, i) => [c, { code: `Digit${c}`, vk: 48 + ((i + 1) % 10), text: c }])),
};

/**
 * Launch Chrome and attach to a fresh page.
 * @returns {{ cdp: CDP, errors: string[], evaluate, center, click, drag, press, type, shot, viewport, close }}
 */
export async function launch({
  headed = false,
  port = 9333,
  chromePath = process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  screenshotsDir,
  width = 1440,
  height = 900,
} = {}) {
  const profile = await mkdtemp(join(tmpdir(), 'focus-room-e2e-'));
  const chrome = spawn(
    chromePath,
    [
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      `--window-size=${width},${height}`,
      '--force-device-scale-factor=1',
      '--disable-search-engine-choice-screen',
      headed ? '--window-position=40,40' : '--headless=new',
      'about:blank',
    ],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );

  let wsUrl = null;
  for (let i = 0; i < 100 && !wsUrl; i++) {
    await sleep(150);
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      wsUrl = list.find((t) => t.type === 'page')?.webSocketDebuggerUrl;
    } catch {
      /* not up yet */
    }
  }
  if (!wsUrl) {
    chrome.kill();
    throw new Error('Chrome did not expose a DevTools endpoint');
  }

  const cdp = new CDP(wsUrl);
  await cdp.opened;
  await cdp.send('Page.enable');
  await cdp.send('Runtime.enable');
  await cdp.send('Log.enable');

  const errors = [];
  cdp.listeners.add((msg) => {
    if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text);
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') errors.push(msg.params.args.map((a) => a.value ?? a.description).join(' '));
    if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') errors.push(msg.params.entry.text);
  });

  async function evaluate(expression) {
    const res = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (res.exceptionDetails) throw new Error(res.exceptionDetails.exception?.description ?? res.exceptionDetails.text);
    return res.result.value;
  }

  async function viewport(w, h, { mobile = false, dpr = 1 } = {}) {
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: dpr, mobile });
  }

  async function center(sel) {
    return evaluate(`(() => {
      const el = document.querySelector(${JSON.stringify(sel)});
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, visible: r.width > 0 && r.height > 0 };
    })()`);
  }

  const mouse = (type, x, y, extra = {}) =>
    cdp.send('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1, ...extra });

  async function click(sel, { pause = 50 } = {}) {
    const c = await center(sel);
    if (!c) throw new Error(`click: element not found: ${sel}`);
    if (!c.visible) throw new Error(`click: element not visible: ${sel}`);
    return clickAt(c.x, c.y, { pause });
  }

  async function clickAt(x, y, { pause = 50 } = {}) {
    await mouse('mouseMoved', x, y, { button: 'none', buttons: 0 });
    await sleep(pause);
    await mouse('mousePressed', x, y);
    await sleep(pause);
    await mouse('mouseReleased', x, y);
    await sleep(pause);
    return { x, y };
  }

  async function drag(fromSel, toSel, { steps = 10 } = {}) {
    const a = await center(fromSel);
    const b = await center(toSel);
    if (!a || !b) throw new Error(`drag: element not found (${fromSel} → ${toSel})`);
    // Headless Chrome intercepts native drags: we replay them with Input.dispatchDragEvent.
    let dragData = null;
    let signal = null;
    const listener = (msg) => {
      if (msg.method === 'Input.dragIntercepted') {
        dragData = msg.params.data;
        signal?.();
      }
    };
    cdp.listeners.add(listener);
    await cdp.send('Input.setInterceptDrags', { enabled: true });
    try {
      await mouse('mouseMoved', a.x, a.y, { button: 'none', buttons: 0 });
      await sleep(60);
      await mouse('mousePressed', a.x, a.y);
      await sleep(80);
      // Nudge in small steps until the native drag starts (Chrome needs a few px of movement).
      let x0 = a.x;
      let y0 = a.y;
      for (let i = 1; i <= 10 && !dragData; i++) {
        x0 = a.x + i * 3;
        y0 = a.y + i * 1.5;
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: x0, y: y0, button: 'left', buttons: 1 });
        await sleep(50);
      }
      if (!dragData) await Promise.race([new Promise((r) => (signal = r)), sleep(800)]);
      // Release past the target's centre so "drop after" is unambiguous.
      const tx = b.x;
      const ty = b.y + (b.y >= a.y ? 8 : -8);
      const move = async (type, x, y) =>
        dragData
          ? cdp.send('Input.dispatchDragEvent', { type, x, y, data: dragData })
          : cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y, button: 'left', buttons: 1 });
      if (dragData) await move('dragEnter', x0, y0);
      for (let i = 1; i <= steps; i++) {
        await move('dragOver', x0 + ((tx - x0) * i) / steps, y0 + ((ty - y0) * i) / steps);
        await sleep(40);
      }
      await sleep(100);
      if (dragData) await move('drop', tx, ty);
      await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: tx, y: ty, button: 'left', buttons: 0, clickCount: 1 });
      await sleep(150);
    } finally {
      cdp.listeners.delete(listener);
      await cdp.send('Input.setInterceptDrags', { enabled: false }).catch(() => {});
    }
    return !!dragData;
  }

  async function press(key, times = 1) {
    const k = KEYMAP[key] ?? { code: key, vk: 0 };
    for (let i = 0; i < times; i++) {
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key, code: k.code, windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk, text: k.text });
      await sleep(25);
      await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key, code: k.code, windowsVirtualKeyCode: k.vk, nativeVirtualKeyCode: k.vk });
      await sleep(70);
    }
    // Headless Chrome marks the page hidden after an Escape key event; bring it back so frames keep flowing.
    if (key === 'Escape') await cdp.send('Page.bringToFront').catch(() => {});
  }

  async function type(text) {
    await cdp.send('Input.insertText', { text });
    await sleep(80);
  }

  let seq = 1;
  if (screenshotsDir) await mkdir(screenshotsDir, { recursive: true });
  async function shot(name) {
    const { data } = await cdp.send('Page.captureScreenshot', { format: 'png' });
    if (!screenshotsDir) return null;
    const file = join(screenshotsDir, `${String(seq++).padStart(2, '0')}-${name}.png`);
    await writeFile(file, Buffer.from(data, 'base64'));
    return file;
  }

  async function close() {
    await cdp.send('Browser.close').catch(() => {});
    chrome.kill();
    await rm(profile, { recursive: true, force: true }).catch(() => {});
  }

  return { cdp, chrome, errors, evaluate, center, click, clickAt, drag, press, type, shot, viewport, close };
}
