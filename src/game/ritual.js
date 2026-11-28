// The Pharaoh's Staff ritual (dev weapon, right-click / R): a golden circle
// forms on the floor around the player, then fires a pulsating pillar of
// white-gold light straight up. Anything standing in the pillar dies at once,
// bosses included. The circle stays where it was cast; the player can walk
// out of it.

import { mat4FromTRS } from '../core/math.js';
import { WEAPONS } from './tuning.js';
import { killEnemy } from './combat.js';
import { sfx, shake } from './state.js';

const R = () => WEAPONS.staff.ritual;
const GOLD = [1.0, 0.82, 0.4], WHITE = [1.0, 0.95, 0.8];

/** Start a ritual if the staff is ready. Returns true if one began. */
export function tryRitual(g, p) {
  const T = R();
  if (p.ritual || (p.ritualCd || 0) > 0 || p.atk.step >= 0) return false;
  p.ritual = { x: p.x, z: p.z, t: 0, fired: false, kills: 0 };
  p.comboTimer = 0;
  sfx(g, 'ritual', p.x, p.z);
  g.particles.burst(p.x, 1.6, p.z, 14, 1.5, 0.6, 0.08, GOLD, { up: 1, drag: 2 });
  void T;
  return true;
}

/** Ritual stage for drawing: { state, attack } or null. */
function stage(r, T) {
  if (r.t < T.form) return ['form', r.t / T.form];
  if (r.t < T.form + T.beam) return ['beam', (r.t - T.form) / T.beam];
  return ['fade', Math.min(1, (r.t - T.form - T.beam) / T.fade)];
}

export function updateRitual(g, p, dt) {
  p.ritualCd = Math.max(0, (p.ritualCd || 0) - dt);
  const r = p.ritual;
  if (!r) return;
  const T = R();
  r.t += dt;
  const [s] = stage(r, T);
  const parts = g.particles;
  if (s === 'form') {
    // motes of gold spiral in along the ring as it is drawn
    for (let k = 0; k < 3; k++) {
      const a = Math.random() * Math.PI * 2, rr = T.radius * (0.3 + 0.7 * Math.random());
      parts.spawn(r.x + Math.sin(a) * rr, 0.1, r.z + Math.cos(a) * rr, 0, 0.6 + Math.random(), 0, 0.6, 0.07, 0.01, ...GOLD, 0.9);
    }
  } else if (s === 'beam') {
    if (!r.fired) {
      r.fired = true;
      sfx(g, 'holyBeam', r.x, r.z);
      shake(g, 0.6);
      g.fx.flash = Math.max(g.fx.flash || 0, 0.55);
      parts.burst(r.x, 0.3, r.z, 40, 6, 0.8, 0.12, WHITE, { up: 0.3, drag: 2 });
    }
    // everything inside the pillar dies
    for (const e of g.enemies) {
      if (e.dead || e.state === 'gone' || e.state === 'dying') continue;
      const dx = e.x - r.x, dz = e.z - r.z;
      if (dx * dx + dz * dz > (T.radius + (e.radius || 0.4) * 0.5) ** 2) continue;
      e.hittable = true;
      e.hp = 0;
      killEnemy(g, e);
      r.kills++;
      parts.burst(e.x, (e.y || 0) + (e.height || 1) * 0.5, e.z, 18, 3, 0.9, 0.1, GOLD, { up: 2, drag: 1.5 });
    }
    // light streaming up the column
    for (let k = 0; k < 5; k++) {
      const a = Math.random() * Math.PI * 2, rr = T.radius * Math.sqrt(Math.random());
      const c = Math.random() < 0.4 ? WHITE : GOLD;
      parts.spawn(r.x + Math.sin(a) * rr, 0.2 + Math.random() * 2, r.z + Math.cos(a) * rr, 0, 4 + Math.random() * 4, 0, 0.8, 0.09, 0.02, ...c, 0.8);
    }
  } else if (r.t >= T.form + T.beam + T.fade) {
    p.ritual = null;
    p.ritualCd = T.cooldown;
  }
}

export function drawRitual(g, out, takeMat, anim) {
  const p = g.player, r = p && p.ritual;
  if (!r) return;
  const T = R();
  const [s, a] = stage(r, T);
  anim.t = r.t; anim.move = 0; anim.hurt = 0; anim.state = s; anim.attack = a;
  g.models.draw('ritualCircle', mat4FromTRS(takeMat(), r.x, 0.01, r.z, 0, T.radius), anim, out);
  if (s !== 'form') g.models.draw('ritualBeam', mat4FromTRS(takeMat(), r.x, 0, r.z, 0, T.radius, 1, T.radius), anim, out);
}

export function ritualLights(g, push) {
  const p = g.player, r = p && p.ritual;
  if (!r) return;
  const T = R();
  const [s, a] = stage(r, T);
  const pulse = 0.85 + 0.15 * Math.sin(r.t * 11);
  const k = s === 'form' ? a * 0.6 : s === 'beam' ? pulse * 1.6 : 1.6 * (1 - a);
  push(r.x, 2.2, r.z, WHITE, 1.6 * k, T.radius * 3);
}

/** The player's pose while casting: the staff raised over the head. */
export function castPose(p) {
  const r = p.ritual;
  if (!r) return -1;
  const T = R();
  return r.t < T.form + 0.35 ? Math.min(1, r.t / T.form) : -1;
}
