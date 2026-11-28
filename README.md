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
| Sprint (hold; uses stamina) | Shift | LT / RT / L3 | sprint button |
| Dash (brief invulnerability) | Q | B / RB | dash button |
| Throw hatchet (Hatchet only) | R / right click | LB | throw button |
| Drink canopic jar (heal) | E | Y | heal button |
| Pause | Esc / P | Start | pause button |
| Graphics detail (sharp → pixel art → balanced) | V | | |

Your torch burns oil. Its light dims and closes in as the flame bar drops;
when the oil runs out the torch goes out entirely and the dark starts to
hurt. Stand near a brazier (or drink an oil flask) to refill and relight it.

Sprinting drains the stamina bar at the bottom of the screen; when it runs
dry you slow down until it has partly refilled. Clearing a floor restores
3 HP, and reaching floor 7 restores all of it. Glowing ankhs are
**Blessings**: permanent boons for the run (Swiftness, Fury, Vigor = an
extra heart, Endurance, Might, Eternal Flame). Some corridors hide **moving
walls** that rise to block the way for a few seconds; they never rise while
something is standing on them. Enemies that lose sight of you for a few
seconds give up and wander home.

## Gold, the shop and repeat pyramids
Treasure, kills, floor clears and the Pharaoh pay **gold**, which is saved in
your browser and kept even when you die. On the title screen, **SHOP** sells
weapons (permanent: Brass Knuckles 3,000, Twin Daggers 5,000, Hatchet 8,000;
the Khopesh is free) and one-run items: Blessings (800 each, up to 3), a
canopic jar, lamp oil, a map scroll and the Ankh of Rebirth.

After beating the Pharaoh you can go **Back To Title Screen** to spend your
gold, or **Continue To Another Pyramid**: you keep your blessings, health and
weapon, and each pyramid's enemies have +35% health and +20% damage but pay
+50% gold. All of these numbers live in `src/game/tuning.js`.

## The pharaohs
Each pyramid is the tomb of a different pharaoh from Egyptian history, with
its own colours, floor names, look and twist on the boss fight:

| Pyramid | Pharaoh | Look | Twist |
|---|---|---|---|
| I | Khufu | red-and-white double crown, ghost-blue glow | two shockwaves per slam |
| II | Djoser | white crown, turquoise glow | extra servants when summoning |
| III | Hatshepsut | red-and-gold striped headdress, magenta glow | moves and strikes faster |
| IV | Akhenaten | sun-disc crown, golden glow | 50% more orbs |
| V | Tutankhamun | gold mask, green glow | heavier curse rain |
| VI | Ramesses II | blue war crown, fire-orange glow | 25% more health, wider slams |

Pyramid VII starts the list again, with the stats still scaling up. Every
pharaoh is a mummified king (bandaged husk, skull face, burning eyes, rotted
robes) under its crown. It slams, fires orb rings (from the first phase on),
summons servants and, from phase 2, calls down curse rain on you. Only those
telegraphed attacks hurt: standing right next to a pharaoh is safe. The roster
lives in `src/game/pharaohs.js`.

## The seven floors
Every floor of a pyramid has its own surfaces, its own air and one twist
(`src/game/floortwist.js`; the surfaces are the per-floor styles in
`src/render/shaders.js`). The twist is announced a moment after you arrive.

| Floor | Look | Twist |
|---|---|---|
| 1 Sunken Galleries | Sandstone blocks with sand drifted over the tiles and against the walls; sand trickles from the ceiling | **Sunbeams**: standing in a shaft of daylight rests your torch and slowly refills it |
| 2 Embalmers | White plaster walls with a painted frieze and ochre dado, pale limestone slabs crusted with natron; low mist | **Natron fumes**: a third of the jars are cursed and burst into a choking cloud instead of dropping a heart |
| 3 Bat Roosts | Raw cave rock with strata, wet streaks and guano; an uneven rock floor with puddles; water drips | **Echoes**: every sound carries twice as far, and sprinting footsteps wake things |
| 4 Chamber of the Nile | Glazed blue-green faience tiles, wet flagstones with rippling puddles; fireflies | **Damp air**: the torch burns 35% faster, but braziers refill it twice as fast |
| 5 Burning Sanctum | Speckled red granite, cracked basalt with glowing lava seams; rising embers and ash | **Searing heat**: the torch burns at half rate, but sprinting tires you 50% faster |
| 6 Gilded Ascent | Gold-leaf panels with lapis bands, a marble checkerboard with gold inlay; gold glints | **Greed**: gold is worth double, but grabbing treasure wakes everything nearby |
| 7 Pharaoh's Tomb | Black basalt with crawling green glyphs, an obsidian starfield floor (the Duat); spirit wisps | **The Duat**: the souls of the slain fly into you and heal a quarter heart |

## Tomb creatures
Besides mummies, bats, scarabs and elemental spirits, the tombs hold:

- **Cobras.** They slither stretched out in a rippling S-curve and coil up
  only to attack: they rear back with the hood spread before biting, and spit
  venom from a few metres away. A venom hit slows you.
- **Guardian statues** (from floor 2). Limestone temple hounds and sacred cats
  sit on low plinths and can't be harmed. Walk close (or hit one) and the stone
  cracks away. The hound crouches, then pounces. The cat weaves in, then
  pounces or rakes twice.

## The Great Sphinx (floor 4)
On floor 4 the stairs lie in a larger court guarded by the Great Sphinx, a
sandstone lion with a pharaoh's head. It lies like a statue until you walk
into the court. The stairs stay barred until it falls. Its attacks are all
telegraphed: a forepaw rake on a marked circle, a crouch-and-pounce onto a
marked spot that sends out a shockwave, and a fan of sand breath that slows.
Below half health it roars and gets faster and fiercer. Like the pharaohs, it
doesn't hurt you just by being close. The fight lives in `src/game/sphinx.js`.

## Dev panel
Click or tap the top-left corner of the screen (over the first heart) and
enter the code on the keypad. The panel freezes the game and lets you change
gold, give and equip weapons, jump to any floor or pyramid, spawn any enemy
or any pharaoh, and toggle god mode. The code is in the page source, so it's
a testing convenience, not a lock.

The panel also has a dev-only weapon, **Pharaoh's Staff**, that is never sold
in the shop. It deals 500 damage per hit. Right-click (or R / the throw button)
draws a golden ritual circle on the floor around you, which then fires a
pulsating white-gold beam upward that instantly kills every enemy inside it,
bosses included.

## Cutscenes
Taking the stairs plays a short scene of the explorer climbing a torch-lit
stairwell to the next floor. Continuing to another pyramid plays a scene of
the explorer sailing down the Nile at dusk toward the next pyramid. When you
die, a third scene plays where you fell: the camera circles down to your body,
your torch gutters out, sand trickles from the ceiling and your soul rises
before the darkness closes in. Beating a pharaoh plays a fourth: its spirit
rises from the dust in its own colour while gold light floods the tomb and
treasure spills out, then the victory card. Press any key, click or tap to skip any of them.
They are built from the game's own geometry in `src/game/cutscene.js`.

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
