// Pickups: canopic jars (carried heals), oil flasks, gold treasure, the
// floor's scarab key, and hearts dropped by broken pots. They bob, spin and
// glow so they read in the dark.

import { mat4FromTRS } from '../core/math.js';
import { onTreasure } from './floortwist.js';
import { PICKUP, PLAYER, POT, GOLD } from './tuning.js';
import { message, sfx, addScore, addGold, flash, shake, lightFlash, label } from './state.js';
import { COLORS } from './particles.js';
import { cellCenter, toCell } from './grid.js';

const HEART_GLOW = [1.6, 0.5, 0.35];
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];

export function setupPickups(g) {
  g.pickups.length = 0;
  for (const it of g.floor.pickups || []) addPickup(g, it.type, it.gx, it.gz);
  if (g.floor.key) addPickup(g, 'key', g.floor.key.gx, g.floor.key.gz);
}

function addPickup(g, type, gx, gz) {
  g.pickups.push({ type, gx, gz, x: cellCenter(gx), z: cellCenter(gz), phase: g.rng.next() * 6.28, taken: false, y: 0.4 });
}

/** A heart pops out of a broken pot with a little hop (world x,z). */
export function spawnHeart(g, x, z) {
  g.pickups.push({
    type: 'heart', gx: toCell(x), gz: toCell(z), x, z, y: 0.3, vy: POT.heartHop,
    phase: g.rng.next() * 6.28, taken: false, life: POT.heartLife, age: 0,
  });
}

/** Hearts: hop, settle, bob; fade out if ignored. Returns false once gone. */
function updateHeart(g, it, dt) {
  it.age += dt;
  it.life -= dt;
  if (it.life <= 0) {
    it.taken = true;
    g.particles.burst(it.x, it.y + 0.3, it.z, 6, 1, 0.5, 0.05, COLORS.heal, { up: 1, a: 0.6 });
    return false;
  }
  // the heart model bobs by itself; we only animate the hop out of the pot
  const rest = 0;
  if (it.vy !== 0) {
    it.vy -= POT.heartGravity * dt;
    it.y += it.vy * dt;
    if (it.y <= rest && it.vy < 0) { it.y = rest; it.vy = 0; }
  } else it.y = rest;
  return true;
}

export function updatePickups(g, dt) {
  const p = g.player;
  for (const it of g.pickups) {
    if (it.taken) continue;
    if (it.type === 'heart') {
      if (!updateHeart(g, it, dt)) continue;
      if (Math.random() < 3 * dt) {
        const c = Math.random() < 0.5 ? COLORS.heal : COLORS.gold;
        g.particles.spawn(it.x + (Math.random() - 0.5) * 0.4, it.y + 0.2 + Math.random() * 0.3, it.z + (Math.random() - 0.5) * 0.4,
          0, 0.5, 0, 0.7, 0.04, 0.01, c[0] * 0.6, c[1] * 0.6, c[2] * 0.6, 0.9);
      }
      // a short grace period so the hop is visible before it can be grabbed
      if (p.dead || it.age < 0.3) continue;
      const dx = p.x - it.x, dz = p.z - it.z;
      if (dx * dx + dz * dz < POT.heartRadius * POT.heartRadius) collectHeart(g, it);
      continue;
    }
    it.y = (it.type === 'key' ? 0.75 : 0.35) + Math.sin(g.worldTime * 2.2 + it.phase) * 0.12;
    // gentle sparkle so loot stands out even outside the torch light
    const rate = it.type === 'key' ? 14 : it.type === 'treasure' ? 3 : 1.5;
    if (Math.random() < rate * dt) {
      const c = it.type === 'key' ? COLORS.gold : it.type === 'jar' ? COLORS.heal : it.type === 'oil' ? COLORS.flame : COLORS.gold;
      g.particles.spawn(it.x + (Math.random() - 0.5) * 0.6, it.y + Math.random() * 0.4, it.z + (Math.random() - 0.5) * 0.6,
        0, 0.5, 0, 0.8, 0.05, 0.01, ...c, 0.9);
    }
    if (p.dead) continue;
    const dx = p.x - it.x, dz = p.z - it.z;
    if (dx * dx + dz * dz < PICKUP.radius * PICKUP.radius) collect(g, it);
  }
  // forget collected / expired items so dropped hearts don't pile up
  let j = 0;
  for (const it of g.pickups) if (!it.taken) g.pickups[j++] = it;
  g.pickups.length = j;
}

/** Hearts heal on touch, but only when hurt; at full health they wait. */
function collectHeart(g, it) {
  const p = g.player;
  if (p.hp >= p.maxHp) return;
  p.hp = Math.min(p.maxHp, p.hp + POT.heartHeal);
  it.taken = true;
  sfx(g, 'heal', it.x, it.z, 0.8);
  g.particles.burst(it.x, it.y + 0.3, it.z, 10, 2, 0.7, 0.06, COLORS.heal, { up: 1.4, drag: 2 });
  g.particles.burst(it.x, it.y + 0.3, it.z, 6, 1.6, 0.6, 0.05, COLORS.gold, { up: 1.6, drag: 2 });
  label(g, it.x, 1.5, it.z, `+${POT.heartHeal}`, '#7dff9a');
}

function collect(g, it) {
  const p = g.player;
  switch (it.type) {
    case 'jar':
      if (p.jars < PLAYER.maxJars) { p.jars++; message(g, 'A canopic jar. Press E to drink.', 'jarhint', 30); }
      else if (p.hp < p.maxHp) { p.hp = Math.min(p.maxHp, p.hp + PLAYER.healAmount); sfx(g, 'heal', it.x, it.z); }
      else { message(g, 'You cannot carry more jars.', 'jarfull', 4); return; }
      break;
    case 'oil':
      if (p.oil >= p.maxOil - 1) { message(g, 'Your torch is already full.', 'oilfull', 4); return; }
      p.oil = Math.min(p.maxOil, p.oil + PICKUP.oil);
      sfx(g, 'oilRefill', it.x, it.z);
      label(g, it.x, 1.4, it.z, '+oil', '#ffb060');
      break;
    case 'treasure': {
      const v = PICKUP.treasure[0] + Math.floor(g.rng.next() * (PICKUP.treasure[1] - PICKUP.treasure[0] + 1));
      addScore(g, v);
      addGold(g, GOLD.treasure[0] + g.rng.next() * (GOLD.treasure[1] - GOLD.treasure[0]), it.x, it.z);
      onTreasure(g, it.x, it.z);
      break;
    }
    case 'key':
      p.hasKey = true;
      message(g, `The scarab key of floor ${ROMAN[g.floorIndex] || g.floorIndex + 1}`);
      message(g, g.floorIndex === 6 ? 'It will open the tomb.' : 'It will open the sealed door.');
      flash(g, 0.7);
      shake(g, 0.3);
      lightFlash(g, it.x, 1.5, it.z, COLORS.gold, 6, 10, 0.8);
      g.particles.burst(it.x, it.y, it.z, 40, 5, 1.2, 0.08, COLORS.gold, { up: 1.2, drag: 1.5 });
      sfx(g, 'key', it.x, it.z);
      break;
  }
  it.taken = true;
  if (it.type !== 'key') {
    g.particles.burst(it.x, it.y, it.z, 12, 2.5, 0.6, 0.06, it.type === 'jar' ? COLORS.heal : COLORS.gold, { up: 1 });
    sfx(g, 'pickup', it.x, it.z);
  }
}

export function drawPickups(g, out, takeMat, anim) {
  const hasHeart = !g.models.has || g.models.has('heart');
  for (const it of g.pickups) {
    if (it.taken) continue;
    if (it.type === 'heart') {
      // blink faster and faster in the last seconds before it fades
      if (it.life < POT.heartBlink && Math.sin(g.worldTime * (12 + (POT.heartBlink - it.life) * 8)) < 0) continue;
      anim.t = g.worldTime + it.phase; anim.move = 0; anim.attack = 0; anim.hurt = 0; anim.state = 'idle';
      // fallback before the heart model exists: a small spinning key
      const name = hasHeart ? 'heart' : 'key', sc = hasHeart ? 1 : 0.6;
      const yaw = hasHeart ? 0 : g.worldTime * 1.6 + it.phase;
      const y = it.y + (hasHeart ? 0 : 0.35 + Math.sin(g.worldTime * 2.6 + it.phase) * 0.08);
      g.models.draw(name, mat4FromTRS(takeMat(), it.x, y, it.z, yaw, sc), anim, out);
      continue;
    }
    const spin = g.worldTime * (it.type === 'key' ? 1.6 : 0.8) + it.phase;
    const s = it.type === 'key' ? 1.2 : 1;
    anim.t = g.worldTime; anim.move = 0; anim.attack = 0; anim.hurt = 0; anim.state = 'idle';
    g.models.draw(it.type, mat4FromTRS(takeMat(), it.x, it.y, it.z, spin, s), anim, out);
  }
}

/** Key and treasure give off a little light of their own. */
export function pickupLights(g, push) {
  for (const it of g.pickups) {
    if (it.taken) continue;
    if (it.type === 'key') push(it.x, it.y + 0.3, it.z, COLORS.gold, 1.6 + Math.sin(g.worldTime * 3) * 0.3, 4.5);
    else if (it.type === 'heart') push(it.x, it.y + 0.4, it.z, HEART_GLOW, 0.7 * Math.min(1, it.life / POT.heartBlink), 2.2);
  }
}

