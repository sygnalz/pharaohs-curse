// Guardian statues: the temple hound and the sacred cat. They sit on low
// plinths as limestone statues (untouchable) until the explorer walks close;
// then the stone cracks and falls away and a living animal leaps down.
//   dog: heavy pouncer: crouches (telegraph), then leaps at you.
//   cat: quick and twitchy: weaves in, and either pounces or rakes twice.

import { angleDiff, smoothstep } from '../../core/math.js';
import { ENEMY } from '../tuning.js';
import { hurtPlayer } from '../combat.js';
import { sfx, shake } from '../state.js';
import { COLORS } from '../particles.js';
import { makeEnemy, sense, steerTo, slowDown, moveEnemy, faceVelocity, facePlayer, setState, tickTimers, updateLost, returnHome } from './common.js';

export function createGuardian(g, type, x, z) {
  const S = ENEMY[type];
  const e = makeEnemy(g, type, x, z, S, { model: type + '_statue', woken: false, combo: 0, weave: g.rng.next() * 6 });
  // statues face one of the four walls
  e.facing = Math.round(e.facing / (Math.PI / 2)) * (Math.PI / 2);
  e.sleeping = true;
  e.hittable = false;
  e.wake = wakeGuardian;
  setState(e, 'statue');
  return e;
}

/** Stone starts to crack. Safe to call twice. */
function wakeGuardian(g, e) {
  e.awake = true;
  if (e.woken) return;
  e.woken = true;
  setState(e, 'wake');
  sfx(g, 'stoneCrack', e.x, e.z);
  shake(g, 0.25);
  g.particles.burst(e.x, 0.5, e.z, 14, 1.6, 0.8, 0.1, COLORS.stone, { up: 0.8, gravity: 6 });
}

export function updateGuardian(g, e, dt) {
  const S = ENEMY[e.type];
  tickTimers(e, dt);
  sense(g, e, dt);
  const p = g.player;

  switch (e.state) {
    case 'statue':
      if (!p.dead && e.dist < S.wakeRange && (e.los || e.dist < 1.6)) wakeGuardian(g, e);
      return;
    case 'wake': {
      const k = Math.min(1, e.stateT / S.wakeTime);
      e.attack = k;
      if (!p.dead) facePlayer(g, e, dt, 2 * smoothstep(0.5, 1, k));
      // stone chips flake off while it shudders
      if (Math.random() < dt * 20 * (1 - k)) {
        g.particles.spawn(e.x + (Math.random() - 0.5) * 0.6, 0.2 + Math.random() * e.height, e.z + (Math.random() - 0.5) * 0.6,
          (Math.random() - 0.5) * 1.5, 1 + Math.random(), (Math.random() - 0.5) * 1.5, 0.8, 0.06, 0.04, ...COLORS.stone, 1, 6, 0.3);
      }
      if (k >= 0.55 && e.model !== e.type) {
        // the shell bursts: the living animal underneath
        e.model = e.type;
        g.particles.burst(e.x, e.height * 0.5, e.z, 30, 3, 1, 0.14, COLORS.stone, { up: 1.2, gravity: 7 });
        g.particles.burst(e.x, e.height * 0.4, e.z, 16, 2, 1.2, 0.3, COLORS.dust, { a: 0.6, drag: 2, sizeEnd: 0.5 });
        sfx(g, e.type === 'dog' ? 'bark' : 'yowl', e.x, e.z);
      }
      if (k >= 1) {
        e.sleeping = false;
        e.hittable = true;
        e.attack = 0;
        setState(e, 'chase');
      }
      return;
    }
    case 'idle':
    case 'return':
      if (e.state === 'return' && returnHome(g, e, dt, S.speed * 0.5)) faceVelocity(e, dt, 5);
      else slowDown(e, dt);
      if (e.awake) setState(e, 'chase');
      else if (e.dist < S.wakeRange * 1.5 && e.los && !p.dead) { e.awake = true; setState(e, 'chase'); }
      if (e.state === 'return' && !e.returning) setState(e, 'idle');
      break;
    case 'chase': {
      if (p.dead) { slowDown(e, dt); break; }
      if (updateLost(g, e, dt)) { setState(e, 'return'); break; }
      let tx = p.x, tz = p.z;
      if (e.type === 'cat' && e.dist > 1.8 && e.los) {
        // weave side to side on the way in
        const a = Math.atan2(p.x - e.x, p.z - e.z), w = Math.sin(e.animT * 3 + e.weave) * 1.4;
        tx += Math.cos(a) * w; tz -= Math.sin(a) * w;
      }
      steerTo(g, e, tx, tz, S.speed, dt, 8);
      faceVelocity(e, dt, 8);
      if (e.cooldown <= 0 && e.los && e.dist < S.pounceRange) {
        setState(e, 'windup');
        if (e.type === 'dog') sfx(g, 'bark', e.x, e.z, 0.6, 0.8);
      }
      break;
    }
    case 'windup':
      slowDown(e, dt, 12);
      facePlayer(g, e, dt, 10);
      e.attack = Math.min(1, e.stateT / S.windup);
      if (e.stateT >= S.windup) {
        e.hitDone = false;
        if (e.type === 'cat' && e.dist < 1.15) { setState(e, 'swipe'); e.combo = 1; break; }
        setState(e, 'lunge');
        e.vx = Math.sin(e.facing) * S.lungeSpeed;
        e.vz = Math.cos(e.facing) * S.lungeSpeed;
        if (e.type === 'cat') sfx(g, 'yowl', e.x, e.z, 0.5, 1.4);
      }
      break;
    case 'lunge':
      e.attack = Math.min(1, e.stateT / S.lungeTime);
      bite(g, e, S, 1.0);
      if (e.stateT >= S.lungeTime) { setState(e, 'recover'); e.cooldown = S.cooldown; }
      break;
    case 'swipe':
      slowDown(e, dt, 10);
      facePlayer(g, e, dt, 8);
      e.attack = Math.min(1, e.stateT / 0.28);
      if (e.stateT > 0.12) bite(g, e, S, 1.3);
      if (e.stateT >= 0.28) {
        if (e.combo < 2) { e.combo++; e.hitDone = false; setState(e, 'swipe'); }
        else { setState(e, 'recover'); e.cooldown = S.cooldown; }
      }
      break;
    case 'recover':
      slowDown(e, dt, 6);
      e.attack = 0;
      if (e.stateT > S.recover) setState(e, 'chase');
      break;
    default:
      setState(e, 'chase');
  }
  moveEnemy(g, e, dt);
}

/** One hit per attack, if the player is in front and in reach. */
function bite(g, e, S, cone) {
  if (e.hitDone) return;
  const p = g.player;
  const inFront = Math.abs(angleDiff(e.facing, Math.atan2(p.x - e.x, p.z - e.z))) < cone;
  if (inFront && e.dist < e.radius + 0.4 + S.reach) {
    e.hitDone = true;
    hurtPlayer(g, S.damage, { x: e.x, z: e.z });
  }
}
