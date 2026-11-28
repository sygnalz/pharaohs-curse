// The Pharaoh. Sleeps in the tomb on floor 7 until the player enters the
// chamber. Three phases by remaining health:
//   1 (>66%)  staff slam with a shockwave, summons two mummies every ~12 s
//   2 (>33%)  adds rings of curse orbs
//   3         sandstorm (fog + desaturation), summons spirits too, faster
// Every attack is telegraphed on the ground before it lands.

import { mat4FromTRS } from '../core/math.js';
import { BOSS, GOLD } from './tuning.js';
import { makeEnemy, sense, steerTo, slowDown, moveEnemy, facePlayer, faceVelocity, setState, tickTimers } from './enemies/common.js';
import { spawnEnemy } from './enemies/index.js';
import { spawnShot, spawnRing, spawnStrike, clearProjectiles } from './projectiles.js';
import { killEnemy } from './combat.js';
import { message, sfx, shake, flash, addScore, addGold, persist, lightFlash } from './state.js';
import { COLORS } from './particles.js';
import { highlightDraws } from './player.js';
import { cellCenter, toCell, inRoom, freeSpotNear } from './grid.js';

import { pharaohFor, pharaohByKey } from './pharaohs.js';

export const BOSS_NAME = 'The Pharaoh'; // fallback; each pyramid has its own (pharaohs.js)
const SUMMON_CAP = 10;
const ELEMENTS = ['fire', 'water', 'sand', 'storm'];

export function spawnBoss(g) {
  const b = g.floor.boss;
  if (!b) { g.boss = null; return; }
  createBoss(g, cellCenter(b.gx), cellCenter(b.gz), pharaohFor(g.pyramid || 1));
}

/** The Pharaoh of a pyramid (or any ruler, from the dev panel) at x, z. */
export function createBoss(g, x, z, ruler, { awake = false } = {}) {
  ruler = typeof ruler === 'string' ? pharaohByKey(ruler) : ruler || pharaohFor(g.pyramid || 1);
  const mods = ruler.mods || {};
  const e = makeEnemy(g, 'pharaoh', x, z, { hp: BOSS.hp * (mods.hpMul || 1), radius: BOSS.radius, score: 0 }, {
    isBoss: true, hittable: false, knockScale: 0.08, phase: 1, attackCd: 2, summonT: BOSS.summonEvery * 0.6,
    name: ruler.name, ruler, mods, glow: 0, spin: 0, shockT: 0,
    col: ruler.particle, orbElement: 'curse_' + ruler.key, model: 'pharaoh_' + ruler.key,
    // later pyramids: attacks come a little faster
    cdPyr: Math.max(0.7, 1 - BOSS.repeatCdStep * ((g.pyramid || 1) - 1)),
  });
  e.facing = 0;
  setState(e, 'dormant');
  e.onDeath = startDeath;
  g.enemies.push(e);
  g.boss = e;
  g.sandstorm = 0;
  if (awake) wake(g, e);
  return e;
}

function playerInChamber(g, e) {
  const p = g.player;
  if (g.tombRoom && inRoom(g.tombRoom, toCell(p.x), toCell(p.z))) return true;
  return e.dist < 7 && e.los; // fallback if the room rect is unavailable
}

/** Every Pharaoh on the floor (the dev panel can spawn any number of them). */
const pharaohs = (g) => g.enemies.filter((e) => e.type === 'pharaoh');
const fighting = (e) => e.state !== 'dying' && e.state !== 'gone';

export function updateBoss(g, dt) {
  for (const e of pharaohs(g)) updateOne(g, e, dt);
}

function updateOne(g, e, dt) {
  if (e.state === 'gone') return;
  tickTimers(e, dt);
  sense(g, e, dt);
  const p = g.player;
  e.attackCd -= dt;

  switch (e.state) {
    case 'dormant':
      if (!p.dead && playerInChamber(g, e)) wake(g, e);
      return;
    case 'waking':
      facePlayer(g, e, dt, 2);
      e.glow = Math.min(1, e.stateT / BOSS.wakeTime);
      if (Math.random() < 0.6) g.particles.burst(e.x, 0.2, e.z, 2, 3, 1, 0.25, COLORS.sand, { a: 0.5, up: 0.4 });
      if (e.stateT >= BOSS.wakeTime) { e.hittable = true; setState(e, 'walk'); }
      return;
    case 'dying':
      updateDeath(g, e, dt);
      return;
  }

  // ----- phase changes -----
  const frac = e.hp / e.maxHp;
  const want = frac > 0.66 ? 1 : frac > 0.33 ? 2 : 3;
  if (want > e.phase) {
    e.phase = want;
    e.invuln = 1.2;
    shake(g, 0.7);
    sfx(g, 'bossRoar', e.x, e.z);
    g.particles.burst(e.x, 1.5, e.z, 40, 6, 1, 0.12, e.phase === 3 ? COLORS.sand : e.col, { up: 0.6 });
    message(g, e.phase === 2 ? `${e.name} calls upon the curse!` : 'A sandstorm howls through the tomb!');
    if (e.phase === 3) g.sandstorm = 0.001;
    setState(e, 'walk');
    e.attack = 0;
  }
  if (g.sandstorm > 0) g.sandstorm = Math.min(1, g.sandstorm + dt * 0.5);

  const ph = e.phase - 1;
  const cdScale = BOSS.cooldownScale[ph] * (e.mods.cdMul || 1) * e.cdPyr;
  if (p.dead) { slowDown(e, dt); moveEnemy(g, e, dt); return; }

  switch (e.state) {
    case 'walk': {
      e.attack = 0;
      if (e.dist > BOSS.slamRange * 0.9) steerTo(g, e, p.x, p.z, BOSS.speed[ph] * (e.mods.speedMul || 1), dt, 3);
      else slowDown(e, dt, 5);
      faceVelocity(e, dt, 4);
      if (e.dist < 4) facePlayer(g, e, dt, 4);
      e.summonT -= dt;
      if (e.summonT <= 0) { setState(e, 'summon'); e.summonT = BOSS.summonEvery * (e.phase === 3 ? 0.85 : 1); break; }
      if (e.attackCd <= 0) {
        const r = g.rng.next();
        if (e.phase >= 2 && r < 0.3) startRain(g, e);
        else if (e.dist > 4.5 || r < 0.55) startOrbs(g, e);
        else startSlam(g, e);
      }
      break;
    }
    case 'slamWind':
      slowDown(e, dt, 8);
      e.attack = Math.min(0.6, (e.stateT / BOSS.slamTelegraph) * 0.6);
      if (e.stateT >= BOSS.slamTelegraph) {
        // impact: the strike (already queued) resolves now; add a travelling shockwave
        spawnRing(g, { x: e.slamX, z: e.slamZ, speed: BOSS.shockSpeed, maxR: BOSS.shockMax * (e.mods.slamMul || 1), thick: 0.5, damage: 1, color: COLORS.sand, y: 0.15 });
        if ((e.mods.shockRings || 1) > 1) { e.shockT = BOSS.shockGap; e.shockX = e.slamX; e.shockZ = e.slamZ; }
        g.particles.burst(e.slamX, 0.2, e.slamZ, 26, 5, 0.8, 0.18, COLORS.sand, { a: 0.7, up: 0.6 });
        lightFlash(g, e.slamX, 1, e.slamZ, e.col, 3, 6, 0.3);
        shake(g, 0.6);
        sfx(g, 'hit', e.slamX, e.slamZ, 1.2, 0.6);
        setState(e, 'recover');
        e.attackCd = (1.6 + g.rng.next() * 0.8) * cdScale;
      }
      break;
    case 'orbWind': {
      slowDown(e, dt, 8);
      e.attack = Math.min(1, e.stateT / BOSS.orbTelegraph);
      const n = orbCount(e, ph);
      // orbs gather in a ring around the Pharaoh before they fly
      g.particles.ring(e.x, 1.4 + e.attack * 0.6, e.z, 1.3 - e.attack * 0.3, n, 0.18 + e.attack * 0.1, e.col, 0.5 + e.attack * 0.5, e.stateT);
      if (e.stateT >= BOSS.orbTelegraph) {
        fireOrbRing(g, e, n, 0);
        if (e.phase === 3) e.secondWave = 0.35; else e.secondWave = 0;
        setState(e, 'recover');
        e.attackCd = (2 + g.rng.next()) * cdScale;
      }
      break;
    }
    case 'summon':
      slowDown(e, dt, 8);
      e.attack = Math.min(1, e.stateT / 0.9);
      if (Math.random() < 0.7) {
        const a = Math.random() * 6.28;
        g.particles.spawn(e.x + Math.cos(a) * 2.5, 0.1, e.z + Math.sin(a) * 2.5, -Math.cos(a) * 2.5, 1.2, -Math.sin(a) * 2.5, 0.8, 0.12, 0.03, ...e.col, 1);
      }
      if (e.stateT >= 0.9) {
        summon(g, e);
        setState(e, 'recover');
      }
      break;
    case 'recover':
      slowDown(e, dt, 6);
      e.attack = Math.max(0, e.attack - dt * 3);
      if (e.secondWave > 0) {
        e.secondWave -= dt;
        if (e.secondWave <= 0) fireOrbRing(g, e, orbCount(e, ph), 0.5);
      }
      if (e.stateT > 0.7 / (cdScale + 0.3)) setState(e, 'walk');
      break;
    case 'rainWind':
      slowDown(e, dt, 8);
      e.attack = Math.min(1, e.stateT / 0.5);
      if (e.stateT >= 0.5) { setState(e, 'recover'); e.attackCd = (1.8 + g.rng.next() * 0.8) * cdScale; }
      break;
    default:
      setState(e, 'walk');
  }
  // Khufu: the second shockwave of a slam
  if (e.shockT > 0) {
    e.shockT -= dt;
    if (e.shockT <= 0) {
      spawnRing(g, { x: e.shockX, z: e.shockZ, speed: BOSS.shockSpeed * 0.8, maxR: BOSS.shockMax, thick: 0.5, damage: 1, color: e.col, y: 0.15 });
      shake(g, 0.3);
    }
  }

  // No contact damage: standing next to the Pharaoh is safe; only its
  // telegraphed attacks (slam, shockwave, orbs, curse rain) can hurt.
  moveEnemy(g, e, dt);
}

function wake(g, e) {
  e.awake = true;
  setState(e, 'waking');
  sfx(g, 'bossRoar', e.x, e.z);
  shake(g, 0.9);
  flash(g, 0.3);
  message(g, `${e.name}, ${e.ruler.epithet}, awakens!`);
  g.audio?.setMusic?.('boss', g.floorIndex);
  g.music = 'boss';
}

function startSlam(g, e) {
  facePlayer(g, e, 1, 50);
  // aim between the Pharaoh and the player, never further than the staff reaches
  const reach = Math.min(1.8, Math.max(0.8, e.dist - 0.5));
  e.slamX = e.x + Math.sin(e.facing) * reach;
  e.slamZ = e.z + Math.cos(e.facing) * reach;
  spawnStrike(g, { kind: 'slam', x: e.slamX, z: e.slamZ, delay: BOSS.slamTelegraph, radius: BOSS.slamRange, damage: 1, color: COLORS.sand });
  setState(e, 'slamWind');
}

const orbCount = (e, ph) => Math.round(BOSS.orbs[ph] * (e.mods.orbMul || 1));

/** Curse rain: bolts called down on the player and around them. */
function startRain(g, e) {
  setState(e, 'rainWind');
  const p = g.player, R = BOSS.rain;
  const n = R.count + (e.mods.rain || 0) + (e.phase === 3 ? 1 : 0);
  // lead the player a little so standing still isn't the only answer
  const lx = p.x + (p.vx || 0) * 0.5, lz = p.z + (p.vz || 0) * 0.5;
  for (let k = 0; k < n; k++) {
    const a = g.rng.next() * Math.PI * 2, r = k === 0 ? 0 : R.spread * (0.4 + g.rng.next() * 0.6);
    spawnStrike(g, { kind: 'lightning', x: lx + Math.cos(a) * r, z: lz + Math.sin(a) * r, delay: R.telegraph + k * 0.12, radius: R.radius, damage: 1, color: e.col });
  }
  sfx(g, 'bossSummon', e.x, e.z, 0.7, 1.7);
}

function startOrbs(g, e) {
  setState(e, 'orbWind');
  sfx(g, 'bossSummon', e.x, e.z, 0.6, 1.4);
}

function fireOrbRing(g, e, n, offset) {
  if (n <= 0) return;
  for (let k = 0; k < n; k++) {
    const a = ((k + offset) / n) * Math.PI * 2;
    spawnShot(g, { kind: 'curse', element: e.orbElement || 'curse', color: e.col || COLORS.curse, x: e.x + Math.sin(a) * 1.2, y: 1.2, z: e.z + Math.cos(a) * 1.2, vx: Math.sin(a) * BOSS.orbSpeed, vz: Math.cos(a) * BOSS.orbSpeed, radius: 0.28, damage: 1, life: 4 });
  }
  sfx(g, 'spiritFire', e.x, e.z, 0.7, 0.7);
}

function summon(g, e) {
  sfx(g, 'bossSummon', e.x, e.z);
  let alive = 0;
  for (const m of g.enemies) if (!m.dead && m.summoned) alive++;
  const spawnOne = (type, element) => {
    if (alive >= SUMMON_CAP) return;
    const s = freeSpotNear(g, e.x, e.z, 3.5);
    spawnEnemy(g, type, s.x, s.z, { awake: true, summoned: true, element });
    g.particles.burst(s.x, 0.4, s.z, 18, 2.5, 0.9, 0.2, COLORS.sand, { a: 0.7, up: 1 });
    alive++;
  };
  spawnOne('mummy');
  spawnOne('mummy');
  for (let k = 0; k < (e.mods.summonExtra || 0); k++) spawnOne(g.rng.next() < 0.5 ? 'mummy' : 'scarab');
  if (e.phase === 3) spawnOne('spirit', ELEMENTS[(g.rng.next() * 4) | 0]);
  if (e.phase === 3 && g.rng.next() < 0.5) spawnOne('spirit', ELEMENTS[(g.rng.next() * 4) | 0]);
  message(g, 'The dead rise to serve their king.', 'summon', 20);
}

// ---------------- death ----------------
function startDeath(g, e) {
  e.dead = false; // stay in the list for the finale, but untargetable
  e.hittable = false;
  setState(e, 'dying');
  e.hp = 0;
  // the curse breaks: every servant crumbles with its master (once no other Pharaoh still stands)
  if (!g.enemies.some((m) => m !== e && m.type === 'pharaoh' && fighting(m))) {
    for (const m of g.enemies) if (m !== e && !m.dead && m.state !== 'dying') killEnemy(g, m);
    clearProjectiles(g);
  }
  sfx(g, 'bossRoar', e.x, e.z, 1, 0.7);
  shake(g, 1);
  message(g, `${e.name} crumbles to dust!`);
  addScore(g, BOSS.score);
  addGold(g, GOLD.boss, e.x, e.z);
  persist(g);
}

function updateDeath(g, e, dt) {
  const k = Math.min(1, e.stateT / BOSS.deathTime);
  e.y = -k * k * 1.6;
  e.glow = k;
  e.spin += dt * k * 2;
  g.sandstorm = Math.max(0, g.sandstorm - dt);
  // sand pours off the body
  const n = 4 + (k * 10) | 0;
  for (let i = 0; i < n; i++) {
    g.particles.spawn(e.x + (Math.random() - 0.5) * 1.4, 0.3 + Math.random() * 3 * (1 - k * 0.6), e.z + (Math.random() - 0.5) * 1.4,
      (Math.random() - 0.5) * 2, Math.random() * 1.5, (Math.random() - 0.5) * 2, 1.4, 0.16, 0.3, ...COLORS.sand, 0.8, 2.5, 1.5);
  }
  if (Math.random() < 0.3) g.particles.burst(e.x, 1.5, e.z, 3, 4, 1.2, 0.06, COLORS.gold, { up: 1.5, drag: 0.5 });
  if (Math.random() < dt * 3) shake(g, 0.3);
  g.fx.flash = Math.max(g.fx.flash, k * k * 0.85);
  if (e.stateT >= BOSS.deathTime) {
    e.state = 'gone';
    e.dead = true;
    e.hittable = false;
  }
}

export function drawBoss(g, out, takeMat, anim) {
  for (const e of pharaohs(g)) drawOne(g, e, out, takeMat, anim);
}

function drawOne(g, e, out, takeMat, anim) {
  if (e.state === 'gone') return;
  anim.t = e.animT;
  anim.move = e.move;
  anim.attack = e.attack;
  anim.hurt = e.hurtT;
  anim.state = e.state === 'dying' ? 'crumble' : e.state;
  anim.bossPhase = e.phase; // the model shows a stronger aura in phases 2 and 3
  const start = out.length;
  g.models.draw(g.models.has && !g.models.has(e.model) ? 'pharaoh' : e.model, mat4FromTRS(takeMat(), e.x, e.y, e.z, e.facing + e.spin), anim, out);
  if (e.flash > 0 || e.invuln > 0) {
    const f = Math.max(e.flash, e.invuln > 0 ? 0.3 : 0);
    const tint = e.tint || (e.tint = [1, 1, 1]);
    tint[0] = 1 + f * 1.5; tint[1] = 1 + f * 1.2; tint[2] = 1 + f;
    highlightDraws(out, start, f * 1.2, tint);
  }
}

export function bossLights(g, push) {
  for (const e of pharaohs(g)) oneLight(g, e, push);
}

function oneLight(g, e, push) {
  if (e.state === 'gone' || e.state === 'dormant') return;
  if (e.state === 'dying') {
    // gold light floods the chamber as the curse lifts
    const k = Math.min(1, e.stateT / BOSS.deathTime);
    push(e.x, 2.5, e.z, COLORS.gold, 2 + k * 10, 6 + k * 26);
    return;
  }
  push(e.x, 3.2, e.z, e.col, 0.6 + e.glow * 0.6 + e.attack * 1.5, 5);
}

export function bossHud(g) {
  let e = g.boss;
  if (!e || !e.awake || e.state === 'gone') e = pharaohs(g).find((m) => m.awake && m.state !== 'gone');
  if (!e) return null;
  return { name: `Pharaoh ${e.name}`, hp: Math.max(0, e.hp), maxHp: e.maxHp };
}

// tiny helper so callers can ask whether the boss fight is over
// (with several Pharaohs, the fight is over once the last of them is gone)
export const bossDefeated = (g) => !!g.boss && pharaohs(g).every((e) => e.state === 'gone');

/** Dev panel: strike down every Pharaoh still standing. */
export function defeatAllPharaohs(g) {
  let n = 0;
  for (const e of pharaohs(g)) if (fighting(e)) { e.hittable = true; e.hp = 0; killEnemy(g, e); n++; }
  return n;
}
