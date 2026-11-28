// The Pharaoh's Staff ritual (dev weapon): a golden circle drawn on the floor
// around the caster, and the pulsating pillar of white-gold light it fires
// upward. Both are built at unit radius and scaled to the ritual's radius by
// the caller. Driven by anim.state ('form' | 'beam' | 'fade') and anim.attack
// (0..1 progress through that stage).

import { ModelDef, beam, tube, ellipsoid, easeOut, easeInOut } from './rig.js';

const W = [1, 1, 1];
const TAU = Math.PI * 2;

/** Flat ring of short beams lying on the floor (radius r, line width w). */
function ring(g, r, w, y, col, n = 48) {
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * TAU, a1 = ((i + 1) / n) * TAU;
    beam(g, [Math.sin(a0) * r, y, Math.cos(a0) * r], [Math.sin(a1) * r, y, Math.cos(a1) * r], w, 0.01, col, [0, 1, 0], 0.004);
  }
}

/** A small ankh lying flat, pointing outward from the centre at angle a. */
function ankh(g, r, a, s, y, col) {
  const ox = Math.sin(a), oz = Math.cos(a), px = Math.cos(a), pz = -Math.sin(a);
  const at = (u, v) => [ox * (r + u * s) + px * v * s, y, oz * (r + u * s) + pz * v * s];
  beam(g, at(-0.5, 0), at(0.25, 0), 0.07 * s * 4, 0.01, col); // shaft
  beam(g, at(0.12, -0.32), at(0.12, 0.32), 0.07 * s * 4, 0.01, col); // arms
  for (let k = 0; k < 10; k++) {
    // the loop
    const b0 = (k / 10) * TAU, b1 = ((k + 1) / 10) * TAU;
    beam(g, at(0.45 + Math.cos(b0) * 0.2, Math.sin(b0) * 0.15), at(0.45 + Math.cos(b1) * 0.2, Math.sin(b1) * 0.15), 0.06 * s * 4, 0.01, col);
  }
}

export function buildRitualCircle() {
  const m = new ModelDef('ritualCircle', { radius: 1.05, height: 0.2 });
  // outer band: a double ring with ankhs between, turning slowly one way
  const outer = m.part('outer', [0, 0, 0]);
  const og = outer.g('ritualGold');
  ring(og, 1.0, 0.05, 0.03, W, 64);
  ring(og, 0.86, 0.035, 0.03, [0.8, 0.8, 0.8], 64);
  for (let i = 0; i < 12; i++) ankh(og, 0.93, (i / 12) * TAU, 0.11, 0.03, W);
  for (let i = 0; i < 36; i++) {
    const a = (i / 36) * TAU;
    beam(og, [Math.sin(a) * 1.02, 0.03, Math.cos(a) * 1.02], [Math.sin(a) * 1.1, 0.03, Math.cos(a) * 1.1], 0.025, 0.01, [0.7, 0.7, 0.7]); // ticks
  }
  // inner band: a ring and an eight-pointed star of two squares, turning the other way
  const inner = m.part('inner', [0, 0, 0]);
  const ig = inner.g('ritualGold');
  ring(ig, 0.6, 0.04, 0.035, W, 48);
  for (const off of [0, Math.PI / 4]) {
    for (let i = 0; i < 4; i++) {
      const a0 = off + (i / 4) * TAU, a1 = off + ((i + 1) / 4) * TAU;
      beam(ig, [Math.sin(a0) * 0.6, 0.035, Math.cos(a0) * 0.6], [Math.sin(a1) * 0.6, 0.035, Math.cos(a1) * 0.6], 0.035, 0.01, [0.9, 0.9, 0.9]);
    }
  }
  ring(ig, 0.3, 0.035, 0.035, W, 32);
  // the eye at the centre: a sun disc that flares when the beam fires
  const core = m.part('core', [0, 0, 0]);
  const cg = core.g('ritualLight');
  ellipsoid(cg, [0, 0.03, 0], [0.18, 0.01, 0.18], W, null, 2, 16);
  ring(cg, 0.22, 0.03, 0.04, [0.7, 0.7, 0.7], 24);
  // a soft glow filling the circle
  const wash = m.part('wash', [0, 0, 0]);
  ellipsoid(wash.g('ritualGold'), [0, 0.02, 0], [1.0, 0.005, 1.0], [0.05, 0.05, 0.05], null, 2, 32);

  m.pose((A, P) => {
    const t = A.t, s = A.state, a = Math.max(0, Math.min(1, A.attack));
    // forming: the rings draw outward from the centre and spin up
    const grow = s === 'form' ? easeOut(a) : s === 'fade' ? 1 - easeInOut(a) : 1;
    const spin = s === 'form' ? 4 * (1 - a) + 0.6 : 0.6;
    P.scale('outer', grow, 1, grow).rot('outer', 0, t * spin, 0);
    P.scale('inner', Math.min(1, grow * 1.2), 1, Math.min(1, grow * 1.2)).rot('inner', 0, -t * spin * 1.4, 0);
    P.scale('wash', grow, 1, grow);
    const pulse = 0.5 + 0.5 * Math.sin(t * 9);
    P.scale('core', grow, 1, grow);
    if (s === 'beam') { P.glowPart('outer', 0.3 + 0.3 * pulse).glowPart('inner', 0.3 + 0.3 * pulse).glowPart('core', 0.5 + 0.5 * pulse); }
    else if (s === 'form') { P.glowPart('outer', a * 0.3).glowPart('inner', a * 0.3).glowPart('core', a * 0.4); }
  });
  return m;
}

export function buildRitualBeam() {
  // Unit radius, 7 tall. A white core inside a gold sheath, both open-ended
  // stacked rings that fade toward the top, with bright bands rushing upward.
  const H = 7;
  const m = new ModelDef('ritualBeam', { radius: 1.05, height: H });
  const sheath = m.part('sheath', [0, 0, 0]);
  const sg = sheath.g('ritualGold');
  const core = m.part('core', [0, 0, 0]);
  const cg = core.g('ritualLight');
  const N = 8;
  for (let i = 0; i < N; i++) {
    const y0 = (i / N) * H, y1 = ((i + 1) / N) * H, f = 1 - i / N;
    const c = 0.06 * f * f + 0.008;
    sg.cylinder(0, y0, 0, 1.0, 1.0, y1 - y0, [c, c, c], null, 32, false);
    const k = 0.16 * f * f + 0.02;
    cg.cylinder(0, y0, 0, 0.42, 0.42, y1 - y0, [k, k, k], null, 20, false);
  }
  // a hot flare where the beam meets the floor
  ellipsoid(cg, [0, 0.1, 0], [0.55, 0.25, 0.55], [0.22, 0.22, 0.22], null, 4, 16);
  // rising bands: rings that climb the column and fade out
  for (let i = 0; i < 3; i++) {
    const band = m.part('band' + i, [0, 0, 0]);
    tube(band.g('ritualLight'), [0, 0, 0], [0, 0.18, 0], 1.02, 1.02, [0.22, 0.22, 0.22], 32, false);
  }

  m.pose((A, P) => {
    const t = A.t, s = A.state, a = Math.max(0, Math.min(1, A.attack));
    const pulse = 0.5 + 0.5 * Math.sin(t * 11);
    // shoots up from the floor, pulses while it burns, then thins out
    const up = s === 'beam' ? easeOut(Math.min(1, a * 6)) : 1;
    const w = s === 'fade' ? 1 - easeInOut(a) : 1;
    P.scale('sheath', w * (0.94 + 0.06 * pulse), up, w * (0.94 + 0.06 * pulse));
    P.scale('core', w * (0.75 + 0.35 * pulse), up, w * (0.75 + 0.35 * pulse));
    P.glowPart('core', 0.4 + 0.6 * pulse).glowPart('sheath', 0.2 + 0.3 * pulse);
    for (let i = 0; i < 3; i++) {
      const k = ((t * 0.9 + i / 3) % 1);
      P.move('band' + i, 0, k * 6 * up, 0).scale('band' + i, w, 1, w).glowPart('band' + i, 0.6 * (1 - k));
      if (k > 0.95) P.hide('band' + i);
    }
  });
  return m;
}
