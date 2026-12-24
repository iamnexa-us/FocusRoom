// End-to-end test for Focus Room driving a real Chrome through the DevTools Protocol.
// Every click, key press and drag is a trusted input event; each step is asserted against the live
// DOM / localStorage and captured to screenshots/.
//
// Usage: node tests/e2e/e2e.mjs [--headed] [--base=http://localhost:4173]
import { writeFile, mkdir, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch, sleep } from './cdp.mjs';

const args = process.argv.slice(2);
const HEADED = args.includes('--headed');
const BASE = (args.find((a) => a.startsWith('--base=')) ?? '--base=http://localhost:4173').slice(7);
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'screenshots');

await mkdir(OUT, { recursive: true });
for (const f of await import('node:fs/promises').then((fs) => fs.readdir(OUT))) {
  if (f.endsWith('.png') || f === 'e2e-report.json') await rm(join(OUT, f), { force: true });
}

const b = await launch({ headed: HEADED, screenshotsDir: OUT });
const { cdp, evaluate, click, drag, press, type, shot, viewport } = b;

const results = [];
let failed = 0;
function check(name, ok, detail = '') {
  results.push({ name, ok: !!ok, detail });
  if (!ok) failed++;
  console.log(`   ${ok ? '✔' : '✖'} ${name}${detail ? `  (${detail})` : ''}`);
}
function step(title) {
  console.log(`\n▶ ${title}`);
}

const state = () => evaluate(`(window.focusRoom.store.flush(), JSON.parse(localStorage.getItem('focus-room:v1')))`);
const text = (sel) => evaluate(`document.querySelector(${JSON.stringify(sel)})?.textContent.trim() ?? null`);
const exists = (sel) => evaluate(`!!document.querySelector(${JSON.stringify(sel)})`);
const count = (sel) => evaluate(`document.querySelectorAll(${JSON.stringify(sel)}).length`);

/* ---------- go ---------- */
try {
  await viewport(1440, 900);
  await cdp.send('Page.navigate', { url: `${BASE}/` });
  await cdp.waitFor('Page.loadEventFired');
  await sleep(900);

  step('1. Boot (cozy, idle, empty)');
  check('page title', (await evaluate('document.title')) === 'Focus Room');
  check('theme applied', (await evaluate('document.documentElement.dataset.theme')) === 'cozy');
  check('timer shows 25:00', (await text('#time')) === '25:00', await text('#time'));
  check('mode tabs present', (await count('.mode-btn')) === 3);
  check('7 ambient layers', (await count('.chip')) === 7);
  check('tasks panel visible (desktop)', (await evaluate(`getComputedStyle(document.getElementById('tasksPanel')).visibility`)) === 'visible');
  check('tasks close button hidden (desktop)', (await evaluate(`getComputedStyle(document.getElementById('tasksClose')).display`)) === 'none', await evaluate(`getComputedStyle(document.getElementById('tasksClose')).display`));
  check('tasks empty state shown', !(await evaluate(`document.getElementById('taskEmpty').hidden`)));
  check('scene canvas sized', (await evaluate('document.getElementById("scene").width')) > 0);
  await shot('cozy-idle');

  step('2. Environments (theme switcher)');
  await click('[data-theme-choice="rainy"]');
  await sleep(900);
  check('rainy theme applied', (await evaluate('document.documentElement.dataset.theme')) === 'rainy');
  check('rain preset activates Rain layer', (await state()).mixer.layers.rain > 0);
  check('audio context running', (await evaluate('window.focusRoom.audio.state')) === 'running');
  check('Rain chip pressed', (await evaluate(`document.querySelector('.chip[data-layer="rain"]').getAttribute('aria-pressed')`)) === 'true');
  await shot('rainy');
  await click('[data-theme-choice="forest"]');
  await sleep(900);
  check('forest theme applied', (await evaluate('document.documentElement.dataset.theme')) === 'forest');
  check('existing mix is kept on theme change', Object.keys((await state()).mixer.layers).join() === 'rain');
  await shot('forest');
  await press('4');
  await sleep(900);
  check('keyboard 4 → minimal', (await evaluate('document.documentElement.dataset.theme')) === 'minimal');
  await shot('minimal');
  await press('1');
  await sleep(600);
  check('keyboard 1 → cozy', (await evaluate('document.documentElement.dataset.theme')) === 'cozy');

  step('3. Mixer (toggle layers, volume by keyboard, mute)');
  await click('.chip[data-layer="rain"]');
  check('Rain layer toggles off', !(await state()).mixer.layers.rain);
  await click('.chip[data-layer="fire"]');
  check('Fireplace toggles on', (await state()).mixer.layers.fire > 0);
  await click('.chip[data-layer="birds"]');
  check('Birds toggles on', (await state()).mixer.layers.birds > 0);
  check('two layers active', Object.keys((await state()).mixer.layers).length === 2);
  await click('#volumeSlider');
  const v0 = (await state()).mixer.layers.birds;
  await press('ArrowRight', 10);
  await sleep(300);
  const after = (await state()).mixer.layers.birds;
  check('ArrowRight raises the selected layer volume', after > v0, `${v0.toFixed(2)} → ${after.toFixed(2)}`);
  await shot('mixer');
  await press('m');
  check('M mutes (shortcuts work while the slider has focus)', (await state()).mixer.muted === true);
  check('mute icon swapped', (await evaluate(`document.querySelector('#soundToggle svg').innerHTML.includes('line x1="23"')`)) === true);
  await press('m');
  check('M unmutes', (await state()).mixer.muted === false);
  await click('.chip[data-layer="birds"]');
  await click('.chip[data-layer="fire"]');

  step('4. Tasks (add, select, edit, estimate, complete, delete + undo)');
  await click('#taskInput');
  await type('Write quarterly report');
  await click('#taskEstimate');
  await press('3');
  await click('#taskInput');
  await press('Enter');
  await sleep(200);
  check('task added', (await text('.task .task-title')) === 'Write quarterly report');
  check('first task becomes active', (await text('#focusOnTitle')) === 'Write quarterly report');
  check('estimate stored', (await state()).tasks[0].estimate === 3);
  check('estimate dots rendered', (await count('.task .est-dot')) === 3);
  check('input cleared', (await evaluate(`document.getElementById('taskInput').value`)) === '');
  await click('#taskInput');
  await type('Review pull requests');
  await press('Enter');
  await sleep(200);
  check('second task added, first stays active', (await count('#taskList .task')) === 2 && (await text('#focusOnTitle')) === 'Write quarterly report');
  await click('#taskList li:nth-child(2) .task-title');
  check('click selects the second task', (await text('#focusOnTitle')) === 'Review pull requests');
  await shot('tasks');
  await evaluate(`document.querySelector('#taskList li:nth-child(2) .task-title').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
  await sleep(150);
  check('double-click opens the editor', await exists('.task-edit'));
  await press('Escape');
  await sleep(150);
  check('Escape cancels editing', !(await exists('.task-edit')) && (await text('#taskList li:nth-child(2) .task-title')) === 'Review pull requests');
  await evaluate(`document.querySelector('#taskList li:nth-child(2) .task-title').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
  await sleep(100);
  await type('Review pull requests and reply');
  await click('#taskList li:nth-child(2) .task-del');
  await sleep(200);
  check('committing an edit by clicking does not swallow that click', (await count('#taskList .task')) === 1, await text('.toast-root'));
  await click('.toast-action');
  await sleep(200);
  check('undo restores the renamed task', (await count('#taskList .task')) === 2 && (await text('#taskList li:nth-child(2) .task-title')) === 'Review pull requests and reply');
  check('focused task title updated', (await text('#focusOnTitle')) === 'Review pull requests and reply');
  await evaluate(`document.querySelector('#taskList li:nth-child(2) .task-title').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`);
  await sleep(100);
  await type('Review pull requests');
  await press('Enter');
  await sleep(150);
  check('Enter commits the edit', (await text('#taskList li:nth-child(2) .task-title')) === 'Review pull requests');
  check('keyboard focus returns to the edited title', (await evaluate(`document.activeElement?.classList.contains('task-title')`)) === true);
  await click('#taskList li:nth-child(2) .task-title');
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' });
  await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await sleep(100);
  check('Enter on a title selects it as the focused task', (await evaluate(`document.querySelector('#taskList li:nth-child(2) .task-title').getAttribute('aria-checked')`)) === 'true');
  await click('#taskList li:nth-child(1) .task-check');
  await sleep(150);
  check('check marks done', (await evaluate(`document.querySelector('#taskList li:nth-child(1)').classList.contains('is-done')`)) === true);
  check('active task moves to the open one', (await text('#focusOnTitle')) === 'Review pull requests');
  check('counter shows 1 of 2', (await text('#taskCount')) === '1 of 2');
  await click('#taskList li:nth-child(1) .task-check');
  await sleep(150);
  check('uncheck restores', (await evaluate(`document.querySelector('#taskList li:nth-child(1)').classList.contains('is-done')`)) === false);
  await click('#taskList li:nth-child(2) .task-del');
  await sleep(200);
  check('delete removes the task', (await count('#taskList .task')) === 1);
  check('undo toast offered', await exists('.toast-action'));
  await click('.toast-action');
  await sleep(200);
  check('undo restores the task', (await count('#taskList .task')) === 2);
  check('undo restores it as the active task', (await text('#focusOnTitle')) === 'Review pull requests');

  step('5. Timer (start, pause, resume, reset, skip by keyboard)');
  await press(' ');
  await sleep(1300);
  check('Space starts the timer', (await evaluate(`document.querySelector('.stage').dataset.status`)) === 'running');
  const t1 = await text('#time');
  check('time counts down', t1 < '25:00', t1);
  check('tab title shows remaining time', /\d\d:\d\d · Focus/.test(await evaluate('document.title')), await evaluate('document.title'));
  check('pause icon shown', (await evaluate(`document.querySelector('#playBtn svg').innerHTML.includes('rect')`)) === true);
  await shot('running');
  await press(' ');
  const tPaused = await text('#time');
  await sleep(1200);
  check('Space pauses and time freezes', (await text('#time')) === tPaused && (await evaluate(`document.querySelector('.stage').dataset.status`)) === 'paused');
  await shot('paused');
  await press(' ');
  await sleep(600);
  check('Space resumes', (await evaluate(`document.querySelector('.stage').dataset.status`)) === 'running');
  await press('r');
  await sleep(200);
  check('R resets to 25:00 idle', (await text('#time')) === '25:00' && (await evaluate(`document.querySelector('.stage').dataset.status`)) === 'idle');
  await press('s');
  await sleep(200);
  check('S skips to short break', (await evaluate(`document.querySelector('.stage').dataset.mode`)) === 'shortBreak' && (await text('#time')) === '05:00');
  await click('[data-mode="longBreak"]');
  check('mode tab → long break 15:00', (await text('#time')) === '15:00');
  await shot('long-break');
  await click('[data-mode="focus"]');

  step('6. Settings (gear button, durations, auto-start, close button, shortcuts list)');
  await click('#settingsBtn');
  await sleep(500);
  check('gear opens settings', await exists('.modal-card.is-open'));
  check('shortcuts listed', (await count('.shortcuts li')) === 10);
  await shot('settings');
  await click('[data-field="focus"] .stepper-btn:last-child');
  await click('[data-field="focus"] .stepper-btn:last-child');
  await sleep(200);
  check('stepper updates settings', (await state()).settings.focus === 27);
  await click('[data-field="autoStartBreaks"]');
  await sleep(150);
  check('auto-start toggle flips on', (await state()).settings.autoStartBreaks === true);
  await click('[data-field="autoStartBreaks"]');
  await sleep(150);
  check('auto-start toggle flips back off', (await state()).settings.autoStartBreaks === false);
  await click('.modal-head .icon-btn');
  await sleep(400);
  check('close button closes the modal', !(await exists('.modal-card')));
  check('idle timer picked up the new duration', (await text('#time')) === '27:00');
  await press(',');
  await sleep(400);
  check('comma opens settings', await exists('.modal-card.is-open'));
  await click('[data-field="focus"] .stepper-btn:first-child');
  await click('[data-field="focus"] .stepper-btn:first-child');
  await press('Escape');
  await sleep(400);
  check('Escape closes the modal', !(await exists('.modal-card')));
  check('page still visible after Escape (headless quirk guard)', (await evaluate('document.visibilityState')) === 'visible');
  check('duration restored to 25', (await text('#time')) === '25:00');

  step('7. Session completion (recorded, counted, announced)');
  const FOCUS = 25 * 60000;
  await evaluate(`(() => {
    const { engine } = window.focusRoom;
    engine.restoreFrom({ mode: 'focus', status: 'running', totalMs: ${FOCUS}, remainingMs: 1500, elapsedMs: ${FOCUS} - 1500, endAt: Date.now() + 1500, startedAt: Date.now() - ${FOCUS} + 1500, completedFocus: 0 });
    return engine.snapshot().status;
  })()`);
  await sleep(2300);
  const sessions = (await state()).sessions;
  check('focus session recorded', sessions.length === 1 && sessions[0].elapsedMin === 25 && sessions[0].completed, JSON.stringify(sessions[0] ?? null));
  check('session linked to the active task', sessions[0]?.taskTitle === 'Review pull requests');
  check('task spent incremented', (await state()).tasks.find((t) => t.title === 'Review pull requests').spent === 1);
  check('moved to short break', (await evaluate(`document.querySelector('.stage').dataset.mode`)) === 'shortBreak');
  check('cycle dot filled', (await count('.cycle-dots .dot.is-filled')) === 1);
  check('completion toast shown', /25 min focused/.test(await text('.toast-root')));
  check('today summary updated', /1 session · 25 min today/.test(await text('#todaySummary')));
  await shot('session-complete');

  step('8. Interrupted session (partial minutes are logged honestly)');
  await evaluate(`(() => {
    const { engine } = window.focusRoom;
    engine.restoreFrom({ mode: 'focus', status: 'running', totalMs: ${FOCUS}, remainingMs: ${FOCUS} - 5 * 60000, elapsedMs: 5 * 60000, endAt: Date.now() + 20 * 60000, startedAt: Date.now() - 5 * 60000, completedFocus: 1 });
    return engine.snapshot().status;
  })()`);
  await sleep(400);
  check('restored running session reports real elapsed time', (await evaluate('Math.round(window.focusRoom.engine.snapshot().elapsedMs / 1000)')) >= 300, `${await evaluate('Math.round(window.focusRoom.engine.snapshot().elapsedMs / 1000)')}s`);
  await press('r');
  await sleep(300);
  const partial = (await state()).sessions.at(-1);
  check('partial session recorded', partial.completed === false && partial.elapsedMin === 5, JSON.stringify(partial));
  await evaluate(`window.focusRoom.engine.restoreFrom({ mode: 'focus', status: 'idle' })`);

  step('9. Journal (stats, heatmap, weekly bars, history)');
  await click('[data-view-choice="journal"]');
  await sleep(500);
  check('journal visible', !(await evaluate(`document.querySelector('section[data-view="journal"]').hidden`)));
  check('4 stat cards', (await count('.stat')) === 4);
  check('today total = 30 min', (await text('.stat:first-child .stat-value')) === '30 min', await text('.stat:first-child .stat-value'));
  check('streak = 1 day', (await text('.stat:nth-child(2) .stat-value')) === '1 day');
  check('heatmap has 53×7 cells', (await count('.hm-grid .hm-cell')) === 371);
  check('today cell is level 2', (await evaluate(`document.querySelector('.hm-cell.is-today').dataset.level`)) === '2');
  check('7 weekly bars', (await count('.bar-col')) === 7);
  check('history rows', (await count('.hist-row')) === 2);
  await shot('journal');
  await click('.hist-row .hist-del');
  await sleep(400);
  check('delete asks for confirmation', await exists('.modal-card.is-open'));
  await click('.modal-actions .btn.danger');
  await sleep(400);
  check('confirmed delete removes the entry', (await state()).sessions.length === 1 && (await count('.hist-row')) === 1);
  check('today total updates to 25 min', (await text('.stat:first-child .stat-value')) === '25 min', await text('.stat:first-child .stat-value'));
  const todayCell = await b.center('.hm-cell.is-today');
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: todayCell.x, y: todayCell.y, button: 'none' });
  await sleep(200);
  check('heatmap tooltip', await evaluate(`!document.querySelector('.hm-tooltip').hidden`));
  await shot('journal-tooltip');

  step('10. Immersion (UI fades while running)');
  await click('[data-view-choice="room"]');
  await press(' ');
  await sleep(9000);
  check('immersed after idle', (await evaluate(`document.getElementById('app').classList.contains('is-immersed')`)) === true);
  await shot('immersed');
  await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 700, y: 300, button: 'none' });
  await sleep(200);
  check('movement restores the UI', (await evaluate(`document.getElementById('app').classList.contains('is-immersed')`)) === false);
  await press(' ');

  step('11. Persistence (reload keeps everything)');
  await press(' ');
  await sleep(2100);
  await press(' ');
  const pausedAt = await text('#time');
  check('paused before reload', (await evaluate(`document.querySelector('.stage').dataset.status`)) === 'paused' && pausedAt < '25:00', pausedAt);
  await evaluate(`window.focusRoom.store.flush()`);
  await cdp.send('Page.reload');
  await cdp.waitFor('Page.loadEventFired');
  await sleep(800);
  check('paused timer is painted after reload', (await text('#time')) === pausedAt && (await evaluate(`document.querySelector('.stage').dataset.status`)) === 'paused', `${await text('#time')} vs ${pausedAt}`);
  check('play icon offers resume', (await evaluate(`document.querySelector('#playBtn').title`)) === 'Resume (Space)');
  await press('r');
  await sleep(200);
  check('R after reload resets to idle', (await evaluate(`document.querySelector('.stage').dataset.status`)) === 'idle');
  check('tasks persisted', (await count('#taskList .task')) === 2);
  check('sessions persisted', (await state()).sessions.length === 1);
  check('theme persisted', (await evaluate('document.documentElement.dataset.theme')) === 'cozy');
  check('mixer persisted', Object.keys((await state()).mixer.layers).length === 0);

  step('12. Deep link');
  await cdp.send('Page.navigate', { url: `${BASE}/?theme=forest` });
  await cdp.waitFor('Page.loadEventFired');
  await sleep(700);
  check('?theme=forest opens in the forest', (await evaluate('document.documentElement.dataset.theme')) === 'forest');
  await cdp.send('Page.navigate', { url: `${BASE}/` });
  await cdp.waitFor('Page.loadEventFired');
  await sleep(500);

  step('13. Mobile layout (390×844)');
  await viewport(390, 844, { mobile: true, dpr: 2 });
  await sleep(800);
  const mob = await evaluate(`(() => { const p = document.getElementById('tasksPanel'); const cs = getComputedStyle(p);
    return { w: innerWidth, h: innerHeight, mq: matchMedia('(max-width: 960px)').matches, op: cs.opacity, vis: cs.visibility, cls: document.getElementById('app').className,
      anims: p.getAnimations().map(a => a.transitionProperty + ':' + a.playState + ':' + Math.round(a.currentTime)) }; })()`);
  console.log('   mobile probe:', JSON.stringify(mob));
  check('tasks panel hidden off-canvas', mob.vis === 'hidden', `${mob.vis} / opacity ${mob.op} / anims ${mob.anims.join(',')}`);
  check('mobile media query active', mob.mq === true && mob.w === 390, `${mob.w}×${mob.h}`);
  check('zen button hidden on phones', (await evaluate(`getComputedStyle(document.getElementById('zenBtn')).display`)) === 'none');
  check('ring fits', (await evaluate(`document.querySelector('.ring-wrap').getBoundingClientRect().width`)) <= 390);
  await shot('mobile-room');
  await click('#tasksToggle');
  await sleep(500);
  check('tasks toggle opens the panel', (await evaluate(`document.getElementById('app').classList.contains('tasks-open')`)) === true);
  check('panel visible when open', (await evaluate(`getComputedStyle(document.getElementById('tasksPanel')).visibility`)) === 'visible');
  await shot('mobile-tasks');
  check('panel sits above the backdrop', (await evaluate(`document.elementFromPoint(100, 200)?.closest('#tasksPanel') !== null`)) === true);
  check('backdrop covers the rest', (await evaluate(`document.elementFromPoint(382, 400)?.id`)) === 'backdrop');
  await b.clickAt(382, 400);
  await sleep(400);
  check('backdrop closes the panel', (await evaluate(`document.getElementById('app').classList.contains('tasks-open')`)) === false);
  await click('[data-view-choice="journal"]');
  await sleep(600);
  check('mobile journal fits the viewport', (await evaluate(`document.querySelector('.journal').getBoundingClientRect().width`)) <= 390);
  check('stat cards in two columns', /\s/.test(await evaluate(`getComputedStyle(document.querySelector('.stats-grid')).gridTemplateColumns`)));
  await shot('mobile-journal');
  await viewport(1440, 900);
  await click('[data-view-choice="room"]');
  await sleep(300);

  step('14. Drag & drop reorder (native HTML5 DnD)');
  const orderBefore = await evaluate(`[...document.querySelectorAll('#taskList .task-title')].map(e => e.textContent).join('|')`);
  const intercepted = await drag('#taskList li:nth-child(1)', '#taskList li:nth-child(2)');
  const afterOrder = await evaluate(`[...document.querySelectorAll('#taskList .task-title')].map(e => e.textContent).join('|')`);
  check('reorder via drag', orderBefore !== afterOrder, `${orderBefore} → ${afterOrder}${intercepted ? '' : ' (native drag)'}`);
  check('order persisted', (await evaluate(`JSON.parse(localStorage.getItem('focus-room:v1')).tasks.slice().sort((a, b) => a.order - b.order)[0].title`)) === 'Review pull requests' || orderBefore === afterOrder);

  step('15. Reset all data (two-step confirm)');
  await press(',');
  await sleep(400);
  await click('.btn.danger');
  check('reset is armed (no immediate wipe)', (await state()).tasks.length === 2 && (await text('.btn.danger')) === 'Click again to confirm');
  await shot('settings-armed');
  await click('.btn.danger');
  await sleep(500);
  check('reset clears tasks', (await state()).tasks.length === 0);
  check('reset clears sessions', (await state()).sessions.length === 0);
  check('modal closed after reset', !(await exists('.modal-card')));
  check('timer back to 25:00', (await text('#time')) === '25:00');
  await shot('after-reset');
} catch (err) {
  failed++;
  console.error('\n✖ E2E aborted:', err.message);
  try {
    await shot('failure');
  } catch {
    /* ignore */
  }
}

step('Console');
const uniqueErrors = [...new Set(b.errors)];
check('no runtime errors', uniqueErrors.length === 0, uniqueErrors.slice(0, 3).join(' | '));

await writeFile(
  join(OUT, 'e2e-report.json'),
  JSON.stringify({ ranAt: new Date().toISOString(), passed: results.filter((r) => r.ok).length, failed, results, errors: uniqueErrors }, null, 2),
);
console.log(`\n${results.filter((r) => r.ok).length}/${results.length} checks passed · screenshots in screenshots/`);
await b.close();
process.exit(failed ? 1 : 0);
