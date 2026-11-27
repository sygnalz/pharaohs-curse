// Tomb beasts: the cobra, and the guardian hound and cat that sit as stone
// statues until someone comes close, then crack open into living animals.
// Each guardian has a stone variant ('dog_statue' / 'cat_statue') built from
// the same shapes, so the swap at the end of the wake lines up exactly.

import { ModelDef, beam, tube, ellipsoid, polytube, hash, gait, seg, easeInOut, easeOut, flare } from './rig.js';

const W = [1, 1, 1];

// ------------------------------------------------------------------ cobra
// Coiled on the floor with its front third raised; the hood flares when it
// rears to strike or spit. Facing +Z, ~0.8 tall reared.
const SCALE_DARK = [0.2, 0.18, 0.1];
const SCALE_MID = [0.34, 0.3, 0.16];
const SCALE_BAND = [0.62, 0.52, 0.3];
const BELLY = [0.78, 0.68, 0.44];

export function buildCobra() {
  const m = new ModelDef('cobra', { radius: 0.35, height: 0.8 });
  // the coil: a flat spiral of tapering segments on the ground
  const coil = m.part('coil', [0, 0, 0]);
  const cg = coil.g('snake');
  let prev = null;
  const N = 26;
  for (let i = 0; i <= N; i++) {
    const k = i / N, a = k * Math.PI * 3.3 + 0.6, r = 0.08 + k * 0.24;
    const pt = [Math.sin(a) * r, 0.055 + (1 - k) * 0.05, Math.cos(a) * r - 0.06];
    if (prev) tube(cg, prev, pt, 0.025 + k * 0.035, 0.025 + (k + 1 / N) * 0.035, i % 3 ? SCALE_MID : SCALE_DARK, 6);
    prev = pt;
  }
  const base = prev; // where the raised neck leaves the coil (front)

  // neck: rises from the coil and curves forward to the head
  const neck = m.part('neck', [0, 0.08, 0.2], 'coil');
  const ng = neck.g('snake');
  const pts = [[0, 0.08, 0.2], [0, 0.26, 0.2], [0, 0.44, 0.17], [0, 0.6, 0.15], [0, 0.7, 0.19]];
  tube(ng, base, pts[0], 0.06, 0.058, SCALE_MID, 6);
  for (let i = 0; i < pts.length - 1; i++) tube(ng, pts[i], pts[i + 1], 0.058 - i * 0.006, 0.052 - i * 0.006, i % 2 ? SCALE_DARK : SCALE_MID, 7);
  for (let i = 0; i < 4; i++) ellipsoid(ng, [0, 0.16 + i * 0.13, 0.245 - i * 0.012], [0.04, 0.05, 0.02], BELLY, null, 3, 5); // belly plates

  // hood: a wide flattened shield behind the head, on its own part so it flares
  const hood = m.part('hood', [0, 0.55, 0.15], 'neck');
  const hg = hood.g('snake');
  ellipsoid(hg, [0, 0.56, 0.14], [0.17, 0.17, 0.025], SCALE_DARK, null, 5, 10);
  ellipsoid(hg, [0, 0.56, 0.166], [0.13, 0.14, 0.012], BELLY, null, 4, 8);
  for (let k = 0; k < 3; k++) hg.box(0, 0.47 + k * 0.07, 0.18, 0.12 - k * 0.02, 0.022, 0.008, SCALE_DARK); // throat bands
  hg.box(0, 0.6, 0.118, 0.1, 0.06, 0.01, SCALE_BAND); // spectacle mark on the back
  for (const s of [1, -1]) ellipsoid(hg, [0.05 * s, 0.6, 0.113], [0.025, 0.025, 0.006], SCALE_DARK, null, 3, 5);

  // head with a splitting mouth
  const head = m.part('head', [0, 0.7, 0.19], 'neck');
  const hd = head.g('snake');
  ellipsoid(hd, [0, 0.72, 0.25], [0.06, 0.04, 0.08], SCALE_DARK, null, 4, 7);
  hd.box(0, 0.745, 0.27, 0.07, 0.012, 0.08, SCALE_BAND);
  for (const s of [1, -1]) head.g('redEye').box(0.04 * s, 0.735, 0.28, 0.018, 0.018, 0.02, W);
  const jaw = m.part('jaw', [0, 0.705, 0.21], 'head');
  ellipsoid(jaw.g('snake'), [0, 0.7, 0.26], [0.05, 0.018, 0.07], BELLY, null, 3, 6);
  for (const s of [1, -1]) tube(jaw.g('bone'), [0.02 * s, 0.715, 0.3], [0.02 * s, 0.69, 0.31], 0.006, 0.001, W, 4); // fangs
  beam(jaw.g('redEye'), [0, 0.703, 0.3], [0, 0.7, 0.37], 0.01, 0.004, W); // tongue

  m.pose((A, P) => {
    const t = A.t, s = A.state, a = A.attack, mv = A.move;
    // idle: a slow hypnotic sway; moving: the coil ripples
    let neckX = Math.sin(t * 1.7) * 0.06, neckY = Math.sin(t * 1.1) * 0.25, neckZ = Math.sin(t * 1.3) * 0.08;
    let hood = 0.75 + 0.1 * Math.sin(t * 2), jawOpen = 0, lunge = 0;
    if (s === 'rear' || s === 'spitWind') {
      const k = easeInOut(Math.min(1, a));
      neckX = -0.45 * k; neckY *= 1 - k; hood = 0.75 + 0.45 * k; jawOpen = 0.35 * k;
    } else if (s === 'strike') {
      const k = easeOut(Math.min(1, a));
      neckX = -0.45 + 1.2 * k; neckY = 0; hood = 1.2; jawOpen = 0.8; lunge = 0.18 * k;
    } else if (s === 'spit') {
      neckX = -0.1; hood = 1.2; jawOpen = 0.7 * flare(a);
    } else if (s === 'recover') {
      neckX = 0.75 * (1 - Math.min(1, a)); hood = 0.9; jawOpen = 0.2;
    }
    if (A.hurt > 0) { neckX -= 0.4 * A.hurt; hood += 0.2 * A.hurt; }
    P.rot('coil', 0, Math.sin(t * 6) * 0.12 * mv, 0).move('coil', 0, 0, lunge);
    P.rot('neck', neckX, neckY, neckZ + Math.sin(t * 7) * 0.12 * mv);
    P.scale('hood', hood, 1, 1);
    P.rot('head', -neckX * 0.6, 0, 0);
    P.rot('jaw', jawOpen);
  });
  return m;
}

// -------------------------------------------------------------- guardians
// Shared quadruped: the slender temple hound (jackal-headed, tall ears) and
// the sacred cat. Built standing, facing +Z; 'statue' / 'sit' poses fold it
// into the seated temple-statue posture.
const KINDS = {
  dog: {
    S: 1, fur: [0.16, 0.13, 0.11], furLight: [0.32, 0.24, 0.16], snout: 0.22, ear: 0.3, earW: 0.1,
    tail: [[0, 0.6, -0.42], [0, 0.5, -0.56], [0, 0.36, -0.62], [0, 0.24, -0.6]], tailR: 0.035, eye: 'eyeGlow',
    legLen: 0.55, body: [0.15, 0.15, 0.4], chest: [0.16, 0.19, 0.19], headR: [0.095, 0.09, 0.12], bodyY: 0.62,
  },
  cat: {
    S: 0.62, fur: [0.55, 0.42, 0.26], furLight: [0.75, 0.62, 0.42], snout: 0.07, ear: 0.17, earW: 0.13,
    tail: [[0, 0.62, -0.42], [0, 0.5, -0.62], [0, 0.6, -0.82], [0, 0.82, -0.86], [0, 0.94, -0.76]], tailR: 0.04, eye: 'catEye',
    legLen: 0.52, body: [0.16, 0.16, 0.42], chest: [0.16, 0.18, 0.18], headR: [0.13, 0.12, 0.12], bodyY: 0.6,
  },
};
const STONE = [0.86, 0.8, 0.68], STONE_DARK = [0.66, 0.6, 0.5];

export function buildGuardian(kind, stone = false) {
  const K = KINDS[kind], S = K.S;
  const name = stone ? kind + '_statue' : kind;
  const m = new ModelDef(name, { radius: 0.45 * S + 0.1, height: 1.15 * S });
  const v = (x, y, z) => [x * S, y * S, z * S];
  const FUR = stone ? 'statueStone' : 'fur';
  const C = stone ? STONE : K.fur, CL = stone ? STONE_DARK : K.furLight;
  const EYE = stone ? 'basalt' : K.eye;
  const Y = K.bodyY;

  // body pivots at the hips so it can sit up
  const body = m.part('body', v(0, Y - 0.05, -0.3));
  const bg = body.g(FUR);
  ellipsoid(bg, v(0, Y, -0.05), K.body.map((r) => r * S), C, null, 5, 9);
  ellipsoid(bg, v(0, Y + 0.02, 0.22), K.chest.map((r) => r * S), C, null, 5, 8);
  ellipsoid(bg, v(0, Y - 0.04, -0.32), [0.14 * S, 0.14 * S, 0.14 * S], C, null, 4, 7); // haunch
  if (kind === 'cat' && !stone) {
    for (let k = 0; k < 5; k++) bg.box(...v(0, Y + 0.15, -0.3 + k * 0.12), 0.18 * S, 0.02 * S, 0.04 * S, CL); // tabby stripes
  }
  // neck + head (child of the body)
  const head = m.part('head', v(0, Y + 0.18, 0.32), 'body');
  const hg = head.g(FUR);
  tube(hg, v(0, Y + 0.05, 0.28), v(0, Y + 0.28, 0.4), 0.08 * S, 0.065 * S, C, 7);
  const hc = v(0, Y + 0.33, 0.44);
  ellipsoid(hg, hc, K.headR.map((r) => r * S), C, null, 5, 8);
  // snout (long for the hound, a short muzzle for the cat)
  tube(hg, v(0, Y + 0.31, 0.5), v(0, Y + 0.28, 0.52 + K.snout), 0.055 * S, 0.035 * S, CL, 6);
  hg.box(...v(0, Y + 0.3, 0.53 + K.snout), 0.04 * S, 0.035 * S, 0.03 * S, stone ? STONE_DARK : [0.05, 0.04, 0.04]); // nose
  for (const s of [1, -1]) {
    // tall pointed ears
    hg.pyramid(0.055 * s * S, (Y + 0.38) * S, 0.42 * S, K.earW * S, K.ear * S, C);
    head.g(EYE).box(...v(0.045 * s, Y + 0.36, 0.53), 0.035 * S, 0.022 * S, 0.015 * S, W);
  }
  // gold regalia: collar on both; an earring on the cat
  tube(head.g('gold'), v(0, Y + 0.1, 0.31), v(0, Y + 0.15, 0.34), 0.085 * S, 0.075 * S, W, 9);
  if (kind === 'cat') ellipsoid(head.g('gold'), v(0.07, Y + 0.42, 0.42), [0.018 * S, 0.018 * S, 0.018 * S], W, null, 3, 5);
  else head.g('gold').box(...v(0, Y + 0.08, 0.4), 0.06 * S, 0.06 * S, 0.02 * S, W); // collar pendant
  // jaw with fangs (opens to bite)
  const jaw = m.part('jaw', v(0, Y + 0.27, 0.48), 'head');
  jaw.g(FUR).box(...v(0, Y + 0.25, 0.5 + K.snout * 0.5), 0.07 * S, 0.025 * S, (0.06 + K.snout) * S, CL);
  for (const s of [1, -1]) tube(jaw.g(stone ? FUR : 'bone'), v(0.02 * s, Y + 0.27, 0.5 + K.snout), v(0.02 * s, Y + 0.23, 0.51 + K.snout), 0.008 * S, 0.001 * S, stone ? STONE : W, 4);

  // legs: front ones hang from the chest (children of the body), back ones from the root
  const L = K.legLen;
  for (const s of [1, -1]) {
    const x = 0.085 * s;
    const fl = m.part(s > 0 ? 'legFL' : 'legFR', v(x, Y - 0.02, 0.24), 'body');
    const fg = fl.g(FUR);
    tube(fg, v(x, Y - 0.02, 0.24), v(x, Y - L * 0.5, 0.26), 0.045 * S, 0.035 * S, C, 6);
    tube(fg, v(x, Y - L * 0.5, 0.26), v(x, 0.04, 0.25), 0.032 * S, 0.028 * S, CL, 6);
    fg.box(...v(x, 0.025, 0.28), 0.06 * S, 0.05 * S, 0.09 * S, CL);
    const bl = m.part(s > 0 ? 'legBL' : 'legBR', v(x * 1.15, Y - 0.05, -0.32));
    const lg = bl.g(FUR);
    ellipsoid(lg, v(x * 1.15, Y - 0.12, -0.33), [0.06 * S, 0.12 * S, 0.09 * S], C, null, 4, 6);
    tube(lg, v(x * 1.15, Y - 0.2, -0.36), v(x * 1.1, 0.2, -0.42), 0.04 * S, 0.03 * S, CL, 6);
    tube(lg, v(x * 1.1, 0.2, -0.42), v(x * 1.1, 0.04, -0.36), 0.028 * S, 0.025 * S, CL, 6);
    lg.box(...v(x * 1.1, 0.025, -0.33), 0.06 * S, 0.05 * S, 0.09 * S, CL);
  }
  // tail (child of the body)
  const tail = m.part('tail', v(...K.tail[0]), 'body');
  polytube(tail.g(FUR), K.tail.map((p) => v(...p)), K.tailR * S, C, 6);

  // the statue's low plinth (stone variant only)
  if (stone) {
    const pl = m.part('plinth');
    pl.g('statueStone').box(0, 0.015, -0.05 * S, 0.5 * S + 0.1, 0.03, 0.95 * S + 0.1, STONE_DARK);
    pl.g('gold').box(0, 0.032, -0.05 * S, 0.52 * S + 0.1, 0.008, 0.97 * S + 0.1, W);
  }

  m.pose((A, P) => {
    const t = A.t, s = A.state, a = A.attack, mv = A.move;
    const ph = gait(A, kind === 'cat' ? 13 : 11);
    let sit = s === 'statue' || s === 'sit' || s === 'wake' ? 1 : 0;
    if (s === 'wake') sit = 1 - easeInOut(seg(a, 0.6, 1)); // rises off its haunches as the stone falls away
    const run = mv * (1 - sit);
    let bodyX = -0.42 * sit, headX = 0.42 * sit, rootY = -0.1 * S * sit, rootZ = 0, jaw = 0;
    let legF = 0.42 * sit, legB = -1.0 * sit, tailX = 0.3 * sit;
    // running: bounding gait, front and back pairs alternate
    const sw = Math.sin(ph), cw = Math.cos(ph);
    const fL = sw * 0.8 * run, fR = Math.sin(ph + 0.6) * 0.8 * run, bL = -Math.sin(ph + 2.2) * 0.8 * run, bR = -Math.sin(ph + 2.8) * 0.8 * run;
    bodyX += cw * 0.08 * run; rootY += Math.abs(sw) * 0.05 * S * run;
    if (s === 'windup') {
      // crouch low, ready to pounce
      const k = easeInOut(Math.min(1, a));
      rootY -= 0.12 * S * k; bodyX += 0.12 * k; headX -= 0.15 * k; jaw = 0.4 * k;
      legF += 0.2 * k; legB -= 0.35 * k; tailX -= 0.3 * k;
    } else if (s === 'lunge') {
      // airborne: forelegs reach, hind legs kick back, jaws wide
      const k = flare(Math.min(1, a));
      rootY += 0.22 * S * k; bodyX -= 0.25 * k; headX += 0.1; jaw = 0.85;
      legF -= 1.0 * k; legB += 0.9 * k; tailX -= 0.4 * k; rootZ += 0.1 * k;
    } else if (s === 'swipe') {
      // the cat rears and rakes with a forepaw
      const k = flare(Math.min(1, a));
      bodyX -= 0.5 * k; headX += 0.3 * k; jaw = 0.6 * k; legF -= 1.6 * k;
    } else if (s === 'recover') jaw = 0.2;
    else if (s !== 'statue') jaw = 0.08 + 0.06 * Math.sin(t * 9) * (1 - sit); // panting
    if (s === 'wake') {
      // the stone shudders, then the beast shakes itself free
      const sh = Math.sin(t * 70) * 0.04 * (1 - seg(a, 0.5, 1));
      P.rot('root', 0, sh, sh * 0.6);
      jaw = 0.5 * seg(a, 0.4, 0.8);
    }
    if (A.hurt > 0) { bodyX -= 0.2 * A.hurt; jaw += 0.3 * A.hurt; }
    P.move('root', 0, rootY, rootZ);
    P.rot('body', bodyX);
    P.rot('head', headX + Math.sin(t * 1.3) * 0.05 * (1 - sit), Math.sin(t * 0.7) * 0.15 * (1 - sit) * (1 - run));
    P.rot('jaw', jaw);
    // front legs counter the body pitch so they stay planted while sitting
    P.rot('legFL', legF + fL).rot('legFR', legF + fR);
    if (sit > 0) P.scale('legFL', 1, 1 + 0.25 * sit, 1).scale('legFR', 1, 1 + 0.25 * sit, 1);
    P.rot('legBL', legB + bL).rot('legBR', legB + bR);
    P.rot('tail', tailX + Math.sin(t * (kind === 'cat' ? 2.2 : 5)) * 0.25 * (1 - sit), Math.sin(t * 3) * 0.3 * (1 - sit));
  });
  void hash; void beam;
  return m;
}
