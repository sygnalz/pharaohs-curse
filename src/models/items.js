// Props and pickups: scarab key, sealed door, arrow, canopic jar, oil flask,
// treasure pile, breakable pot, heart (health) charm.

import { GeomBuilder } from '../core/geom.js';
import { ModelDef, beam, tube, ellipsoid, membrane, polytube, hash, xf } from './rig.js';

const W = [1, 1, 1];

// -------------------------------------------------------------------- key
export function buildKey() {
  const m = new ModelDef('key', { radius: 0.35, height: 1.4 });
  const spin = m.part('spin', [0, 0.8, 0]);
  const g = spin.g('gold');
  // Bow: winged scarab (Khepri) pushing a ruby sun.
  ellipsoid(g, [0, 1.06, 0], [0.13, 0.16, 0.06], W, null, 5, 8);
  ellipsoid(g, [0, 1.25, 0], [0.07, 0.05, 0.045], W, null, 4, 6);
  spin.g('lapis').box(0, 1.06, 0.058, 0.012, 0.26, 0.012, W);
  ellipsoid(spin.g('ruby'), [0, 1.35, 0], [0.06, 0.06, 0.04], W, null, 4, 6);
  for (const s of [1, -1]) {
    beam(g, [0.08 * s, 1.1, 0], [0.32 * s, 1.18, 0], 0.13, 0.03, W, [0, 0, 1]);
    spin.g('lapis').box(0.3 * s, 1.18, 0, 0.05, 0.11, 0.035, W, xf(0, 0, 0, 0, 0, 0.3 * s));
    beam(g, [0.1 * s, 0.98, 0], [0.16 * s, 0.9, 0], 0.025, 0.025, W, [0, 0, 1]);
  }
  // Shaft and bit.
  tube(g, [0, 0.45, 0], [0, 0.92, 0], 0.035, 0.035, W, 6);
  tube(g, [0, 0.86, 0], [0, 0.92, 0], 0.055, 0.055, W, 8);
  g.box(0.065, 0.5, 0, 0.09, 0.06, 0.04, W);
  g.box(0.055, 0.62, 0, 0.07, 0.05, 0.04, W);
  // Halo (bobs with the key) and ground glow (stays put).
  ellipsoid(m.part('halo', [0, 1.0, 0]).g('keyGlow'), [0, 1.0, 0], [0.36, 0.36, 0.36], [0.1, 0.1, 0.1], null, 5, 8);
  m.part('pool').g('keyGlow').disc(0, 0.03, 0, 0.55, [0, 1, 0], [0.25, 0.25, 0.25], null, 12);

  m.pose((A, P) => {
    const t = A.t, bob = Math.sin(t * 2.2) * 0.1;
    P.move('spin', 0, bob, 0).rot('spin', 0, t * 1.6, 0);
    P.move('halo', 0, bob, 0).scale('halo', 1 + 0.08 * Math.sin(t * 3));
    P.scale('pool', 1 + 0.06 * Math.sin(t * 3 + 1), 1, 1 + 0.06 * Math.sin(t * 3 + 1));
  });
  return m;
}

// ------------------------------------------------------------------- door
// 2 wide (x −1..1), 3 tall, 0.5 deep (z −0.25..0.25); origin bottom centre.
// Decorated identically on both faces. anim.state 'opening' + anim.attack
// 0..1 = sinking into the floor; state 'open' draws nothing.
const CARVE = [0.55, 0.5, 0.45];
const FRAME = [0.8, 0.76, 0.7];

function glyph(g, kind, x, y, z) {
  const d = 0.03;
  if (kind === 0) { // ankh
    g.box(x, y - 0.05, z, 0.05, 0.18, d, CARVE);
    g.box(x, y + 0.05, z, 0.16, 0.04, d, CARVE);
    g.box(x - 0.04, y + 0.11, z, 0.03, 0.08, d, CARVE);
    g.box(x + 0.04, y + 0.11, z, 0.03, 0.08, d, CARVE);
    g.box(x, y + 0.155, z, 0.1, 0.03, d, CARVE);
  } else if (kind === 1) { // eye of Horus
    g.box(x, y + 0.03, z, 0.2, 0.035, d, CARVE);
    g.box(x, y - 0.01, z, 0.07, 0.06, d, CARVE);
    g.box(x + 0.02, y - 0.08, z, 0.03, 0.08, d, CARVE);
    g.box(x - 0.06, y - 0.06, z, 0.07, 0.03, d, CARVE);
  } else { // water ripples
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
      g.box(x - 0.07 + c * 0.07, y - 0.07 + r * 0.07 + (c % 2) * 0.02, z, 0.06, 0.025, d, CARVE);
    }
  }
}

export function buildDoor() {
  const m = new ModelDef('door', { radius: 1.0, height: 3.0 });
  const slab = m.part('slab');
  const sg = slab.g('doorStone');
  sg.box(0, 1.5, 0, 2, 3, 0.5, W);

  // One face of decoration in temporary builders, then merged front and
  // mirrored back (rotated 180° about Y).
  const face = { doorStone: new GeomBuilder(), gold: new GeomBuilder(), lapis: new GeomBuilder() };
  const fs = face.doorStone, fgold = face.gold, flap = face.lapis;
  const zf = 0.27;
  fs.box(-0.92, 1.5, zf, 0.16, 3, 0.04, FRAME);
  fs.box(0.92, 1.5, zf, 0.16, 3, 0.04, FRAME);
  fs.box(0, 2.92, zf, 1.68, 0.16, 0.04, FRAME);
  fs.box(0, 0.08, zf, 1.68, 0.16, 0.04, FRAME);
  fs.box(0, 2.74, zf - 0.005, 1.68, 0.03, 0.03, CARVE);
  flap.box(0, 2.62, 0.262, 1.5, 0.07, 0.03, W);
  fgold.box(0, 2.53, 0.262, 1.5, 0.03, 0.03, W);
  for (let r = 0; r < 6; r++) {
    for (const x of [-0.6, 0.6]) glyph(fs, Math.floor(hash(r * 3 + x * 7) * 3), x, 0.45 + r * 0.35, 0.258);
  }
  // Gold scarab seal on a lapis ring.
  const Rx = (z) => xf(0, 1.7, z, Math.PI / 2, 0, 0); // cylinder axis Y -> +Z
  flap.cylinder(0, 0, 0, 0.44, 0.44, 0.03, W, Rx(0.25), 14);
  fgold.cylinder(0, 0, 0, 0.36, 0.36, 0.06, W, Rx(0.25), 14);
  ellipsoid(fgold, [0, 1.68, 0.32], [0.12, 0.15, 0.045], W, null, 4, 8);
  ellipsoid(fgold, [0, 1.86, 0.315], [0.06, 0.04, 0.03], W, null, 3, 6);
  flap.box(0, 1.68, 0.362, 0.012, 0.22, 0.012, W);
  for (const s of [1, -1]) {
    beam(fgold, [0.08 * s, 1.72, 0.32], [0.3 * s, 1.8, 0.32], 0.12, 0.03, W, [0, 0, 1]);
    beam(fgold, [0.09 * s, 1.6, 0.32], [0.22 * s, 1.5, 0.32], 0.03, 0.03, W, [0, 0, 1]);
  }
  const back = xf(0, 0, 0, 0, Math.PI, 0);
  for (const [name, g] of Object.entries(face)) {
    slab.g(name).merge(g).merge(g, back);
  }

  // Glow that flares around the seal while the door sinks.
  const glow = m.part('sealGlow', [0, 1.7, 0], 'slab').g('keyGlow');
  for (const z of [0.38, -0.38]) glow.cylinder(0, 0, 0, 0.55, 0.55, 0.02, [0.6, 0.6, 0.6], xf(0, 1.7, z, Math.PI / 2, 0, 0), 14);

  // Gameplay sinks the door itself (world matrix) and passes the opening
  // progress 0..1 in anim.t (anim.attack also accepted); the model only adds
  // the flaring seal glow.
  m.pose((A, P) => {
    if (A.state === 'open') { P.skip = true; return; }
    if (A.state !== 'opening') { P.hide('sealGlow'); return; }
    const p = Math.min(1, Math.max(0, A.attack > 0 ? A.attack : A.t));
    P.scale('sealGlow', 1 + p * 0.8 + 0.05 * Math.sin(p * 120)).glowPart('sealGlow', 1.5 * (1 - p));
  });
  return m;
}

// ------------------------------------------------------------------ arrow
// Origin at the centre of the shaft, flies along +Z.
export function buildArrow() {
  const m = new ModelDef('arrow', { radius: 0.1, height: 0.1 });
  const b = m.part('body');
  beam(b.g('wood'), [0, 0, -0.35], [0, 0, 0.26], 0.025, 0.025, W);
  b.g('bronze').pyramid(0, 0, 0, 0.07, 0.15, W, xf(0, 0, 0.25, Math.PI / 2));
  const red = [0.8, 0.3, 0.25];
  membrane(b.g('cloth'), [[0, 0, -0.2], [0, 0.06, -0.28], [0, 0.06, -0.37], [0, 0, -0.34]], red);
  membrane(b.g('cloth'), [[0, 0, -0.2], [0, -0.06, -0.28], [0, -0.06, -0.37], [0, 0, -0.34]], red);
  membrane(b.g('cloth'), [[0, 0, -0.2], [0.06, 0, -0.28], [0.06, 0, -0.37], [0, 0, -0.34]], [0.9, 0.85, 0.75]);
  membrane(b.g('cloth'), [[0, 0, -0.2], [-0.06, 0, -0.28], [-0.06, 0, -0.37], [0, 0, -0.34]], [0.9, 0.85, 0.75]);
  return m;
}

// -------------------------------------------------------------------- jar
// Canopic jar (health): alabaster body, painted bands, jackal-head lid.
export function buildJar() {
  const m = new ModelDef('jar', { radius: 0.24, height: 0.66 });
  const b = m.part('body');
  const al = b.g('alabaster');
  al.cylinder(0, 0, 0, 0.14, 0.2, 0.1, W, null, 10);
  al.cylinder(0, 0.1, 0, 0.2, 0.22, 0.2, W, null, 10, false);
  al.cylinder(0, 0.3, 0, 0.22, 0.15, 0.1, W, null, 10, false);
  al.cylinder(0, 0.4, 0, 0.15, 0.15, 0.03, W, null, 10);
  b.g('lapis').cylinder(0, 0.19, 0, 0.224, 0.224, 0.03, W, null, 10, false);
  b.g('gold').cylinder(0, 0.255, 0, 0.226, 0.226, 0.02, W, null, 10, false);
  for (let k = 0; k < 3; k++) b.g('lapis').box(0, 0.13 + k * 0.05, 0.214, 0.05, 0.03, 0.01, W);
  // Jackal head lid (Duamutef), painted black with gold details.
  al.cylinder(0, 0.43, 0, 0.16, 0.15, 0.04, W, null, 10);
  b.g('gold').cylinder(0, 0.46, 0, 0.12, 0.11, 0.03, W, null, 8);
  const bs = b.g('basalt');
  ellipsoid(bs, [0, 0.54, -0.01], [0.1, 0.09, 0.11], W, null, 4, 7);
  bs.box(0, 0.52, 0.1, 0.07, 0.06, 0.13, W);
  for (const s of [1, -1]) {
    bs.pyramid(0.05 * s, 0.59, -0.02, 0.05, 0.08, W);
    b.g('gold').box(0.035 * s, 0.56, 0.08, 0.03, 0.015, 0.02, W);
  }
  return m;
}

// -------------------------------------------------------------------- oil
// Small clay flask (torch oil).
export function buildOil() {
  const m = new ModelDef('oil', { radius: 0.17, height: 0.45 });
  const b = m.part('body');
  ellipsoid(b.g('clay'), [0, 0.14, 0], [0.14, 0.13, 0.14], W, null, 5, 8);
  b.g('clay').cylinder(0, 0.13, 0, 0.142, 0.142, 0.03, [0.55, 0.5, 0.45], null, 8, false);
  b.g('clay').cylinder(0, 0.24, 0, 0.05, 0.04, 0.12, W, null, 6, false);
  b.g('clay').cylinder(0, 0.35, 0, 0.06, 0.06, 0.03, W, null, 6);
  b.g('wood').cylinder(0, 0.37, 0, 0.035, 0.03, 0.06, W, null, 6);
  b.g('leather').cylinder(0, 0.29, 0, 0.055, 0.055, 0.025, W, null, 6, false);
  beam(b.g('leather'), [0.05, 0.3, 0], [0.13, 0.22, 0], 0.03, 0.015, W, [0, 0, 1]);
  return m;
}

// --------------------------------------------------------------- treasure
// Gold coin pile with a goblet and a couple of gems.
export function buildTreasure() {
  const m = new ModelDef('treasure', { radius: 0.35, height: 0.32 });
  const b = m.part('body');
  const g = b.g('gold');
  for (let k = 0; k < 16; k++) {
    const a = hash(k) * Math.PI * 2, r = Math.sqrt(hash(k + 20)) * 0.27;
    const y = 0.008 + (r < 0.12 ? 0.03 : 0) + hash(k + 40) * 0.01;
    g.cylinder(0, 0, 0, 0.055, 0.055, 0.014, W, xf(Math.cos(a) * r, y, Math.sin(a) * r, (hash(k + 60) - 0.5) * 0.6, 0, (hash(k + 80) - 0.5) * 0.6), 8);
  }
  ellipsoid(g, [0, 0.0, 0], [0.2, 0.05, 0.2], W, null, 3, 8); // the heap under the coins
  for (let k = 0; k < 5; k++) g.cylinder(-0.17 + hash(k) * 0.01, k * 0.016, 0.12, 0.055, 0.055, 0.014, W, null, 8);
  for (let k = 0; k < 3; k++) g.cylinder(0.19, k * 0.016, 0.1 + hash(k + 5) * 0.01, 0.055, 0.055, 0.014, W, null, 8);
  // Goblet.
  const gx = 0.06, gz = -0.1;
  g.cylinder(gx, 0, gz, 0.075, 0.06, 0.025, W, null, 8);
  g.cylinder(gx, 0.025, gz, 0.02, 0.02, 0.12, W, null, 6, false);
  g.cylinder(gx, 0.14, gz, 0.03, 0.085, 0.13, W, null, 10, false);
  g.cylinder(gx, 0.27, gz, 0.088, 0.088, 0.012, W, null, 10, false);
  b.g('lapis').box(gx, 0.2, gz + 0.065, 0.04, 0.04, 0.02, W);
  ellipsoid(b.g('ruby'), [-0.13, 0.05, -0.12], [0.045, 0.035, 0.045], W, null, 3, 6);
  b.g('lapis').box(0, 0, 0, 0.06, 0.05, 0.06, W, xf(0.14, 0.05, -0.02, 0.6, 0.5, 0.3));
  return m;
}

// -------------------------------------------------------------------- pot
// Breakable clay pot. anim.state 'v0' tall amphora with handles, 'v1' round
// squat jar, 'v2' narrow-necked vase (anything else = v0). Origin on the
// ground. anim.hurt makes it wobble (hit feedback before it breaks).
const POT_DARK = [0.42, 0.3, 0.24]; // dark painted lines (multiplies terracotta)
const POT_VOID = [0.08, 0.05, 0.04]; // the dark opening

/** Radius of a lathe profile [[r, y], ...] at height y. */
function profileR(prof, y) {
  for (let i = 0; i < prof.length - 1; i++) {
    const [r0, y0] = prof[i], [r1, y1] = prof[i + 1];
    if (y >= y0 && y <= y1) return r0 + (r1 - r0) * ((y - y0) / Math.max(1e-6, y1 - y0));
  }
  return prof[prof.length - 1][0];
}

/**
 * Turned pot from a profile of [radius, y] points, bottom to top.
 * darkBands / paintBands: [[y0, y1], ...] painted rings, drawn as slightly
 * oversized bands so they sit on the clay surface.
 */
function turnedPot(part, prof, darkBands, paintBands, seed) {
  const g = part.g('terracotta');
  for (let i = 0; i < prof.length - 1; i++) {
    const [r0, y0] = prof[i], [r1, y1] = prof[i + 1];
    const v = 0.9 + 0.2 * hash(seed + i); // weathered, uneven firing
    g.cylinder(0, y0, 0, r0, r1, y1 - y0, [v, v * 0.97, v * 0.95], null, 10, false);
  }
  g.disc(0, 0.002, 0, prof[0][0], [0, -1, 0], W, null, 10);
  const top = prof[prof.length - 1];
  g.disc(0, top[1] - 0.015, 0, top[0] * 0.92, [0, 1, 0], POT_VOID, null, 10);
  const ring = (gg, [ya, yb], col) => {
    const ra = profileR(prof, ya) * 1.015 + 0.002, rb = profileR(prof, yb) * 1.015 + 0.002;
    gg.cylinder(0, ya, 0, ra, rb, yb - ya, col, null, 10, false);
  };
  for (const b of darkBands) ring(g, b, POT_DARK);
  for (const b of paintBands) ring(part.g('potPaint'), b, W);
  return g;
}

export function buildPot() {
  const m = new ModelDef('pot', { radius: 0.32, height: 0.8 });

  // v0: tall amphora (0.88) with two loop handles from shoulder to neck.
  const v0 = m.part('v0');
  const g0 = turnedPot(v0, [[0.07, 0], [0.09, 0.02], [0.06, 0.05], [0.1, 0.1], [0.2, 0.25], [0.26, 0.42], [0.27, 0.5],
    [0.24, 0.6], [0.15, 0.68], [0.085, 0.73], [0.08, 0.82], [0.11, 0.85], [0.11, 0.88]],
  [[0.395, 0.41], [0.485, 0.5], [0.76, 0.78]], [[0.42, 0.47], [0.62, 0.645]], 1);
  for (const s of [1, -1]) polytube(g0, [[0.2 * s, 0.6, 0], [0.25 * s, 0.68, 0], [0.22 * s, 0.79, 0], [0.085 * s, 0.8, 0]], 0.022, W, 5);

  // v1: round squat jar (0.58) with a wide painted band.
  const v1 = m.part('v1');
  turnedPot(v1, [[0.16, 0], [0.24, 0.04], [0.3, 0.16], [0.31, 0.26], [0.28, 0.38], [0.22, 0.48], [0.17, 0.52], [0.19, 0.56], [0.19, 0.58]],
    [[0.2, 0.215], [0.335, 0.35], [0.5, 0.515]], [[0.23, 0.32]], 2);
  // Painted dark lozenges on the band.
  for (let k = 0; k < 8; k++) {
    const ang = (k / 8) * Math.PI * 2, r = 0.317;
    v1.g('terracotta').box(0, 0, 0, 0.035, 0.035, 0.01, POT_DARK, xf(Math.cos(ang) * r, 0.275, Math.sin(ang) * r, 0, -ang + Math.PI / 2, Math.PI / 4));
  }

  // v2: narrow-necked vase (0.82).
  const v2 = m.part('v2');
  turnedPot(v2, [[0.1, 0], [0.12, 0.02], [0.11, 0.05], [0.19, 0.15], [0.235, 0.3], [0.22, 0.42], [0.15, 0.52], [0.06, 0.58],
    [0.05, 0.7], [0.06, 0.76], [0.11, 0.8], [0.1, 0.82]],
  [[0.27, 0.29], [0.39, 0.405], [0.6, 0.615]], [[0.31, 0.37], [0.66, 0.69]], 3);

  m.pose((A, P) => {
    const v = A.state === 'v1' ? 'v1' : A.state === 'v2' ? 'v2' : 'v0';
    if (v !== 'v0') P.hide('v0');
    if (v !== 'v1') P.hide('v1');
    if (v !== 'v2') P.hide('v2');
    const h = A.hurt;
    if (h > 0) P.rot(v, Math.sin(A.t * 37) * 0.06 * h, 0, Math.sin(A.t * 45) * 0.1 * h);
  });
  return m;
}

// ------------------------------------------------------------------ heart
// Health charm dropped by pots: glowing red ankh with gold caps, floating
// and turning above the ground (origin on the ground; bob is built in).
export function buildHeart() {
  const m = new ModelDef('heart', { radius: 0.3, height: 1.0 });
  const C = 0.62; // float height of the charm's centre
  const charm = m.part('charm', [0, C, 0]);
  const rg = charm.g('heartGlow'), gg = charm.g('gold');
  const loop = [];
  for (let k = 0; k <= 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    loop.push([Math.sin(a) * 0.075, C + 0.115 - Math.cos(a) * 0.09, 0]);
  }
  polytube(rg, loop, 0.026, W, 6);
  rg.box(0, C, 0, 0.26, 0.055, 0.05, W); // crossbar
  rg.box(0, C - 0.11, 0, 0.055, 0.2, 0.05, W); // shaft
  rg.box(0, C - 0.2, 0, 0.1, 0.04, 0.05, W); // flared foot
  for (const s of [1, -1]) gg.box(0.14 * s, C, 0, 0.03, 0.075, 0.065, W);
  gg.box(0, C, 0, 0.075, 0.075, 0.065, W);
  gg.box(0, C - 0.225, 0, 0.12, 0.02, 0.065, W);
  const halo = m.part('halo', [0, C, 0]).g('heartHalo');
  ellipsoid(halo, [0, C, 0], [0.3, 0.3, 0.3], [0.05, 0.05, 0.05], null, 5, 8);
  ellipsoid(halo, [0, C, 0], [0.17, 0.19, 0.17], [0.09, 0.09, 0.09], null, 4, 6);
  m.part('pool').g('heartHalo').disc(0, 0.03, 0, 0.35, [0, 1, 0], [0.1, 0.1, 0.1], null, 12);

  m.pose((A, P) => {
    const t = A.t, bob = Math.sin(t * 2.6) * 0.07;
    P.move('charm', 0, bob, 0).rot('charm', 0, t * 1.4, 0);
    const pulse = 1 + 0.1 * Math.sin(t * 4);
    P.move('halo', 0, bob, 0).scale('halo', pulse);
    P.scale('pool', 1 - bob * 0.8, 1, 1 - bob * 0.8);
  });
  return m;
}
