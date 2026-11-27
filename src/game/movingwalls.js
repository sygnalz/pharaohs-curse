// Moving walls: stone blocks hidden in some corridor cells that rise out of
// the floor to block the way for a few seconds, then sink again.
//
// Cycle: down (open) → warn (rumble + dust) → rising → up (blocking) → sinking.
// While a wall is up its grid cell is WALL, so collision, line of sight,
// enemy pathfinding and the minimap all treat it as a real wall. A wall never
// rises while the player or an enemy is standing on (or overlapping) its
// cell: it waits until the spot is clear.

import { GeomBuilder } from '../core/geom.js';
import { MATERIALS } from '../core/materials.js';
import { mat4FromTRS } from '../core/math.js';
import { MOVING_WALL as MW, PLAYER } from './tuning.js';
import { CELL, cellCenter } from './grid.js';
import { sfx, shake } from './state.js';
import { COLORS } from './particles.js';

const WALL_H = 3;
const HALF = 1; // half a tile

export function setupMovingWalls(g) {
  g.movingWalls = [];
  const f = g.floor, rng = g.rng;
  if (!f) return;
  const W = f.w, grid = f.grid;
  const at = (x, z) => (x >= 0 && z >= 0 && x < W && z < f.h ? grid[z * W + x] : CELL.WALL);
  const open = (x, z) => { const c = at(x, z); return c !== CELL.WALL && c !== CELL.DOOR; };

  // cells that must stay clear: anything placed on the floor, plus special cells
  const taken = new Set();
  const key = (x, z) => x + z * W;
  const block = (x, z, r = 0) => { for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) taken.add(key(x + dx, z + dz)); };
  for (const it of f.pickups || []) block(it.gx, it.gz);
  for (const t of f.traps || []) block(t.gx, t.gz, 1);
  for (const s of f.spawns || []) block(s.gx, s.gz);
  for (const pot of f.pots || []) block(Math.floor(pot.x / 2), Math.floor(pot.z / 2));
  for (const pr of f.props || []) block(Math.floor(pr.x / 2), Math.floor(pr.z / 2));
  for (const c of [f.key, f.stairs, f.door]) if (c) block(c.gx, c.gz, 2);
  for (const b of g.blessings || []) block(Math.floor(b.x / 2), Math.floor(b.z / 2), 1);
  const inRoom = (x, z) => (f.rooms || []).some((r) => x >= r.x - 1 && x <= r.x + r.w && z >= r.z - 1 && z <= r.z + r.h);

  // straight corridor cells: walls on two opposite sides, open on the other two
  const cands = [];
  for (let z = 1; z < f.h - 1; z++) {
    for (let x = 1; x < W - 1; x++) {
      if (at(x, z) !== CELL.FLOOR || taken.has(key(x, z)) || inRoom(x, z)) continue;
      if (Math.abs(x - f.start.gx) + Math.abs(z - f.start.gz) < MW.minStartDist) continue;
      const ew = open(x - 1, z) && open(x + 1, z) && !open(x, z - 1) && !open(x, z + 1);
      const ns = open(x, z - 1) && open(x, z + 1) && !open(x - 1, z) && !open(x + 1, z);
      if (ew || ns) cands.push([x, z]);
    }
  }
  rng.shuffle(cands);

  const scale = Math.max(0.45, W / 41);
  const want = Math.max(2, Math.round(rng.int(MW.perFloor[0], MW.perFloor[1]) * scale));
  for (const [x, z] of cands) {
    if (g.movingWalls.length >= want) break;
    // keep them spread out
    if (g.movingWalls.some((w) => Math.abs(w.gx - x) + Math.abs(w.gz - z) < 6)) continue;
    g.movingWalls.push({
      gx: x, gz: z, x: cellCenter(x), z: cellCenter(z),
      state: 'down', h: 0, t: 0,
      timer: rng.range(0.5, MW.down[1]), // staggered so they don't all move together
    });
  }
}

/** Is anything standing on (or overlapping) this cell? */
function occupied(g, w) {
  const p = g.player;
  const over = (x, z, r) => Math.abs(x - w.x) < HALF + r && Math.abs(z - w.z) < HALF + r;
  if (p && !p.dead && over(p.x, p.z, PLAYER.radius + 0.05)) return true;
  for (const e of g.enemies) if (!e.dead && over(e.x, e.z, e.radius + 0.05)) return true;
  return false;
}

const range = (g, [a, b]) => a + g.rng.next() * (b - a);

export function updateMovingWalls(g, dt) {
  const f = g.floor;
  if (!g.movingWalls || !f) return;
  for (const w of g.movingWalls) {
    w.t += dt;
    switch (w.state) {
      case 'down':
        w.timer -= dt;
        if (w.timer <= 0 && !occupied(g, w)) { w.state = 'warn'; w.t = 0; }
        break;
      case 'warn':
        // dust shaken loose around the seams
        if (Math.random() < dt * 30) {
          const side = Math.random() * 4 | 0, u = Math.random() * 2 - 1;
          const ox = side < 2 ? (side ? 1 : -1) : u, oz = side < 2 ? u : (side === 2 ? 1 : -1);
          g.particles.spawn(w.x + ox * 0.95, 0.05, w.z + oz * 0.95, 0, 0.4 + Math.random() * 0.4, 0, 0.7, 0.1, 0.25, ...COLORS.dust, 0.5, 0, 2);
        }
        if (occupied(g, w)) { w.state = 'down'; w.timer = 0.4; break; } // someone stepped on it: wait
        if (w.t >= MW.warn) {
          w.state = 'rising'; w.t = 0;
          f.grid[w.gz * f.w + w.gx] = CELL.WALL; // solid from the first moment it moves
          sfx(g, 'wallGrind', w.x, w.z, 0.8);
          nearShake(g, w, 0.12);
        }
        break;
      case 'rising':
        w.h = Math.min(1, w.t / MW.moveTime);
        if (w.h >= 1) { w.state = 'up'; w.t = 0; w.timer = range(g, MW.up); burst(g, w); }
        break;
      case 'up':
        w.timer -= dt;
        if (w.timer <= 0) { w.state = 'sinking'; w.t = 0; sfx(g, 'wallGrind', w.x, w.z, 0.6, 0.85); }
        break;
      case 'sinking':
        w.h = Math.max(0, 1 - w.t / MW.moveTime);
        if (w.h <= 0) {
          w.state = 'down'; w.t = 0; w.timer = range(g, MW.down);
          f.grid[w.gz * f.w + w.gx] = CELL.FLOOR;
        }
        break;
    }
  }
}

function nearShake(g, w, amount) {
  const p = g.player;
  if (p && Math.hypot(p.x - w.x, p.z - w.z) < 8) shake(g, amount);
}

function burst(g, w) {
  g.particles.burst(w.x, 0.2, w.z, 14, 2, 0.8, 0.2, COLORS.dust, { a: 0.5, up: 0.2, drag: 3, sizeEnd: 0.45 });
  nearShake(g, w, 0.18);
}

// ---------------- drawing ----------------
let bodyMesh = null, capMesh = null, meshRenderer = null;
const matCache = new Map();

function getMeshes(renderer) {
  if (bodyMesh && meshRenderer === renderer) return true;
  if (!renderer || !renderer.createMesh) return false;
  const body = new GeomBuilder();
  // slightly inset so it doesn't z-fight the neighbouring walls
  body.box(0, WALL_H / 2 - 0.025, 0, 1.96, WALL_H - 0.05, 1.96, [1, 1, 1], null, { bottom: false, top: false });
  const cap = new GeomBuilder();
  cap.box(0, WALL_H - 0.025, 0, 1.96, 0.05, 1.96, [0.9, 0.9, 0.9], null, { bottom: false });
  bodyMesh = renderer.createMesh(body.build());
  capMesh = renderer.createMesh(cap.build());
  meshRenderer = renderer;
  return true;
}

function wallMaterial(theme) {
  if (matCache.has(theme)) return matCache.get(theme);
  // a touch darker than the level walls so a moving block reads as different
  const m = { ...MATERIALS.sandstoneWall, color: (theme?.wall || MATERIALS.sandstoneWall.color).map((c) => c * 0.82) };
  matCache.set(theme, m);
  return m;
}

export function drawMovingWalls(g, out, takeMat, takeDraw) {
  if (!g.movingWalls || !g.movingWalls.length || !getMeshes(g.renderer)) return;
  const mat = wallMaterial(g.floor.theme);
  for (const w of g.movingWalls) {
    // fully down: only the cap shows, flush with the floor, as a dark seam that hints at it
    const ease = w.h * w.h * (3 - 2 * w.h);
    const jitter = w.state === 'warn' ? Math.sin(g.worldTime * 60) * 0.015 : w.state === 'rising' || w.state === 'sinking' ? Math.sin(g.worldTime * 45) * 0.01 : 0;
    const y = -WALL_H + 0.012 + ease * (WALL_H - 0.012);
    const m = mat4FromTRS(takeMat(), w.x + jitter, y, w.z, 0);
    if (w.h > 0) {
      const d = takeDraw();
      d.mesh = bodyMesh; d.material = mat; d.model = m; d.cutaway = true;
      out.push(d);
    }
    const c = takeDraw();
    c.mesh = capMesh; c.material = MATERIALS.darkStone; c.model = m; c.cutaway = w.h > 0;
    out.push(c);
  }
}
