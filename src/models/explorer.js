// The player: a pith-hat explorer with a bronze khopesh (right hand, -X)
// and a torch (left hand, +X). ~1.7 units tall, facing +Z.
//
// Rotation sign cheat-sheet (used throughout the model files):
//   rx > 0 tips the top of a part forward (+Z) / swings a hanging limb back.
//   ry > 0 turns +Z toward +X.   rz > 0 lifts a limb that points toward +X.

import { ModelDef, beam, tube, ellipsoid, polyline, seg, easeOut, easeInOut, gait, stage3 } from './rig.js';

const W = [1, 1, 1];
const SHIRT = [0.96, 0.76, 0.5];
const SHIRT_DARK = [0.78, 0.58, 0.36];
const TROUSER = [0.6, 0.52, 0.4];
const HAT = [0.66, 0.5, 0.32];
const SOLE = [0.5, 0.5, 0.5];

const HAND_Y = 0.77;

export function buildPlayer(weapon = 'khopesh') {
  const m = new ModelDef(weapon === 'khopesh' ? 'player' : `player_${weapon}`, { radius: 0.4, height: 1.75 });

  // Legs: hip joint at y 0.8. Trousers + chunky boots.
  for (const s of [1, -1]) {
    const x = 0.12 * s;
    const leg = m.part(s > 0 ? 'legL' : 'legR', [x, 0.8, 0]);
    leg.g('cloth').box(x, 0.55, 0, 0.19, 0.5, 0.22, TROUSER);
    leg.g('leather').box(x, 0.17, 0.03, 0.21, 0.3, 0.29, W);
    leg.g('leather').box(x, 0.31, 0.03, 0.23, 0.05, 0.31, [0.75, 0.62, 0.52]); // boot cuff
    leg.g('leather').box(x, 0.025, 0.05, 0.23, 0.05, 0.33, SOLE);
  }

  // Torso: shirt, belt, crossing satchel strap, satchel on the left hip.
  const torso = m.part('torso', [0, 0.8, 0]);
  const cl = torso.g('cloth'), le = torso.g('leather');
  cl.box(0, 0.84, 0, 0.46, 0.14, 0.27, TROUSER);
  cl.box(0, 1.07, 0, 0.5, 0.46, 0.3, SHIRT);
  cl.box(0, 1.26, 0, 0.58, 0.1, 0.3, SHIRT);
  cl.box(0, 1.31, 0.02, 0.26, 0.05, 0.25, SHIRT_DARK); // collar
  cl.box(0.12, 1.16, 0.156, 0.12, 0.09, 0.02, SHIRT_DARK); // pockets
  cl.box(-0.12, 1.16, 0.156, 0.12, 0.09, 0.02, SHIRT_DARK);
  torso.g('skin').box(0, 1.34, 0, 0.12, 0.08, 0.12, W);
  le.box(0, 0.9, 0, 0.52, 0.07, 0.32, [0.7, 0.7, 0.7]);
  torso.g('bronze').box(0, 0.9, 0.165, 0.07, 0.06, 0.02, W);
  beam(le, [-0.2, 1.31, 0.158], [0.22, 0.9, 0.158], 0.06, 0.02, W, [0, 0, 1]);
  beam(le, [-0.2, 1.31, -0.158], [0.22, 0.9, -0.158], 0.06, 0.02, W, [0, 0, 1]);
  le.box(0.3, 0.86, 0.02, 0.1, 0.22, 0.26, [0.95, 0.85, 0.75]);
  le.box(0.31, 0.95, 0.02, 0.115, 0.07, 0.27, [0.7, 0.6, 0.5]);
  torso.g('bronze').box(0.36, 0.93, 0.02, 0.02, 0.04, 0.05, W);

  // Head + wide-brimmed hat (the hat is what you mostly see from above).
  const head = m.part('head', [0, 1.34, 0], 'torso');
  ellipsoid(head.g('skin'), [0, 1.48, 0.01], [0.15, 0.16, 0.15], W, null, 5, 8);
  head.g('skin').box(0, 1.46, 0.155, 0.04, 0.05, 0.04, W);
  head.g('basalt').box(0.055, 1.5, 0.14, 0.035, 0.035, 0.03, W);
  head.g('basalt').box(-0.055, 1.5, 0.14, 0.035, 0.035, 0.03, W);
  head.g('leather').box(0, 1.5, -0.07, 0.28, 0.14, 0.16, [0.6, 0.5, 0.45]); // hair
  head.g('cloth').cylinder(0, 1.56, 0, 0.36, 0.34, 0.035, HAT, null, 10);
  head.g('cloth').cylinder(0, 1.595, 0, 0.18, 0.15, 0.15, HAT, null, 8);
  head.g('leather').cylinder(0, 1.595, 0, 0.187, 0.181, 0.045, [0.6, 0.5, 0.45], null, 8, false);

  // Arms: shoulder joints at y 1.25. Rolled sleeves, bare forearms.
  for (const s of [1, -1]) {
    const x = 0.33 * s;
    const arm = m.part(s > 0 ? 'armL' : 'armR', [x, 1.25, 0], 'torso');
    arm.g('cloth').box(x, 1.1, 0, 0.15, 0.32, 0.16, SHIRT);
    arm.g('cloth').box(x, 0.97, 0, 0.165, 0.06, 0.175, SHIRT_DARK);
    arm.g('skin').box(x, 0.88, 0, 0.12, 0.14, 0.12, W);
    arm.g('skin').box(x, HAND_Y, 0.01, 0.13, 0.1, 0.13, W);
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
    P.scale('flame', 1 - 0.3 * (fl - 1), fl, 1 - 0.3 * (fl - 1));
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
