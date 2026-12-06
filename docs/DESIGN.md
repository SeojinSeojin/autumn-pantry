# Design notes

## Design brief

- **Player promise:** tidy a squirrel's winter pantry in a cosy woodland diorama — a short, calm break that
  rewards thinking ahead.
- **Target feeling:** relaxed focus; small "click" satisfaction on every placement, a warm burst on every
  collection, gentle tension only when the tray gets crowded.
- **Primary verb:** place (drag/tap). **Secondary:** rotate, choose order, plan around leaves.
- **Every 5–30 s:** pick one of three pieces, find a spot, place it; often a collection.
- **Over 1–5 minutes:** leaves start falling (round 3), then more leaves and more mixed bundles; the scene
  drifts from autumn to first snow; the tray slowly crowds until nothing fits.
- **Lose / learn / restart:** the game ends when no remaining piece fits. The final board shows why (space
  fragmented, leaves not swept). Restart is one tap; a new seed or the same daily challenge.
- **Rewarded:** big groups (quadratic), multi-group clears with bundles, streaks, sweeping leaves.
  **Risk:** fragmenting space, isolated single foods, ignoring announced leaves.
- **What a better player does:** keeps groups of 2–3 with open edges ready, places bundles so both foods
  land next to their partners, blocks or prepares to sweep announced leaves, saves single pieces for holes,
  orders the three pieces so the last one still fits.
- **How the next decision is communicated:** three pieces always visible; exact cell highlights + ghost
  preview while dragging; hovering leaf markers one round ahead; a chip counts the next leaves.
- **Non-goals for v1:** timers, lives, currencies, accounts, leaderboards, cascades/gravity.

## Core loop contract

*The player places food pieces to complete groups of four while a crowding tray and incoming leaves create
risk; collections clear space and score (more for big, simultaneous and consecutive clears); when no piece
fits, the game ends and a new one starts instantly.*

Proven in code: placement is driven by real pointer/touch/keyboard input (`GameView`), the objective is
visible on the board, leaf pressure begins in round 3, rewards change state (cells free up, score,
streak), failure shows the full board plus a summary, restart takes one click (`e2e/game.spec.ts`).

## Progression ("level plan" for an endless puzzle)

| Phase | Rounds | What changes |
|---|---|---|
| Learn | 1–2 | Single-food pieces dominate, no leaves. First collections happen naturally. |
| Leaves arrive | 3–6 | One announced leaf per round; sweeping teaches "collect next to it". Bundles ≈ 25–30 %. |
| Crowding | 7–14 | Two to three leaves per round; bundles ≈ 30–38 %. Planning space starts to matter. |
| Winter | 15+ | Four or more leaves per round, bundles up to 50 %, snow settles on the diorama. Runs end here. |

Recovery beats: every collection frees 4+ cells; sweeping a leaf frees its cell and scores; the tray is
always three pieces, so a bad piece can be deferred.

## Rule deviations from the original brief (and why)

See `docs/BALANCE.md` §1–2. In short: with single-food pieces a simple bot never loses and multi-group
clears are impossible, so the game adds mixed "forager's bundles" and telegraphed leaves.
