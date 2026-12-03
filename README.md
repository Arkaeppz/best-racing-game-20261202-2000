# best-racing-game-20261202-2000

[![make.fun · best-racing-game-20261202-2000](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/Arkaeppz/best-racing-game-20261202-2000/rank.svg)](https://make.fun/bounty/best-racing-game-20261202-2000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/Arkaeppz/best-racing-game-20261202-2000/reward.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-20261202-2000)

## VOLTA GP — Top-Down Drift Racing

An original top-down drift-racing game for the make.fun bounty
**best-racing-game-20261202-2000** ("Make the best racing game").

**One-line pitch:** Drift a lightning-bolt circuit against seven rubber-banded
rivals — brake early, slide the hairpins, and take the boost on a clean exit.

## How to play

Open `game/index.html` in desktop Chrome (no server, no network, no build step).

- **Garage:** Arrow keys pick one of 6 cars and one of 3 circuits, Enter races.
  Mouse clicks work too.
- **Drive:** Arrows / WASD to steer and accelerate, **Space** (or Shift) is the
  handbrake. Hold a drift through a corner and release cleanly for a boost.
- **Race:** 3 laps, 8 cars, grid start with a 3-2-1-GO countdown, live
  positions, lap and best times, and a results table at the checkered flag.
- **Keys:** Esc pauses, M mutes. Sound is synthesised WebAudio (engine,
  skid, beeps) — the game reads perfectly muted.

## The game

- **3 circuits:** the signature **Volta Circuit**, a lightning-bolt zigzag
  you can recognise from one screenshot; **Coastal Loop**, a flowing seaside
  loop; **Pretzel Park**, a tight technical track with hairpins that reward
  braking early (chevron brake markers stand before each one).
- **6 cars** with distinct silhouettes and genuinely different stats (top
  speed, acceleration, grip, drift), shown as stat bars in the garage.
- **7 AI rivals** follow a racing-line spline with ordered checkpoints and
  rubber-banding, so the field stays close for the whole race.
- **Feel:** smooth-follow camera with look-ahead, speed streaks and a zoom
  kick at speed, tyre smoke, skid marks on the asphalt, wall-scrape sparks,
  slipstreaming, and a drift boost on a clean exit.
- **HUD at the frame edges only:** LAP, race clock, best lap, position P1–P8,
  big SPEED in km/h, and a corner minimap showing the full track shape with
  a dot for every car.
- **v2 — trackside density:** every circuit is a place, not a green field.
  A seeded scenery system frames the road on all three tracks: mow stripes
  and noise-tinted terrain, gravel traps on corner exits, coloured tyre
  stacks on the apexes, 100/50 brake boards with cone rows, sponsor boards
  with readable words (HAIRPIN, DRIFT, OCTANE…), marker posts, a crowd-dot
  grandstand and a pit building with parked cars at the start straight, a
  start gantry, and the circuit name painted on the asphalt. The three
  tracks are themed apart: Volta is a green GP circuit, Pretzel Park a
  desert park, and Coastal Loop is a true island — sand beach, open sea,
  an infield lagoon, a dock and sailboats. The whole static world is baked
  once per track into an offscreen canvas, so frames stay fast and the
  seeded screenshots stay byte-identical.
- **v2 — broadcast HUD:** a running-order tower names every car with live
  gaps (+0.5, +1.2…) under the LAP panel, and a pace-note callout
  (▼ BRAKE — T2 RIGHT) names the next braking corner while you approach it.

## Files

| File | Job |
| --- | --- |
| `main.ts` | The make.fun entrypoint: copies `game/` + `screenshots/` to `/output` and writes `dossier.json` |
| `vendor/makefun-game.ts` | The kit's library, copied unchanged |
| `game/index.html` | The page: a full-window canvas, nothing else |
| `game/src/main.js` | Boot, the fixed-step loop, camera, screens |
| `game/src/config.js` | Tuning constants and the one palette |
| `game/src/tracks.js` | Track geometry: Catmull-Rom loops, racing line, checkpoints, brake markers |
| `game/src/car-physics.js` | Arcade car physics: steering curve, grip, handbrake drift, boost, walls |
| `game/src/rival-ai.js` | Racing-line AI with rubber-banding and stuck recovery |
| `game/src/race-state.js` | Screens, ordered checkpoint laps, positions, lap times, results |
| `game/src/render.js` | World, cars, garage and results drawing; bakes the static world per track |
| `game/src/scenery.js` | Seeded trackside scenery: placement, per-track themes, the terrain noise field |
| `game/src/hud.js` | Edge-only HUD: LAP, position, SPEED, running order, brake callouts, messages |
| `game/src/minimap.js` | The corner track map with car dots |
| `game/src/effects.js` | Smoke, sparks, skid marks, trauma shake |
| `game/src/audio.js` | Synthesised WebAudio: engine, skid, countdown beeps |
| `game/src/input.js` | Keyboard and mouse |
| `game/src/shots.js` | Deterministic screenshot states (`?shot=cover\|start\|drift\|garage`) |

## Screenshots

All four are real renders of the game's own code, taken at 1280×720 from
deterministic seeded states (`?shot=` + `&seed=`), byte-identical on
re-capture:

1. `1-cover.jpg` — mid-race on the Volta Circuit, player drifting in a pack
   mid-corner, full HUD, minimap showing the bolt.
2. `2-start.jpg` — the countdown on the grid: 8 cars, big "3", checkered
   start line.
3. `3-drift.jpg` — the player drifting a Pretzel hairpin at 238 km/h:
   smoke, rivals close, "DRIFTING…".
4. `4-garage.jpg` — car select: all 6 cars with names, silhouettes and stat
   bars, plus the 3 circuits.

## Build notes and verification

- Vanilla JS + canvas, ES modules, zero dependencies, zero network requests.
- Determinism: every random choice comes from a seeded RNG; each screenshot
  was captured twice and the SHA-256 hashes matched.
- The game loads with zero console errors; the only request the page makes
  is its own files.
- Headless race probes (fixed-step autopilot races on all three tracks):
  every race completes 3 laps with all 8 cars finishing and a close field
  (e.g. Pretzel P1 39.25 s → P8 41.93 s; Coastal P1 36.57 s → P8 41.58 s),
  drift boosts fire, and laps only count on full ordered checkpoint passes.
- Dossier: run `mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts`.
  Game source is well under the 160 KiB dossier text cap.
