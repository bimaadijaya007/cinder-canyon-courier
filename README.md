# Cinder Canyon Courier

![make.fun bounty](https://make.fun/badge/best-flight-game-20261220-1200.svg)
![rank](https://make.fun/badge/best-flight-game-20261220-1200/bimaadijaya007/cinder-canyon-courier/rank.svg)
![reward](https://make.fun/badge/best-flight-game-20261220-1200/bimaadijaya007/cinder-canyon-courier/reward.svg)

A golden-hour mail run in a little red biplane, built for the make.fun
bounty [best-flight-game-20261220-1200](https://make.fun/bounty/best-flight-game-20261220-1200).

Take off from a dirt strip on a mesa top, thread **nine glowing sun-gates**
down a winding turquoise river canyon between layered sandstone mesas, drop
mail pouches onto **three river camps** (a live marker predicts exactly
where the pouch will land), then fly the circuit home and land back on the
strip before dark. Fuel and hull are finite, canyon gusts shove you toward
the walls, and slow flight stalls.

## Play

Static files, no build, no network, no assets — everything (terrain,
biplane, instruments, engine sound) is drawn and synthesised in code.

```sh
node serve.ts          # then open http://localhost:8080
```

Or open `game/index.html` through any static file server.

- `?seed=N` grows a different canyon (gates, camps, cacti, balloons).
- `?difficulty=0|1|2` picks Calm Evening / Canyon Breeze / Dust Devil.
- `?autopilot=1` flies a complete scripted sortie headlessly and writes the
  result into the page title, the status line and `window.__result`.
- `?shot=title|flight|cockpit|drop|landing` poses a composed scene.

## Controls

| Input | Action |
|---|---|
| Enter | Start / fly again |
| Shift / Ctrl or W / S | Throttle up / down |
| ↑ / ↓ | Pitch (climb / dive) |
| ← / → or A / D | Bank and turn |
| Mouse (hold) | Steer |
| Space | Drop mail pouch |
| C | Chase ⇄ cockpit camera (lit gauges) |
| P / Esc | Pause |
| H | Pilot's notes (help) |
| R | Restart the run |
| M | Mute |

## Scoring

- Sun-gates: 700–1200 each, centre threading pays most.
- Mail delivery: up to 1200, scaled by distance from the campfire.
- Landing home: 1500, plus a bonus for fuel, hull and time remaining.

## Design notes

- **Seeded world** (`game/src/world.js`): the river centreline, gate
  offsets, camp banks, ~900 cacti/rocks/scrub, balloons, bird flocks and
  horizon buttes all derive from one mulberry32 seed, so a canyon is
  exactly reproducible.
- **Flight model** (`game/src/sim.js`): throttle/drag/gravity speed
  balance, bank-to-turn, stall sink, deterministic gust stack, pouch
  ballistics with an honest predicted-landing marker, and a pure-pursuit
  autopilot that flies the whole mail run (used for verification).
- **Renderer** (`game/src/render.js`): a pseudo-3D canvas projection —
  terrain as far-to-near cross-section slices with strata bands and river
  sparkle, depth-sorted gates/camps/props, a hand-drawn banked biplane in
  chase view, and a brass-rimmed lit instrument panel in cockpit view.
- **HUD** (`game/src/hud.js`): heading tape, altitude/speed/heading/climb,
  objective arrow with range and bearing, canyon minimap, fuel/hull/
  throttle bars, score and pouch count.
- **Audio** (`game/src/audio.js`): generated WebAudio — radial engine,
  canyon wind, gate chimes, delivery bells, thuds. Starts on first input.

## Layout

- `game/` — the playable static game (`index.html` + `src/*.js` modules)
- `main.ts` — make.fun entry point; writes `dossier.json` via `vendor/`
- `serve.ts` — tiny local static server for `game/`
- `screenshots/` — real 1280×720 renders (`shots.json` lists their poses)
- `vendor/makefun-game.ts` — the kit's dossier library, copied unchanged

## License

MIT — see `LICENSE`.
