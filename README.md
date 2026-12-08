# Autumn Pantry

A cozy low-poly 3D puzzle game for desktop and mobile browsers. Help a little squirrel stock its pantry
before winter: drag acorns, chestnuts, mushrooms, pinecones and berries onto a wooden tray, connect four or
more of the same food to collect them, and keep space open as autumn leaves start to fall.

![Desktop](docs/screenshots/desktop-02-populated.png)

| Mobile | Collection | Game over |
|---|---|---|
| ![](docs/screenshots/mobile-01-initial.png) | ![](docs/screenshots/mobile-04-collect.png) | ![](docs/screenshots/mobile-05-gameover.png) |

## How to play

- **Drag** a piece from one of the three tree-stump plates onto the tray. Or **click** a piece: it sticks to
  the cursor (centred on it) and one click on the tray drops it; click anywhere else to put it back. On touch screens, tap a piece, tap a
  spot to preview, and tap again to confirm. Pieces can be placed in any order.
- **Rotate** by tapping the selected piece, the ↻ button, `R`, the mouse wheel, right-click, or a second
  finger while dragging.
- Connect **4 or more** of the same food side by side (not diagonally) and the squirrel collects them.
  Bigger groups score disproportionately more.
- **Forager's bundles** carry two foods and can complete two groups at once (×1.5 / ×2 …).
- **Streaks**: collect at least every other placement to build a multiplier (up to ×4).
- **Leaves**: from round 3, leaves fall onto spots announced a round in advance (hovering leaf markers).
  Fill a marked spot to block its leaf, or collect food next to a fallen leaf to sweep it away (+15).
- The game ends when none of your remaining pieces fit anywhere, in any rotation. No timers.

Keyboard: `1` `2` `3` pick a piece · arrows move the preview · `R` rotate · `Enter` place · `Esc` cancel ·
`H` help · `P` pantry book.

### Pantry book

The book button (or `P`) opens lifetime totals per food, 14 milestones with progress bars, and a Style tab.
Milestones unlock cosmetics: tray woods (birch, walnut, cherry, golden harvest) and squirrel accessories
(cosy scarf, acorn cap, autumn flower). Milestones pop up mid-game and are listed on the game-over card.
No currencies, timers or purchases.

### Modes

- **Classic** — a new random seed every game; personal best stored locally. `?seed=ABC123` reproduces a
  game (the seed is shown on the game-over screen and included when sharing).
- **Daily challenge** — the same piece sequence for every player on a UTC date (`?daily=2026-12-06`),
  with its own local best and attempt count. Retry as often as you like.
- **Share** copies a short score summary with a challenge link (uses the native share sheet on phones).

## Running

Requires Node.js ≥ 20.19 (Vite 8).

```bash
npm install
npm run dev          # http://127.0.0.1:5188  (dev asset inspector: /inspector.html)
npm run build        # type-check + production build into dist/
npm run preview      # serve dist/ at http://127.0.0.1:4188
```

### Tests

```bash
npm test             # Vitest: rules, scoring, RNG/daily determinism, persistence, sharing,
                     # asset licensing/manifest checks, balance regression guards (81 tests)
npx playwright install chromium
npm run test:e2e     # Playwright on the production build, desktop + Pixel 7 touch profiles (56 tests)
npm run simulate -- --games 200            # balance simulator (random / greedy / planner)
npm run simulate -- --sweep --games 30     # compare candidate configurations
npm run screenshots  # regenerate docs/screenshots (needs `npm run preview` running)
node scripts/perf.mjs                      # load time, FPS, draw calls (needs preview running)
```

Append `?test=1` to the URL to expose `window.__ap` test hooks (state inspection, scripted moves).

## Deployment

The build is fully static with relative paths (`base: './'`), so it works from any sub-path.

- **GitHub Pages**: push to `main` on GitHub and enable *Settings → Pages → Source: GitHub Actions*.
  `.github/workflows/deploy.yml` runs the unit tests, builds, runs the e2e suite, and deploys `dist/`.
- **itch.io**: `npm run package:itch` creates `autumn-pantry-itch.zip` with `index.html` at the root.
  Upload it as an HTML project and tick "This file will be played in the browser" (suggested viewport
  1280×800, enable "Mobile friendly" and "Fullscreen button").
- **Any static host**: upload the contents of `dist/`.

### Analytics (optional)

Anonymous play stats use [GoatCounter](https://www.goatcounter.com) (free for reasonable public use, no
cookies, no personal data). The game sends GoatCounter's documented `/count` pixel requests itself, with no
third-party script: one page view plus coarse events (`game-start`, `game-over` with a score *range*,
`tutorial-start`/`tutorial-finished`, `milestone`, `pantry-open`, `share`). See `src/meta/analytics.ts`.

It is **off unless configured**: create a site at goatcounter.com, then set its code as a repo variable,
e.g. `gh variable set GOATCOUNTER_CODE --body my-code` (or `VITE_GOATCOUNTER=my-code npm run build`
locally). Nothing is sent from localhost, in `?test=1`, with Do Not Track / Global Privacy Control on, or when
the player turns *Settings → Anonymous play stats* off.

The app has no backend, accounts or paid services; records, settings, tutorial state and the in-progress
game (per mode) are stored in `localStorage`. The renderer/logic split keeps it ready for desktop packaging
(Electron/Tauri) later.

## Project structure

```
src/
  core/        pure game rules — no Three.js, no DOM (fully unit-tested & simulatable)
    rng.ts       seeded sfc32 RNG, string hashing, daily seeds
    pieces.ts    shapes, order-preserving rotation, round generation (bundles)
    board.ts     board state, placement validation, connected components, collection
    scoring.ts   group / multi-group / streak scoring
    game.ts      authoritative game state machine (deal, leaves, streaks, game over, save/load)
    config.ts    tuned balance parameters
    share.ts     share text + challenge URLs
  sim/         bot strategies + headless simulator
  render/      Three.js: stage & camera fit, environment, tray, food (instanced), squirrel rig, effects
  app/         App (boot, modes, persistence, input wiring) · GameView (visual state, drag/tap/keyboard,
               animation choreography) · tutorial
  audio/       procedural Web Audio SFX, ambience and music
  ui/          DOM HUD, modals, tutorial coach, icons, styles
  persist/     localStorage persistence (falls back to memory)
public/assets/ local 3D assets (characters/, food/, furniture/, environment/) + manifest.json
scripts/       simulator CLI, screenshot / perf capture, asset manifest generator, itch packaging
tests/         Vitest unit tests            e2e/  Playwright browser tests
docs/          BALANCE.md (simulation report), DESIGN.md, sim/ raw results, screenshots/
```

## Technical notes

- **Rendering**: Three.js r187 (WebGL 2). Fixed perspective camera that auto-fits the play area into the
  safe viewport for portrait (tray below the board, squirrel behind) and landscape (squirrel left, tray
  right). Warm hemisphere + soft directional sun, ACES tone mapping, PCF shadows, fog fade at the diorama edge.
- **Draw calls**: all Kenney props are colour-baked into vertex colours and merged into two meshes (solid +
  wind-swayed foliage); food renders through one `InstancedMesh` per food type (+ ghost previews + instanced
  contact shadows). Typical frame: ~65 draw calls (incl. shadow pass) on high, ~39 on low.
- **Quality**: Auto picks high/medium/low from device hints (coarse pointer, memory, cores) and steps down
  once if the first seconds run below ~35 FPS. Low disables shadows and particles and caps the pixel ratio.
- **Squirrel**: the Grab3D model is a static sculpt; a skeleton is generated at runtime with computed skin
  weights, and all behaviour is procedural (breathing, blinking, tail sway, look-at, a bounding run with
  body pitch and a streaming tail, catching and carrying food to the basket, eating, grooming, stretching,
  yawning, celebrating, reacting to pokes, falling asleep at game over). While you think it sometimes
  buries an acorn or pounces on a falling leaf; it says "so close!" when you make a group of three, gets
  nervous as the tray fills, and sighs with relief when a collection clears a crowded tray. Accessories
  are parented to its bones.
- **Determinism**: the piece sequence depends only on the seed (separate RNG streams for pieces and
  leaves), so daily challenges are identical for everyone regardless of how they play. Game logic is
  synchronous and independent of frame rate; animations only mirror it.
- **Accessibility**: foods differ by silhouette, not only colour; keyboard play; `prefers-reduced-motion`
  (or the setting) shortens/softens motion; ARIA live announcements for collections; focus-visible styles.

## Credits

See [ASSET_CREDITS.md](ASSET_CREDITS.md) (generated with the machine-readable `public/assets/manifest.json`).
CC-BY 3.0 models by Poly by Google (acorn, pinecone, basket) via Poly Pizza; CC0 assets by Kenney and Grab3D;
fonts Fredoka and Nunito (OFL). Sounds and music are synthesised in code.

## Known limitations

- Balance was tuned with bots and scripted browser input; it has **not been playtested with humans** yet.
  Expect to revisit leaf growth and bundle frequency after real sessions.
- Mobile performance was measured with device emulation on desktop hardware, not on physical phones.
- Audio is synthesised; it is pleasant and quiet but simpler than recorded foley/music.
- The squirrel's motion is procedural (no authored clips) and the model has no leg bones, so its bounding run
  is conveyed through the body, squash/stretch and tail rather than individual legs.
- Global leaderboards, achievements and extra companions are not implemented (out of scope for v1).
