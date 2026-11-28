// Breakable clay pots (floor.pots). They are small solid circles that the
// player and walking enemies slide around, and they shatter when hit by a
// sword swing, a dash, or any projectile — always dropping a heart.
// Pots are dynamic objects: drawn here each frame, not in the static mesh.

import { mat4FromTRS, angleDiff } from '../core/math.js';
import { cursedPot } from './floortwist.js';
import { moveCircle } from '../world/collision.js';
import { POT } from './tuning.js';
import { sfx } from './state.js';
import { COLORS } from './particles.js';
import { spawnHeart } from './pickups.js';
import { noise } from './combat.js';

const CLAY = [0.62, 0.34, 0.2];
const CLAY_DARK = [0.38, 0.2, 0.12];
const BREAK_NOISE = 4; // a shattering pot wakes enemies this close

/** Build the live pot list from the floor (tolerates a missing floor.pots). */
export function setupPots(g) {
  g.pots = [];
  const src = g.floor && Array.isArray(g.floor.pots) ? g.floor.pots : [];
  for (const p of src) {
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.z)) continue;
    const v = Number.isFinite(p.variant) ? Math.min(2, Math.max(0, Math.round(p.variant))) : 0;
    g.pots.push({ x: p.x, z: p.z, variant: v, state: 'v' + v, rot: g.rng.next() * Math.PI * 2, broken: false });
  }
}

/**
 * Push a walker's circle out of any pot it overlaps. The push itself goes
 * through moveCircle so it can never shove anyone into a wall.
 */
export function pushOutOfPots(g, o, radius) {
  const pots = g.pots;
  if (!pots || !pots.length) return;
  for (const pot of pots) {
    if (pot.broken) continue;
    const dx = o.x - pot.x, dz = o.z - pot.z, min = radius + POT.radius;
    const d2 = dx * dx + dz * dz;
    if (d2 >= min * min) continue;
    const d = Math.sqrt(d2);
    // dead centre: pick any direction so we never divide by zero
    const nx = d > 1e-4 ? dx / d : 1, nz = d > 1e-4 ? dz / d : 0;
    const r = moveCircle(g.floor, o.x, o.z, nx * (min - d), nz * (min - d), radius);
    if (Number.isFinite(r.x) && Number.isFinite(r.z)) { o.x = r.x; o.z = r.z; }
  }
}

/** Shatter a pot: shards, dust, sound, and a heart that pops out. */
export function breakPot(g, pot, dirX = 0, dirZ = 0) {
  if (pot.broken) return;
  pot.broken = true;
  const parts = g.particles;
  // clay shards fly out (biased along the blow), bounce and settle
  for (let k = 0; k < 16; k++) {
    const a = Math.random() * Math.PI * 2, s = 1.5 + Math.random() * 3;
    const c = Math.random() < 0.5 ? CLAY : CLAY_DARK;
    parts.spawn(pot.x, 0.3 + Math.random() * 0.4, pot.z,
      Math.cos(a) * s + dirX * 2, 2 + Math.random() * 3, Math.sin(a) * s + dirZ * 2,
      0.9 + Math.random() * 0.6, 0.07 + Math.random() * 0.06, 0.05, c[0], c[1], c[2], 1, 12, 1.2);
  }
  parts.burst(pot.x, 0.35, pot.z, 12, 1.8, 0.9, 0.22, COLORS.dust, { a: 0.5, up: 0.6, drag: 2.5, sizeEnd: 0.4 });
  sfx(g, 'potBreak', pot.x, pot.z);
  noise(g, pot.x, pot.z, BREAK_NOISE);
  if (!cursedPot(g, pot)) spawnHeart(g, pot.x, pot.z);
}

/** Sword arc test, same shape as the enemy hit test. Returns pots broken. */
export function potsHitArc(g, x, z, facing, range, half) {
  let n = 0;
  for (const pot of g.pots || []) {
    if (pot.broken) continue;
    const dx = pot.x - x, dz = pot.z - z, d = Math.hypot(dx, dz);
    if (d > range + POT.radius) continue;
    if (Math.abs(angleDiff(facing, Math.atan2(dx, dz))) > half && d > POT.radius + 0.5) continue;
    breakPot(g, pot, d > 0.01 ? dx / d : 0, d > 0.01 ? dz / d : 0);
    n++;
  }
  return n;
}

/** First intact pot overlapping a circle (projectiles), or null. */
export function potAt(g, x, z, radius) {
  for (const pot of g.pots || []) {
    if (pot.broken) continue;
    const r = radius + POT.radius;
    if ((pot.x - x) ** 2 + (pot.z - z) ** 2 < r * r) return pot;
  }
  return null;
}

/** A dashing player smashes straight through pots in the way. */
export function dashThroughPots(g, p) {
  const len = Math.hypot(p.vx, p.vz) || 1;
  for (const pot of g.pots || []) {
    if (pot.broken) continue;
    const r = POT.dashRadius + POT.radius;
    if ((pot.x - p.x) ** 2 + (pot.z - p.z) ** 2 < r * r) breakPot(g, pot, p.vx / len, p.vz / len);
  }
}

/** Drop broken pots from the list. */
export function updatePots(g) {
  const pots = g.pots;
  if (!pots) return;
  let j = 0;
  for (const pot of pots) if (!pot.broken) pots[j++] = pot;
  pots.length = j;
}

export function drawPots(g, out, takeMat, anim) {
  const pots = g.pots;
  if (!pots || !pots.length) return;
  // fallback when the models module has no pot yet: a scaled canopic jar
  const hasPot = !g.models.has || g.models.has('pot');
  const name = hasPot ? 'pot' : 'jar', scale = hasPot ? 1 : 1.3;
  for (const pot of pots) {
    if (pot.broken) continue;
    anim.t = 0; anim.move = 0; anim.attack = 0; anim.hurt = 0;
    anim.state = pot.state;
    g.models.draw(name, mat4FromTRS(takeMat(), pot.x, 0, pot.z, pot.rot, scale), anim, out);
  }
}
