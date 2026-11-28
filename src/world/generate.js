// Floor generator: rooms + maze corridors, a sealed door guarding the stairs,
// a key reachable without the door, spawns, traps, pickups, lights and props.
//
// Grid layout trick ("rooms and mazes"): maze cells live on odd (x, z)
// coordinates and the even coordinates between them are walls or passages.
// Rooms are also aligned to odd coordinates with odd sizes, so a single wall
// cell between a room edge and a maze cell can become a doorway ("connector").

import { Rng, deriveSeed } from '../core/rng.js';
import { THEMES } from '../core/materials.js';

export const TILE = 2;

/**
 * Dark floors: two per pyramid, picked from floors 2, 3, 5 and 6 (never the
 * first floor, the Sphinx's floor or the Pharaoh's tomb). They have no
 * braziers, wall torches, relic glows or oil flasks: only your own torch.
 */
export const DARK_CANDIDATES = [1, 2, 4, 5];
export function darkFloors(runSeed) {
  return new Rng(deriveSeed(runSeed, 777)).shuffle(DARK_CANDIDATES.slice()).slice(0, 2).sort((a, b) => a - b);
}
export const isDarkFloor = (runSeed, floorIndex) => darkFloors(runSeed).includes(floorIndex);
export const CELL = { WALL: 0, FLOOR: 1, DOOR: 2, STAIRS: 3, START: 4, PIT: 5 };

const SIZES = [41, 37, 33, 29, 25, 23, 21];
const DIRS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const BOSS_FLOOR = 6;
export const SPHINX_FLOOR = 3; // floor 4: the Sphinx guards the stairs in a larger court
const SAFE_RADIUS = 6; // no enemies / traps this close to the start (tiles)

/** Yaw that turns a model's local +Z to face direction (dx, dz). */
const yawFor = (dx, dz) => Math.atan2(dx, dz);
const centre = (g) => g * TILE + TILE / 2;

/**
 * Prop types that stand on WALL cells: they block movement and show as solid
 * on the minimap, and levelmesh draws the prop instead of a wall cube there.
 * (Obelisks only block when their cell is WALL, i.e. in halls.)
 */
export const BLOCKING_PROPS = new Set(['pillar', 'anubis', 'sphinx', 'seatedKing', 'boat', 'altar', 'canopicSet', 'goldPile', 'scrollTable', 'ankhPedestal', 'obelisk']);
/** Long props cover two cells along their facing direction (centre sits on the shared edge). */
const LONG_PROPS = new Set(['sphinx', 'boat']);

/** Grid cells a prop covers: [[gx, gz], ...]. */
export function propCells(p) {
  if (!LONG_PROPS.has(p.type)) return [[Math.floor(p.x / TILE), Math.floor(p.z / TILE)]];
  const fx = Math.round(Math.sin(p.rot)), fz = Math.round(Math.cos(p.rot));
  return [-1, 1].map((s) => [Math.floor((p.x + s * fx * 0.5 * TILE) / TILE), Math.floor((p.z + s * fz * 0.5 * TILE) / TILE)]);
}

// ---------------------------------------------------------------------------
// Small grid helpers bound to one floor-in-progress.

function makeCtx(N, rng, index) {
  const grid = new Uint8Array(N * N); // all WALL (0)
  const ctx = {
    N, rng, index, grid,
    roomOf: new Int16Array(N * N).fill(-1), // room id for cells inside a room's bounding box
    region: new Int32Array(N * N).fill(-1), // connectivity region for carved cells
    rooms: [],
    inb: (x, z) => x >= 0 && z >= 0 && x < N && z < N,
    at: (x, z) => (x >= 0 && z >= 0 && x < N && z < N ? grid[z * N + x] : CELL.WALL),
    set: (x, z, v) => { grid[z * N + x] = v; },
    walk: (x, z) => { const c = ctx.at(x, z); return c !== CELL.WALL && c !== CELL.DOOR; },
  };
  return ctx;
}

/** Breadth-first distances from (sx, sz). doorSolid: treat DOOR as a wall. */
function bfs(ctx, sx, sz, doorSolid) {
  const { N, grid } = ctx;
  const dist = new Int32Array(N * N).fill(-1);
  const q = new Int32Array(N * N);
  let head = 0, tail = 0;
  dist[sz * N + sx] = 0;
  q[tail++] = sz * N + sx;
  while (head < tail) {
    const i = q[head++], x = i % N, z = (i / N) | 0;
    for (const [dx, dz] of DIRS) {
      const nx = x + dx, nz = z + dz;
      if (!ctx.inb(nx, nz)) continue;
      const j = nz * N + nx, c = grid[j];
      if (dist[j] >= 0 || c === CELL.WALL || (doorSolid && c === CELL.DOOR)) continue;
      dist[j] = dist[i] + 1;
      q[tail++] = j;
    }
  }
  return dist;
}

// ---------------------------------------------------------------------------
// Layout: rooms, maze, connections.

/** Can a room with bounding box (x,z,w,h) go here? Keeps 3 cells between rooms. */
function roomFits(ctx, x, z, w, h) {
  const { N } = ctx;
  if (x < 1 || z < 1 || x + w - 1 > N - 2 || z + h - 1 > N - 2) return false;
  for (const r of ctx.rooms) {
    if (x <= r.x + r.w + 2 && x + w + 2 >= r.x && z <= r.z + r.h + 2 && z + h + 2 >= r.z) return false;
  }
  return true;
}

/** Carve a room. shape: 'rect' | 'round' | 'cross'. Returns the room record. */
function addRoom(ctx, x, z, w, h, kind, shape = 'rect') {
  const id = ctx.rooms.length;
  const room = { x, z, w, h, kind, shape, id, cells: [] };
  ctx.rooms.push(room);
  const a = Math.floor(w / 3), b = Math.floor(h / 3);
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const gx = x + i, gz = z + j;
      ctx.roomOf[gz * ctx.N + gx] = id;
      let inside = true;
      if (shape === 'round') {
        const u = (i - (w - 1) / 2) / (w / 2), v = (j - (h - 1) / 2) / (h / 2);
        inside = u * u + v * v <= 1.12;
      } else if (shape === 'cross') {
        const edgeX = i < a || i >= w - a, edgeZ = j < b || j >= h - b;
        inside = !(edgeX && edgeZ);
      }
      if (inside) {
        ctx.set(gx, gz, CELL.FLOOR);
        ctx.region[gz * ctx.N + gx] = id;
        room.cells.push([gx, gz]);
      }
    }
  }
  return room;
}

/** Random odd coordinate so that a span of `size` fits inside [lo, hi]. */
function oddIn(rng, lo, hi, size) {
  const max = hi - size + 1;
  if (max < lo) return -1;
  const a = (lo + 1) >> 1, b = (max - 1) >> 1; // odd = 2k+1
  if (b < a) return -1;
  return 2 * rng.int(a, b) + 1;
}

const oddSize = (rng, lo, hi) => 2 * rng.int((lo - 1) >> 1, (hi - 1) >> 1) + 1;

/** Recursive backtracker over odd cells outside rooms. Each component gets a region id. */
function carveMaze(ctx, firstRegion) {
  const { N, rng } = ctx;
  let regionId = firstRegion;
  const free = (x, z) => x > 0 && z > 0 && x < N - 1 && z < N - 1 && ctx.roomOf[z * N + x] < 0;
  for (let sz = 1; sz < N - 1; sz += 2) {
    for (let sx = 1; sx < N - 1; sx += 2) {
      if (!free(sx, sz) || ctx.at(sx, sz) !== CELL.WALL) continue;
      const r = regionId++;
      const carve = (x, z) => { ctx.set(x, z, CELL.FLOOR); ctx.region[z * N + x] = r; };
      carve(sx, sz);
      const stack = [[sx, sz]];
      let lastDir = null;
      while (stack.length) {
        const [x, z] = stack[stack.length - 1];
        const opts = [];
        for (const d of DIRS) {
          const nx = x + d[0] * 2, nz = z + d[1] * 2;
          if (free(nx, nz) && ctx.at(nx, nz) === CELL.WALL) opts.push(d);
        }
        if (!opts.length) { stack.pop(); lastDir = null; continue; }
        // Slight bias to keep going straight: longer corridors read better.
        let d = rng.pick(opts);
        if (lastDir && opts.includes(lastDir) && rng.chance(0.35)) d = lastDir;
        carve(x + d[0], z + d[1]);
        carve(x + d[0] * 2, z + d[1] * 2);
        stack.push([x + d[0] * 2, z + d[1] * 2]);
        lastDir = d;
      }
    }
  }
  return regionId;
}

/** Wall cells with carved cells of two different regions on opposite sides. */
function findConnectors(ctx) {
  const { N } = ctx;
  const out = [];
  for (let z = 1; z < N - 1; z++) {
    for (let x = 1; x < N - 1; x++) {
      if (ctx.at(x, z) !== CELL.WALL || ctx.roomOf[z * N + x] >= 0) continue;
      for (const [dx, dz] of [[1, 0], [0, 1]]) {
        const a = ctx.region[(z - dz) * N + (x - dx)], b = ctx.region[(z + dz) * N + (x + dx)];
        if (a >= 0 && b >= 0 && a !== b) out.push({ x, z, a, b });
      }
    }
  }
  return out;
}

function connectRegions(ctx, regionCount, sealedRoomId) {
  const { rng, rooms } = ctx;
  const parent = Array.from({ length: regionCount }, (_, i) => i);
  const find = (i) => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
  const isHall = (r) => r < rooms.length && rooms[r].kind === 'hall';
  const all = rng.shuffle(findConnectors(ctx).filter((c) => c.a !== sealedRoomId && c.b !== sealedRoomId));
  // Halls are optional detours: connect everything else first without them,
  // then let the halls join (and patch any region only reachable through one).
  const conns = [...all.filter((c) => !isHall(c.a) && !isHall(c.b)), ...all.filter((c) => isHall(c.a) || isHall(c.b))];
  const openings = new Array(rooms.length).fill(0);
  const isRoom = (r) => r < rooms.length;
  const open = (c) => {
    ctx.set(c.x, c.z, CELL.FLOOR);
    ctx.region[c.z * ctx.N + c.x] = c.a;
    if (isRoom(c.a)) openings[c.a]++;
    if (isRoom(c.b)) openings[c.b]++;
  };
  // Spanning tree (Kruskal) so everything is connected exactly once...
  const used = new Set();
  for (const c of conns) {
    const ra = find(c.a), rb = find(c.b);
    if (ra === rb) continue;
    // Don't open two connectors right next to each other.
    if (ctx.walk(c.x + 1, c.z) + ctx.walk(c.x - 1, c.z) + ctx.walk(c.x, c.z + 1) + ctx.walk(c.x, c.z - 1) > 2) continue;
    parent[ra] = rb;
    open(c);
    used.add(c);
  }
  // ...then give each room 1-3 openings in total for loops through rooms.
  for (const room of rooms) {
    if (room.id === sealedRoomId) continue;
    const target = room.kind === 'hall' ? rng.int(3, 4) : rng.int(1, 3);
    for (const c of conns) {
      if (openings[room.id] >= target) break;
      if (used.has(c) || (c.a !== room.id && c.b !== room.id)) continue;
      if (ctx.walk(c.x + 1, c.z) + ctx.walk(c.x - 1, c.z) + ctx.walk(c.x, c.z + 1) + ctx.walk(c.x, c.z - 1) > 2) continue;
      // Avoid doorways adjacent to an existing one on the same wall.
      let near = false;
      for (const u of used) if (Math.abs(u.x - c.x) + Math.abs(u.z - c.z) <= 2) near = true;
      if (near) continue;
      open(c);
      used.add(c);
    }
  }
}

/** Open extra wall cells between two corridor cells so the maze has loops. */
function addLoops(ctx, count) {
  const { N, rng } = ctx;
  const cands = [];
  for (let z = 1; z < N - 1; z++) {
    for (let x = 1; x < N - 1; x++) {
      if (ctx.at(x, z) !== CELL.WALL || ctx.roomOf[z * N + x] >= 0) continue;
      const h = ctx.at(x - 1, z) === CELL.FLOOR && ctx.at(x + 1, z) === CELL.FLOOR && ctx.at(x, z - 1) === CELL.WALL && ctx.at(x, z + 1) === CELL.WALL;
      const v = ctx.at(x, z - 1) === CELL.FLOOR && ctx.at(x, z + 1) === CELL.FLOOR && ctx.at(x - 1, z) === CELL.WALL && ctx.at(x + 1, z) === CELL.WALL;
      if (!h && !v) continue;
      // Both sides must be corridor (not room) cells.
      const [ax, az, bx, bz] = h ? [x - 1, z, x + 1, z] : [x, z - 1, x, z + 1];
      if (ctx.roomOf[az * N + ax] >= 0 || ctx.roomOf[bz * N + bx] >= 0) continue;
      cands.push([x, z]);
    }
  }
  rng.shuffle(cands);
  for (let i = 0; i < Math.min(count, cands.length); i++) ctx.set(cands[i][0], cands[i][1], CELL.FLOOR);
}

/** Retract most dead-end corridors partway (keeps a few as treasure nooks). */
function pruneDeadEnds(ctx, keepChance, maxSteps) {
  const { N, rng } = ctx;
  const deg = (x, z) => DIRS.reduce((n, [dx, dz]) => n + (ctx.at(x + dx, z + dz) !== CELL.WALL ? 1 : 0), 0);
  const ends = [];
  for (let z = 1; z < N - 1; z++)
    for (let x = 1; x < N - 1; x++)
      if (ctx.at(x, z) === CELL.FLOOR && ctx.roomOf[z * N + x] < 0 && deg(x, z) <= 1) ends.push([x, z]);
  for (let [x, z] of ends) {
    if (rng.chance(keepChance)) continue;
    const steps = rng.int(Math.floor(maxSteps / 2), maxSteps);
    for (let s = 0; s < steps; s++) {
      if (ctx.at(x, z) !== CELL.FLOOR || ctx.roomOf[z * N + x] >= 0 || deg(x, z) > 1) break;
      ctx.set(x, z, CELL.WALL);
      let next = null;
      for (const [dx, dz] of DIRS) if (ctx.at(x + dx, z + dz) !== CELL.WALL) next = [x + dx, z + dz];
      if (!next) break;
      [x, z] = next;
    }
  }
}

/**
 * Make sure every walkable cell outside the sealed room is reachable from the
 * start without the door. Opens a joining wall where possible; anything still
 * cut off is filled in.
 */
function repairConnectivity(ctx, start, sealed) {
  const { N } = ctx;
  const inSealed = (x, z) => ctx.roomOf[z * N + x] === sealed.id;
  const touchesSealed = (x, z) => DIRS.some(([dx, dz]) => ctx.inb(x + dx, z + dz) && inSealed(x + dx, z + dz) && ctx.at(x + dx, z + dz) !== CELL.WALL);
  for (let iter = 0; iter < 200; iter++) {
    const dist = bfs(ctx, start.gx, start.gz, true);
    let fixed = false, orphans = false;
    for (let z = 1; z < N - 1 && !fixed; z++) {
      for (let x = 1; x < N - 1 && !fixed; x++) {
        if (ctx.at(x, z) !== CELL.WALL || inSealed(x, z) || touchesSealed(x, z) || ctx.roomOf[z * N + x] >= 0) continue;
        for (const [dx, dz] of [[1, 0], [0, 1]]) {
          const a = (z - dz) * N + (x - dx), b = (z + dz) * N + (x + dx);
          const wa = ctx.walk(x - dx, z - dz) && !inSealed(x - dx, z - dz), wb = ctx.walk(x + dx, z + dz) && !inSealed(x + dx, z + dz);
          if (wa && wb && (dist[a] >= 0) !== (dist[b] >= 0)) { ctx.set(x, z, CELL.FLOOR); fixed = true; break; }
        }
      }
    }
    if (fixed) continue;
    for (let i = 0; i < N * N; i++) {
      const x = i % N, z = (i / N) | 0;
      if (dist[i] < 0 && ctx.grid[i] !== CELL.WALL && ctx.grid[i] !== CELL.DOOR && !inSealed(x, z)) { ctx.grid[i] = CELL.WALL; orphans = true; }
    }
    if (!orphans) break;
  }
  // Rooms that got filled in entirely are dropped from the list later.
}

/** Pick the door connector for the sealed room: prefer a corridor on the far side. */
function placeDoor(ctx, room, preferSide) {
  const { N, rng } = ctx;
  const cands = [];
  for (let gz = room.z - 1; gz <= room.z + room.h; gz++) {
    for (let gx = room.x - 1; gx <= room.x + room.w; gx++) {
      const onEdge = gx === room.x - 1 || gx === room.x + room.w || gz === room.z - 1 || gz === room.z + room.h;
      if (!onEdge || ctx.at(gx, gz) !== CELL.WALL) continue;
      for (const [dx, dz] of DIRS) {
        const ix = gx + dx, iz = gz + dz, ox = gx - dx, oz = gz - dz; // inside / outside
        if (!ctx.inb(ix, iz) || !ctx.inb(ox, oz)) continue;
        if (ctx.roomOf[iz * N + ix] !== room.id || ctx.at(ix, iz) !== CELL.FLOOR) continue;
        if (ctx.at(ox, oz) !== CELL.FLOOR || ctx.roomOf[oz * N + ox] === room.id) continue;
        let score = rng.next();
        if (ctx.roomOf[oz * N + ox] < 0) score += 1; // corridor outside
        if (preferSide && dx === preferSide[0] && dz === preferSide[1]) score += 5;
        cands.push({ gx, gz, ix, iz, ox, oz, score });
      }
    }
  }
  cands.sort((a, b) => b.score - a.score);
  return cands[0] || null;
}

/** Make sure a passage exists from the sealed room's wall to the maze (if no connector was found). */
function forceDoor(ctx, room) {
  const { N } = ctx;
  // Walk outward from the middle of each side until we hit a carved non-room cell.
  const sides = [
    [room.x + (room.w >> 1), room.z + room.h - 1, 0, 1],
    [room.x + (room.w >> 1), room.z, 0, -1],
    [room.x + room.w - 1, room.z + (room.h >> 1), 1, 0],
    [room.x, room.z + (room.h >> 1), -1, 0],
  ];
  for (const [sx, sz, dx, dz] of sides) {
    const path = [];
    let x = sx + dx, z = sz + dz;
    while (ctx.inb(x, z) && x > 0 && z > 0 && x < N - 1 && z < N - 1) {
      if (ctx.roomOf[z * N + x] >= 0 && ctx.roomOf[z * N + x] !== room.id) break;
      if (ctx.at(x, z) === CELL.FLOOR && path.length) {
        for (const [px, pz] of path.slice(1)) ctx.set(px, pz, CELL.FLOOR);
        const [gx, gz] = path[0];
        return { gx, gz, ix: sx, iz: sz, ox: gx + dx, oz: gz + dz };
      }
      path.push([x, z]);
      x += dx; z += dz;
    }
  }
  return null;
}

/** Wall-ring cells around a room (not the corners), each with its inward direction. */
function ringCells(room) {
  const out = [];
  for (let i = 0; i < room.w; i++) {
    out.push([room.x + i, room.z - 1, 0, 1], [room.x + i, room.z + room.h, 0, -1]);
  }
  for (let j = 0; j < room.h; j++) {
    out.push([room.x - 1, room.z + j, 1, 0], [room.x + room.w, room.z + j, -1, 0]);
  }
  return out;
}

/** Doorways of a room: ring cells that are walkable. */
function roomOpenings(ctx, room) {
  return ringCells(room).filter(([x, z]) => ctx.walk(x, z));
}

/**
 * Pruning can turn a hall doorway into a dead stub; re-open ring walls between
 * the hall and the maze until it has at least `min` openings.
 */
function ensureHallOpenings(ctx, hall, sealed, min) {
  const { N, rng } = ctx;
  let open = roomOpenings(ctx, hall);
  if (open.length >= min) return true;
  const cands = rng.shuffle(ringCells(hall).filter(([x, z, dx, dz]) => {
    if (x < 1 || z < 1 || x > N - 2 || z > N - 2 || ctx.at(x, z) !== CELL.WALL) return false;
    const ox = x - dx, oz = z - dz; // the cell outside the hall
    if (!ctx.walk(ox, oz) || ctx.roomOf[oz * N + ox] === sealed.id) return false;
    return ctx.at(x + dx, z + dz) === CELL.FLOOR;
  }));
  for (const [x, z] of cands) {
    if (open.length >= min) break;
    if (open.some(([ax, az]) => Math.abs(ax - x) + Math.abs(az - z) <= 2)) continue;
    ctx.set(x, z, CELL.FLOOR);
    open.push([x, z]);
  }
  return open.length >= min;
}

/** BFS reach from (sx, sz) with DOOR solid and cells where blocked(i) is true treated as walls. */
function reachMask(ctx, sx, sz, blocked) {
  const { N, grid } = ctx;
  const seen = new Uint8Array(N * N);
  const q = [sz * N + sx];
  seen[q[0]] = 1;
  while (q.length) {
    const i = q.pop(), x = i % N, z = (i / N) | 0;
    for (const [dx, dz] of DIRS) {
      const nx = x + dx, nz = z + dz;
      if (!ctx.inb(nx, nz)) continue;
      const j = nz * N + nx, c = grid[j];
      if (seen[j] || c === CELL.WALL || c === CELL.DOOR || blocked(j)) continue;
      seen[j] = 1;
      q.push(j);
    }
  }
  return seen;
}

/** Mirror / transpose the finished layout so the boss floor isn't always oriented the same way. */
function transformLayout(ctx, flipX, flipZ, transpose) {
  const { N } = ctx;
  const map = (x, z) => {
    if (flipX) x = N - 1 - x;
    if (flipZ) z = N - 1 - z;
    return transpose ? [z, x] : [x, z];
  };
  const g = new Uint8Array(N * N), ro = new Int16Array(N * N), rg = new Int32Array(N * N);
  for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) {
    const [nx, nz] = map(x, z), i = z * N + x, j = nz * N + nx;
    g[j] = ctx.grid[i]; ro[j] = ctx.roomOf[i]; rg[j] = ctx.region[i];
  }
  ctx.grid.set(g); ctx.roomOf.set(ro); ctx.region.set(rg);
  for (const r of ctx.rooms) {
    const [ax, az] = map(r.x, r.z), [bx, bz] = map(r.x + r.w - 1, r.z + r.h - 1);
    r.x = Math.min(ax, bx); r.z = Math.min(az, bz);
    r.w = Math.abs(bx - ax) + 1; r.h = Math.abs(bz - az) + 1;
    r.cells = r.cells.map(([x, z]) => map(x, z));
  }
  return (p) => { const [gx, gz] = map(p.gx, p.gz); return { gx, gz }; };
}

// ---------------------------------------------------------------------------
// Main entry.

const MAX_ATTEMPTS = 8;

/** theme (optional): the colour theme to use instead of the default for this floor. */
/** dark (optional): true / false forces the floor dark or lit (dev panel); otherwise the run seed decides. */
export function generateFloor(runSeed, floorIndex, theme = null, dark = null) {
  // A layout is rejected (and re-rolled deterministically) if a hall ended up
  // on the only route to the door; the last attempts skip halls entirely.
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const f = buildFloor(runSeed, floorIndex, attempt, attempt < MAX_ATTEMPTS - 2, theme, dark);
    if (f) return f;
  }
  throw new Error(`generateFloor: no valid layout for seed ${runSeed} floor ${floorIndex}`);
}

function buildFloor(runSeed, floorIndex, attempt, allowHalls, themeIn, darkIn = null) {
  const seed = deriveSeed(runSeed, floorIndex);
  const rng = new Rng(attempt ? deriveSeed(seed, 100 + attempt) : seed);
  const N = SIZES[Math.min(floorIndex, SIZES.length - 1)];
  const ctx = makeCtx(N, rng, floorIndex);
  const isBoss = floorIndex === BOSS_FLOOR;
  const isSphinx = floorIndex === SPHINX_FLOOR;
  const theme = themeIn || THEMES[Math.min(floorIndex, THEMES.length - 1)];

  // --- 1. Rooms -----------------------------------------------------------
  let startRoom, sealedRoom;
  if (isBoss) {
    // Tomb chamber (9 wide x 11 deep) along the top edge; start along the bottom.
    const tx = oddIn(rng, 1, N - 2, 9);
    sealedRoom = addRoom(ctx, tx, 1, 9, 11, 'tomb');
    const sx = oddIn(rng, 1, N - 2, 5);
    startRoom = addRoom(ctx, sx, N - 4, 5, 3, 'start');
  } else {
    const corner = rng.int(0, 3);
    const sw = 5, sh = rng.pick([3, 5]);
    const left = (corner & 1) === 0, top = (corner & 2) === 0;
    const sx = left ? 1 + 2 * rng.int(0, 1) : N - 1 - sw - 2 * rng.int(0, 1);
    const sz = top ? 1 + 2 * rng.int(0, 1) : N - 1 - sh - 2 * rng.int(0, 1);
    startRoom = addRoom(ctx, sx, sz, sw, sh, 'start');
    // Stairs pocket: the best of several tries far from the start (straight-line).
    // (floor 4: a 7x7 court for the Sphinx, falling back to 5x5 if it won't fit)
    let best = null;
    for (let t = 0; t < (isSphinx ? 140 : 60); t++) {
      const big = isSphinx && t < 100;
      const w = big ? 7 : isSphinx ? 5 : rng.pick([3, 3, 5]), h = big ? 7 : isSphinx ? 5 : rng.pick([3, 5]);
      if (isSphinx && t === 100 && best) break;
      const x = oddIn(rng, 1, N - 2, w), z = oddIn(rng, 1, N - 2, h);
      if (x < 0 || z < 0 || !roomFits(ctx, x, z, w, h)) continue;
      const d = Math.hypot(x + w / 2 - (sx + sw / 2), z + h / 2 - (sz + sh / 2));
      if (!best || d > best.d) best = { x, z, w, h, d };
    }
    sealedRoom = addRoom(ctx, best.x, best.z, best.w, best.h, 'stairs');
  }
  // Grand halls first (they need the most space): 1-2 on floors 1-6, 0-1 on floor 7.
  const halls = [];
  if (allowHalls) {
    const want = isBoss ? rng.int(0, 1) : N >= 33 ? rng.int(1, 2) : rng.chance(0.3) ? 2 : 1;
    const maxHall = N >= 37 ? 13 : N >= 29 ? 11 : 9;
    for (let t = 0; t < 120 && halls.length < want; t++) {
      const w = oddSize(rng, 9, maxHall), h = oddSize(rng, 9, maxHall);
      const x = oddIn(rng, 1, N - 2, w), z = oddIn(rng, 1, N - 2, h);
      if (x < 0 || z < 0 || !roomFits(ctx, x, z, w, h)) continue;
      halls.push(addRoom(ctx, x, z, w, h, 'hall'));
    }
  }
  // Ordinary rooms.
  const roomTries = isBoss ? 40 : 220;
  const maxRooms = isBoss ? 3 : Math.round(4 + (N * N) / 140);
  const maxSide = N >= 33 ? 9 : 7;
  for (let t = 0; t < roomTries && ctx.rooms.length < maxRooms + 2 + halls.length; t++) {
    const w = oddSize(rng, 3, isBoss ? 5 : maxSide), h = oddSize(rng, 3, isBoss ? 5 : maxSide);
    if (w * h > 63 || Math.max(w, h) > 2.5 * Math.min(w, h)) continue;
    const x = oddIn(rng, 1, N - 2, w), z = oddIn(rng, 1, N - 2, h);
    if (x < 0 || z < 0 || !roomFits(ctx, x, z, w, h)) continue;
    let shape = 'rect';
    if (w >= 5 && h >= 5 && rng.chance(0.25)) shape = 'round';
    else if (w >= 7 && h >= 7 && rng.chance(0.35)) shape = 'cross';
    addRoom(ctx, x, z, w, h, 'normal', shape);
  }

  // --- 2. Maze and connections -------------------------------------------
  const regionCount = carveMaze(ctx, ctx.rooms.length);
  connectRegions(ctx, regionCount, sealedRoom.id);
  addLoops(ctx, Math.round((N * N) / (isBoss ? 70 : 55)));

  let start = { gx: startRoom.x + (startRoom.w >> 1), gz: startRoom.z + (startRoom.h >> 1) };

  // Door into the sealed room. On the boss floor it is in the middle of the
  // tomb's lower wall, facing the maze.
  let door;
  if (isBoss) {
    const gx = sealedRoom.x + 4, gz = sealedRoom.z + sealedRoom.h;
    // Carve from the door down to the maze.
    for (let z = gz + 1; z < N - 1; z++) {
      if (ctx.at(gx, z) === CELL.FLOOR) break;
      ctx.set(gx, z, CELL.FLOOR);
    }
    door = { gx, gz, ix: gx, iz: gz - 1, ox: gx, oz: gz + 1 };
  } else {
    // Join / trim everything first so the door's outer side is surely reachable.
    repairConnectivity(ctx, start, sealedRoom);
    door = placeDoor(ctx, sealedRoom, null) || forceDoor(ctx, sealedRoom);
  }
  ctx.set(door.gx, door.gz, CELL.DOOR);

  repairConnectivity(ctx, start, sealedRoom);
  pruneDeadEnds(ctx, isBoss ? 0.3 : 0.2, isBoss ? 4 : 8);
  repairConnectivity(ctx, start, sealedRoom); // pruning only removes cells, but keep the invariant explicit

  // Random orientation for the boss floor (the tomb ends up on any side).
  if (isBoss) {
    const tf = transformLayout(ctx, rng.chance(0.5), rng.chance(0.5), rng.chance(0.5));
    start = tf(start);
    const d = tf(door), di = tf({ gx: door.ix, gz: door.iz }), dout = tf({ gx: door.ox, gz: door.oz });
    door = { gx: d.gx, gz: d.gz, ix: di.gx, iz: di.gz, ox: dout.gx, oz: dout.gz };
  }

  // Drop rooms that were filled in by the connectivity repair.
  for (const r of ctx.rooms) r.cells = r.cells.filter(([x, z]) => ctx.at(x, z) !== CELL.WALL);

  // Halls must be intact, have 2+ doorways, and never be the only way to the door.
  for (const hall of halls) {
    if (hall.cells.length < hall.w * hall.h || !ensureHallOpenings(ctx, hall, sealedRoom, 2)) return null;
  }
  const hallIds = new Set(halls.map((r) => r.id));
  const inHall = (i) => hallIds.has(ctx.roomOf[i]);
  const noHallReach = reachMask(ctx, start.gx, start.gz, inHall);
  if (halls.length && !noHallReach[door.oz * N + door.ox]) return null;

  // --- 3. Special cells ---------------------------------------------------
  ctx.set(start.gx, start.gz, CELL.START);
  const inward = [door.ix - door.gx, door.iz - door.gz]; // direction from door into the sealed room

  let stairs, boss = null;
  if (isBoss) {
    // Boss at the far end of the tomb, opposite the door.
    const far = sealedRoom.h > sealedRoom.w ? sealedRoom.h : sealedRoom.w;
    boss = { gx: door.gx + inward[0] * (far - 1), gz: door.gz + inward[1] * (far - 1) };
    stairs = { gx: boss.gx, gz: boss.gz }; // no stairs on the last floor: mirrors the boss spawn, cell stays FLOOR
  } else {
    // Stairs: the room cell farthest from the door (BFS inside the pocket).
    const d = bfs(ctx, door.ix, door.iz, true);
    let bestD = -1;
    for (const [x, z] of sealedRoom.cells) if (d[z * N + x] > bestD) { bestD = d[z * N + x]; stairs = { gx: x, gz: z }; }
    ctx.set(stairs.gx, stairs.gz, CELL.STAIRS);
  }
  // The Sphinx lies in the middle of its court, between the door and the stairs.
  let sphinx = null;
  if (isSphinx) {
    const cx = sealedRoom.x + (sealedRoom.w - 1) / 2, cz = sealedRoom.z + (sealedRoom.h - 1) / 2;
    let bestD = Infinity;
    for (const [x, z] of sealedRoom.cells) {
      if (ctx.at(x, z) !== CELL.FLOOR || (x === door.ix && z === door.iz)) continue;
      const dd = Math.hypot(x - cx, z - cz);
      if (dd < bestD) { bestD = dd; sphinx = { gx: x, gz: z }; }
    }
    if (sphinx) sphinx.faceX = door.gx - sphinx.gx, sphinx.faceZ = door.gz - sphinx.gz; // looks toward the door
  }

  // Generated content collections.
  const spawns = [], traps = [], pickups = [], lights = [], props = [];
  const used = new Uint8Array(N * N); // cell already holds an entity / decor
  const mark = (x, z) => { used[z * N + x] = 1; };
  const isUsed = (x, z) => used[z * N + x] === 1;
  mark(start.gx, start.gz);
  mark(stairs.gx, stairs.gz);
  if (sphinx) for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (ctx.inb(sphinx.gx + dx, sphinx.gz + dz)) mark(sphinx.gx + dx, sphinx.gz + dz);
  for (const [dx, dz] of [[0, 0], ...DIRS]) {
    if (ctx.inb(door.ox + dx, door.oz + dz)) mark(door.ox + dx, door.oz + dz);
    if (ctx.inb(door.ix + dx, door.iz + dz)) mark(door.ix + dx, door.iz + dz);
  }
  const inSealed = (x, z) => ctx.roomOf[z * N + x] === sealedRoom.id;
  const roomAt = (x, z) => { const r = ctx.roomOf[z * N + x]; return r >= 0 && ctx.at(x, z) !== CELL.WALL ? ctx.rooms[r] : null; };
  const nearStart = (x, z, r = SAFE_RADIUS) => Math.hypot(x - start.gx, z - start.gz) < r;

  // --- 4. Pillars (WALL cells inside large rooms / the tomb) ---------------
  const solidProp = new Set(); // cell index of WALL cells occupied by a prop (pillars, statues...)
  const isPillarCell = (x, z) => solidProp.has(z * N + x);
  const pillarAt = (x, z) => {
    ctx.set(x, z, CELL.WALL);
    mark(x, z);
    solidProp.add(z * N + x);
    props.push({ type: 'pillar', x: centre(x), z: centre(z), rot: 0 });
  };
  // A cell next to a doorway would block traffic visually; avoid those.
  const nearOpening = (x, z, room) => {
    for (const [dx, dz] of DIRS) {
      const nx = x + dx, nz = z + dz;
      if (ctx.walk(nx, nz) && ctx.roomOf[nz * N + nx] !== room.id) return true;
      if (ctx.at(nx, nz) === CELL.DOOR) return true;
    }
    return false;
  };
  const allFloorAround = (x, z, room) => {
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      if (ctx.at(x + dx, z + dz) !== CELL.FLOOR || ctx.roomOf[(z + dz) * N + x + dx] !== room.id) return false;
    }
    return true;
  };
  if (isBoss) {
    // Two rows of pillars running from the door toward the boss.
    const side = [-inward[1], inward[0]]; // perpendicular to the door axis
    for (let k = 2; k <= 8; k += 2) {
      for (const s of [-2, 2]) {
        const x = door.gx + inward[0] * k + side[0] * s, z = door.gz + inward[1] * k + side[1] * s;
        pillarAt(x, z);
      }
    }
  }
  for (const room of ctx.rooms) {
    if (room.kind !== 'normal' || room.w < 5 || room.h < 5 || room.w * room.h < 35 || room.shape === 'cross') continue;
    const spots = [[room.x + 1, room.z + 1], [room.x + room.w - 2, room.z + 1], [room.x + 1, room.z + room.h - 2], [room.x + room.w - 2, room.z + room.h - 2]];
    if (room.w >= 9) spots.push([room.x + (room.w >> 1), room.z + 1], [room.x + (room.w >> 1), room.z + room.h - 2]);
    for (const [x, z] of spots) if (allFloorAround(x, z, room)) pillarAt(x, z);
  }

  // --- 4b. Grand halls --------------------------------------------------------
  let lastTemplate = null;
  for (const hall of halls) lastTemplate = furnishHall(hall, lastTemplate);

  /**
   * Furnish one hall from a layout template. Templates are written in a local
   * frame: u runs across the hall (0..W-1), v runs from the front (0) to the
   * back wall (D-1). The back is the side with the fewest doorways, so the
   * centrepiece faces the way players usually come in.
   */
  function furnishHall(room, avoid) {
    // Back side = fewest openings (random tie-break).
    const counts = new Map([['0,1', 0], ['0,-1', 0], ['1,0', 0], ['-1,0', 0]]);
    for (const [x, z] of roomOpenings(ctx, room)) {
      const k = z >= room.z + room.h ? '0,1' : z < room.z ? '0,-1' : x >= room.x + room.w ? '1,0' : '-1,0';
      counts.set(k, counts.get(k) + 1);
    }
    const sides = rng.shuffle([...counts.keys()]).sort((a, b) => counts.get(a) - counts.get(b));
    const [bx, bz] = sides[0].split(',').map(Number);
    const along = bz !== 0; // back wall is a z side
    const W = along ? room.w : room.h, D = along ? room.h : room.w;
    const toGrid = (u, v) => {
      if (bz === 1) return [room.x + u, room.z + v];
      if (bz === -1) return [room.x + u, room.z + D - 1 - v];
      if (bx === 1) return [room.x + v, room.z + u];
      return [room.x + D - 1 - v, room.z + u];
    };
    const dirG = (du, dv) => (bz === 1 ? [du, dv] : bz === -1 ? [du, -dv] : bx === 1 ? [dv, du] : [-dv, du]);
    const face = (du, dv) => { const [dx, dz] = dirG(du, dv); return yawFor(dx, dz); };
    const cu = (W - 1) >> 1, cv = (D - 1) >> 1;
    const hcx = centre(room.x) + (room.w - 1), hcz = centre(room.z) + (room.h - 1); // hall centre, world units
    const faceCentre = (x, z) => Math.atan2(hcx - x, hcz - z);
    /** Inward normal for a cell on the hall's edge ring (or null). */
    const inwardOf = (u, v) => (u === 0 ? [1, 0] : u === W - 1 ? [-1, 0] : v === D - 1 ? [0, -1] : v === 0 ? [0, 1] : null);

    const free = (gx, gz) => ctx.roomOf[gz * N + gx] === room.id && ctx.at(gx, gz) === CELL.FLOOR && !isUsed(gx, gz) && !nearOpening(gx, gz, room);
    // The hall's walkable cells must stay one connected piece (doorway cells are never blocked).
    const hallConnected = () => {
      const cells = room.cells.filter(([x, z]) => ctx.walk(x, z));
      if (!cells.length) return false;
      const seen = new Set([cells[0][1] * N + cells[0][0]]), q = [cells[0]];
      while (q.length) {
        const [x, z] = q.pop();
        for (const [dx, dz] of DIRS) {
          const nx = x + dx, nz = z + dz, k = nz * N + nx;
          if (seen.has(k) || ctx.roomOf[k] !== room.id || !ctx.walk(nx, nz)) continue;
          seen.add(k); q.push([nx, nz]);
        }
      }
      return seen.size === cells.length;
    };
    /** Place a blocking prop over local cells; rot is a yaw or 'centre'. */
    const block = (type, uvs, rot) => {
      const cells = uvs.map(([u, v]) => (u < 0 || v < 0 || u >= W || v >= D ? null : toGrid(u, v)));
      if (cells.some((c) => !c || !free(c[0], c[1]))) return false;
      for (const [x, z] of cells) ctx.set(x, z, CELL.WALL);
      if (!hallConnected()) { for (const [x, z] of cells) ctx.set(x, z, CELL.FLOOR); return false; }
      let px = 0, pz = 0;
      for (const [x, z] of cells) { mark(x, z); solidProp.add(z * N + x); px += centre(x) / cells.length; pz += centre(z) / cells.length; }
      props.push({ type, x: px, z: pz, rot: rot === 'centre' ? faceCentre(px, pz) : rot });
      return true;
    };
    /** Soft light hovering in front of a relic (lights must sit on walkable cells). */
    const glow = (u, v, du, dv, color = [1.0, 0.72, 0.32]) => {
      const fu = u + du, fv = v + dv;
      if (fu < 0 || fv < 0 || fu >= W || fv >= D) return;
      const [x, z] = toGrid(fu, fv);
      if (!ctx.walk(x, z)) return;
      const [dx, dz] = dirG(-du, -dv);
      lights.push({ x: centre(x) + dx * 0.5, y: 1.3, z: centre(z) + dz * 0.5, color, intensity: 1.8, range: 4.5, kind: 'glow' });
    };
    const brazierAt = (u, v) => {
      if (u < 0 || v < 0 || u >= W || v >= D) return false;
      const [x, z] = toGrid(u, v);
      if (!free(x, z)) return false;
      lights.push({ x: centre(x), y: 1.2, z: centre(z), color: theme.torch.slice(), intensity: rng.range(2.8, 3.6), range: rng.range(7.5, 9), kind: 'brazier' });
      props.push({ type: 'brazier', x: centre(x), z: centre(z), rot: 0 });
      mark(x, z);
      return true;
    };
    /** Edge-ring cells (against the hall walls), shuffled. */
    const edgeCells = () => {
      const out = [];
      for (let v = 0; v < D; v++) for (let u = 0; u < W; u++) if (inwardOf(u, v)) out.push([u, v]);
      return rng.shuffle(out);
    };
    /** Relics against the walls, facing into the hall. */
    const alongWalls = (type, n, rear = false) => {
      let placed = 0;
      for (const [u, v] of edgeCells()) {
        if (placed >= n) break;
        if (rear && v < cv) continue;
        const [iu, iv] = inwardOf(u, v);
        if (block(type, [[u, v]], face(iu, iv))) placed++;
      }
      return placed;
    };

    const templates = ['avenue', 'sphinx', 'treasury', 'boat'].filter((t) => t !== avoid);
    const tpl = rng.pick(templates);
    const lit = [];
    let mummies = 0, treasure = 0;
    const f = floorIndex;

    if (tpl === 'avenue') {
      // Anubis guardians flank a central aisle leading to a colossal seated king.
      block('seatedKing', [[cu, D - 1]], face(0, -1));
      for (let v = 2; v <= D - 3; v += 2) {
        block('anubis', [[cu - 2, v]], face(1, 0));
        block('anubis', [[cu + 2, v]], face(-1, 0));
      }
      if (block('altar', [[cu, D - 3]], face(0, -1))) glow(cu, D - 3, 0, -1);
      lit.push([cu - 1, D - 1], [cu + 1, D - 1], [cu - 1, 1], [cu + 1, 1]);
      if (W >= 11) for (const v of [3, D - 4]) { block('obelisk', [[0, v]], 0); block('obelisk', [[W - 1, v]], 0); }
      alongWalls('goldPile', rng.int(0, 2), true);
      mummies = rng.chance(0.5) ? 1 : 0; treasure = rng.int(0, 2);
    } else if (tpl === 'sphinx') {
      // Sphinx court: two sphinxes face each other across the hall, obelisks at the corners.
      block('sphinx', [[0, cv], [1, cv]], face(1, 0));
      block('sphinx', [[W - 1, cv], [W - 2, cv]], face(-1, 0));
      for (const [u, v] of [[2, 1], [W - 3, 1], [2, D - 2], [W - 3, D - 2]]) block('obelisk', [[u, v]], 0);
      if (block('ankhPedestal', [[cu, cv]], face(0, -1))) glow(cu, cv, 0, -1, theme.accent.map((c) => c * 0.9 + 0.1));
      if (rng.chance(0.5)) block('seatedKing', [[cu, D - 1]], face(0, -1));
      else if (block('altar', [[cu, D - 1]], face(0, -1))) glow(cu, D - 1, 0, -1);
      lit.push([cu - 2, cv], [cu + 2, cv], [cu - 1, D - 1], [cu + 1, D - 1]);
      alongWalls('canopicSet', rng.int(0, 2), true);
      mummies = rng.chance(0.5) ? 1 : 0; treasure = rng.int(1, 2);
    } else if (tpl === 'treasury') {
      // Treasury: gold heaped along the walls, an altar at the back, guardians in the rear corners.
      if (block('altar', [[cu, D - 1]], face(0, -1))) glow(cu, D - 1, 0, -1);
      block('anubis', [[0, D - 1]], 'centre');
      block('anubis', [[W - 1, D - 1]], 'centre');
      if (W >= 11 && D >= 11) for (const [u, v] of [[2, 2], [W - 3, 2], [2, D - 3], [W - 3, D - 3]]) block('pillar', [[u, v]], 0);
      alongWalls('goldPile', rng.int(3, 5));
      alongWalls('canopicSet', 2);
      alongWalls('scrollTable', rng.int(1, 2));
      if (block('ankhPedestal', [[cu, cv]], face(0, -1))) glow(cu, cv, 0, -1, theme.accent.map((c) => c * 0.9 + 0.1));
      lit.push([cu - 1, D - 1], [cu + 1, D - 1], [1, 1], [W - 2, 1]);
      mummies = f >= 4 ? 2 : f >= 2 ? rng.int(1, 2) : 1; treasure = rng.int(3, 5);
    } else {
      // Boat chamber: the king's funerary barque on its stand, watched by four jackals.
      block('boat', [[cu, cv], [cu, cv + 1]], face(0, -1));
      for (const [u, v] of [[1, 1], [W - 2, 1], [1, D - 2], [W - 2, D - 2]]) block('anubis', [[u, v]], 'centre');
      if (block('canopicSet', [[cu - 2, cv]], face(1, 0))) glow(cu - 2, cv, 0, -1);
      block('canopicSet', [[cu + 2, cv + 1]], face(-1, 0));
      if (rng.chance(0.4)) block('seatedKing', [[cu, D - 1]], face(0, -1));
      else block('goldPile', [[cu, D - 1]], face(0, -1));
      block('scrollTable', [[0, cv]], face(1, 0));
      lit.push([cu - 1, cv - 2], [cu + 1, cv + 3], [cu - 1, D - 1], [cu + 1, 0]);
      mummies = f >= 3 ? 2 : 1; treasure = rng.int(2, 3);
    }
    // Some extra old furniture for variety.
    for (let i = rng.int(0, 2); i > 0; i--) {
      const [u, v] = rng.pick(edgeCells());
      const [x, z] = toGrid(u, v);
      if (!free(x, z)) continue;
      const [iu, iv] = inwardOf(u, v), [ix, iz] = dirG(-iu, -iv);
      props.push({ type: 'urn', x: centre(x) + ix * 0.5 + rng.range(-0.25, 0.25), z: centre(z) + iz * 0.5 + rng.range(-0.25, 0.25), rot: rng.range(0, 6.28) });
    }

    // 2-4 braziers: template spots first, then anything along the walls.
    let nB = 0;
    const wantB = rng.int(2, room.cells.length > 120 ? 4 : 3);
    for (const [u, v] of lit) if (nB < wantB && brazierAt(u, v)) nB++;
    for (const [u, v] of edgeCells()) if (nB < Math.max(2, wantB) && brazierAt(u, v)) nB++;

    // Sleeping mummies in sarcophagi and loose treasure on the open floor.
    const interior = rng.shuffle(room.cells.filter(([x, z]) => free(x, z) && !nearStart(x, z)));
    for (let i = 0; i < mummies && interior.length; i++) {
      const [x, z] = interior.pop();
      props.push({ type: 'sarcophagus', x: centre(x), z: centre(z), rot: along ? 0 : Math.PI / 2 });
      spawns.push({ type: 'mummy', gx: x, gz: z, element: null, sleeping: true });
      mark(x, z);
    }
    for (let i = 0; i < treasure && interior.length; i++) {
      const [x, z] = interior.pop();
      if (isUsed(x, z)) continue;
      pickups.push({ type: 'treasure', gx: x, gz: z });
      mark(x, z);
    }
    return tpl;
  }

  // --- 5. Distances, key and room roles ------------------------------------
  const distStart = bfs(ctx, start.gx, start.gz, true);
  const distDoor = bfs(ctx, door.ox, door.oz, true);
  const reachable = (x, z) => distStart[z * N + x] >= 0;

  // Key: room cell that is far from the start AND far from the door approach,
  // so the player explores a different branch before coming back.
  let key = null, keyRoom = null, bestScore = -1;
  const candidateRooms = ctx.rooms.filter((r) => r.kind === 'normal' && r.cells.length);
  for (const room of candidateRooms) {
    for (const [x, z] of room.cells) {
      if (ctx.at(x, z) !== CELL.FLOOR || !reachable(x, z) || !noHallReach[z * N + x] || isUsed(x, z)) continue;
      const s = distStart[z * N + x] + 0.7 * Math.max(0, distDoor[z * N + x]) + rng.next() * 3;
      if (s > bestScore) { bestScore = s; key = { gx: x, gz: z }; keyRoom = room; }
    }
  }
  if (!key) {
    // Fallback: farthest reachable corridor cell.
    for (let i = 0; i < N * N; i++) {
      const x = i % N, z = (i / N) | 0;
      if (ctx.grid[i] === CELL.FLOOR && distStart[i] >= 0 && noHallReach[i] && !isUsed(x, z) && !inSealed(x, z)) {
        const s = distStart[i] + 0.7 * Math.max(0, distDoor[i]);
        if (s > bestScore) { bestScore = s; key = { gx: x, gz: z }; }
      }
    }
  }
  if (keyRoom) {
    keyRoom.kind = 'key';
    // Move the key to the middle-most free cell of its room for readability.
    let bd = 1e9;
    const cx = keyRoom.x + (keyRoom.w - 1) / 2, cz = keyRoom.z + (keyRoom.h - 1) / 2;
    for (const [x, z] of keyRoom.cells) {
      if (ctx.at(x, z) !== CELL.FLOOR || isUsed(x, z)) continue;
      const d = Math.hypot(x - cx, z - cz);
      if (d < bd) { bd = d; key = { gx: x, gz: z }; }
    }
  }
  mark(key.gx, key.gz);
  lights.push({ x: centre(key.gx), y: 0.8, z: centre(key.gz), color: theme.accent.slice(), intensity: 2.2, range: 5, kind: 'glow' });

  // Remaining normal rooms: a few treasure rooms and shrines.
  const others = rng.shuffle(ctx.rooms.filter((r) => r.kind === 'normal' && r.cells.length > 4));
  const nTreasure = Math.min(others.length, isBoss ? 0 : rng.int(1, 2));
  for (let i = 0; i < nTreasure; i++) others[i].kind = 'treasure';
  const shrines = others.slice(nTreasure).filter((r) => r.w >= 5 && r.h >= 5);
  if (shrines.length) shrines[0].kind = 'shrine';

  // --- 6. Room furniture ---------------------------------------------------
  // Cells inside a room next to its wall (good for statues, urns, braziers).
  const wallSide = (x, z) => {
    for (const [dx, dz] of DIRS) if (ctx.at(x + dx, z + dz) === CELL.WALL && !isPillarCell(x + dx, z + dz)) return [dx, dz];
    return null;
  };
  const freeRoomCells = (room, wallOnly) => room.cells.filter(([x, z]) =>
    ctx.at(x, z) === CELL.FLOOR && !isUsed(x, z) && !nearOpening(x, z, room) && (!wallOnly || wallSide(x, z)));

  const addBrazier = (x, z) => {
    lights.push({ x: centre(x), y: 1.2, z: centre(z), color: theme.torch.slice(), intensity: rng.range(2.6, 3.6), range: rng.range(7, 9), kind: 'brazier' });
    props.push({ type: 'brazier', x: centre(x), z: centre(z), rot: 0 });
    mark(x, z);
  };
  const addFacing = (type, x, z) => {
    const ws = wallSide(x, z) || [0, -1];
    props.push({ type, x: centre(x) + ws[0] * 0.35, z: centre(z) + ws[1] * 0.35, rot: yawFor(-ws[0], -ws[1]) });
    mark(x, z);
  };

  for (const room of ctx.rooms) {
    if (!room.cells.length || room.kind === 'hall') continue; // halls were furnished in 4b
    const isTomb = room.kind === 'tomb';
    // Braziers: most rooms get one or two, the tomb gets four.
    if (isTomb) {
      const side = [-inward[1], inward[0]];
      for (const k of [1, 9]) for (const s of [-4, 4]) {
        const x = door.gx + inward[0] * k + side[0] * s, z = door.gz + inward[1] * k + side[1] * s;
        if (ctx.at(x, z) === CELL.FLOOR && !isUsed(x, z)) addBrazier(x, z);
      }
      // Pharaoh's sarcophagus behind the boss, statues flanking it.
      const bx = boss.gx + inward[0], bz = boss.gz + inward[1];
      const sarc = ctx.at(bx, bz) === CELL.FLOOR ? [bx, bz] : [boss.gx, boss.gz];
      props.push({ type: 'sarcophagus', x: centre(sarc[0]), z: centre(sarc[1]), rot: yawFor(-inward[0], -inward[1]) });
      for (const s of [-2, 2]) {
        const x = sarc[0] + side[0] * s, z = sarc[1] + side[1] * s;
        if (ctx.at(x, z) === CELL.FLOOR) { props.push({ type: 'statue', x: centre(x), z: centre(z), rot: yawFor(-inward[0], -inward[1]) }); mark(x, z); }
      }
      for (const s of [-3, 3]) {
        const x = door.gx + inward[0] * 5 + side[0] * s, z = door.gz + inward[1] * 5 + side[1] * s;
        if (ctx.at(x, z) === CELL.FLOOR && !isUsed(x, z)) { props.push({ type: 'obelisk', x: centre(x), z: centre(z), rot: 0 }); mark(x, z); }
      }
      mark(boss.gx, boss.gz);
      mark(sarc[0], sarc[1]);
      continue;
    }
    const wallCells = rng.shuffle(freeRoomCells(room, true));
    const nBraziers = room.kind === 'start' || room.kind === 'stairs' ? 1 : room.cells.length > 30 ? 2 : rng.chance(0.8) ? 1 : 0;
    for (let i = 0; i < nBraziers && wallCells.length; i++) {
      const [x, z] = wallCells.pop();
      addBrazier(x, z);
    }
    if (room.kind === 'shrine') {
      // Obelisks flanking the centre, a statue at the back wall.
      const cx = room.x + (room.w >> 1), cz = room.z + (room.h >> 1);
      const pairs = room.w >= room.h ? [[cx - 1, cz], [cx + 1, cz]] : [[cx, cz - 1], [cx, cz + 1]];
      for (const [x, z] of pairs) if (ctx.at(x, z) === CELL.FLOOR && !isUsed(x, z)) { props.push({ type: 'obelisk', x: centre(x), z: centre(z), rot: 0 }); mark(x, z); }
    }
    if (room.kind !== 'start' && room.kind !== 'stairs') {
      const nStatues = room.kind === 'shrine' ? 2 : rng.chance(0.4) ? 1 : 0;
      for (let i = 0; i < nStatues && wallCells.length; i++) { const [x, z] = wallCells.pop(); if (!isUsed(x, z)) addFacing('statue', x, z); }
      const nUrns = rng.int(0, room.kind === 'treasure' ? 4 : 2);
      for (let i = 0; i < nUrns && wallCells.length; i++) {
        const [x, z] = wallCells.pop();
        if (isUsed(x, z)) continue;
        const ws = wallSide(x, z) || [0, 0];
        props.push({ type: 'urn', x: centre(x) + ws[0] * 0.5 + rng.range(-0.3, 0.3), z: centre(z) + ws[1] * 0.5 + rng.range(-0.3, 0.3), rot: rng.range(0, 6.28) });
        // Urns are small: leave the cell free for pickups.
      }
    }
  }

  // --- 7. Spawns -----------------------------------------------------------
  const spawnOk = (x, z) => ctx.at(x, z) === CELL.FLOOR && !isUsed(x, z) && reachable(x, z) && !inSealed(x, z) && !nearStart(x, z);
  const allCells = [];
  for (let z = 1; z < N - 1; z++) for (let x = 1; x < N - 1; x++) if (ctx.at(x, z) === CELL.FLOOR) allCells.push([x, z]);
  const pickCell = (pred) => {
    for (let t = 0; t < 400; t++) { const [x, z] = rng.pick(allCells); if (pred(x, z)) return [x, z]; }
    const list = allCells.filter(([x, z]) => pred(x, z));
    return list.length ? rng.pick(list) : null;
  };
  /** n cells around a seed cell (BFS, max 3 steps), for groups. */
  const cluster = (sx, sz, n) => {
    const out = [[sx, sz]], seen = new Set([sx + sz * N]), q = [[sx, sz, 0]];
    while (q.length && out.length < n) {
      const [x, z, d] = q.shift();
      if (d >= 3) continue;
      for (const [dx, dz] of rng.shuffle(DIRS.slice())) {
        const nx = x + dx, nz = z + dz, k = nx + nz * N;
        if (seen.has(k) || !spawnOk(nx, nz)) continue;
        seen.add(k);
        out.push([nx, nz]);
        q.push([nx, nz, d + 1]);
        if (out.length >= n) break;
      }
    }
    return out;
  };
  const f = floorIndex;
  // Smaller (higher) floors get fewer things in total but a higher density.
  const scale = (N / 41) * (isBoss ? 0.75 : 1);
  const scaled = (n) => Math.max(1, Math.round(n * scale));
  const inRoom = (x, z) => !!roomAt(x, z);

  // Mummies: some asleep in sarcophagi in rooms.
  const nMummies = scaled(3 + f * 1.3);
  for (let i = 0; i < nMummies; i++) {
    const sleeping = rng.chance(0.45);
    if (sleeping) {
      const c = pickCell((x, z) => spawnOk(x, z) && inRoom(x, z) && !nearOpening(x, z, roomAt(x, z)) && roomAt(x, z).kind !== 'start');
      if (!c) continue;
      const [x, z] = c;
      const room = roomAt(x, z);
      // Lie along the room's long axis.
      const rot = room.w >= room.h ? Math.PI / 2 : 0;
      props.push({ type: 'sarcophagus', x: centre(x), z: centre(z), rot });
      spawns.push({ type: 'mummy', gx: x, gz: z, element: null, sleeping: true });
      mark(x, z);
    } else {
      const c = pickCell(spawnOk);
      if (!c) continue;
      spawns.push({ type: 'mummy', gx: c[0], gz: c[1], element: null, sleeping: false });
      mark(c[0], c[1]);
    }
  }
  // Bats in flocks (floor 3 is the bat roost).
  const batGroups = scaled(f === 2 ? 7 : 2 + (f >> 1));
  for (let g = 0; g < batGroups; g++) {
    const c = pickCell(spawnOk);
    if (!c) break;
    for (const [x, z] of cluster(c[0], c[1], rng.int(2, f === 2 ? 5 : 4))) { spawns.push({ type: 'bat', gx: x, gz: z, element: null, sleeping: false }); mark(x, z); }
  }
  // Scarab swarms, preferring corridors.
  const scarabGroups = scaled(1 + ((f + 1) >> 1));
  for (let g = 0; g < scarabGroups; g++) {
    const c = pickCell((x, z) => spawnOk(x, z) && !inRoom(x, z)) || pickCell(spawnOk);
    if (!c) break;
    const n = rng.int(4, 8);
    const cells = cluster(c[0], c[1], Math.ceil(n / 2));
    // Swarms are dense: two bugs may share a cell.
    for (let k = 0; k < n; k++) { const [x, z] = cells[k % cells.length]; spawns.push({ type: 'scarab', gx: x, gz: z, element: null, sleeping: false }); }
    for (const [x, z] of cells) mark(x, z);
  }
  // Cobras, coiled anywhere, a few more on each floor.
  const nCobras = scaled(1 + f * 0.8);
  for (let i = 0; i < nCobras; i++) {
    const c = pickCell(spawnOk);
    if (!c) break;
    spawns.push({ type: 'cobra', gx: c[0], gz: c[1], element: null, sleeping: false });
    mark(c[0], c[1]);
  }
  // Guardian statues from floor 2 up: temple hounds and sacred cats sitting in
  // rooms; they wake when you come close.
  if (f >= 1) {
    const nStatues = scaled(1 + f * 0.7);
    for (let i = 0; i < nStatues; i++) {
      const c = pickCell((x, z) => spawnOk(x, z) && inRoom(x, z) && roomAt(x, z).kind !== 'start' && !nearOpening(x, z, roomAt(x, z)));
      if (!c) break;
      spawns.push({ type: rng.chance(0.5) ? 'dog' : 'cat', gx: c[0], gz: c[1], element: null, sleeping: false }); // always start as statues
      mark(c[0], c[1]);
    }
  }
  // Elemental spirits from floor 2 up.
  if (f >= 1) {
    const weights = f === 3 ? [['water', 6], ['fire', 1], ['sand', 1]]
      : f === 4 ? [['fire', 6], ['water', 1], ['sand', 1]]
      : [['fire', 2], ['water', 2], ['sand', f >= 2 ? 1 + (f >= 5 ? 1.5 : 0) : 0], ['storm', f >= 5 ? 2.5 : f >= 3 ? 0.6 : 0]];
    const nSpirits = scaled(1 + f * 1.2);
    for (let i = 0; i < nSpirits; i++) {
      const c = pickCell(spawnOk);
      if (!c) break;
      spawns.push({ type: 'spirit', gx: c[0], gz: c[1], element: rng.weighted(weights), sleeping: false });
      mark(c[0], c[1]);
    }
  }

  // --- 8. Traps -------------------------------------------------------------
  const shooterUsed = new Set();
  const plateCells = [];
  const nPlates = scaled(2 + f * 1.6);
  const corridorStraight = (x, z) => {
    if (ctx.at(x, z) !== CELL.FLOOR || inRoom(x, z)) return null;
    const ew = ctx.walk(x - 1, z) && ctx.walk(x + 1, z) && ctx.at(x, z - 1) === CELL.WALL && ctx.at(x, z + 1) === CELL.WALL;
    const ns = ctx.walk(x, z - 1) && ctx.walk(x, z + 1) && ctx.at(x - 1, z) === CELL.WALL && ctx.at(x + 1, z) === CELL.WALL;
    if (ew) return [1, 0];
    if (ns) return [0, 1];
    return null;
  };
  // Interior wall cells only, so the slit is always on a visible face.
  const shooterOk = (x, z) => x > 0 && z > 0 && x < N - 1 && z < N - 1 && ctx.at(x, z) === CELL.WALL && !shooterUsed.has(x + z * N) && !isPillarCell(x, z);
  for (let i = 0, tries = 0; i < nPlates && tries < 300; tries++) {
    const c = pickCell((x, z) => spawnOk(x, z) && corridorStraight(x, z) && !nearStart(x, z, SAFE_RADIUS - 1) && plateCells.every(([px, pz]) => Math.abs(px - x) + Math.abs(pz - z) > 3));
    if (!c) break;
    const [x, z] = c, axis = corridorStraight(x, z);
    const side = [axis[1], axis[0]]; // perpendicular
    const s = rng.sign();
    const shooters = [];
    // Primary shooter beside the plate, aiming across the corridor.
    const ax = x + side[0] * s, az = z + side[1] * s;
    if (shooterOk(ax, az)) shooters.push({ gx: ax, gz: az, dx: -side[0] * s, dz: -side[1] * s });
    // Sometimes a second one on the other wall, one step along the corridor.
    if (f >= 1 && rng.chance(0.5)) {
      const o = rng.sign();
      const cx = x + axis[0] * o, cz = z + axis[1] * o;
      const bx = cx - side[0] * s, bz = cz - side[1] * s;
      if (ctx.walk(cx, cz) && shooterOk(bx, bz)) shooters.push({ gx: bx, gz: bz, dx: side[0] * s, dz: side[1] * s });
    }
    if (!shooters.length) continue;
    for (const sh of shooters) shooterUsed.add(sh.gx + sh.gz * N);
    traps.push({ type: 'plate', gx: x, gz: z, shooters });
    plateCells.push([x, z]);
    mark(x, z);
    i++;
  }
  // Spike pits from floor 2 up (PIT cells: walkable, sunken; spikes cycle).
  if (f >= 1) {
    const nSpikes = scaled(1 + f * 1.2);
    const nearSpecial = (x, z) => Math.abs(x - key.gx) + Math.abs(z - key.gz) <= 1 || Math.abs(x - door.gx) + Math.abs(z - door.gz) <= 2;
    for (let i = 0; i < nSpikes; i++) {
      const c = pickCell((x, z) => spawnOk(x, z) && !nearSpecial(x, z));
      if (!c) break;
      ctx.set(c[0], c[1], CELL.PIT);
      traps.push({ type: 'spikes', gx: c[0], gz: c[1] });
      mark(c[0], c[1]);
    }
  }

  // --- 9. Pickups -----------------------------------------------------------
  const pickupOk = (x, z) => ctx.at(x, z) === CELL.FLOOR && !isUsed(x, z) && reachable(x, z) && !inSealed(x, z);
  const deadEnd = (x, z) => !inRoom(x, z) && DIRS.reduce((n, [dx, dz]) => n + (ctx.walk(x + dx, z + dz) ? 1 : 0), 0) === 1;
  const addPickup = (type, pred) => {
    const c = pickCell(pred);
    if (!c) return;
    pickups.push({ type, gx: c[0], gz: c[1] });
    mark(c[0], c[1]);
  };
  const nJars = 2 + rng.int(0, 1) + (isBoss ? 1 : 0);
  for (let i = 0; i < nJars; i++) addPickup('jar', (x, z) => pickupOk(x, z) && (inRoom(x, z) || rng.chance(0.3)));
  const nOil = 2 + (f >> 1) + rng.int(0, 1);
  for (let i = 0; i < nOil; i++) addPickup('oil', (x, z) => pickupOk(x, z) && !nearStart(x, z, 4));
  const nTreasureLoose = 3 + f;
  for (let i = 0; i < nTreasureLoose; i++) addPickup('treasure', (x, z) => pickupOk(x, z) && (deadEnd(x, z) || rng.chance(0.25)));
  for (const room of ctx.rooms) {
    if (room.kind !== 'treasure') continue;
    const cells = rng.shuffle(room.cells.filter(([x, z]) => pickupOk(x, z)));
    const n = Math.min(cells.length, rng.int(3, 5));
    for (let i = 0; i < n; i++) { pickups.push({ type: 'treasure', gx: cells[i][0], gz: cells[i][1] }); mark(cells[i][0], cells[i][1]); }
  }
  // A little reward next to the stairs.
  {
    const near = sealedRoom.cells.filter(([x, z]) => ctx.at(x, z) === CELL.FLOOR && !isUsed(x, z));
    if (!isBoss && near.length) { const [x, z] = rng.pick(near); pickups.push({ type: 'treasure', gx: x, gz: z }); mark(x, z); }
  }

  // --- 10. Corridor sconces and rubble --------------------------------------
  const sconces = [];
  const corridorCells = rng.shuffle(allCells.filter(([x, z]) => ctx.walk(x, z) && !inRoom(x, z)));
  const minGap = rng.range(5, 6.5);
  for (const [x, z] of corridorCells) {
    if (sconces.some(([sx, sz]) => Math.hypot(sx - x, sz - z) < minGap)) continue;
    // Wall to hang it on; not a shooter or the door, not on the map border.
    const walls = DIRS.filter(([dx, dz]) => {
      const wx = x + dx, wz = z + dz;
      return wx > 0 && wz > 0 && wx < N - 1 && wz < N - 1 && ctx.at(wx, wz) === CELL.WALL && !shooterUsed.has(wx + wz * N) && !isPillarCell(wx, wz);
    });
    if (!walls.length) continue;
    const [dx, dz] = rng.pick(walls);
    sconces.push([x, z]);
    lights.push({ x: centre(x) + dx * 0.72, y: 2.2, z: centre(z) + dz * 0.72, color: theme.torch.slice(), intensity: rng.range(2, 2.8), range: rng.range(6, 7.5), kind: 'torch' });
    // Sconce body sits flush on the wall face, facing into the corridor.
    props.push({ type: 'sconce', x: centre(x) + dx * 0.97, z: centre(z) + dz * 0.97, rot: yawFor(-dx, -dz) });
  }
  const nRubble = Math.round(allCells.length / 45);
  for (let i = 0; i < nRubble; i++) {
    const c = pickCell((x, z) => ctx.at(x, z) === CELL.FLOOR && !isUsed(x, z) && wallSide(x, z));
    if (!c) break;
    const ws = wallSide(c[0], c[1]);
    props.push({ type: 'rubble', x: centre(c[0]) + ws[0] * 0.55, z: centre(c[1]) + ws[1] * 0.55, rot: rng.range(0, 6.28) });
  }

  // --- 11. Breakable pots (dynamic; gameplay draws and breaks them) ---------
  // Clusters of 2-4 against room walls and in corridor dead ends. Positions
  // keep 0.6 from any solid cell, 0.9 from each other and clear of props.
  const pots = [];
  const POT_WALL = 0.6, POT_GAP = 0.9, POT_PROP = 0.75;
  const solidAt = (x, z) => { const c = ctx.at(x, z); return c === CELL.WALL || c === CELL.DOOR; };
  const potCellOk = (gx, gz) => ctx.at(gx, gz) === CELL.FLOOR && !isUsed(gx, gz) && !inSealed(gx, gz) && reachable(gx, gz);
  const potOk = (px, pz) => {
    const gx = Math.floor(px / TILE), gz = Math.floor(pz / TILE);
    if (!potCellOk(gx, gz)) return false;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      if (!solidAt(gx + dx, gz + dz)) continue;
      const bx = (gx + dx) * TILE, bz = (gz + dz) * TILE;
      const qx = Math.max(bx, Math.min(px, bx + TILE)), qz = Math.max(bz, Math.min(pz, bz + TILE));
      if (Math.hypot(px - qx, pz - qz) < POT_WALL) return false;
    }
    if (pots.some((p) => Math.hypot(p.x - px, p.z - pz) < POT_GAP)) return false;
    return !props.some((p) => p.type !== 'sconce' && Math.hypot(p.x - px, p.z - pz) < POT_PROP);
  };
  {
    const t = (N * N - 21 * 21) / (41 * 41 - 21 * 21);
    const wantPots = Math.max(8, Math.min(18, Math.round(8 + 10 * t) + rng.int(-1, 1)));
    // Seeds: [x, z, wall direction, neighbour cells that may share the cluster].
    const seeds = [];
    for (const room of ctx.rooms) {
      if (inSealed(room.x, room.z) || !room.cells.length) continue;
      for (const [x, z] of room.cells) {
        if (!potCellOk(x, z) || nearOpening(x, z, room)) continue;
        const ws = wallSide(x, z);
        if (!ws) continue;
        const perp = [ws[1], ws[0]];
        seeds.push([x, z, ws, [[x + perp[0], z + perp[1]], [x - perp[0], z - perp[1]]]]);
      }
    }
    for (const [x, z] of allCells) {
      if (!potCellOk(x, z) || !deadEnd(x, z)) continue;
      const open = DIRS.find(([dx, dz]) => ctx.walk(x + dx, z + dz));
      seeds.push([x, z, [-open[0], -open[1]], [[x + open[0], z + open[1]]]]);
    }
    rng.shuffle(seeds);
    // Corridor cells beside a wall: only used if rooms and dead ends ran short.
    const spare = rng.shuffle(allCells.filter(([x, z]) => potCellOk(x, z) && !inRoom(x, z) && wallSide(x, z)).map(([x, z]) => [x, z, wallSide(x, z), []]));
    const clusterAt = [];
    const OFFS = [-0.38, 0, 0.38];
    // Pass 0: proper clusters well apart. Later passes relax spacing and allow singles.
    for (const [pass, list, sep] of [[0, seeds, 4], [1, seeds, 2], [2, spare, 2]]) {
      for (const [sx, sz, ws, nbrs] of list) {
        if (pots.length >= wantPots) break;
        if (clusterAt.some(([cx, cz]) => Math.abs(cx - sx) + Math.abs(cz - sz) < sep)) continue;
        const n = Math.min(rng.int(2, 4), wantPots - pots.length);
        const cand = [];
        for (const [cx, cz] of [[sx, sz], ...nbrs]) {
          if (!potCellOk(cx, cz)) continue;
          for (const ou of OFFS) for (const ov of OFFS) {
            const px = centre(cx) + ou + rng.range(-0.02, 0.02), pz = centre(cz) + ov + rng.range(-0.02, 0.02);
            // Prefer spots hugging the wall, and the seed cell itself.
            const score = ou * ws[0] + ov * ws[1] + (cx === sx && cz === sz ? 0.3 : 0) + rng.range(0, 0.25);
            cand.push([score, px, pz]);
          }
        }
        cand.sort((a, b) => b[0] - a[0]);
        const before = pots.length;
        for (const [, px, pz] of cand) {
          if (pots.length - before >= n) break;
          if (potOk(px, pz)) pots.push({ x: px, z: pz, variant: rng.int(0, 2) });
        }
        // A lone pot is not a cluster: take it back on the first pass.
        if (pass === 0 && pots.length - before === 1) pots.pop();
        if (pots.length > before) clusterAt.push([sx, sz]);
      }
    }
  }

  // --- Output ---------------------------------------------------------------
  const rooms = ctx.rooms.filter((r) => r.cells.length).map((r) => ({ x: r.x, z: r.z, w: r.w, h: r.h, kind: r.kind, shape: r.shape }));
  const out = {
    index: floorIndex,
    seed,
    w: N,
    h: N,
    grid: ctx.grid,
    rooms,
    start: { gx: start.gx, gz: start.gz },
    stairs,
    door: { gx: door.gx, gz: door.gz },
    key,
    spawns,
    traps,
    pickups,
    lights,
    props,
    pots,
    boss,
    sphinx,
    theme,
  };
  if (darkIn != null ? darkIn : isDarkFloor(runSeed, floorIndex)) darken(out);
  return out;
}

/** Strip every light source but the scarab key's faint glow (the layout itself is unchanged). */
function darken(f) {
  f.dark = true;
  f.lights = f.lights.filter((l) => l.kind === 'glow' && Math.hypot(l.x - (f.key.gx + 0.5) * TILE, l.z - (f.key.gz + 0.5) * TILE) < 0.1);
  for (const l of f.lights) { l.intensity *= 0.6; l.range *= 0.7; }
  f.props = f.props.filter((p) => p.type !== 'brazier' && p.type !== 'sconce');
  f.pickups = f.pickups.filter((p) => p.type !== 'oil');
}
