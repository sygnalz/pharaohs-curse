// Each floor of a pyramid has its own look (see the surface styles in
// render/shaders.js), its own floating particles, and one twist that changes
// how it plays. The style index comes from the floor's theme (THEMES[i].style).
//
//   0 Sunken Galleries  sunbeams through the cracked ceiling: standing in one
//                       rests your torch and slowly refills it
//   1 Embalmers         natron fumes: a third of the jars are cursed and burst
//                       into a choking cloud instead of dropping a heart
//   2 Bat Roosts        echoes: every sound carries twice as far, sprinting too
//   3 Nile              damp air: the torch burns faster, braziers refill it faster
//   4 Burning Sanctum   searing heat: the torch burns slowly, sprinting tires fast
//   5 Gilded Ascent     greed: gold is worth double, grabbing treasure wakes the tomb
//   6 Pharaoh's Tomb    the Duat: souls of the slain flow into you and heal you

import { mat4FromTRS } from '../core/math.js';
import { isSolid } from '../world/collision.js';
import { cellCenter } from './grid.js';
import { hurtPlayer, noise } from './combat.js';
import { message, sfx, label } from './state.js';
import { COLORS } from './particles.js';

export const TWISTS = [
  { key: 'sunbeams', title: 'Sunbeams', desc: 'Sunlight pierces the ceiling. Stand in a beam to rest and refill your torch.' },
  { key: 'natron', title: 'Natron Fumes', desc: 'Some canopic jars here are cursed: they burst into a choking cloud.' },
  { key: 'echoes', title: 'Echoes', desc: 'The caves echo: every sound carries twice as far, even your footsteps when you sprint.' },
  { key: 'damp', title: 'Damp Air', desc: 'The damp eats at your torch, but braziers relight it twice as fast.' },
  { key: 'heat', title: 'Searing Heat', desc: 'Your torch burns slowly in the heat, but sprinting tires you fast.' },
  { key: 'greed', title: 'Greed', desc: 'Gold is worth double here, but grabbing treasure wakes the tomb.' },
  { key: 'souls', title: 'The Duat', desc: 'In the underworld, the souls of the slain flow into you and mend your wounds.' },
];

export const TWIST = {
  beams: 4, beamRadius: 1.25, beamRefill: 6,       // sunbeams (oil per second)
  cursedJars: 0.34, cloudRadius: 1.7, cloudTime: 5, cloudDamage: 0.5,
  echoNoise: 2, sprintNoise: 5, sprintNoiseEvery: 0.45,
  dampBurn: 1.35, dampRefill: 2,
  heatBurn: 0.5, heatSprint: 1.5,
  greedGold: 2, greedAlarm: 11,
  soulHeal: 0.25, soulSpeed: 7,
};

const MODS = { burn: 1, refill: 1, noise: 1, sprintDrain: 1, gold: 1 };
const NO_MODS = Object.freeze({ ...MODS });

export const styleOf = (g) => (g && g.floor && g.floor.theme && g.floor.theme.style) || 0;

/** Multipliers the rest of the game reads (torch burn/refill, noise, stamina). */
export function twistMods(g) {
  return (g && g.twist && g.twist.mods) || NO_MODS;
}

/** Called from loadFloor once the pots exist. */
export function setupTwist(g) {
  const style = styleOf(g);
  const mods = { ...MODS };
  if (style === 2) mods.noise = TWIST.echoNoise;
  if (style === 3) { mods.burn = TWIST.dampBurn; mods.refill = TWIST.dampRefill; }
  if (style === 4) { mods.burn = TWIST.heatBurn; mods.sprintDrain = TWIST.heatSprint; }
  if (style === 5) mods.gold = TWIST.greedGold;
  g.goldMult = mods.gold;
  g.twist = { style, mods, announced: false, beams: [], clouds: [], souls: [], sprintT: 0 };
  if (style === 0) placeSunbeams(g);
  if (style === 1) for (const pot of g.pots || []) pot.cursed = g.rng.next() < TWIST.cursedJars;
}

function placeSunbeams(g) {
  const f = g.floor, out = g.twist.beams;
  const rooms = (f.rooms || []).filter((r) => r.kind !== 'tomb');
  // shuffle, then take room centres that are open floor and away from the start
  for (let i = rooms.length - 1; i > 0; i--) { const j = Math.floor(g.rng.next() * (i + 1)); [rooms[i], rooms[j]] = [rooms[j], rooms[i]]; }
  for (const r of rooms) {
    if (out.length >= TWIST.beams) break;
    const gx = r.x + Math.floor(r.w / 2), gz = r.z + Math.floor(r.h / 2);
    if (isSolid(f, gx, gz)) continue;
    if (Math.abs(gx - f.start.gx) + Math.abs(gz - f.start.gz) < 3) continue;
    out.push({ x: cellCenter(gx), z: cellCenter(gz), ph: g.rng.next() * 6 });
  }
}

export function inSunbeam(g, x, z) {
  const t = g.twist;
  if (!t || !t.beams.length) return false;
  const r2 = TWIST.beamRadius * TWIST.beamRadius;
  for (const b of t.beams) if ((b.x - x) ** 2 + (b.z - z) ** 2 < r2) return true;
  return false;
}

/** A pot broke: a cursed jar releases a natron cloud (and no heart). */
export function cursedPot(g, pot) {
  if (!pot.cursed || !g.twist) return false;
  g.twist.clouds.push({ x: pot.x, z: pot.z, t: 0, tick: 0.3 });
  g.particles.burst(pot.x, 0.5, pot.z, 22, 2.2, 1.2, 0.3, NATRON, { a: 0.55, up: 0.5, drag: 2.5, sizeEnd: 0.7 });
  sfx(g, 'hiss', pot.x, pot.z, 0.8, 0.6);
  message(g, 'A cursed jar! Natron fumes fill the air.', 'natron', 6);
  return true;
}

/** Treasure picked up on the greed floor: the tomb hears it. */
export function onTreasure(g, x, z) {
  if (!g.twist || g.twist.style !== 5) return;
  noise(g, x, z, TWIST.greedAlarm);
  message(g, 'The clink of gold echoes through the halls... something stirs.', 'greed', 8);
}

/** An enemy died: on the Duat floor its soul flies to you. */
export function onEnemyKilled(g, e) {
  if (!g.twist || g.twist.style !== 6 || e.summoned) return;
  g.twist.souls.push({ x: e.x, y: (e.y || 0) + (e.height || 1) * 0.6, z: e.z, t: 0, vx: (Math.random() - 0.5) * 2, vy: 1.5, vz: (Math.random() - 0.5) * 2 });
}

export function updateTwist(g, dt) {
  const t = g.twist, p = g.player;
  if (!t || !p) return;
  if (!t.announced && g.floorTime > 2.6) {
    t.announced = true;
    message(g, `${TWISTS[t.style].title}: ${TWISTS[t.style].desc}`, 'twist' + t.style, 0);
  }
  const parts = g.particles;

  // sunbeams: dust glittering in the light
  for (const b of t.beams) {
    if (Math.random() < dt * 9) {
      const a = Math.random() * Math.PI * 2, r = Math.random() * TWIST.beamRadius * 0.9;
      parts.spawn(b.x + Math.cos(a) * r, 0.2 + Math.random() * 3, b.z + Math.sin(a) * r, 0.05, -0.05 - Math.random() * 0.1, 0.03,
        3, 0.035, 0.03, 1.5, 1.35, 1.0, 0.8, 0, 0);
    }
  }

  // natron clouds: choke anyone standing inside
  for (const c of t.clouds) {
    c.t += dt;
    c.tick -= dt;
    if (Math.random() < dt * 14 && c.t < TWIST.cloudTime - 0.5) {
      const a = Math.random() * Math.PI * 2, r = Math.random() * TWIST.cloudRadius;
      parts.spawn(c.x + Math.cos(a) * r, 0.2 + Math.random() * 0.8, c.z + Math.sin(a) * r, 0, 0.15, 0, 1.6, 0.4, 0.8, ...NATRON, 0.3, 0, 0.5);
    }
    if (c.tick <= 0 && !p.dead) {
      c.tick = 1;
      if ((p.x - c.x) ** 2 + (p.z - c.z) ** 2 < TWIST.cloudRadius ** 2) hurtPlayer(g, TWIST.cloudDamage, { knock: false });
    }
  }
  t.clouds = t.clouds.filter((c) => c.t < TWIST.cloudTime);

  // echoes: sprinting footsteps wake things
  if (t.style === 2 && p.sprinting) {
    t.sprintT -= dt;
    if (t.sprintT <= 0) { t.sprintT = TWIST.sprintNoiseEvery; noise(g, p.x, p.z, TWIST.sprintNoise); }
  } else t.sprintT = 0;

  // souls: drift up, then home in on the player and heal
  for (const s of t.souls) {
    s.t += dt;
    const tx = p.x, ty = 1.1, tz = p.z;
    const dx = tx - s.x, dy = ty - s.y, dz = tz - s.z, d = Math.hypot(dx, dy, dz) || 1;
    const pull = Math.min(1, s.t * 1.2) * TWIST.soulSpeed;
    s.vx += ((dx / d) * pull - s.vx) * Math.min(1, dt * 3);
    s.vy += ((dy / d) * pull - s.vy) * Math.min(1, dt * 3);
    s.vz += ((dz / d) * pull - s.vz) * Math.min(1, dt * 3);
    s.x += s.vx * dt; s.y += s.vy * dt; s.z += s.vz * dt;
    parts.spawn(s.x, s.y, s.z, 0, 0.2, 0, 0.5, 0.14, 0.02, ...SOUL, 0.9, 0, 0);
    if (d < 0.45 && s.t > 0.3) {
      s.done = true;
      if (!p.dead && p.hp < p.maxHp) {
        p.hp = Math.min(p.maxHp, p.hp + TWIST.soulHeal);
        label(g, p.x, 2.3, p.z, '+soul', '#7dffb4');
      }
      parts.burst(p.x, 1.1, p.z, 10, 1.6, 0.5, 0.08, SOUL, { up: 0.8 });
      sfx(g, 'pickup', p.x, p.z, 0.4, 1.6);
    } else if (s.t > 5) s.done = true;
  }
  if (t.souls.length) t.souls = t.souls.filter((s) => !s.done);
}

/** Floating particles that give each floor its air. Called from emitAmbient. */
export function emitFloorAmbient(g, dt, mx, mz) {
  const parts = g.particles, style = styleOf(g);
  const R = () => { const a = Math.random() * Math.PI * 2, r = Math.random() * 7; return [mx + Math.cos(a) * r, mz + Math.sin(a) * r]; };
  const chance = (rate) => Math.random() < rate * dt;
  if (style === 0) {
    // fine sand trickling from cracks in the ceiling
    if (chance(5)) { const [x, z] = R(); for (let k = 0; k < 4; k++) parts.spawn(x, 3.2 - k * 0.05, z, 0, -1.5, 0, 1.2, 0.03, 0.02, ...COLORS.sand, 0.7, 6, 0.4); }
  } else if (style === 1) {
    // low embalming mist curling over the floor
    if (chance(7)) { const [x, z] = R(); parts.spawn(x, 0.15 + Math.random() * 0.3, z, (Math.random() - 0.5) * 0.3, 0.02, (Math.random() - 0.5) * 0.3, 4.5, 0.7, 1.3, 0.55, 0.72, 0.6, 0.14, 0, 0.2); }
  } else if (style === 2) {
    // water dripping from the cave roof
    if (chance(6)) { const [x, z] = R(); parts.spawn(x, 3.3, z, 0, -0.5, 0, 0.65, 0.03, 0.025, 0.55, 0.65, 0.8, 0.75, 9, 0); }
  } else if (style === 3) {
    // fireflies over the river, and a cool mist
    if (chance(5)) { const [x, z] = R(); parts.spawn(x, 0.4 + Math.random() * 1.6, z, (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.6, 3 + Math.random() * 2, 0.05, 0.03, 0.5, 1.6, 1.2, 1, 0, 0.3); }
    if (chance(3)) { const [x, z] = R(); parts.spawn(x, 0.2, z, 0.1, 0.02, 0.05, 4, 0.6, 1.1, 0.45, 0.6, 0.7, 0.1, 0, 0.2); }
  } else if (style === 4) {
    // embers rising from the molten seams, ash drifting down
    if (chance(10)) { const [x, z] = R(); parts.spawn(x, 0.05, z, (Math.random() - 0.5) * 0.4, 0.8 + Math.random() * 0.8, (Math.random() - 0.5) * 0.4, 2, 0.04, 0.01, ...COLORS.ember, 1, -0.2, 0.5); }
    if (chance(5)) { const [x, z] = R(); parts.spawn(x, 3.2, z, (Math.random() - 0.5) * 0.3, -0.3, (Math.random() - 0.5) * 0.3, 6, 0.05, 0.04, 0.3, 0.28, 0.27, 0.6, 0, 0.1); }
  } else if (style === 5) {
    // glints of gold dust catching the light
    if (chance(9)) { const [x, z] = R(); parts.spawn(x, 0.2 + Math.random() * 2.4, z, 0, 0.05, 0, 0.5, 0.06, 0.0, 2.0, 1.5, 0.5, 1, 0, 0); }
  } else if (style === 6) {
    // spirit wisps rising from the black floor
    if (chance(6)) { const [x, z] = R(); parts.spawn(x, 0.05, z, (Math.random() - 0.5) * 0.2, 0.35 + Math.random() * 0.3, (Math.random() - 0.5) * 0.2, 3.5, 0.12, 0.02, 0.35, 1.3, 0.75, 0.55, -0.05, 0.3); }
  }
}

export function drawTwist(g, out, takeMat, anim) {
  const t = g.twist;
  if (!t || !t.beams.length) return;
  for (const b of t.beams) {
    anim.t = g.worldTime + b.ph; anim.move = 0; anim.attack = 0; anim.hurt = 0; anim.state = '';
    g.models.draw('sunbeam', mat4FromTRS(takeMat(), b.x, 0, b.z, 0.3, TWIST.beamRadius, 1, TWIST.beamRadius), anim, out);
  }
}

export function twistLights(g, push) {
  const t = g.twist;
  if (!t) return;
  for (const b of t.beams) push(b.x, 3.6, b.z, SUN, 1.2 + 0.12 * Math.sin(g.worldTime * 0.7 + b.ph), 6);
}

const NATRON = [0.62, 0.8, 0.52];
const SOUL = [0.4, 1.6, 0.9];
const SUN = [1.0, 0.93, 0.78];
