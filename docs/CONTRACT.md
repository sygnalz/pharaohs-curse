# Pharaoh's Curse — build contract

This file is the single source of truth for how the modules fit together.
Five builders work in parallel, each owning one folder. **Code only against
the interfaces below**; never edit files outside your folder. If you need
something another module doesn't provide, work around it locally and note
it in your final report.

## Game in one paragraph
Top-down action dungeon crawler inside a randomly generated pyramid. Seven
floors, each a maze of corridors and rooms. The player starts on floor 1
(bottom) and climbs. Each floor hides a **scarab key**; it opens the sealed
door in front of that floor's stairs. On floor 7 the key opens the tomb
chamber, where the **Pharaoh** (final boss) wakes. Enemies: mummies, bats,
scarab swarms, and four kinds of elemental spirit (fire, water, sand,
storm). Hazards: pressure plates that fire arrows from the walls, plus
spike pits. The player carries a **torch** whose oil slowly burns down: less
oil means a smaller, dimmer light. Braziers on the walls refill it. Canopic
jars restore health, gold treasure adds score. Every run uses a new seed.

## Tech rules (everyone)
- Plain modern JavaScript ES modules, **no dependencies, no build step, no
  npm, no downloads**. Runs from a static web server in Chrome/Edge/Firefox/Safari.
- WebGL2 only. All textures, models and sounds are generated in code.
- Import shared code with relative paths from `src/core/` (`math.js`,
  `rng.js`, `geom.js`, `materials.js`). Read them; don't modify them.
- Units: world units. **1 tile = 2 units** (`TILE = 2`). Y is up, ground is
  y = 0. Tile (gx, gz) covers x ∈ [gx·2, gx·2+2], z ∈ [gz·2, gz·2+2]; its
  centre is (gx·2+1, gz·2+1). Wall height is 3 units.
- Matrices: column-major `Float32Array(16)` (see `math.js`).
- Colours: linear RGB arrays `[r,g,b]`. HDR values > 1 are allowed for glow.
- Keep each file focused and readable: clear names, short comments that
  explain *why*. This is a starter other people will learn from.
- Check syntax of every file you write with `node --check <file>`.

## Folder ownership
| Folder | Owner |
|---|---|
| `src/core/` | lead (done, read-only) |
| `src/render/` | Renderer builder |
| `src/world/` | World builder |
| `src/models/` | Models builder |
| `src/game/` | Gameplay builder |
| `src/ui/`, `src/audio/` | UI & audio builder |
| `index.html`, `src/main.js` | lead |

---

## 1. Renderer — `src/render/renderer.js`

```js
import { createRenderer } from './render/renderer.js';
const renderer = createRenderer(canvas);   // canvas: HTMLCanvasElement for WebGL2
```

| Member | Description |
|---|---|
| `resize(cssWidth, cssHeight, devicePixelRatio)` | Called by main on window resize. Renderer picks its own internal (low) resolution. |
| `createMesh(geom) → mesh` | `geom` is the output of `GeomBuilder.build()` (`positions, normals, uvs, colors, indices`). Returns an opaque handle. |
| `destroyMesh(mesh)` | Free GPU buffers (used when a floor is replaced). |
| `render(frame)` | Draw one frame (see `RenderFrame`). |
| `worldToScreen([x,y,z]) → [cssX, cssY, visible]` | Uses the last rendered camera. For HUD labels. |
| `camera` | Read-only object updated each render: `{view, proj, viewProj}` matrices. |
| `setQuality(level)` | 0 (low) … 3 (high). Renderer also auto-scales quality by frame time. |

### `RenderFrame`
```js
{
  time: seconds,                       // for animated shaders
  camera: {
    target: [x, y, z],                 // point the camera looks at (player)
    height: 9,                         // visible half-height in world units (ortho zoom)
    pitch: 0.82,                       // radians down from horizontal (~47°)
    yaw: Math.PI / 4,                  // radians around Y; camera sits at target + offset rotated by yaw
  },
  draws: [ { mesh, material, model /*mat4*/, tint /*optional [r,g,b]*/ , emissiveBoost /*optional number*/ } ],
  lights: [ { pos: [x,y,z], color: [r,g,b], intensity, range, shadow: bool } ],
  ambient: { sky: [r,g,b], ground: [r,g,b] },
  particles: { count, data: Float32Array },  // stride 8: x,y,z,size(world units),r,g,b,a (HDR rgb ok)
  fog: { color: [r,g,b], density },     // dusty air
  fx: { hurt: 0..1, flash: 0..1, fade: 0..1 /*1 = visible*/, desat: 0..1, shake: 0..1 },
}
```
- `lights[0]` is always the player's torch. If `shadow` is true it gets an
  omnidirectional (cube) shadow. Renderer uses at most 8 lights per frame:
  `lights[0]` plus the 7 others nearest `camera.target`.
- `yaw` convention: screen "up" points along world direction
  `(-sin(yaw), 0, -cos(yaw))`; screen "right" is `(cos(yaw), 0, -sin(yaw))`.
  Gameplay uses this to turn stick input into world movement.
- Materials: see `src/core/materials.js`. `blend: 'add'` draws are
  additive, unlit, after opaque, no depth write.

### Required look (the point of the project)
Orthographic camera tilted ~47°, scene rendered at **1/2–1/3 resolution**
then upscaled with hard pixel edges (CSS `image-rendering: pixelated`),
physically based lighting (GGX), warm point lights with smooth range
falloff, soft cube-map shadow for the torch, SSAO, volumetric light haze
around the torch and fog glow around other lights, **tilt-shift blur** at
the top and bottom of the screen, **bloom** on HDR highlights only, ACES
tone mapping, colour grade (cool shadows, warm highlights), vignette, film
grain, and final posterise to ~28 levels with Bayer dithering. Procedural
surface detail by `pattern`: sandstone block walls with mortar lines and
carved-glyph bands, floor tiles with cracks, gold with sheen, and `'glyph'`
walls: full-height hieroglyph panels whose gold inlay shimmers in the
material's emissive colour.

Added after the first build:
- `renderer.setDetail('pixel'|'balanced'|'sharp')` / `renderer.detail`:
  render resolution mode (V key in game, remembered in localStorage).
- Draws with `cutaway: true` (level chunks) get a dithered see-through hole
  where they sit between the camera and the player. Optional
  `frame.cutaway = { pos, radius }` overrides the centre and size.

---

## 2. World — `src/world/`

### `generate.js`
```js
import { generateFloor, TILE, CELL } from './world/generate.js';
const floor = generateFloor(runSeed, floorIndex);   // floorIndex 0..6
```
`CELL = { WALL: 0, FLOOR: 1, DOOR: 2, STAIRS: 3, START: 4, PIT: 5 }`

`FloorData`:
```js
{
  index, seed, w, h,                  // grid size in tiles
  grid: Uint8Array(w*h),              // grid[gz*w + gx] = CELL.*
  rooms: [ { x, z, w, h, kind } ],    // kind: 'start'|'key'|'treasure'|'shrine'|'stairs'|'tomb'|'normal'
  start: { gx, gz },                  // player spawn
  stairs: { gx, gz },                 // walking onto it = next floor
  door: { gx, gz },                   // sealed door cell guarding the stairs (or the tomb on floor 7)
  key: { gx, gz },
  spawns: [ { type, gx, gz, element, sleeping } ], // type: 'mummy'|'bat'|'scarab'|'spirit'; element for spirits: 'fire'|'water'|'sand'|'storm'; sleeping mummies lie in sarcophagi
  traps: [ { type: 'plate', gx, gz, shooters: [ { gx, gz, dx, dz } ] },   // shooter is a WALL cell; arrows fly in (dx,dz)
           { type: 'spikes', gx, gz } ],
  pickups: [ { type, gx, gz } ],      // 'jar' (health) | 'oil' | 'treasure'
  lights: [ { x, y, z, color, intensity, range, kind } ],  // kind: 'brazier' (refills oil when near) | 'torch' (wall sconce) | 'glow'
  props: [ { type, x, z, rot } ],     // decor already baked into meshes: 'pillar'|'statue'|'urn'|'sarcophagus'|'obelisk'|'rubble'|'brazier'|'sconce'
  boss: { gx, gz } | null,            // floor 7 only: Pharaoh spawn in the tomb
  theme: THEMES[floorIndex],          // from core/materials.js
}
```
Rules: floors shrink as you climb (e.g. sizes 41, 37, 33, 29, 25, 23, 21
tiles square). Maze corridors plus rooms, some loops (not a perfect maze),
key placed far from the start (graph distance), stairs behind the door so
the key is *required*. Every reachable requirement must be reachable
without the door. Floor 7: a smaller maze leading to a large tomb chamber
(at least 9×9 tiles) behind the door, with pillars and the boss spawn.
Difficulty rises with floor index (more and tougher spawns, more traps).

### `levelmesh.js`
```js
import { buildFloorGeometry } from './world/levelmesh.js';
const chunks = buildFloorGeometry(floor);  // [{ geom, material }]  geom = GeomBuilder.build()
```
Static geometry for the whole floor, split into chunks (e.g. 8×8 tiles) by
material. Floors, walls (skip hidden faces), stairs, pit holes, trap plates
(slightly raised), arrow slits on shooter walls, props, and wall sconces /
braziers bodies (not the flames — gameplay emits flame particles at
`lights`). The door is **not** in the static mesh (gameplay draws the
`door` model and removes it when opened).

### `collision.js`
```js
import { isSolid, moveCircle, lineOfSight, findPath, cellAt } from './world/collision.js';
isSolid(floor, gx, gz)            // WALL or DOOR, or out of bounds
cellAt(floor, x, z) → { gx, gz }
moveCircle(floor, x, z, dx, dz, radius) → { x, z, hitWall }   // slide along walls
lineOfSight(floor, x0, z0, x1, z1) → bool
findPath(floor, fromGx, fromGz, toGx, toGz, maxNodes = 600) → [{gx,gz}, ...] | null   // A*, 4-way
```
Gameplay opens the door by setting `floor.grid[...] = CELL.FLOOR`.

---

## 3. Models — `src/models/models.js`

```js
import { createModels } from './models/models.js';
const models = createModels(renderer);
models.draw(name, worldMatrix, anim, outDraws);   // pushes RenderFrame draws
models.has(name)
models.size(name) → { radius, height }            // for collision/hit boxes
```
`anim = { t, move: 0..1, attack: 0..1 /*progress of current attack, 0 = none*/, hurt: 0..1, state: string }`

Model names (all built from `GeomBuilder` shapes at load, low-poly,
stylised, readable from the top-down camera, facing **+Z** at yaw 0):
`player` (explorer with hat, satchel, curved khopesh sword in right hand,
torch in left), `mummy`, `bat`, `scarab`, `spirit_fire`, `spirit_water`,
`spirit_sand`, `spirit_storm`, `pharaoh` (big, gold mask and staff, about 2.2× player height),
`key` (golden scarab key), `door` (stone slab, 2 wide × 3 tall, gold seal),
`arrow`, `jar`, `oil`, `treasure`, `orb` (generic projectile, use `anim.state`
= element name for colour), `sarcophagus_lid` (for waking mummies).
Animated characters are made of parts posed procedurally from `anim`
(walk swing, attack swing, bat wing flap, spirit swirl, hurt recoil).
Glowing parts (eyes, flames, spirit cores) use emissive/additive materials.

---

## 4. Gameplay — `src/game/game.js`

```js
import { createGame } from './game/game.js';
const game = createGame({ renderer, models, input, hud, audio });
game.update(dt)            // dt in seconds, clamped by main to ≤ 0.05
game.renderFrame() → RenderFrame
game.hudState() → HudState
```
Gameplay owns: game states (`title`, `playing`, `paused`, `floorIntro`,
`dead`, `victory`), floor loading (generate → build meshes → create
meshes, destroy previous), player controller (move, 3-hit melee combo,
dash with brief invulnerability, heal using canopic jar if carried),
torch oil, enemy AI (mummy: slow, tough, shambling chase with path finding;
bat: fast erratic swoops, flocks; scarab: swarm of small fast weak bugs;
spirits: hover, keep distance, element attacks — fire bolt, water wave,
sand blast that slows, storm chain lightning), the Pharaoh boss (3 phases:
staff melee + summons mummies, curse orbs ring, sandstorm + spirits),
traps (plates fire arrows from shooters after a short click; spikes cycle),
pickups, keys/doors/stairs, particles (torch flame, brazier fire, dust
motes, hits, deaths, spirit trails), camera follow + shake, score, and
"fog of war" explored map for the HUD.

---

## 5. UI & audio — `src/ui/`, `src/audio/`

### `src/ui/input.js`
```js
import { createInput } from './ui/input.js';
const input = createInput(rootElement);
input.poll()   // call once per frame BEFORE game.update; updates the fields below
input.move     // { x, y } screen-space stick, length ≤ 1, y = +1 means UP on screen
input.attack   // true only on the frame pressed (edge)
input.dash     // edge
input.use      // edge (heal / interact)
input.pause    // edge
input.anyKey   // edge, any button (for menus)
input.attackHeld // level
input.isTouch  // true once a touch is seen; shows on-screen controls
```
Keyboard: WASD/arrows move, J or Space attack, K or Shift dash, E or Q
heal, Esc or P pause, Enter confirm. Mouse left click = attack. Gamepad
(standard mapping) supported. Touch: floating left joystick + attack / dash
/ heal buttons (DOM elements styled to match a gold-on-dark Egyptian look),
appear only on touch devices.

### `src/ui/hud.js`
```js
import { createHud } from './ui/hud.js';
const hud = createHud(hudCanvas);      // 2D canvas overlay, same CSS size as the GL canvas
hud.resize(cssWidth, cssHeight, dpr)
hud.draw(state, dt)                    // state: HudState
```
`HudState`:
```js
{
  screen: 'title'|'playing'|'paused'|'floorIntro'|'dead'|'victory',
  title: "Pharaoh's Curse",
  seed,
  floor: { index, total: 7, name, w, h, grid, explored /*Uint8Array w*h*/, player: {gx,gz}, key: {gx,gz}|null /*shown once seen*/, stairs:{gx,gz}|null, door:{gx,gz} },
  player: { hp, maxHp, oil, maxOil, jars, hasKey, dashReady: 0..1 },
  boss: null | { name, hp, maxHp },
  score, time,
  messages: [ { text, age } ],          // newest last, fade after ~3 s
  labels: [ { x, y, text, color } ],    // screen-space floating numbers etc (CSS px)
  intro: 0..1,                          // floorIntro progress
}
```
Pixel-crisp UI drawn in canvas 2D: health as ankh icons or a bar, torch
oil bar, key indicator, jars count, floor "I … VII" counter, minimap
(explored cells only, corner), boss bar, message feed, title screen
(animated, "press any key"), floor intro card with floor name, death and
victory screens with score. Fonts: system serif/monospace only.

### `src/audio/audio.js`
```js
import { createAudio } from './audio/audio.js';
const audio = createAudio();
audio.unlock()                       // call on first user gesture
audio.play(name, { x, z, volume, pitch })   // positional if x/z given
audio.setListener(x, z)
audio.setMusic(mode, floorIndex)     // mode: 'none'|'title'|'explore'|'boss'|'victory'
audio.setMuted(bool)
```
Sound names: `swing`, `hit`, `enemyHit`, `enemyDie`, `playerHurt`,
`playerDie`, `dash`, `step`, `pickup`, `key`, `doorOpen`, `stairs`,
`plateClick`, `arrow`, `spikes`, `batScreech`, `mummyGroan`, `scarabSkitter`,
`spiritFire`, `spiritWater`, `spiritSand`, `spiritStorm`, `bossRoar`,
`bossSummon`, `heal`, `oilRefill`, `torchLow`, `uiSelect`.
All synthesised with Web Audio (oscillators, noise, filters, envelopes).
Music is generative: low drones, Middle-Eastern scale (Hijaz) plucked
melodies, frame drum pulse; boss mode is faster and heavier.

---

## Round 2 additions (scarier mummies, grand chambers, breakable pots)

### World (`src/world/`)
- New room kind **`'hall'`**: a grand chamber, 9–13 tiles per side, 1–2 per
  floor on floors 1–6 (0–1 on floor 7, never inside the tomb). Always
  connected to the maze with 2+ openings; never the only route between
  start and key, so it is optional exploration. Lined with hieroglyph
  walls (levelmesh treats `'hall'` like shrines).
- New prop types placed in halls (baked into the static mesh by
  `levelmesh.js`, same `{ type, x, z, rot }` shape, x/z in world units):
  `'anubis'` (standing jackal-headed guardian, ~3.2 tall, on a plinth),
  `'sphinx'` (recumbent, ~3.5 long), `'seatedKing'` (colossal seated
  pharaoh, ~3.8 tall, hands on knees), `'altar'` (offering table with
  bowls), `'canopicSet'` (four small jars on a chest), `'goldPile'`,
  `'scrollTable'`, `'ankhPedestal'`, `'boat'` (small funerary boat model).
  Statues stand along walls facing the room centre; big ones occupy WALL
  cells (with a matching prop) or block their cells the same way pillars
  do, so collision stays correct. Say in your report which cells you block.
- New field **`floor.pots: [ { x, z, variant } ]`** (world units, `variant`
  0–2): breakable clay pots, 8–18 per floor scaling with size, clustered
  in 2–4s against room walls and at corridor dead ends, never on traps,
  doors, stairs, start or pits, at least 0.9 units apart and 0.6 from walls.
  Pots are dynamic (NOT in the static mesh).

### Models (`src/models/`)
- **`mummy`** redesigned to be scary (see the models brief). Reads
  `anim.state`: `'sleep'`, `'wake'` (anim.attack 0..1 = wake progress:
  jolt, head thrown back, arms spread, screech), `'walk'`, `'lurch'`
  (fast lunging stride), `'attack'`/windup/lunge/recover as before,
  `'dead'`. Unknown states fall back to walk.
- New **`pot`** model: clay pot, `anim.state` `'v0'|'v1'|'v2'` picks the
  variant shape; origin on the ground. `size('pot')` ≈ radius 0.32.
- New **`heart`** model: small floating health pickup (a glowing red-gold
  ankh charm with a halo), origin on the ground, bobbing handled locally.

### Gameplay (`src/game/`) and audio (`src/audio/`)
- Mummies: wake sequence (~1 s, state `'wake'`) with the new
  `mummyWake` sound, a dust burst, eye-light flare; awake mummies carry a
  small eerie eye light; occasional `'lurch'` bursts when chasing.
- Pots: drawn with model `pot`, collide like small solid objects, break
  from sword hits, dash and arrows (shards + dust particles, sound
  `potBreak`) and always drop a `heart` pickup that heals 1 hp when
  touched (sound `heal`). Heart pickups despawn after 30 s if ignored.
- Audio adds sounds `mummyWake` (rising bandage-tearing rasp into a
  hollow, inhuman shriek with a low groan underneath) and `potBreak`
  (clay crack and shatter with small skittering shards).
