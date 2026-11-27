// Shared enemy plumbing: the entity shape, senses (distance + cached line of
// sight), steering that falls back to A* when the player is out of sight,
// and movement with knockback against the walls.

import { moveCircle, lineOfSight, findPath } from '../../world/collision.js';
import { damp, dampAngle } from '../../core/math.js';
import { WAKE } from '../tuning.js';
import { cellCenter, toCell } from '../grid.js';
import { groundY } from '../player.js';
import { pushOutOfPots } from '../pots.js';
import { label } from '../state.js';

/** A fresh enemy entity. Behaviour modules add their own fields. */
export function makeEnemy(g, type, x, z, stats, extra = {}) {
  const size = safeSize(g, extra.model || type);
  return {
    type, model: type, element: null,
    x, z, y: 0, vx: 0, vz: 0, kx: 0, kz: 0,
    facing: g.rng.next() * Math.PI * 2,
    // later pyramids: tougher enemies
    hp: stats.hp * (g.diff?.hp || 1), maxHp: stats.hp * (g.diff?.hp || 1),
    radius: stats.radius, height: size.height,
    score: stats.score || 0,
    awake: false, sleeping: false, flying: false, hittable: true, isBoss: false,
    dead: false, deathT: 0, invuln: 0,
    flash: 0, hurtT: 0, animT: g.rng.next() * 10, attack: 0, move: 0,
    state: 'idle', stateT: 0, cooldown: 0.5 + g.rng.next(),
    dist: 99, los: false, losT: g.rng.next() * WAKE.losInterval, // staggered so checks spread over frames
    path: null, pathIdx: 0, repathT: 0,
    knockScale: 1, summoned: false,
    homeX: x, homeZ: z,
    ...extra,
  };
}

function safeSize(g, name) {
  const s = g.models?.size?.(name);
  return s && Number.isFinite(s.height) ? s : { radius: 0.4, height: 1.6 };
}

/** Distance to the player every frame; line of sight a few times a second. */
export function sense(g, e, dt) {
  const p = g.player;
  e.dist = Math.hypot(p.x - e.x, p.z - e.z);
  e.losT -= dt;
  if (e.losT <= 0) {
    e.losT = WAKE.losInterval;
    e.los = e.dist < 14 && lineOfSight(g.floor, e.x, e.z, p.x, p.z);
  }
}

/** Wake when the player is close and visible (sleepers have their own trigger). */
export function checkWake(g, e, range = WAKE.range) {
  if (e.awake || e.sleeping || g.player.dead) return false;
  if (e.dist < range && e.los) {
    if (e.wake) e.wake(g, e); else e.awake = true;
    return true;
  }
  return false;
}

/**
 * Set e.vx/e.vz toward (tx,tz) at `speed`. Goes straight when the target is
 * visible, otherwise follows an A* path that is refreshed a few times a second.
 */
export function steerTo(g, e, tx, tz, speed, dt, accel = 10, direct = e.los) {
  let wx = tx, wz = tz;
  if (!direct) {
    e.repathT -= dt;
    if (e.repathT <= 0 || !e.path) {
      e.repathT = WAKE.repath + g.rng.next() * 0.25;
      e.path = findPath(g.floor, toCell(e.x), toCell(e.z), toCell(tx), toCell(tz), 600);
      e.pathIdx = 0;
    }
    const path = e.path;
    if (path && path.length) {
      const cx = toCell(e.x), cz = toCell(e.z);
      // skip waypoints we're already standing on / have reached
      while (e.pathIdx < path.length) {
        const n = path[e.pathIdx];
        const nx = cellCenter(n.gx), nz = cellCenter(n.gz);
        if ((n.gx === cx && n.gz === cz && e.pathIdx < path.length - 1) || Math.hypot(nx - e.x, nz - e.z) < 0.35) e.pathIdx++;
        else { wx = nx; wz = nz; break; }
      }
    }
  }
  const dx = wx - e.x, dz = wz - e.z, d = Math.hypot(dx, dz);
  const s = d > 0.05 ? speed / d : 0;
  e.vx = damp(e.vx, dx * s, accel, dt);
  e.vz = damp(e.vz, dz * s, accel, dt);
}

/**
 * Losing the player: a hunting enemy that hasn't seen the player for
 * WAKE.loseTime seconds (or is far away) gives up. Returns true on the frame
 * it gives up; it then walks home (see returnHome) until it notices you again.
 */
export function updateLost(g, e, dt) {
  if (!e.awake || e.sleeping || e.isBoss || e.summoned) { e.lostT = 0; return false; }
  e.returning = false;
  if (e.los && e.dist < WAKE.loseRange) { e.lostT = 0; return false; }
  e.lostT = (e.lostT || 0) + dt;
  if (e.lostT < WAKE.loseTime) return false;
  e.lostT = 0;
  e.awake = false;
  e.returning = true;
  e.path = null;
  e.attack = 0;
  label(g, e.x, e.y + e.height + 0.4, e.z, '?', '#cbb894');
  return true;
}

/** Walk (or fly) back to the spawn point. Returns false once home. */
export function returnHome(g, e, dt, speed) {
  if (!e.returning) return false;
  if (Math.hypot(e.homeX - e.x, e.homeZ - e.z) < 0.6) { e.returning = false; return false; }
  steerTo(g, e, e.homeX, e.homeZ, speed, dt, 6, false);
  return true;
}

export function slowDown(e, dt, k = 8) {
  e.vx = damp(e.vx, 0, k, dt);
  e.vz = damp(e.vz, 0, k, dt);
}

/** Integrate velocity + knockback, sliding along walls. */
export function moveEnemy(g, e, dt) {
  const kd = Math.exp(-9 * dt);
  e.kx *= kd; e.kz *= kd;
  const dx = (e.vx + e.kx) * dt, dz = (e.vz + e.kz) * dt;
  if (dx === 0 && dz === 0) return false;
  const r = moveCircle(g.floor, e.x, e.z, dx, dz, e.radius);
  if (Number.isFinite(r.x) && Number.isFinite(r.z)) { e.x = r.x; e.z = r.z; }
  if (!e.flying) pushOutOfPots(g, e, e.radius);
  e.move = Math.min(1, Math.hypot(e.vx, e.vz) / 3);
  // walkers step down into sunken spike pits
  if (!e.flying && e.state !== 'rise') e.y = damp(e.y, groundY(g, e.x, e.z), 12, dt);
  return r.hitWall;
}

export function faceVelocity(e, dt, rate = 8) {
  if (e.vx * e.vx + e.vz * e.vz > 0.04) e.facing = dampAngle(e.facing, Math.atan2(e.vx, e.vz), rate, dt);
}

export function facePlayer(g, e, dt, rate = 10) {
  e.facing = dampAngle(e.facing, Math.atan2(g.player.x - e.x, g.player.z - e.z), rate, dt);
}

export function setState(e, s) {
  e.state = s;
  e.stateT = 0;
}

/** Common timers every enemy ticks. */
export function tickTimers(e, dt) {
  e.animT += dt;
  e.stateT += dt;
  e.flash = Math.max(0, e.flash - dt * 6);
  e.hurtT = Math.max(0, e.hurtT - dt * 4);
  e.invuln = Math.max(0, e.invuln - dt);
  e.cooldown -= dt;
}
