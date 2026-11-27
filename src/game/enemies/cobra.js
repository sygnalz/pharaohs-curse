// Cobra: slithers in low and fast, stretched out like a snake; it only
// coils up when it is about to attack. Up close it rears back with its hood
// spread (the telegraph) and strikes forward; from a few metres away it
// rears and spits a glob of venom that slows whoever it hits.

import { angleDiff } from '../../core/math.js';
import { ENEMY } from '../tuning.js';
import { hurtPlayer } from '../combat.js';
import { sfx } from '../state.js';
import { COLORS } from '../particles.js';
import { spawnShot } from '../projectiles.js';
import { makeEnemy, sense, checkWake, steerTo, slowDown, moveEnemy, faceVelocity, facePlayer, setState, tickTimers, updateLost, returnHome } from './common.js';

const S = ENEMY.cobra;
const COILED = new Set(['rear', 'strike', 'spitWind', 'spit', 'recover']);

export function createCobra(g, x, z) {
  return makeEnemy(g, 'cobra', x, z, S, { spitCd: 1 + g.rng.next() * 2, hissed: false, coil: 1 });
}

export function updateCobra(g, e, dt) {
  tickTimers(e, dt);
  sense(g, e, dt);
  e.spitCd -= dt;
  const p = g.player;
  // body shape for the model: coiled to attack (and while resting), stretched out to slither
  const want = COILED.has(e.state) || (e.state === 'idle' && !e.returning) ? 1 : 0;
  e.coil += (want - e.coil) * Math.min(1, dt * (want > e.coil ? 7 : 3.5));

  switch (e.state) {
    case 'idle':
    case 'return':
      if (e.state === 'return' && returnHome(g, e, dt, S.speed * 0.6)) faceVelocity(e, dt, 4);
      else slowDown(e, dt);
      if (e.awake) { setState(e, 'chase'); hiss(g, e); }
      else checkWake(g, e);
      if (e.state === 'return' && !e.returning) setState(e, 'idle');
      break;
    case 'chase':
      if (p.dead) { slowDown(e, dt); break; }
      if (updateLost(g, e, dt)) { setState(e, 'return'); break; }
      if (e.dist > S.strikeRange * 0.8) {
        // a sinuous approach: the heading swings gently side to side
        let tx = p.x, tz = p.z;
        if (e.dist > 2.2 && e.los) {
          const a = Math.atan2(p.x - e.x, p.z - e.z), w = Math.sin(e.animT * 3.2) * 0.9;
          tx += Math.cos(a) * w; tz -= Math.sin(a) * w;
        }
        steerTo(g, e, tx, tz, S.speed, dt, 6);
      }
      else slowDown(e, dt, 8);
      if (e.dist < 3) facePlayer(g, e, dt, 6); else faceVelocity(e, dt, 6);
      if (e.cooldown <= 0 && e.los) {
        if (e.dist < S.strikeRange) setState(e, 'rear');
        else if (e.dist < S.spitRange && e.spitCd <= 0) { setState(e, 'spitWind'); sfx(g, 'hiss', e.x, e.z, 0.6, 1.2); }
      }
      break;
    case 'rear':
      // the telegraph: head back, hood spread
      slowDown(e, dt, 10);
      facePlayer(g, e, dt, 8);
      e.attack = Math.min(1, e.stateT / S.windup);
      if (e.stateT >= S.windup) {
        setState(e, 'strike');
        e.vx = Math.sin(e.facing) * S.lungeSpeed;
        e.vz = Math.cos(e.facing) * S.lungeSpeed;
        e.hitDone = false;
        sfx(g, 'hiss', e.x, e.z, 0.8, 1.5);
      }
      break;
    case 'strike': {
      e.attack = Math.min(1, e.stateT / S.lungeTime);
      const inFront = Math.abs(angleDiff(e.facing, Math.atan2(p.x - e.x, p.z - e.z))) < 1.0;
      if (!e.hitDone && inFront && e.dist < e.radius + 0.4 + S.reach) {
        e.hitDone = true;
        hurtPlayer(g, S.damage, { x: e.x, z: e.z });
      }
      if (e.stateT >= S.lungeTime) { setState(e, 'recover'); e.cooldown = S.cooldown; }
      break;
    }
    case 'spitWind':
      slowDown(e, dt, 10);
      facePlayer(g, e, dt, 8);
      e.attack = Math.min(1, e.stateT / S.spitWindup);
      if (e.stateT >= S.spitWindup) {
        // lead the target a little
        const tx = p.x + (p.vx || 0) * 0.3, tz = p.z + (p.vz || 0) * 0.3;
        const a = Math.atan2(tx - e.x, tz - e.z);
        const hx = e.x + Math.sin(a) * 0.3, hz = e.z + Math.cos(a) * 0.3;
        spawnShot(g, { kind: 'venom', element: 'venom', color: COLORS.venom, x: hx, y: 0.65, z: hz, vx: Math.sin(a) * S.spitSpeed, vz: Math.cos(a) * S.spitSpeed, radius: 0.2, damage: S.damage, slow: S.spitSlow, life: 2 });
        g.particles.burst(hx, 0.68, hz, 6, 1.5, 0.3, 0.06, COLORS.venom, { up: 0.2 });
        sfx(g, 'hiss', e.x, e.z, 0.7, 2);
        setState(e, 'spit');
        e.spitCd = S.spitCooldown;
      }
      break;
    case 'spit':
      e.attack = Math.min(1, e.stateT / 0.35);
      if (e.stateT >= 0.35) { setState(e, 'recover'); e.cooldown = S.cooldown * 0.8; }
      break;
    case 'recover':
      slowDown(e, dt, 6);
      e.attack = Math.min(1, e.stateT / 0.5);
      if (e.stateT > 0.5) { e.attack = 0; setState(e, 'chase'); }
      break;
    default:
      setState(e, 'chase');
  }
  moveEnemy(g, e, dt);
}

function hiss(g, e) {
  if (e.hissed) return;
  e.hissed = true;
  sfx(g, 'hiss', e.x, e.z);
}
