// The player: a pith-hat explorer with a bronze khopesh (right hand, -X)
// and a torch (left hand, +X). ~1.7 units tall, facing +Z.
//
// Rotation sign cheat-sheet (used throughout the model files):
//   rx > 0 tips the top of a part forward (+Z) / swings a hanging limb back.
//   ry > 0 turns +Z toward +X.   rz > 0 lifts a limb that points toward +X.

import { ModelDef, beam, tube, ellipsoid, polyline, seg, easeOut, easeInOut, gait, stage3, xf } from './rig.js';

const W = [1, 1, 1];
const SHIRT = [0.96, 0.76, 0.5];
const SHIRT_DARK = [0.78, 0.58, 0.36];
const TROUSER = [0.6, 0.52, 0.4];
const TROUSER_DARK = [0.5, 0.43, 0.33];
const HAT = [0.66, 0.5, 0.32];
const HAT_DARK = [0.55, 0.41, 0.26];
const SOLE = [0.5, 0.5, 0.5];
// leather-material shades
const BOOT = [1, 1, 1], BOOT_CUFF = [0.75, 0.62, 0.52], LACE = [1.7, 1.5, 1.25], BELT = [0.7, 0.7, 0.7];
const SATCHEL = [0.95, 0.85, 0.75], SATCHEL_FLAP = [0.7, 0.6, 0.5], GLOVE = [0.85, 0.7, 0.6];
const HAIR = [0.6, 0.5, 0.45], BROW = [0.45, 0.38, 0.33], BAND = [0.6, 0.5, 0.45];
// cloth-material shades
const SCARF = [1.05, 0.25, 0.18], SCARF_DARK = [0.8, 0.18, 0.14], FEATHER = [1.1, 1.05, 0.95], EYE_WHITE = [1.1, 1.1, 1.1];
// skin-material shades
const STUBBLE = [0.8, 0.72, 0.68], LIP = [0.85, 0.62, 0.6];

const HAND_Y = 0.77;

export function buildPlayer(weapon = 'khopesh') {
  const m = new ModelDef(weapon === 'khopesh' ? 'player' : `player_${weapon}`, { radius: 0.4, height: 1.75 });

  // Legs: hip joint at y 0.8. Tapered trousers, knee patches, laced boots.
  for (const s of [1, -1]) {
    const x = 0.12 * s;
    const leg = m.part(s > 0 ? 'legL' : 'legR', [x, 0.8, 0]);
    const lc = leg.g('cloth'), ll = leg.g('leather');
    tube(lc, [x, 0.84, 0], [x, 0.52, 0.012], 0.1, 0.082, TROUSER, 10);
    tube(lc, [x, 0.53, 0.012], [x, 0.32, 0.02], 0.08, 0.072, TROUSER, 10);
    ellipsoid(lc, [x, 0.52, 0.07], [0.06, 0.06, 0.03], TROUSER_DARK, null, 4, 6); // knee patch
    lc.box(x + 0.085 * s, 0.66, 0, 0.012, 0.22, 0.05, TROUSER_DARK); // side seam
    // boot: shaft, folded cuff, rounded toe, heel and sole, laces up the front
    tube(ll, [x, 0.36, 0.02], [x, 0.1, 0.025], 0.088, 0.095, BOOT, 10);
    tube(ll, [x, 0.335, 0.02], [x, 0.385, 0.02], 0.1, 0.104, BOOT_CUFF, 10);
    ellipsoid(ll, [x, 0.075, 0.1], [0.095, 0.075, 0.175], BOOT, null, 5, 9);
    ll.box(x, 0.02, 0.06, 0.2, 0.04, 0.33, SOLE);
    ll.box(x, 0.05, -0.06, 0.17, 0.06, 0.08, SOLE); // heel
    for (let k = 0; k < 4; k++) ll.box(x, 0.15 + k * 0.05, 0.112 - k * 0.002, 0.07, 0.012, 0.012, LACE);
  }

  // Torso: rounded shirt over a broad chest, button placket and flapped pockets,
  // a red neckerchief, belt with a bronze buckle, satchel on the left hip on a
  // crossing strap, and a canteen on the back.
  const torso = m.part('torso', [0, 0.8, 0]);
  const cl = torso.g('cloth'), le = torso.g('leather');
  ellipsoid(cl, [0, 0.87, 0], [0.235, 0.11, 0.15], TROUSER, null, 5, 10); // seat of the trousers
  ellipsoid(cl, [0, 1.05, 0], [0.235, 0.2, 0.15], SHIRT, null, 6, 12); // waist
  ellipsoid(cl, [0, 1.2, 0.005], [0.27, 0.13, 0.165], SHIRT, null, 6, 12); // chest
  for (const s of [1, -1]) ellipsoid(cl, [0.25 * s, 1.24, 0], [0.1, 0.075, 0.1], SHIRT, null, 4, 8); // shoulders
  ellipsoid(cl, [0, 1.12, -0.11], [0.2, 0.17, 0.06], SHIRT_DARK, null, 4, 8); // sweat-dark back
  cl.box(0, 1.08, 0.157, 0.035, 0.36, 0.012, SHIRT_DARK); // placket
  for (let k = 0; k < 4; k++) torso.g('bone').box(0, 0.96 + k * 0.08, 0.166, 0.018, 0.018, 0.008, [0.9, 0.85, 0.75]); // buttons
  for (const s of [1, -1]) {
    cl.box(0.11 * s, 1.17, 0.162, 0.1, 0.09, 0.015, SHIRT_DARK); // pocket
    cl.box(0.11 * s, 1.215, 0.17, 0.11, 0.03, 0.015, SHIRT); // flap
    // open collar points
    cl.box(0, 0, 0, 0.09, 0.035, 0.06, SHIRT_DARK, xf(0.06 * s, 1.31, 0.09, 0.4, 0, -0.5 * s));
  }
  // neckerchief: a knotted red scarf with a tail hanging at the back
  tube(torso.g('cloth'), [0, 1.3, -0.01], [0, 1.34, 0], 0.11, 0.1, SCARF, 10);
  ellipsoid(torso.g('cloth'), [0.03, 1.29, 0.1], [0.04, 0.035, 0.03], SCARF, null, 3, 6);
  beam(torso.g('cloth'), [0.03, 1.29, 0.11], [0.06, 1.19, 0.14], 0.05, 0.012, SCARF_DARK, [0, 0, 1]);
  torso.g('skin').cylinder(0, 1.3, 0, 0.065, 0.06, 0.08, W, null, 8); // neck
  // belt and buckle
  tube(le, [0, 0.885, 0], [0, 0.94, 0], 0.245, 0.245, BELT, 14);
  torso.g('bronze').box(0, 0.912, 0.248, 0.075, 0.06, 0.02, W);
  torso.g('leather').box(0, 0.912, 0.256, 0.04, 0.03, 0.01, BELT);
  for (const s of [1, -1]) le.box(0.17 * s, 0.912, 0.19, 0.03, 0.065, 0.02, BELT); // loops
  // satchel strap across the chest and back, satchel on the left hip
  beam(le, [-0.2, 1.3, 0.155], [0.24, 0.9, 0.16], 0.055, 0.02, W, [0, 0, 1]);
  beam(le, [-0.2, 1.3, -0.15], [0.24, 0.9, -0.15], 0.055, 0.02, W, [0, 0, 1]);
  ellipsoid(le, [0.3, 0.86, 0.02], [0.065, 0.12, 0.14], SATCHEL, null, 4, 8);
  le.box(0.33, 0.93, 0.02, 0.06, 0.09, 0.27, SATCHEL_FLAP);
  torso.g('bronze').box(0.365, 0.9, 0.02, 0.012, 0.035, 0.045, W);
  // canteen on the back right, slung from the belt
  torso.g('bronze').cylinder(0, -0.02, 0, 0.075, 0.075, 0.04, W, xf(-0.17, 0.9, -0.19, Math.PI / 2, 0, 0), 10);
  ellipsoid(torso.g('cloth'), [-0.17, 0.9, -0.21], [0.08, 0.08, 0.035], [0.55, 0.5, 0.4], null, 4, 8);

  // Head: rounded face with brows, eyes, nose, ears, a stubbled jaw and hair
  // under a broad fedora-style hat with a band and a feather.
  const head = m.part('head', [0, 1.34, 0], 'torso');
  const sk = head.g('skin');
  ellipsoid(sk, [0, 1.49, 0.01], [0.135, 0.15, 0.14], W, null, 6, 10);
  ellipsoid(sk, [0, 1.41, 0.04], [0.105, 0.07, 0.1], STUBBLE, null, 4, 8); // stubbled jaw
  ellipsoid(sk, [0, 1.47, 0.142], [0.022, 0.035, 0.03], W, null, 3, 5); // nose
  for (const s of [1, -1]) {
    ellipsoid(sk, [0.135 * s, 1.48, 0], [0.022, 0.04, 0.03], W, null, 3, 5); // ears
    head.g('cloth').box(0.05 * s, 1.505, 0.128, 0.04, 0.022, 0.012, EYE_WHITE);
    head.g('basalt').box(0.05 * s, 1.505, 0.135, 0.02, 0.022, 0.008, W);
    head.g('leather').box(0.05 * s, 1.535, 0.13, 0.055, 0.014, 0.014, BROW); // brows
  }
  sk.box(0, 1.435, 0.128, 0.05, 0.012, 0.01, LIP);
  ellipsoid(head.g('leather'), [0, 1.52, -0.05], [0.14, 0.12, 0.12], HAIR, null, 5, 8); // hair at the back
  for (const s of [1, -1]) head.g('leather').box(0.12 * s, 1.5, 0.02, 0.03, 0.08, 0.08, HAIR); // sideburns
  const hat = head.g('cloth');
  hat.cylinder(0, 1.56, 0, 0.37, 0.36, 0.025, HAT, null, 18); // brim
  hat.cylinder(0, 1.585, 0, 0.17, 0.15, 0.13, HAT, null, 14); // crown
  ellipsoid(hat, [0, 1.715, 0], [0.15, 0.03, 0.13], HAT_DARK, null, 3, 10); // pinched top
  hat.box(0, 1.72, 0.09, 0.05, 0.02, 0.06, HAT_DARK); // front pinch
  head.g('leather').cylinder(0, 1.59, 0, 0.176, 0.168, 0.045, BAND, null, 14, false);
  beam(head.g('cloth'), [-0.16, 1.61, -0.02], [-0.2, 1.72, -0.1], 0.03, 0.006, FEATHER, [1, 0, 0]); // feather

  // Arms: shoulder joints at y 1.25. Sleeves rolled to the elbow, bare
  // forearms, a leather wrist guard, gloved fists.
  for (const s of [1, -1]) {
    const x = 0.33 * s;
    const arm = m.part(s > 0 ? 'armL' : 'armR', [x, 1.25, 0], 'torso');
    const ac = arm.g('cloth');
    tube(ac, [x - 0.02 * s, 1.27, 0], [x, 1.03, 0], 0.075, 0.068, SHIRT, 9);
    tube(ac, [x, 1.05, 0], [x, 0.98, 0], 0.08, 0.08, SHIRT_DARK, 9); // rolled cuff
    tube(arm.g('skin'), [x, 0.99, 0], [x, 0.83, 0.01], 0.052, 0.044, W, 8); // forearm
    tube(arm.g('leather'), [x, 0.87, 0.01], [x, 0.81, 0.012], 0.05, 0.05, GLOVE, 8); // wrist guard
    ellipsoid(arm.g('leather'), [x, HAND_Y, 0.02], [0.055, 0.06, 0.058], GLOVE, null, 4, 7); // fist
    ellipsoid(arm.g('leather'), [x - 0.04 * s, HAND_Y + 0.01, 0.05], [0.022, 0.03, 0.022], GLOVE, null, 3, 5); // thumb
  }

  // Weapon in the right hand (-X). Grip at the hand; blades point forward (+Z)
  // and lie in the horizontal plane so their shape reads from the top camera.
  const hx = -0.33, hz = 0.01;
  const sword = m.part('sword', [hx, HAND_Y, hz], 'armR');
  if (weapon === 'knuckles') {
    // Brass knuckles: a chunky ring of four studs over the fist.
    const k = sword.g('bronze');
    k.box(hx, HAND_Y, hz + 0.08, 0.16, 0.12, 0.05, W);
    for (let i = 0; i < 4; i++) k.box(hx, HAND_Y + 0.045 - i * 0.03, hz + 0.115, 0.13, 0.022, 0.03, [1.2, 1.1, 0.9]);
    k.box(hx, HAND_Y - 0.075, hz + 0.02, 0.15, 0.03, 0.14, W);
  } else if (weapon === 'daggers') {
    // Twin daggers: a short straight blade in the hand, its twin sheathed on the belt.
    const d = sword.g('bronze');
    beam(sword.g('leather'), [hx, HAND_Y, hz - 0.06], [hx, HAND_Y, hz + 0.06], 0.04, 0.045, W);
    d.box(hx, HAND_Y, hz + 0.075, 0.12, 0.04, 0.03, W);
    polyline(d, [[hx, HAND_Y, hz + 0.09], [hx, HAND_Y, hz + 0.27], [hx, HAND_Y, hz + 0.38]], [0.06, 0.05], 0.022, [1.15, 1.1, 1.0], [0, 1, 0], 0.01);
    const sheath = torso.g('leather');
    sheath.box(-0.27, 0.86, 0.12, 0.05, 0.22, 0.06, [0.55, 0.42, 0.32]);
    torso.g('bronze').box(-0.27, 0.99, 0.12, 0.09, 0.03, 0.05, W);
    beam(torso.g('leather'), [-0.27, 1.0, 0.12], [-0.27, 1.1, 0.12], 0.035, 0.04, W);
  } else if (weapon === 'hatchet') {
    // Hatchet: wooden haft forward from the fist, bronze head hooking outward.
    tube(sword.g('wood'), [hx, HAND_Y, hz - 0.08], [hx, HAND_Y, hz + 0.42], 0.03, 0.032, W, 6);
    const hd = sword.g('bronze');
    hd.box(hx - 0.06, HAND_Y, hz + 0.36, 0.14, 0.05, 0.1, W);
    hd.box(hx - 0.15, HAND_Y, hz + 0.36, 0.06, 0.04, 0.2, [1.15, 1.05, 0.9]);
  } else if (weapon === 'staff') {
    // Pharaoh's Staff: a long gold rod banded with lapis, a winged sun disc
    // at the head and a forked foot, held forward like the other weapons.
    const gd = sword.g('gold');
    tube(gd, [hx, HAND_Y, hz - 0.42], [hx, HAND_Y, hz + 0.78], 0.026, 0.03, W, 8);
    for (const z of [-0.3, -0.05, 0.2, 0.45, 0.66]) tube(sword.g('lapis'), [hx, HAND_Y, hz + z], [hx, HAND_Y, hz + z + 0.04], 0.034, 0.034, W, 8);
    for (const s of [1, -1]) beam(gd, [hx, HAND_Y, hz - 0.42], [hx + 0.06 * s, HAND_Y, hz - 0.52], 0.03, 0.03, W); // forked foot
    // head: a gold ring holding the glowing disc, wings swept back to either side
    tube(gd, [hx, HAND_Y, hz + 0.78], [hx, HAND_Y, hz + 0.84], 0.05, 0.045, W, 8);
    const ringN = 12;
    for (let i = 0; i < ringN; i++) {
      const a0 = (i / ringN) * Math.PI * 2, a1 = ((i + 1) / ringN) * Math.PI * 2;
      beam(gd, [hx + Math.sin(a0) * 0.1, HAND_Y + Math.cos(a0) * 0.1, hz + 0.95], [hx + Math.sin(a1) * 0.1, HAND_Y + Math.cos(a1) * 0.1, hz + 0.95], 0.03, 0.03, W, [0, 0, 1]);
    }
    ellipsoid(sword.g('staffGem'), [hx, HAND_Y, hz + 0.95], [0.075, 0.075, 0.04], W, null, 5, 8);
    for (const s of [1, -1]) {
      for (let f = 0; f < 3; f++) beam(gd, [hx + 0.09 * s, HAND_Y + 0.02 - f * 0.03, hz + 0.9], [hx + (0.24 - f * 0.04) * s, HAND_Y + 0.07 - f * 0.05, hz + 0.84 - f * 0.03], 0.035, 0.012, W, [0, 0, 1]);
    }
    tube(gd, [hx, HAND_Y + 0.1, hz + 0.95], [hx, HAND_Y + 0.16, hz + 0.95], 0.02, 0.012, W, 6); // uraeus finial
  } else {
    // Khopesh: blade pointing forward and hooking outward.
    beam(sword.g('leather'), [hx, HAND_Y, hz - 0.08], [hx, HAND_Y, hz + 0.1], 0.045, 0.05, W);
    sword.g('bronze').box(hx, HAND_Y, hz - 0.09, 0.06, 0.06, 0.03, W);
    sword.g('bronze').box(hx, HAND_Y, hz + 0.11, 0.12, 0.05, 0.035, W);
    const curve = [[0, 0.12], [-0.01, 0.34], [-0.05, 0.5], [-0.13, 0.62], [-0.24, 0.67], [-0.33, 0.61]];
    polyline(sword.g('bronze'), curve.map(([dx, dz]) => [hx + dx, HAND_Y, hz + dz]),
      [0.06, 0.07, 0.085, 0.09, 0.075], 0.025, W, [0, 1, 0], 0.02);
  }

  // Torch in the left hand; kept upright by the pose (counter-rotated).
  const tx = 0.33;
  const torch = m.part('torch', [tx, HAND_Y, hz], 'armL');
  tube(torch.g('wood'), [tx, 0.66, 0.03], [tx, 1.12, 0.05], 0.03, 0.035, W, 6);
  torch.g('cloth').cylinder(tx, 1.06, 0.05, 0.055, 0.06, 0.12, [0.35, 0.28, 0.2], null, 6);
  const flame = m.part('flame', [tx, 1.16, 0.05], 'torch');
  const fg = flame.g('flame');
  fg.cylinder(tx, 1.13, 0.05, 0.085, 0, 0.36, [0.7, 0.7, 0.7], null, 6, false);
  fg.cylinder(tx, 1.14, 0.05, 0.05, 0, 0.24, W, null, 5, false);
  ellipsoid(fg, [tx, 1.2, 0.05], [0.08, 0.07, 0.08], [0.9, 0.9, 0.9], null, 4, 6);

  const st = [0, 0, 0];
  m.pose((A, P) => {
    const t = A.t, mv = A.move, ph = gait(A, 11), sw = Math.sin(ph);
    if (A.state === 'dead') {
      // Fallen on his back, arms out; torch still burning on the floor.
      P.rot('root', -1.45).move('root', 0, 0.15, -0.1);
      P.rot('armL', -0.4, 0, 0.6).rot('armR', -0.3, 0, -0.6).rot('head', -0.3, 0.4);
      P.rot('torch', 1.2);
      return;
    }

    let torsoRx = 0.1 * mv, torsoRy = sw * 0.08 * mv;
    let armLx = -0.75 - sw * 0.15 * mv, armLz = 0.12;
    let armRx = -0.35 + sw * 0.45 * mv, armRy = 0, armRz = 0;
    let swordRx = 0, rootZ = 0, rootY = Math.abs(Math.cos(ph)) * 0.045 * mv;
    let legL = sw * 0.65 * mv, legR = -sw * 0.65 * mv;

    if (A.state === 'dash') {
      torsoRx += 0.35; armLx += 0.4; armRx += 0.6; legL = 0.55; legR = -0.45; rootY -= 0.05;
    }

    // Three-stage swing: anticipation (0–.28), fast arc (.28–.5), recover (.5–1).
    // state 'attack2' = backhand (mirrored sweep), 'attack3' = overhead chop.
    const a = A.attack;
    if (a > 0 && a < 1) {
      st[0] = easeInOut(seg(a, 0, 0.28));
      st[1] = easeOut(seg(a, 0.28, 0.5));
      st[2] = easeInOut(seg(a, 0.5, 1));
      const w = st[0] * (1 - st[2]);
      if (A.state === 'attack3') {
        armRx = stage3(st, armRx, -2.75, -0.7);
        armRy = stage3(st, 0, -0.2, 0.1);
        swordRx = stage3(st, 0, 1.2, 1.5);
        torsoRx += stage3(st, 0, -0.15, 0.3);
        rootZ += stage3(st, 0, -0.04, 0.2);
        rootY += stage3(st, 0, 0, -0.06);
      } else {
        const back = A.state === 'attack2' ? -1 : 1;
        const from = back > 0 ? -1.4 : 1.0, to = back > 0 ? 1.1 : -1.4;
        armRx = stage3(st, armRx, -1.35, -1.45);
        armRy = stage3(st, 0, from, to);
        swordRx = stage3(st, 0, 1.35, 1.45);
        torsoRy += stage3(st, 0, from * 0.35, to * 0.45);
        torsoRx += stage3(st, 0, -0.05, 0.18);
        rootZ += stage3(st, 0, -0.03, 0.14);
        rootY -= 0.04 * st[0] * (1 - st[1]);
      }
      armLx += 0.3 * w;
    }

    // Staff ritual: the staff is thrust up over the head while the circle forms
    if (A.state === 'cast') {
      const k = easeInOut(Math.min(1, A.attack * 2.5));
      armRx = armRx * (1 - k) - 2.9 * k; armRy *= 1 - k; swordRx = swordRx * (1 - k) - 1.4 * k;
      armLx += 0.4 * k; torsoRx -= 0.12 * k;
    }

    // Hurt recoil: lean back, arms fling out.
    const h = A.hurt;
    if (h > 0) {
      torsoRx -= 0.45 * h; rootZ -= 0.12 * h; armRz -= 0.35 * h; armLz += 0.35 * h;
      P.rot('head', -0.3 * h);
    }

    P.move('root', 0, rootY, rootZ);
    P.rot('legL', legL).rot('legR', legR);
    P.rot('torso', torsoRx, torsoRy, 0).scale('torso', 1, 1 + 0.012 * Math.sin(t * 2.1), 1);
    P.rot('head', -torsoRx * 0.5, -torsoRy * 0.5);
    P.rot('armR', armRx, armRy, armRz);
    P.rot('armL', armLx, 0, armLz);
    P.rot('sword', swordRx);
    // thrown hatchet: the hand is empty until it comes back
    if (A.unarmed) P.scale('sword', 0.001, 0.001, 0.001);
    // Keep the torch upright regardless of arm/torso swing.
    P.rot('torch', -(armLx + torsoRx), 0, -armLz);
    // Flame flicker; trails back when running.
    const fl = 1 + 0.18 * Math.sin(t * 23) + 0.1 * Math.sin(t * 37 + 1);
    // the flame shrinks with the oil and is gone when the torch is out
    const fs = A.flame === undefined ? 1 : A.flame;
    if (fs <= 0.02) P.hide('flame');
    P.scale('flame', (1 - 0.3 * (fl - 1)) * fs, fl * fs, (1 - 0.3 * (fl - 1)) * fs);
    P.rot('flame', -0.3 * mv + 0.06 * Math.sin(t * 9), 0, 0.06 * Math.sin(t * 7));
  });
  return m;
}

/** The hatchet on its own, flying flat and spinning (drawn while thrown). */
export function buildHatchet() {
  const m = new ModelDef('hatchet', { radius: 0.35, height: 0.2 });
  const h = m.part('head', [0, 0, 0]);
  tube(h.g('wood'), [0, 0, -0.25], [0, 0, 0.25], 0.035, 0.035, W, 6);
  h.g('bronze').box(-0.07, 0, 0.19, 0.16, 0.06, 0.12, W);
  h.g('bronze').box(-0.17, 0, 0.19, 0.07, 0.05, 0.24, [1.15, 1.05, 0.9]);
  m.pose(() => {});
  return m;
}
