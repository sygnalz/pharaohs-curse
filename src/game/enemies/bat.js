// Bat: fast and fragile. Circles the player on erratic sine swoops, dives in
// for a bite, then retreats before diving again. Waking one wakes its flock.

import { ENEMY } from '../tuning.js';
import { hurtPlayer, noise } from '../combat.js';
import { sfx } from '../state.js';
import { makeEnemy, sense, checkWake, steerTo, moveEnemy, faceVelocity, setState, tickTimers, updateLost, returnHome } from './common.js';
import { PLAYER } from '../tuning.js';

const S = ENEMY.bat;

export function createBat(g, x, z) {
  const e = makeEnemy(g, 'bat', x, z, S, {
    flying: true, knockScale: 1.4,
    orbitA: g.rng.next() * Math.PI * 2, orbitDir: g.rng.next() < 0.5 ? -1 : 1,
    bobPhase: g.rng.next() * 6.28, swoopT: 1 + g.rng.next() * 2,
  });
  e.y = 1.5;
  e.wake = (g2, b) => {
    if (b.awake) return;
    b.awake = true;
    setState(b, 'orbit');
    sfx(g2, 'batScreech', b.x, b.z, 0.8);
    noise(g2, b.x, b.z, 5); // the flock goes up together
  };
  return e;
}

export function updateBat(g, e, dt) {
  tickTimers(e, dt);
  sense(g, e, dt);
  const p = g.player;
  // flap-bob between 1.2 and 1.8 units
  e.y = 1.5 + Math.sin(e.animT * 5 + e.bobPhase) * 0.3;

  if (!e.awake || updateLost(g, e, dt)) {
    // lazy hover around the roost (flying back to it first if it lost you)
    const a = e.animT * 0.8 + e.bobPhase;
    if (!returnHome(g, e, dt, S.speed * 0.4)) steerTo(g, e, e.homeX + Math.cos(a) * 0.8, e.homeZ + Math.sin(a) * 0.8, 1.2, dt, 3, true);
    checkWake(g, e);
    moveEnemy(g, e, dt);
    return;
  }
  if (p.dead) setState(e, 'retreat');

  switch (e.state) {
    case 'orbit': {
      e.orbitA += e.orbitDir * dt * (S.speed / S.orbit) * 0.55;
      const wob = 1 + 0.3 * Math.sin(e.animT * 3.1 + e.bobPhase);
      const tx = p.x + Math.cos(e.orbitA) * S.orbit * wob;
      const tz = p.z + Math.sin(e.orbitA) * S.orbit * wob;
      steerTo(g, e, tx, tz, S.speed * 0.8, dt, 5);
      e.swoopT -= dt;
      if (e.swoopT <= 0 && e.los) setState(e, 'swoop');
      break;
    }
    case 'swoop': {
      // dive straight at the player with a sideways sine wiggle
      const dx = p.x - e.x, dz = p.z - e.z, d = Math.hypot(dx, dz) || 1;
      const side = Math.sin(e.stateT * 14) * 2.5;
      e.vx = (dx / d) * S.speed + (-dz / d) * side;
      e.vz = (dz / d) * S.speed + (dx / d) * side;
      if (d < e.radius + PLAYER.radius + 0.25) {
        hurtPlayer(g, S.damage, { x: e.x, z: e.z });
        startRetreat(g, e);
      } else if (e.stateT > 1.3) startRetreat(g, e);
      break;
    }
    case 'retreat': {
      const dx = e.x - p.x, dz = e.z - p.z, d = Math.hypot(dx, dz) || 1;
      e.vx = (dx / d) * S.speed * 0.8 + Math.cos(e.animT * 6) * 1.5;
      e.vz = (dz / d) * S.speed * 0.8 + Math.sin(e.animT * 6) * 1.5;
      if (e.stateT > S.retreat && !p.dead) {
        setState(e, 'orbit');
        e.orbitA = Math.atan2(e.z - p.z, e.x - p.x);
        e.swoopT = S.swoopEvery[0] + g.rng.next() * (S.swoopEvery[1] - S.swoopEvery[0]);
      }
      break;
    }
    default:
      setState(e, 'orbit');
  }
  if (moveEnemy(g, e, dt) && e.state === 'orbit') e.orbitDir *= -1; // bounce off walls by reversing the circle
  faceVelocity(e, dt, 12);
}

function startRetreat(g, e) {
  setState(e, 'retreat');
  if (Math.random() < 0.4) sfx(g, 'batScreech', e.x, e.z, 0.5);
}
