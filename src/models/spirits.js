// Elemental spirits (fire, water, sand, storm) and the generic orb
// projectile. Spirits are a small dark core wrapped in additive glow parts
// that swirl with anim.t; attack = flare up (bigger, brighter).

import { ModelDef, beam, tube, ellipsoid, polyline, helixRibbon, zigzagRing, hash, xf } from './rig.js';
import { ORB_MATS } from './mats.js';

const W = [1, 1, 1];
const DIM = [0.28, 0.28, 0.28];
const H = 1.1; // core hover height

/** Shared core: dark sphere, glowing eyes, soft aura sphere. */
function spiritBase(name, glowMat, coreMat = 'basalt') {
  const m = new ModelDef(name, { radius: 0.5, height: 1.8 });
  const core = m.part('core', [0, H, 0]);
  ellipsoid(core.g(coreMat), [0, H, 0], [0.17, 0.17, 0.17], W, null, 5, 8);
  for (const s of [1, -1]) ellipsoid(core.g(glowMat), [0.06 * s, H + 0.02, 0.15], [0.035, 0.025, 0.025], W, null, 3, 5);
  const aura = m.part('aura', [0, H, 0], 'core');
  ellipsoid(aura.g(glowMat), [0, H, 0], [0.34, 0.34, 0.34], DIM, null, 5, 8);
  return m;
}

/** Hover bob, hurt jitter, flare glow — shared by all spirits. Returns flare 0..1. */
function spiritCommon(A, P, bob = true) {
  // Charge up while attack rises (gameplay: windup 0..1, then back to 0).
  const t = A.t, fl = A.attack > 0 ? Math.sin(Math.min(A.attack, 1) * Math.PI * 0.5) : 0;
  if (bob) P.move('root', 0, Math.sin(t * 2.2) * 0.09 + 0.1 * fl, 0);
  if (A.hurt > 0) P.move('core', Math.sin(t * 80) * 0.05 * A.hurt, 0, 0);
  P.scale('aura', 1 + 0.08 * Math.sin(t * 7) + 0.5 * fl);
  if (fl > 0.01) P.boost = 1 + 2 * fl;
  return fl;
}

// ------------------------------------------------------------------- fire
const TONGUES = ['tongue0', 'tongue1', 'tongue2', 'tongue3', 'tongue4', 'tongue5', 'tongue6'];
export function buildSpiritFire() {
  const m = spiritBase('spirit_fire', 'spiritFire');
  m.part('swirl', [0, H, 0], 'core');
  TONGUES.forEach((name, k) => {
    const a = (k / TONGUES.length) * Math.PI * 2;
    const base = [Math.sin(a) * 0.1, H - 0.12, Math.cos(a) * 0.1];
    const tg = m.part(name, base, 'swirl').g('spiritFire');
    const M = xf(base[0], base[1], base[2], 0.5 + hash(k) * 0.3, a, 0);
    tg.cylinder(0, 0, 0, 0.1, 0, 0.5 + hash(k + 9) * 0.2, [0.6, 0.6, 0.6], M, 5, false);
    tg.cylinder(0, 0.02, 0, 0.055, 0, 0.34, W, M, 4, false);
  });
  const crown = m.part('crown', [0, H, 0], 'core').g('spiritFire');
  crown.cylinder(0, H + 0.05, 0, 0.15, 0, 0.7, [0.7, 0.7, 0.7], null, 6, false);
  crown.cylinder(0, H + 0.05, 0, 0.08, 0, 0.45, W, null, 5, false);
  const tail = m.part('tail', [0, H, 0], 'core').g('spiritFire');
  tail.cylinder(0, H - 0.8, 0, 0, 0.13, 0.7, [0.5, 0.5, 0.5], null, 6, false);

  m.pose((A, P) => {
    const t = A.t, fl = spiritCommon(A, P);
    P.rot('swirl', 0, t * 1.8, 0).scale('swirl', 1 + 0.4 * fl);
    for (let k = 0; k < TONGUES.length; k++) P.scale(TONGUES[k], 1, 1 + 0.35 * Math.sin(t * 9 + k * 1.9) + 0.6 * fl, 1);
    P.rot('crown', 0, -t * 2.5, 0).scale('crown', 1 + 0.2 * fl, 1 + 0.25 * Math.sin(t * 11) + 0.7 * fl, 1 + 0.2 * fl);
    P.rot('tail', 0.15 * Math.sin(t * 3), 0, 0.15 * Math.cos(t * 2.6));
  });
  return m;
}

// ------------------------------------------------------------------ water
export function buildSpiritWater() {
  const m = spiritBase('spirit_water', 'spiritWater');
  const ring = m.part('ring', [0, H, 0], 'core').g('spiritWater');
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2;
    ellipsoid(ring, [Math.cos(a) * 0.42, H + Math.sin(k * 2.1) * 0.06, Math.sin(a) * 0.42], [0.055, 0.085, 0.055], k % 2 ? W : [0.7, 0.7, 0.7], null, 3, 5);
  }
  // Breaking-wave crest curling over the core.
  const crest = m.part('crest', [0, H, 0], 'core').g('spiritWater');
  polyline(crest, [[-0.32, H + 0.08, 0], [-0.17, H + 0.3, 0], [0.04, H + 0.4, 0], [0.2, H + 0.33, 0], [0.26, H + 0.18, 0], [0.15, H + 0.12, 0]].map((p) => [p[0], p[1], p[2] - 0.05]),
    [0.14, 0.13, 0.11, 0.09, 0.07], 0.09, W, [0, 0, 1], 0.02);
  const tail = m.part('tail', [0, H, 0], 'core').g('spiritWater');
  tail.cylinder(0, H - 0.75, 0, 0, 0.14, 0.65, [0.5, 0.5, 0.5], null, 6, false);
  const ripple = m.part('ripple', [0, H - 0.4, 0], 'core').g('spiritWater');
  ripple.cylinder(0, H - 0.42, 0, 0.3, 0.32, 0.04, [0.6, 0.6, 0.6], null, 12, false);

  m.pose((A, P) => {
    const t = A.t, fl = spiritCommon(A, P);
    P.rot('ring', 0.25 * Math.sin(t * 1.3), t * 2.2, 0.2 * Math.cos(t * 1.1)).scale('ring', 1 + 0.6 * fl);
    P.rot('crest', 0, -t * 1.2, 0).move('crest', 0, Math.sin(t * 3) * 0.05, 0).scale('crest', 1 + 0.5 * fl);
    const r = (t * 0.8) % 1;
    P.scale('ripple', 1 + r * 1.2, 1, 1 + r * 1.2);
  });
  return m;
}

// ------------------------------------------------------------------- sand
export function buildSpiritSand() {
  const m = spiritBase('spirit_sand', 'spiritSand', 'darkStone');
  // Stone mask on the core front.
  const core = m.get('core');
  core.g('sandstoneWall').box(0, H + 0.01, 0.13, 0.22, 0.26, 0.08, W);
  for (const s of [1, -1]) core.g('spiritSand').box(0.055 * s, H + 0.04, 0.175, 0.05, 0.03, 0.02, W);
  // Spinning funnel: spiral ribbons (a plain cone would look still when spun).
  const fA = m.part('funnelA').g('spiritSand');
  const fB = m.part('funnelB').g('spiritSand');
  for (let k = 0; k < 3; k++) {
    helixRibbon(fA, 0.05, H + 0.25, 0.06, 0.48, (k / 3) * Math.PI * 2, 0.9, 0.9, 10, [0.55, 0.55, 0.55]);
    helixRibbon(fB, 0.05, H + 0.05, 0.03, 0.3, (k / 3) * Math.PI * 2 + 1, -0.7, 0.7, 8, [0.85, 0.85, 0.85]);
  }
  const debris = m.part('debris');
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2, r = 0.45 + hash(k) * 0.15, y = 0.3 + hash(k + 3) * 1.0;
    debris.g(k % 2 ? 'darkStone' : 'sand').box(0, 0, 0, 0.07, 0.06, 0.08, W, xf(Math.cos(a) * r, y, Math.sin(a) * r, hash(k) * 3, hash(k + 1) * 3, 0));
  }

  m.pose((A, P) => {
    const t = A.t;
    P.move('core', 0, Math.sin(t * 2.2) * 0.07, 0);
    const fl = spiritCommon(A, P, false);
    P.rot('funnelA', 0, t * 5, 0).scale('funnelA', 1 + 0.5 * fl, 1 + 0.1 * fl, 1 + 0.5 * fl);
    P.rot('funnelB', 0, -t * 3.5, 0).scale('funnelB', 1 + 0.4 * fl, 1, 1 + 0.4 * fl);
    P.rot('debris', 0, t * 3, 0).scale('debris', 1 + 0.6 * fl, 1, 1 + 0.6 * fl);
  });
  return m;
}

// ------------------------------------------------------------------ storm
const SPIKES = ['spike0', 'spike1', 'spike2', 'spike3', 'spike4', 'spike5', 'spike6', 'spike7', 'spike8'];
export function buildSpiritStorm() {
  const m = spiritBase('spirit_storm', 'spiritStorm');
  // Dark thundercloud puffs on top.
  const cloud = m.get('core').g('darkStone');
  ellipsoid(cloud, [0, H + 0.3, -0.02], [0.2, 0.1, 0.16], W, null, 4, 7);
  ellipsoid(cloud, [0.15, H + 0.25, 0.02], [0.13, 0.08, 0.12], W, null, 4, 6);
  ellipsoid(cloud, [-0.14, H + 0.26, 0.0], [0.12, 0.08, 0.11], W, null, 4, 6);
  m.part('spin', [0, H, 0], 'core');
  SPIKES.forEach((name, k) => {
    // Jagged lightning spike: zig-zag from the core outward.
    const a = (k / SPIKES.length) * Math.PI * 2 + hash(k) * 0.5, el = (hash(k + 5) - 0.4) * 1.4;
    const d = [Math.cos(a) * Math.cos(el), Math.sin(el), Math.sin(a) * Math.cos(el)];
    const p = [-d[2], 0, d[0]];
    const pt = (r, side) => [d[0] * r + p[0] * side, H + d[1] * r, d[2] * r + p[2] * side];
    const g = m.part(name, [0, H, 0], 'spin').g('spiritStorm');
    polyline(g, [pt(0.12, 0), pt(0.32, 0.07), pt(0.46, -0.06), pt(0.68, 0.02)], [0.05, 0.04, 0.03], 0.04, W, [0, 1, 0], 0.015);
  });
  zigzagRing(m.part('ringA', [0, H, 0], 'core').g('spiritStorm'), 0.42, H, 14, 0.06, 0.03, W);
  zigzagRing(m.part('ringB', [0, H, 0], 'core').g('spiritStorm'), 0.36, 0, 12, 0.05, 0.025, [0.7, 0.7, 0.7], xf(0, H, 0, 0.9, 0, 0.3));
  const tail = m.part('tail', [0, H, 0], 'core').g('spiritStorm');
  tail.cylinder(0, H - 0.7, 0, 0, 0.1, 0.6, [0.4, 0.4, 0.4], null, 5, false);

  m.pose((A, P) => {
    const t = A.t, fl = spiritCommon(A, P), tick = Math.floor(t * 12);
    P.rot('spin', 0, t * 1.4, 0);
    for (let k = 0; k < SPIKES.length; k++) {
      if (hash(tick * 13 + k) < 0.3 - 0.3 * fl) P.hide(SPIKES[k]);
      else P.scale(SPIKES[k], 0.75 + 0.5 * hash(tick * 7 + k) + 0.6 * fl);
    }
    P.rot('ringA', 0, t * 3, 0).scale('ringA', 1 + 0.4 * fl);
    P.rot('ringB', 0, -t * 2.4, 0).scale('ringB', 1 + 0.4 * fl);
  });
  return m;
}

// -------------------------------------------------------------------- orb
// Projectile, origin at its centre (gameplay sets flight height). Travels
// along +Z (a short tail trails toward -Z). anim.state picks the colour:
// 'fire' | 'water' | 'sand' | 'storm' | 'curse' (default 'fire').
export function buildOrb() {
  const m = new ModelDef('orb', { radius: 0.25, height: 0.5 });
  const core = m.part('core').g('spiritFire');
  ellipsoid(core, [0, 0, 0], [0.13, 0.13, 0.13], W, null, 5, 8);
  ellipsoid(core, [0, 0, 0], [0.25, 0.25, 0.25], [0.4, 0.4, 0.4], null, 5, 8);
  tube(core, [0, 0, -0.05], [0, 0, -0.45], 0.12, 0, [0.5, 0.5, 0.5], 6, false);
  const spark = m.part('spark').g('spiritFire');
  beam(spark, [-0.22, 0, 0], [0.22, 0, 0], 0.03, 0.03, W);
  beam(spark, [0, -0.22, 0], [0, 0.22, 0], 0.03, 0.03, W, [0, 0, 1]);

  m.pose((A, P) => {
    const t = A.t;
    P.material = ORB_MATS[A.state] || ORB_MATS.fire;
    P.scale('core', 1 + 0.1 * Math.sin(t * 17));
    P.rot('spark', 0, 0, t * 8).scale('spark', 0.8 + 0.3 * Math.sin(t * 23));
  });
  return m;
}
