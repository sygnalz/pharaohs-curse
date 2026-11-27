// Blessings: rare glowing ankhs that grant a permanent boon for the rest of
// the run (faster movement, faster swings, an extra heart, more stamina,
// harder hits, a longer-lasting torch). Each kind stacks up to its `max`.
//
// Placement happens here rather than in the world generator so the maze
// layout (and its self-test) stays untouched: we pick free floor cells inside
// rooms, preferring the floor's shrine.

import { GeomBuilder } from '../core/geom.js';
import { MATERIALS } from '../core/materials.js';
import { mat4FromTRS } from '../core/math.js';
import { BLESSINGS, BLESSING_PICKUP, FLOORS, SPRINT } from './tuning.js';
import { CELL, cellCenter } from './grid.js';
import { message, sfx, flash, shake, lightFlash, label } from './state.js';

export const BLESSING_KINDS = Object.keys(BLESSINGS);

/** Combined multipliers from the player's blessings (all 1 with none). */
export function blessMods(p) {
  const b = (p && p.bless) || {};
  const n = (k) => b[k] || 0;
  return {
    speed: 1 + n('swift') * BLESSINGS.swift.speed,
    attackSpeed: 1 + n('fury') * BLESSINGS.fury.attackSpeed,
    damage: 1 + n('might') * BLESSINGS.might.damage,
    stamina: 1 + n('endurance') * BLESSINGS.endurance.stamina,
    staminaRegen: 1 + n('endurance') * BLESSINGS.endurance.regen,
    burn: Math.max(0.2, 1 - n('flame') * BLESSINGS.flame.burn),
  };
}

/** Place this floor's blessings. Call after pickups/traps/pots are set up. */
export function setupBlessings(g) {
  g.blessings = [];
  const f = g.floor, rng = g.rng;
  if (!f || !f.rooms) return;
  const taken = new Set();
  const key = (gx, gz) => gx + gz * f.w;
  for (const it of f.pickups || []) taken.add(key(it.gx, it.gz));
  for (const t of f.traps || []) taken.add(key(t.gx, t.gz));
  for (const s of f.spawns || []) taken.add(key(s.gx, s.gz));
  for (const c of [f.key, f.start, f.stairs, f.door]) if (c) taken.add(key(c.gx, c.gz));
  for (const pot of f.pots || []) taken.add(key(Math.floor(pot.x / 2), Math.floor(pot.z / 2)));
  for (const pr of f.props || []) taken.add(key(Math.floor(pr.x / 2), Math.floor(pr.z / 2)));

  const free = (gx, gz) => f.grid[gz * f.w + gx] === CELL.FLOOR && !taken.has(key(gx, gz))
    && Math.abs(gx - f.start.gx) + Math.abs(gz - f.start.gz) > 4;
  const roomCells = (r) => {
    const out = [];
    for (let z = r.z; z < r.z + r.h; z++) for (let x = r.x; x < r.x + r.w; x++) if (free(x, z)) out.push([x, z]);
    return out;
  };
  // the shrine first, then other rooms in random order (never the start room)
  const rooms = rng.shuffle(f.rooms.filter((r) => r.kind !== 'start' && r.kind !== 'tomb'));
  rooms.sort((a, b) => (b.kind === 'shrine') - (a.kind === 'shrine'));

  const [lo, hi] = BLESSING_PICKUP.perFloor;
  const want = f.index === FLOORS - 1 ? 1 : rng.int(lo, hi);
  for (const r of rooms) {
    if (g.blessings.length >= want) break;
    const cells = roomCells(r);
    if (!cells.length) continue;
    // prefer the middle of the room so it reads as a little altar spot
    const cx = r.x + r.w / 2, cz = r.z + r.h / 2;
    cells.sort((a, b) => Math.hypot(a[0] + 0.5 - cx, a[1] + 0.5 - cz) - Math.hypot(b[0] + 0.5 - cx, b[1] + 0.5 - cz));
    const [gx, gz] = cells[Math.min(cells.length - 1, rng.int(0, 2))];
    taken.add(key(gx, gz));
    g.blessings.push({ kind: pickKind(g), x: cellCenter(gx), z: cellCenter(gz), phase: rng.next() * 6.28, taken: false });
  }
}

/** A random kind the player can still stack, favouring ones they have less of. */
function pickKind(g) {
  const p = g.player, have = (p && p.bless) || {};
  const queued = {};
  for (const b of g.blessings || []) queued[b.kind] = (queued[b.kind] || 0) + 1;
  const opts = BLESSING_KINDS.filter((k) => (have[k] || 0) + (queued[k] || 0) < BLESSINGS[k].max);
  const fresh = opts.filter((k) => !queued[k]); // different kinds on the same floor
  const pool = fresh.length ? fresh : opts.length ? opts : BLESSING_KINDS;
  let total = 0;
  const w = pool.map((k) => { const v = 1 / (1 + (have[k] || 0) + (queued[k] || 0)); total += v; return v; });
  let r = g.rng.next() * total;
  for (let i = 0; i < pool.length; i++) { r -= w[i]; if (r <= 0) return pool[i]; }
  return pool[pool.length - 1];
}

export function updateBlessings(g, dt) {
  const p = g.player;
  if (!g.blessings || !p) return;
  const r2 = BLESSING_PICKUP.radius * BLESSING_PICKUP.radius;
  for (const b of g.blessings) {
    if (b.taken) continue;
    const c = BLESSINGS[b.kind].color;
    // motes rising around it so it reads from across a dark room
    if (Math.random() < 10 * dt) {
      const a = Math.random() * 6.28, rr = 0.25 + Math.random() * 0.35;
      g.particles.spawn(b.x + Math.cos(a) * rr, 0.3 + Math.random() * 0.4, b.z + Math.sin(a) * rr,
        0, 0.7 + Math.random() * 0.5, 0, 1.1, 0.05, 0.01, c[0] * 0.5, c[1] * 0.5, c[2] * 0.5, 0.9);
    }
    if (p.dead) continue;
    const dx = p.x - b.x, dz = p.z - b.z;
    if (dx * dx + dz * dz < r2) grant(g, b);
  }
}

function grant(g, b) {
  const p = g.player, def = BLESSINGS[b.kind];
  b.taken = true;
  p.bless[b.kind] = (p.bless[b.kind] || 0) + 1;
  const n = p.bless[b.kind];
  const capped = n > def.max;
  if (capped) p.bless[b.kind] = def.max;
  if (b.kind === 'vigor' && !capped) { p.maxHp += def.hp; p.hp = Math.min(p.maxHp, p.hp + def.hp); }
  if (b.kind === 'vigor' && capped) p.hp = p.maxHp; // fully blessed already: heal instead
  if (b.kind === 'endurance') p.stamina = p.maxStamina = SPRINT.max * blessMods(p).stamina;
  const roman = ['', 'I', 'II', 'III'][Math.min(3, p.bless[b.kind])];
  message(g, `${def.name}${def.max > 1 ? ' ' + roman : ''}`);
  message(g, capped ? 'Already fully blessed: you are healed instead.' : `${def.desc}.`);
  label(g, b.x, 2, b.z, def.name.replace('Blessing of ', '').replace('the ', ''), '#ffe39a');
  flash(g, 0.5);
  shake(g, 0.2);
  lightFlash(g, b.x, 1.4, b.z, def.color, 6, 9, 1);
  g.particles.burst(b.x, 1, b.z, 46, 4, 1.4, 0.09, def.color.map((v) => v * 0.6), { up: 1.6, drag: 1.6 });
  sfx(g, 'blessing', b.x, b.z);
}

// ---------------- drawing ----------------
let ankhMesh = null, ankhRenderer = null;
const mats = {};

/** A floating ankh: gold body, the inner glow comes from the material's emissive. */
function getMesh(renderer) {
  if (ankhMesh && ankhRenderer === renderer) return ankhMesh;
  if (!renderer || !renderer.createMesh) return null;
  const gb = new GeomBuilder();
  const w = [1, 1, 1];
  gb.box(0, 0.42, 0, 0.13, 0.84, 0.1, w);         // stem
  gb.box(0, 0.92, 0, 0.62, 0.12, 0.1, w);         // crossbar
  // loop: a ring of small boxes
  const N = 12, R = 0.22, cy = 1.22;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2;
    const m = mat4FromTRS(new Float32Array(16), Math.sin(a) * R, cy + Math.cos(a) * R * 1.25, 0, 0);
    gb.box(0, 0, 0, 0.11, 0.11, 0.1, w, m);
  }
  ankhMesh = renderer.createMesh(gb.build());
  ankhRenderer = renderer;
  return ankhMesh;
}

function matFor(kind) {
  if (mats[kind]) return mats[kind];
  const c = BLESSINGS[kind].color;
  mats[kind] = { ...MATERIALS.gold, emissive: c.map((v) => v * 0.8), pulse: 0.35 };
  return mats[kind];
}

export function drawBlessings(g, out, takeMat, takeDraw) {
  if (!g.blessings || !g.blessings.length) return;
  const mesh = getMesh(g.renderer);
  if (!mesh) return;
  for (const b of g.blessings) {
    if (b.taken) continue;
    const y = 0.35 + Math.sin(g.worldTime * 2 + b.phase) * 0.12;
    const d = takeDraw();
    d.mesh = mesh;
    d.material = matFor(b.kind);
    d.model = mat4FromTRS(takeMat(), b.x, y, b.z, g.worldTime * 1.2 + b.phase, 1.5);
    d.cutaway = false;
    out.push(d);
  }
}

export function blessingLights(g, push) {
  for (const b of g.blessings || []) {
    if (b.taken) continue;
    push(b.x, 1.3, b.z, BLESSINGS[b.kind].color, 0.9 + Math.sin(g.worldTime * 3 + b.phase) * 0.2, 4.5);
  }
}

/** HUD summary: [{ kind, n, color }] in a stable order. */
export function blessingHud(p) {
  const out = [];
  if (!p || !p.bless) return out;
  for (const k of BLESSING_KINDS) if (p.bless[k]) out.push({ kind: k, n: p.bless[k], color: BLESSINGS[k].color });
  return out;
}
