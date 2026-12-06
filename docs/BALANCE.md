# Balance evaluation

All numbers come from the headless simulator (`src/sim/`, CLI `npm run simulate`). Each game is played to game over
(or a 600-placement cap that marks "effectively endless") with reproducible seeds `sim-0 … sim-N`.
Raw JSON for every run is in `docs/sim/`.

**Strategies**

| Bot | What it does |
|---|---|
| `random` | Uniformly random legal placement (any piece, rotation, position). |
| `greedy` | Maximises the immediate collection value of the move (ties random). |
| `planner` | One-ply search with a board evaluation: open space, placement flexibility for generic shapes, group potential (groups with room to grow), isolated holes, dead food, leaves; blocks announced leaf spots; keeps the remaining tray placeable. |

> Simulated placements are **not** human session length, and a strong bot score is not proof of fun.
> These runs were used to find rule problems and to tune parameters; the feel was then checked by
> playing in the browser (desktop + touch emulation).

## 1. The specification as written plays forever

Starting rules: 7×7 board, 5 foods, single-food pieces of 1–3 cells, collect groups of ≥ 4.

| Config (30 seeds) | random: placements μ [p10 / p50 / p90] | greedy: placements μ | greedy capped at 600 | greedy board fill |
|---|---|---|---|---|
| A single-food, no pressure (spec baseline) | 54 [28 / 47 / 92] | **600** | **100 %** | 12 % |
| B single-food + leaves | 35 [24 / 30 / 56] | 525 | 73 % | 30 % |
| (first sweep) 4 foods / 6×6 board / threshold 5 | 32–77 | **600** | **100 %** | 12–24 % |

Two structural findings:

1. **Near-infinite games.** With a 3-cell single-food piece, any existing same-food item makes an immediate
   collection. A one-move-lookahead bot keeps the board ~12 % full indefinitely, whatever the board size,
   food count or threshold.
2. **Multi-group clears were impossible.** A connected single-food piece merges everything it touches into
   one group, so `multi-group moves per game = 0.0` in every single-food run — yet the brief asks to reward
   simultaneous clears.

## 2. Rule changes (minimal, documented deviations)

* **Forager's bundles** — some 2–3 cell pieces carry two foods (one cell differs). This makes multi-group
  clears possible and forces real spatial trade-offs (Block Blast-style "where do I put the odd one?").
* **Telegraphed falling leaves** — from round 3, leaves fall at the start of each round onto spots
  **announced one round ahead** (hovering leaf markers). Filling a marked spot blows that leaf away;
  collecting next to a fallen leaf sweeps it (+15). Leaves per fall grow over time ("winter is coming"), which
  gives every game a natural end while keeping it skill-driven rather than luck-driven.
* **Bundle ramp** — the bundle chance rises from 25 % to 50 % over the game (+1 %/round).
* **Streak window** — a streak survives one non-collecting placement ("collect at least every other move").

## 3. Tuning sweeps

Random + greedy (30 seeds; leaves every round, +1 leaf per 5 rounds, max 4):

| Config | random μ | greedy μ [p10 / p50 / p90] | greedy capped |
|---|---|---|---|
| C 30 % bundles, no leaves | 35 | 600 | 100 % |
| D 30 % bundles + leaves | 31 | 208 [74 / 179 / 478] | 3 % |
| E 45 % bundles + leaves | 26 | 101 | 0 % |
| F faster leaves (+1 per 3 rounds) | 31 | 178 | 0 % |
| G gentle leaves | 32 | 404 | 37 % |
| H 6×6 board | 22 (17 % end < 15 moves) | 99 | 0 % |
| I leaves **not** telegraphed | 28 | 147 | 0 % |
| J 20 % bundles | 33 | 363 | 20 % |

The planner still survived **600/600 placements in D, E and K** (40 % bundles) — a strong player could play
forever because leaves capped at 4 per round. Raising the cap and ramping bundles fixed that:

| Config (20 seeds) | random | greedy | planner [p10 / p50 / p90] |
|---|---|---|---|
| M 30 % bundles, leaves +1/4 rounds, max 8 | 30 | 89 | 140 [106 / 128 / 208] |
| N bundles 25→60 %, leaves +1/4, max 8 | 28 | 68 | 108 |
| O bundles 25→60 %, leaves +1/3, max 8 | 29 | 61 | 92 |
| P bundles 20→70 %, leaves +1/5, max 8 | 31 | 74 | 128 |

Streak window (config Q = bundles 25→50 %, leaves +1/4 max 8; 40 seeds):

| Streak window | random streak μ | greedy streak μ | planner streak μ | planner score μ |
|---|---|---|---|---|
| 3 placements (Block Blast-like) | 3.7 | 17.8 | 25.6 | 11,342 |
| **2 placements (shipped)** | 2.7 | 7.3 | 8.4 | 7,382 |
| 1 (back-to-back only) | 1.9 | 4.0 | 4.5 | 5,666 |

With window 3 the ×4 multiplier was effectively permanent for competent play; window 2 keeps streaks
meaningful and rewards planning without making them trivial.

## 4. Shipped configuration

`src/core/config.ts`

| Parameter | Value |
|---|---|
| Board | 7 × 7 |
| Foods | 5 (acorn, chestnut, mushroom, pinecone, berries) |
| Collection threshold | 4 orthogonally connected |
| Pieces per round | 3, any order, rotatable |
| Shape weights | single 2 · duo 4 · line-3 3 · L-3 3 |
| Bundles | 25 % → 50 % (+1 %/round), one odd cell |
| Leaves | from round 3, every round; 1 leaf, +1 every 4 rounds, max 8; announced one round ahead |
| Score | 10/item + 5·k(k+1) for k items beyond 4 (4→40, 5→60, 6→90, 7→130 …); multi-group ×1.5/×2/×2.5/×3; streak +0.5 per step up to ×4; leaf swept +15; 1 per placed cell |
| Game over | when none of the remaining tray pieces fits anywhere in any rotation |

### Final results (shipped config)

| Strategy | Seeds | Placements μ [p10 / p50 / p90] | Score μ (p50) | Collections / placement | Biggest group μ (max) | Longest streak μ | Multi-group moves / game | Avg board fill | Capped | Ends < 15 placements |
|---|---|---|---|---|---|---|---|---|---|---|
| random | 200 | 29 [20 / 28 / 38] | 698 (575) | 0.22 | 6.4 (11) | 2.7 | 0.1 | 47 % | 0 % | 1 % |
| greedy | 200 | 76 [59 / 75 / 93] | 4,207 (4,037) | 0.45 | 6.3 (8) | 7.5 | 0.2 | 35 % | 0 % | 0 % |
| planner | 40 | 121 [96 / 124 / 145] | 7,382 (7,364) | 0.47 | 6.4 (7) | 8.4 | 0.8 | 34 % | 0 % | 0 % |

* Skill is rewarded strongly: greedy ≈ 6× random, planner ≈ 1.75× greedy in score, and the planner
  survives ~60 % longer.
* Variance is moderate (greedy p10–p90 spans 59–93 placements): luck matters but does not dominate.
* No unavoidable early losses (1 % of *random* games end before 15 placements; none for greedy/planner).
* Regression guards for these properties run in `tests/sim.test.ts`.

**Human pacing (estimate, not measured on players):** at ~4–6 s per placement, a casual player who plays
somewhere between random and greedy (35–70 placements) would land in the 3–5 minute target.
No human playtest was possible in this environment: browser checks drove the real input path with scripted
mouse/touch/keyboard input and bots. In those runs the early rounds stay open, leaves start to matter around
rounds 6–8, and games end with a visibly crowding tray rather than a sudden wall. Human playtesting is the
most important next step for tuning (see README → Known limitations).
