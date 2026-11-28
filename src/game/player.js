// Player controller: movement with acceleration, 3-hit khopesh combo, dash
// with i-frames, canopic-jar heal, the torch and its oil, pits.

import { moveCircle, isSolid } from '../world/collision.js';
import { clamp, dampAngle, angleDiff, damp, mat4FromTRS } from '../core/math.js';
import { PLAYER, COMBO, DASH, TORCH, SPRINT, WEAPONS } from './tuning.js';
import { tryRitual, updateRitual, castPose } from './ritual.js';
import { blessMods } from './blessings.js';
import { screenToWorld } from './camera.js';
import { hurtPlayer, damageEnemy, forEachTarget, noise } from './combat.js';
import { message, sfx, shake } from './state.js';
import { COLORS } from './particles.js';
import { CELL, cellType, toCell } from './grid.js';
import { pushOutOfPots, dashThroughPots, potsHitArc } from './pots.js';

export function createPlayer(x, z) {
  return {
    x, z, y: 0, vx: 0, vz: 0, kx: 0, kz: 0,
    facing: 0,
    hp: PLAYER.maxHp, maxHp: PLAYER.maxHp,
    oil: TORCH.maxOil, maxOil: TORCH.maxOil,
    jars: 0, hasKey: false,
    invuln: 0, hurtT: 0, slowT: 0,
    dashT: 0, dashCd: 0, dashX: 0, dashZ: 1,
    atk: { step: -1, t: 0, dur: 0, hit: false, queued: false },
    comboStep: 0, comboTimer: 0,
    stepT: 0, moveAmt: 0, animT: 0,
    darkT: 0, lowWarned: false, refilling: false,
    stamina: SPRINT.max, maxStamina: SPRINT.max, sprinting: false, exhausted: false, staminaDelay: 0,
    bless: {},             // blessing kind -> stacks (see blessings.js)
    weapon: 'khopesh',     // key into WEAPONS
    ritual: null, ritualCd: 0, // Pharaoh's Staff ritual in progress (ritual.js)
    hatchet: null,         // the thrown hatchet while it's in the air
    rebirth: 0,            // Ankh of Rebirth charges
    dead: false,
    // torch light, recomputed each update
    torch: { x, y: TORCH.handHeight, z, range: TORCH.rangeFull, intensity: TORCH.intensityFull },
  };
}

/** Carry hp/oil/jars/score over to a new floor, reset the rest. */
export function placePlayer(p, x, z) {
  p.x = x; p.z = z; p.y = 0;
  p.vx = p.vz = p.kx = p.kz = 0;
  p.hasKey = false;
  p.atk.step = -1; p.dashT = 0; p.slowT = 0; p.invuln = 1;
  p.stamina = p.maxStamina; p.exhausted = false; p.sprinting = false;
  p.hatchet = null; p.ritual = null; p.ritualCd = 0;
}

/** The equipped weapon's stats. */
export const weaponOf = (p) => WEAPONS[p && p.weapon] || WEAPONS.khopesh;

export function updatePlayer(g, dt) {
  const p = g.player, input = g.input;
  p.animT += dt;
  p.invuln = Math.max(0, p.invuln - dt);
  p.hurtT = Math.max(0, p.hurtT - dt * 4);
  p.slowT = Math.max(0, p.slowT - dt);
  p.dashCd = Math.max(0, p.dashCd - dt);
  if (p.dead) { p.vx = damp(p.vx, 0, 6, dt); p.vz = damp(p.vz, 0, 6, dt); p.sprinting = false; updateTorchLight(g, dt); return; }
  const mods = blessMods(p);

  const mv = input.move || { x: 0, y: 0 };
  const w = screenToWorld(mv.x || 0, mv.y || 0);
  let mlen = Math.hypot(w.x, w.z);
  if (mlen > 1) { w.x /= mlen; w.z /= mlen; mlen = 1; }

  // ----- actions (edges) -----
  if (input.dash && p.dashCd <= 0) startDash(g, p, w, mlen);
  if (input.attack && p.dashT <= 0) requestAttack(g, p, w, mlen);
  if (input.use) tryHeal(g, p);
  if (input.throw && p.dashT <= 0) { if (weaponOf(p).ritual) tryRitual(g, p); else tryThrow(g, p, w, mlen); }

  // ----- movement -----
  if (p.dashT > 0) {
    p.dashT -= dt;
    p.vx = p.dashX * DASH.speed;
    p.vz = p.dashZ * DASH.speed;
    if (Math.random() < 0.7) g.particles.spawn(p.x, 0.15, p.z, (Math.random() - 0.5), 0.4, (Math.random() - 0.5), 0.5, 0.18, 0.35, ...COLORS.dust, 0.35, 0, 2);
    if (p.dashT <= 0) { p.vx *= 0.35; p.vz *= 0.35; }
  } else {
    let speed = PLAYER.speed * mods.speed * (p.slowT > 0 ? PLAYER.slowScale : 1);
    if (p.atk.step >= 0) speed *= PLAYER.attackMoveScale;
    updateSprint(g, p, input, mlen, mods, dt);
    if (p.sprinting) speed *= SPRINT.mult;
    const tx = w.x * speed, tz = w.z * speed;
    const rate = mlen > 0.05 ? PLAYER.accel : PLAYER.decel;
    p.vx = approach(p.vx, tx, rate * dt);
    p.vz = approach(p.vz, tz, rate * dt);
  }
  updateAttack(g, p, dt * mods.attackSpeed);
  updateHatchet(g, p, dt);
  updateRitual(g, p, dt);

  // knockback decays separately so it doesn't fight the stick
  const kd = Math.exp(-10 * dt);
  p.kx *= kd; p.kz *= kd;
  if (g.dev && g.dev.noclip) {
    // dev panel: walk straight through walls (kept inside the floor's outer edge)
    p.x = clamp(p.x + (p.vx + p.kx) * dt, CELL * 0.5, (g.floor.w - 0.5) * CELL);
    p.z = clamp(p.z + (p.vz + p.kz) * dt, CELL * 0.5, (g.floor.h - 0.5) * CELL);
  } else {
    const r = moveCircle(g.floor, p.x, p.z, (p.vx + p.kx) * dt, (p.vz + p.kz) * dt, PLAYER.radius);
    if (Number.isFinite(r.x) && Number.isFinite(r.z)) { p.x = r.x; p.z = r.z; }
    // pots: a dash smashes through them, otherwise they're small obstacles
    if (p.dashT > 0 || Math.hypot(p.vx, p.vz) > DASH.speed * 0.5) dashThroughPots(g, p);
    pushOutOfPots(g, p, PLAYER.radius);
  }

  const spd = Math.hypot(p.vx, p.vz);
  p.moveAmt = clamp(spd / PLAYER.speed, 0, 1);
  if (p.dashT > 0) p.sprinting = false;
  if (p.atk.step < 0 && spd > 0.3) p.facing = dampAngle(p.facing, Math.atan2(p.vx, p.vz), PLAYER.turnRate, dt);

  // footsteps
  if (spd > 1 && p.dashT <= 0) {
    p.stepT -= dt * (spd / PLAYER.speed);
    if (p.stepT <= 0) { p.stepT = PLAYER.stepInterval; sfx(g, 'step', p.x, p.z, 0.35); }
  }

  p.y = damp(p.y, groundY(g, p.x, p.z), 14, dt);
  updateOil(g, p, dt);
  updateTorchLight(g, dt);
}

const approach = (v, t, step) => (v < t ? Math.min(t, v + step) : Math.max(t, v - step));

// ---------------- sprint / stamina ----------------
/** Hold sprint while moving to run faster; stamina drains, then must recover. */
function updateSprint(g, p, input, mlen, mods, dt) {
  p.maxStamina = SPRINT.max * mods.stamina;
  const want = !!input.sprintHeld && mlen > 0.1 && p.atk.step < 0;
  p.sprinting = want && !p.exhausted && p.stamina > 0;
  if (p.sprinting) {
    p.stamina = Math.max(0, p.stamina - SPRINT.drain * dt);
    p.staminaDelay = SPRINT.regenDelay;
    if (p.stamina <= 0) {
      p.exhausted = true;
      p.sprinting = false;
      message(g, 'You are out of breath.', 'winded', 8);
    }
    if (Math.random() < dt * 10) g.particles.spawn(p.x, 0.12, p.z, (Math.random() - 0.5) * 0.6, 0.3, (Math.random() - 0.5) * 0.6, 0.45, 0.14, 0.3, ...COLORS.dust, 0.3, 0, 2);
  } else {
    p.staminaDelay = Math.max(0, p.staminaDelay - dt);
    if (p.staminaDelay <= 0) p.stamina = Math.min(p.maxStamina, p.stamina + SPRINT.regen * mods.staminaRegen * dt);
    if (p.exhausted && p.stamina >= SPRINT.restart * mods.stamina) p.exhausted = false;
  }
}

// ---------------- dash ----------------
function startDash(g, p, w, mlen) {
  if (mlen > 0.1) { p.dashX = w.x / mlen; p.dashZ = w.z / mlen; }
  else { p.dashX = Math.sin(p.facing); p.dashZ = Math.cos(p.facing); }
  p.facing = Math.atan2(p.dashX, p.dashZ);
  p.dashT = DASH.time;
  p.dashCd = DASH.cooldown;
  p.invuln = Math.max(p.invuln, DASH.time + DASH.extraInvuln);
  p.atk.step = -1; // dash cancels a swing
  sfx(g, 'dash', p.x, p.z);
}

// ---------------- melee combo ----------------
function requestAttack(g, p, w, mlen) {
  if (p.hatchet) return; // the hatchet is in the air: nothing to swing
  if (p.atk.step >= 0) {
    // buffer the next hit if we're past the start of this one
    if (p.atk.t > p.atk.dur * 0.3 && p.atk.step < 2) p.atk.queued = true;
    return;
  }
  const next = p.comboTimer > 0 ? (p.comboStep + 1) % 3 : 0;
  startSwing(g, p, next, w, mlen);
}

function startSwing(g, p, step, w, mlen) {
  // aim: stick direction if held, else keep facing; then nudge toward a nearby enemy
  if (mlen > 0.2) p.facing = Math.atan2(w.x, w.z);
  let best = null, bestScore = Infinity;
  forEachTarget(g, (e) => {
    const dx = e.x - p.x, dz = e.z - p.z, d = Math.hypot(dx, dz);
    if (d > COMBO.autoAimRange + e.radius) return;
    const a = Math.abs(angleDiff(p.facing, Math.atan2(dx, dz)));
    if (a > COMBO.autoAimArc) return;
    const s = d + a * 2;
    if (s < bestScore) { bestScore = s; best = e; }
  });
  if (best) p.facing = Math.atan2(best.x - p.x, best.z - p.z);

  p.atk.step = step;
  p.atk.t = 0;
  const W = weaponOf(p);
  p.atk.dur = W.duration[step];
  p.atk.hit = false;
  p.atk.queued = false;
  p.comboStep = step;
  // small forward lunge sells the weight of the swing
  p.vx += Math.sin(p.facing) * W.lunge[step];
  p.vz += Math.cos(p.facing) * W.lunge[step];
  // quick light weapons whistle higher, heavy ones lower
  sfx(g, 'swing', p.x, p.z, 0.8, (1 + step * 0.08) * (0.3 / Math.max(0.12, W.duration[0])) ** 0.35);
  noise(g, p.x, p.z, COMBO.noise);
}

function updateAttack(g, p, dt) {
  p.comboTimer = Math.max(0, p.comboTimer - dt);
  const a = p.atk;
  if (a.step < 0) return;
  a.t += dt;
  if (!a.hit && a.t >= a.dur * weaponOf(p).hitAt[a.step]) {
    a.hit = true;
    swingHit(g, p, a.step);
  }
  if (a.t >= a.dur) {
    const step = a.step;
    a.step = -1;
    p.comboTimer = COMBO.window;
    if (a.queued && step < 2) startSwing(g, p, step + 1, { x: 0, z: 0 }, 0);
  }
}

function swingHit(g, p, step) {
  const W = weaponOf(p);
  const range = W.range[step], half = W.arc[step] / 2;
  const fx = Math.sin(p.facing), fz = Math.cos(p.facing);
  let hits = 0;
  forEachTarget(g, (e) => {
    const dx = e.x - p.x, dz = e.z - p.z, d = Math.hypot(dx, dz);
    // generous hitbox: reach + the enemy's size + a little forgiveness
    if (d > range + e.radius + COMBO.pad) return;
    const a = Math.abs(angleDiff(p.facing, Math.atan2(dx, dz)));
    if (a > half && d > e.radius + 0.9) return; // anything hugging you gets hit whatever the angle
    const nx = d > 0.01 ? dx / d : fx, nz = d > 0.01 ? dz / d : fz;
    if (damageEnemy(g, e, W.damage[step] * blessMods(p).damage, nx, nz, W.knockback[step])) hits++;
  });
  if (potsHitArc(g, p.x, p.z, p.facing, range, half) > 0) shake(g, 0.12);
  // slash sparkle along the arc so whiffs still read
  for (let k = 0; k < 7; k++) {
    const ang = p.facing - half + (k / 6) * half * 2;
    g.particles.spawn(p.x + Math.sin(ang) * range * 0.8, 1.0, p.z + Math.cos(ang) * range * 0.8,
      0, 0.3, 0, 0.14, 0.07, 0.01, 2.4, 2.0, 1.4, 0.6);
  }
  if (hits > 0) {
    g.hitStop = COMBO.hitStop * (step === 2 ? 1.6 : 1);
    shake(g, step === 2 ? 0.35 : 0.2);
    sfx(g, 'hit', p.x, p.z);
  }
}

// ---------------- hatchet throw ----------------
/** Right-click / R with the hatchet: it spins out, pierces, and boomerangs back. */
function tryThrow(g, p, w, mlen) {
  const T = weaponOf(p).throw;
  if (!T || p.hatchet || p.atk.step >= 0) return;
  if (mlen > 0.2) p.facing = Math.atan2(w.x, w.z);
  // aim assist like the swings: snap toward an enemy roughly in front
  let best = null, bestScore = Infinity;
  forEachTarget(g, (e) => {
    const dx = e.x - p.x, dz = e.z - p.z, d = Math.hypot(dx, dz);
    if (d > T.range + 1) return;
    const a = Math.abs(angleDiff(p.facing, Math.atan2(dx, dz)));
    if (a > 0.5) return;
    if (d + a * 3 < bestScore) { bestScore = d + a * 3; best = e; }
  });
  if (best) p.facing = Math.atan2(best.x - p.x, best.z - p.z);
  const fx = Math.sin(p.facing), fz = Math.cos(p.facing);
  p.hatchet = { x: p.x + fx * 0.5, z: p.z + fz * 0.5, y: 1.0, vx: fx * T.speed, vz: fz * T.speed, back: false, dist: 0, t: 0, spin: 0, hit: new Set() };
  p.comboTimer = 0;
  sfx(g, 'swing', p.x, p.z, 1, 0.7);
  noise(g, p.x, p.z, COMBO.noise);
}

function updateHatchet(g, p, dt) {
  const h = p.hatchet;
  if (!h) return;
  const T = weaponOf(p).throw || WEAPONS.hatchet.throw;
  h.t += dt;
  h.spin += dt * 22;
  if (!h.back) {
    const nx = h.x + h.vx * dt, nz = h.z + h.vz * dt;
    h.dist += T.speed * dt;
    if (isSolid(g.floor, Math.floor(nx / 2), Math.floor(nz / 2)) || h.dist >= T.range) {
      // bounce off the wall (or run out of reach) and fly home
      h.back = true;
      h.hit.clear();
      if (h.dist < T.range) { sfx(g, 'hit', h.x, h.z, 0.5, 1.4); g.particles.burst(h.x, h.y, h.z, 6, 2, 0.3, 0.05, COLORS.spark, { up: 0.5 }); }
    } else { h.x = nx; h.z = nz; }
  } else {
    const dx = p.x - h.x, dz = p.z - h.z, d = Math.hypot(dx, dz) || 1;
    // flies straight back to you, ignoring walls (it's a magic hatchet)
    h.x += (dx / d) * T.returnSpeed * dt;
    h.z += (dz / d) * T.returnSpeed * dt;
    h.vx = (dx / d) * T.returnSpeed; h.vz = (dz / d) * T.returnSpeed;
    if (d < 0.7 || h.t > T.maxTime) {
      p.hatchet = null;
      sfx(g, 'pickup', p.x, p.z, 0.35, 0.6);
      return;
    }
  }
  // pierce: each enemy can be hit once on the way out and once on the way back
  const dmg = T.damage * blessMods(p).damage;
  forEachTarget(g, (e) => {
    if (h.hit.has(e)) return;
    const dx = e.x - h.x, dz = e.z - h.z;
    if (dx * dx + dz * dz > (T.radius + e.radius) ** 2) return;
    h.hit.add(e);
    const l = Math.hypot(h.vx, h.vz) || 1;
    if (damageEnemy(g, e, dmg, h.vx / l, h.vz / l, T.knockback)) { shake(g, 0.15); sfx(g, 'hit', h.x, h.z, 0.8); }
  });
  potsHitArc(g, h.x, h.z, 0, T.radius, Math.PI);
  if (Math.random() < 0.6) g.particles.spawn(h.x, h.y, h.z, 0, 0, 0, 0.25, 0.06, 0.01, 1.6, 1.1, 0.5, 0.5);
}

/** The spinning hatchet in flight. */
export function drawHatchet(g, out, takeMat, anim) {
  const h = g.player && g.player.hatchet;
  if (!h) return;
  anim.t = h.t; anim.move = 0; anim.attack = 0; anim.hurt = 0; anim.state = 'spin';
  // drawn oversized so it reads from the high camera while it spins
  g.models.draw('hatchet', mat4FromTRS(takeMat(), h.x, h.y, h.z, h.spin, 1.6), anim, out);
}

// ---------------- heal ----------------
function tryHeal(g, p) {
  if (p.jars <= 0) { message(g, 'No canopic jars to drink from.', 'nojar', 3); return; }
  if (p.hp >= p.maxHp) { message(g, 'You are already whole.', 'fullhp', 3); return; }
  p.jars--;
  p.hp = Math.min(p.maxHp, p.hp + PLAYER.healAmount);
  g.particles.burst(p.x, 1, p.z, 18, 2, 0.9, 0.1, COLORS.heal, { up: 1.5, drag: 2 });
  sfx(g, 'heal', p.x, p.z);
}

// ---------------- sunken pit floors ----------------
/** Spike pits are walkable but sunken; ease the feet down into them. */
export const PIT_DEPTH = 0.6;
export function groundY(g, x, z) {
  return cellType(g.floor, toCell(x), toCell(z)) === CELL.PIT ? -PIT_DEPTH : 0;
}

// ---------------- torch oil ----------------
function nearBrazier(g, p) {
  const r2 = TORCH.refillRange * TORCH.refillRange;
  for (const l of g.floor.lights) {
    if (l.kind !== 'brazier') continue;
    const dx = l.x - p.x, dz = l.z - p.z;
    if (dx * dx + dz * dz < r2) return l;
  }
  return null;
}

function updateOil(g, p, dt) {
  const br = nearBrazier(g, p);
  if (br) {
    if (p.oil < p.maxOil - 0.5) {
      if (!p.refilling) { sfx(g, 'oilRefill', p.x, p.z); p.refilling = true; }
      p.oil = Math.min(p.maxOil, p.oil + TORCH.refillRate * dt);
      if (Math.random() < 0.5) {
        // flame wisps drawn from the brazier into the torch
        const t = Math.random();
        g.particles.spawn(br.x + (p.torch.x - br.x) * t, br.y + (p.torch.y - br.y) * t, br.z + (p.torch.z - br.z) * t,
          0, 0.6, 0, 0.35, 0.09, 0.02, ...COLORS.flame, 0.9);
      }
    } else p.refilling = false;
    p.oil -= TORCH.burn * TORCH.nearBurn * dt;
  } else {
    p.refilling = false;
    p.oil = Math.max(0, p.oil - TORCH.burn * blessMods(p).burn * (g.floor.dark ? TORCH.darkFloorBurn : 1) * dt);
  }
  p.oil = clamp(p.oil, 0, p.maxOil);
  if (g.dev && g.dev.infiniteLight) p.oil = p.maxOil; // dev panel: the torch never burns down

  const frac = p.oil / p.maxOil;
  if (!p.lowWarned && frac < TORCH.lowFrac && p.oil > 0) {
    p.lowWarned = true;
    message(g, g.floor.dark ? 'Your torch gutters... find the way up, quickly!' : 'Your torch gutters... find a brazier.');
    sfx(g, 'torchLow', p.x, p.z);
  } else if (frac > TORCH.lowFrac + 0.1) p.lowWarned = false;

  if (p.oil <= 0) {
    p.darkT += dt;
    const dark = g.floor.dark;
    if (p.darkT >= (dark ? TORCH.darkFloorInterval : TORCH.darkInterval)) {
      p.darkT = 0;
      message(g, WHISPERS[(Math.random() * WHISPERS.length) | 0], 'dark', 5);
      hurtPlayer(g, dark ? TORCH.darkFloorDamage : TORCH.darkDamage, { knock: false, ignoreInvuln: true });
    }
  } else p.darkT = 0;
}

const WHISPERS = [
  'The dark whispers your name...',
  'Cold fingers brush your neck.',
  'Something in the dark is feeding on you.',
  'Light... you need light.',
];

/** Torch flame position, flicker, range — and its fire particles. */
function updateTorchLight(g, dt) {
  const p = g.player, t = g.worldTime;
  const c = Math.cos(p.facing), s = Math.sin(p.facing);
  // left hand: model faces +Z, its left side is local +X → world (cos, -sin)
  const tx = p.x + c * 0.34 + s * 0.22, tz = p.z - s * 0.34 + c * 0.22;
  const frac = p.oil / p.maxOil;
  const flicker = 0.88 + 0.07 * Math.sin(t * 13.1) + 0.05 * Math.sin(t * 27.3 + 1.7) + 0.04 * (Math.random() - 0.5);
  // lit: 1 while burning, falls to 0 as the flame dies when the oil runs out, back up on a refill
  const lit = p.oil > 0;
  const was = p.torchLit === undefined ? 1 : p.torchLit;
  p.torchLit = lit ? Math.min(1, was + dt / TORCH.relightTime) : Math.max(0, was - dt / TORCH.outTime);
  const L = p.torch;
  L.x = tx; L.y = TORCH.handHeight + p.y + (p.dead ? -1.3 : 0); L.z = tz;
  const fy = L.y + 0.15;
  if (lit && was <= 0 && !p.dead) {
    // relit from a brazier or an oil flask: a little flare
    g.particles.burst(tx, fy, tz, 10, 1.5, 0.35, 0.08, COLORS.flameCore, { up: 1.2 });
  }
  if (!lit && was >= 1 && !p.dead) {
    // the flame dies: a puff of smoke and a hiss
    g.particles.burst(tx, fy, tz, 10, 0.6, 1.2, 0.12, SMOKE, { a: 0.5, up: 1.5, drag: 2, sizeEnd: 0.35 });
    sfx(g, 'torchOut', p.x, p.z);
    message(g, 'Your torch goes out. The dark closes in.', 'torchOut', 3);
  }
  // the light shrinks and dims steadily with the flame bar...
  const f = TORCH.intensityEmpty + (TORCH.intensityFull - TORCH.intensityEmpty) * frac;
  const r = TORCH.rangeEmpty + (TORCH.rangeFull - TORCH.rangeEmpty) * Math.pow(frac, 0.75);
  const flame = (0.25 + 0.75 * Math.min(1, frac * 1.5)) * p.torchLit; // flame size for the model
  p.torchFlame = flame;
  if (p.torchLit > 0) {
    // ...and fades to nothing as the flame dies
    const k = p.torchLit;
    L.color = k > 0.5 ? null : TORCH.darkColor;
    L.range = (TORCH.darkRange + (r - TORCH.darkRange) * k) * (0.96 + 0.04 * flicker);
    L.intensity = Math.max(f * k * flicker, TORCH.darkIntensity * (1 - k));
  } else {
    // out: no firelight at all, just a faint cold glow to see yourself by
    L.color = TORCH.darkColor;
    L.range = TORCH.darkRange;
    L.intensity = TORCH.darkIntensity;
  }
  if (p.dead) L.intensity *= 0.6;

  // flame + embers, fewer and smaller as the oil runs low; smoke once it's out
  if (p.torchLit > 0) {
    const n = Math.random() < 0.3 + frac * 0.7 ? 2 : 1;
    for (let k = 0; k < n; k++) {
      const sz = (0.05 + frac * 0.11) * p.torchLit * (0.7 + Math.random() * 0.6);
      g.particles.spawn(tx + (Math.random() - 0.5) * 0.08, fy, tz + (Math.random() - 0.5) * 0.08,
        (Math.random() - 0.5) * 0.3 - p.vx * 0.15, 1.1 + Math.random() * 0.6, (Math.random() - 0.5) * 0.3 - p.vz * 0.15,
        0.2 + frac * 0.12 + Math.random() * 0.15, sz, 0.02, ...COLORS.flame, 0.95, -0.5, 1.5);
    }
    if (Math.random() < 3 * dt + frac * 2 * dt) {
      g.particles.spawn(tx, fy + 0.1, tz, (Math.random() - 0.5) * 0.8, 1.5 + Math.random(), (Math.random() - 0.5) * 0.8,
        1 + Math.random(), 0.035, 0.015, ...COLORS.ember, 1, -0.2, 0.8);
    }
  } else if (Math.random() < 4 * dt) {
    // a thin thread of smoke from the dead torch
    g.particles.spawn(tx + (Math.random() - 0.5) * 0.05, fy - 0.05, tz + (Math.random() - 0.5) * 0.05,
      (Math.random() - 0.5) * 0.15 - p.vx * 0.1, 0.5 + Math.random() * 0.3, (Math.random() - 0.5) * 0.15 - p.vz * 0.1,
      1.4 + Math.random(), 0.05, 0.2, ...SMOKE, 0.35, -0.1, 1);
  }
}

const SMOKE = [0.32, 0.3, 0.28];

/** Push the player's model draw. */
export function drawPlayer(g, mat, anim, out) {
  const p = g.player;
  const a = p.atk;
  anim.t = p.animT;
  anim.move = p.moveAmt;
  anim.attack = a.step >= 0 ? Math.min(1, a.t / a.dur) : 0;
  anim.hurt = p.hurtT;
  anim.state = p.dead ? 'dead' : p.dashT > 0 ? 'dash' : a.step >= 0 ? `attack${a.step + 1}` : p.moveAmt > 0.1 ? 'run' : 'idle';
  anim.flame = p.torchFlame === undefined ? 1 : p.torchFlame;
  const cast = castPose(p);
  if (cast >= 0 && !p.dead && a.step < 0 && p.dashT <= 0) { anim.state = 'cast'; anim.attack = cast; }
  anim.unarmed = !!p.hatchet; // the hatchet is in the air
  const start = out.length;
  const model = weaponOf(p).model;
  g.models.draw(g.models.has && !g.models.has(model) ? 'player' : model, mat, anim, out);
  anim.unarmed = false;
  anim.flame = undefined;
  // blink while invulnerable after a hit
  if (p.invuln > 0 && p.dashT <= 0 && !p.dead && Math.sin(g.worldTime * 40) > 0) highlightDraws(out, start, 0.6, null);
}

/** Brighten the draws pushed since `start` (hit flash, i-frame blink). */
export function highlightDraws(out, start, boost, tint) {
  for (let i = start; i < out.length; i++) {
    const d = out[i];
    if (!d) continue;
    if (boost > 0) d.emissiveBoost = Math.max(d.emissiveBoost || 0, boost);
    if (tint) d.tint = tint;
  }
}
