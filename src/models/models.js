// Model library: builds every character / prop from GeomBuilder shapes once,
// then poses and emits draws each frame.
//
//   const models = createModels(renderer);
//   models.beginFrame();                       // once per frame, before any draw()
//   models.draw('player', worldMatrix, anim, frame.draws);
//
// anim = { t, move 0..1, attack 0..1, hurt 0..1, state, phase?, tint? }
//   mummy states: sleep | wake (attack = wake progress 0..1) | walk | lurch |
//     windup / lunge / recover | rise | dead; unknown states walk.
//   pot: state 'v0' | 'v1' | 'v2' picks the variant.  heart: bobs on its own.
//   phase (optional): gait phase in radians; if omitted walk cycles run on t.
//   tint  (optional): extra [r,g,b] multiplier for the whole model.
//   bossPhase (optional, pharaoh / sphinx): 1..3, same effect as state 'phase2'/'phase3'.
//   coil (optional, cobra): 0 = stretched out slithering, 1 = coiled to attack.
//
// Memory: draw() pushes pooled objects. The draw objects, their `model`
// matrices and `tint` arrays are recycled when beginFrame() is called, so
// consume (render) the draws before the next beginFrame(). Nothing is
// allocated per frame once the pools have grown to the peak draw count.
// Every draw() call rewrites mesh/material/model/tint/emissiveBoost on each
// object it pushes, so tint or boost a caller set last frame never leaks.
// The per-part `model` matrix is shared by that part's per-material draws
// and the model-wide hurt `tint` array by all draws of one draw() call:
// replace d.tint / d.model with your own arrays rather than mutating them.

import { buildPlayer, buildHatchet } from './explorer.js';
import { buildMummy, buildPharaoh, buildSarcophagusLid } from './undead.js';
import { buildBat, buildScarab } from './critters.js';
import { buildCobra, buildGuardian, buildSphinx } from './beasts.js';
import { buildRitualCircle, buildRitualBeam } from './ritual.js';
import { buildScorpion, buildPriest, buildLocusts, buildCroc, buildBennu, buildUshabti, buildAnubis } from './floorbeasts.js';
import { buildSpiritFire, buildSpiritWater, buildSpiritSand, buildSpiritStorm, buildOrb } from './spirits.js';
import { buildKey, buildDoor, buildArrow, buildJar, buildOil, buildTreasure, buildPot, buildHeart } from './items.js';
import { MAT } from './mats.js';

import { PHARAOHS } from '../game/pharaohs.js';

const BUILDERS = {
  player: () => buildPlayer('khopesh'),
  player_knuckles: () => buildPlayer('knuckles'),
  player_daggers: () => buildPlayer('daggers'),
  player_hatchet: () => buildPlayer('hatchet'),
  player_staff: () => buildPlayer('staff'),
  ritualCircle: buildRitualCircle,
  ritualBeam: buildRitualBeam,
  hatchet: buildHatchet,
  mummy: buildMummy,
  bat: buildBat,
  scarab: buildScarab,
  cobra: buildCobra,
  sphinx: buildSphinx,
  scorpion: buildScorpion,
  priest: buildPriest,
  locusts: buildLocusts,
  croc: buildCroc,
  bennu: buildBennu,
  ushabti: buildUshabti,
  anubis: buildAnubis,
  dog: () => buildGuardian('dog'),
  dog_statue: () => buildGuardian('dog', true),
  cat: () => buildGuardian('cat'),
  cat_statue: () => buildGuardian('cat', true),
  spirit_fire: buildSpiritFire,
  spirit_water: buildSpiritWater,
  spirit_sand: buildSpiritSand,
  spirit_storm: buildSpiritStorm,
  pharaoh: () => buildPharaoh(),
  key: buildKey,
  door: buildDoor,
  arrow: buildArrow,
  jar: buildJar,
  oil: buildOil,
  treasure: buildTreasure,
  orb: buildOrb,
  sarcophagus_lid: buildSarcophagusLid,
  pot: buildPot,
  heart: buildHeart,
};

// If a caller forgets beginFrame(), the pools wrap instead of growing forever.
// one dressed Pharaoh per historical ruler: pharaoh_khufu, pharaoh_djoser, ...
for (const ph of PHARAOHS) BUILDERS['pharaoh_' + ph.key] = () => buildPharaoh(ph.key, ph.look);

const POOL_LIMIT = 20000;
const DEFAULT_SIZE = Object.freeze({ radius: 0.5, height: 1 });

function createPool() {
  const mats = [], draws = [], vecs = [];
  let nm = 0, nd = 0, nv = 0, warned = false;
  const wrap = () => {
    if (!warned) {
      warned = true;
      console.warn('models: draw pool overflow — call models.beginFrame() once per frame');
    }
    return 0;
  };
  return {
    reset() { nm = nd = nv = 0; },
    mat() {
      if (nm >= POOL_LIMIT) nm = wrap();
      return mats[nm] || (mats[nm] = new Float32Array(16)), mats[nm++];
    },
    draw() {
      if (nd >= POOL_LIMIT) nd = wrap();
      return draws[nd] || (draws[nd] = { mesh: null, material: null, model: null, tint: undefined, emissiveBoost: undefined }), draws[nd++];
    },
    vec3() {
      if (nv >= POOL_LIMIT) nv = wrap();
      return vecs[nv] || (vecs[nv] = [1, 1, 1]), vecs[nv++];
    },
    stats() { return { matrices: nm, draws: nd, tints: nv }; },
  };
}

export function createModels(renderer) {
  const defs = Object.create(null);
  for (const [name, build] of Object.entries(BUILDERS)) defs[name] = build().finalize(renderer);

  const pool = createPool();
  // Normalised anim (missing fields filled in), reused every call.
  const A = { t: 0, move: 0, attack: 0, hurt: 0, state: '', phase: NaN, tint: null, bossPhase: 0, coil: NaN };

  return {
    /** Recycle last frame's pooled draws/matrices. Call once per frame before draw(). */
    beginFrame() {
      pool.reset();
    },
    /** Pose model `name` and push its draws into outDraws. Returns the count pushed. */
    draw(name, worldMatrix, anim, outDraws) {
      const def = defs[name];
      if (!def) return 0;
      const a = anim || A;
      A.t = a.t || 0;
      A.move = a.move || 0;
      A.attack = a.attack || 0;
      A.hurt = a.hurt || 0;
      A.state = a.state || '';
      A.phase = typeof a.phase === 'number' ? a.phase : NaN;
      A.tint = a.tint || null;
      A.bossPhase = a.bossPhase || 0;
      A.coil = typeof a.coil === 'number' ? a.coil : NaN; // cobra: 0 slithering .. 1 coiled
      A.flame = typeof a.flame === 'number' ? a.flame : 1; // explorer: torch flame size, 0 = out
      return def.emit(worldMatrix, A, outDraws, pool);
    },
    has(name) {
      return name in defs;
    },
    size(name) {
      return defs[name] ? defs[name].size : DEFAULT_SIZE;
    },
    names: Object.keys(defs),
    materials: MAT,
    /** Debug: pooled object counts used since the last beginFrame(). */
    poolStats: () => pool.stats(),
  };
}
