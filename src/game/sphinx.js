// The Great Sphinx: floor 4's guardian. It lies in the stairs court like a
// statue and wakes when the explorer walks in; the stairs stay barred until it
// falls. Every attack is telegraphed and only the attacks hurt (no contact
// damage):
//   swipe  - rears and rakes with a forepaw: a marked circle in front of it
//   pounce - crouches, then leaps onto a marked spot and sends out a shockwave
//   breath - opens its jaws and breathes a fan of sand (slows); two waves in phase 2
// Below half health it roars and turns faster and fiercer (phase 2).

import { SPHINX, GOLD } from './tuning.js';
import { makeEnemy, sense, steerTo, slowDown, moveEnemy, facePlayer, faceVelocity, setState, tickTimers } from './enemies/common.js';
import { spawnShot, spawnRing, spawnStrike, clearProjectiles } from './projectiles.js';
import { message, sfx, shake, addScore, addGold, persist, lightFlash } from './state.js';
import { COLORS } from './particles.js';
import { killEnemy } from './combat.js';
import { cellCenter, toCell, inRoom } from './grid.js';

const NAME = 'The Great Sphinx';
const SAND = COLORS.sandSpirit;

export function spawnSphinx(g) {
  g.guardian = null;
  const s = g.floor.sphinx;
  if (!s) return;
  g.sphinxRoom = (g.floor.rooms || []).find((r) => r.kind === 'stairs') || null;
  createSphinx(g, cellCenter(s.gx), cellCenter(s.gz), { facing: Math.atan2(s.faceX || 0, s.faceZ || 1) });
}

export function createSphinx(g, x, z, { awake = false, facing = 0 } = {}) {
  const e = makeEnemy(g, 'sphinx', x, z, { hp: SPHINX.hp, radius: SPHINX.radius, score: 0 }, {
    heavy: true, hittable: false, knockScale: 0.04, phase: 1, attackCd: 1.5, name: NAME, bossPhase: 1,
  });
  e.facing = facing;
  setState(e, 'dormant');
  e.onDeath = startDeath;
  g.enemies.push(e);
  g.guardian = e;
  if (awake) wake(g, e);
  return e;
}

function playerInCourt(g, e) {
  const p = g.player;
  if (g.sphinxRoom && inRoom(g.sphinxRoom, toCell(p.x), toCell(p.z))) return true;
  return e.dist < 5 && e.los;
}

export function updateSphinx(g, e, dt) {
  tickTimers(e, dt);
  sense(g, e, dt);
  e.attackCd -= dt;
  const p = g.player;

  switch (e.state) {
    case 'dormant':
      if (!p.dead && playerInCourt(g, e)) wake(g, e);
      return;
    case 'waking': {
      const k = Math.min(1, e.stateT / SPHINX.wakeTime);
      e.attack = k;
      if (Math.random() < 0.7) g.particles.burst(e.x + (Math.random() - 0.5) * 2, 0.3, e.z + (Math.random() - 0.5) * 2, 2, 2.5, 1, 0.25, COLORS.sand, { a: 0.5, up: 0.5 });
      if (!e.roared && k > 0.5) { e.roared = true; sfx(g, 'bossRoar', e.x, e.z, 1, 1.3); shake(g, 0.7); }
      if (k >= 1) { e.hittable = true; e.attack = 0; setState(e, 'walk'); }
      return;
    }
    case 'dying':
      updateDeath(g, e, dt);
      return;
  }

  // phase 2 below half health
  if (e.phase === 1 && e.hp < e.maxHp * 0.5) {
    e.phase = 2; e.bossPhase = 2;
    e.invuln = 1.2;
    setState(e, 'roar');
    sfx(g, 'bossRoar', e.x, e.z, 1, 1.15);
    shake(g, 0.8);
    lightFlash(g, e.x, 2, e.z, COLORS.gold, 4, 10, 0.5);
    g.particles.burst(e.x, 1.5, e.z, 40, 6, 1, 0.12, COLORS.gold, { up: 0.6 });
    message(g, 'The Sphinx roars! Its riddle has no answer.');
  }
  const ph = e.phase - 1;
  if (p.dead) { slowDown(e, dt); moveEnemy(g, e, dt); return; }

  switch (e.state) {
    case 'walk': {
      e.attack = 0;
      if (e.dist > 2.2) steerTo(g, e, p.x, p.z, SPHINX.speed[ph], dt, 3);
      else slowDown(e, dt, 5);
      faceVelocity(e, dt, 3);
      if (e.dist < 4) facePlayer(g, e, dt, 3);
      if (e.attackCd <= 0 && e.los) {
        const r = g.rng.next();
        if (e.dist < SPHINX.swipe.range) startSwipe(g, e);
        else if (e.dist < SPHINX.pounce.maxDist && r < 0.55) startPounce(g, e);
        else startBreath(g, e);
      }
      break;
    }
    case 'swipeWind':
      slowDown(e, dt, 10);
      e.attack = Math.min(1, e.stateT / SPHINX.swipe.windup);
      if (e.stateT >= SPHINX.swipe.windup) {
        // the strike already queued resolves the hit; add dust and noise
        g.particles.burst(e.swX, 0.2, e.swZ, 20, 4, 0.7, 0.18, COLORS.sand, { a: 0.7, up: 0.5 });
        shake(g, 0.4);
        sfx(g, 'hit', e.swX, e.swZ, 1.1, 0.7);
        recover(g, e);
      }
      break;
    case 'crouch':
      slowDown(e, dt, 12);
      facePlayer(g, e, dt, 6);
      e.attack = Math.min(1, e.stateT / SPHINX.pounce.windup);
      if (e.stateT >= SPHINX.pounce.windup) {
        setState(e, 'leap');
        const dx = e.tx - e.x, dz = e.tz - e.z;
        e.vx = dx / SPHINX.pounce.air; e.vz = dz / SPHINX.pounce.air;
        sfx(g, 'dash', e.x, e.z, 1, 0.6);
      }
      break;
    case 'leap':
      e.attack = Math.min(1, e.stateT / SPHINX.pounce.air);
      e.vx = (e.tx - e.x) / Math.max(0.05, SPHINX.pounce.air - e.stateT);
      e.vz = (e.tz - e.z) / Math.max(0.05, SPHINX.pounce.air - e.stateT);
      if (e.stateT >= SPHINX.pounce.air) {
        e.vx = e.vz = 0;
        spawnRing(g, { x: e.x, z: e.z, speed: 6, maxR: SPHINX.pounce.ring * (e.phase === 2 ? 1.3 : 1), thick: 0.45, damage: 1, color: COLORS.sand, y: 0.15 });
        g.particles.burst(e.x, 0.2, e.z, 34, 6, 0.9, 0.2, COLORS.sand, { a: 0.7, up: 0.6 });
        shake(g, 0.8);
        sfx(g, 'hit', e.x, e.z, 1.2, 0.5);
        recover(g, e);
      }
      break;
    case 'breathWind':
      slowDown(e, dt, 10);
      facePlayer(g, e, dt, 5);
      e.attack = Math.min(1, e.stateT / SPHINX.breath.windup);
      if (Math.random() < 0.6) {
        const hx = e.x + Math.sin(e.facing) * 1.5, hz = e.z + Math.cos(e.facing) * 1.5;
        g.particles.spawn(hx + (Math.random() - 0.5) * 0.6, 2 + Math.random() * 0.4, hz + (Math.random() - 0.5) * 0.6, 0, -0.3, 0, 0.6, 0.12, 0.02, ...SAND, 0.8, 0, 1);
      }
      if (e.stateT >= SPHINX.breath.windup) {
        breathe(g, e, 0);
        e.secondWave = e.phase === 2 ? 0.4 : 0;
        setState(e, 'breath');
      }
      break;
    case 'breath':
      e.attack = 1;
      if (e.secondWave > 0) { e.secondWave -= dt; if (e.secondWave <= 0) breathe(g, e, 0.5); }
      if (e.stateT >= 0.7) recover(g, e);
      break;
    case 'roar':
      slowDown(e, dt, 8);
      e.attack = Math.min(1, e.stateT / 1.1);
      if (e.stateT >= 1.1) { e.attack = 0; setState(e, 'walk'); e.attackCd = 0.6; }
      break;
    case 'recover':
      slowDown(e, dt, 6);
      e.attack = 0;
      if (e.stateT > 0.5) setState(e, 'walk');
      break;
    default:
      setState(e, 'walk');
  }
  moveEnemy(g, e, dt);
}

function recover(g, e) {
  setState(e, 'recover');
  e.attackCd = SPHINX.cooldown[e.phase - 1] * (0.8 + g.rng.next() * 0.5);
}

function wake(g, e) {
  if (e.state !== 'dormant') return;
  e.awake = true;
  setState(e, 'waking');
  sfx(g, 'stoneCrack', e.x, e.z, 1, 0.6);
  shake(g, 0.6);
  message(g, 'The Great Sphinx stirs. None shall pass!');
  g.audio?.setMusic?.('boss', g.floorIndex);
  g.music = 'boss';
}

function startSwipe(g, e) {
  facePlayer(g, e, 1, 50);
  const reach = Math.min(2.2, Math.max(1.2, e.dist - 0.3));
  e.swX = e.x + Math.sin(e.facing) * reach;
  e.swZ = e.z + Math.cos(e.facing) * reach;
  spawnStrike(g, { kind: 'slam', x: e.swX, z: e.swZ, delay: SPHINX.swipe.windup, radius: SPHINX.swipe.radius, damage: 1, color: COLORS.sand });
  setState(e, 'swipeWind');
  sfx(g, 'bark', e.x, e.z, 0.7, 0.45);
}

function startPounce(g, e) {
  const p = g.player, P = SPHINX.pounce;
  // land where the player is heading, never further than maxDist
  let tx = p.x + (p.vx || 0) * 0.4, tz = p.z + (p.vz || 0) * 0.4;
  const dx = tx - e.x, dz = tz - e.z, d = Math.hypot(dx, dz);
  if (d > P.maxDist) { tx = e.x + (dx / d) * P.maxDist; tz = e.z + (dz / d) * P.maxDist; }
  e.tx = tx; e.tz = tz;
  spawnStrike(g, { kind: 'slam', x: tx, z: tz, delay: P.windup + P.air, radius: P.radius, damage: 1, color: COLORS.sand });
  setState(e, 'crouch');
}

function startBreath(g, e) {
  setState(e, 'breathWind');
  sfx(g, 'bossSummon', e.x, e.z, 0.7, 0.8);
}

function breathe(g, e, offset) {
  const B = SPHINX.breath, n = B.count[e.phase - 1];
  const hx = e.x + Math.sin(e.facing) * 1.4, hz = e.z + Math.cos(e.facing) * 1.4;
  for (let k = 0; k < n; k++) {
    const a = e.facing + (k + offset - (n - 1) / 2) * B.spread;
    spawnShot(g, { kind: 'sand', element: 'sand', color: SAND, x: hx, y: 1.0, z: hz, vx: Math.sin(a) * B.speed, vz: Math.cos(a) * B.speed, radius: 0.4, damage: 1, slow: B.slow, life: 2.2 });
  }
  sfx(g, 'spiritFire', e.x, e.z, 0.8, 0.6);
}

// ---------------- death ----------------
function startDeath(g, e) {
  e.dead = false; // stays for the crumble
  e.hittable = false;
  setState(e, 'dying');
  clearProjectiles(g);
  sfx(g, 'bossRoar', e.x, e.z, 1, 0.8);
  shake(g, 1);
  message(g, 'The Great Sphinx crumbles to sand. The way up is open!');
  addScore(g, SPHINX.score, e.x, e.z);
  addGold(g, GOLD.sphinx, e.x, e.z);
  persist(g);
}

function updateDeath(g, e, dt) {
  const k = Math.min(1, e.stateT / SPHINX.deathTime);
  e.attack = k;
  for (let i = 0; i < 6; i++) {
    g.particles.spawn(e.x + (Math.random() - 0.5) * 2.2, 0.3 + Math.random() * 2.2 * (1 - k * 0.6), e.z + (Math.random() - 0.5) * 2.2,
      (Math.random() - 0.5) * 2, Math.random() * 1.2, (Math.random() - 0.5) * 2, 1.4, 0.16, 0.3, ...COLORS.sand, 0.8, 2.5, 1.5);
  }
  if (Math.random() < dt * 3) shake(g, 0.25);
  if (e.stateT >= SPHINX.deathTime) {
    e.dead = true;
    e.state = 'gone';
    g.audio?.setMusic?.('explore', g.floorIndex);
    g.music = 'explore';
  }
}

/** The guardian's HUD bar (when no Pharaoh is about). */
export function sphinxHud(g) {
  const live = (m) => m && m.type === 'sphinx' && m.awake && !m.dead && m.state !== 'dying';
  const e = live(g.guardian) ? g.guardian : g.enemies.find(live);
  if (!e) return null;
  return { name: NAME, hp: Math.max(0, e.hp), maxHp: e.maxHp };
}

/** True while a living guardian still bars the stairs. */
export const guardianAlive = (g) => g.enemies.some((e) => e.type === 'sphinx' && !e.dead);

/** Dev panel: every Sphinx still standing crumbles. */
export function defeatAllSphinxes(g) {
  let n = 0;
  for (const e of g.enemies) if (e.type === 'sphinx' && !e.dead && e.state !== 'dying') { e.hittable = true; e.hp = 0; killEnemy(g, e); n++; }
  return n;
}
