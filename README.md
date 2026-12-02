[![make.fun · best-racing-game-20261202-2000](https://make.fun/badge/best-racing-game-20261202-2000.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-01)
[![rank](https://make.fun/badge/best-racing-game-20261202-2000/nidieys9-cell/best-racing-game-01/rank.svg)](https://make.fun/bounty/best-racing-game-20261202-2000/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-01)
[![reward](https://make.fun/badge/best-racing-game-20261202-2000/nidieys9-cell/best-racing-game-01/reward.svg)](https://make.fun/bounty/best-racing-game-20261202-2000?utm_source=github&utm_medium=readme&utm_campaign=best-racing-game-01)

# APEX GRAND TOUR

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

A top-down 2D arcade racer for the make.fun bounty
`best-racing-game-20261202-2000` (make the best racing game, December 2026).
Pure static files — no libraries, no network, no build step. Open `game/index.html`
in desktop Chrome and race.

## What it is

Six circuits, eight cars, three championships, a garage, and thirty trophies:

- **6 circuits** — Harbour Loop (coastal day), Ember Dunes (desert dusk),
  Pinewood Ring (forest twisty), Neon Bay Circuit (city night rain),
  Alpine Pass (mountain dusk fog), Frostbite Oval (snow, icy). Each ~30 km
  of track, laps of roughly 85–105 seconds at race pace.
- **8 cars** with distinct stats and liveries — top speed, acceleration, grip,
  steering, braking and durability all play differently. Buy new cars with
  race credits.
- **3 championships × 3 races** — Rookie Cup, Pro Tour, Grand Tour, with
  points (25-18-15-12-10-8-6-4) and title bonuses.
- **Garage** — 4 upgrade systems × 6 levels (engine, tyres, aero, brakes),
  bought with race credits.
- **Race model** — 8 cars, grid start from P8, countdown lights, live
  positions and gaps, best/last lap, race clock, minimap, tyre/fuel/damage
  meters, drift with smoke and skid marks, off-track slowdown, wall hits,
  30 achievements, per-track best laps, time trial mode, and an autopilot
  attract race behind the title screen.
- **Feel** — velocity-vector arcade physics: grip bleeds lateral velocity,
  handbrake drops grip for drifting, walls guide a skewed car along instead
  of trapping it, and the AI field runs a pace spread so lap times differ
  by seconds, not tenths.

## How to play

| Key | Action |
| --- | --- |
| Arrows / WASD | Drive |
| Space | Handbrake (drift) |
| R | Reset to the centreline |
| P | Pause |
| M | Mute |
| Esc | Menu |

Mouse clicks drive the menus. Sound is synthesised with WebAudio — no audio files.

## How it works

- `game/src/tracks.js` — track data and the Catmull-Rom loop builder
  (720 samples per circuit with tangent, normal, distance and curvature).
- `game/src/physics.js` — the car step (steering, grip, walls, collisions)
  and the AI driver.
- `game/src/race.js` — grid, countdown, laps, positions, points, records.
- `game/src/render.js` — prerendered world, cars, weather, HUD and menus.
- `game/src/audio.js` — WebAudio synth (engine, skid, beeps).
- `game/src/input.js` — keyboard and mouse.
- `game/src/shots.js` — screenshot-mode scene conditions.
- `game/src/main.js` — app state machine and game loop.
- `tools/sim.mjs` — headless Node race simulation (8 AI cars, all finish).
- `tools/shots.mjs` — headless screenshot capture over CDP.
- `tools/playtest.mjs` — headless browser playtest (menu → race → pause).

`main.ts` (Node 22, standard library only) copies `game/` and `screenshots/`
to the output directory and writes `dossier.json` with `buildDossier` from
`vendor/makefun-game.ts`.

## Screenshots

Four real renders of the game's own code: a Harbour pack battle in a corner,
the lights-out start, Neon Bay in the rain at night, and a dusk-fog corner
at Alpine Pass.

## License

MIT — see [LICENSE](LICENSE).
