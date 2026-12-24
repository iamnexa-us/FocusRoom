# Focus Room

An immersive focus room for students and working professionals: a customizable Pomodoro timer inside four ambient environments, procedurally generated soundscapes, a daily task manager, session history and a productivity heatmap.

**Zero dependencies. Zero build step. No accounts, no network calls.** Everything is stored in your browser.

![Focus Room — cozy](screenshots/01-cozy-idle.png)

## Environments

| Cozy | Rainy | Forest | Minimal |
|---|---|---|---|
| Hearth glow, rising embers, crackling fire | Rain streaks, lightning synced to thunder | Pine silhouettes, fireflies, birdsong | Nothing but the clock |
| ![cozy](screenshots/01-cozy-idle.png) | ![rainy](screenshots/02-rainy.png) | ![forest](screenshots/03-forest.png) | ![minimal](screenshots/04-minimal.png) |

Each environment is a palette, a procedural canvas scene and a signature sound. Switch with the top bar or keys `1`–`4`. A `?theme=rainy` URL opens straight into an environment.

## Features

- **Pomodoro timer** — focus / short break / long break, configurable durations and long-break interval, optional auto-start, progress ring, cycle dots, tab-title countdown. The clock is anchored to an absolute end time, so it survives sleep, reloads and closed tabs (a session that ends while you are away is still recorded).
- **Ambient sounds, synthesized live** with the Web Audio API — rain, thunder, fireplace, wind, birds, stream and deep-focus noise. Mix any layers, set each layer's volume, mute everything with `M`. No audio files, no streaming.
- **Daily tasks** — add with an estimated number of sessions, pick the task you are focusing on, complete, delete (with undo), rename (double-click), reorder (drag). Unfinished tasks from earlier days wait in a backlog you can bring to today.
- **Honest session log** — completed sessions are recorded; interrupted sessions still log the minutes you actually focused (≥ 1 min).
- **Journal** — today / streak / week / all-time stats, a 53-week GitHub-style heatmap with tooltips, a 7-day bar chart and the full history grouped by day.
- **Immersion** — while the timer runs, the interface fades away after 8 s of inactivity and returns on movement. Zen mode (`⛶`) goes fullscreen. `Esc` leaves.
- **Alerts** — soft synthesized chime, optional desktop notifications, toasts.
- **Your data, yours** — everything in `localStorage`; export / import a JSON backup; two-step reset.

## Run it

```bash
cd focus-room
npm start            # zero-dependency static server → http://localhost:4173
```

Any static server works too (`python3 -m http.server 4173`). Opening `index.html` directly via `file://` does not work because browsers block ES modules on that protocol.

## Keyboard shortcuts

| Key | Action |
|---|---|
| `Space` | Start / pause |
| `R` | Reset session |
| `S` | Skip to the next mode |
| `1` – `4` | Switch environment |
| `T` | Toggle tasks panel |
| `J` | Room ↔ Journal |
| `M` | Mute ambience |
| `N` | New task |
| `,` | Settings |
| `Esc` | Leave immersion / close panel |

## Architecture

Vanilla JavaScript (ES modules) + plain CSS. No framework, no bundler.

```
focus-room/
├── index.html              markup for the whole shell
├── server.mjs              tiny static server (Node, no deps)
├── css/
│   ├── tokens.css          design tokens + the four theme palettes
│   ├── base.css            reset, scene canvas, atmosphere/grain
│   ├── layout.css          app shell, top bar, mixer, responsive rules
│   ├── components.css      buttons, chips, range, select, cards
│   ├── timer.css           ring, digits, controls, cycle dots
│   ├── tasks.css           tasks panel and rows
│   ├── journal.css         stats, heatmap, bars, history
│   └── overlays.css        backdrop, modal, settings, toasts, immersion
└── js/
    ├── main.js             bootstrap: wiring, session recording, rehydrate
    ├── core/               bus, store (+hydration), actions, storage, format, notify
    ├── features/           timer.js (Pomodoro engine), stats.js (pure analytics)
    ├── audio/              engine.js (Web Audio buses, fades, chime) + layers/*
    ├── scenes/             renderer.js (canvas loop, crossfade) + cozy/rainy/forest
    └── ui/                 app shell, timer view, mixer, tasks, journal, heatmap,
                            settings, modal, toast, icons, dom helpers
```

Design rules: the engine and stats are pure (injectable clock, no DOM) and unit-tested; all state mutations go through `js/core/actions.js`; views subscribe to typed store commits (`tasks`, `sessions`, `mixer`, `theme`, …); the audio context is created lazily on the first user gesture; the canvas loop pauses when the tab is hidden and respects `prefers-reduced-motion`.

## Tests

```bash
npm test                       # 31 unit tests (node:test): engine, store/actions, stats, formatting
npm run e2e                    # 119 end-to-end checks in a real Chrome (headless)
node tests/e2e/e2e.mjs --headed  # same, with a visible window you can watch
```

The E2E driver (`tests/e2e/cdp.mjs`) talks to Chrome over the DevTools Protocol with no dependencies: every click, key press and drag is a trusted input event, each step is asserted against the live DOM and `localStorage`, console errors fail the run, and a screenshot is captured after each step into `screenshots/` (plus `screenshots/e2e-report.json`). It covers desktop 1440×900 and mobile 390×844, all four environments, tasks CRUD + undo + drag reorder, timer controls, settings, session completion and interruption, journal, immersion, persistence across reload, the deep link, and data reset.

Requires Google Chrome (set `CHROME=/path/to/chrome` to use another build) and the server running on `http://localhost:4173` (`npm start`), or pass `--base=http://…`.

## Browser support

Current Chrome, Edge, Safari 16+ and Firefox (ES modules, container query units, `backdrop-filter`, Web Audio). On older browsers the digits fall back to a viewport-relative size and panels lose their blur.

## Privacy

No analytics, no network requests after load, no external fonts or assets. All data lives in `localStorage` under `focus-room:v1` and never leaves the device.
