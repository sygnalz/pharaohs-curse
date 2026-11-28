// Material presets. A material is a plain object the renderer understands:
//   color:     [r,g,b] linear base color, multiplied with vertex colors
//   roughness: 0..1
//   metalness: 0..1
//   emissive:  [r,g,b] linear, added on top of lighting (HDR, can exceed 1)
//   pattern:   'none' | 'floor' | 'wall' | 'sand' | 'gold'
//   style:     optional per-floor variant of the floor / wall patterns (0..6)
//              procedural detail the renderer adds from world position
//   blend:     'opaque' | 'add'   ('add' = additive glow, no depth write,
//              drawn after opaque, ignores lighting: color * emissive only)
//   pulse:     optional 0..1, emissive pulses over time
// Modules may create their own material objects with the same fields; reuse
// the same object for many draws so the renderer can batch by material.

export const MATERIALS = {
  sandstoneFloor: { color: [0.62, 0.48, 0.32], roughness: 0.85, metalness: 0, emissive: [0, 0, 0], pattern: 'floor', blend: 'opaque' },
  sandstoneWall: { color: [0.58, 0.44, 0.29], roughness: 0.9, metalness: 0, emissive: [0, 0, 0], pattern: 'wall', blend: 'opaque' },
  // Carved hieroglyph panels; emissive is the shimmer colour of the gold inlay.
  glyphWall: { color: [0.62, 0.5, 0.34], roughness: 0.85, metalness: 0, emissive: [2.6, 1.7, 0.6], pattern: 'glyph', blend: 'opaque' },
  sand: { color: [0.7, 0.55, 0.36], roughness: 1, metalness: 0, emissive: [0, 0, 0], pattern: 'sand', blend: 'opaque' },
  darkStone: { color: [0.16, 0.14, 0.13], roughness: 0.7, metalness: 0, emissive: [0, 0, 0], pattern: 'none', blend: 'opaque' },
  basalt: { color: [0.09, 0.09, 0.1], roughness: 0.35, metalness: 0, emissive: [0, 0, 0], pattern: 'none', blend: 'opaque' },
  gold: { color: [1.0, 0.72, 0.28], roughness: 0.28, metalness: 1, emissive: [0, 0, 0], pattern: 'gold', blend: 'opaque' },
  bronze: { color: [0.72, 0.45, 0.22], roughness: 0.4, metalness: 1, emissive: [0, 0, 0], pattern: 'none', blend: 'opaque' },
  lapis: { color: [0.08, 0.16, 0.55], roughness: 0.3, metalness: 0, emissive: [0, 0, 0], pattern: 'none', blend: 'opaque' },
  bandage: { color: [0.72, 0.66, 0.52], roughness: 0.95, metalness: 0, emissive: [0, 0, 0], pattern: 'none', blend: 'opaque' },
  cloth: { color: [0.85, 0.82, 0.74], roughness: 0.9, metalness: 0, emissive: [0, 0, 0], pattern: 'none', blend: 'opaque' },
  leather: { color: [0.35, 0.22, 0.13], roughness: 0.8, metalness: 0, emissive: [0, 0, 0], pattern: 'none', blend: 'opaque' },
  skin: { color: [0.62, 0.42, 0.3], roughness: 0.7, metalness: 0, emissive: [0, 0, 0], pattern: 'none', blend: 'opaque' },
  bone: { color: [0.8, 0.76, 0.66], roughness: 0.8, metalness: 0, emissive: [0, 0, 0], pattern: 'none', blend: 'opaque' },
  wood: { color: [0.32, 0.2, 0.11], roughness: 0.85, metalness: 0, emissive: [0, 0, 0], pattern: 'none', blend: 'opaque' },
  batWing: { color: [0.12, 0.09, 0.09], roughness: 0.8, metalness: 0, emissive: [0, 0, 0], pattern: 'none', blend: 'opaque' },
  scarabShell: { color: [0.05, 0.12, 0.09], roughness: 0.25, metalness: 0.6, emissive: [0, 0, 0], pattern: 'none', blend: 'opaque' },
  eyeGlow: { color: [1, 1, 1], roughness: 1, metalness: 0, emissive: [4, 2.2, 0.6], pattern: 'none', blend: 'opaque' },
  cursedGlow: { color: [1, 1, 1], roughness: 1, metalness: 0, emissive: [0.4, 3.2, 1.6], pattern: 'none', blend: 'opaque' },
  flame: { color: [1, 1, 1], roughness: 1, metalness: 0, emissive: [3.0, 0.95, 0.16], pattern: 'none', blend: 'add', pulse: 0.3 },
  spiritFire: { color: [1, 1, 1], roughness: 1, metalness: 0, emissive: [3.5, 1.3, 0.3], pattern: 'none', blend: 'add', pulse: 0.4 },
  spiritWater: { color: [1, 1, 1], roughness: 1, metalness: 0, emissive: [0.3, 1.4, 3.2], pattern: 'none', blend: 'add', pulse: 0.4 },
  spiritSand: { color: [1, 1, 1], roughness: 1, metalness: 0, emissive: [2.4, 1.7, 0.7], pattern: 'none', blend: 'add', pulse: 0.4 },
  spiritStorm: { color: [1, 1, 1], roughness: 1, metalness: 0, emissive: [1.6, 1.8, 3.6], pattern: 'none', blend: 'add', pulse: 0.6 },
  keyGlow: { color: [1, 1, 1], roughness: 1, metalness: 0, emissive: [3, 2.2, 0.8], pattern: 'none', blend: 'add', pulse: 0.5 },
};

/**
 * Per-floor themes (index 0 = floor 1, bottom). `style` picks the floor's
 * wall and floor surface treatment in the shader (see floorDetail/wallDetail
 * in render/shaders.js) and its ambient particles and twist (game/floortwist.js).
 */
export const THEMES = [
  { style: 0, name: 'The Sunken Galleries', wall: [0.58, 0.44, 0.29], floor: [0.62, 0.48, 0.32], sky: [0.05, 0.045, 0.04], ground: [0.025, 0.02, 0.015], torch: [1.0, 0.55, 0.22], accent: [1.0, 0.6, 0.2] },
  { style: 1, name: 'Halls of the Embalmers', wall: [0.52, 0.45, 0.36], floor: [0.5, 0.44, 0.36], sky: [0.04, 0.045, 0.05], ground: [0.02, 0.02, 0.02], torch: [1.0, 0.6, 0.3], accent: [0.5, 0.9, 0.6] },
  { style: 2, name: 'The Bat Roosts', wall: [0.42, 0.33, 0.25], floor: [0.4, 0.31, 0.22], sky: [0.035, 0.03, 0.035], ground: [0.02, 0.015, 0.012], torch: [1.0, 0.5, 0.2], accent: [0.8, 0.3, 0.3] },
  { style: 3, name: 'Chamber of the Nile', wall: [0.45, 0.47, 0.45], floor: [0.36, 0.4, 0.4], sky: [0.03, 0.05, 0.06], ground: [0.01, 0.02, 0.025], torch: [0.6, 0.8, 1.0], accent: [0.3, 0.7, 1.0] },
  { style: 4, name: 'The Burning Sanctum', wall: [0.55, 0.36, 0.24], floor: [0.5, 0.3, 0.2], sky: [0.06, 0.03, 0.02], ground: [0.03, 0.012, 0.008], torch: [1.0, 0.42, 0.15], accent: [1.0, 0.35, 0.1] },
  { style: 5, name: 'The Gilded Ascent', wall: [0.66, 0.54, 0.34], floor: [0.6, 0.5, 0.32], sky: [0.05, 0.045, 0.03], ground: [0.025, 0.02, 0.012], torch: [1.0, 0.75, 0.35], accent: [1.0, 0.8, 0.3] },
  { style: 6, name: "The Pharaoh's Tomb", wall: [0.2, 0.2, 0.26], floor: [0.14, 0.13, 0.17], sky: [0.03, 0.03, 0.05], ground: [0.01, 0.01, 0.02], torch: [0.45, 1.0, 0.7], accent: [0.3, 1.0, 0.6] },
];
