// Enemy roster: spawning from the floor's spawn list, per-type update
// dispatch, separation so crowds don't stack, and drawing.

import { mat4FromTRS } from '../../core/math.js';
import { ENEMY, PLAYER } from '../tuning.js';
import { cellCenter } from '../grid.js';
import { highlightDraws } from '../player.js';
import { createMummy, updateMummy, updateLids, mummyLights } from './mummy.js';
import { createBat, updateBat } from './bat.js';
import { createScarab, updateScarab } from './scarab.js';
import { createSpirit, updateSpirit } from './spirit.js';
import { createCobra, updateCobra } from './cobra.js';
import { createGuardian, updateGuardian } from './guardian.js';
import { updateSphinx } from '../sphinx.js';
import { createScorpion, updateScorpion, createPriest, updatePriest, createLocusts, updateLocusts, createCroc, updateCroc,
  createBennu, updateBennu, createUshabti, updateUshabti, createAnubis, updateAnubis } from './floorbeasts.js';

const UPDATE = { mummy: updateMummy, bat: updateBat, scarab: updateScarab, spirit: updateSpirit, cobra: updateCobra, dog: updateGuardian, cat: updateGuardian, sphinx: updateSphinx,
  scorpion: updateScorpion, priest: updatePriest, locusts: updateLocusts, croc: updateCroc, bennu: updateBennu, ushabti: updateUshabti, anubis: updateAnubis };

// the floor creatures (one unique to each floor)
const CREATE = { scorpion: createScorpion, priest: createPriest, locusts: createLocusts, croc: createCroc, bennu: createBennu, ushabti: createUshabti, anubis: createAnubis };

/** Create one enemy at world (x,z). opts: { sleeping, element, awake, summoned } */
export function spawnEnemy(g, type, x, z, opts = {}) {
  let e;
  if (type === 'mummy') e = createMummy(g, x, z, opts);
  else if (type === 'bat') e = createBat(g, x, z);
  else if (type === 'scarab') e = createScarab(g, x, z);
  else if (type === 'spirit') e = createSpirit(g, x, z, opts.element);
  else if (type === 'cobra') e = createCobra(g, x, z);
  else if (type === 'dog' || type === 'cat') e = createGuardian(g, type, x, z);
  else if (CREATE[type]) e = CREATE[type](g, x, z);
  else return null;
  e.summoned = !!opts.summoned;
  if (opts.awake) e.wake ? e.wake(g, e) : (e.awake = true);
  g.enemies.push(e);
  return e;
}

export function spawnFloorEnemies(g) {
  g.enemies.length = 0;
  g.lids.length = 0;
  for (const s of g.floor.spawns || []) {
    const x = cellCenter(s.gx), z = cellCenter(s.gz);
    if (s.type === 'scarab') {
      // one spawn entry = one small swarm
      for (let k = 0; k < ENEMY.scarab.perSpawn; k++) {
        spawnEnemy(g, 'scarab', x + (g.rng.next() - 0.5) * 1.2, z + (g.rng.next() - 0.5) * 1.2);
      }
    } else spawnEnemy(g, s.type, x, z, { sleeping: !!s.sleeping, element: s.element });
  }
}

export function updateEnemies(g, dt) {
  for (const e of g.enemies) {
    if (e.dead || e.isBoss) continue;
    const fn = UPDATE[e.type];
    if (fn) fn(g, e, dt);
  }
  updateLids(g, dt);
  separate(g);
  // dead regular enemies vanish at once (their death puff covers it); the boss stays for its finale
  let j = 0;
  for (const e of g.enemies) if (!e.dead || e.isBoss) g.enemies[j++] = e;
  g.enemies.length = j;
}

/**
 * Push overlapping enemies apart (and out of the player). Simple O(n²): a
 * floor never has more than a few dozen active enemies. Flyers only collide
 * with flyers so bats can swoop over mummies.
 */
function separate(g) {
  const list = g.enemies, p = g.player;
  for (let i = 0; i < list.length; i++) {
    const a = list[i];
    if (a.dead || a.sleeping) continue;
    for (let j = i + 1; j < list.length; j++) {
      const b = list[j];
      if (b.dead || b.sleeping || a.flying !== b.flying) continue;
      const dx = b.x - a.x, dz = b.z - a.z;
      const min = a.radius + b.radius;
      const d2 = dx * dx + dz * dz;
      if (d2 >= min * min) continue;
      const d = Math.sqrt(d2) || 0.01;
      const push = (min - d) * 0.5;
      const nx = d2 > 1e-6 ? dx / d : Math.random() - 0.5, nz = d2 > 1e-6 ? dz / d : Math.random() - 0.5;
      // heavier things (the boss) barely move
      const ha = a.isBoss || a.heavy, hb = b.isBoss || b.heavy;
      const wa = ha && !hb ? 0.1 : hb && !ha ? 1.9 : 1;
      const wb = 2 - wa;
      a.kx -= nx * push * wa * 6; a.kz -= nz * push * wa * 6;
      b.kx += nx * push * wb * 6; b.kz += nz * push * wb * 6;
    }
    if (!a.flying && !p.dead) {
      const dx = a.x - p.x, dz = a.z - p.z, min = a.radius + PLAYER.radius;
      const d2 = dx * dx + dz * dz;
      if (d2 < min * min && d2 > 1e-6) {
        const heavy = a.isBoss || a.heavy;
        const d = Math.sqrt(d2), push = (min - d) * (heavy ? 0 : 8);
        a.kx += (dx / d) * push; a.kz += (dz / d) * push;
        if (heavy) { p.kx -= (dx / d) * 6; p.kz -= (dz / d) * 6; }
      }
    }
  }
}

export function drawEnemies(g, out, takeMat, anim) {
  for (const e of g.enemies) {
    if (e.dead && !e.isBoss) continue;
    if (e.isBoss) continue; // boss.js draws itself
    if (e.state === 'sleep' || e.hidden) continue; // hidden under the lid / sunk into shadow
    anim.t = e.animT;
    anim.move = e.move;
    anim.attack = e.attack;
    anim.hurt = e.hurtT;
    anim.state = e.state;
    anim.bossPhase = e.bossPhase || 0;
    anim.coil = e.coil || 0;
    const start = out.length;
    g.models.draw(e.model, mat4FromTRS(takeMat(), e.x, e.y, e.z, e.facing), anim, out);
    if (e.flash > 0) {
      const tint = e.tint || (e.tint = [1, 1, 1]); // per-enemy so draws don't share one array
      tint[0] = 1 + e.flash * 2; tint[1] = 1 + e.flash * 1.6; tint[2] = 1 + e.flash * 1.2;
      highlightDraws(out, start, e.flash * 1.5, tint);
    }
  }
  // sarcophagus lids: closed over sleepers, slid aside once opened
  for (const l of g.lids) {
    const t = l.t * l.t * (3 - 2 * l.t);
    const c = Math.cos(l.rot), s = Math.sin(l.rot);
    const off = t * 1.1;
    anim.t = l.t; anim.move = 0; anim.attack = 0; anim.hurt = 0;
    anim.state = l.opening ? (l.t >= 1 ? 'open' : 'opening') : 'closed';
    // slide along the lid's local X and swing a little as it scrapes off
    g.models.draw('sarcophagus_lid', mat4FromTRS(takeMat(), l.x + c * off, 0, l.z - s * off, l.rot + t * 0.35), anim, out);
  }
}

/** Spirits glow; awake mummies carry dim eye lights. */
export function enemyLights(g, push) {
  for (const e of g.enemies) {
    if (e.dead || e.type !== 'spirit') continue;
    push(e.x, e.y + 0.9, e.z, e.color, 1.1 + e.attack * 1.5, 4.5);
  }
  for (const e of g.enemies) if (!e.dead && e.type === 'bennu') push(e.x, e.y, e.z, [1.0, 0.5, 0.15], 1.2 + (e.state === 'dive' ? 1 : 0), 4.5);
  mummyLights(g, push);
}
