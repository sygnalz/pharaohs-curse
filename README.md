# Pharaoh's Curse

A top-down action dungeon crawler set inside a randomly generated pyramid.
Climb seven floors, find each floor's scarab key to open the sealed door to
the stairs, and defeat the Pharaoh in the tomb on floor VII.

No libraries and no asset files: every model, texture, light and sound is
generated in code (WebGL2 + Web Audio).

## Run it
ES modules need a web server (opening `index.html` as a file won't work):

```
cd pharaohs-curse
python -m http.server 8000
```
Then open http://localhost:8000.

## Controls
| Action | Keyboard / mouse | Gamepad | Touch |
|---|---|---|---|
| Move | WASD / arrows | left stick / d-pad | left-thumb joystick |
| Attack (3-hit combo) | J / Space / left click | A / X | strike button |
| Dash (brief invulnerability) | K / Shift | B / RB | dash button |
| Drink canopic jar (heal) | E / Q | Y / LB | heal button |
| Pause | Esc / P | Start | pause button |
| Graphics detail (sharp → pixel art → balanced) | V | | |

Your torch burns oil. Stand near a brazier to refill it; if it runs out,
the dark starts to hurt.

## Project layout
| Folder | What's in it |
|---|---|
| `docs/CONTRACT.md` | How the modules talk to each other — start here |
| `src/core/` | Shared math, seeded random numbers, geometry builder, materials and floor themes |
| `src/render/` | WebGL2 renderer: lighting, shadows, SSAO, light haze, tilt-shift blur, bloom, colour grade, wall cutaway |
| `src/world/` | Pyramid floor generator, level geometry, collision and path finding |
| `src/models/` | Procedural, animated character and item models |
| `src/game/` | Game rules: player, enemies, boss, traps, pickups, particles, camera. Tuning numbers live in `tuning.js` |
| `src/ui/`, `src/audio/` | Input (keyboard, gamepad, touch), HUD, synthesised sound and music |

## Test pages and self-tests
- Renderer demo: http://localhost:8000/src/render/test.html
- Model gallery: http://localhost:8000/src/models/gallery.html
- HUD, input and sound demo: http://localhost:8000/src/ui/demo.html
- Headless checks: `node src/world/selftest.mjs`, `node src/models/selftest.mjs`, `node src/game/selftest.mjs`

In the browser console, `window.__game.game.debug` exposes the live game state.
