// Short in-engine cutscenes, rendered with the game's own renderer:
//
//   'stairs' - between floors: the explorer climbs a torch-lit stairwell
//              toward the glow of the next floor (~3.4 s).
//   'death'  - the explorer falls: played in place over the floor (~5.6 s).
//   'triumph'- the Pharaoh is beaten: its spirit rises from the dust, the
//              tomb fills with gold light and treasure (~6.4 s, in place).
//   'nile'   - between pyramids: the explorer sails a gilded barque down the
//              moonlit Nile past palms and reeds toward the next pyramid (~7 s).
//
// Any key / click / tap skips (after a short grace period so the button press
// that started it doesn't skip it at once). Scenes are staged far from the
// maze (SCENE_ORIGIN) so nothing from the floor drifts into view.

import { GeomBuilder } from '../core/geom.js';
import { MATERIALS, THEMES } from '../core/materials.js';
import { mat4, mat4FromTRS, smoothstep, clamp } from '../core/math.js';
import { levelMaterials, buildBoatGeometry } from '../world/levelmesh.js';
import { CAMERA, FLOORS } from './tuning.js';
import { weaponOf } from './player.js';
import { COLORS } from './particles.js';
import { sfx } from './state.js';
import { pyramidTheme, pharaohFor } from './pharaohs.js';

const SCENE_ORIGIN = [-600, 0, -600];
const SKIP_AFTER = 0.5;
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

export const CUTSCENES = {
  stairs: { dur: 3.4 },
  nile: { dur: 7.2 },
  death: { dur: 5.6 },
  triumph: { dur: 6.4 },
};

/** Cutscenes played over the current floor rather than on their own stage. */
export const inPlace = (kind) => kind === 'death' || kind === 'triumph';

// ---------------- lifecycle ----------------

/** Start a cutscene. `done` runs when it ends or is skipped. */
export function startCutscene(g, kind, opts, done) {
  const def = CUTSCENES[kind];
  const floorIdx = opts.floor ?? 0;
  g.cutscene = {
    kind, t: 0, dur: def.dur, done, finished: false,
    floor: floorIdx,
    theme: pyramidTheme(opts.pyramid || g.pyramid || 1, floorIdx),
    pyramid: opts.pyramid || g.pyramid || 1,
    stepT: 0, splashT: 0.6,
  };
  const c = g.cutscene;
  if (kind === 'stairs') {
    c.title = `FLOOR ${ROMAN[floorIdx] || floorIdx + 1}`;
    c.subtitle = c.theme.name;
  } else if (kind === 'death') {
    c.title = 'YOU HAVE FALLEN';
    c.subtitle = `${pharaohFor(c.pyramid).name}'s curse claims another soul`;
    // played in place, over the floor where the explorer fell
    const p = g.player;
    c.x = p ? p.x : g.camera.x; c.z = p ? p.z : g.camera.z;
    c.fade0 = g.fx.fade;
    c.h0 = 0; // camera start, captured on the first frame
    c.cues = {};
    return;
  } else if (kind === 'triumph') {
    const b = g.boss, p = g.player, ruler = (b && b.ruler) || pharaohFor(c.pyramid);
    c.title = 'THE CURSE IS BROKEN';
    c.subtitle = `${ruler.name} rests at last`;
    c.x = b ? b.x : p.x; c.z = b ? b.z : p.z;
    c.px = p ? p.x : c.x; c.pz = p ? p.z : c.z;
    c.col = ruler.particle || COLORS.curse;
    c.fade0 = g.fx.fade;
    c.h0 = 0;
    c.cues = {};
    c.coinT = 0;
    return;
  } else {
    c.title = `PYRAMID ${ROMAN[c.pyramid - 1] || c.pyramid}`;
    c.subtitle = `Down the Nile to the tomb of ${pharaohFor(c.pyramid).name}`;
  }
  g.particles.clear();
}

/** Advance; returns true while the cutscene is still playing. */
export function updateCutscene(g, dt, skip) {
  const c = g.cutscene;
  if (!c || c.finished) return false;
  c.t += dt;
  if (skip && c.t > SKIP_AFTER) c.t = c.dur;
  if (c.kind === 'stairs') stairsSfx(g, c, dt);
  else if (c.kind === 'death') deathFx(g, c, dt);
  else if (c.kind === 'triumph') triumphFx(g, c, dt);
  else nileFx(g, c, dt);
  if (c.kind === 'death') {
    // no fade-in (we are already there); darkness closes in at the end
    g.fx.fade = c.fade0 * (1 - smoothstep(c.dur - 1.6, c.dur - 0.1, c.t));
    g.fx.desat = 0.85 - 0.3 * smoothstep(1.6, 2.6, c.t); // a little colour returns for the soul
  } else if (c.kind === 'triumph') {
    g.fx.fade = c.fade0; // stays bright: the victory card fades in over it
    g.fx.desat = 0;
  } else {
    // fade in at the start, out at the end
    g.fx.fade = Math.min(smoothstep(0, 0.45, c.t), 1 - smoothstep(c.dur - 0.5, c.dur, c.t));
  }
  if (c.t >= c.dur) {
    c.finished = true;
    if (!inPlace(c.kind)) g.particles.clear();
    const done = c.done;
    g.cutscene = null;
    done && done();
    return false;
  }
  return true;
}

// ---------------- shared geometry cache ----------------
const cache = new Map(); // key -> [{ mesh, material }]
let cacheRenderer = null;

function meshes(g, key, build) {
  if (cacheRenderer !== g.renderer) { cache.clear(); cacheRenderer = g.renderer; }
  let m = cache.get(key);
  if (!m) {
    m = [];
    if (g.renderer && g.renderer.createMesh) {
      for (const { geom, material } of build()) if (geom && geom.indices && geom.indices.length) m.push({ mesh: g.renderer.createMesh(geom), material });
    }
    cache.set(key, m);
  }
  return m;
}

/** Group boxes by material while building: get(name) -> GeomBuilder. */
function builderSet(mats) {
  const b = new Map();
  const get = (name) => { let x = b.get(name); if (!x) { x = new GeomBuilder(); b.set(name, x); } return x; };
  get.build = () => [...b].filter(([, x]) => !x.isEmpty()).map(([name, x]) => ({ geom: x.build(), material: mats[name] }));
  return get;
}

function pushMeshes(h, list, model) {
  for (const { mesh, material } of list) {
    const d = h.takeDraw();
    d.mesh = mesh; d.material = material; d.model = model; d.cutaway = false;
    h.draws.push(d);
  }
}

// ================= STAIRS =================
// Built along local +Z, then turned so "up the stairs" is up the screen.
const ST = { steps: 10, rise: 0.32, run: 0.55, width: 2.6, before: 4, landing: 3.5 };
const STAIRS_YAW = Math.PI; // local +Z -> screen up-right, local +X (the tall wall) -> screen up-left

function buildStairs(theme) {
  const mats = levelMaterials(theme);
  const get = builderSet(mats);
  const W = ST.width, top = ST.steps * ST.rise, zTop = ST.steps * ST.run;
  const zEnd = zTop + ST.landing;
  // floor before the stairs, the steps, the landing
  get('floor').box(0, -0.1, -ST.before / 2, W, 0.2, ST.before, [1, 1, 1]);
  for (let i = 0; i < ST.steps; i++) {
    const h = (i + 1) * ST.rise;
    get('floor').box(0, h / 2, (i + 0.5) * ST.run, W, h, ST.run, [0.95 - (i % 2) * 0.06, 0.92 - (i % 2) * 0.06, 0.9 - (i % 2) * 0.05], null, { bottom: false });
    get('cap').box(0, h + 0.005, i * ST.run + 0.04, W, 0.012, 0.08, [0.7, 0.7, 0.7], null, { bottom: false }); // worn nosing
  }
  get('floor').box(0, top / 2, zTop + ST.landing / 2, W, top, ST.landing, [1, 1, 1], null, { bottom: false });
  // side walls (tall, with a band of hieroglyphs)
  const wallH = top + 3.2, wz0 = -ST.before, wlen = zEnd - wz0;
  // near side (screen bottom-right): a low stepped parapet so the climb stays in view
  {
    const x = -(W / 2 + 0.2);
    get('wall').box(x, 0.15, -ST.before / 2, 0.4, 0.9, ST.before, [1, 1, 1], null, { bottom: false });
    for (let i = 0; i < ST.steps; i++) {
      const h = (i + 1) * ST.rise + 0.6;
      get('wall').box(x, h / 2 - 0.15, (i + 0.5) * ST.run, 0.4, h + 0.3, ST.run, [1, 1, 1], null, { bottom: false });
    }
    get('wall').box(x, (top + 0.6) / 2 - 0.15, zTop + ST.landing / 2, 0.4, top + 0.9, ST.landing, [1, 1, 1], null, { bottom: false });
  }
  for (const s of [1]) {
    const x = s * (W / 2 + 0.3);
    get('wall').box(x, wallH / 2 - 0.5, wz0 + wlen / 2, 0.6, wallH + 1, wlen, [1, 1, 1], null, { bottom: false });
    // glyph frieze climbing with the stairs
    for (let k = 0; k < 6; k++) {
      const z = wz0 + 1 + k * (wlen - 2) / 5;
      const y = clamp(z / ST.run, 0, ST.steps) * ST.rise + 1.3;
      get('glyph').box(x - s * 0.305, y, z, 0.02, 0.7, 1.1, [1, 1, 1], null, { bottom: false, top: false });
    }
    get('cap').box(x, wallH - 0.5 + 0.02, wz0 + wlen / 2, 0.62, 0.04, wlen, [0.9, 0.9, 0.9]);
  }
  // end wall with a glowing doorway into the next floor
  get('wall').box(-W / 4 - 0.35, top + 1.6, zEnd + 0.3, W / 2 - 0.7, 3.2, 0.6, [1, 1, 1]);
  get('wall').box(W / 4 + 0.35, top + 1.6, zEnd + 0.3, W / 2 - 0.7, 3.2, 0.6, [1, 1, 1]);
  get('wall').box(0, top + 2.9, zEnd + 0.3, 1.4, 0.6, 0.6, [1, 1, 1]);
  get('gold').box(0, top + 2.62, zEnd, 1.6, 0.08, 0.12, [1, 1, 1]); // gilded lintel
  for (const s of [-1, 1]) get('gold').box(s * 0.74, top + 1.3, zEnd, 0.08, 2.6, 0.12, [1, 1, 1]);
  // sconces on both walls
  for (const z of SCONCE_Z) for (const s of [1]) {
    const y = clamp(z / ST.run, 0, ST.steps) * ST.rise + 2.1;
    get('bronze').box(s * (W / 2 - 0.08), y - 0.12, z, 0.16, 0.08, 0.2, [1, 1, 1]);
    get('bronze').box(s * (W / 2 - 0.16), y - 0.02, z, 0.12, 0.14, 0.14, [1, 1, 1]);
  }
  return get.build();
}
const SCONCE_Z = [-2, 2.2, 6.4];

/** Local stair coords -> world (rotated so the climb runs up the screen). */
function stairsWorld(lx, ly, lz, out) {
  const s = Math.sin(STAIRS_YAW), c = Math.cos(STAIRS_YAW);
  out[0] = SCENE_ORIGIN[0] + c * lx + s * lz;
  out[1] = SCENE_ORIGIN[1] + ly;
  out[2] = SCENE_ORIGIN[2] - s * lx + c * lz;
  return out;
}

function stairsPlayerLocal(c) {
  // walk from the foot of the stairs to the landing
  const z0 = -2.6, z1 = ST.steps * ST.run + 1.4;
  const k = clamp((c.t - 0.15) / (c.dur - 0.5), 0, 1);
  const z = z0 + (z1 - z0) * k;
  const onStep = clamp(z / ST.run, 0, ST.steps);
  // climb step by step: rise quickly at each step edge, plus a small walking bob
  const stepI = Math.floor(onStep), frac = onStep - stepI;
  const y = (stepI + smoothstep(0.1, 0.45, frac)) * ST.rise * (onStep < ST.steps ? 1 : 0) + (onStep >= ST.steps ? ST.steps * ST.rise : 0);
  return { z, y, moving: k > 0 && k < 1 };
}

function stairsSfx(g, c, dt) {
  const pl = stairsPlayerLocal(c);
  if (!pl.moving) return;
  c.stepT -= dt;
  if (c.stepT <= 0) { c.stepT = 0.3; sfx(g, 'step', undefined, undefined, 0.45, 0.9 + Math.random() * 0.15); }
  // sconce flames
  for (const z of SCONCE_Z) for (const s of [1]) {
    if (Math.random() > dt * 30) continue;
    const y = clamp(z / ST.run, 0, ST.steps) * ST.rise + 2.15;
    const w = stairsWorld(s * (ST.width / 2 - 0.16), y, z, [0, 0, 0]);
    const col = Math.random() < 0.25 ? COLORS.flameCore : COLORS.flame;
    g.particles.spawn(w[0] + (Math.random() - 0.5) * 0.08, w[1], w[2] + (Math.random() - 0.5) * 0.08, 0, 0.9 + Math.random() * 0.5, 0, 0.35, 0.09, 0.02, col[0], col[1], col[2], 0.95, -0.4, 1.2);
  }
}

function drawStairs(g, c, frame, h) {
  const list = meshes(g, 'stairs:' + c.theme.name, () => buildStairs(c.theme));
  const m = mat4FromTRS(h.takeMat(), SCENE_ORIGIN[0], SCENE_ORIGIN[1], SCENE_ORIGIN[2], STAIRS_YAW);
  pushMeshes(h, list, m);

  // the explorer
  const pl = stairsPlayerLocal(c);
  const pw = stairsWorld(0, pl.y, pl.z, [0, 0, 0]);
  const p = g.player;
  h.anim.t = c.t; h.anim.move = pl.moving ? 0.75 : 0; h.anim.attack = 0; h.anim.hurt = 0;
  h.anim.state = pl.moving ? 'run' : 'idle';
  g.models.draw(weaponOf(p).model, mat4FromTRS(h.takeMat(), pw[0], pw[1], pw[2], STAIRS_YAW), h.anim, h.draws);

  // camera follows, slightly ahead and up the stairs
  const ahead = stairsWorld(0, pl.y, pl.z + 1.2, [0, 0, 0]);
  setCamera(frame, ahead[0], ahead[1] + 0.6, ahead[2], 5.4);

  // lights: torch (shadowed) + sconces + the doorway glow
  const torch = c.theme.torch;
  h.pushLight(pw[0], pw[1] + 1.6, pw[2], torch, 2.6, 9, true);
  for (const z of SCONCE_Z) for (const s of [1]) {
    const y = clamp(z / ST.run, 0, ST.steps) * ST.rise + 2.2;
    const w = stairsWorld(s * (ST.width / 2 - 0.3), y, z, [0, 0, 0]);
    h.pushLight(w[0], w[1], w[2], torch, 1.6 + 0.2 * Math.sin(g.worldTime * 11 + z), 5);
  }
  const top = ST.steps * ST.rise, zEnd = ST.steps * ST.run + ST.landing;
  const d = stairsWorld(0, top + 1.3, zEnd + 0.6, [0, 0, 0]);
  h.pushLight(d[0], d[1], d[2], c.theme.accent, 4 + Math.sin(g.worldTime * 2) * 0.4, 7);

  frame.ambient.sky = c.theme.sky; frame.ambient.ground = c.theme.ground;
  const fc = frame.fog.color, sk = c.theme.sky;
  fc[0] = sk[0] * 1.5 + 0.03; fc[1] = sk[1] * 1.5 + 0.022; fc[2] = sk[2] * 1.5 + 0.015;
  frame.fog.density = 0.03;
}

// ================= NILE =================
// Built along local +Z (the river), turned so the boat sails left -> right.
const NILE_YAW = 3 * Math.PI / 4;          // local +Z -> screen-right, local +X -> screen-up
const NILE = { boatZ0: -7, boatZ1: 12, pyramidX: 12.5, pyramidZ: 19, base: 12, height: 8, river: 4.2 };
const GATE_X = NILE.pyramidX - NILE.base / 2 - 1.2; // temple gate at the pyramid's foot
const WATER = { color: [0.05, 0.1, 0.16], roughness: 0.22, metalness: 0, emissive: [0, 0.01, 0.025], pattern: 'none', blend: 'opaque' };
const LEAF = { color: [0.1, 0.24, 0.07], roughness: 0.8, metalness: 0, emissive: [0, 0, 0], pattern: 'none', blend: 'opaque' };
const DUNE = { ...MATERIALS.sand, color: [0.78, 0.55, 0.3] };
const PYR = { ...MATERIALS.sandstoneWall, color: [0.62, 0.46, 0.28], roughness: 0.95 };

function buildNileScene() {
  const mats = { ...levelMaterials(THEMES[0]), water: WATER, leaf: LEAF, dune: DUNE, pyr: PYR };
  const get = builderSet(mats);
  const R = NILE.river, z0 = -30, z1 = 60, len = z1 - z0, zc = (z0 + z1) / 2;
  get('water').box(0, -0.25, zc, R * 2 + 1, 0.3, len, [1, 1, 1], null, { bottom: false });
  // banks: near (screen-bottom, -X) and far (screen-top, +X)
  for (const s of [-1, 1]) {
    get('dune').box(s * (R + 15), 0.1, zc, 30, 0.5, len, [1, 1, 1], null, { bottom: false });
    get('dune').box(s * (R + 0.6), -0.05, zc, 1.4, 0.3, len, [0.85, 0.82, 0.78], null, { bottom: false }); // muddy edge
  }
  // palms and reeds along both banks
  const rnd = mulberry(7);
  for (let z = z0 + 2; z < z1; z += 3 + rnd() * 3) {
    for (const s of [-1, 1]) {
      if (rnd() < 0.35) continue;
      const x = s * (R + 1.8 + rnd() * 4);
      palm(get, x, z + rnd() * 2, 2.6 + rnd() * 1.6, rnd);
    }
  }
  for (let z = z0; z < z1; z += 0.9) {
    for (const s of [-1, 1]) {
      if (rnd() < 0.4) continue;
      const x = s * (R - 0.1 + rnd() * 0.6);
      const hgt = 0.6 + rnd() * 0.7;
      get('leaf').box(x, hgt / 2 - 0.1, z, 0.06, hgt, 0.06, [0.9 + rnd() * 0.3, 1, 0.8]);
      get('leaf').box(x + 0.15, hgt / 2 - 0.15, z + 0.2, 0.05, hgt * 0.8, 0.05, [1, 1, 1]);
    }
  }
  // the next pyramid on the far bank, with a little temple gate and torches
  const px = NILE.pyramidX, pz = NILE.pyramidZ;
  pyramidSteps(get, px, pz, NILE.base, NILE.height);
  get('gold').pyramid(px, NILE.height - 0.5, pz, NILE.base / 7 + 0.1, 0.9, [1, 1, 1]); // gilded capstone
  for (const s of [-1, 1]) get('wall').box(GATE_X, 1.3, pz + s * 1.25, 1.2, 2.6, 1.1, [1, 1, 1]); // gate pylons
  get('wall').box(GATE_X, 2.75, pz, 1.2, 0.5, 3.6, [1, 1, 1]);
  get('gold').box(GATE_X - 0.61, 2.75, pz, 0.03, 0.2, 2.6, [1, 1, 1]);
  // distant pyramids for depth
  pyramidSteps(get, px + 9, pz + 13, 9, 6);
  pyramidSteps(get, px + 4, pz - 14, 7, 4.5);
  return get.build();
}

function pyramidSteps(get, x, z, base, height) {
  const tiers = 7;
  for (let i = 0; i < tiers; i++) {
    const w = base * (1 - i / tiers), hh = height / tiers;
    get('pyr').box(x, hh * (i + 0.5), z, w, hh, w, [0.95 + (i % 2) * 0.06, 0.95 + (i % 2) * 0.05, 0.95], null, { bottom: false });
  }
}

function palm(get, x, z, hgt, rnd) {
  const lean = (rnd() - 0.5) * 0.5;
  for (let i = 0; i < 6; i++) {
    const t = i / 6;
    get('wood').box(x + lean * t * hgt, (t + 1 / 12) * hgt, z, 0.18 - t * 0.05, hgt / 6 + 0.02, 0.18 - t * 0.05, [1.1, 1, 0.9]);
  }
  const tx = x + lean * hgt, ty = hgt;
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2 + rnd();
    const m = mat4FromTRS(new Float32Array(16), tx + Math.cos(a) * 0.55, ty - 0.15, z + Math.sin(a) * 0.55, Math.atan2(Math.cos(a), Math.sin(a)));
    get('leaf').box(0, 0, 0, 0.28, 0.05, 1.2, [1, 1, 1], m);
  }
}

function mulberry(seed) {
  return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

function nileWorld(lx, ly, lz, out) {
  const s = Math.sin(NILE_YAW), c = Math.cos(NILE_YAW);
  out[0] = SCENE_ORIGIN[0] + c * lx + s * lz;
  out[1] = SCENE_ORIGIN[1] + ly;
  out[2] = SCENE_ORIGIN[2] - s * lx + c * lz;
  return out;
}

function boatZ(c) {
  const k = clamp(c.t / c.dur, 0, 1);
  // ease in from the start, keep gliding at the end
  return NILE.boatZ0 + (NILE.boatZ1 - NILE.boatZ0) * (k * k * (3 - 2 * k) * 0.6 + k * 0.4);
}

function nileFx(g, c, dt) {
  const z = boatZ(c);
  const w = nileWorld(0, 0, z, [0, 0, 0]);
  // wake foam peeling off both sides of the stern
  if (Math.random() < dt * 40) {
    const side = Math.random() < 0.5 ? -1 : 1;
    const f = nileWorld(side * 0.5, 0.02, z - 1.6 - Math.random() * 0.4, [0, 0, 0]);
    const out = nileWorld(side * 1, 0, 0, [0, 0, 0]);
    g.particles.spawn(f[0], f[1], f[2], (out[0] - SCENE_ORIGIN[0]) * 0.6, 0.05, (out[2] - SCENE_ORIGIN[2]) * 0.6, 1.6, 0.12, 0.3, 0.55, 0.65, 0.75, 0.45, 0, 1.5);
  }
  // moonlight glinting on the water around the boat
  if (Math.random() < dt * 30) {
    const sx = (Math.random() - 0.5) * NILE.river * 1.8, sz = z + (Math.random() - 0.3) * 16;
    const p = nileWorld(sx, 0.0, sz, [0, 0, 0]);
    g.particles.spawn(p[0], p[1], p[2], 0, 0, 0, 0.6 + Math.random() * 0.6, 0.06, 0.01, 1.4, 0.9, 0.5, 0.8, 0, 0);
  }
  // pyramid torches
  for (const s of [-1, 1]) {
    if (Math.random() > dt * 26) continue;
    const t = nileWorld(GATE_X - 0.7, 2.0, NILE.pyramidZ + s * 2.3, [0, 0, 0]);
    const col = Math.random() < 0.3 ? COLORS.flameCore : COLORS.flame;
    g.particles.spawn(t[0], t[1], t[2], 0, 1.1, 0, 0.4, 0.14, 0.03, col[0], col[1], col[2], 0.95, -0.4, 1.2);
  }
  // an oar stroke now and then
  c.splashT -= dt;
  if (c.splashT <= 0) {
    c.splashT = 1.6 + Math.random() * 0.6;
    sfx(g, 'oar', undefined, undefined, 0.6);
    for (const side of [-1, 1]) {
      const f = nileWorld(side * 0.75, 0.05, z - 1.3, [0, 0, 0]);
      g.particles.burst(f[0], f[1], f[2], 6, 1.2, 0.5, 0.06, [0.6, 0.7, 0.85], { up: 1.2, gravity: 6, a: 0.7 });
    }
  }
  void w;
}

const DUSK_SKY = [0.3, 0.19, 0.16], DUSK_GROUND = [0.08, 0.05, 0.06], DUSK_FOG = [0.22, 0.12, 0.1];

function drawNile(g, c, frame, h) {
  pushMeshes(h, meshes(g, 'nile', buildNileScene), mat4FromTRS(h.takeMat(), SCENE_ORIGIN[0], SCENE_ORIGIN[1], SCENE_ORIGIN[2], NILE_YAW));

  // the boat rides low, bobbing and swaying gently
  const z = boatZ(c), t = g.worldTime;
  const bob = Math.sin(t * 1.7) * 0.05, sway = Math.sin(t * 0.9) * 0.04;
  const b = nileWorld(0, -0.78 + bob, z, [0, 0, 0]);
  const boat = meshes(g, 'boat', () => buildBoatGeometry(THEMES[0]));
  pushMeshes(h, boat, mat4FromTRS(h.takeMat(), b[0], b[1], b[2], NILE_YAW + sway));
  // the explorer stands at the stern, behind the canopy, looking ahead
  const pl = nileWorld(0, -0.12 + bob, z - 1.05, [0, 0, 0]);
  h.anim.t = t; h.anim.move = 0; h.anim.attack = 0; h.anim.hurt = 0; h.anim.state = 'idle';
  g.models.draw(weaponOf(g.player).model, mat4FromTRS(h.takeMat(), pl[0], pl[1], pl[2], NILE_YAW + sway), h.anim, h.draws);

  // camera: follow the boat, then drift toward the pyramid and pull back
  const k = smoothstep(c.dur * 0.45, c.dur, c.t);
  const target = nileWorld(1 + (NILE.pyramidX * 0.55 - 1) * k, 0, z + 1.5 + (NILE.pyramidZ - z - 3) * 0.55 * k, [0, 0, 0]);
  setCamera(frame, target[0], 0.6 + 2 * k, target[2], 6.6 + 5 * k);

  // dusk: warm low sun over the desert, the torch, a lamp on the shrine, temple torches
  frame.ambient.sky = DUSK_SKY;
  frame.ambient.ground = DUSK_GROUND;
  frame.fog.color[0] = DUSK_FOG[0]; frame.fog.color[1] = DUSK_FOG[1]; frame.fog.color[2] = DUSK_FOG[2];
  frame.fog.density = 0.01;
  const torch = THEMES[0].torch;
  h.pushLight(pl[0], pl[1] + 1.6, pl[2], torch, 2.4, 9, true);
  const lamp = nileWorld(0, 1.3 + bob, z, [0, 0, 0]);
  h.pushLight(lamp[0], lamp[1], lamp[2], [1, 0.7, 0.3], 1.4, 4);
  for (const s of [-1, 1]) {
    const tw = nileWorld(GATE_X - 0.7, 2.1, NILE.pyramidZ + s * 2.3, [0, 0, 0]);
    h.pushLight(tw[0], tw[1], tw[2], [1, 0.55, 0.2], 3.2 + 0.3 * Math.sin(t * 9 + s), 9);
  }
  // broad sunset light high over the far bank so the dunes and pyramid glow
  for (const dz of [-6, 8, 22]) {
    const mw = nileWorld(9, 14, z + dz, [0, 0, 0]);
    h.pushLight(mw[0], mw[1], mw[2], [1, 0.6, 0.36], 1.5, 28);
  }
}

// ================= DEATH =================
// Played in place: the camera circles slowly down onto the fallen explorer,
// the torch gutters out, sand trickles from the ceiling, and a pale soul rises.
const SOUL = [0.55, 1.5, 1.35];
const SOUL_LIGHT = [0.45, 1.0, 0.95];
const soulY = (c) => 0.5 + 2.6 * smoothstep(2.0, 4.8, c.t);
const torchLeft = (c) => 1 - smoothstep(1.0, 3.1, c.t);

function deathFx(g, c, dt) {
  const p = g.player, cue = c.cues;
  const tx = p ? p.torch.x : c.x, ty = p ? p.torch.y : 0.5, tz = p ? p.torch.z : c.z;
  // the torch sputters: embers and smoke while it dies
  const k = torchLeft(c);
  if (c.t > 0.8 && k > 0.02 && Math.random() < dt * 30) {
    g.particles.spawn(tx + (Math.random() - 0.5) * 0.2, ty, tz + (Math.random() - 0.5) * 0.2,
      (Math.random() - 0.5) * 0.6, 0.8 + Math.random() * 0.8, (Math.random() - 0.5) * 0.6, 0.8 + Math.random() * 0.6, 0.05, 0.01, ...COLORS.ember, 1, -0.2, 0.8);
  }
  if (c.t > 1.4 && Math.random() < dt * 8) {
    g.particles.spawn(tx, ty + 0.2, tz, (Math.random() - 0.5) * 0.2, 0.5, (Math.random() - 0.5) * 0.2, 2.2, 0.12, 0.5, 0.18, 0.16, 0.15, 0.35, -0.05, 0.4);
  }
  if (!cue.gutter && c.t > 1.1) { cue.gutter = true; sfx(g, 'torchLow', undefined, undefined, 0.9, 0.8); }
  if (!cue.out && c.t > 3.0) {
    cue.out = true;
    g.particles.burst(tx, ty, tz, 14, 1.2, 0.8, 0.05, COLORS.ember, { up: 1.5, gravity: 2 });
  }
  // sand trickling down onto the body
  if (c.t > 1.2 && Math.random() < dt * 40) {
    g.particles.spawn(c.x + (Math.random() - 0.5) * 1.6, 3.2 + Math.random() * 0.4, c.z + (Math.random() - 0.5) * 1.6,
      0, -1.2, 0, 1.4, 0.05, 0.04, ...COLORS.sand, 0.7, 3, 0.4);
  }
  // the soul rising: a spiral of pale wisps around a bright core
  if (c.t > 2.0 && c.t < 5.0) {
    if (!cue.soul) { cue.soul = true; sfx(g, 'blessing', undefined, undefined, 0.7, 0.55); }
    const y = soulY(c);
    for (let i = 0; i < 2; i++) {
      const a = g.worldTime * 4 + i * Math.PI + Math.random() * 0.4, r = 0.25 + Math.random() * 0.15;
      g.particles.spawn(c.x + Math.cos(a) * r, y + (Math.random() - 0.5) * 0.3, c.z + Math.sin(a) * r,
        0, 0.35, 0, 1.1, 0.14, 0.02, SOUL[0] * 1.8, SOUL[1] * 1.8, SOUL[2] * 1.8, 0.9, -0.2, 0.5);
    }
    g.particles.instant(c.x, y, c.z, 0.6, SOUL[0] * 2.6, SOUL[1] * 2.6, SOUL[2] * 2.6, 1);
    g.particles.instant(c.x, y, c.z, 1.1, SOUL[0] * 0.8, SOUL[1] * 0.8, SOUL[2] * 0.8, 0.5);
  }
}

/** After the normal floor frame is built: take over the camera and the light. */
function drawDeath(g, c, frame, h) {
  const cam = frame.camera;
  if (!c.h0) { c.h0 = cam.height; c.cx0 = cam.target[0]; c.cy0 = cam.target[1]; c.cz0 = cam.target[2]; }
  const zoom = smoothstep(0, 2.4, c.t);
  const drift = smoothstep(0, c.dur, c.t);
  // circle down onto the body, then rise a little with the soul
  cam.target[0] = c.cx0 + (c.x - c.cx0) * zoom;
  cam.target[1] = c.cy0 + (0.8 - c.cy0) * zoom + 0.9 * smoothstep(2.4, 5, c.t);
  cam.target[2] = c.cz0 + (c.z - c.cz0) * zoom;
  cam.height = c.h0 + (3.3 - c.h0) * zoom + 0.6 * smoothstep(3, c.dur, c.t);
  cam.yaw = CAMERA.yaw + 0.55 * drift * drift * (3 - 2 * drift);
  cam.pitch = CAMERA.pitch + 0.08 * zoom;
  // the torch gutters: light 0 is the player's torch
  const L = frame.lights[0];
  if (L) {
    const k = torchLeft(c);
    const flick = k < 1 && k > 0 ? 0.7 + 0.3 * Math.sin(g.worldTime * 31) * Math.sin(g.worldTime * 17) : 1;
    L.intensity = Math.max(0.03, L.intensity * k * flick);
    L.range *= 0.5 + 0.5 * k;
  }
  // darkness closes in as the torch dies: every other light fades too
  const dark = 0.35 + 0.65 * torchLeft(c);
  for (let i = 1; i < frame.lights.length; i++) frame.lights[i].intensity *= dark;
  if (c.t > 2.0 && c.t < 5.0) h.pushLight(c.x, soulY(c), c.z, SOUL_LIGHT, 3 * Math.min(1, (c.t - 2) * 2) * (1 - smoothstep(4.4, 5, c.t)), 5);
}

// ================= TRIUMPH =================
// The Pharaoh's spirit, freed, rises out of its dust in its own colour; gold
// light floods the tomb and treasure spills from where it fell.
const spiritY = (c) => 0.4 + 3.2 * smoothstep(0.4, 4.2, c.t);

function triumphFx(g, c, dt) {
  const cue = c.cues, p = g.player;
  if (p) { p.animT += dt; p.moveAmt = Math.max(0, (p.moveAmt || 0) - dt * 4); p.vx = 0; p.vz = 0; }
  if (!cue.sigh && c.t > 0.3) { cue.sigh = true; sfx(g, 'bossRoar', c.x, c.z, 0.45, 0.45); }
  if (!cue.free && c.t > 0.9) { cue.free = true; sfx(g, 'blessing', undefined, undefined, 0.9, 0.8); }
  // the spirit: a slow spiral of wisps around a bright core, fading as it goes
  if (c.t > 0.4 && c.t < 4.6) {
    const y = spiritY(c), fade = 1 - smoothstep(3.6, 4.6, c.t), col = c.col;
    for (let i = 0; i < 3; i++) {
      const a = g.worldTime * 3 + i * 2.1 + Math.random() * 0.4, r = 0.35 + Math.random() * 0.3;
      g.particles.spawn(c.x + Math.cos(a) * r, y - 0.4 + Math.random() * 0.8, c.z + Math.sin(a) * r,
        0, 0.5, 0, 1.2, 0.16, 0.02, col[0], col[1], col[2], 0.8 * fade, -0.2, 0.5);
    }
    g.particles.instant(c.x, y, c.z, 0.7, col[0] * 1.2 * fade, col[1] * 1.2 * fade, col[2] * 1.2 * fade, fade);
    g.particles.instant(c.x, y, c.z, 1.4, col[0] * 0.4 * fade, col[1] * 0.4 * fade, col[2] * 0.4 * fade, 0.5 * fade);
  }
  // treasure: a burst of gold, then coins keep spilling from the dust pile
  if (!cue.gold && c.t > 1.6) {
    cue.gold = true;
    sfx(g, 'key', c.x, c.z, 1, 1);
    g.particles.burst(c.x, 0.5, c.z, 50, 5, 1.4, 0.09, COLORS.gold, { up: 2.4, gravity: 7 });
  }
  if (c.t > 1.6 && c.t < 5.2) {
    if (Math.random() < dt * 30) {
      const a = Math.random() * Math.PI * 2, v = 1 + Math.random() * 2;
      g.particles.spawn(c.x, 0.3, c.z, Math.cos(a) * v, 3 + Math.random() * 2, Math.sin(a) * v, 1.2, 0.07, 0.05, ...COLORS.gold, 1, 8, 0.2);
    }
    c.coinT -= dt;
    if (c.coinT <= 0) { c.coinT = 0.28 + Math.random() * 0.2; sfx(g, 'pickup', c.x, c.z, 0.5, 0.9 + Math.random() * 0.4); }
  }
  // dust motes drifting in the golden light
  if (c.t > 1.2 && Math.random() < dt * 25) {
    g.particles.spawn(c.x + (Math.random() - 0.5) * 8, 0.3 + Math.random() * 3, c.z + (Math.random() - 0.5) * 8,
      0, 0.15, 0, 3, 0.04, 0.03, COLORS.gold[0] * 0.6, COLORS.gold[1] * 0.6, COLORS.gold[2] * 0.6, 0.6, -0.02, 0.3);
  }
}

function drawTriumph(g, c, frame, h) {
  const cam = frame.camera;
  if (!c.h0) { c.h0 = cam.height; c.cx0 = cam.target[0]; c.cy0 = cam.target[1]; c.cz0 = cam.target[2]; }
  const k = smoothstep(0, 2.2, c.t), orbit = smoothstep(0, c.dur, c.t);
  // frame the explorer and the place the Pharaoh fell, then follow the spirit up
  const mx = (c.x + c.px) * 0.5, mz = (c.z + c.pz) * 0.5;
  cam.target[0] = c.cx0 + (mx - c.cx0) * k;
  cam.target[1] = c.cy0 + (1.0 - c.cy0) * k + 0.8 * smoothstep(1.5, 4.5, c.t);
  cam.target[2] = c.cz0 + (mz - c.cz0) * k;
  cam.height = c.h0 + (4.6 - c.h0) * k;
  cam.yaw = CAMERA.yaw - 0.8 * orbit * orbit * (3 - 2 * orbit);
  cam.pitch = CAMERA.pitch - 0.06 * k;
  // gold light floods the chamber; the spirit carries its own colour
  const gl = smoothstep(1.2, 3.2, c.t);
  h.pushLight(c.x, 2.6, c.z, COLORS.gold, 1.5 + 5 * gl, 8 + 14 * gl);
  if (c.t > 0.4 && c.t < 4.6) h.pushLight(c.x, spiritY(c), c.z, c.col, 2.5 * (1 - smoothstep(3.6, 4.6, c.t)), 6);
}

// ---------------- frame ----------------
function setCamera(frame, x, y, z, height) {
  const cam = frame.camera;
  cam.target[0] = x; cam.target[1] = y; cam.target[2] = z;
  cam.height = height;
  cam.pitch = CAMERA.pitch;
  cam.yaw = CAMERA.yaw;
}

/** Fill the RenderFrame for the running cutscene (called by frame.js). */
export function drawCutscene(g, frame, helpers) {
  const c = g.cutscene;
  if (!c) return;
  if (c.kind === 'stairs') drawStairs(g, c, frame, helpers);
  else if (c.kind === 'death') drawDeath(g, c, frame, helpers);
  else if (c.kind === 'triumph') drawTriumph(g, c, frame, helpers);
  else drawNile(g, c, frame, helpers);
}

/** What the HUD needs: captions + progress. */
export function cutsceneHud(g) {
  const c = g.cutscene;
  if (!c) return null;
  return { kind: c.kind, title: c.title, subtitle: c.subtitle, t: c.t, dur: c.dur, canSkip: c.t > SKIP_AFTER };
}

export { FLOORS };
void mat4;
