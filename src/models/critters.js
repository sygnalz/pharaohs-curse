// Small creatures: the tomb bat and the scarab beetle.

import { ModelDef, beam, ellipsoid, membrane, flare } from './rig.js';

const W = [1, 1, 1];
const FUR = [0.45, 0.38, 0.38];

// -------------------------------------------------------------------- bat
// Body floats at y ≈ 1.2 in model space (head height), so gameplay can keep
// the entity at y = 0 like everything else.
export function buildBat() {
  const m = new ModelDef('bat', { radius: 0.35, height: 1.45 });
  const Y = 1.2;
  const body = m.part('body', [0, Y, 0]);
  ellipsoid(body.g('leather'), [0, Y, -0.02], [0.12, 0.11, 0.16], FUR, null, 5, 7);
  ellipsoid(body.g('leather'), [0, Y + 0.04, 0.14], [0.085, 0.08, 0.085], FUR, null, 4, 7);
  for (const s of [1, -1]) {
    body.g('leather').pyramid(0.045 * s, Y + 0.08, 0.12, 0.05, 0.11, FUR);
    body.g('redEye').box(0.035 * s, Y + 0.055, 0.205, 0.03, 0.03, 0.02, W);
    body.g('bone').box(0.015 * s, Y - 0.005, 0.222, 0.012, 0.03, 0.012, W);
    beam(body.g('leather'), [0.04 * s, Y - 0.08, -0.12], [0.05 * s, Y - 0.14, -0.2], 0.02, 0.02, FUR);
  }
  body.g('leather').box(0, Y + 0.02, 0.215, 0.05, 0.04, 0.04, FUR);

  // Two-section wings so the tips can lag behind the flap.
  for (const s of [1, -1]) {
    const L = s > 0 ? 'L' : 'R';
    const X = (x) => x * s;
    const wing = m.part('wing' + L, [X(0.08), Y + 0.04, 0], 'body');
    membrane(wing.g('batWing'), [[X(0.08), Y + 0.04, 0.04], [X(0.36), Y + 0.07, 0.07], [X(0.36), Y + 0.02, -0.1], [X(0.22), Y, -0.14], [X(0.08), Y - 0.02, -0.1]], W);
    beam(wing.g('leather'), [X(0.08), Y + 0.04, 0.04], [X(0.37), Y + 0.075, 0.07], 0.03, 0.03, FUR);
    const tip = m.part('wingTip' + L, [X(0.36), Y + 0.07, 0.07], 'wing' + L);
    membrane(tip.g('batWing'), [[X(0.36), Y + 0.07, 0.07], [X(0.68), Y + 0.05, 0.02], [X(0.62), Y + 0.02, -0.12], [X(0.5), Y + 0.01, -0.2], [X(0.36), Y + 0.02, -0.1]], W);
    beam(tip.g('leather'), [X(0.36), Y + 0.07, 0.07], [X(0.68), Y + 0.05, 0.02], 0.02, 0.02, FUR);
    beam(tip.g('leather'), [X(0.36), Y + 0.07, 0.07], [X(0.62), Y + 0.02, -0.12], 0.015, 0.015, FUR);
  }

  m.pose((A, P) => {
    const t = A.t, f = Math.sin(t * 19), ft = Math.sin(t * 19 - 0.7);
    const dive = flare(A.attack);
    P.move('root', 0, Math.sin(t * 2.6) * 0.06 - f * 0.03 - 0.25 * dive, 0.35 * dive);
    P.rot('body', 0.15 * A.move + 0.5 * dive - 0.4 * A.hurt);
    // Wings sweep back during the bite dive.
    P.rot('wingL', 0, 0.6 * dive, 0.2 + f * 0.85).rot('wingTipL', 0, 0, ft * 0.55);
    P.rot('wingR', 0, -0.6 * dive, -(0.2 + f * 0.85)).rot('wingTipR', 0, 0, -ft * 0.55);
  });
  return m;
}

// ----------------------------------------------------------------- scarab
const LEG_NAMES = ['legL0', 'legL1', 'legL2', 'legR0', 'legR1', 'legR2'];

export function buildScarab() {
  const m = new ModelDef('scarab', { radius: 0.2, height: 0.18 });
  const body = m.part('body', [0, 0.08, 0]);
  ellipsoid(body.g('scarabShell'), [0, 0.085, -0.03], [0.11, 0.07, 0.14], W, null, 5, 8);
  ellipsoid(body.g('scarabShell'), [0, 0.08, 0.1], [0.085, 0.055, 0.05], [0.8, 0.85, 0.8], null, 4, 7);
  body.g('basalt').box(0, 0.152, -0.03, 0.012, 0.012, 0.22, W); // wing-case split
  ellipsoid(body.g('basalt'), [0, 0.055, 0.155], [0.06, 0.03, 0.04], W, null, 3, 6);
  for (const s of [1, -1]) body.g('basalt').box(0.03 * s, 0.05, 0.195, 0.02, 0.015, 0.03, W); // mandibles
  body.g('gold').box(0, 0.11, 0.135, 0.07, 0.012, 0.012, W); // glint on the pronotum edge

  const Z = [0.08, 0, -0.08], DZ = [0.06, 0, -0.07];
  for (let i = 0; i < 6; i++) {
    const s = i < 3 ? 1 : -1, k = i % 3;
    const leg = m.part(LEG_NAMES[i], [0.07 * s, 0.06, Z[k]], 'body');
    const knee = [0.13 * s, 0.075, Z[k] + DZ[k] * 0.5], foot = [0.18 * s, 0.0, Z[k] + DZ[k]];
    beam(leg.g('basalt'), [0.07 * s, 0.06, Z[k]], knee, 0.022, 0.022, W);
    beam(leg.g('basalt'), knee, foot, 0.018, 0.018, W);
  }

  m.pose((A, P) => {
    const t = A.t, speed = 0.3 + A.move, bite = flare(A.attack);
    for (let i = 0; i < 6; i++) {
      const s = i < 3 ? 1 : -1, k = i % 3;
      // Tripod gait: L0, R1, L2 move together, opposite to R0, L1, R2.
      const ph = t * 34 + ((k + (s > 0 ? 0 : 1)) % 2) * Math.PI;
      const lift = Math.max(0, Math.cos(ph)) * 0.35 * speed;
      P.rot(LEG_NAMES[i], 0, Math.sin(ph) * 0.45 * speed, lift * s);
    }
    P.move('root', 0, Math.abs(Math.sin(t * 34)) * 0.006 * A.move, 0.08 * bite);
    P.rot('root', 0, Math.sin(t * 13) * 0.06 * A.move, 0);
    P.rot('body', -0.3 * bite - 0.3 * A.hurt);
  });
  return m;
}
