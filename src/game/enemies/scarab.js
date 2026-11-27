// Scarab: tiny, quick, weak. A swarm circles the player at close range and
// individual beetles dart in for a nibble. Dangerous in numbers.

import { ENEMY, PLAYER, WAKE } from '../tuning.js';
import { hurtPlayer } from '../combat.js';
import { sfx } from '../state.js';
import { makeEnemy, sense, checkWake, steerTo, moveEnemy, faceVelocity, setState, tickTimers, updateLost, returnHome } from './common.js';

const S = ENEMY.scarab;

export function createScarab(g, x, z) {
  const e = makeEnemy(g, 'scarab', x, z, S, {
    knockScale: 1.6,
    swarmA: g.rng.next() * Math.PI * 2,
    swarmR: 1.1 + g.rng.next() * 0.9,
    phase: g.rng.next() * 6.28,
  });
  e.wake = (g2, s) => { s.awake = true; setState(s, 'swarm'); };
  return e;
}

export function updateScarab(g, e, dt) {
  tickTimers(e, dt);
  sense(g, e, dt);
  const p = g.player;

  if (!e.awake || updateLost(g, e, dt)) {
    // skitter around the nest in little jerks (scurrying back to it first if it lost you)
    const a = e.animT * 1.7 + e.phase;
    if (!returnHome(g, e, dt, S.speed * 0.5)) steerTo(g, e, e.homeX + Math.cos(a) * 0.7, e.homeZ + Math.sin(a * 1.3) * 0.7, 1.5, dt, 6, true);
    checkWake(g, e, WAKE.scarabRange);
  } else if (p.dead) {
    steerTo(g, e, e.homeX, e.homeZ, S.speed * 0.6, dt, 6);
  } else if (e.state === 'dart') {
    steerTo(g, e, p.x, p.z, S.speed * 1.35, dt, 12, true);
    if (e.dist < e.radius + PLAYER.radius + 0.15) {
      hurtPlayer(g, S.damage, { x: e.x, z: e.z });
      e.cooldown = S.nibbleCooldown + g.rng.next() * 0.6;
      setState(e, 'swarm');
    } else if (e.stateT > 0.7) { e.cooldown = 0.6; setState(e, 'swarm'); }
  } else {
    // swarm ring that breathes in and out around the player
    e.swarmA += dt * (2.2 + Math.sin(e.phase) * 0.6);
    const r = e.swarmR + Math.sin(e.animT * 2 + e.phase) * 0.5;
    steerTo(g, e, p.x + Math.cos(e.swarmA) * r, p.z + Math.sin(e.swarmA) * r, S.speed, dt, 8);
    if (e.cooldown <= 0 && e.dist < 3 && e.los && g.rng.next() < dt * 2) setState(e, 'dart');
    if (e.dist < 6 && g.worldTime - (g.scarabSfxT || 0) > 0.9) {
      g.scarabSfxT = g.worldTime;
      sfx(g, 'scarabSkitter', e.x, e.z, 0.5);
    }
  }
  moveEnemy(g, e, dt);
  faceVelocity(e, dt, 14);
}
