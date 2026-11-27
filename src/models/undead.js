// Undead: the shambling mummy, the Pharaoh boss and the sarcophagus lid
// sleeping mummies burst out of.

import { MAT, pharaohGlow } from './mats.js';
import { ModelDef, beam, tube, ellipsoid, polytube, zigzagRing, hash, xf, seg, easeIn, easeOut, easeInOut, gait, stage3 } from './rig.js';

const W = [1, 1, 1];
const WRAP_LIGHT = [1, 0.97, 0.9];
const WRAP_MID = [0.82, 0.76, 0.64];
const WRAP_DARK = [0.58, 0.52, 0.42];
// Mummy-only shades. They all multiply the single 'bandage' material, so
// bone, rot and dark holes cost no extra draws: one draw per body part.
const STAIN = [0.5, 0.4, 0.27]; // old brown seepage
const ROT = [0.4, 0.42, 0.26]; // greenish rot
const FLESH = [0.2, 0.14, 0.1]; // dried flesh under torn wraps
const BONE = [1.12, 1.08, 0.96];
const VOID = [0.05, 0.04, 0.035]; // eye sockets and mouth: near black
const CLAW = [0.24, 0.19, 0.14];

/**
 * Stack of slightly tilted, slightly oversized slabs: reads as bandage wraps.
 * Alternating light/dark vertex colours give the darker wrap stripes;
 * `stain` (0..1) is the share of bands that are rotted / stained instead.
 */
function wrapStack(g, cx, y0, y1, cz, sx, sz, n, seed, tilt = 0.14, stain = 0) {
  const h = (y1 - y0) / n;
  for (let k = 0; k < n; k++) {
    const r1 = hash(seed + k * 3.1), r2 = hash(seed + k * 7.3), r3 = hash(seed + k * 1.7), r4 = hash(seed + k * 5.9);
    let shade = k % 2 ? (r3 > 0.5 ? WRAP_DARK : WRAP_MID) : r3 > 0.3 ? WRAP_LIGHT : WRAP_MID;
    if (r4 < stain) shade = r4 < stain * 0.45 ? ROT : STAIN;
    const M = xf(cx, y0 + h * (k + 0.5), cz, (r1 - 0.5) * tilt, 0, (r2 - 0.5) * tilt);
    g.box(0, 0, 0, sx * (0.96 + 0.1 * r2), h * 1.3, sz * (0.96 + 0.1 * r1), shade, M);
  }
}

/** Loose hanging bandage strip, built straight down from `at` (its pivot). */
function strip(g, at, len, w, col, fray) {
  const b = [at[0], at[1] - len, at[2]];
  beam(g, at, b, w, 0.012, col, [0, 0, 1], 0.006);
  if (fray) beam(g, b, [b[0] + 0.012, b[1] - 0.06, b[2]], w * 0.45, 0.01, WRAP_DARK, [0, 0, 1]);
}

// ------------------------------------------------------------------ mummy
// ~2.0 tall when hunched (player ~1.75): gaunt, long-limbed, limping.
// Built upright facing +Z; the pose bends it over.
const HIP = 1.02;
const NECK = [0, 1.62, 0];

// Loose strips: name, parent part, attach point, length, width, colour,
// two segments?  Parent index into the pitch sums used to keep them hanging.
const STRIPS = [
  ['stripForeL', 'foreL', [0.27, 1.02, -0.045], 0.3, 0.045, WRAP_MID, false, 3],
  ['stripForeR', 'foreR', [-0.27, 0.96, 0.03], 0.38, 0.045, STAIN, true, 4],
  ['stripArmL', 'armL', [0.295, 1.32, -0.03], 0.24, 0.04, WRAP_DARK, false, 1],
  ['stripArmR', 'armR', [-0.3, 1.38, 0.02], 0.22, 0.04, WRAP_MID, false, 2],
  ['stripWaistF', 'root', [0.1, 0.98, 0.12], 0.4, 0.06, WRAP_DARK, true, 0],
  ['stripWaistB', 'root', [-0.06, 1.0, -0.125], 0.52, 0.065, STAIN, true, 0],
  ['stripWaistS', 'root', [-0.17, 1.02, 0.02], 0.3, 0.05, ROT, false, 0],
  ['stripHeadB', 'head', [0.03, 2.0, -0.15], 0.36, 0.05, WRAP_MID, true, 5],
  ['stripHeadS', 'head', [-0.1, 1.9, -0.02], 0.2, 0.04, WRAP_DARK, false, 5],
];

// Pose values (all radians except rY/rZ in units). Arm pitch aP* is in
// *world* terms (0 = hanging straight down) so it reads the same however
// far the torso is bent; the pose subtracts the torso pitch.
const POSE_KEYS = ['tx', 'ty', 'tz', 'hx', 'hy', 'hz', 'jaw', 'aPL', 'aPR', 'aZL', 'aZR', 'fL', 'fR', 'cL', 'cR', 'lL', 'lR', 'sL', 'sR', 'rY', 'rZ'];
// Sleeping in the sarcophagus: stiff, upright, arms straight at the sides.
const SLEEP = { tx: 0.02, ty: 0, tz: 0, hx: 0.04, hy: 0, hz: 0, jaw: 0.04, aPL: 0, aPR: 0, aZL: 0.05, aZR: -0.05, fL: 0, fR: 0, cL: 0.15, cR: 0.15, lL: 0, lR: 0, sL: 0, sR: 0, rY: 0, rZ: 0 };
// Peak of the wake shriek: back arched, head thrown back, arms flung wide.
const SHRIEK = { tx: -0.28, ty: 0, tz: 0, hx: -1.0, hy: 0, hz: 0, jaw: 1.05, aPL: -1.9, aPR: -1.9, aZL: 1.25, aZR: -1.25, fL: -0.15, fR: -0.15, cL: -0.3, cR: -0.3, lL: -0.08, lR: 0.1, sL: 0.1, sR: 0.1, rY: 0.04, rZ: -0.04 };
// Dead: slumped on its knees, sinking.
const SLUMP = { tx: 1.1, ty: 0, tz: 0.15, hx: 0.55, hy: 0.2, hz: 0.3, jaw: 0.65, aPL: 0.1, aPR: 0.15, aZL: 0.15, aZR: -0.12, fL: 0, fR: 0, cL: 0.1, cR: 0.1, lL: -1.25, lR: -1.2, sL: 1.6, sR: 1.55, rY: -0.36, rZ: 0 };

export function buildMummy() {
  const m = new ModelDef('mummy', { radius: 0.45, height: 2.0 });

  // Legs: thigh + shin. The right leg is the bad one that drags.
  for (const s of [1, -1]) {
    const x = 0.11 * s, L = s > 0 ? 'L' : 'R';
    wrapStack(m.part('leg' + L, [x, HIP, 0]).g('bandage'), x, 0.54, HIP, 0, 0.15, 0.16, 4, 10 + s * 5, 0.18, 0.3);
    const sg = m.part('shin' + L, [x, 0.55, 0], 'leg' + L).g('bandage');
    wrapStack(sg, x, 0.1, 0.57, 0, 0.12, 0.13, 4, 20 + s * 5, 0.18, 0.35);
    sg.box(x, 0.045, 0.05, 0.13, 0.09, 0.27, WRAP_DARK); // foot
    for (let f = -1; f <= 1; f++) sg.box(x + f * 0.035, 0.03, 0.2, 0.03, 0.05, 0.06, CLAW); // bony toes
    if (s < 0) {
      // Torn shin: dried flesh with the bone showing through.
      sg.box(x, 0.32, 0.062, 0.1, 0.16, 0.02, FLESH);
      tube(sg, [x + 0.01, 0.2, 0.072], [x + 0.01, 0.44, 0.072], 0.018, 0.016, BONE, 5);
    }
  }

  // Torso: pelvis, wasted waist, narrow chest, bony shoulders.
  const tg = m.part('torso', [0, HIP, 0]).g('bandage');
  wrapStack(tg, 0, 0.94, 1.14, 0, 0.32, 0.22, 2, 40, 0.14, 0.4);
  wrapStack(tg, 0, 1.12, 1.32, 0, 0.23, 0.16, 3, 44, 0.2, 0.4);
  wrapStack(tg, 0, 1.3, 1.6, -0.01, 0.38, 0.22, 4, 48, 0.16, 0.3);
  tg.box(0, 1.6, -0.02, 0.5, 0.08, 0.2, WRAP_MID);
  for (const s of [1, -1]) ellipsoid(tg, [0.08 * s, 1.5, -0.115], [0.08, 0.09, 0.04], WRAP_DARK, null, 3, 5); // shoulder blades
  // Torn chest: dark cavity with ribs across it.
  tg.box(0.07, 1.42, 0.105, 0.17, 0.22, 0.03, FLESH);
  for (let k = 0; k < 4; k++) beam(tg, [-0.005, 1.34 + k * 0.055, 0.124], [0.16, 1.325 + k * 0.055, 0.114], 0.022, 0.018, BONE);
  // Spine knobs along the hunched back (the camera sees the back a lot).
  tg.box(0, 1.3, -0.075, 0.08, 0.26, 0.02, FLESH);
  for (let k = 0; k < 5; k++) tg.box(0, 1.2 + k * 0.06, -0.088, 0.045, 0.035, 0.03, BONE);
  tg.box(-0.1, 1.2, 0.04, 0.05, 0.1, 0.1, FLESH); // rotted hole at the waist

  // Head: long thin neck, narrow skull, heavy brow, sunken sockets, gaping mouth.
  const hg = m.part('head', NECK, 'torso').g('bandage');
  tube(hg, [0, 1.56, -0.01], [0, 1.8, 0.02], 0.05, 0.045, WRAP_DARK, 5);
  wrapStack(hg, 0, 1.86, 2.06, 0.02, 0.18, 0.23, 3, 70, 0.22, 0.35);
  ellipsoid(hg, [0, 2.04, -0.03], [0.095, 0.08, 0.14], WRAP_MID, null, 4, 6); // elongated crown
  ellipsoid(hg, [0, 1.95, -0.11], [0.08, 0.1, 0.08], STAIN, null, 4, 6); // back of the skull
  hg.box(0, 1.975, 0.13, 0.2, 0.035, 0.05, WRAP_DARK); // heavy brow
  for (const s of [1, -1]) {
    hg.box(0.048 * s, 1.925, 0.125, 0.07, 0.06, 0.04, VOID); // sunken sockets
    hg.box(0.075 * s, 1.81, 0.04, 0.04, 0.1, 0.18, s > 0 ? WRAP_DARK : STAIN); // gaunt cheeks
  }
  hg.box(0.07, 1.865, 0.125, 0.05, 0.04, 0.03, BONE); // cheekbone through a torn wrap
  hg.box(0, 1.815, 0.08, 0.12, 0.09, 0.1, VOID); // mouth cavity behind the jaw
  for (let k = -2; k <= 2; k++) hg.box(k * 0.022, 1.84, 0.128, 0.014, 0.032, 0.015, BONE); // upper teeth

  // Jaw hinges near the back so it drops open into a dark gape.
  const jg = m.part('jaw', [0, 1.84, 0], 'head').g('bandage');
  jg.box(0, 1.765, 0.07, 0.13, 0.05, 0.13, WRAP_DARK);
  jg.box(0, 1.792, 0.07, 0.1, 0.008, 0.1, VOID);
  jg.box(0, 1.745, 0.11, 0.06, 0.03, 0.06, STAIN); // pointed chin
  for (let k = -2; k <= 2; k++) jg.box(k * 0.022, 1.8, 0.125, 0.013, 0.028, 0.013, BONE);

  // Eyes (bright, blooming) / dim embers while asleep / faint head halo.
  for (const [name, mat] of [['eyes', 'mummyEye'], ['eyesDim', 'mummyEyeDim']]) {
    const eg = m.part(name, NECK, 'head').g(mat);
    for (const s of [1, -1]) eg.box(0.048 * s, 1.922, 0.146, 0.04, 0.026, 0.014, W);
  }
  const halo = m.part('halo', [0, 1.92, 0.06], 'head').g('mummyHalo');
  ellipsoid(halo, [0, 1.93, 0.05], [0.3, 0.27, 0.3], [0.035, 0.045, 0.035], null, 5, 8);
  for (const s of [1, -1]) ellipsoid(halo, [0.048 * s, 1.922, 0.16], [0.045, 0.03, 0.025], [0.35, 0.35, 0.35], null, 3, 5);

  // Long gaunt arms (upper / forearm+hand / clawed fingers), built hanging.
  for (const s of [1, -1]) {
    const L = s > 0 ? 'L' : 'R', x = 0.25 * s;
    wrapStack(m.part('arm' + L, [x, 1.57, 0], 'torso').g('bandage'), x, 1.17, 1.6, 0, 0.1, 0.11, 4, 90 + s * 9, 0.22, 0.3);
    const fg = m.part('fore' + L, [x, 1.18, 0], 'arm' + L).g('bandage');
    wrapStack(fg, x, 0.82, 1.19, 0, 0.085, 0.09, 4, 100 + s * 7, 0.22, 0.3);
    if (s > 0) {
      fg.box(x, 1.0, 0.047, 0.07, 0.14, 0.012, FLESH);
      tube(fg, [x + 0.012, 0.9, 0.054], [x + 0.012, 1.1, 0.054], 0.012, 0.012, BONE, 4);
    }
    fg.box(x, 0.75, 0.005, 0.085, 0.12, 0.045, WRAP_DARK); // long bony palm
    // Too-long fingers with hooked dark claws, on their own part so they curl.
    const cg = m.part('claw' + L, [x, 0.7, 0], 'fore' + L).g('bandage');
    for (let f = 0; f < 4; f++) {
      const fx = x + (f - 1.5) * 0.026, sp = (f - 1.5) * 0.025;
      const a = [fx, 0.71, 0.01], b = [fx + sp, 0.57, 0.035], c = [fx + sp * 1.6, 0.45, 0.03];
      beam(cg, a, b, 0.022, 0.02, WRAP_DARK, [0, 0, 1], 0.01);
      beam(cg, b, c, 0.018, 0.018, BONE, [0, 0, 1], 0.01);
      tube(cg, c, [fx + sp * 2, 0.36, 0.055], 0.012, 0.002, CLAW, 4);
    }
    const tb = [x - 0.06 * s, 0.6, 0.06];
    beam(cg, [x - 0.04 * s, 0.72, 0.02], tb, 0.022, 0.02, WRAP_DARK, [0, 0, 1], 0.01);
    tube(cg, tb, [x - 0.07 * s, 0.53, 0.08], 0.012, 0.002, CLAW, 4);
  }

  // Tattered loose strips (separate parts so they sway and flutter).
  for (const [name, parent, at, len, w, col, two] of STRIPS) {
    const l1 = two ? len * 0.55 : len;
    strip(m.part(name, at, parent).g('bandage'), at, l1, w, col, !two);
    if (two) {
      const at2 = [at[0], at[1] - l1, at[2]];
      strip(m.part(name + 'Tip', at2, name).g('bandage'), at2, len - l1, w * 0.85, col, true);
    }
  }

  const st = [0, 0, 0];
  const Q = {};
  for (const k of POSE_KEYS) Q[k] = 0;
  const sums = new Float32Array(6); // parent pitch: root, armL, armR, foreL, foreR, head
  const mixInto = (from, to, k) => { for (const key of POSE_KEYS) Q[key] = from[key] + (to[key] - from[key]) * k; };

  m.pose((A, P) => {
    const t = A.t, s = A.state, a = A.attack;
    const asleep = s === 'sleep', dead = s === 'dead' || s === 'crumble';
    const wake = s === 'wake', rise = s === 'rise', lurch = s === 'lurch';
    let mv = asleep || dead ? 0 : A.move;
    if (lurch) mv = Math.max(mv, 0.9);

    // Limp: the gait phase is warped so the good (left) leg steps quickly
    // and the bad (right) leg drags slowly behind, never fully forward.
    const ph0 = gait(A, lurch ? 9 : 5.2);
    const ph = ph0 + 0.45 * Math.sin(ph0);
    const sw = Math.sin(ph), cw = Math.cos(ph);
    const stride = lurch ? 0.8 : 0.55;
    const grip = 0.5 + 0.5 * Math.sin(t * 4.3), grip2 = 0.5 + 0.5 * Math.sin(t * 3.7 + 2);

    // Baseline: hunched stalk, arms reaching forward, claws grasping.
    Q.tx = lurch ? 0.8 : 0.5;
    Q.ty = sw * 0.12 * mv;
    Q.tz = (0.07 + 0.07 * sw) * mv + Math.sin(t * 0.9) * 0.03; // sags toward the bad leg
    Q.hx = lurch ? -0.62 : -0.4;
    Q.hy = Math.sin(t * 0.6) * 0.12;
    Q.hz = 0.14; // head cocked
    Q.jaw = 0.12 + 0.06 * Math.sin(t * 2.3);
    Q.aPL = (lurch ? -1.45 : -1.15) + Math.sin(t * 1.3) * 0.06 + sw * 0.12 * mv;
    Q.aPR = (lurch ? -1.35 : -0.95) + Math.sin(t * 1.1 + 1) * 0.07 - sw * 0.1 * mv;
    Q.aZL = 0.12; Q.aZR = -0.2;
    Q.fL = -0.25; Q.fR = -0.45 + Math.sin(t * 1.7) * 0.1;
    Q.cL = 0.3 + 0.7 * grip * grip; Q.cR = 0.3 + 0.7 * grip2 * grip2;
    Q.lL = -sw * stride * mv - (lurch ? 0.15 : 0);
    Q.lR = (0.2 + 0.2 * sw) * mv; // dragged behind
    Q.sL = (0.2 + 0.5 * Math.max(0, cw)) * mv;
    Q.sR = 0.06 * mv;
    Q.rY = (-0.05 * (0.5 + 0.5 * sw) + Math.abs(cw) * 0.02) * mv - (lurch ? 0.1 : 0);
    Q.rZ = 0;

    let eyesOn = true, twitch = true;
    let eyeBoost = 0.3 + 0.25 * Math.sin(t * 7.3) * Math.sin(t * 3.1), haloScale = 1;
    let stripAmp = 0.1 + 0.25 * mv, trail = 0.1 + (lurch ? 0.5 : 0.35) * mv;

    if (asleep) {
      mixInto(SLEEP, SLEEP, 0);
      eyesOn = false; twitch = false; stripAmp = 0; trail = 0;
    } else if (wake) {
      // a = wake progress: jolt (0–.12), shriek peaking ~.4, settle into the hunch (.6–1).
      const settle = easeInOut(seg(a, 0.55, 1));
      const k = easeOut(seg(a, 0.03, 0.2)) * (1 - easeInOut(seg(a, 0.6, 1)));
      for (const key of POSE_KEYS) {
        const base = SLEEP[key] + (Q[key] - SLEEP[key]) * settle;
        Q[key] = base + (SHRIEK[key] - base) * k;
      }
      const shake = Math.sin(a * 120) * (1 - seg(a, 0, 0.32)) * 0.1;
      Q.tz += shake; Q.hz += shake * 1.5; Q.ty += shake * 0.6;
      Q.jaw += Math.sin(t * 38) * 0.08 * k; // shrieking chatter
      Q.cL += Math.sin(t * 23) * 0.2 * k; Q.cR += Math.sin(t * 27) * 0.2 * k;
      const fd = (a - 0.4) / 0.13, fl = Math.exp(-fd * fd);
      eyesOn = a > 0.03;
      eyeBoost = 0.3 + 7 * fl;
      haloScale = 1 + 0.9 * fl;
      stripAmp = 0.12 + 0.7 * k; trail = 0.2 * k;
      twitch = a > 0.8;
    } else if (rise) {
      // Climbing out of the coffin (gameplay raises the entity): arms claw upward.
      Q.tx = 0.15; Q.hx = -0.45; Q.jaw = 0.55 + 0.2 * Math.sin(t * 5);
      Q.aPL = -2.3 + Math.sin(t * 3) * 0.25; Q.aPR = -2.3 - Math.sin(t * 3) * 0.25;
      Q.aZL = 0.25; Q.aZR = -0.25; Q.fL = Q.fR = -0.2;
      Q.lL = -0.4 + Math.sin(t * 3) * 0.2; Q.lR = 0.1; Q.sL = 0.6;
      eyeBoost = 1.2;
    } else if (dead) {
      mixInto(SLUMP, SLUMP, 0);
      eyesOn = false; twitch = false; stripAmp = 0.02; trail = 0;
      P.tint = CRUMBLE_TINT;
    } else {
      // Attack: arms rear up, then rake down together. Gameplay drives
      // attack as windup 0..0.5, lunge 0.5..1, then recover 1..0.
      let on = a > 0;
      if (s === 'windup') { st[0] = easeInOut(seg(a, 0, 0.5)); st[1] = 0; st[2] = 0; }
      else if (s === 'lunge') { st[0] = 1; st[1] = easeOut(seg(a, 0.5, 0.75)); st[2] = 0; }
      else if (s === 'recover') { st[0] = 1; st[1] = 1; st[2] = easeInOut(1 - a); }
      else if (on && a < 1) {
        st[0] = easeInOut(seg(a, 0, 0.35)); st[1] = easeOut(seg(a, 0.35, 0.55)); st[2] = easeInOut(seg(a, 0.55, 1));
      } else on = false;
      if (on) {
        Q.aPL = stage3(st, Q.aPL, -2.7, -0.9);
        Q.aPR = stage3(st, Q.aPR, -2.6, -1.0);
        Q.aZL = stage3(st, Q.aZL, 0.45, 0.05);
        Q.aZR = stage3(st, Q.aZR, -0.45, -0.05);
        Q.fL = stage3(st, Q.fL, -0.5, -0.05);
        Q.fR = stage3(st, Q.fR, -0.5, -0.05);
        Q.cL = stage3(st, Q.cL, -0.3, 1.3);
        Q.cR = stage3(st, Q.cR, -0.3, 1.3);
        Q.tx += stage3(st, 0, -0.3, 0.4);
        Q.hx += stage3(st, 0, -0.3, 0.15);
        Q.jaw = stage3(st, Q.jaw, 0.75, 1.0);
        Q.rZ += stage3(st, 0, -0.05, 0.14); // small: gameplay moves the body
        eyeBoost += 2.5 * st[0] * (1 - st[2]);
      }
    }

    const h = A.hurt;
    if (h > 0) { Q.tx -= 0.35 * h; Q.hx -= 0.3 * h; Q.jaw += 0.4 * h; Q.rZ -= 0.12 * h; }

    // Head twitch: in irregular time slots, a fast jerk then a slower return.
    if (twitch) {
      const tk = t * 1.6, k = Math.floor(tk), f = tk - k;
      if (hash(k * 1.37 + 0.5) > 0.4) {
        const d = f - hash(k * 2.11 + 4) * 0.6;
        if (d > 0 && d < 0.25) {
          const e = d < 0.035 ? d / 0.035 : 1 - (d - 0.035) / 0.215;
          Q.hy += e * (hash(k + 9) - 0.5) * 1.2;
          Q.hz += e * (hash(k + 13) - 0.5) * 0.8;
          Q.hx += e * (hash(k + 17) - 0.5) * 0.4;
        }
      }
    }

    P.move('root', 0, Q.rY, Q.rZ);
    P.rot('legL', Q.lL).rot('legR', Q.lR).rot('shinL', Q.sL).rot('shinR', Q.sR);
    P.rot('torso', Q.tx, Q.ty, Q.tz);
    P.rot('head', Q.hx, Q.hy, Q.hz);
    P.rot('jaw', Q.jaw);
    P.rot('armL', Q.aPL - Q.tx, 0, Q.aZL).rot('armR', Q.aPR - Q.tx, 0, Q.aZR);
    P.rot('foreL', Q.fL).rot('foreR', Q.fR).rot('clawL', Q.cL).rot('clawR', Q.cR);

    // Strips cancel their parents' pitch so they hang, then trail and flutter.
    sums[0] = 0; sums[1] = Q.aPL; sums[2] = Q.aPR; sums[3] = Q.aPL + Q.fL; sums[4] = Q.aPR + Q.fR; sums[5] = Q.tx + Q.hx;
    const fq = 4.5 + 3 * mv;
    for (let i = 0; i < STRIPS.length; i++) {
      const S = STRIPS[i], sd = i * 1.73;
      P.rot(S[0], -sums[S[7]] + trail + Math.sin(t * fq + sd) * stripAmp, 0, Math.sin(t * 3.3 + sd * 2.4) * stripAmp * 0.6);
      if (S[6]) P.rot(S[0] + 'Tip', trail * 0.4 + Math.sin(t * fq + sd - 1.1) * stripAmp * 1.4, 0, Math.sin(t * 3.9 + sd) * stripAmp * 0.5);
    }

    if (eyesOn) {
      P.hide('eyesDim').glowPart('eyes', Math.max(0.01, eyeBoost));
      P.scale('halo', haloScale * (1 + 0.05 * Math.sin(t * 5.1))).glowPart('halo', Math.max(0.01, (haloScale - 1) * 2));
    } else P.hide('eyes').hide('halo');
  });
  return m;
}

// ---------------------------------------------------------------- pharaoh
const ROBE = [0.16, 0.12, 0.2];
const LEATHER = [0.34, 0.26, 0.19]; // dried skin over the skull
const dim = (c, k) => c.map((v) => v * k + 0.03); // faded, rotted cloth

export function buildPharaoh(key = 'tutankhamun', look = {}) {
  const m = new ModelDef('pharaoh', { radius: 0.9, height: 3.45 });
  const G = pharaohGlow(key, look.glow || null);
  const STR = MAT[look.stripe] || MAT.lapis;
  const robeCol = look.robe || ROBE;

  // Rotted burial kilt (pivots at the waist so the hem can sway), narrow and
  // torn into hanging tatters; bandaged legs show between them.
  const R1 = dim(robeCol, 0.78), R2 = dim(robeCol, 0.55), R3 = dim(robeCol, 0.38);
  const robe = m.part('robe', [0, 1.9, 0]);
  const rc = robe.g('cloth');
  rc.cylinder(0, 0.95, 0, 0.44, 0.34, 0.95, R1, null, 9);
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2 + hash(k * 3.3) * 0.25;
    const r = 0.44 + hash(k * 1.9) * 0.03, len = 0.3 + hash(k * 5.1) * 0.45;
    const dir = [Math.sin(a), 0, Math.cos(a)];
    beam(rc, [dir[0] * (r - 0.03), 1.02, dir[2] * (r - 0.03)], [dir[0] * (r + 0.07), 1.02 - len, dir[2] * (r + 0.07)],
      0.13 + hash(k * 7.7) * 0.1, 0.025, k % 3 ? R2 : R3, dir);
  }
  for (let k = 0; k < 4; k++) {
    const a = hash(k * 9.1) * Math.PI * 2, y = 1.15 + hash(k * 4.4) * 0.6, r = 0.44 - 0.1 * ((y - 0.95) / 0.95) + 0.005;
    rc.box(0, 0, 0, 0.08 + hash(k) * 0.06, 0.07 + hash(k * 2) * 0.08, 0.02, R3, xf(Math.sin(a) * r, y, Math.cos(a) * r, 0, a, 0));
  }
  // gaunt bandaged legs, bony knees and clawed feet
  const lb = robe.g('bandage');
  for (const s of [1, -1]) {
    wrapStack(lb, 0.16 * s, 0.1, 1.0, 0.02, 0.17, 0.19, 6, 200 + s * 7, 0.2, 0.4);
    ellipsoid(lb, [0.16 * s, 0.55, 0.11], [0.07, 0.07, 0.05], BONE, null, 3, 5);
    lb.box(0.17 * s, 0.05, 0.12, 0.15, 0.09, 0.3, WRAP_DARK);
    for (let f = -1; f <= 1; f++) lb.box(0.17 * s + f * 0.04, 0.035, 0.29, 0.032, 0.06, 0.08, CLAW);
  }
  strip(lb, [0.1, 0.9, 0.2], 0.45, 0.06, STAIN, true);
  strip(lb, [-0.2, 0.75, -0.12], 0.4, 0.06, WRAP_MID, true);
  robe.g('gold').cylinder(0, 1.78, 0, 0.37, 0.35, 0.1, W, null, 9); // girdle
  // a gilded apron, plates broken off
  for (let k = 0; k < 5; k++) {
    if (k === 3) continue;
    const y = 1.68 - k * 0.14, r = 0.44 - 0.1 * ((y - 0.95) / 0.95);
    robe.g(k % 2 ? STR : 'gold').box(0, 0, 0, 0.2 + k * 0.025, 0.12, 0.04, W, xf(0.01 * (k - 2), y, r + 0.005, -0.1, 0, (hash(k * 2.7) - 0.5) * 0.3));
  }

  // Torso: a shrunken, bandaged husk; torn chest shows ribs, the back its spine.
  const torso = m.part('torso', [0, 1.9, 0]);
  const tb = torso.g('bandage');
  wrapStack(tb, 0, 1.84, 2.12, 0, 0.42, 0.32, 3, 300, 0.16, 0.6); // wasted waist
  wrapStack(tb, 0, 2.1, 2.46, -0.02, 0.64, 0.44, 5, 310, 0.16, 0.55); // chest
  tb.box(0.1, 2.24, 0.205, 0.24, 0.24, 0.03, FLESH);
  for (let k = 0; k < 4; k++) beam(tb, [-0.04, 2.14 + k * 0.065, 0.232], [0.22, 2.13 + k * 0.065, 0.22], 0.032, 0.026, BONE);
  tb.box(0, 2.2, -0.24, 0.1, 0.4, 0.02, FLESH);
  for (let k = 0; k < 6; k++) tb.box(0, 1.98 + k * 0.08, -0.255, 0.065, 0.045, 0.04, BONE);
  for (const s of [1, -1]) {
    ellipsoid(tb, [0.36 * s, 2.42, 0], [0.12, 0.11, 0.13], WRAP_DARK, null, 4, 6); // bony shoulders
    tb.box(0.39 * s, 2.5, 0.02, 0.07, 0.05, 0.1, BONE);
  }
  // a ragged burial shroud hanging from the shoulders down the back
  const cl = torso.g('cloth');
  for (let k = 0; k < 9; k++) {
    const x = -0.36 + k * 0.09, len = 1.0 + hash(k * 3.9) * 0.7;
    const top = [x, 2.46, -0.2 - Math.abs(x) * 0.1], bot = [x * 1.25, 2.46 - len, -0.36 - hash(k * 2.3) * 0.12];
    beam(cl, top, bot, 0.11 + hash(k * 6.1) * 0.05, 0.025, k % 2 ? R2 : R3, [0, 0, 1]);
  }
  // a beaded collar draped on the chest (not a solid disc), and a scarab pectoral
  tube(torso.g('gold'), [-0.15, 2.5, 0.12], [0.15, 2.5, 0.12], 0.025, 0.025, W, 5);
  for (let row = 0; row < 2; row++) {
    const n = 9 - row * 2;
    for (let k = 0; k < n; k++) {
      const u = (k / (n - 1)) * 2 - 1, a = u * 1.25;
      const r = 0.24 + row * 0.06;
      ellipsoid(torso.g((k + row) % 2 ? STR : 'gold'), [Math.sin(a) * r, 2.44 - row * 0.08 - Math.cos(a) * 0.02, 0.05 + Math.cos(a) * r * 0.75], [0.035, 0.035, 0.025], W, null, 3, 5);
    }
  }
  ellipsoid(torso.g(STR), [0, 2.3, 0.245], [0.06, 0.05, 0.025], W, null, 3, 6);
  strip(torso.g('bandage'), [0.16, 2.0, 0.17], 0.36, 0.07, STAIN, true);

  // Head: a dried skull (or a cracked gold death mask), deep sockets with
  // burning eyes, bared teeth and a jaw that hangs open.
  const head = m.part('head', [0, 2.62, 0], 'torso');
  const hb = head.g('bandage');
  tube(hb, [0, 2.52, 0], [0, 2.78, 0.03], 0.085, 0.075, WRAP_DARK, 6); // withered neck
  const goldFace = look.face === 'gold';
  if (goldFace) {
    ellipsoid(head.g('gold'), [0, 2.95, 0.06], [0.2, 0.25, 0.19], W, null, 5, 8);
    head.g('gold').box(0, 2.95, 0.2, 0.28, 0.24, 0.08, W);
    // one cheek of the mask has broken away to the skull beneath
    hb.box(-0.09, 2.88, 0.235, 0.11, 0.12, 0.03, LEATHER);
    hb.box(-0.11, 2.89, 0.25, 0.05, 0.05, 0.015, BONE);
    hb.box(0.05, 3.0, 0.243, 0.012, 0.1, 0.01, VOID); // crack
  } else {
    ellipsoid(hb, [0, 2.95, 0.04], [0.19, 0.24, 0.2], LEATHER, null, 5, 8);
    hb.box(0, 2.94, 0.19, 0.26, 0.24, 0.08, LEATHER);
    for (const s of [1, -1]) {
      hb.box(0.115 * s, 2.88, 0.205, 0.06, 0.05, 0.06, BONE); // cheekbones
      hb.box(0.1 * s, 2.79, 0.175, 0.06, 0.1, 0.06, VOID); // sunken cheeks
    }
    hb.box(0, 2.885, 0.232, 0.05, 0.06, 0.02, VOID); // nose hole
    hb.box(0, 3.045, 0.215, 0.3, 0.045, 0.06, BONE); // heavy brow ridge
  }
  for (const s of [1, -1]) {
    hb.box(0.075 * s, 2.965, 0.24, 0.1, 0.08, 0.04, VOID); // deep sockets
    head.g(G.eye).box(0.075 * s, 2.965, 0.258, 0.05, 0.035, 0.015, W); // burning eyes
    ellipsoid(head.g(G.add), [0.075 * s, 2.965, 0.272], [0.075, 0.055, 0.03], [0.35, 0.35, 0.35], null, 3, 5);
  }
  hb.box(0, 2.8, 0.212, 0.16, 0.08, 0.05, VOID); // mouth
  for (let k = -3; k <= 3; k++) hb.box(k * 0.024, 2.825, 0.236, 0.016, 0.04, 0.016, BONE); // upper teeth
  const jaw = m.part('jaw', [0, 2.82, 0.08], 'head');
  jaw.g(goldFace ? 'gold' : 'bandage').box(0, 2.745, 0.16, 0.2, 0.06, 0.15, goldFace ? W : LEATHER);
  for (let k = -3; k <= 3; k++) jaw.g('bandage').box(k * 0.024, 2.785, 0.226, 0.015, 0.035, 0.015, BONE); // lower teeth
  for (let k = 0; k < 3; k++) jaw.g(k % 2 ? 'gold' : STR).box(0, 2.67 - k * 0.06, 0.2 + k * 0.01, 0.07, 0.065, 0.07, W); // false beard
  const crown = look.crown || 'nemes';
  if (crown === 'nemes' || crown === 'aten') {
    // striped nemes headdress and its lappets
    for (let k = 0; k < 7; k++) {
      const r0 = 0.34 - k * 0.02;
      head.g(k % 2 ? STR : 'gold').cylinder(0, 2.8 + k * 0.065, -0.03, r0, r0 - 0.02, 0.065, W, null, 10, k === 6);
    }
    for (let k = 0; k < 6; k++) {
      const y = 2.86 - k * 0.08;
      for (const s of [1, -1]) head.g(k % 2 ? STR : 'gold').box(0.28 * s, y, 0.06, 0.12 + k * 0.012, 0.078, 0.1, W);
      head.g(k % 2 ? STR : 'gold').box(0, y - 0.02, -0.25, 0.3 - k * 0.02, 0.078, 0.08, W);
    }
  }
  if (crown === 'aten') {
    // the sun disc of the Aten between two tall plumes
    ellipsoid(head.g('gold'), [0, 3.62, -0.06], [0.22, 0.22, 0.05], W, null, 5, 10);
    ellipsoid(head.g(G.add), [0, 3.62, -0.06], [0.34, 0.34, 0.03], [0.5, 0.5, 0.5], null, 5, 10);
    for (const s of [1, -1]) head.g('linen').box(0.1 * s, 3.78, -0.12, 0.07, 0.62, 0.04, W);
    head.g('gold').box(0, 3.3, -0.06, 0.5, 0.05, 0.05, W); // horizontal horns
  }
  if (crown === 'hedjet' || crown === 'pschent') {
    // the tall white crown of Upper Egypt
    head.g('hedjet').cylinder(0, 3.0, -0.02, 0.21, 0.13, 0.42, W, null, 10, false);
    ellipsoid(head.g('hedjet'), [0, 3.43, -0.02], [0.14, 0.13, 0.14], W, null, 4, 8);
    head.g('gold').cylinder(0, 2.98, -0.02, 0.225, 0.22, 0.05, W, null, 10, false);
  }
  if (crown === 'pschent') {
    // the red crown of Lower Egypt wrapped around it: tall back and a gold curl
    head.g('deshret').cylinder(0, 2.98, -0.02, 0.27, 0.26, 0.2, W, null, 10);
    head.g('deshret').box(0, 3.3, -0.23, 0.44, 0.66, 0.06, W);
    polytube(head.g('gold'), [[0, 3.16, 0.2], [0, 3.3, 0.29], [0, 3.4, 0.24], [0, 3.36, 0.17]], 0.022, W, 5);
  }
  if (crown === 'khepresh') {
    // the blue war crown, studded with gold discs
    ellipsoid(head.g('khepresh'), [0, 3.22, -0.05], [0.27, 0.3, 0.31], W, null, 6, 10);
    head.g('gold').cylinder(0, 2.94, -0.04, 0.25, 0.25, 0.05, W, null, 10, false);
    for (const lat of [0.05, 0.45, 0.85]) {
      const n = lat > 0.6 ? 6 : 10;
      for (let k = 0; k < n; k++) {
        const a = (k / n) * Math.PI * 2 + lat;
        const cl = Math.cos(lat);
        ellipsoid(head.g('gold'), [Math.sin(a) * 0.272 * cl, 3.22 + 0.3 * Math.sin(lat), -0.05 + Math.cos(a) * 0.312 * cl], [0.03, 0.03, 0.03], W, null, 3, 4);
      }
    }
  }
  const uy = crown === 'pschent' || crown === 'hedjet' ? 3.02 : 3.08;
  tube(head.g('gold'), [0, uy, 0.25], [0, uy + 0.12, 0.3], 0.03, 0.025, W, 5);
  ellipsoid(head.g(STR), [0, uy + 0.14, 0.3], [0.05, 0.06, 0.03], W, null, 4, 6);

  // Arms: gaunt and bandaged, bone showing through a torn upper arm, gold
  // bands, and long clawed fingers. The right hand holds the crook-staff.
  for (const s of [1, -1]) {
    const x = 0.42 * s;
    const arm = m.part(s > 0 ? 'armL' : 'armR', [x, 2.44, 0], 'torso');
    const ab = arm.g('bandage');
    wrapStack(ab, x + 0.02 * s, 2.0, 2.44, 0, 0.16, 0.16, 4, 400 + s * 11, 0.22, 0.3);
    wrapStack(ab, x + 0.05 * s, 1.73, 2.02, 0.01, 0.13, 0.13, 3, 420 + s * 13, 0.24, 0.35);
    ab.box(x + 0.02 * s, 2.34, 0.082, 0.1, 0.13, 0.012, FLESH);
    tube(ab, [x + 0.025 * s, 2.28, 0.09], [x + 0.025 * s, 2.42, 0.09], 0.017, 0.015, BONE, 4);
    tube(arm.g('gold'), [x + 0.015 * s, 2.15, 0], [x + 0.02 * s, 2.22, 0], 0.095, 0.095, W, 8);
    tube(arm.g('gold'), [x + 0.05 * s, 1.8, 0.01], [x + 0.055 * s, 1.9, 0.01], 0.08, 0.08, W, 8);
    ab.box(x + 0.06 * s, 1.68, 0.03, 0.12, 0.1, 0.07, WRAP_DARK); // bony palm
    for (let f = 0; f < 4; f++) {
      const fx = x + 0.06 * s + (f - 1.5) * 0.03;
      const a = [fx, 1.64, 0.05], b = [fx + (f - 1.5) * 0.01, 1.53, 0.1], c = [fx + (f - 1.5) * 0.016, 1.43, 0.09];
      beam(ab, a, b, 0.026, 0.024, LEATHER, [0, 0, 1], 0.01);
      beam(ab, b, c, 0.02, 0.02, BONE, [0, 0, 1], 0.01);
      tube(ab, c, [fx + (f - 1.5) * 0.02, 1.35, 0.11], 0.013, 0.002, CLAW, 4);
    }
    strip(ab, [x + 0.07 * s, 1.95, -0.05], 0.34, 0.055, s > 0 ? STAIN : WRAP_MID, true);
  }
  const hx = -0.48, hy = 1.68, hz = 0.03;
  const staff = m.part('staff', [hx, hy, hz], 'armR');
  for (let k = 0; k < 10; k++) {
    const y0 = 0.05 + k * 0.305;
    tube(staff.g(k % 2 ? STR : 'gold'), [hx, y0, hz], [hx, y0 + 0.305, hz], 0.045, 0.045, W, 6);
  }
  staff.g('gold').cylinder(hx, 0.02, hz, 0.05, 0.06, 0.06, W, null, 6);
  polytube(staff.g('gold'), [[0, 3.1], [0.02, 3.26], [0.12, 3.36], [0.24, 3.33], [0.29, 3.2], [0.25, 3.1]]
    .map(([dz, y]) => [hx, y, hz + dz]), 0.045, W, 6);
  const orb = m.part('staffGlow', [hx, 3.24, hz + 0.14], 'staff');
  ellipsoid(orb.g(G.add), [hx, 3.24, hz + 0.14], [0.13, 0.13, 0.13], W, null, 5, 8);
  ellipsoid(orb.g(G.add), [hx, 3.24, hz + 0.14], [0.26, 0.26, 0.26], [0.35, 0.35, 0.35], null, 5, 8);

  // Phase auras: phase2 shows aura1, phase3 adds aura2.
  const aura1 = m.part('aura1');
  aura1.g(G.add).cylinder(0, 0.02, 0, 1.25, 1.15, 0.3, [0.6, 0.6, 0.6], null, 16, false);
  aura1.g(G.add).cylinder(0, 1.6, 0, 0.95, 0.95, 0.05, W, null, 16, false);
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    ellipsoid(aura1.g(G.add), [Math.cos(a) * 1.1, 0.6 + hash(k) * 1.4, Math.sin(a) * 1.1], [0.07, 0.12, 0.07], W, null, 3, 5);
  }
  const aura2 = m.part('aura2');
  aura2.g(G.add).cylinder(0, 0.02, 0, 1.0, 0.55, 3.4, [0.18, 0.18, 0.18], null, 12, false);
  zigzagRing(aura2.g(G.add), 1.35, 0.25, 18, 0.14, 0.05, W);

  // The boss is a single instance, so remembering which telegraph preceded
  // 'recover' (and when crumbling began) in the closure is fine.
  const st = [0, 0, 0];
  let lastWind = 'slamWind', crumbleT0 = -1;
  m.pose((A, P) => {
    const t = A.t, mv = A.move, ph = gait(A, 4.5), s = A.state, a = A.attack;
    const phase = s === 'phase3' || A.bossPhase === 3 ? 3 : s === 'phase2' || A.bossPhase === 2 ? 2 : 1;
    if (s === 'slamWind' || s === 'orbWind' || s === 'summon') lastWind = s;

    let torsoRx = 0.17 + Math.sin(t * 0.8) * 0.03, torsoRy = Math.sin(t * 0.7) * 0.08; // hunched
    let armRx = -0.3, armRz = -0.08, armLx = -0.15 + Math.sin(ph) * 0.2 * mv, armLz = 0.15, staffPitch = 0;
    let rootZ = 0, rootY = Math.abs(Math.sin(ph)) * 0.05 * mv, impact = 0, charge = 0;

    // Which pose is playing and how far: slam uses the 3-stage blend,
    // orb / summon a single "raised" amount.
    let slam = false, raise = 0, raiseKind = lastWind;
    if (s === 'slamWind') {
      // Gameplay: attack 0..0.6 over the telegraph, impact at 0.6.
      const p = seg(a, 0, 0.6);
      st[0] = easeInOut(seg(p, 0, 0.8)); st[1] = easeIn(seg(p, 0.8, 1)); st[2] = 0; slam = true;
      impact = seg(p, 0.85, 1);
    } else if (s === 'orbWind' || s === 'summon') {
      raise = easeInOut(Math.min(1, a)); raiseKind = s;
    } else if (s === 'recover') {
      if (lastWind === 'slamWind') {
        st[0] = 1; st[1] = 1; st[2] = easeInOut(1 - seg(a, 0, 0.6)); slam = true;
        impact = seg(a, 0.4, 0.6);
      } else raise = Math.min(1, a);
    } else if (a > 0 && a < 1 && s !== 'crumble') {
      // Generic attack progress: raise (0–.4), smash (.4–.52), recover.
      st[0] = easeInOut(seg(a, 0, 0.4)); st[1] = easeIn(seg(a, 0.4, 0.52)); st[2] = easeInOut(seg(a, 0.62, 1));
      slam = true;
      impact = st[1] * (1 - seg(a, 0.55, 0.85));
    }

    if (slam) {
      armRx = stage3(st, armRx, -2.5, -0.85);
      armLx = stage3(st, armLx, -1.2, -0.5);
      staffPitch = stage3(st, 0, -0.7, 2.45);
      torsoRx += stage3(st, 0, -0.25, 0.4);
      rootZ += stage3(st, 0, -0.05, 0.25);
      rootY += stage3(st, 0, 0.05, -0.12);
    } else if (raise > 0) {
      if (raiseKind === 'orbWind') {
        // Both arms thrown up and out, staff held high: orbs gather around.
        armRx += -2.3 * raise; armRz += -0.5 * raise; armLx += -2.3 * raise; armLz += 0.5 * raise;
        staffPitch = -0.25 * raise; torsoRx -= 0.2 * raise;
      } else {
        // Summon: left hand reaches forward, staff thrust up.
        armLx += -1.9 * raise; armRx += -0.9 * raise; staffPitch = -0.15 * raise; torsoRx += 0.15 * raise;
      }
      charge = raise;
    }

    if (s === 'crumble') {
      if (crumbleT0 < 0 || t < crumbleT0) crumbleT0 = t;
      const k = easeInOut(seg(t - crumbleT0, 0, 2.5));
      // Sags, kneels and sinks into dust.
      torsoRx += 0.7 * k; armRx = -0.3 + 0.4 * k; armLx = -0.15 + 0.4 * k; staffPitch = 1.2 * k;
      rootY -= 0.8 * k;
      P.scale('root', 1 + 0.1 * k, 1 - 0.35 * k, 1 + 0.1 * k);
      P.tint = CRUMBLE_TINT;
    } else crumbleT0 = -1;

    const h = A.hurt;
    if (h > 0) { torsoRx -= 0.2 * h; rootZ -= 0.1 * h; }

    P.rot('root', 0, 0, Math.sin(t * 1.1) * 0.025).move('root', 0, rootY, rootZ);
    P.rot('robe', 0, 0, Math.sin(ph) * 0.05 * mv);
    P.rot('torso', torsoRx, torsoRy, 0);
    P.rot('head', Math.sin(t * 0.9) * 0.04 - torsoRx * 0.5, -torsoRy * 0.6);
    // the jaw hangs slack, gapes when it casts and roars when it wakes
    let jawOpen = 0.1 + 0.05 * Math.sin(t * 2.1) + 0.45 * charge + 0.5 * impact;
    if (s === 'waking') jawOpen = 0.55 + 0.12 * Math.sin(t * 30);
    if (s === 'crumble') jawOpen = 0.7;
    P.rot('jaw', Math.min(0.8, jawOpen));
    P.rot('armR', armRx, 0, armRz);
    P.rot('armL', armLx, 0, armLz);
    // Staff pitch is given in world terms: cancel the parents' tilt.
    P.rot('staff', staffPitch - armRx - torsoRx);

    const glow = (phase - 1) * 1.2 + impact * 3 + charge * 2;
    P.scale('staffGlow', 1 + impact * 0.8 + charge * 0.5 + 0.06 * Math.sin(t * 5));
    if (glow > 0) P.glowPart('staffGlow', glow).glowPart('head', glow);
    if (phase < 2) P.hide('aura1');
    else P.rot('aura1', 0, t * (phase === 3 ? 1.6 : 0.9), 0).scale('aura1', 1 + 0.05 * Math.sin(t * 3), 1 + 0.15 * Math.sin(t * 2.3), 1 + 0.05 * Math.sin(t * 3)).glowPart('aura1', phase === 3 ? 2 : 0.8);
    if (phase < 3) P.hide('aura2');
    else P.rot('aura2', 0, -t * 0.7, 0).glowPart('aura2', 1.5);
  });
  return m;
}
const CRUMBLE_TINT = [0.85, 0.75, 0.6];

// -------------------------------------------------------- sarcophagus lid
// Origin = centre of the sarcophagus prop at floor level (y = 0); the lid
// rests on the world's open-topped base (top at y 0.56, 0.95 x 1.9).
// Gameplay slides/rotates it itself, so the model is static.
const LID_Y = 0.57;
export function buildSarcophagusLid() {
  const m = new ModelDef('sarcophagus_lid', { radius: 1.0, height: LID_Y + 0.42 });
  const lid = m.part('lid');
  const y = LID_Y;
  lid.g('doorStone').box(0, y + 0.1, 0, 1.0, 0.2, 1.96, [0.85, 0.8, 0.75]);
  lid.g('gold').box(0, y + 0.205, 0, 1.02, 0.02, 1.98, W, null, { bottom: false }); // gilded rim
  // Mummiform figure: banded body, gold mask, crossed arms.
  for (let k = 0; k < 8; k++) {
    lid.g(k % 2 ? 'lapis' : 'gold').box(0, y + 0.27, -0.75 + k * 0.17, 0.58 - Math.abs(k - 4) * 0.03, 0.1, 0.17, W);
  }
  lid.g('gold').box(0, y + 0.3, 0.72, 0.34, 0.16, 0.3, W);
  for (const s of [1, -1]) {
    lid.g('lapis').box(0.2 * s, y + 0.28, 0.66, 0.08, 0.12, 0.34, W);
    lid.g('basalt').box(0.07 * s, y + 0.385, 0.78, 0.07, 0.02, 0.04, W);
    beam(lid.g('gold'), [0.22 * s, y + 0.34, 0.35], [-0.12 * s, y + 0.34, 0.15], 0.08, 0.05, W);
  }
  tube(lid.g('gold'), [0.05, y + 0.37, 0.05], [0.05, y + 0.37, 0.45], 0.02, 0.02, W, 5); // crook
  tube(lid.g('lapis'), [-0.05, y + 0.37, 0.05], [-0.05, y + 0.37, 0.45], 0.02, 0.02, W, 5); // flail
  return m;
}
