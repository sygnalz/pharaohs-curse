// Materials used by the model library: the shared presets from core plus a
// few model-only ones. Shared presets are the *same objects* as in
// core/materials.js so the renderer can batch model draws with level draws.

import { MATERIALS } from '../core/materials.js';

const make = (o) => ({ color: [1, 1, 1], roughness: 0.8, metalness: 0, emissive: [0, 0, 0], pattern: 'none', blend: 'opaque', ...o });

export const MAT = {
  ...MATERIALS,
  // Smooth dressed stone for the sealed door / sarcophagus lid (no block pattern).
  doorStone: make({ color: [0.56, 0.44, 0.31], roughness: 0.92 }),
  // Pale polished stone of canopic jars.
  alabaster: make({ color: [0.86, 0.8, 0.68], roughness: 0.45 }),
  // Fired clay oil flask.
  clay: make({ color: [0.55, 0.3, 0.18], roughness: 0.85 }),
  // Small gems in the treasure pile / key.
  ruby: make({ color: [0.6, 0.03, 0.05], roughness: 0.15, emissive: [0.25, 0.0, 0.01] }),
  // Bat eyes: red rather than the orange core eyeGlow.
  redEye: make({ roughness: 1, emissive: [4.5, 0.35, 0.2] }),
  // Additive green curse glow (pharaoh staff, aura, curse orbs).
  curseAdd: make({ roughness: 1, emissive: [0.5, 3.0, 1.4], blend: 'add', pulse: 0.5 }),
  // Mummy eyes: sickly green-white, bright enough to bloom from far away.
  mummyEye: make({ roughness: 1, emissive: [2.6, 7.5, 3.4] }),
  // Sleeping mummy: the eyes are only faint embers in the dark sockets.
  mummyEyeDim: make({ roughness: 1, color: [0.1, 0.1, 0.1], emissive: [0.06, 0.3, 0.14] }),
  // Faint additive halo around a mummy's head (vertex colours keep it subtle).
  mummyHalo: make({ roughness: 1, emissive: [0.6, 2.2, 1.0], blend: 'add', pulse: 0.35 }),
  // Breakable pot: fired terracotta and the blue paint of its bands.
  terracotta: make({ color: [0.62, 0.33, 0.18], roughness: 0.88 }),
  potPaint: make({ color: [0.1, 0.24, 0.5], roughness: 0.7 }),
  // Heart pickup: glowing red charm and its additive halo.
  heartGlow: make({ color: [0.8, 0.08, 0.06], roughness: 0.3, emissive: [2.2, 0.16, 0.1] }),
  // Pharaoh regalia: headdress stripes and crowns.
  carnelian: make({ color: [0.62, 0.12, 0.06], roughness: 0.32 }),
  turquoise: make({ color: [0.1, 0.55, 0.5], roughness: 0.3 }),
  amethyst: make({ color: [0.38, 0.12, 0.5], roughness: 0.3 }),
  obsidian: make({ color: [0.05, 0.05, 0.07], roughness: 0.25 }),
  linen: make({ color: [0.92, 0.9, 0.84], roughness: 0.8 }),
  hedjet: make({ color: [0.9, 0.88, 0.82], roughness: 0.55 }),
  deshret: make({ color: [0.62, 0.1, 0.08], roughness: 0.55 }),
  khepresh: make({ color: [0.07, 0.16, 0.6], roughness: 0.35 }),
  // Tomb beasts: cobra scales, living fur, the limestone of guardian statues,
  // the cat's green eyes and the cobra's venom spit.
  snake: make({ color: [1, 1, 1], roughness: 0.4 }),
  fur: make({ color: [1, 1, 1], roughness: 0.95 }),
  statueStone: make({ color: [0.82, 0.76, 0.64], roughness: 0.75 }),
  catEye: make({ roughness: 1, emissive: [1.2, 4.2, 0.8] }),
  sphinxGlow: make({ roughness: 1, emissive: [3.2, 2.0, 0.6], blend: 'add', pulse: 0.4 }),
  sphinxEye: make({ roughness: 1, emissive: [4.5, 2.6, 0.6] }),
  venomAdd: make({ roughness: 1, emissive: [0.9, 3.2, 0.3], blend: 'add', pulse: 0.5 }),
  // Pharaoh's Staff: the glowing sun disc atop it, and the ritual's circle and beam.
  staffGem: make({ roughness: 1, emissive: [4.0, 3.0, 1.2] }),
  ritualGold: make({ roughness: 1, emissive: [1.5, 1.0, 0.32], blend: 'add', pulse: 0.3 }),
  ritualLight: make({ roughness: 1, emissive: [1.5, 1.35, 1.0], blend: 'add', pulse: 0.5 }),
  // Floor 1 sunbeams: pale daylight, additive.
  sunShaft: make({ roughness: 1, emissive: [1.5, 1.35, 1.05], blend: 'add', pulse: 0.12 }),
  heartHalo: make({ roughness: 1, emissive: [2.8, 0.7, 0.35], blend: 'add', pulse: 0.5 }),
};

/** Orb projectile material by element name (anim.state). */
export const ORB_MATS = {
  fire: MAT.spiritFire,
  water: MAT.spiritWater,
  sand: MAT.spiritSand,
  storm: MAT.spiritStorm,
  curse: MAT.curseAdd,
  venom: MAT.venomAdd,
};

/**
 * Per-pharaoh glow materials: the additive aura / staff / orb glow and the
 * emissive eyes. Also registers the orb colour as ORB_MATS['curse_<key>'].
 * glow = null keeps the classic green curse.
 */
const glowCache = new Map();
export function pharaohGlow(key, glow) {
  let g = glowCache.get(key);
  if (g) return g;
  g = glow
    ? { add: make({ roughness: 1, emissive: glow.map((c) => c * 0.95), blend: 'add', pulse: 0.5 }), eye: make({ roughness: 1, emissive: glow.map((c) => c * 1.1) }) }
    : { add: MAT.curseAdd, eye: MAT.cursedGlow };
  ORB_MATS['curse_' + key] = g.add;
  glowCache.set(key, g);
  return g;
}
