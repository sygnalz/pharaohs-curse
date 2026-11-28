// Node self-test for the world module: node src/world/selftest.mjs
// Generates every floor for many seeds and checks the layout invariants,
// mesh building and collision.

import { generateFloor, CELL, TILE, BLOCKING_PROPS, propCells } from './generate.js';
import { buildFloorGeometry } from './levelmesh.js';
import { isSolid, moveCircle, lineOfSight, findPath, cellAt } from './collision.js';
import { Rng } from '../core/rng.js';

let failures = 0;
const fail = (msg) => { failures++; if (failures < 40) console.error('FAIL', msg); };
const check = (cond, msg) => { if (!cond) fail(msg); };

const HALL_PROPS = new Set(['anubis', 'sphinx', 'seatedKing', 'altar', 'canopicSet', 'goldPile', 'scrollTable', 'ankhPedestal', 'boat']);
const inBox = (r, gx, gz) => gx >= r.x && gz >= r.z && gx < r.x + r.w && gz < r.z + r.h;

/** Flood fill from `from`; blocked(x, z) marks extra cells as solid (e.g. halls). */
function flood(floor, from, doorSolid, blocked = null) {
  const { w, h, grid } = floor;
  const seen = new Uint8Array(w * h);
  const q = [[from.gx, from.gz]];
  seen[from.gz * w + from.gx] = 1;
  while (q.length) {
    const [x, z] = q.pop();
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, nz = z + dz;
      if (nx < 0 || nz < 0 || nx >= w || nz >= h) continue;
      const i = nz * w + nx, c = grid[i];
      if (seen[i] || c === CELL.WALL || (doorSolid && c === CELL.DOOR) || (blocked && blocked(nx, nz))) continue;
      seen[i] = 1;
      q.push([nx, nz]);
    }
  }
  return (p) => seen[p.gz * w + p.gx] === 1;
}

const walkable = (f, gx, gz) => !isSolid(f, gx, gz);

function ascii(f) {
  const ch = { [CELL.WALL]: '#', [CELL.FLOOR]: '.', [CELL.DOOR]: 'D', [CELL.STAIRS]: '>', [CELL.START]: 'S', [CELL.PIT]: '^' };
  const rows = [];
  for (let z = 0; z < f.h; z++) {
    const row = [];
    for (let x = 0; x < f.w; x++) row.push(ch[f.grid[z * f.w + x]]);
    rows.push(row);
  }
  for (const s of f.spawns) rows[s.gz][s.gx] = { mummy: s.sleeping ? 'm' : 'M', bat: 'b', scarab: 's', spirit: 'E', cobra: 'c', dog: 'd', cat: 'k' }[s.type];
  for (const p of f.pickups) rows[p.gz][p.gx] = { jar: 'j', oil: 'o', treasure: '$' }[p.type];
  for (const t of f.traps) if (t.type === 'plate') { rows[t.gz][t.gx] = 'P'; for (const s of t.shooters) rows[s.gz][s.gx] = '='; }
  const glyph = { pillar: 'O', anubis: 'A', sphinx: 'X', seatedKing: 'Q', altar: 'T', canopicSet: 'c', goldPile: 'g', scrollTable: 't', ankhPedestal: '+', boat: 'V', obelisk: 'I' };
  for (const p of f.props) {
    if (!BLOCKING_PROPS.has(p.type)) continue;
    for (const [x, z] of propCells(p)) if (f.grid[z * f.w + x] === CELL.WALL) rows[z][x] = glyph[p.type];
  }
  for (const p of f.pots || []) rows[Math.floor(p.z / TILE)][Math.floor(p.x / TILE)] = 'p';
  rows[f.key.gz][f.key.gx] = 'K';
  if (f.boss) rows[f.boss.gz][f.boss.gx] = 'B';
  return rows.map((r) => r.join(' ')).join('\n');
}

const SEEDS = 50;
const seedRng = new Rng(12345);
const triMax = new Array(7).fill(0);
const stats = new Array(7).fill(0).map(() => ({ spawns: 0, plates: 0, spikes: 0, pickups: 0, lights: 0, props: 0, halls: 0, hallFloors: 0, pots: 0, potMin: 99, potMax: 0 }));
const t0 = Date.now();
let genMs = 0, meshMs = 0;

for (let s = 0; s < SEEDS; s++) {
  const runSeed = seedRng.int(1, 0x7fffffff);
  for (let fi = 0; fi < 7; fi++) {
    const tag = `seed=${runSeed} floor=${fi}`;
    const ta = Date.now();
    const f = generateFloor(runSeed, fi);
    genMs += Date.now() - ta;

    // Reproducible.
    if (s < 5) {
      const g = generateFloor(runSeed, fi);
      check(g.grid.every((v, i) => v === f.grid[i]) && g.spawns.length === f.spawns.length, `${tag} not reproducible`);
    }
    check(f.w === [41, 37, 33, 29, 25, 23, 21][fi] && f.grid.length === f.w * f.h, `${tag} size`);
    const at = (p) => f.grid[p.gz * f.w + p.gx];
    check(at(f.start) === CELL.START, `${tag} start cell`);
    check(at(f.door) === CELL.DOOR, `${tag} door cell`);
    check(f.grid.filter((v) => v === CELL.DOOR).length === 1, `${tag} exactly one door`);
    // Border is solid.
    for (let i = 0; i < f.w; i++) {
      check(f.grid[i] === CELL.WALL && f.grid[(f.h - 1) * f.w + i] === CELL.WALL && f.grid[i * f.w] === CELL.WALL && f.grid[i * f.w + f.w - 1] === CELL.WALL, `${tag} border open`);
    }

    const closedReach = flood(f, f.start, true);
    const openReach = flood(f, f.start, false);
    check(closedReach(f.key), `${tag} key not reachable without door`);
    check(at(f.key) === CELL.FLOOR, `${tag} key not on floor`);
    if (fi < 6) {
      check(at(f.stairs) === CELL.STAIRS, `${tag} stairs cell`);
      check(!closedReach(f.stairs), `${tag} stairs reachable WITHOUT door`);
      check(openReach(f.stairs), `${tag} stairs not reachable with door open`);
      check(f.boss === null, `${tag} boss on non-boss floor`);
    } else {
      check(f.boss && !closedReach(f.boss), `${tag} boss reachable without door`);
      check(f.boss && openReach(f.boss), `${tag} boss not reachable with door`);
      const tomb = f.rooms.find((r) => r.kind === 'tomb');
      check(tomb && tomb.w >= 9 && tomb.h >= 9, `${tag} tomb too small`);
      check(f.props.filter((p) => p.type === 'pillar').length >= 8, `${tag} tomb pillars`);
    }
    // Everything walkable (except the sealed area) is reachable without the door.
    for (let i = 0; i < f.w * f.h; i++) {
      const c = f.grid[i];
      if (c === CELL.WALL || c === CELL.DOOR) continue;
      const p = { gx: i % f.w, gz: (i / f.w) | 0 };
      check(openReach(p), `${tag} orphan walkable cell ${p.gx},${p.gz}`);
    }

    for (const sp of f.spawns) {
      check(walkable(f, sp.gx, sp.gz) && closedReach(sp), `${tag} spawn ${sp.type} on bad cell`);
      check(Math.hypot(sp.gx - f.start.gx, sp.gz - f.start.gz) >= 6, `${tag} spawn too close to start`);
      if (sp.type === 'spirit') check(['fire', 'water', 'sand', 'storm'].includes(sp.element), `${tag} spirit element`);
      if (sp.sleeping) check(f.props.some((p) => p.type === 'sarcophagus' && Math.floor(p.x / TILE) === sp.gx && Math.floor(p.z / TILE) === sp.gz), `${tag} sleeping mummy without sarcophagus`);
    }
    for (const p of f.pickups) check(walkable(f, p.gx, p.gz) && openReach(p), `${tag} pickup ${p.type} on bad cell`);
    for (const t of f.traps) {
      check(walkable(f, t.gx, t.gz) && closedReach(t), `${tag} trap on bad cell`);
      if (t.type === 'spikes') check(at(t) === CELL.PIT, `${tag} spikes not PIT`);
      if (t.type !== 'plate') continue;
      check(t.shooters.length >= 1 && t.shooters.length <= 2, `${tag} shooter count`);
      for (const s of t.shooters) {
        check(at(s) === CELL.WALL, `${tag} shooter not wall`);
        const tx = s.gx + s.dx, tz = s.gz + s.dz;
        check(Math.abs(s.dx) + Math.abs(s.dz) === 1 && walkable(f, tx, tz), `${tag} shooter does not face corridor`);
        check(Math.abs(tx - t.gx) + Math.abs(tz - t.gz) <= 1, `${tag} shooter not beside plate's corridor`);
      }
    }
    for (const l of f.lights) {
      check(l.intensity > 0 && l.range > 0 && l.color.length === 3 && ['brazier', 'torch', 'glow'].includes(l.kind), `${tag} light fields`);
      const c = cellAt(f, l.x, l.z);
      check(walkable(f, c.gx, c.gz), `${tag} light ${l.kind} inside wall`);
    }
    if (f.dark) {
      // dark floors: nothing lights the way but your torch (and the key's faint glow)
      check(!f.lights.some((l) => l.kind !== 'glow') && f.lights.length <= 1, `${tag} dark floor has lights`);
      check(!f.props.some((p) => p.type === 'brazier' || p.type === 'sconce'), `${tag} dark floor has braziers/sconces`);
      check(!f.pickups.some((p) => p.type === 'oil'), `${tag} dark floor has oil`);
    } else check(f.lights.some((l) => l.kind === 'brazier'), `${tag} no braziers`);

    // --- Halls ---------------------------------------------------------------
    const halls = f.rooms.filter((r) => r.kind === 'hall');
    const st = stats[fi];
    st.halls += halls.length;
    if (halls.length) st.hallFloors++;
    check(halls.length <= (fi === 6 ? 1 : 2), `${tag} too many halls (${halls.length})`);
    const inAnyHall = (gx, gz) => halls.some((r) => inBox(r, gx, gz));
    for (const r of halls) {
      check(r.w >= 9 && r.w <= 13 && r.h >= 9 && r.h <= 13, `${tag} hall size ${r.w}x${r.h}`);
      for (const o of f.rooms) if (o !== r && (o.kind === 'tomb' || o.kind === 'stairs')) {
        check(!(r.x < o.x + o.w && o.x < r.x + r.w && r.z < o.z + o.h && o.z < r.z + r.h), `${tag} hall overlaps ${o.kind}`);
      }
      // Doorways: walkable cells on the ring just outside the hall.
      let openings = 0;
      for (let i = 0; i < r.w; i++) for (const z of [r.z - 1, r.z + r.h]) if (walkable(f, r.x + i, z)) openings++;
      for (let j = 0; j < r.h; j++) for (const x of [r.x - 1, r.x + r.w]) if (walkable(f, x, r.z + j)) openings++;
      check(openings >= 2, `${tag} hall has ${openings} openings`);
      const cells = [];
      for (let z = r.z; z < r.z + r.h; z++) for (let x = r.x; x < r.x + r.w; x++) if (walkable(f, x, z)) cells.push({ gx: x, gz: z });
      check(cells.length >= r.w * r.h * 0.6, `${tag} hall mostly blocked (${cells.length}/${r.w * r.h})`);
      for (const c of cells) check(closedReach(c), `${tag} hall cell ${c.gx},${c.gz} unreachable`);
      // Inside the hall, every walkable cell connects to every other (no sealed-off nooks).
      if (cells.length) {
        const inside = flood(f, cells[0], true, (x, z) => !inBox(r, x, z));
        check(cells.every(inside), `${tag} hall interior split`);
      }
      const nBraziers = f.lights.filter((l) => l.kind === 'brazier' && inBox(r, Math.floor(l.x / TILE), Math.floor(l.z / TILE))).length;
      check(f.dark ? nBraziers === 0 : nBraziers >= 2 && nBraziers <= 4, `${tag} hall braziers ${nBraziers}`);
      check(f.props.some((p) => HALL_PROPS.has(p.type) && inBox(r, Math.floor(p.x / TILE), Math.floor(p.z / TILE))), `${tag} empty hall`);
      if (s < 15 && cells.length > 1) {
        const a = cells[0], b = cells[cells.length - 1];
        const path = findPath(f, a.gx, a.gz, b.gx, b.gz, 4000);
        check(path && path.length >= Math.abs(a.gx - b.gx) + Math.abs(a.gz - b.gz) + 1, `${tag} no path across hall`);
      }
    }
    // Halls are optional: key and stairs/boss stay reachable with every hall cell treated as solid.
    check(flood(f, f.start, true, inAnyHall)(f.key), `${tag} key requires a hall`);
    check(flood(f, f.start, false, inAnyHall)(fi < 6 ? f.stairs : f.boss), `${tag} stairs/boss requires a hall`);
    // New props live in halls; blocking props sit on interior WALL cells.
    for (const p of f.props) {
      const gx = Math.floor(p.x / TILE), gz = Math.floor(p.z / TILE);
      if (HALL_PROPS.has(p.type)) check(inAnyHall(gx, gz), `${tag} ${p.type} outside hall`);
      if (BLOCKING_PROPS.has(p.type) && p.type !== 'obelisk') {
        for (const [x, z] of propCells(p)) check(f.grid[z * f.w + x] === CELL.WALL && x > 0 && z > 0 && x < f.w - 1 && z < f.h - 1, `${tag} ${p.type} not on an interior WALL cell`);
      }
      if (p.type === 'sphinx' || p.type === 'boat') {
        const cs = propCells(p);
        check(cs.length === 2 && Math.abs(cs[0][0] - cs[1][0]) + Math.abs(cs[0][1] - cs[1][1]) === 1, `${tag} ${p.type} footprint`);
      }
    }

    // --- Pots ----------------------------------------------------------------
    const pots = f.pots || [];
    check(pots.length >= 8 && pots.length <= 18, `${tag} pot count ${pots.length}`);
    st.pots += pots.length; st.potMin = Math.min(st.potMin, pots.length); st.potMax = Math.max(st.potMax, pots.length);
    const trapCells = new Set(f.traps.map((t) => `${t.gx},${t.gz}`));
    for (let i = 0; i < pots.length; i++) {
      const p = pots[i], c = cellAt(f, p.x, p.z);
      check([0, 1, 2].includes(p.variant), `${tag} pot variant`);
      check(at(c) === CELL.FLOOR && !trapCells.has(`${c.gx},${c.gz}`) && !(c.gx === f.key.gx && c.gz === f.key.gz), `${tag} pot on special cell ${c.gx},${c.gz}`);
      check(closedReach(c), `${tag} pot unreachable`);
      for (let gz = c.gz - 1; gz <= c.gz + 1; gz++) for (let gx = c.gx - 1; gx <= c.gx + 1; gx++) {
        if (!isSolid(f, gx, gz)) continue;
        const qx = Math.max(gx * TILE, Math.min(p.x, gx * TILE + TILE)), qz = Math.max(gz * TILE, Math.min(p.z, gz * TILE + TILE));
        check(Math.hypot(p.x - qx, p.z - qz) >= 0.6 - 1e-6, `${tag} pot too close to wall`);
      }
      for (let j = i + 1; j < pots.length; j++) check(Math.hypot(p.x - pots[j].x, p.z - pots[j].z) >= 0.9 - 1e-6, `${tag} pots too close`);
    }

    st.spawns += f.spawns.length; st.plates += f.traps.filter((t) => t.type === 'plate').length;
    st.spikes += f.traps.filter((t) => t.type === 'spikes').length; st.pickups += f.pickups.length;
    st.lights += f.lights.length; st.props += f.props.length;

    // Mesh.
    const tb = Date.now();
    const chunks = buildFloorGeometry(f);
    meshMs += Date.now() - tb;
    let tris = 0;
    for (const c of chunks) {
      const g = c.geom;
      check(g.positions.length / 3 === g.colors.length / 3 && g.uvs.length / 2 === g.positions.length / 3, `${tag} geom arrays`);
      check(g.indices.every((i) => i < g.positions.length / 3), `${tag} index out of range`);
      check(c.material && c.material.color, `${tag} material`);
      check(!g.positions.some(Number.isNaN), `${tag} NaN positions`);
      tris += g.indices.length / 3;
    }
    triMax[fi] = Math.max(triMax[fi], tris);

    // Collision: random walks never end inside a wall.
    if (s < 15) {
      const rng = new Rng(runSeed ^ fi);
      for (const radius of [0.35, 0.5, 0.9]) {
        let x = f.start.gx * TILE + 1, z = f.start.gz * TILE + 1;
        for (let step = 0; step < 600; step++) {
          const a = rng.range(0, Math.PI * 2), len = rng.range(0, 1);
          const r = moveCircle(f, x, z, Math.cos(a) * len, Math.sin(a) * len, radius);
          x = r.x; z = r.z;
          const c = cellAt(f, x, z);
          if (isSolid(f, c.gx, c.gz)) { fail(`${tag} circle centre in wall r=${radius}`); break; }
          // No overlap with any solid cell beyond a tiny tolerance.
          let bad = false;
          for (let gz = c.gz - 1; gz <= c.gz + 1; gz++) for (let gx = c.gx - 1; gx <= c.gx + 1; gx++) {
            if (!isSolid(f, gx, gz)) continue;
            const qx = Math.max(gx * TILE, Math.min(x, gx * TILE + TILE)), qz = Math.max(gz * TILE, Math.min(z, gz * TILE + TILE));
            if (Math.hypot(x - qx, z - qz) < radius - 1e-3) bad = true;
          }
          if (bad) { fail(`${tag} circle overlaps wall r=${radius} at ${x.toFixed(2)},${z.toFixed(2)}`); break; }
        }
      }
      // Path finding + line of sight sanity.
      const path = findPath(f, f.start.gx, f.start.gz, f.key.gx, f.key.gz, 5000);
      check(path && path[0].gx === f.start.gx && path[path.length - 1].gx === f.key.gx && path[path.length - 1].gz === f.key.gz, `${tag} findPath start->key`);
      if (path) for (const p of path) check(walkable(f, p.gx, p.gz), `${tag} path through wall`);
      if (fi < 6) check(findPath(f, f.start.gx, f.start.gz, f.stairs.gx, f.stairs.gz, 5000) === null, `${tag} path to stairs through closed door`);
      check(lineOfSight(f, f.start.gx * 2 + 1, f.start.gz * 2 + 1, f.start.gx * 2 + 1.5, f.start.gz * 2 + 1.2), `${tag} LOS trivial`);
      check(!lineOfSight(f, 1, 1, f.w * 2 - 1, f.h * 2 - 1), `${tag} LOS through border`);
    }
  }
}

// Tunnelling check: thin wall, 1-unit moves straight at it.
{
  const f = { w: 5, h: 5, grid: new Uint8Array(25).fill(CELL.FLOOR) };
  for (let z = 0; z < 5; z++) f.grid[z * 5 + 2] = CELL.WALL;
  let x = 3.5, z = 5;
  for (let i = 0; i < 20; i++) ({ x, z } = moveCircle(f, x, z, 1, 0.1, 0.3));
  check(x < 4, `tunnelled through wall x=${x}`);
}

console.log(ascii(generateFloor(777, 0)));
console.log('\nFloor 7 (boss):');
console.log(ascii(generateFloor(777, 6)));
console.log('\nLegend: # wall . floor S start D door > stairs K key ^ spikes P plate = shooter O pillar M/m mummy(awake/asleep) b bat s scarab E spirit j jar o oil $ treasure B boss');
console.log('        hall props on WALL cells: A anubis X sphinx Q seated king V boat T altar c canopic g gold t scrolls + ankh I obelisk; p pot');
console.log('\nPer floor (averages over seeds) and max triangles:');
for (let fi = 0; fi < 7; fi++) {
  const st = stats[fi];
  const avg = (v) => (v / SEEDS).toFixed(1);
  console.log(`  floor ${fi + 1}: halls ${avg(st.halls)} (on ${st.hallFloors}/${SEEDS} seeds) pots ${avg(st.pots)} [${st.potMin}-${st.potMax}]`);
  console.log(`           spawns ${avg(st.spawns)} plates ${avg(st.plates)} spikes ${avg(st.spikes)} pickups ${avg(st.pickups)} lights ${avg(st.lights)} props ${avg(st.props)}  maxTris ${triMax[fi]}`);
}
console.log(`gen ${(genMs / (SEEDS * 7)).toFixed(1)} ms/floor, mesh ${(meshMs / (SEEDS * 7)).toFixed(1)} ms/floor, total ${Date.now() - t0} ms`);
// Halls exist on floors 1-6 for most seeds.
for (let fi = 0; fi < 6; fi++) check(stats[fi].hallFloors >= SEEDS * 0.8, `floor ${fi + 1}: halls on only ${stats[fi].hallFloors}/${SEEDS} seeds`);
if (failures) { console.error(`\n${failures} FAILURES`); process.exit(1); }
console.log('\nALL OK');
