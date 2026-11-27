// Tomb beasts: the cobra, and the guardian hound and cat that sit as stone
// statues until someone comes close, then crack open into living animals.
// Each guardian has a stone variant ('dog_statue' / 'cat_statue') built from
// the same shapes, so the swap at the end of the wake lines up exactly.

import { ModelDef, beam, tube, ellipsoid, polytube, xf, hash, gait, seg, easeInOut, easeOut, flare } from './rig.js';

const W = [1, 1, 1];

// ------------------------------------------------------------------ cobra
// Slithers stretched out in an S-wave; coils up with its front third raised
// and the hood spread only to strike or spit. Facing +Z, ~0.8 tall reared.
const SCALE_DARK = [0.2, 0.18, 0.1];
const SCALE_MID = [0.34, 0.3, 0.16];
const SCALE_BAND = [0.62, 0.52, 0.3];
const BELLY = [0.78, 0.68, 0.44];

// The body is a chain of short segments. Each frame they are laid along one of
// two paths, blended by anim.coil (0..1, smoothed by gameplay):
//   coil 0 - slithering: stretched out behind the head in a travelling S-wave,
//            the head carried low and forward, hood folded
//   coil 1 - coiled: wound in a flat spiral with the front third raised and
//            the hood spread, ready to strike or spit
const SEGS = 16, SEG_LEN = 0.09;
const segRadius = (i) => 0.062 - (i / SEGS) * 0.045;

/** Coil path: joint positions [x, y, z] from the neck base inward (arc-length spaced). */
function coilJoints() {
  const pts = [];
  let a = 0, r = 0.26;
  const cz = -0.06;
  for (let i = 0; i <= SEGS; i++) {
    pts.push([Math.sin(a) * r, 0.055 + (1 - r / 0.26) * 0.07, cz + Math.cos(a) * r]);
    // step one segment length along the spiral; the radius shrinks as it winds in
    const da = SEG_LEN / Math.max(0.06, r);
    a += da;
    r = Math.max(0.06, r - 0.013);
  }
  return pts;
}

export function buildCobra() {
  const m = new ModelDef('cobra', { radius: 0.35, height: 0.8 });
  const COIL = coilJoints();
  // rest layout: a straight line behind the neck base (z = 0.2), so moves are offsets from here
  const REST = [];
  for (let i = 0; i < SEGS; i++) REST.push([0, 0.055, 0.2 - (i + 0.5) * SEG_LEN]);
  for (let i = 0; i < SEGS; i++) {
    const part = m.part('seg' + i, REST[i]);
    const g = part.g('snake');
    const [x, y, z] = REST[i], r0 = segRadius(i), r1 = segRadius(i + 1);
    // overlap a little so the joints never open up
    tube(g, [x, y, z + SEG_LEN * 0.62], [x, y, z - SEG_LEN * 0.62], r0, r1, i % 3 === 1 ? SCALE_BAND : i % 2 ? SCALE_DARK : SCALE_MID, 7);
    ellipsoid(g, [x, y - r0 * 0.55, z], [r0 * 0.75, r0 * 0.35, SEG_LEN * 0.5], BELLY, null, 3, 5);
  }

  // neck: rises from the front of the body and curves to the head
  const neck = m.part('neck', [0, 0.06, 0.2]);
  const ng = neck.g('snake');
  const pts = [[0, 0.06, 0.2], [0, 0.26, 0.2], [0, 0.44, 0.17], [0, 0.6, 0.15], [0, 0.7, 0.19]];
  for (let i = 0; i < pts.length - 1; i++) tube(ng, pts[i], pts[i + 1], 0.062 - i * 0.006, 0.056 - i * 0.006, i % 2 ? SCALE_DARK : SCALE_MID, 7);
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

  const J = []; for (let i = 0; i <= SEGS; i++) J.push([0, 0, 0]);
  m.pose((A, P) => {
    const t = A.t, s = A.state, a = A.attack, mv = A.move;
    const c = typeof A.coil === 'number' && A.coil === A.coil ? Math.max(0, Math.min(1, A.coil)) : 1;
    const cc = c * c * (3 - 2 * c);
    // travelling wave: crests run from head to tail, faster when moving
    const phase = t * (4 + 9 * mv);
    for (let i = 0; i <= SEGS; i++) {
      const d = i * SEG_LEN;
      const amp = 0.13 * Math.min(1, 0.25 + d / 0.5) * (0.35 + 0.65 * Math.max(mv, 0.3));
      const sx = Math.sin(d * 7.5 - phase) * amp, sz = 0.2 - d;
      const k = COIL[i];
      J[i][0] = sx + (k[0] - sx) * cc;
      J[i][1] = 0.05 + (k[1] - 0.05) * cc;
      J[i][2] = sz + (k[2] - sz) * cc;
    }
    for (let i = 0; i < SEGS; i++) {
      const a0 = J[i], a1 = J[i + 1], R = REST[i];
      const dx = a0[0] - a1[0], dy = a0[1] - a1[1], dz = a0[2] - a1[2];
      const yaw = Math.atan2(dx, dz), pitch = -Math.atan2(dy, Math.hypot(dx, dz));
      P.rot('seg' + i, pitch, yaw, 0).move('seg' + i, (a0[0] + a1[0]) / 2 - R[0], (a0[1] + a1[1]) / 2 - R[1], (a0[2] + a1[2]) / 2 - R[2]);
    }
    // the neck follows the front of the body: laid low and forward while slithering
    const lead = Math.sin(-phase) * 0.13 * 0.6 * (1 - cc);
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
    // slithering: neck nearly flat, head low and looking ahead, hood folded, tongue flicking
    const flat = 1 - cc;
    neckX = neckX * cc + 1.32 * flat;
    neckY = neckY * cc + Math.atan2(lead, 0.5) * flat;
    neckZ *= cc;
    hood = hood * cc + 0.3 * flat;
    if (flat > 0.5) jawOpen = Math.max(jawOpen, Math.sin(t * 9) > 0.85 ? 0.25 : 0);
    P.move('root', 0, 0, lunge);
    P.rot('neck', neckX, neckY, neckZ);
    P.scale('hood', hood, 1, 1);
    P.rot('head', -neckX * (0.6 * cc + 1.0 * flat), 0, 0);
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

// ------------------------------------------------------------------ sphinx
// The Great Sphinx of floor 4, carved after the one at Giza: a long recumbent
// lion of layered limestone with a pharaoh's head in a striped nemes, the nose
// broken away and only stubs left of the uraeus and beard. It lies like the
// court statues ('dormant') until woken, then stalks, pounces, rakes with a
// forepaw and breathes sand. Glowing cracks run through the stone once it
// lives, brighter in its second phase. Facing +Z, ~2.6 tall.
const SPX = [1.0, 0.84, 0.6], SPX_DARK = [0.8, 0.64, 0.44], SPX_FACE = [1.05, 0.9, 0.68];
const SPX_BAND = [0.92, 0.76, 0.54], SPX_GROOVE = [0.62, 0.48, 0.32], SPX_PIT = [0.3, 0.23, 0.16];
const NEMES_A = [1.06, 0.9, 0.66], NEMES_B = [0.74, 0.58, 0.4];
const CRUMBLE = [0.85, 0.75, 0.6];

/**
 * Layered limestone: a mass built from stacked rounded courses that are
 * alternately proud and eroded back, like the soft and hard bands of the
 * real Sphinx's body. cy/hy = centre and half-height, rx/rz = mid radii.
 */
function strata(g, cx, cz, cy, hy, rx, rz, n) {
  ellipsoid(g, [cx, cy, cz], [rx * 0.9, hy * 0.98, rz * 0.94], SPX_GROOVE, null, 6, 12); // eroded core
  for (let k = 0; k < n; k++) {
    const y = cy - hy + (k + 0.5) * (2 * hy / n), v = (y - cy) / hy;
    const prof = Math.sqrt(Math.max(0.12, 1 - v * v));
    const proud = k % 2 === 0 ? 1 : 0.95;
    ellipsoid(g, [cx, y, cz], [rx * prof * proud, hy / n * 1.15, rz * (0.82 + 0.18 * prof) * proud], k % 2 ? SPX_BAND : SPX, null, 3, 14);
  }
}

export function buildSphinx() {
  const m = new ModelDef('sphinx', { radius: 1.05, height: 2.7 });
  const ST = 'statueStone';
  // body pivots at the hips: a long, flat-backed lion in weathered courses
  const body = m.part('body', [0, 1.0, -0.9]);
  const b = body.g(ST);
  strata(b, 0, -0.2, 1.1, 0.42, 0.5, 1.22, 7); // barrel
  strata(b, 0, 0.68, 1.2, 0.46, 0.55, 0.46, 7); // deep lion chest
  ellipsoid(b, [0, 1.5, -0.25], [0.36, 0.06, 1.1], SPX, null, 3, 12); // flat back
  ellipsoid(b, [0, 0.78, -0.1], [0.38, 0.1, 0.95], SPX_GROOVE, null, 3, 10); // belly
  for (const s of [1, -1]) {
    // haunches and shoulder blades, each in two weathered courses
    ellipsoid(b, [0.34 * s, 1.05, -0.95], [0.26, 0.3, 0.5], SPX, null, 5, 10);
    ellipsoid(b, [0.36 * s, 0.85, -0.95], [0.24, 0.16, 0.44], SPX_BAND, null, 4, 10);
    ellipsoid(b, [0.4 * s, 1.32, 0.6], [0.2, 0.26, 0.34], SPX, null, 5, 9);
    // erosion pits and fissures along the flanks
    for (let k = 0; k < 4; k++) {
      const z = -0.9 + k * 0.5 + (k % 2) * 0.12, y = 1.0 + ((k * 37) % 5) * 0.08;
      ellipsoid(b, [0.47 * s, y, z], [0.03, 0.035 + (k % 2) * 0.02, 0.08], SPX_PIT, null, 3, 5);
    }
    beam(b, [0.5 * s, 1.18, -0.6], [0.49 * s, 1.0, -0.2], 0.012, 0.02, SPX_PIT, [s, 0, 0]);
  }
  // glowing cracks through the stone (hidden while dormant)
  const cracks = m.part('cracks', [0, 1.0, -0.9], 'body');
  const cg = cracks.g('sphinxGlow');
  const CR = [[0.5, 1.2, 0.1, 0.42, 0.9, -0.4], [-0.5, 1.1, 0.2, -0.45, 0.82, -0.3], [0.5, 1.4, 0.8, 0.36, 1.05, 1.05], [-0.48, 1.5, 0.75, -0.55, 1.1, 0.55], [0.2, 1.56, -0.6, 0.35, 1.4, -1.0], [-0.25, 1.56, -0.2, -0.4, 1.3, -0.65], [0.46, 1.25, -1.0, 0.5, 0.95, -1.25]];
  for (const [x0, y0, z0, x1, y1, z1] of CR) beam(cg, [x0, y0, z0], [x1, y1, z1], 0.035, 0.02, W, [x0 > 0 ? 1 : -1, 0, 0]);

  // head: a broad, flat-planed royal face under a striped nemes
  const head = m.part('head', [0, 1.75, 1.0], 'body');
  const hs = head.g(ST);
  tube(hs, [0, 1.4, 0.85], [0, 1.98, 1.1], 0.34, 0.27, SPX, 10);
  ellipsoid(hs, [0, 2.14, 1.18], [0.25, 0.3, 0.26], SPX_FACE, null, 6, 10);
  ellipsoid(hs, [0, 2.12, 1.34], [0.215, 0.26, 0.1], SPX_FACE, null, 5, 10); // face plane
  for (const s of [1, -1]) {
    ellipsoid(hs, [0.12 * s, 2.06, 1.38], [0.085, 0.09, 0.06], SPX_FACE, null, 4, 7); // cheeks
    // almond eyes under heavy lids, glowing once it wakes
    ellipsoid(hs, [0.09 * s, 2.2, 1.42], [0.06, 0.028, 0.025], SPX_PIT, null, 3, 7);
    ellipsoid(head.g('sphinxEye'), [0.09 * s, 2.2, 1.438], [0.038, 0.014, 0.012], W, null, 3, 6);
    beam(hs, [0.035 * s, 2.235, 1.44], [0.15 * s, 2.225, 1.42], 0.03, 0.022, SPX, [0, 0, 1]); // upper lids
    beam(hs, [0.03 * s, 2.27, 1.44], [0.16 * s, 2.255, 1.41], 0.03, 0.03, SPX_FACE, [0, 0, 1]); // brows
    // ears standing out in front of the nemes wings
    ellipsoid(hs, [0.235 * s, 2.17, 1.3], [0.035, 0.085, 0.055], SPX_FACE, null, 4, 6);
    ellipsoid(hs, [0.245 * s, 2.17, 1.315], [0.012, 0.055, 0.03], SPX_PIT, null, 3, 5);
  }
  // the broken nose: the bridge stops in a rough scar above the lip
  beam(hs, [0, 2.24, 1.445], [0, 2.15, 1.46], 0.05, 0.04, SPX_FACE, [0, 0, 1]);
  ellipsoid(hs, [0, 2.12, 1.45], [0.05, 0.035, 0.022], SPX_PIT, null, 3, 6);
  hs.box(0, 2.0, 1.37, 0.18, 0.06, 0.06, [0.2, 0.15, 0.1]); // mouth cavity (seen when the jaw drops)
  // nemes: forehead band, striped crown, flaring wings and the hanging lappets
  ellipsoid(hs, [0, 2.31, 1.2], [0.29, 0.045, 0.285], NEMES_A, null, 3, 14);
  for (let k = 0; k < 5; k++) {
    const r0 = 0.3 * Math.sqrt(1 - (k / 5.4) ** 2), r1 = 0.3 * Math.sqrt(1 - ((k + 1) / 5.4) ** 2);
    hs.cylinder(0, 2.33 + k * 0.045, 1.16, r0, r1, 0.045, k % 2 ? NEMES_B : NEMES_A, null, 14, false);
  }
  ellipsoid(hs, [0, 2.36, 1.16], [0.285, 0.21, 0.285], NEMES_A, null, 6, 14); // rounded crown under the stripes
  for (const s of [1, -1]) {
    // the wings: stepped stripes flaring out from the temples to the shoulders
    for (let k = 0; k < 8; k++) {
      const y = 2.3 - k * 0.075, x = 0.27 + k * 0.03;
      hs.box(0, 0, 0, 0.14, 0.07, 0.26 - k * 0.006, k % 2 ? NEMES_B : NEMES_A, xf(x * s, y, 1.18, 0, 0, -0.3 * s));
    }
    // lappets falling forward onto the chest
    for (let k = 0; k < 5; k++) hs.box(0.3 * s, 1.88 - k * 0.07, 1.27, 0.15 - k * 0.006, 0.062, 0.08, k % 2 ? NEMES_B : NEMES_A);
  }
  // back of the nemes, gathered into a queue down the neck
  for (let k = 0; k < 6; k++) hs.box(0, 2.25 - k * 0.09, 0.96 - k * 0.025, 0.56 - k * 0.07, 0.085, 0.14, k % 2 ? NEMES_B : NEMES_A);
  tube(hs, [0, 1.76, 0.82], [0, 1.45, 0.7], 0.08, 0.06, NEMES_B, 6);
  // the uraeus has broken off its brow: only a stump remains
  hs.box(0, 0, 0, 0.05, 0.08, 0.04, SPX_DARK, xf(0, 2.35, 1.46, 0.3, 0, 0));
  // jaw with the chin and the stub of the false beard: drops open to roar and breathe sand
  const jaw = m.part('jaw', [0, 2.0, 1.32], 'head');
  ellipsoid(jaw.g(ST), [0, 1.96, 1.37], [0.135, 0.065, 0.07], SPX_FACE, null, 4, 8);
  jaw.g(ST).box(0, 2.01, 1.43, 0.11, 0.012, 0.02, SPX_PIT); // lips
  jaw.g(ST).box(0, 1.87, 1.38, 0.08, 0.12, 0.07, SPX_DARK);
  ellipsoid(jaw.g(ST), [0, 1.81, 1.38], [0.045, 0.03, 0.04], SPX_PIT, null, 3, 5); // broken end

  // legs: front pair from the chest (children of the body), back pair from the root.
  // The Sphinx's forepaws are long and stretched; each has four carved toes.
  const toes = (g, x, y, z, w, len) => {
    for (let c = 0; c < 4; c++) {
      const tx = x + (c - 1.5) * w;
      ellipsoid(g, [tx, y, z], [w * 0.55, 0.065, len], SPX, null, 3, 6);
      ellipsoid(g, [tx + w * 0.5, y + 0.02, z - len * 0.4], [0.008, 0.05, len * 0.5], SPX_GROOVE, null, 2, 4); // grooves
    }
  };
  for (const s of [1, -1]) {
    const L = s > 0 ? 'L' : 'R', x = 0.34 * s;
    const fl = m.part('legF' + L, [x, 1.05, 0.78], 'body');
    const fg = fl.g(ST);
    ellipsoid(fg, [x, 0.9, 0.76], [0.21, 0.3, 0.24], SPX, null, 5, 8); // upper arm
    tube(fg, [x, 0.8, 0.8], [x, 0.4, 0.86], 0.19, 0.15, SPX, 9);
    tube(fg, [x, 0.42, 0.86], [x, 0.14, 0.88], 0.155, 0.15, SPX_BAND, 9);
    ellipsoid(fg, [x, 0.65, 0.64], [0.12, 0.12, 0.08], SPX_DARK, null, 3, 6); // elbow
    ellipsoid(fg, [x, 0.12, 1.06], [0.19, 0.12, 0.36], SPX_DARK, null, 4, 9); // long paw
    toes(fg, x, 0.09, 1.36, 0.085, 0.11);
    for (let c = 0; c < 4; c++) tube(fl.g('bone'), [x + (c - 1.5) * 0.085, 0.1, 1.45], [x + (c - 1.5) * 0.09, 0.03, 1.52], 0.022, 0.004, [0.9, 0.85, 0.7], 4);
    ellipsoid(fg, [x - 0.15 * s, 0.2, 0.9], [0.04, 0.05, 0.06], SPX, null, 3, 5); // dewclaw
    const bl = m.part('legB' + L, [x * 1.1, 1.05, -0.9]);
    const bg = bl.g(ST), bx = x * 1.1;
    ellipsoid(bg, [bx, 0.82, -0.98], [0.21, 0.34, 0.38], SPX, null, 5, 9); // thigh
    tube(bg, [bx, 0.58, -1.12], [bx, 0.38, -1.2], 0.16, 0.12, SPX_BAND, 8); // hock
    tube(bg, [bx, 0.4, -1.18], [bx, 0.14, -1.02], 0.12, 0.13, SPX, 8);
    ellipsoid(bg, [bx, 0.11, -0.86], [0.17, 0.11, 0.28], SPX_DARK, null, 4, 8);
    toes(bg, bx, 0.08, -0.64, 0.075, 0.09);
  }
  // tail curling forward along the right haunch, as carved at Giza
  const tail = m.part('tail', [0, 1.2, -1.15], 'body');
  polytube(tail.g(ST), [[0, 1.22, -1.2], [-0.14, 0.95, -1.5], [-0.34, 0.6, -1.52], [-0.52, 0.32, -1.3], [-0.6, 0.24, -0.95]], 0.07, SPX, 7);
  ellipsoid(tail.g(ST), [-0.6, 0.24, -0.82], [0.1, 0.1, 0.16], SPX_DARK, null, 4, 6);

  m.pose((A, P) => {
    const t = A.t, s = A.state, a = A.attack, mv = A.move;
    let lie = s === 'dormant' ? 1 : s === 'waking' ? 1 - easeInOut(seg(a, 0.35, 1)) : 0;
    if (s === 'dying') lie = easeInOut(seg(a, 0, 0.6));
    const walk = mv * (1 - lie), ph = gait(A, 5.5), sw = Math.sin(ph);
    let rootY = -0.62 * lie + Math.abs(sw) * 0.04 * walk, bodyX = 0, headX = 0, jaw = 0.02;
    let fL = -1.45 * lie + sw * 0.5 * walk, fR = -1.45 * lie - sw * 0.5 * walk;
    let bL = -1.25 * lie - sw * 0.45 * walk, bR = -1.25 * lie + sw * 0.45 * walk;
    let raiseR = 0, tailX = -0.5 * lie + Math.sin(t * 1.6) * 0.15 * (1 - lie);
    const tailY = Math.sin(t * 1.1) * 0.3 * (1 - lie);
    if (s === 'waking') {
      const shake = Math.sin(t * 60) * 0.03 * (1 - seg(a, 0.5, 1));
      P.rot('root', 0, shake, shake);
      jaw = 0.5 * seg(a, 0.45, 0.8) * (1 - seg(a, 0.9, 1));
      headX = -0.3 * seg(a, 0.45, 0.8) * (1 - seg(a, 0.9, 1));
    } else if (s === 'crouch') {
      // pounce telegraph: low and coiled
      const k = easeInOut(Math.min(1, a));
      rootY -= 0.3 * k; bodyX += 0.12 * k; headX -= 0.1 * k; fL -= 0.3 * k; fR -= 0.3 * k; bL -= 0.5 * k; bR -= 0.5 * k; tailX -= 0.4 * k; jaw = 0.3 * k;
    } else if (s === 'leap') {
      const k = flare(Math.min(1, a));
      rootY += 0.6 * k; bodyX -= 0.2 * k; fL -= 1.0; fR -= 1.0; bL += 0.8; bR += 0.8; jaw = 0.7; tailX -= 0.5;
    } else if (s === 'swipeWind') {
      // right forepaw raised high, then the rake down
      const k = easeInOut(Math.min(1, a / 0.8)), hit = seg(a, 0.8, 1);
      bodyX -= 0.25 * k * (1 - hit); raiseR = -2.0 * k * (1 - hit) + 0.3 * hit; headX = 0.1 * k; jaw = 0.4 * k;
      rootY += 0.1 * k * (1 - hit);
    } else if (s === 'breathWind' || s === 'breath') {
      const k = s === 'breath' ? 1 : easeInOut(Math.min(1, a));
      headX = -0.3 * k + (s === 'breath' ? 0.35 : 0); jaw = 0.9 * k; bodyX -= 0.08 * k;
    } else if (s === 'roar') {
      headX = -0.45 * flare(a); jaw = 1.0 * flare(a); bodyX -= 0.15 * flare(a);
    }
    if (s === 'dying') { P.tint = CRUMBLE; rootY -= 0.4 * seg(a, 0.5, 1); jaw = 0.6; headX = 0.4 * a; }
    if (A.hurt > 0) { bodyX -= 0.1 * A.hurt; jaw += 0.2 * A.hurt; }
    P.move('root', 0, rootY, 0);
    P.rot('body', bodyX);
    P.rot('head', headX - bodyX + Math.sin(t * 0.8) * 0.04 * (1 - lie), tailY * 0.4 * (1 - walk));
    P.rot('jaw', jaw);
    P.rot('legFL', fL - bodyX).rot('legFR', fR - bodyX + raiseR, 0, raiseR ? -0.25 : 0);
    P.rot('legBL', bL).rot('legBR', bR);
    P.rot('tail', tailX, tailY);
    // the cracks only burn once it lives; brighter in phase 2 and while winding up
    if (s === 'dormant') P.hide('cracks');
    else {
      const winding = s === 'crouch' || s === 'breathWind' || s === 'swipeWind' ? a : 0;
      P.glowPart('cracks', Math.max(0.01, (s === 'waking' ? a : 1) * ((A.bossPhase === 2 ? 2.2 : 1) + 1.5 * winding)));
    }
  });
  return m;
}
