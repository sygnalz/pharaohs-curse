// Damage rules in one place: who can be hurt, knockback, i-frames, deaths,
// score, and the "noise" that wakes nearby enemies.

import { PLAYER, GOLD, SHOP } from './tuning.js';
import { COLORS, ELEMENT_COLOR } from './particles.js';
import { shake, sfx, addScore, addGold, message, flash, lightFlash } from './state.js';

/**
 * Hurt the player. Returns true if the hit landed.
 * opts: { x, z } source for knockback, { knock:false } for damage over time,
 *       { ignoreInvuln:true } for the dark (it must keep ticking).
 */
export function hurtPlayer(g, amount, opts = {}) {
  const p = g.player;
  if (!p || p.dead || g.screen !== 'playing' || g.transition) return false;
  if (g.dev && g.dev.god) return false; // dev panel: god mode
  if (!opts.ignoreInvuln && (p.invuln > 0 || p.dashT > 0)) return false;
  // later pyramids hit harder (the dark's slow drain stays the same)
  if (!opts.ignoreInvuln) amount *= g.diff?.damage || 1;
  p.hp = Math.max(0, p.hp - amount);
  p.hurtT = 1;
  g.fx.hurt = Math.min(1, g.fx.hurt + 0.6 + amount * 0.2);
  shake(g, 0.35 + amount * 0.15);
  if (opts.knock !== false && opts.x !== undefined) {
    const dx = p.x - opts.x, dz = p.z - opts.z;
    const d = Math.hypot(dx, dz) || 1;
    p.kx = (dx / d) * PLAYER.hurtKnock;
    p.kz = (dz / d) * PLAYER.hurtKnock;
  }
  if (!opts.ignoreInvuln) p.invuln = PLAYER.hurtInvuln;
  g.particles.burst(p.x, 1.1, p.z, 10, 3, 0.4, 0.09, COLORS.blood, { gravity: 6 });
  sfx(g, 'playerHurt', p.x, p.z);
  if (p.hp <= 0) {
    if (p.rebirth > 0) rebirth(g);
    else killPlayer(g);
  }
  return true;
}

/** Ankh of Rebirth: instead of dying, rise again at half health. */
function rebirth(g) {
  const p = g.player;
  p.rebirth--;
  p.hp = Math.max(1, Math.round(p.maxHp * SHOP.rebirthHeal * 2) / 2);
  p.invuln = 2.5;
  p.kx = p.kz = 0;
  flash(g, 1);
  shake(g, 0.6);
  lightFlash(g, p.x, 1.5, p.z, [1.6, 3, 1.4], 8, 12, 1.4);
  g.particles.burst(p.x, 1, p.z, 60, 4.5, 1.4, 0.1, [0.9, 2.4, 1.2], { up: 1.6, drag: 1.4 });
  message(g, 'The Ankh of Rebirth shatters. You rise again!');
  sfx(g, 'blessing', p.x, p.z);
}

function killPlayer(g) {
  const p = g.player;
  p.dead = true;
  g.dying = 0.0001; // starts the slow-mo countdown in game.js
  sfx(g, 'playerDie', p.x, p.z);
  message(g, 'Your torch falls. The tomb claims another.');
  shake(g, 0.8);
}

/** Damage an enemy (or the Pharaoh). kx,kz is the knockback direction. */
export function damageEnemy(g, e, amount, dirX = 0, dirZ = 0, knock = 0) {
  if (e.dead || e.invuln > 0) return false;
  if (e.state === 'dormant') return false; // sleeping bosses ignore stray arrows
  if (e.state === 'statue' || (e.hittable === false && e.state === 'wake' && e.model !== e.type)) { wakeEnemy(g, e); return false; } // stone: a hit only wakes it
  if (e.sleeping) wakeEnemy(g, e);
  if (e.armor) { amount *= 1 - e.armor; g.particles.burst(e.x, e.y + e.height * 0.6, e.z, 5, 3, 0.25, 0.05, COLORS.gold, { up: 0.5, gravity: 6 }); } // gilded: blows glance off
  e.hp -= amount;
  e.flash = 1;
  e.hurtT = 1;
  e.awake = true;
  const k = knock * (e.knockScale ?? 1);
  e.kx += dirX * k;
  e.kz += dirZ * k;
  const c = e.element ? ELEMENT_COLOR[e.element] : COLORS.spark;
  g.particles.burst(e.x, e.y + e.height * 0.55, e.z, 8, 4.5, 0.25, 0.07, c, { up: 0.6, gravity: 4 });
  sfx(g, 'enemyHit', e.x, e.z);
  if (e.hp <= 0) killEnemy(g, e);
  return true;
}

// death puffs for the floor creatures
const PUFF = {
  scorpion: [COLORS.chitin, COLORS.sand], priest: [COLORS.bandage, COLORS.natron], locusts: [COLORS.locust, COLORS.dust],
  croc: [COLORS.scale, COLORS.water], bennu: [COLORS.fire, COLORS.ember], ushabti: [COLORS.gold, COLORS.dust], anubis: [COLORS.shadow, COLORS.gold],
};

export function killEnemy(g, e) {
  if (e.dead) return;
  e.dead = true;
  e.deathT = 0;
  if (e.onDeath) { e.onDeath(g, e); return; } // the boss runs its own long death
  const puff = e.type === 'mummy' ? [COLORS.sand, COLORS.bandage]
    : e.type === 'bat' ? [COLORS.bat, COLORS.dust]
      : e.type === 'scarab' ? [COLORS.scarab, COLORS.sand]
        : e.type === 'cobra' ? [COLORS.venom, COLORS.sand]
          : e.type === 'dog' || e.type === 'cat' ? [COLORS.dust, COLORS.stone]
          : PUFF[e.type] ? PUFF[e.type]
        : [ELEMENT_COLOR[e.element] || COLORS.spark, COLORS.dust];
  const y = e.y + e.height * 0.5;
  g.particles.burst(e.x, y, e.z, 16, 2.5, 0.9, 0.22, puff[0], { a: 0.8, drag: 3, up: 0.8, sizeEnd: 0.4 });
  g.particles.burst(e.x, y, e.z, 10, 3.5, 0.6, 0.12, puff[1], { a: 0.9, drag: 2, gravity: 2 });
  sfx(g, 'enemyDie', e.x, e.z);
  if (!e.summoned && GOLD.kill[e.type]) addGold(g, GOLD.kill[e.type]);
  if (e.score && !e.summoned) addScore(g, e.score, e.x, e.z);
  else if (e.score) addScore(g, Math.round(e.score * 0.25), e.x, e.z);
}

export function wakeEnemy(g, e) {
  if (e.awake && !e.sleeping) return;
  if (e.wake) e.wake(g, e);
  else { e.awake = true; e.sleeping = false; }
}

/** Loud actions (swings, traps, explosions) wake enemies within `radius`. */
export function noise(g, x, z, radius) {
  const r2 = radius * radius;
  for (const e of g.enemies) {
    if (e.dead || e.awake || e.isBoss) continue;
    const dx = e.x - x, dz = e.z - z;
    if (dx * dx + dz * dz < r2) wakeEnemy(g, e);
  }
}

/** Every living hittable enemy — the boss included — for hit tests. */
export function forEachTarget(g, fn) {
  for (const e of g.enemies) if (!e.dead && e.hittable !== false) fn(e);
}

