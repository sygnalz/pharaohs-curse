// One creature unique to each floor of a pyramid (models in models/floorbeasts.js):
//   floor 1 scorpion  raises its tail, then stings forward; the venom slows you
//   floor 2 priest    an embalmer priest who keeps his distance and lobs natron flasks
//   floor 3 locusts   a buzzing swarm that drifts after you and bites while it overlaps you
//   floor 4 croc      slow and slow-turning, but its jaws-open lunge is fast and hurts
//   floor 5 bennu     a firebird that circles, then dives and leaves a trail of fire
//   floor 6 ushabti   a slow armoured gold figure: raises its arms, slams a marked circle
//   floor 7 anubis    a jackal-headed spearman who sinks into shadow and rises behind you
// Every attack is telegraphed.

import { angleDiff } from '../../core/math.js';
import { ENEMY, PLAYER } from '../tuning.js';
import { hurtPlayer, noise } from '../combat.js';
import { sfx, shake } from '../state.js';
import { COLORS } from '../particles.js';
import { spawnStrike } from '../projectiles.js';
import { CELL, cellType, toCell } from '../grid.js';
import { lineOfSight } from '../../world/collision.js';
import { makeEnemy, sense, checkWake, steerTo, slowDown, moveEnemy, faceVelocity, facePlayer, setState, tickTimers, updateLost, returnHome } from './common.js';

const inFront = (e, p, cone) => Math.abs(angleDiff(e.facing, Math.atan2(p.x - e.x, p.z - e.z))) < cone;

/** Idle / return / wake handling shared by the walkers. Returns true while it isn't hunting. */
function idle(g, e, dt, speed, onWake) {
  if (e.state !== 'idle' && e.state !== 'return') return false;
  if (e.state === 'return' && returnHome(g, e, dt, speed * 0.6)) faceVelocity(e, dt, 4);
  else slowDown(e, dt);
  if (e.awake) { setState(e, 'chase'); if (onWake && !e.cried) { e.cried = true; onWake(); } }
  else checkWake(g, e);
  if (e.state === 'return' && !e.returning) setState(e, 'idle');
  return true;
}

// ------------------------------------------------------------------ scorpion
export function createScorpion(g, x, z) {
  return makeEnemy(g, 'scorpion', x, z, ENEMY.scorpion);
}

export function updateScorpion(g, e, dt) {
  const S = ENEMY.scorpion, p = g.player;
  tickTimers(e, dt);
  sense(g, e, dt);
  if (idle(g, e, dt, S.speed, () => sfx(g, 'clack', e.x, e.z))) { moveEnemy(g, e, dt); return; }
  switch (e.state) {
    case 'chase':
      if (p.dead) { slowDown(e, dt); break; }
      if (updateLost(g, e, dt)) { setState(e, 'return'); break; }
      if (e.dist > S.range * 0.75) steerTo(g, e, p.x, p.z, S.speed, dt, 8); else slowDown(e, dt, 8);
      if (e.dist < 3) facePlayer(g, e, dt, 7); else faceVelocity(e, dt, 7);
      if (e.cooldown <= 0 && e.los && e.dist < S.range && inFront(e, p, 0.6)) { setState(e, 'wind'); sfx(g, 'clack', e.x, e.z, 0.8, 1.2); }
      break;
    case 'wind': // tail drawn back over the body
      slowDown(e, dt, 10);
      facePlayer(g, e, dt, 5);
      e.attack = Math.min(1, e.stateT / S.windup);
      if (e.stateT >= S.windup) { setState(e, 'sting'); e.hitDone = false; sfx(g, 'swing', e.x, e.z, 0.7, 0.7); }
      break;
    case 'sting':
      e.attack = Math.min(1, e.stateT / S.stingTime);
      if (!e.hitDone && e.stateT > S.stingTime * 0.4 && e.dist < e.radius + S.reach && inFront(e, p, 0.8)) {
        e.hitDone = true;
        if (hurtPlayer(g, S.damage, { x: e.x, z: e.z })) {
          p.slowT = Math.max(p.slowT || 0, S.slow);
          g.particles.burst(p.x, 1, p.z, 8, 2, 0.4, 0.07, COLORS.venom, { up: 0.4 });
        }
      }
      if (e.stateT >= S.stingTime) { setState(e, 'recover'); e.cooldown = S.cooldown; }
      break;
    case 'recover':
      slowDown(e, dt, 8);
      e.attack = Math.min(1, e.stateT / S.recover);
      if (e.stateT >= S.recover) { e.attack = 0; setState(e, 'chase'); }
      break;
    default: setState(e, 'chase');
  }
  moveEnemy(g, e, dt);
}

// ------------------------------------------------------------------ embalmer priest
export function createPriest(g, x, z) {
  return makeEnemy(g, 'priest', x, z, ENEMY.priest, { strafe: g.rng.next() < 0.5 ? 1 : -1 });
}

export function updatePriest(g, e, dt) {
  const S = ENEMY.priest, p = g.player;
  tickTimers(e, dt);
  sense(g, e, dt);
  if (idle(g, e, dt, S.speed, () => sfx(g, 'chant', e.x, e.z))) { moveEnemy(g, e, dt); return; }
  switch (e.state) {
    case 'chase':
    case 'flee': {
      if (p.dead) { slowDown(e, dt); break; }
      if (updateLost(g, e, dt)) { setState(e, 'return'); break; }
      const ax = (p.x - e.x) / (e.dist || 1), az = (p.z - e.z) / (e.dist || 1);
      if (e.dist < S.flee) {
        // too close: back away, sliding sideways as well
        if (e.state !== 'flee') setState(e, 'flee');
        steerTo(g, e, e.x - ax * 2 - az * e.strafe, e.z - az * 2 + ax * e.strafe, S.speed * 1.15, dt, 8, true);
      } else {
        if (e.state !== 'chase') setState(e, 'chase');
        if (!e.los || e.dist > S.far) steerTo(g, e, p.x, p.z, S.speed, dt, 6);
        else if (e.dist < S.near) steerTo(g, e, e.x - ax, e.z - az, S.speed * 0.7, dt, 6, true);
        else steerTo(g, e, e.x - az * e.strafe, e.z + ax * e.strafe, S.speed * 0.5, dt, 4, true); // circle slowly
      }
      facePlayer(g, e, dt, 6);
      if (e.cooldown <= 0 && e.los && e.dist < S.throwRange && e.dist > S.flee * 0.8) setState(e, 'wind');
      break;
    }
    case 'wind': // flask raised high behind the head
      slowDown(e, dt, 10);
      facePlayer(g, e, dt, 8);
      e.attack = Math.min(1, e.stateT / S.windup);
      if (e.stateT >= S.windup) {
        setState(e, 'throw');
        // aim where you'll be: the burst is marked on the floor while the flask flies
        const lead = S.flight * 0.6;
        const tx = p.x + (p.vx || 0) * lead, tz = p.z + (p.vz || 0) * lead;
        const ok = lineOfSight(g.floor, e.x, e.z, tx, tz);
        spawnStrike(g, {
          kind: 'natron', x: ok ? tx : p.x, z: ok ? tz : p.z, delay: S.flight, radius: S.burst, damage: S.damage, slow: S.slow,
          color: COLORS.natron, from: { x: e.x - Math.cos(e.facing) * 0.27, z: e.z + Math.sin(e.facing) * 0.27, y: 1.9 },
        });
        sfx(g, 'swing', e.x, e.z, 0.6, 1.3);
      }
      break;
    case 'throw':
      e.attack = Math.min(1, e.stateT / 0.4);
      if (e.stateT >= 0.4) { e.attack = 0; setState(e, 'chase'); e.cooldown = S.cooldown[0] + g.rng.next() * (S.cooldown[1] - S.cooldown[0]); }
      break;
    default: setState(e, 'chase');
  }
  if (moveEnemy(g, e, dt) && (e.state === 'chase' || e.state === 'flee')) e.strafe *= -1; // backed into a wall: go the other way
}

// ------------------------------------------------------------------ locust swarm
export function createLocusts(g, x, z) {
  const e = makeEnemy(g, 'locusts', x, z, ENEMY.locusts, { flying: true, knockScale: 0.6, buzzT: 0, biteT: 0.4, wobble: g.rng.next() * 6.28 });
  e.y = 0.9;
  e.wake = (g2, s) => {
    if (s.awake) return;
    s.awake = true;
    setState(s, 'chase');
    sfx(g2, 'buzz', s.x, s.z);
    noise(g2, s.x, s.z, 4);
  };
  return e;
}

export function updateLocusts(g, e, dt) {
  const S = ENEMY.locusts, p = g.player;
  tickTimers(e, dt);
  sense(g, e, dt);
  e.y = 0.9 + Math.sin(e.animT * 2 + e.wobble) * 0.15;
  if (!e.awake || updateLost(g, e, dt)) {
    const a = e.animT * 0.5 + e.wobble;
    if (!returnHome(g, e, dt, S.speed * 0.6)) steerTo(g, e, e.homeX + Math.cos(a) * 0.6, e.homeZ + Math.sin(a) * 0.6, 0.8, dt, 2, true);
    checkWake(g, e, S.wakeRange);
    moveEnemy(g, e, dt);
    return;
  }
  // it drifts after you, wandering a little, and the cloud pulls tight to bite
  const touching = !p.dead && e.dist < e.radius + PLAYER.radius * 0.6;
  if (touching) {
    if (e.state !== 'bite') setState(e, 'bite');
    e.biteT -= dt;
    if (e.biteT <= 0) {
      e.biteT = S.biteEvery;
      if (hurtPlayer(g, S.damage, { x: e.x, z: e.z })) g.particles.burst(p.x, 1, p.z, 6, 2, 0.3, 0.05, COLORS.blood, { gravity: 5 });
    }
  } else {
    if (e.state !== 'chase') setState(e, 'chase');
    e.biteT = Math.min(e.biteT + dt, S.biteEvery * 0.5); // a short delay before the first bite
  }
  if (p.dead) steerTo(g, e, e.homeX, e.homeZ, S.speed * 0.5, dt, 2, false);
  else {
    const w = e.animT * 1.3 + e.wobble;
    steerTo(g, e, p.x + Math.cos(w) * 0.5, p.z + Math.sin(w * 1.3) * 0.5, touching ? S.speed * 0.8 : S.speed, dt, 2.5);
  }
  e.buzzT -= dt;
  if (e.buzzT <= 0 && e.dist < 10) { e.buzzT = 1.1 + g.rng.next() * 0.5; sfx(g, 'buzz', e.x, e.z, 0.6); }
  moveEnemy(g, e, dt);
  faceVelocity(e, dt, 3);
}

// ------------------------------------------------------------------ crocodile
export function createCroc(g, x, z) {
  return makeEnemy(g, 'croc', x, z, ENEMY.croc, { knockScale: 0.4 });
}

export function updateCroc(g, e, dt) {
  const S = ENEMY.croc, p = g.player;
  tickTimers(e, dt);
  sense(g, e, dt);
  if (idle(g, e, dt, S.speed, () => sfx(g, 'bellow', e.x, e.z))) { moveEnemy(g, e, dt); return; }
  switch (e.state) {
    case 'chase':
      if (p.dead) { slowDown(e, dt); break; }
      if (updateLost(g, e, dt)) { setState(e, 'return'); break; }
      if (e.dist > S.range * 0.7) steerTo(g, e, p.x, p.z, S.speed, dt, 3); else slowDown(e, dt, 5);
      // a croc turns slowly: get beside it rather than in front
      if (e.dist < 4) facePlayer(g, e, dt, S.turn); else faceVelocity(e, dt, S.turn);
      if (e.cooldown <= 0 && e.los && e.dist < S.range && inFront(e, p, 0.35)) { setState(e, 'wind'); sfx(g, 'hiss', e.x, e.z, 0.8, 0.5); }
      break;
    case 'wind': // jaws gaping, tail thrashing
      slowDown(e, dt, 10);
      facePlayer(g, e, dt, S.turn * 0.6);
      e.attack = Math.min(1, e.stateT / S.windup);
      if (e.stateT >= S.windup) {
        setState(e, 'lunge');
        e.vx = Math.sin(e.facing) * S.lungeSpeed;
        e.vz = Math.cos(e.facing) * S.lungeSpeed;
        e.hitDone = false;
      }
      break;
    case 'lunge': {
      e.attack = Math.min(1, e.stateT / S.lungeTime);
      if (!e.hitDone && e.dist < S.reach && inFront(e, p, 0.7)) {
        e.hitDone = true;
        hurtPlayer(g, S.damage, { x: e.x, z: e.z, knock: 7 });
      }
      if (e.attack > 0.55 && !e.snapped) { e.snapped = true; sfx(g, 'snap', e.x, e.z); }
      if (e.stateT >= S.lungeTime) { setState(e, 'recover'); e.snapped = false; e.cooldown = S.cooldown; }
      break;
    }
    case 'recover': // a long pause after a miss: the moment to hit it
      slowDown(e, dt, 6);
      e.attack = Math.min(1, e.stateT / S.recover);
      if (e.stateT >= S.recover) { e.attack = 0; setState(e, 'chase'); }
      break;
    default: setState(e, 'chase');
  }
  moveEnemy(g, e, dt);
}

// ------------------------------------------------------------------ Bennu firebird
export function createBennu(g, x, z) {
  const e = makeEnemy(g, 'bennu', x, z, ENEMY.bennu, {
    flying: true, knockScale: 1.1, orbitA: g.rng.next() * 6.28, orbitDir: g.rng.next() < 0.5 ? -1 : 1,
    bob: g.rng.next() * 6.28, diveT: 2 + g.rng.next() * 2, dropT: 0,
  });
  e.y = 1.7;
  e.wake = (g2, b) => {
    if (b.awake) return;
    b.awake = true;
    setState(b, 'orbit');
    sfx(g2, 'cry', b.x, b.z);
  };
  return e;
}

export function updateBennu(g, e, dt) {
  const S = ENEMY.bennu, p = g.player;
  tickTimers(e, dt);
  sense(g, e, dt);
  const baseY = e.state === 'dive' ? 1.0 : 1.7;
  e.y += (baseY + Math.sin(e.animT * 4 + e.bob) * 0.15 - e.y) * Math.min(1, dt * 5);
  // embers fall off it all the time
  if (Math.random() < dt * 14) g.particles.spawn(e.x + (Math.random() - 0.5) * 0.5, e.y, e.z + (Math.random() - 0.5) * 0.5, 0, -0.4, 0, 0.6, 0.06, 0.01, ...COLORS.ember, 1, 1, 1);

  if (!e.awake || updateLost(g, e, dt)) {
    const a = e.animT * 0.9 + e.bob;
    if (!returnHome(g, e, dt, S.speed * 0.4)) steerTo(g, e, e.homeX + Math.cos(a) * 1.2, e.homeZ + Math.sin(a) * 1.2, 1.5, dt, 3, true);
    checkWake(g, e, S.wakeRange);
    moveEnemy(g, e, dt);
    faceVelocity(e, dt, 6);
    return;
  }
  if (p.dead && e.state !== 'retreat') setState(e, 'retreat');
  switch (e.state) {
    case 'orbit': {
      e.orbitA += e.orbitDir * dt * (S.speed / S.orbit) * 0.5;
      steerTo(g, e, p.x + Math.cos(e.orbitA) * S.orbit, p.z + Math.sin(e.orbitA) * S.orbit, S.speed * 0.7, dt, 4);
      e.diveT -= dt;
      if (e.diveT <= 0 && e.los && e.dist < S.orbit * 2) { setState(e, 'wind'); sfx(g, 'cry', e.x, e.z, 0.8, 1.2); }
      break;
    }
    case 'wind': // rears up, wings beating hard, then commits to a straight line
      slowDown(e, dt, 6);
      facePlayer(g, e, dt, 8);
      e.attack = Math.min(1, e.stateT / S.windup);
      if (e.stateT >= S.windup) {
        const a = Math.atan2(p.x - e.x, p.z - e.z);
        e.facing = a;
        e.vx = Math.sin(a) * S.diveSpeed; e.vz = Math.cos(a) * S.diveSpeed;
        e.hitDone = false; e.dropT = 0;
        setState(e, 'dive');
      }
      break;
    case 'dive': {
      e.attack = Math.min(1, e.stateT / S.diveTime);
      e.dropT -= dt;
      if (e.dropT <= 0) { // a trail of fire that flares up a moment later
        e.dropT = S.dropEvery;
        spawnStrike(g, { kind: 'fire', x: e.x, z: e.z, delay: S.fireDelay, radius: S.fireRadius, damage: S.fireDamage, color: COLORS.fire });
      }
      if (!e.hitDone && e.dist < e.radius + PLAYER.radius + 0.2) { e.hitDone = true; hurtPlayer(g, S.damage, { x: e.x, z: e.z }); }
      const hit = moveEnemy(g, e, dt);
      if (hit || e.stateT >= S.diveTime) setState(e, 'retreat');
      return;
    }
    case 'retreat': {
      const dx = e.x - p.x, dz = e.z - p.z, d = Math.hypot(dx, dz) || 1;
      steerTo(g, e, e.x + (dx / d) * 3, e.z + (dz / d) * 3, S.speed * 0.8, dt, 4, true);
      if (e.stateT > S.retreat && !p.dead) {
        setState(e, 'orbit');
        e.orbitA = Math.atan2(e.z - p.z, e.x - p.x);
        e.diveT = S.diveEvery[0] + g.rng.next() * (S.diveEvery[1] - S.diveEvery[0]);
      }
      break;
    }
    default: setState(e, 'orbit');
  }
  if (moveEnemy(g, e, dt) && e.state === 'orbit') e.orbitDir *= -1;
  faceVelocity(e, dt, 8);
}

// ------------------------------------------------------------------ golden ushabti
export function createUshabti(g, x, z) {
  return makeEnemy(g, 'ushabti', x, z, ENEMY.ushabti, { heavy: true, knockScale: 0.15, armor: ENEMY.ushabti.armor });
}

export function updateUshabti(g, e, dt) {
  const S = ENEMY.ushabti, p = g.player;
  tickTimers(e, dt);
  sense(g, e, dt);
  if (idle(g, e, dt, S.speed, () => sfx(g, 'stoneCrack', e.x, e.z, 0.7, 1.4))) { moveEnemy(g, e, dt); return; }
  switch (e.state) {
    case 'chase':
      if (p.dead) { slowDown(e, dt); break; }
      if (updateLost(g, e, dt)) { setState(e, 'return'); break; }
      if (e.dist > S.range * 0.6) steerTo(g, e, p.x, p.z, S.speed, dt, 4); else slowDown(e, dt, 6);
      facePlayer(g, e, dt, 3);
      if (e.cooldown <= 0 && e.los && e.dist < S.range) {
        setState(e, 'wind');
        // the slam is marked the moment the arms go up; it lands where it was aimed
        const a = Math.atan2(p.x - e.x, p.z - e.z), off = Math.min(S.slamOffset, e.dist);
        e.facing = a;
        spawnStrike(g, { kind: 'slam', x: e.x + Math.sin(a) * off, z: e.z + Math.cos(a) * off, delay: S.windup, radius: S.slamRadius, damage: S.damage, color: COLORS.gold });
        sfx(g, 'wallGrind', e.x, e.z, 0.4, 1.6);
      }
      break;
    case 'wind':
      slowDown(e, dt, 12);
      e.attack = Math.min(1, e.stateT / S.windup);
      if (e.stateT >= S.windup) { setState(e, 'slam'); shake(g, 0.35); g.particles.burst(e.x + Math.sin(e.facing), 0.2, e.z + Math.cos(e.facing), 14, 3, 0.5, 0.08, COLORS.gold, { up: 0.6 }); }
      break;
    case 'slam':
      e.attack = Math.min(1, e.stateT / 0.35);
      if (e.stateT >= 0.35) { setState(e, 'recover'); e.cooldown = S.cooldown; }
      break;
    case 'recover':
      slowDown(e, dt, 8);
      e.attack = Math.min(1, e.stateT / S.recover);
      if (e.stateT >= S.recover) { e.attack = 0; setState(e, 'chase'); }
      break;
    default: setState(e, 'chase');
  }
  moveEnemy(g, e, dt);
}

// ------------------------------------------------------------------ Anubis sentinel
export function createAnubis(g, x, z) {
  return makeEnemy(g, 'anubis', x, z, ENEMY.anubis, { knockScale: 0.4, stepCd: 3 + g.rng.next() * 3 });
}

/** A floor cell behind the player (relative to the way they face) that he can rise in. */
function spotBehind(g, p) {
  for (const d of [1.8, 1.4, 2.3]) for (const side of [0, 0.6, -0.6, 1.2, -1.2]) {
    const a = p.facing + Math.PI + side;
    const x = p.x + Math.sin(a) * d, z = p.z + Math.cos(a) * d;
    if (cellType(g.floor, toCell(x), toCell(z)) === CELL.FLOOR && lineOfSight(g.floor, p.x, p.z, x, z)) return { x, z };
  }
  return null;
}

function shadowPuff(g, e, n) {
  g.particles.burst(e.x, 0.3, e.z, n, 1.6, 0.9, 0.25, COLORS.shadow, { a: 0.85, drag: 3, up: 0.9, sizeEnd: 0.5 });
}

export function updateAnubis(g, e, dt) {
  const S = ENEMY.anubis, p = g.player;
  tickTimers(e, dt);
  sense(g, e, dt);
  if (e.state !== 'sink' && e.state !== 'rise') { e.hidden = false; e.hittable = true; }
  if (idle(g, e, dt, S.speed, () => sfx(g, 'whisper', e.x, e.z))) { moveEnemy(g, e, dt); return; }
  e.stepCd -= dt;
  switch (e.state) {
    case 'chase':
      if (p.dead) { slowDown(e, dt); break; }
      if (updateLost(g, e, dt)) { setState(e, 'return'); break; }
      if (e.dist > S.range * 0.8) steerTo(g, e, p.x, p.z, S.speed, dt, 7); else slowDown(e, dt, 8);
      if (e.dist < 4) facePlayer(g, e, dt, 6); else faceVelocity(e, dt, 6);
      if (e.cooldown <= 0 && e.los && e.dist < S.range && inFront(e, p, 0.5)) setState(e, 'wind');
      else if (e.stepCd <= 0 && e.los && e.dist > S.stepMin && e.dist < S.stepMax) {
        e.dest = spotBehind(g, p);
        if (e.dest) { setState(e, 'sink'); sfx(g, 'whisper', e.x, e.z); shadowPuff(g, e, 14); }
        else e.stepCd = 1;
      }
      break;
    case 'wind': // spear drawn back level at the hip
      slowDown(e, dt, 10);
      facePlayer(g, e, dt, 6);
      e.attack = Math.min(1, e.stateT / S.windup);
      if (e.stateT >= S.windup) { setState(e, 'thrust'); e.hitDone = false; sfx(g, 'swing', e.x, e.z, 0.8, 0.8); }
      break;
    case 'thrust':
      e.attack = Math.min(1, e.stateT / S.thrustTime);
      if (e.stateT < S.thrustTime * 0.5) { e.vx = Math.sin(e.facing) * 4; e.vz = Math.cos(e.facing) * 4; } else slowDown(e, dt, 12);
      if (!e.hitDone && e.stateT > S.thrustTime * 0.25 && e.dist < e.radius + S.reach && inFront(e, p, 0.45)) {
        e.hitDone = true;
        hurtPlayer(g, S.damage, { x: e.x, z: e.z });
      }
      if (e.stateT >= S.thrustTime) { setState(e, 'recover'); e.cooldown = S.cooldown; }
      break;
    case 'recover':
      slowDown(e, dt, 8);
      e.attack = Math.min(1, e.stateT / S.recover);
      if (e.stateT >= S.recover) { e.attack = 0; setState(e, 'chase'); }
      break;
    case 'sink': // down into a pool of shadow (can't be hit once it's under)
      slowDown(e, dt, 12);
      e.attack = Math.min(1, e.stateT / S.sinkTime);
      if (e.attack > 0.5) e.hittable = false;
      if (Math.random() < 0.5) shadowPuff(g, e, 1);
      if (e.stateT >= S.sinkTime) {
        e.hidden = true;
        const d = spotBehind(g, p) || e.dest;
        e.x = d.x; e.z = d.z; e.vx = e.vz = 0; e.kx = e.kz = 0;
        e.facing = Math.atan2(p.x - e.x, p.z - e.z);
        setState(e, 'rise');
        shadowPuff(g, e, 14);
        sfx(g, 'whisper', e.x, e.z, 0.8, 1.3);
      }
      return; // it doesn't move while sinking or rising
    case 'rise':
      e.hidden = false;
      e.attack = Math.min(1, e.stateT / S.riseTime);
      e.hittable = e.attack > 0.5;
      facePlayer(g, e, dt, 10);
      if (Math.random() < 0.5) shadowPuff(g, e, 1);
      if (e.stateT >= S.riseTime) {
        e.stepCd = S.stepEvery[0] + g.rng.next() * (S.stepEvery[1] - S.stepEvery[0]);
        e.attack = 0;
        e.cooldown = 0;
        setState(e, e.dist < S.range + 0.5 ? 'wind' : 'chase');
      }
      return;
    default: setState(e, 'chase');
  }
  moveEnemy(g, e, dt);
}
