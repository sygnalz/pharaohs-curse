// Mummy: slow, tough, relentless. Sleepers lie in sarcophagi and burst out
// (lid slides off) when the player walks close; standing mummies do a
// shorter jolt when they first notice the player. Either way the wake is a
// screeching, dust-shedding moment (state 'wake') before the hunt starts.
// While chasing it limps unevenly and now and then lurches forward fast.
// Attack = wind-up, then a short lunge that hurts if the player is in front.

import { angleDiff, smoothstep } from '../../core/math.js';
import { ENEMY, MUMMY } from '../tuning.js';
import { hurtPlayer } from '../combat.js';
import { sfx, shake, lightFlash } from '../state.js';
import { COLORS } from '../particles.js';
import { makeEnemy, sense, checkWake, steerTo, slowDown, moveEnemy, faceVelocity, facePlayer, setState, tickTimers, updateLost, returnHome } from './common.js';

const S = ENEMY.mummy;
const M = MUMMY;
const between = (g, [a, b]) => a + g.rng.next() * (b - a);

export function createMummy(g, x, z, opts = {}) {
  const e = makeEnemy(g, 'mummy', x, z, S, {
    groanT: between(g, M.groanEvery),
    lurchT: between(g, M.lurchEvery),
    eye: 0,            // eye-light intensity (0 while dormant)
    woken: false,      // has played its wake sequence
    wakeDur: M.standWakeTime,
    fromCoffin: false,
  });
  e.wake = wakeMummy;
  if (opts.sleeping) {
    e.sleeping = true;
    e.hittable = false;
    setState(e, 'sleep');
    attachLid(g, e);
  }
  return e;
}

/** Find the baked sarcophagus prop this mummy sleeps in and put a lid on it. */
function attachLid(g, e) {
  let best = null, bd = 2.6;
  for (const pr of g.floor.props || []) {
    if (pr.type !== 'sarcophagus') continue;
    const d = Math.hypot(pr.x - e.x, pr.z - e.z);
    if (d < bd) { bd = d; best = pr; }
  }
  const lid = best ? { x: best.x, z: best.z, rot: best.rot || 0 } : { x: e.x, z: e.z, rot: e.facing };
  lid.t = 0; lid.opening = false; lid.owner = e;
  e.x = lid.x; e.z = lid.z;
  e.facing = lid.rot;
  e.lid = lid;
  g.lids.push(lid);
}

/** Start the wake sequence (coffin burst or standing jolt). Safe to call twice. */
function wakeMummy(g, e) {
  e.awake = true;
  if (e.woken) return;
  e.woken = true;
  e.fromCoffin = e.sleeping;
  e.wakeDur = e.sleeping ? M.wakeTime : M.standWakeTime;
  if (e.sleeping) {
    e.sleeping = false;
    if (e.lid) e.lid.opening = true;
  }
  setState(e, 'wake');
  const hy = Math.max(0.6, e.y + M.eyeHeight);
  // dust and torn bandage scraps fly off as it jolts upright
  g.particles.burst(e.x, 0.6, e.z, 24, 2.4, 1.1, 0.22, COLORS.dust, { a: 0.6, up: 1, drag: 2, sizeEnd: 0.4 });
  g.particles.burst(e.x, Math.max(0.4, hy - 0.5), e.z, 14, 3, 1.4, 0.09, COLORS.bandage, { a: 0.9, up: 1.4, drag: 2.5, gravity: 2.5 });
  lightFlash(g, e.x, hy, e.z, M.flareColor, M.flareIntensity, M.flareRange, 0.45);
  shake(g, M.wakeShake);
  sfx(g, 'mummyWake', e.x, e.z);
}

/** Eye light: flares while waking, then settles to a dim steady glow. */
function eyeDuringWake(k) {
  // ignite fast, peak around the shriek, then fall back to the steady level
  const flare = smoothstep(0, 0.25, k) * (1 - smoothstep(0.45, 1, k));
  return M.eyeIntensity * smoothstep(0, 0.15, k) + flare * M.flareIntensity * 0.6;
}

export function updateMummy(g, e, dt) {
  tickTimers(e, dt);
  sense(g, e, dt);
  const p = g.player;

  switch (e.state) {
    case 'sleep':
      // sleepers only notice someone standing right next to their coffin
      if (e.dist < S.wakeRange && !p.dead) wakeMummy(g, e);
      return;
    case 'wake': {
      const k = Math.min(1, e.stateT / e.wakeDur);
      e.attack = k; // models read wake progress from anim.attack
      e.eye = eyeDuringWake(k);
      if (Math.random() < dt * 14) {
        // bandage dust keeps shedding while it shudders
        g.particles.spawn(e.x + (Math.random() - 0.5) * 0.6, Math.max(0.1, e.y + 0.4 + Math.random() * 1.2), e.z + (Math.random() - 0.5) * 0.6,
          (Math.random() - 0.5) * 0.6, 0.3, (Math.random() - 0.5) * 0.6, 0.9, 0.12, 0.3, ...COLORS.dust, 0.45, 0, 2);
      }
      if (!p.dead) facePlayer(g, e, dt, 3);
      if (e.fromCoffin) {
        // climb up out of the coffin; no walking until clear of it
        e.y = -1.1 * (1 - smoothstep(0, M.riseFrac, k));
        if (k >= M.hittableAt) e.hittable = true;
      } else {
        slowDown(e, dt, 10);
        moveEnemy(g, e, dt); // knockback still applies while it shudders
      }
      if (k >= 1) {
        if (e.fromCoffin) e.y = 0;
        e.hittable = true;
        e.attack = 0;
        e.eye = M.eyeIntensity;
        setState(e, 'chase');
      }
      return;
    }
    case 'idle':
    case 'return':
      // 'return': it lost you and shuffles back to where it started
      if (e.state === 'return' && returnHome(g, e, dt, S.speed * 0.6)) faceVelocity(e, dt, 4);
      else slowDown(e, dt);
      if (e.awake && e.woken) { setState(e, 'chase'); sfx(g, 'mummyGroan', e.x, e.z, 0.6); } // found you again
      else if (e.awake) wakeMummy(g, e); // woken by a hit or a noise: still does its jolt
      else checkWake(g, e);
      if (e.state === 'return' && !e.returning) setState(e, 'idle');
      break;
    case 'chase': {
      if (p.dead) { slowDown(e, dt); break; }
      if (updateLost(g, e, dt)) { setState(e, 'return'); break; }
      // limping gait: drag the bad leg, surge on the good one
      const c = 0.5 + 0.5 * Math.sin(e.animT * M.limpRate);
      const speed = S.speed * (M.limpBase + M.limpSurge * c * c * c);
      steerTo(g, e, p.x, p.z, speed, dt, 6);
      faceVelocity(e, dt, 5);
      if (e.dist < S.attackRange && e.cooldown <= 0 && e.los) { setState(e, 'windup'); break; }
      e.lurchT -= dt;
      if (e.lurchT <= 0) {
        if (e.los && e.dist >= M.lurchMin && e.dist <= M.lurchMax) {
          setState(e, 'lurch');
          e.lurchT = between(g, M.lurchEvery);
          g.particles.burst(e.x, 0.15, e.z, 8, 1.6, 0.6, 0.18, COLORS.dust, { a: 0.5, up: 0.3 });
          sfx(g, 'step', e.x, e.z, 0.9, 0.55);
        } else e.lurchT = 0.4; // try again shortly
      }
      groan(g, e, dt);
      break;
    }
    case 'lurch': {
      // a sudden lunging stride straight at the player
      e.attack = Math.min(1, e.stateT / M.lurchTime);
      steerTo(g, e, p.x, p.z, S.speed * M.lurchSpeed, dt, 14, true);
      faceVelocity(e, dt, 9);
      if (!p.dead && e.dist < S.attackRange && e.cooldown <= 0) { e.attack = 0; setState(e, 'windup'); break; }
      if (e.stateT >= M.lurchTime || p.dead) { e.attack = 0; setState(e, 'chase'); }
      groan(g, e, dt);
      break;
    }
    case 'windup':
      slowDown(e, dt, 10);
      facePlayer(g, e, dt, 6);
      e.attack = Math.min(0.5, (e.stateT / S.windup) * 0.5);
      if (e.stateT >= S.windup) {
        setState(e, 'lunge');
        e.vx = Math.sin(e.facing) * S.lungeSpeed;
        e.vz = Math.cos(e.facing) * S.lungeSpeed;
        e.hitDone = false;
      }
      break;
    case 'lunge': {
      e.attack = 0.5 + 0.5 * Math.min(1, e.stateT / S.lungeTime);
      const dx = p.x - e.x, dz = p.z - e.z;
      const inFront = Math.abs(angleDiff(e.facing, Math.atan2(dx, dz))) < 1.1;
      if (!e.hitDone && e.dist < e.radius + 0.4 + 0.9 && inFront) {
        e.hitDone = true;
        hurtPlayer(g, S.damage, { x: e.x, z: e.z });
      }
      if (e.stateT >= S.lungeTime) { setState(e, 'recover'); e.cooldown = S.cooldown; }
      break;
    }
    case 'recover':
      slowDown(e, dt, 6);
      e.attack = Math.max(0, 1 - e.stateT / 0.4);
      if (e.stateT > 0.45) { e.attack = 0; setState(e, 'chase'); }
      break;
  }
  moveEnemy(g, e, dt);
}

/** Occasional positional groan while hunting (rare enough not to drone). */
function groan(g, e, dt) {
  e.groanT -= dt;
  if (e.groanT > 0) return;
  e.groanT = between(g, M.groanEvery);
  if (e.dist < M.groanRange) sfx(g, 'mummyGroan', e.x, e.z, 0.6);
}

/** Awake mummies carry a dim eerie light in their eye sockets. */
export function mummyLights(g, push) {
  for (const e of g.enemies) {
    if (e.dead || e.type !== 'mummy' || !(e.eye > 0)) continue;
    const fx = Math.sin(e.facing) * 0.18, fz = Math.cos(e.facing) * 0.18;
    const flick = 0.92 + 0.08 * Math.sin(g.worldTime * 7 + e.animT);
    push(e.x + fx, e.y + M.eyeHeight, e.z + fz, M.eyeColor, e.eye * flick, M.eyeRange);
  }
}

/** Lids slide sideways off the coffin when their mummy rises. */
export function updateLids(g, dt) {
  for (const l of g.lids) if (l.opening && l.t < 1) l.t = Math.min(1, l.t + dt / 0.7);
}
