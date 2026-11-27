// Elemental spirits hover at range (4–7 units) and cast:
//   fire  – a spread of three bolts
//   water – an expanding ring wave (dash through it!)
//   sand  – a heavy blast that slows the player for 2 s
//   storm – lightning that lands on a marked spot after a short telegraph

import { ENEMY, SPIRIT_ATTACK as A } from '../tuning.js';
import { sfx } from '../state.js';
import { ELEMENT_COLOR } from '../particles.js';
import { spawnShot, spawnRing, spawnStrike } from '../projectiles.js';
import { makeEnemy, sense, checkWake, steerTo, slowDown, moveEnemy, facePlayer, setState, tickTimers, updateLost, returnHome } from './common.js';

const S = ENEMY.spirit;
const SOUND = { fire: 'spiritFire', water: 'spiritWater', sand: 'spiritSand', storm: 'spiritStorm' };
const ELEMENTS = ['fire', 'water', 'sand', 'storm'];

export function createSpirit(g, x, z, element) {
  const el = ELEMENTS.includes(element) ? element : ELEMENTS[(g.rng.next() * 4) | 0];
  const e = makeEnemy(g, 'spirit', x, z, S, {
    model: `spirit_${el}`, flying: true, element: el,
    strafeDir: g.rng.next() < 0.5 ? -1 : 1, bobPhase: g.rng.next() * 6.28,
  });
  e.model = `spirit_${el}`;
  e.color = ELEMENT_COLOR[el];
  e.y = 0.7;
  e.wake = (g2, s) => { s.awake = true; setState(s, 'hover'); s.cooldown = 1 + g2.rng.next(); };
  return e;
}

export function updateSpirit(g, e, dt) {
  tickTimers(e, dt);
  sense(g, e, dt);
  const p = g.player;
  e.y = 0.7 + Math.sin(e.animT * 2.3 + e.bobPhase) * 0.18;

  // wispy trail
  if (Math.random() < 0.6) {
    g.particles.spawn(e.x + (Math.random() - 0.5) * 0.3, e.y + 0.4 + Math.random() * 0.5, e.z + (Math.random() - 0.5) * 0.3,
      -e.vx * 0.2, 0.3, -e.vz * 0.2, 0.6, 0.12, 0.02, ...e.color, 0.7, -0.2, 1);
  }

  if (!e.awake || (e.state !== 'cast' && updateLost(g, e, dt))) {
    const a = e.animT * 0.5 + e.bobPhase;
    if (!returnHome(g, e, dt, S.speed * 0.5)) steerTo(g, e, e.homeX + Math.cos(a), e.homeZ + Math.sin(a), 0.8, dt, 2, true);
    checkWake(g, e);
    moveEnemy(g, e, dt);
    return;
  }

  if (e.state === 'cast') {
    slowDown(e, dt, 6);
    facePlayer(g, e, dt);
    const windup = e.element === 'sand' ? A.sand.windup : 0.4;
    e.attack = Math.min(1, e.stateT / windup);
    // gather energy: particles spiral inward
    if (Math.random() < 0.8) {
      const a = Math.random() * 6.28;
      g.particles.spawn(e.x + Math.cos(a) * 0.9, e.y + 0.8, e.z + Math.sin(a) * 0.9, -Math.cos(a) * 2, 0, -Math.sin(a) * 2, 0.4, 0.08, 0.02, ...e.color, 1);
    }
    if (e.stateT >= windup) {
      cast(g, e);
      e.attack = 0;
      e.cooldown = S.cooldown[0] + g.rng.next() * (S.cooldown[1] - S.cooldown[0]);
      setState(e, 'hover');
    }
  } else if (!p.dead) {
    // keep the preferred distance band, strafing inside it
    const dx = p.x - e.x, dz = p.z - e.z, d = e.dist || 1;
    if (!e.los || d > S.far) steerTo(g, e, p.x, p.z, S.speed, dt, 4);
    else if (d < S.near) steerTo(g, e, e.x - dx / d * 2, e.z - dz / d * 2, S.speed, dt, 4, true);
    else {
      if (Math.random() < dt * 0.3) e.strafeDir *= -1;
      steerTo(g, e, e.x - dz / d * 2 * e.strafeDir, e.z + dx / d * 2 * e.strafeDir, S.speed * 0.6, dt, 3, true);
    }
    facePlayer(g, e, dt, 6);
    if (e.cooldown <= 0 && e.los && d < 9) setState(e, 'cast');
  } else slowDown(e, dt);

  if (moveEnemy(g, e, dt)) e.strafeDir *= -1;
}

function cast(g, e) {
  const p = g.player;
  const base = Math.atan2(p.x - e.x, p.z - e.z);
  sfx(g, SOUND[e.element], e.x, e.z);
  switch (e.element) {
    case 'fire':
      for (let k = 0; k < A.fire.bolts; k++) {
        const a = base + (k - (A.fire.bolts - 1) / 2) * A.fire.spread;
        spawnShot(g, { kind: 'bolt', element: 'fire', color: e.color, x: e.x, y: 1, z: e.z, vx: Math.sin(a) * A.fire.speed, vz: Math.cos(a) * A.fire.speed, radius: 0.22, damage: A.fire.damage });
      }
      break;
    case 'water':
      spawnRing(g, { x: e.x, z: e.z, speed: A.water.speed, maxR: A.water.maxRadius, thick: A.water.thickness, damage: A.water.damage, color: e.color });
      break;
    case 'sand':
      spawnShot(g, { kind: 'sand', element: 'sand', color: e.color, x: e.x, y: 0.9, z: e.z, vx: Math.sin(base) * A.sand.speed, vz: Math.cos(base) * A.sand.speed, radius: 0.45, damage: A.sand.damage, slow: A.sand.slow });
      break;
    case 'storm': {
      // first bolt where the player stands, the chain follows where they're heading
      for (let k = 0; k < A.storm.chain; k++) {
        const lead = k * 0.45;
        spawnStrike(g, { kind: 'lightning', x: p.x + p.vx * lead, z: p.z + p.vz * lead, delay: A.storm.delay + k * A.storm.chainGap, radius: A.storm.radius, damage: A.storm.damage, color: e.color });
      }
      break;
    }
  }
}
