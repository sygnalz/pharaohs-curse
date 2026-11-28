// One enemy unique to each floor of a pyramid (AI in game/enemies/floorbeasts.js):
//   1 scorpion  giant desert scorpion, tail arched over its back
//   2 priest    embalmer priest in an Anubis mask with a natron flask
//   3 locusts   a swarm of locusts (one of the plagues)
//   4 croc      Nile crocodile, Sobek's own
//   5 bennu     the Bennu, a heron of fire
//   6 ushabti   a gold shabti figure come to life
//   7 anubis    a jackal-headed sentinel of the underworld with a was-sceptre
// All face +Z.

import { ModelDef, beam, tube, ellipsoid, polytube, gait, seg, easeInOut, easeOut, flare } from './rig.js';

const W = [1, 1, 1];

// ------------------------------------------------------------------ scorpion
const CHITIN = [0.3, 0.2, 0.11], CHITIN_D = [0.17, 0.11, 0.06], CHITIN_L = [0.55, 0.38, 0.17];
const TAIL = [[0, 0.36, -0.42], [0, 0.48, -0.66], [0, 0.72, -0.8], [0, 0.98, -0.74], [0, 1.14, -0.54], [0, 1.16, -0.3]];

export function buildScorpion() {
  const m = new ModelDef('scorpion', { radius: 0.55, height: 1.2 });
  const body = m.part('body', [0, 0.3, 0]);
  const b = body.g('snake');
  ellipsoid(b, [0, 0.32, 0.02], [0.27, 0.11, 0.42], CHITIN, null, 5, 10);
  for (let k = 0; k < 6; k++) b.box(0, 0.42, -0.3 + k * 0.11, 0.42 - Math.abs(k - 2.5) * 0.04, 0.03, 0.06, k % 2 ? CHITIN_D : CHITIN_L); // plates
  ellipsoid(b, [0, 0.31, 0.42], [0.19, 0.09, 0.13], CHITIN_D, null, 4, 8); // head
  for (const s of [1, -1]) body.g('eyeGlow').box(0.06 * s, 0.39, 0.47, 0.03, 0.02, 0.02, W);
  // eight legs, four a side, each in its own part so they can scuttle
  for (let i = 0; i < 8; i++) {
    const s = i < 4 ? 1 : -1, k = i % 4, z = 0.25 - k * 0.17;
    const leg = m.part('leg' + i, [0.2 * s, 0.3, z], 'body');
    const lg = leg.g('snake');
    beam(lg, [0.2 * s, 0.3, z], [0.44 * s, 0.42, z + 0.04 - k * 0.03], 0.045, 0.045, CHITIN);
    beam(lg, [0.44 * s, 0.42, z + 0.04 - k * 0.03], [0.6 * s, 0.02, z + 0.08 - k * 0.07], 0.035, 0.035, CHITIN_D);
  }
  // pincers
  for (const s of [1, -1]) {
    const c = m.part(s > 0 ? 'clawL' : 'clawR', [0.17 * s, 0.32, 0.45], 'body');
    const cg = c.g('snake');
    tube(cg, [0.17 * s, 0.32, 0.45], [0.33 * s, 0.34, 0.72], 0.05, 0.045, CHITIN, 6);
    ellipsoid(cg, [0.35 * s, 0.34, 0.86], [0.1, 0.07, 0.15], CHITIN_L, null, 4, 7);
    const f = m.part(s > 0 ? 'fingerL' : 'fingerR', [0.35 * s, 0.34, 0.95], s > 0 ? 'clawL' : 'clawR');
    beam(f.g('snake'), [0.35 * s, 0.34, 0.95], [0.3 * s, 0.34, 1.12], 0.04, 0.035, CHITIN_D);
    beam(cg, [0.4 * s, 0.34, 0.95], [0.38 * s, 0.34, 1.13], 0.04, 0.035, CHITIN_D);
  }
  // tail: a chain of segments arching over the back, stinger at the tip
  for (let i = 0; i < TAIL.length - 1; i++) {
    const t = m.part('tail' + i, TAIL[i], i ? 'tail' + (i - 1) : 'body');
    const r = 0.1 - i * 0.012;
    ellipsoid(t.g('snake'), TAIL[i].map((v, k) => (v + TAIL[i + 1][k]) / 2), [r, r, 0.15], i % 2 ? CHITIN : CHITIN_L, null, 4, 7);
  }
  const sting = m.part('sting', TAIL[TAIL.length - 1], 'tail' + (TAIL.length - 2));
  ellipsoid(sting.g('snake'), [0, 1.14, -0.24], [0.07, 0.07, 0.09], CHITIN_L, null, 4, 6);
  tube(sting.g('bone'), [0, 1.12, -0.18], [0, 0.98, -0.08], 0.03, 0.002, [0.85, 0.75, 0.5], 5);

  m.pose((A, P) => {
    const t = A.t, s = A.state, a = A.attack, mv = A.move, ph = gait(A, 16);
    for (let i = 0; i < 8; i++) {
      const side = i < 4 ? 1 : -1, k = i % 4;
      const w = Math.sin(ph + k * 1.6 + (side > 0 ? 0 : Math.PI)) * 0.35 * mv;
      P.rot('leg' + i, 0, w, Math.abs(w) * 0.4 * side);
    }
    let curl = 0, claws = 0.2 * Math.sin(t * 2), bodyX = 0;
    if (s === 'wind') { const k = easeInOut(Math.min(1, a)); curl = -0.18 * k; claws = 0.6 * k; bodyX = -0.08 * k; }
    else if (s === 'sting') { const k = easeOut(Math.min(1, a * 1.6)); curl = 0.42 * k; claws = 0.3; bodyX = 0.12 * k; }
    else if (s === 'recover') curl = 0.42 * (1 - Math.min(1, a));
    if (A.hurt > 0) bodyX -= 0.12 * A.hurt;
    P.rot('body', bodyX, Math.sin(ph) * 0.04 * mv);
    for (let i = 0; i < TAIL.length - 1; i++) P.rot('tail' + i, curl + Math.sin(t * 2.4 + i) * 0.03, 0, 0);
    P.rot('sting', curl * 0.6);
    P.rot('clawL', 0, -claws * 0.5).rot('clawR', 0, claws * 0.5);
    P.rot('fingerL', 0, -claws).rot('fingerR', 0, claws);
  });
  return m;
}

// ------------------------------------------------------------------ embalmer priest
const LINEN = [0.92, 0.88, 0.8], LEOPARD = [0.9, 0.62, 0.25], SKIN = [0.55, 0.36, 0.24], MASK = [0.08, 0.07, 0.07];

export function buildPriest() {
  const m = new ModelDef('priest', { radius: 0.4, height: 1.85 });
  // long linen robe; feet just showing
  const robe = m.part('robe', [0, 1.0, 0]);
  const rg = robe.g('linen');
  rg.cylinder(0, 0.05, 0, 0.32, 0.2, 1.0, LINEN, null, 12);
  tube(rg, [0, 0.95, 0], [0, 1.03, 0], 0.21, 0.21, [0.6, 0.18, 0.1], 12); // red sash
  for (const s of [1, -1]) robe.g('leather').box(0.1 * s, 0.03, 0.12, 0.09, 0.05, 0.2, [0.5, 0.35, 0.2]);
  const torso = m.part('torso', [0, 1.0, 0]);
  const tg = torso.g('linen');
  ellipsoid(tg, [0, 1.25, 0], [0.21, 0.26, 0.15], LINEN, null, 5, 10);
  // leopard skin over one shoulder: the mark of a sem-priest
  ellipsoid(torso.g('fur'), [0.05, 1.25, 0.04], [0.2, 0.22, 0.14], LEOPARD, null, 5, 9);
  for (let k = 0; k < 9; k++) {
    const a = k * 2.3, y = 1.12 + (k % 3) * 0.08;
    torso.g('basalt').box(0.05 + Math.cos(a) * 0.15, y, 0.04 + Math.sin(a) * 0.09 + 0.06, 0.03, 0.03, 0.02, W);
  }
  tube(torso.g('gold'), [0, 1.44, 0], [0, 1.48, 0], 0.13, 0.12, W, 10); // collar
  torso.g('skin').cylinder(0, 1.46, 0, 0.06, 0.06, 0.08, SKIN, null, 8);
  // the Anubis mask: black jackal head, gold bands, glowing eyes
  const head = m.part('head', [0, 1.5, 0], 'torso');
  const hg = head.g('basalt');
  ellipsoid(hg, [0, 1.62, 0], [0.12, 0.13, 0.13], MASK, null, 5, 8);
  tube(hg, [0, 1.6, 0.08], [0, 1.55, 0.32], 0.07, 0.03, MASK, 7);
  for (const s of [1, -1]) {
    hg.pyramid(0.07 * s, 1.7, -0.01, 0.07, 0.2, MASK);
    head.g('cursedGlow').box(0.05 * s, 1.65, 0.11, 0.03, 0.015, 0.02, W);
  }
  tube(head.g('gold'), [0, 1.66, 0], [0, 1.69, 0], 0.125, 0.125, W, 10);
  head.g('gold').box(0, 1.555, 0.32, 0.03, 0.03, 0.02, W);
  // arms: the right throws the flask
  for (const s of [1, -1]) {
    const arm = m.part(s > 0 ? 'armL' : 'armR', [0.24 * s, 1.4, 0], 'torso');
    tube(arm.g('linen'), [0.24 * s, 1.42, 0], [0.27 * s, 1.15, 0.02], 0.07, 0.06, LINEN, 8);
    tube(arm.g('skin'), [0.27 * s, 1.15, 0.02], [0.27 * s, 0.95, 0.06], 0.045, 0.04, SKIN, 7);
    ellipsoid(arm.g('skin'), [0.27 * s, 0.92, 0.07], [0.045, 0.05, 0.045], SKIN, null, 3, 6);
  }
  const flask = m.part('flask', [-0.27, 0.92, 0.07], 'armR');
  ellipsoid(flask.g('clay'), [-0.27, 0.86, 0.12], [0.07, 0.09, 0.07], W, null, 4, 7);
  ellipsoid(flask.g('curseAdd'), [-0.27, 0.95, 0.12], [0.04, 0.03, 0.04], [0.5, 0.5, 0.5], null, 3, 6);

  m.pose((A, P) => {
    const t = A.t, s = A.state, a = A.attack, mv = A.move, ph = gait(A, 8), sw = Math.sin(ph);
    let armR = sw * 0.3 * mv - 0.1, armL = -sw * 0.3 * mv - 0.1, torsoX = 0.05 * mv, headX = 0;
    if (s === 'wind') { const k = easeInOut(Math.min(1, a)); armR = -0.3 - 2.4 * k; torsoX -= 0.15 * k; headX = -0.15 * k; }
    else if (s === 'throw') { const k = easeOut(Math.min(1, a * 2)); armR = -2.7 + 1.9 * k; torsoX += 0.2 * k; }
    else if (s === 'flee') { armL = -0.6; armR = -0.6; }
    if (A.hurt > 0) torsoX -= 0.3 * A.hurt;
    P.move('root', 0, Math.abs(Math.cos(ph)) * 0.03 * mv, 0);
    P.rot('robe', 0, sw * 0.05 * mv).scale('robe', 1, 1, 1);
    P.rot('torso', torsoX, sw * 0.08 * mv).rot('head', headX + Math.sin(t * 0.9) * 0.05, Math.sin(t * 0.6) * 0.2);
    P.rot('armR', armR).rot('armL', armL);
    if (s === 'throw' && a > 0.4) P.hide('flask');
  });
  return m;
}

// ------------------------------------------------------------------ locust swarm
const LOCUSTS = 24;
const LOC = [0.5, 0.48, 0.2], LOC_D = [0.3, 0.28, 0.1];

export function buildLocusts() {
  const m = new ModelDef('locusts', { radius: 0.9, height: 1.6 });
  const R = [];
  for (let i = 0; i < LOCUSTS; i++) {
    const p = m.part('l' + i, [0, 0, 0]);
    const g = p.g('snake');
    ellipsoid(g, [0, 0, 0], [0.035, 0.035, 0.09], i % 3 ? LOC : LOC_D, null, 3, 5);
    ellipsoid(g, [0, 0.01, 0.08], [0.03, 0.03, 0.03], LOC_D, null, 3, 4);
    for (const s of [1, -1]) {
      g.box(0.06 * s, 0.03, -0.01, 0.1, 0.006, 0.07, [0.5, 0.46, 0.26]); // wings
      beam(g, [0.02 * s, -0.02, -0.02], [0.07 * s, -0.08, -0.08], 0.012, 0.012, LOC_D); // jumping legs
    }
    // per-locust orbit: radius, height, speed, phase
    const h = (n) => { const v = Math.sin(i * 12.9898 + n * 78.233) * 43758.5453; return v - Math.floor(v); };
    R.push([0.25 + h(1) * 0.65, -0.45 + h(2) * 0.9, (0.8 + h(3) * 1.6) * (h(4) < 0.5 ? 1 : -1), h(5) * 6.28, h(6) * 6.28]);
  }
  m.pose((A, P) => {
    const t = A.t, s = A.state;
    const tight = s === 'bite' ? 0.6 : 1, fast = s === 'bite' ? 2.2 : 1;
    for (let i = 0; i < LOCUSTS; i++) {
      const [r, y, sp, a0, b0] = R[i];
      const a = a0 + t * sp * 2.2 * fast;
      const rr = r * tight * (1 + 0.15 * Math.sin(t * 3 + b0));
      const x = Math.cos(a) * rr, z = Math.sin(a) * rr, yy = y * tight + 0.12 * Math.sin(t * 5 + b0);
      P.move('l' + i, x, yy, z).rot('l' + i, 0.2 * Math.sin(t * 7 + b0), Math.atan2(-Math.sin(a) * sp, Math.cos(a) * sp) + (sp > 0 ? 0 : Math.PI), 0);
    }
  });
  return m;
}

// ------------------------------------------------------------------ crocodile
const CROC = [0.24, 0.3, 0.17], CROC_D = [0.15, 0.2, 0.11], CROC_B = [0.62, 0.6, 0.42];

export function buildCroc() {
  const m = new ModelDef('croc', { radius: 0.55, height: 0.6 });
  const body = m.part('body', [0, 0.24, 0]);
  const b = body.g('snake');
  ellipsoid(b, [0, 0.26, 0], [0.32, 0.15, 0.72], CROC, null, 5, 10);
  ellipsoid(b, [0, 0.17, 0], [0.28, 0.08, 0.66], CROC_B, null, 4, 9); // belly
  for (let k = 0; k < 9; k++) for (const s of [1, -1]) b.box(0.1 * s, 0.4, -0.62 + k * 0.15, 0.06, 0.05, 0.08, CROC_D); // back scutes
  const head = m.part('head', [0, 0.27, 0.66], 'body');
  const hg = head.g('snake');
  ellipsoid(hg, [0, 0.3, 0.8], [0.2, 0.11, 0.18], CROC, null, 5, 8);
  ellipsoid(hg, [0, 0.29, 1.12], [0.12, 0.065, 0.32], CROC, null, 4, 8); // long snout
  for (const s of [1, -1]) {
    ellipsoid(hg, [0.09 * s, 0.4, 0.84], [0.05, 0.04, 0.05], CROC_D, null, 3, 5); // eye bumps
    head.g('catEye').box(0.09 * s, 0.42, 0.88, 0.035, 0.015, 0.02, W);
    for (let k = 0; k < 6; k++) tube(head.g('bone'), [0.1 * s, 0.26, 0.92 + k * 0.08], [0.1 * s, 0.21, 0.93 + k * 0.08], 0.012, 0.002, W, 4); // upper teeth
  }
  ellipsoid(hg, [0, 0.33, 1.4], [0.05, 0.03, 0.04], CROC_D, null, 3, 5); // nostrils
  const jaw = m.part('jaw', [0, 0.24, 0.82], 'head');
  ellipsoid(jaw.g('snake'), [0, 0.22, 1.1], [0.11, 0.04, 0.32], CROC_B, null, 4, 8);
  for (const s of [1, -1]) for (let k = 0; k < 5; k++) tube(jaw.g('bone'), [0.08 * s, 0.23, 0.95 + k * 0.09], [0.08 * s, 0.28, 0.96 + k * 0.09], 0.011, 0.002, W, 4);
  // tail in three parts so it can sweep
  const TP = [[0, 0.24, -0.66], [0, 0.22, -1.05], [0, 0.2, -1.42], [0, 0.18, -1.8]];
  for (let i = 0; i < 3; i++) {
    const tp = m.part('tail' + i, TP[i], i ? 'tail' + (i - 1) : 'body');
    tube(tp.g('snake'), TP[i], TP[i + 1], 0.2 - i * 0.06, 0.14 - i * 0.05, CROC, 8);
    for (let k = 0; k < 3; k++) tp.g('snake').box(0, TP[i][1] + 0.14 - i * 0.04, TP[i][2] - 0.08 - k * 0.12, 0.04, 0.06, 0.07, CROC_D);
  }
  for (const [s, z] of [[1, 0.42], [-1, 0.42], [1, -0.42], [-1, -0.42]]) {
    const n = (s > 0 ? 'L' : 'R') + (z > 0 ? 'F' : 'B');
    const lg = m.part('leg' + n, [0.28 * s, 0.2, z], 'body');
    beam(lg.g('snake'), [0.28 * s, 0.2, z], [0.48 * s, 0.1, z + 0.05], 0.09, 0.08, CROC);
    beam(lg.g('snake'), [0.48 * s, 0.1, z + 0.05], [0.52 * s, 0.02, z + 0.12], 0.07, 0.07, CROC_D);
    ellipsoid(lg.g('snake'), [0.54 * s, 0.02, z + 0.17], [0.07, 0.025, 0.08], CROC_D, null, 3, 5);
  }
  m.pose((A, P) => {
    const t = A.t, s = A.state, a = A.attack, mv = A.move, ph = gait(A, 7), sw = Math.sin(ph);
    let jaw = 0.04, headX = 0, bodyY = sw * 0.12 * mv, tail = -sw * 0.35 * mv + Math.sin(t * 0.8) * 0.12;
    if (s === 'wind') { const k = easeInOut(Math.min(1, a)); jaw = 0.75 * k; headX = -0.25 * k; tail = 0.4 * Math.sin(t * 9) * k; }
    else if (s === 'lunge') { const k = Math.min(1, a); jaw = 0.75 * (1 - seg(k, 0.55, 0.8)); headX = -0.25 + 0.3 * k; }
    else if (s === 'recover') { jaw = 0.1; tail = Math.sin(t * 4) * 0.2; }
    if (A.hurt > 0) { jaw += 0.3 * A.hurt; headX -= 0.2 * A.hurt; }
    P.rot('body', 0, bodyY);
    P.rot('head', headX, -bodyY * 0.6).rot('jaw', jaw);
    for (let i = 0; i < 3; i++) P.rot('tail' + i, 0, tail * (0.6 + i * 0.3));
    const legs = [['LF', 0], ['RB', 0], ['RF', Math.PI], ['LB', Math.PI]];
    for (const [n, o] of legs) P.rot('leg' + n, 0, Math.sin(ph + o) * 0.5 * mv, Math.max(0, Math.cos(ph + o)) * 0.25 * mv * (n[0] === 'L' ? 1 : -1));
  });
  return m;
}

// ------------------------------------------------------------------ Bennu firebird
const FEATHER = [0.95, 0.42, 0.1], FEATHER_D = [0.7, 0.16, 0.06], FEATHER_L = [1.0, 0.75, 0.3];

export function buildBennu() {
  const m = new ModelDef('bennu', { radius: 0.5, height: 0.9 });
  const body = m.part('body', [0, 0, 0]);
  const b = body.g('fur');
  ellipsoid(b, [0, 0, 0], [0.13, 0.14, 0.3], FEATHER, null, 5, 9);
  polytube(b, [[0, 0.06, 0.2], [0, 0.22, 0.28], [0, 0.32, 0.36]], 0.045, FEATHER_L, 6); // neck
  ellipsoid(b, [0, 0.35, 0.42], [0.06, 0.06, 0.09], FEATHER_L, null, 4, 7);
  beam(body.g('gold'), [0, 0.34, 0.48], [0, 0.31, 0.7], 0.035, 0.03, W); // long beak
  for (const s of [1, -1]) body.g('eyeGlow').box(0.045 * s, 0.37, 0.46, 0.02, 0.015, 0.015, W);
  beam(b, [0, 0.38, 0.38], [0, 0.48, 0.18], 0.025, 0.008, FEATHER_D, [1, 0, 0]); // two-plume crest
  beam(b, [0, 0.38, 0.36], [0, 0.44, 0.14], 0.02, 0.008, FEATHER_D, [1, 0, 0]);
  for (let k = 0; k < 5; k++) beam(b, [0, 0.02, -0.25], [(k - 2) * 0.07, -0.05, -0.62], 0.05, 0.01, k % 2 ? FEATHER_D : FEATHER, [0, 1, 0]); // tail
  for (const s of [1, -1]) beam(body.g('leather'), [0.05 * s, -0.1, -0.1], [0.06 * s, -0.25, -0.5], 0.015, 0.015, [0.2, 0.12, 0.08]); // trailing legs
  for (const s of [1, -1]) {
    const w = m.part(s > 0 ? 'wingL' : 'wingR', [0.1 * s, 0.05, 0.05], 'body');
    const wg = w.g('fur');
    for (let k = 0; k < 6; k++) {
      const tip = [(0.35 + k * 0.1) * s, 0.06 - k * 0.01, 0.05 - k * 0.07];
      beam(wg, [0.1 * s, 0.05, 0.08 - k * 0.04], tip, 0.09 - k * 0.006, 0.012, k < 2 ? FEATHER_L : k < 4 ? FEATHER : FEATHER_D, [0, 1, 0]);
    }
    ellipsoid(w.g('spiritFire'), [0.72 * s, 0.03, -0.25], [0.18, 0.04, 0.12], [0.5, 0.5, 0.5], null, 3, 6); // burning tips
  }
  const fire = m.part('fire', [0, 0, 0], 'body');
  ellipsoid(fire.g('spiritFire'), [0, 0, -0.45], [0.16, 0.06, 0.22], [0.5, 0.5, 0.5], null, 3, 6);
  ellipsoid(fire.g('spiritFire'), [0, 0.02, 0], [0.18, 0.18, 0.34], [0.25, 0.25, 0.25], null, 4, 8);
  m.pose((A, P) => {
    const t = A.t, s = A.state, a = A.attack;
    let flap = Math.sin(t * 9) * 0.7, pitch = 0, sweep = 0;
    if (s === 'dive') { flap = 0.1 * Math.sin(t * 20); pitch = 0.45; sweep = 0.9; }
    else if (s === 'wind') { const k = Math.min(1, a); flap = Math.sin(t * 16) * 0.9; pitch = -0.3 * k; }
    if (A.hurt > 0) pitch -= 0.4 * A.hurt;
    P.rot('body', pitch);
    P.rot('wingL', 0, sweep * 0.8, -flap).rot('wingR', 0, -sweep * 0.8, flap);
    const f = 1 + 0.2 * Math.sin(t * 13);
    P.scale('fire', f, f, f).glowPart('fire', s === 'dive' ? 1.5 : 0.3);
  });
  return m;
}

// ------------------------------------------------------------------ golden ushabti
export function buildUshabti() {
  const m = new ModelDef('ushabti', { radius: 0.5, height: 2.0 });
  const body = m.part('body', [0, 0.1, 0]);
  const b = body.g('gold');
  b.box(0, 0.08, 0, 0.62, 0.16, 0.62, [0.85, 0.85, 0.85]); // base block
  b.cylinder(0, 0.16, 0, 0.24, 0.3, 1.0, W, null, 12); // mummiform body, feet together
  ellipsoid(b, [0, 1.25, 0.02], [0.3, 0.24, 0.2], W, null, 5, 10); // chest and shoulders
  // columns of lapis-inlaid text down the front, a band at the knees
  for (const x of [-0.08, 0, 0.08]) body.g('lapis').box(x, 0.62, 0.27, 0.035, 0.8, 0.02, W);
  tube(body.g('lapis'), [0, 0.45, 0], [0, 0.5, 0], 0.27, 0.27, W, 12);
  // broad collar
  ellipsoid(body.g('lapis'), [0, 1.4, 0.04], [0.3, 0.06, 0.2], W, null, 3, 10);
  ellipsoid(body.g('gold'), [0, 1.43, 0.04], [0.27, 0.045, 0.17], W, null, 3, 10);
  const head = m.part('head', [0, 1.5, 0], 'body');
  const hg = head.g('gold');
  ellipsoid(hg, [0, 1.65, 0.03], [0.14, 0.16, 0.14], W, null, 5, 8);
  for (let k = 0; k < 5; k++) head.g(k % 2 ? 'lapis' : 'gold').cylinder(0, 1.62 + k * 0.05, -0.01, 0.2 - k * 0.025, 0.19 - k * 0.025, 0.05, W, null, 10, k === 4);
  for (const s of [1, -1]) {
    for (let k = 0; k < 4; k++) head.g(k % 2 ? 'lapis' : 'gold').box(0.17 * s, 1.6 - k * 0.07, 0.06, 0.08, 0.065, 0.1, W); // lappets
    head.g('sphinxEye').box(0.05 * s, 1.68, 0.16, 0.04, 0.018, 0.02, W);
  }
  head.g('lapis').box(0, 1.47, 0.12, 0.05, 0.12, 0.05, W); // false beard
  // arms crossed on the chest, a hoe in each fist; raised together to slam
  for (const s of [1, -1]) {
    const arm = m.part(s > 0 ? 'armL' : 'armR', [0.28 * s, 1.35, 0], 'body');
    const ag = arm.g('gold');
    tube(ag, [0.28 * s, 1.36, 0], [0.24 * s, 1.08, 0.12], 0.075, 0.065, W, 8);
    beam(ag, [0.24 * s, 1.08, 0.12], [-0.08 * s, 1.22, 0.24], 0.1, 0.1, W);
    ellipsoid(ag, [-0.1 * s, 1.23, 0.25], [0.07, 0.07, 0.07], W, null, 4, 6);
    beam(arm.g('wood'), [-0.1 * s, 1.0, 0.27], [-0.1 * s, 1.45, 0.27], 0.035, 0.035, W);
    arm.g('lapis').box(-0.1 * s, 1.45, 0.33, 0.06, 0.05, 0.14, W);
  }
  m.pose((A, P) => {
    const t = A.t, s = A.state, a = A.attack, mv = A.move;
    // it shuffles forward in little hops, rocking side to side
    const hop = Math.abs(Math.sin(t * 6)) * 0.08 * mv;
    let arms = 0, rootY = hop, lean = 0;
    if (s === 'wind') { const k = easeInOut(Math.min(1, a)); arms = -2.6 * k; lean = -0.15 * k; rootY += 0.1 * k; }
    else if (s === 'slam') { const k = easeOut(Math.min(1, a * 3)); arms = -2.6 + 2.9 * k; lean = 0.2 * k; rootY -= 0.08 * k; }
    else if (s === 'recover') arms = 0.3 * (1 - Math.min(1, a));
    if (A.hurt > 0) lean -= 0.1 * A.hurt;
    P.move('root', 0, rootY, 0).rot('root', lean, 0, Math.sin(t * 6) * 0.07 * mv);
    P.rot('armL', arms).rot('armR', arms).rot('head', 0, Math.sin(t * 0.7) * 0.15);
  });
  return m;
}

// ------------------------------------------------------------------ Anubis sentinel
const JACKAL = [0.08, 0.07, 0.07], DARK_SKIN = [0.18, 0.13, 0.11];

export function buildAnubis() {
  const m = new ModelDef('anubis', { radius: 0.45, height: 2.2 });
  for (const s of [1, -1]) {
    const leg = m.part(s > 0 ? 'legL' : 'legR', [0.12 * s, 0.95, 0]);
    tube(leg.g('skin'), [0.12 * s, 0.95, 0], [0.12 * s, 0.5, 0.02], 0.085, 0.065, DARK_SKIN, 8);
    tube(leg.g('skin'), [0.12 * s, 0.5, 0.02], [0.12 * s, 0.08, 0], 0.065, 0.05, DARK_SKIN, 8);
    leg.g('gold').box(0.12 * s, 0.04, 0.06, 0.1, 0.05, 0.24, W); // gilded sandal
    tube(leg.g('gold'), [0.12 * s, 0.2, 0], [0.12 * s, 0.25, 0], 0.06, 0.06, W, 8); // anklet
  }
  const torso = m.part('torso', [0, 0.95, 0]);
  torso.g('linen').cylinder(0, 0.72, 0, 0.3, 0.2, 0.32, LINEN, null, 12); // pleated kilt
  for (let k = 0; k < 6; k++) torso.g('gold').box(-0.12 + k * 0.05, 0.85, 0.24, 0.012, 0.25, 0.01, W);
  tube(torso.g('gold'), [0, 1.0, 0], [0, 1.06, 0], 0.21, 0.21, W, 12); // belt
  ellipsoid(torso.g('skin'), [0, 1.33, 0], [0.26, 0.3, 0.16], DARK_SKIN, null, 5, 10);
  ellipsoid(torso.g('lapis'), [0, 1.55, 0.03], [0.28, 0.07, 0.18], W, null, 3, 10); // broad collar
  ellipsoid(torso.g('gold'), [0, 1.58, 0.03], [0.25, 0.05, 0.15], W, null, 3, 10);
  const head = m.part('head', [0, 1.62, 0], 'torso');
  const hg = head.g('basalt');
  ellipsoid(hg, [0, 1.78, 0], [0.13, 0.14, 0.14], JACKAL, null, 5, 8);
  tube(hg, [0, 1.76, 0.08], [0, 1.71, 0.4], 0.075, 0.03, JACKAL, 7);
  hg.box(0, 1.7, 0.4, 0.04, 0.03, 0.03, W);
  for (const s of [1, -1]) {
    hg.pyramid(0.075 * s, 1.88, -0.02, 0.08, 0.26, JACKAL);
    head.g('gold').pyramid(0.075 * s, 1.9, 0.0, 0.04, 0.16, W);
    head.g('cursedGlow').box(0.055 * s, 1.81, 0.12, 0.035, 0.016, 0.02, W);
  }
  for (const s of [1, -1]) {
    const arm = m.part(s > 0 ? 'armL' : 'armR', [0.3 * s, 1.5, 0], 'torso');
    tube(arm.g('skin'), [0.3 * s, 1.5, 0], [0.33 * s, 1.18, 0.02], 0.07, 0.06, DARK_SKIN, 8);
    tube(arm.g('gold'), [0.33 * s, 1.2, 0.02], [0.33 * s, 1.12, 0.03], 0.065, 0.065, W, 8); // armlet
    tube(arm.g('skin'), [0.33 * s, 1.15, 0.02], [0.33 * s, 0.9, 0.07], 0.055, 0.048, DARK_SKIN, 8);
    ellipsoid(arm.g('skin'), [0.33 * s, 0.86, 0.08], [0.05, 0.06, 0.05], DARK_SKIN, null, 3, 6);
  }
  // ankh in the left hand
  const ankh = m.part('ankh', [0.33, 0.86, 0.08], 'armL');
  beam(ankh.g('gold'), [0.33, 0.86, 0.1], [0.33, 0.66, 0.1], 0.03, 0.03, W);
  beam(ankh.g('gold'), [0.26, 0.82, 0.1], [0.4, 0.82, 0.1], 0.03, 0.03, W);
  tube(ankh.g('gold'), [0.33, 0.88, 0.1], [0.33, 0.98, 0.1], 0.04, 0.04, W, 8, false);
  // the was-sceptre in the right hand: forked foot, Set-animal head
  const staff = m.part('staff', [-0.33, 0.86, 0.08], 'armR');
  const sg = staff.g('gold');
  tube(sg, [-0.33, 0.1, 0.1], [-0.33, 2.15, 0.1], 0.025, 0.025, W, 6);
  for (const s of [1, -1]) beam(sg, [-0.33, 0.1, 0.1], [-0.33 + 0.05 * s, 0.0, 0.1], 0.025, 0.025, W);
  beam(sg, [-0.33, 2.15, 0.1], [-0.33, 2.2, 0.32], 0.05, 0.04, W);
  staff.g('cursedGlow').box(-0.33, 2.19, 0.33, 0.04, 0.04, 0.04, W);

  m.pose((A, P) => {
    const t = A.t, s = A.state, a = A.attack, mv = A.move, ph = gait(A, 7), sw = Math.sin(ph);
    let armR = -0.15 + sw * 0.2 * mv, staffX = 0, torsoX = 0.04 * mv, rootY = 0, lunge = 0;
    if (s === 'wind') { const k = easeInOut(Math.min(1, a)); armR = -0.15 + 0.5 * k; staffX = 1.55 * k; torsoX -= 0.12 * k; }
    else if (s === 'thrust') { const k = easeOut(Math.min(1, a * 2)); armR = 0.35 - 1.7 * k; staffX = 1.55; torsoX += 0.25 * k; lunge = 0.15 * k; }
    else if (s === 'recover') { const k = Math.min(1, a); staffX = 1.55 * (1 - k); armR = -1.35 * (1 - k); }
    // sinking into the shadows and rising from them somewhere else
    if (s === 'sink') rootY = -2.3 * easeInOut(Math.min(1, a));
    else if (s === 'rise') rootY = -2.3 * (1 - easeOut(Math.min(1, a)));
    if (A.hurt > 0) torsoX -= 0.25 * A.hurt;
    P.move('root', 0, rootY + Math.abs(Math.cos(ph)) * 0.03 * mv, lunge);
    P.rot('legL', sw * 0.5 * mv).rot('legR', -sw * 0.5 * mv);
    P.rot('torso', torsoX, sw * 0.06 * mv).rot('head', -torsoX * 0.5, Math.sin(t * 0.5) * 0.25);
    P.rot('armR', armR).rot('armL', -sw * 0.2 * mv - 0.15).rot('staff', staffX);
  });
  return m;
}
