// The rulers of each pyramid. Every pyramid is the tomb of a different
// pharaoh from Egyptian history, with its own look, fighting style, interior
// palette and floor names. Pyramid 7 starts the list again (stats keep
// scaling with the pyramid number; see setPyramid in state.js).
//
//   look:  how the boss model is dressed (models/undead.js buildPharaoh)
//   mods:  this pharaoh's twist on the shared boss fight (boss.js)
//   palette / floors: the pyramid's interior (null = the original themes)

import { THEMES } from '../core/materials.js';

export const PHARAOHS = [
  {
    key: 'khufu', name: 'Khufu', epithet: 'Builder of the Great Pyramid', dynasty: '4th Dynasty, c. 2589–2566 BC',
    site: 'the Great Pyramid of Giza',
    look: { crown: 'pschent', face: 'skin', robe: [0.24, 0.13, 0.1], stripe: 'obsidian', glow: [1.0, 2.0, 3.4] },
    particle: [0.7, 1.6, 3.2],
    mods: { shockRings: 2 },
    twist: 'Every slam sends out two shockwaves.',
    palette: null, // the original Giza interior
    floors: null,
  },
  {
    key: 'djoser', name: 'Djoser', epithet: 'Lord of the Step Pyramid', dynasty: '3rd Dynasty, c. 2670 BC',
    site: 'the Step Pyramid of Saqqara',
    look: { crown: 'hedjet', face: 'skin', robe: [0.82, 0.8, 0.72], stripe: 'turquoise', glow: [0.35, 2.8, 2.4] },
    particle: [0.4, 2.6, 2.2],
    mods: { summonExtra: 1 },
    twist: 'Raises more servants each time he summons.',
    palette: { wall: [0.7, 0.68, 0.62], floor: [0.64, 0.62, 0.56], sky: [0.035, 0.05, 0.05], torch: [1.0, 0.7, 0.42], accent: [0.25, 0.95, 0.85] },
    floors: ['The Faience Corridors', "Imhotep's Workshops", 'The Shaft of Six Steps', 'Galleries of the Jubilee', 'The Heb-Sed Court', 'The Granite Vault Stair', "Djoser's Burial Vault"],
  },
  {
    key: 'hatshepsut', name: 'Hatshepsut', epithet: 'Foremost of Noble Ladies', dynasty: '18th Dynasty, c. 1479–1458 BC',
    site: 'the terraces of Djeser-Djeseru',
    look: { crown: 'nemes', face: 'skin', robe: [0.32, 0.08, 0.2], stripe: 'amethyst', glow: [2.8, 0.6, 2.0] },
    particle: [2.6, 0.6, 1.8],
    mods: { cdMul: 0.85, speedMul: 1.15 },
    twist: 'Moves and strikes faster than any other.',
    palette: { wall: [0.66, 0.42, 0.4], floor: [0.58, 0.4, 0.38], sky: [0.05, 0.03, 0.04], torch: [1.0, 0.58, 0.4], accent: [1.0, 0.42, 0.72] },
    floors: ['The Myrrh Terraces', 'Hall of the Punt Expedition', 'The Hathor Shrine', 'Colonnade of Osiris', "Senenmut's Hidden Chamber", 'The Obelisk Quarry', "Hatshepsut's Sealed Tomb"],
  },
  {
    key: 'akhenaten', name: 'Akhenaten', epithet: 'Servant of the Aten', dynasty: '18th Dynasty, c. 1353–1336 BC',
    site: 'the lost city of Amarna',
    look: { crown: 'aten', face: 'skin', robe: [0.78, 0.72, 0.56], stripe: 'linen', glow: [3.2, 2.4, 0.6] },
    particle: [3.0, 2.2, 0.6],
    mods: { orbMul: 1.5 },
    twist: 'Fires half again as many sun orbs.',
    palette: { wall: [0.76, 0.66, 0.44], floor: [0.7, 0.6, 0.4], sky: [0.06, 0.05, 0.03], torch: [1.0, 0.85, 0.5], accent: [1.0, 0.85, 0.3] },
    floors: ['The Sunlit Gate of Akhetaten', 'Hall of the Aten Rays', 'The Painted Palace', "Workshops of Thutmose the Sculptor", 'The Royal Wadi', 'The Great Aten Temple', "Akhenaten's Forgotten Tomb"],
  },
  {
    key: 'tutankhamun', name: 'Tutankhamun', epithet: 'The Golden Boy King', dynasty: '18th Dynasty, c. 1332–1323 BC',
    site: 'the Valley of the Kings',
    look: { crown: 'nemes', face: 'gold', robe: [0.16, 0.12, 0.2], stripe: 'lapis', glow: null }, // the classic look
    particle: [0.6, 2.8, 1.4],
    mods: { rain: 2 },
    twist: 'Calls down a heavier curse rain.',
    palette: { wall: [0.72, 0.56, 0.3], floor: [0.62, 0.5, 0.3], sky: [0.04, 0.04, 0.06], torch: [1.0, 0.65, 0.3], accent: [0.35, 0.55, 1.0] },
    floors: ['The Antechamber of Treasures', 'Hall of the Golden Shrines', 'The Annexe of Chariots', 'The Treasury of Anubis', 'Corridor of the Broken Seals', 'The Shrine of Gold', "Tutankhamun's Burial Chamber"],
  },
  {
    key: 'ramesses', name: 'Ramesses II', epithet: 'The Great Ancestor', dynasty: '19th Dynasty, c. 1279–1213 BC',
    site: 'the temples of Abu Simbel',
    look: { crown: 'khepresh', face: 'skin', robe: [0.42, 0.06, 0.06], stripe: 'carnelian', glow: [3.2, 1.2, 0.3] },
    particle: [3.0, 1.1, 0.3],
    mods: { hpMul: 1.25, slamMul: 1.25 },
    twist: 'More health and wider slams.',
    palette: { wall: [0.6, 0.34, 0.24], floor: [0.54, 0.32, 0.22], sky: [0.06, 0.03, 0.02], torch: [1.0, 0.5, 0.2], accent: [1.0, 0.5, 0.15] },
    floors: ['The Gate of the Colossi', 'Hall of Kadesh', 'The Hypostyle of Pillars', 'Chamber of Nefertari', 'The Ramesseum Stores', 'The Sun-Aligned Sanctuary', "Ramesses' Eternal Tomb"],
  },
];

export const pharaohIndex = (pyramid) => ((Math.max(1, pyramid | 0) - 1) % PHARAOHS.length);
export const pharaohFor = (pyramid) => PHARAOHS[pharaohIndex(pyramid)];
export const pharaohByKey = (key) => PHARAOHS.find((p) => p.key === key) || PHARAOHS[0];

// ---------------- interior themes ----------------
const mix = (a, b, k) => a.map((v, i) => v * (1 - k) + b[i] * k);
const lum = (c) => c[0] * 0.3 + c[1] * 0.55 + c[2] * 0.15;
const themeCache = new Map();

/**
 * The colour theme for one floor of one pyramid. Theme objects are cached and
 * stable (the level mesh caches its materials per theme object).
 */
export function pyramidTheme(pyramid, floorIndex) {
  const ph = pharaohFor(pyramid);
  const i = Math.min(Math.max(0, floorIndex | 0), THEMES.length - 1);
  const base = THEMES[i];
  if (!ph.palette) return base;
  const key = ph.key + ':' + i;
  let t = themeCache.get(key);
  if (t) return t;
  const P = ph.palette;
  // keep each floor's relative brightness (the tomb stays dark) but take the pharaoh's colours
  const dim = Math.min(1.05, lum(base.wall) / lum(THEMES[0].wall));
  const tomb = i === THEMES.length - 1;
  t = {
    style: base.style,
    name: ph.floors[i],
    wall: mix(base.wall, P.wall.map((c) => c * dim), 0.75),
    floor: mix(base.floor, P.floor.map((c) => c * dim), 0.75),
    sky: mix(base.sky, P.sky, 0.7),
    ground: mix(base.ground, P.sky.map((c) => c * 0.5), 0.7),
    torch: tomb ? mix(base.torch, P.torch, 0.4) : P.torch.slice(),
    accent: mix(base.accent, P.accent, tomb ? 0.55 : 0.8),
  };
  themeCache.set(key, t);
  return t;
}
