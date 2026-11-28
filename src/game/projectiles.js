// Everything that flies or spreads: trap arrows, spirit bolts, sand blasts,
// curse orbs (straight shots), ring waves (water spirit, boss shockwave) and
// delayed ground strikes (storm lightning, boss slam). Telegraphs are drawn
// with per-frame "instant" particles so the player always sees what's coming.

import { lineOfSight } from '../world/collision.js';
import { PLAYER } from './tuning.js';
import { hurtPlayer, damageEnemy } from './combat.js';
import { COLORS } from './particles.js';
import { sfx, shake, flash, lightFlash } from './state.js';
import { CELL, cellType, toCell } from './grid.js';
import { potAt, breakPot } from './pots.js';

/**
 * opts: { kind, x, y, z, vx, vz, radius, damage, owner: 'trap'|'enemy', life,
 *         element, color, slow, model }
 */
export function spawnShot(g, opts) {
  const s = {
    kind: 'bolt', y: 1, radius: 0.25, damage: 1, owner: 'enemy', life: 4, element: null,
    color: COLORS.spark, slow: 0, model: 'orb', glow: true, enemyDamage: 0, t: 0, dead: false,
    ...opts,
  };
  g.shots.push(s);
  return s;
}

export function spawnRing(g, opts) {
  g.rings.push({ r: 0.3, maxR: 7, speed: 5, thick: 0.45, damage: 1, hit: false, color: COLORS.water, y: 0.25, ...opts });
}

/** opts: { x, z, delay, radius, damage, kind: 'lightning'|'slam', color } */
export function spawnStrike(g, opts) {
  g.strikes.push({ t: 0, delay: 0.7, radius: 1.2, damage: 1, kind: 'lightning', color: COLORS.storm, ...opts });
}

const isWall = (f, x, z) => {
  const t = cellType(f, toCell(x), toCell(z));
  return t === CELL.WALL || t === CELL.DOOR;
};

export function updateProjectiles(g, dt) {
  const p = g.player, f = g.floor;

  // ----- straight shots -----
  for (const s of g.shots) {
    s.t += dt;
    s.life -= dt;
    // sub-step fast arrows so they can't tunnel through a thin target
    const steps = Math.max(1, Math.ceil(Math.hypot(s.vx, s.vz) * dt / 0.3));
    for (let k = 0; k < steps && !s.dead; k++) {
      s.x += (s.vx * dt) / steps;
      s.z += (s.vz * dt) / steps;
      if (isWall(f, s.x, s.z)) { impact(g, s); break; }
      // any projectile shatters a clay pot it runs into
      const pot = potAt(g, s.x, s.z, s.radius);
      if (pot) {
        const l = Math.hypot(s.vx, s.vz) || 1;
        breakPot(g, pot, s.vx / l, s.vz / l);
        impact(g, s);
        break;
      }
      const pr = s.radius + PLAYER.radius;
      if (!p.dead && (s.x - p.x) ** 2 + (s.z - p.z) ** 2 < pr * pr) {
        if (hurtPlayer(g, s.damage, { x: s.x - s.vx, z: s.z - s.vz })) {
          if (s.slow) { p.slowT = Math.max(p.slowT, s.slow); }
          impact(g, s);
          break;
        }
      }
      if (s.owner === 'trap') {
        for (const e of g.enemies) {
          if (e.dead || e.flying) continue;
          const er = s.radius + e.radius;
          if ((s.x - e.x) ** 2 + (s.z - e.z) ** 2 < er * er) {
            const l = Math.hypot(s.vx, s.vz) || 1;
            damageEnemy(g, e, s.enemyDamage || 80, s.vx / l, s.vz / l, 4);
            impact(g, s);
            break;
          }
        }
      }
    }
    if (s.life <= 0) s.dead = true;
    // trails
    if (!s.dead && s.kind !== 'arrow' && Math.random() < 0.8) {
      g.particles.spawn(s.x, s.y, s.z, (Math.random() - 0.5) * 0.4, (Math.random() - 0.2) * 0.4, (Math.random() - 0.5) * 0.4,
        0.35, s.kind === 'sand' ? 0.22 : 0.12, 0.02, ...s.color, s.kind === 'sand' ? 0.6 : 0.9, 0, 1);
    }
  }
  compact(g.shots);

  // ----- ring waves -----
  for (const r of g.rings) {
    r.r += r.speed * dt;
    const n = Math.min(96, Math.max(14, (r.r * 9) | 0));
    const fade = 1 - Math.max(0, (r.r - r.maxR * 0.7) / (r.maxR * 0.3));
    g.particles.ring(r.x, r.y, r.z, r.r, n, 0.16, r.color, 0.9 * fade, g.worldTime * 0.7);
    if (!r.hit && !p.dead) {
      const d = Math.hypot(p.x - r.x, p.z - r.z);
      if (Math.abs(d - r.r) < r.thick + PLAYER.radius * 0.5 && lineOfSight(f, r.x, r.z, p.x, p.z)) {
        if (hurtPlayer(g, r.damage, { x: r.x, z: r.z })) r.hit = true;
      }
    }
    if (r.r >= r.maxR) r.dead = true;
  }
  compact(g.rings);

  // ----- delayed strikes -----
  for (const s of g.strikes) {
    s.t += dt;
    const k = Math.min(1, s.t / s.delay);
    // telegraph: a ring closing in on the target spot, flickering faster near the end
    const blink = 0.55 + 0.45 * Math.sin(s.t * (10 + k * 30));
    g.particles.ring(s.x, 0.08, s.z, s.radius * (1.25 - 0.25 * k), 18, 0.1, s.kind === 'slam' ? COLORS.warn : s.color, blink, s.t * 2);
    g.particles.ring(s.x, 0.08, s.z, s.radius * k, 10, 0.07, s.color, 0.6 * k, -s.t * 3);
    if (s.from) {
      // a thrown flask arcing toward the mark
      const x = s.from.x + (s.x - s.from.x) * k, z = s.from.z + (s.z - s.from.z) * k;
      const y = s.from.y * (1 - k) + 0.15 + Math.sin(k * Math.PI) * 2.2;
      g.particles.instant(x, y, z, 0.16, 0.7, 0.62, 0.45, 1);
      if (Math.random() < 0.6) g.particles.spawn(x, y, z, 0, 0, 0, 0.3, 0.08, 0.02, ...s.color, 0.8, 0, 1);
    }
    if (s.t >= s.delay) {
      s.dead = true;
      resolveStrike(g, s);
    }
  }
  compact(g.strikes);
}

function resolveStrike(g, s) {
  const p = g.player;
  if (Math.hypot(p.x - s.x, p.z - s.z) < s.radius + PLAYER.radius * 0.5 && hurtPlayer(g, s.damage, { x: s.x, z: s.z }) && s.slow) p.slowT = Math.max(p.slowT || 0, s.slow);
  if (s.kind === 'natron') {
    // the flask shatters in a cloud of embalming salt
    g.particles.burst(s.x, 0.3, s.z, 22, 3.5, 0.8, 0.2, s.color, { a: 0.7, up: 0.7, drag: 3, sizeEnd: 0.35 });
    g.particles.burst(s.x, 0.3, s.z, 10, 4, 0.4, 0.05, COLORS.bandage, { up: 1, gravity: 8 });
    sfx(g, 'glass', s.x, s.z);
    return;
  }
  if (s.kind === 'fire') {
    g.particles.burst(s.x, 0.2, s.z, 9, 1.5, 0.6, 0.18, COLORS.fire, { up: 1.6, drag: 2, sizeEnd: 0.05 });
    lightFlash(g, s.x, 0.6, s.z, [1.2, 0.5, 0.15], 2, 3.5, 0.3);
    if (Math.random() < 0.35) sfx(g, 'spiritFire', s.x, s.z, 0.35);
    return;
  }
  if (s.kind === 'lightning') {
    // a vertical column of sparks reads as a bolt from above
    for (let y = 0; y < 6; y += 0.25) {
      g.particles.spawn(s.x + (Math.random() - 0.5) * 0.3, y, s.z + (Math.random() - 0.5) * 0.3, 0, 0, 0, 0.18, 0.14, 0.04, ...s.color, 1);
    }
    g.particles.burst(s.x, 0.2, s.z, 16, 6, 0.4, 0.07, s.color, { up: 1 });
    lightFlash(g, s.x, 2, s.z, s.color, 5, 9, 0.25);
    flash(g, 0.25);
    shake(g, 0.3);
    sfx(g, 'spiritStorm', s.x, s.z);
  } else {
    g.particles.burst(s.x, 0.2, s.z, 20, 4, 0.7, 0.2, COLORS.sand, { a: 0.7, up: 0.8 });
    shake(g, 0.4);
  }
}

function impact(g, s) {
  s.dead = true;
  const c = s.kind === 'arrow' ? COLORS.spark : s.color;
  g.particles.burst(s.x, s.y, s.z, s.kind === 'arrow' ? 6 : 10, 3.5, 0.3, 0.06, c, { up: 0.5, gravity: 5 });
  if (s.glow) lightFlash(g, s.x, s.y, s.z, s.color, 1.5, 4, 0.15);
}

export function compact(arr) {
  let j = 0;
  for (let i = 0; i < arr.length; i++) if (!arr[i].dead) arr[j++] = arr[i];
  arr.length = j;
}

export function clearProjectiles(g) {
  g.shots.length = 0;
  g.rings.length = 0;
  g.strikes.length = 0;
}
