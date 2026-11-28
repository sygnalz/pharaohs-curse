// Static level geometry for one floor: floors, walls, caps, stairs, pits,
// trap plates, arrow slits and baked props. Split into 8x8-tile chunks per
// material so the renderer can cull and batch.

import { GeomBuilder } from '../core/geom.js';
import { MATERIALS } from '../core/materials.js';
import { hash2, Rng } from '../core/rng.js';
import { mat4, mat4FromTRS, mat4Multiply, mat4RotationX, mat4RotationY, mat4RotationZ, mat4Scaling } from '../core/math.js';
import { TILE, CELL, BLOCKING_PROPS, propCells } from './generate.js';

// [horizontal, vertical] scale per statue prop.
const STATUE_SCALE = {
  statue: [1.35, 1.7],
  anubis: [1.05, 1.55],
  seatedKing: [1.02, 1.5],
  sphinx: [1.05, 1.6],
};

const CHUNK = 8; // tiles per chunk side
const WALL_H = 3;
const PIT_DEPTH = 0.6;
const GLYPH_ROOMS = new Set(['shrine', 'key', 'stairs', 'tomb', 'hall']);
const CORRIDOR_GLYPH_CHANCE = 0.07; // share of 3x3-tile wall regions that get glyph panels anywhere
const DAIS_PROPS = new Set(['obelisk', 'altar', 'canopicSet', 'goldPile', 'scrollTable']);
const ONLY = (k) => ({ top: k === 'top', bottom: false, px: k === 'px', nx: k === 'nx', pz: k === 'pz', nz: k === 'nz' });

// One material set per theme, created once and reused (renderer batches by object identity).
const materialCache = new Map();
function materialsFor(floor) {
  const key = floor.theme;
  if (materialCache.has(key)) return materialCache.get(key);
  const t = floor.theme;
  const m = {
    floor: { ...MATERIALS.sandstoneFloor, color: t.floor.slice(), style: t.style || 0 },
    wall: { ...MATERIALS.sandstoneWall, color: t.wall.slice(), style: t.style || 0 },
    cap: MATERIALS.darkStone,
    basalt: MATERIALS.basalt,
    gold: MATERIALS.gold,
    bronze: MATERIALS.bronze,
    lapis: MATERIALS.lapis,
    plate: { ...MATERIALS.sandstoneFloor, color: t.floor.map((c) => c * 0.62), pattern: 'none', roughness: 0.6 },
    stone: { ...MATERIALS.sandstoneWall, color: t.wall.map((c) => c * 1.05), pattern: 'none' },
    clay: { ...MATERIALS.sandstoneFloor, color: [0.52, 0.28, 0.16], pattern: 'none', roughness: 0.75 },
    // Hall statues: a fixed pale sandstone (not theme-tinted) so they stand out from the walls.
    sandstone: { ...MATERIALS.sandstoneWall, color: [0.78, 0.6, 0.38], pattern: 'none', roughness: 0.8 },
    wood: MATERIALS.wood,
    cloth: MATERIALS.cloth,
    alabaster: { ...MATERIALS.bone, color: [0.88, 0.82, 0.7], roughness: 0.45 },
    // Shimmering hieroglyph panels: gold glow nudged toward the floor's accent colour.
    glyph: {
      ...MATERIALS.glyphWall,
      style: t.style || 0,
      color: t.wall.map((c) => c * 1.08),
      emissive: MATERIALS.glyphWall.emissive.map((e, i) => e * 0.65 + t.accent[i] * 1.0),
    },
  };
  materialCache.set(key, m);
  return m;
}

const shade = (h, lo = 0.86, span = 0.26) => { const v = lo + span * h; return [v, v, v]; };
const warm = (h) => [0.88 + 0.2 * h, 0.86 + 0.18 * h, 0.84 + 0.14 * h];

/** The level's material set for a theme (cutscenes build their sets with it). */
export function levelMaterials(theme) {
  return materialsFor({ theme });
}

/** The solar barque on its own, without its display stand: [{ geom, material }]. */
export function buildBoatGeometry(theme) {
  const mats = materialsFor({ theme });
  const buckets = new Map();
  const get = (name) => {
    let b = buckets.get(name);
    if (!b) { b = new GeomBuilder(); buckets.set(name, b); }
    return b;
  };
  buildBoat(get, mat4(), 0.5, false);
  const out = [];
  for (const [name, b] of buckets) if (!b.isEmpty()) out.push({ geom: b.build(), material: mats[name] });
  return out;
}

export function buildFloorGeometry(floor) {
  const mats = materialsFor(floor);
  const { w: W, h: H, grid } = floor;
  const buckets = new Map(); // "cx,cz,mat" -> { b, material }
  const B = (wx, wz, matName) => {
    const cx = Math.floor(wx / (TILE * CHUNK)), cz = Math.floor(wz / (TILE * CHUNK));
    const k = `${cx},${cz},${matName}`;
    let e = buckets.get(k);
    if (!e) { e = { b: new GeomBuilder(), material: mats[matName] }; buckets.set(k, e); }
    return e.b;
  };

  const cell = (x, z) => (x < 0 || z < 0 || x >= W || z >= H ? CELL.WALL : grid[z * W + x]);
  // WALL cells taken by a prop (pillars, hall statues and relics) get a floor
  // tile and the prop instead of a wall cube.
  const propCellSet = new Set();
  for (const p of floor.props) {
    if (!BLOCKING_PROPS.has(p.type)) continue;
    for (const [x, z] of propCells(p)) if (cell(x, z) === CELL.WALL) propCellSet.add(`${x},${z}`);
  }
  const isPillar = (x, z) => propCellSet.has(`${x},${z}`);
  // A "block" is a wall cell drawn as a solid cube (prop cells are drawn as props).
  const isBlock = (x, z) => cell(x, z) === CELL.WALL && !isPillar(x, z);
  const inside = (x, z) => x >= 0 && z >= 0 && x < W && z < H;

  // Hieroglyph walls line the important rooms (shrines, key, stairs, tomb)
  // plus the occasional stretch of corridor, so they feel discovered.
  const glyphCells = new Set();
  for (const r of floor.rooms) {
    if (!GLYPH_ROOMS.has(r.kind)) continue;
    for (let z = r.z; z < r.z + r.h; z++) for (let x = r.x; x < r.x + r.w; x++) glyphCells.add(z * W + x);
  }
  const glyphFace = (wallX, wallZ, openX, openZ) =>
    glyphCells.has(openZ * W + openX) || hash2(Math.floor(wallX / 3) + 101, Math.floor(wallZ / 3) + 37) < CORRIDOR_GLYPH_CHANCE;

  // --- Floors, walls, caps, pits ------------------------------------------
  for (let gz = 0; gz < H; gz++) {
    for (let gx = 0; gx < W; gx++) {
      const c = cell(gx, gz);
      const x0 = gx * TILE, z0 = gz * TILE, cx = x0 + 1, cz = z0 + 1;
      const h = hash2(gx, gz);
      if (isBlock(gx, gz)) {
        const sides = [['px', 1, 0], ['nx', -1, 0], ['pz', 0, 1], ['nz', 0, -1]];
        let visible = false;
        for (const [face, dx, dz] of sides) {
          const nx = gx + dx, nz = gz + dz;
          if (!inside(nx, nz) || isBlock(nx, nz)) continue;
          visible = true;
          const col = shade(hash2(gx * 3 + dx + 7, gz * 3 + dz + 11), 0.82, 0.3);
          const b = B(cx, cz, glyphFace(gx, gz, nx, nz) ? 'glyph' : 'wall');
          b.box(cx, WALL_H / 2, cz, TILE, WALL_H, TILE, col, null, ONLY(face));
          // Skirting strip: a slightly proud darker band at the floor line.
          const sk = [col[0] * 0.72, col[1] * 0.7, col[2] * 0.68];
          b.box(cx + dx * 1.04, 0.16, cz + dz * 1.04, dx ? 0.08 : TILE, 0.32, dz ? 0.08 : TILE, sk, null, { ...ONLY(face), top: true });
        }
        // Dark caps on every wall so the top-down view reads walls as solid mass.
        // Interior (never visible from the side) wall cells get one too: keeps the map shape crisp.
        const capCol = visible ? shade(h, 0.9, 0.2) : shade(h, 0.6, 0.1);
        B(cx, cz, 'cap').box(cx, WALL_H, cz, TILE, 0.02, TILE, capCol, null, ONLY('top'));
        continue;
      }
      if (c === CELL.PIT) {
        buildPit(B, gx, gz, cell, h);
        continue;
      }
      // Walkable cell (incl. door, start, stairs) and pillar cells get a floor tile.
      B(cx, cz, 'floor').box(cx, -0.05, cz, TILE, 0.1, TILE, warm(h), null, ONLY('top'));
      if (c === CELL.START) {
        // A worn gold inlay marks where the run begins.
        B(cx, cz, 'gold').box(cx, 0.01, cz, 0.7, 0.02, 0.7, [0.7, 0.7, 0.7], null, { bottom: false });
      }
      if (c === CELL.STAIRS) buildStairs(B, gx, gz, cell);
    }
  }

  // --- Traps ------------------------------------------------------------------
  const m = mat4();
  for (const t of floor.traps) {
    if (t.type !== 'plate') continue;
    const cx = t.gx * TILE + 1, cz = t.gz * TILE + 1;
    B(cx, cz, 'plate').box(cx, 0.03, cz, 1.3, 0.06, 1.3, shade(hash2(t.gx, t.gz)), null, { bottom: false });
    for (const s of t.shooters) {
      // Slit on the shooter's corridor-facing side, local +Z = out of the wall.
      const fx = s.gx * TILE + 1 + s.dx, fz = s.gz * TILE + 1 + s.dz;
      mat4FromTRS(m, fx, 0, fz, Math.atan2(s.dx, s.dz));
      B(fx, fz, 'cap').box(0, 1.0, 0.02, 1.0, 0.42, 0.04, [0.8, 0.8, 0.8], m, { bottom: false, nz: false });
      B(fx, fz, 'basalt').box(0, 1.0, 0.045, 0.78, 0.1, 0.02, [0.3, 0.3, 0.3], m, { bottom: false, nz: false });
    }
  }

  // --- Props ------------------------------------------------------------------
  for (const p of floor.props) {
    mat4FromTRS(m, p.x, 0, p.z, p.rot || 0);
    const get = (mat) => B(p.x, p.z, mat);
    const h = hash2(Math.round(p.x * 10), Math.round(p.z * 10));
    // Small relics on a blocked cell stand on a low dais so the blocked tile reads clearly.
    const blocked = isPillar(Math.floor(p.x / TILE), Math.floor(p.z / TILE));
    if (blocked && DAIS_PROPS.has(p.type)) buildDais(get, m, h);
    let pm = blocked && DAIS_PROPS.has(p.type) ? sub(m, 0, DAIS_H, 0) : m;
    // Statues are built at life size; scale them up so they tower over the player.
    // Height grows most; the footprint only a little so it stays inside its blocked cells.
    const sc = STATUE_SCALE[p.type];
    if (sc) pm = mat4Multiply(mat4(), pm, mat4Scaling(mat4(), sc[0], sc[1], sc[0]));
    switch (p.type) {
      case 'pillar': buildPillar(get, pm, h); break;
      case 'statue': buildStatue(get, pm, h); break;
      case 'urn': buildUrn(get, pm, h); break;
      case 'sarcophagus': buildSarcophagus(get, pm, h); break;
      case 'obelisk': buildObelisk(get, pm, h); break;
      case 'rubble': buildRubble(get, pm, p); break;
      case 'brazier': buildBrazier(get, pm); break;
      case 'sconce': buildSconce(get, pm); break;
      case 'anubis': buildAnubis(get, pm, h); break;
      case 'sphinx': buildSphinx(get, pm, h); break;
      case 'seatedKing': buildSeatedKing(get, pm, h); break;
      case 'altar': buildAltar(get, pm, h); break;
      case 'canopicSet': buildCanopicSet(get, pm, h); break;
      case 'goldPile': buildGoldPile(get, pm, p); break;
      case 'scrollTable': buildScrollTable(get, pm, h); break;
      case 'ankhPedestal': buildAnkhPedestal(get, pm, h); break;
      case 'boat': buildBoat(get, pm, h); break;
      default: break;
    }
  }

  const out = [];
  for (const { b, material } of buckets.values()) if (!b.isEmpty()) out.push({ geom: b.build(), material });
  return out;
}

/** Sunken pit: no floor at y=0, dark side walls down to a basalt bottom with spike holes. */
function buildPit(B, gx, gz, cell, h) {
  const cx = gx * TILE + 1, cz = gz * TILE + 1;
  const sides = [['nx', 1, 0], ['px', -1, 0], ['nz', 0, 1], ['pz', 0, -1]];
  for (const [face, dx, dz] of sides) {
    if (cell(gx + dx, gz + dz) === CELL.PIT) continue;
    // Face of the neighbouring box that points back into this pit.
    B(cx, cz, 'cap').box(cx + dx * TILE, -PIT_DEPTH / 2, cz + dz * TILE, TILE, PIT_DEPTH, TILE, shade(h, 0.5, 0.2), null, ONLY(face));
  }
  B(cx, cz, 'basalt').box(cx, -PIT_DEPTH - 0.05, cz, TILE, 0.1, TILE, [1, 1, 1], null, ONLY('top'));
  // 3x3 grid of dark holes the spikes come out of.
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    B(cx, cz, 'cap').box(cx + i * 0.55, -PIT_DEPTH + 0.005, cz + j * 0.55, 0.18, 0.01, 0.18, [0.25, 0.25, 0.25], null, ONLY('top'));
  }
}

/** Steps rising against a wall, with a dark doorway "opening" above them. */
function buildStairs(B, gx, gz, cell) {
  const cx = gx * TILE + 1, cz = gz * TILE + 1;
  let dir = [0, 1];
  // Rise toward a wall; prefer the wall opposite the most open side.
  const walls = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dz]) => cell(gx + dx, gz + dz) === CELL.WALL);
  if (walls.length) dir = walls.find(([dx, dz]) => cell(gx - dx, gz - dz) !== CELL.WALL) || walls[0];
  const m = mat4FromTRS(mat4(), cx, 0, cz, Math.atan2(dir[0], dir[1]));
  const steps = 5;
  for (let k = 0; k < steps; k++) {
    const depth = TILE / steps, top = (k + 1) * 0.3;
    const zc = -1 + depth * (k + 0.5);
    const v = 0.75 + 0.06 * k;
    B(cx, cz, 'floor').box(0, top / 2, zc, 1.8, top, depth, [v, v, v], m, { bottom: false, pz: false });
  }
  // Doorway on the wall face the steps lead into (local +Z face at z = +1).
  B(cx, cz, 'basalt').box(0, 2.25, 1.0, 1.3, 1.5, 0.02, [0.2, 0.2, 0.2], m, { bottom: false, pz: false });
  B(cx, cz, 'gold').box(0, 3.08, 0.96, 1.6, 0.16, 0.1, [0.9, 0.9, 0.9], m, { bottom: false });
  B(cx, cz, 'stone').box(-0.75, 2.25, 0.96, 0.16, 1.5, 0.1, [0.9, 0.9, 0.9], m, { bottom: false });
  B(cx, cz, 'stone').box(0.75, 2.25, 0.96, 0.16, 1.5, 0.1, [0.9, 0.9, 0.9], m, { bottom: false });
}

// --- Props, all in local space: origin on the floor, facing +Z ---------------

function buildPillar(get, m, h) {
  const col = shade(h, 0.88, 0.2);
  get('stone').box(0, 0.15, 0, 1.7, 0.3, 1.7, col, m, { bottom: false });
  get('stone').cylinder(0, 0.3, 0, 0.62, 0.56, 2.15, col, m, 12, false);
  get('lapis').cylinder(0, 2.45, 0, 0.6, 0.6, 0.14, [1, 1, 1], m, 12, false);
  // Lotus capital flaring out, then a square abacus with a dark top like the wall caps.
  get('stone').cylinder(0, 2.59, 0, 0.58, 0.95, 0.31, col, m, 12, false);
  get('stone').box(0, 2.95, 0, 1.9, 0.1, 1.9, col, m, { bottom: true, top: false });
  get('cap').box(0, 3.0, 0, 1.9, 0.02, 1.9, [0.95, 0.95, 0.95], m, ONLY('top'));
}

function buildStatue(get, m, h) {
  const mat = h < 0.35 ? 'basalt' : 'stone';
  const c = shade(h, 0.85, 0.2);
  const s = get(mat);
  s.box(0, 0.2, 0, 1.1, 0.4, 1.3, c, m, { bottom: false });       // plinth
  s.box(0, 0.75, -0.25, 0.85, 0.7, 0.7, c, m, { bottom: false });  // throne seat
  s.box(0, 1.35, -0.55, 0.85, 1.3, 0.12, c, m, { bottom: false }); // throne back
  s.box(0, 0.72, 0.32, 0.5, 0.64, 0.24, c, m, { bottom: false });  // shins
  s.box(0, 1.12, 0.08, 0.56, 0.16, 0.66, c, m, { bottom: false }); // thighs
  s.box(0, 1.55, -0.3, 0.56, 0.72, 0.32, c, m, { bottom: false }); // torso
  s.box(-0.28, 1.27, 0.06, 0.13, 0.13, 0.5, c, m, { bottom: false }); // forearms on knees
  s.box(0.28, 1.27, 0.06, 0.13, 0.13, 0.5, c, m, { bottom: false });
  s.box(0, 2.08, -0.28, 0.28, 0.34, 0.28, c, m, { bottom: false }); // head
  s.box(0, 2.14, -0.34, 0.44, 0.3, 0.3, c, m, { bottom: false });  // nemes headdress
  s.box(-0.19, 1.88, -0.2, 0.09, 0.36, 0.1, c, m, { bottom: false }); // lappets
  s.box(0.19, 1.88, -0.2, 0.09, 0.36, 0.1, c, m, { bottom: false });
  get('gold').box(0, 2.31, -0.2, 0.08, 0.1, 0.1, [1, 1, 1], m, { bottom: false }); // uraeus
}

function buildUrn(get, m, h) {
  const c = [0.9 + 0.2 * h, 0.85 + 0.15 * h, 0.8];
  const u = get('clay');
  u.cylinder(0, 0, 0, 0.14, 0.2, 0.12, c, m, 8, false);
  u.sphere(0, 0.4, 0, 0.27, c, m, 5, 8, 1.1);
  u.cylinder(0, 0.66, 0, 0.12, 0.1, 0.14, c, m, 8, false);
  u.cylinder(0, 0.8, 0, 0.1, 0.15, 0.05, c, m, 8, true);
}

function buildSarcophagus(get, m, h) {
  const s = get(h < 0.5 ? 'basalt' : 'stone');
  const c = shade(h, 0.85, 0.2);
  // Open-topped base; gameplay draws the lid (sarcophagus_lid) on top.
  s.box(0, 0.28, 0, 0.95, 0.56, 1.9, c, m, { bottom: false, top: false });
  get('cap').box(0, 0.5, 0, 0.8, 0.02, 1.75, [0.5, 0.5, 0.5], m, ONLY('top'));
  // Rim around the cavity.
  s.box(0, 0.56, 0.9, 0.95, 0.02, 0.1, c, m, ONLY('top'));
  s.box(0, 0.56, -0.9, 0.95, 0.02, 0.1, c, m, ONLY('top'));
  s.box(0.44, 0.56, 0, 0.07, 0.02, 1.7, c, m, ONLY('top'));
  s.box(-0.44, 0.56, 0, 0.07, 0.02, 1.7, c, m, ONLY('top'));
  get('gold').box(0, 0.42, 0, 0.99, 0.07, 1.94, [1, 1, 1], m, { top: false, bottom: false });
  s.box(0, 0.05, 0, 1.05, 0.1, 2.0, shade(h, 0.6, 0.1), m, { bottom: false });
}

function buildObelisk(get, m, h) {
  const c = shade(h, 0.85, 0.2);
  const mat = h < 0.5 ? 'basalt' : 'stone';
  get(mat).box(0, 0.15, 0, 0.95, 0.3, 0.95, c, m, { bottom: false });
  // 4-sided cylinder rotated 45 degrees = square tapered shaft.
  const r = mat4Multiply(mat4(), m, mat4RotationY(mat4(), Math.PI / 4));
  get(mat).cylinder(0, 0.3, 0, 0.45, 0.29, 2.9, c, r, 4, false);
  get('gold').pyramid(0, 3.2, 0, 0.41, 0.38, [1, 1, 1], m);
}

function buildRubble(get, m, p) {
  const rng = new Rng(Math.floor(p.x * 131 + p.z * 977) >>> 0);
  const tmp = mat4(), out = mat4();
  const n = rng.int(4, 7);
  for (let i = 0; i < n; i++) {
    const s = rng.range(0.14, 0.38);
    mat4FromTRS(tmp, rng.range(-0.45, 0.45), 0, rng.range(-0.45, 0.45), rng.range(0, 6.28));
    mat4Multiply(out, m, tmp);
    const v = rng.range(0.6, 0.95);
    get('stone').box(0, s * 0.35, 0, s, s * 0.7, s * rng.range(0.7, 1.3), [v, v, v], out, { bottom: false });
  }
}

function buildBrazier(get, m) {
  const b = get('bronze');
  const c = [1, 1, 1];
  b.cylinder(0, 0, 0, 0.3, 0.24, 0.08, c, m, 8, true);
  b.cylinder(0, 0.08, 0, 0.08, 0.07, 0.7, c, m, 6, false);
  b.cylinder(0, 0.78, 0, 0.18, 0.42, 0.26, c, m, 10, false);
  b.disc(0, 0.78, 0, 0.18, [0, -1, 0], c, m, 10);
  get('cap').disc(0, 0.98, 0, 0.39, [0, 1, 0], [0.4, 0.3, 0.25], m, 10); // coals
}

function buildSconce(get, m) {
  const b = get('bronze');
  const c = [1, 1, 1];
  b.box(0, 1.95, 0.03, 0.26, 0.46, 0.06, c, m, { bottom: false, nz: false }); // backplate
  b.box(0, 1.86, 0.17, 0.07, 0.07, 0.24, c, m, { nz: false });                 // arm
  b.cylinder(0, 1.88, 0.31, 0.06, 0.14, 0.16, c, m, 8, true);                   // cup
}

// --- Hall props (round 2) ------------------------------------------------------
// Big statues are tuned to read from the high top-down camera: strong
// silhouettes, gold accents on the upper surfaces the camera actually sees.

const DAIS_H = 0.16;

/** Child matrix: parent * T(x,y,z) * Ry(yaw) * Rz(rz) * Rx(rx). */
function sub(m, x, y, z, yaw = 0, rz = 0, rx = 0) {
  const local = mat4FromTRS(mat4(), x, y, z, yaw);
  if (rz) mat4Multiply(local, local, mat4RotationZ(mat4(), rz));
  if (rx) mat4Multiply(local, local, mat4RotationX(mat4(), rx));
  return mat4Multiply(mat4(), m, local);
}

const NO_BOTTOM = { bottom: false };

/** Low stone platform that fills a blocked tile under a small relic. */
function buildDais(get, m, h) {
  const c = shade(h, 0.8, 0.15);
  get('stone').box(0, DAIS_H / 2, 0, 1.84, DAIS_H, 1.84, c, m, NO_BOTTOM);
  get('cap').box(0, DAIS_H + 0.005, 0, 1.5, 0.01, 1.5, [0.55, 0.5, 0.45], m, ONLY('top'));
}

/** Alternating lapis / gold stripes across the top of a headdress (x-centred, running along z). */
function nemesStripes(get, m, y, z, width, depth, n) {
  const sw = width / n;
  for (let i = 0; i < n; i++) {
    get(i % 2 ? 'gold' : 'lapis').box(-width / 2 + sw * (i + 0.5), y, z, sw, 0.03, depth, [1, 1, 1], m, NO_BOTTOM);
  }
}

/** Standing jackal-headed guardian: black basalt, gold collar, kilt, ear tips and staff (~3.3 tall). */
function buildAnubis(get, m, h) {
  const st = shade(h, 0.85, 0.15);
  get('sandstone').box(0, 0.25, 0, 1.5, 0.5, 1.7, st, m, NO_BOTTOM); // plinth
  get('gold').box(0, 0.45, 0, 1.54, 0.06, 1.74, [1, 1, 1], m, { top: false, bottom: false });
  const b = get('basalt'), c = [1.6, 1.6, 1.7], g = get('gold'), G = [1, 1, 1];
  b.box(-0.17, 0.56, 0.3, 0.2, 0.12, 0.44, c, m, NO_BOTTOM); // left foot forward (striding)
  b.box(0.17, 0.56, 0.02, 0.2, 0.12, 0.44, c, m, NO_BOTTOM);
  b.box(-0.17, 1.05, 0.22, 0.2, 0.9, 0.22, c, m, NO_BOTTOM); // legs
  b.box(0.17, 1.05, 0.0, 0.2, 0.9, 0.22, c, m, NO_BOTTOM);
  g.box(0, 1.55, 0.06, 0.64, 0.4, 0.44, G, m); // kilt
  get('lapis').box(0, 1.5, 0.29, 0.18, 0.3, 0.02, G, m, NO_BOTTOM);
  b.box(0, 2.1, 0.03, 0.62, 0.7, 0.34, c, m, NO_BOTTOM); // torso
  b.box(0, 2.38, 0.03, 0.88, 0.16, 0.36, c, m, NO_BOTTOM); // shoulders
  b.box(-0.48, 1.95, 0.03, 0.14, 0.8, 0.18, c, m); // left arm down
  b.box(0.48, 2.12, 0.03, 0.14, 0.44, 0.18, c, m); // right upper arm
  b.box(0.48, 1.9, 0.22, 0.14, 0.14, 0.42, c, m); // forearm holding the staff
  g.cylinder(0.48, 0.5, 0.42, 0.04, 0.04, 2.6, G, m, 5, false); // was-sceptre
  g.box(0.48, 3.12, 0.48, 0.08, 0.1, 0.2, G, m);
  g.cylinder(0, 2.4, 0.03, 0.44, 0.36, 0.1, G, m, 10, true); // broad collar
  b.box(0, 2.58, 0.02, 0.2, 0.2, 0.2, c, m, NO_BOTTOM); // neck
  get('lapis').box(0, 2.62, -0.2, 0.42, 0.5, 0.08, G, m); // headcloth behind
  get('lapis').box(-0.2, 2.52, -0.06, 0.1, 0.42, 0.22, G, m); // lappets
  get('lapis').box(0.2, 2.52, -0.06, 0.1, 0.42, 0.22, G, m);
  b.box(0, 2.78, 0, 0.36, 0.32, 0.38, c, m); // head
  b.box(0, 2.72, 0.32, 0.18, 0.16, 0.34, c, m); // snout
  b.box(-0.11, 3.04, -0.04, 0.1, 0.42, 0.12, c, m, NO_BOTTOM); // ears
  b.box(0.11, 3.04, -0.04, 0.1, 0.42, 0.12, c, m, NO_BOTTOM);
  g.box(-0.11, 3.28, -0.04, 0.11, 0.07, 0.13, G, m, NO_BOTTOM); // gold ear tips
  g.box(0.11, 3.28, -0.04, 0.11, 0.07, 0.13, G, m, NO_BOTTOM);
  g.box(-0.1, 2.85, 0.19, 0.07, 0.04, 0.02, G, m, NO_BOTTOM); // eyes
  g.box(0.1, 2.85, 0.19, 0.07, 0.04, 0.02, G, m, NO_BOTTOM);
}

/** Recumbent sphinx: sandstone lion body with a striped nemes head (~3.5 long, covers two tiles). */
function buildSphinx(get, m, h) {
  const c = shade(h, 0.9, 0.15), s = get('sandstone'), G = [1, 1, 1];
  s.box(0, 0.2, 0, 1.6, 0.4, 3.7, shade(h, 0.72, 0.1), m, NO_BOTTOM); // plinth
  get('gold').box(0, 0.37, 0, 1.64, 0.05, 3.74, G, m, { top: false, bottom: false });
  s.box(0, 0.85, -0.25, 1.0, 0.9, 1.7, c, m, NO_BOTTOM); // body
  s.sphere(-0.36, 0.72, -1.05, 0.42, c, m, 4, 8, 0.9); // haunches
  s.sphere(0.36, 0.72, -1.05, 0.42, c, m, 4, 8, 0.9);
  s.box(0.52, 0.48, -1.2, 0.08, 0.08, 0.9, c, m, NO_BOTTOM); // tail along the flank
  s.box(0, 1.15, 0.6, 0.95, 1.3, 0.55, c, m, NO_BOTTOM); // chest
  s.box(-0.3, 0.55, 1.18, 0.3, 0.3, 1.05, c, m, NO_BOTTOM); // front paws
  s.box(0.3, 0.55, 1.18, 0.3, 0.3, 1.05, c, m, NO_BOTTOM);
  s.box(0, 2.02, 0.74, 0.5, 0.56, 0.5, c, m, NO_BOTTOM); // face
  s.box(0, 2.16, 0.62, 0.84, 0.48, 0.56, c, m, NO_BOTTOM); // nemes
  nemesStripes(get, m, 2.415, 0.62, 0.84, 0.56, 5);
  for (const sx of [-0.36, 0.36]) { // striped lappets
    for (let k = 0; k < 3; k++) get(k % 2 ? 'gold' : 'lapis').box(sx, 1.85 - k * 0.2, 0.84, 0.16, 0.2, 0.14, G, m);
  }
  get('gold').box(0, 2.3, 1.0, 0.07, 0.14, 0.06, G, m); // uraeus
  s.box(0, 1.64, 0.96, 0.1, 0.26, 0.08, c, m); // beard
}

/** Colossal seated pharaoh on a throne, hands on knees, striped nemes and crown (~3.8 tall). */
function buildSeatedKing(get, m, h) {
  const c = shade(h, 0.9, 0.15), s = get('sandstone'), G = [1, 1, 1];
  s.box(0, 0.15, 0, 1.9, 0.3, 1.9, shade(h, 0.72, 0.1), m, NO_BOTTOM); // base
  s.box(0, 0.85, -0.25, 1.5, 1.1, 1.3, c, m, NO_BOTTOM); // throne seat
  s.box(0, 2.0, -0.8, 1.5, 1.2, 0.24, c, m, NO_BOTTOM); // throne back
  for (const sx of [-0.76, 0.76]) { // lapis panels with a gold border on the throne sides
    get('gold').box(sx, 0.85, -0.25, 0.02, 0.8, 1.0, G, m, NO_BOTTOM);
    get('lapis').box(sx * 1.02, 0.85, -0.25, 0.02, 0.6, 0.8, G, m, NO_BOTTOM);
  }
  for (const sx of [-0.21, 0.21]) {
    s.box(sx, 0.4, 0.64, 0.3, 0.2, 0.52, c, m, NO_BOTTOM); // feet
    s.box(sx, 0.95, 0.6, 0.3, 0.95, 0.32, c, m, NO_BOTTOM); // shins
    s.box(sx, 1.58, 0.15, 0.36, 0.32, 1.0, c, m, NO_BOTTOM); // thighs
    s.box(sx * 2.3, 1.84, 0.28, 0.2, 0.2, 0.74, c, m, NO_BOTTOM); // forearms, hands on knees
    s.box(sx * 2.5, 2.25, -0.26, 0.2, 0.8, 0.26, c, m, NO_BOTTOM); // upper arms
  }
  get('gold').box(0, 1.55, 0.5, 0.5, 0.36, 0.04, G, m, NO_BOTTOM); // kilt panel
  s.box(0, 2.3, -0.36, 0.8, 1.15, 0.48, c, m, NO_BOTTOM); // torso
  s.box(0, 2.74, -0.36, 1.16, 0.26, 0.5, c, m, NO_BOTTOM); // shoulders
  get('gold').cylinder(0, 2.82, -0.3, 0.5, 0.42, 0.08, G, m, 10, true); // collar
  s.box(0, 3.12, -0.3, 0.42, 0.48, 0.42, c, m, NO_BOTTOM); // head
  s.box(0, 3.24, -0.38, 0.72, 0.36, 0.56, c, m, NO_BOTTOM); // nemes
  nemesStripes(get, m, 3.435, -0.38, 0.72, 0.56, 5);
  for (const sx of [-0.31, 0.31]) {
    for (let k = 0; k < 3; k++) get(k % 2 ? 'gold' : 'lapis').box(sx, 3.0 - k * 0.18, -0.12, 0.14, 0.18, 0.12, G, m);
  }
  s.cylinder(0, 3.45, -0.36, 0.2, 0.12, 0.34, c, m, 8, true); // crown
  get('gold').box(0, 3.4, -0.06, 0.07, 0.12, 0.06, G, m); // uraeus
  get('gold').box(0, 2.84, -0.06, 0.1, 0.24, 0.08, G, m); // beard
  get('basalt').box(-0.1, 3.18, -0.085, 0.08, 0.04, 0.02, G, m, NO_BOTTOM); // eyes
  get('basalt').box(0.1, 3.18, -0.085, 0.08, 0.04, 0.02, G, m, NO_BOTTOM);
}

/** Offering table with bowls and bread. */
function buildAltar(get, m, h) {
  const c = shade(h, 0.88, 0.15), s = get('sandstone'), G = [1, 1, 1];
  s.box(0, 0.35, 0, 1.2, 0.7, 0.8, c, m, NO_BOTTOM);
  get('lapis').box(0, 0.38, 0.41, 0.8, 0.4, 0.02, G, m, NO_BOTTOM); // inlaid front panel
  s.box(0, 0.76, 0, 1.5, 0.12, 1.0, c, m, NO_BOTTOM);
  get('gold').box(0, 0.76, 0, 1.53, 0.05, 1.03, G, m, { top: false, bottom: false });
  for (const bx of [-0.48, 0.48]) {
    get('bronze').cylinder(bx, 0.82, 0, 0.12, 0.2, 0.12, G, m, 8, false);
    get('cap').disc(bx, 0.93, 0, 0.18, [0, 1, 0], [0.5, 0.35, 0.3], m, 8);
  }
  get('gold').cylinder(0, 0.82, 0, 0.3, 0.32, 0.03, G, m, 10, true); // plate
  for (const [ox, oz, r] of [[-0.1, 0.05, 0.1], [0.1, 0.06, 0.09], [0, -0.1, 0.11]]) get('clay').sphere(ox, 0.9, oz, r, [1.3, 1.1, 0.8], m, 3, 6, 0.7);
}

/** Wooden chest with four canopic jars (one lid colour each) on top. */
function buildCanopicSet(get, m, h) {
  const G = [1, 1, 1];
  get('wood').box(0, 0.3, 0, 1.2, 0.6, 0.8, [1.3, 1.2, 1.1], m, NO_BOTTOM);
  get('gold').box(0, 0.62, 0, 1.28, 0.06, 0.88, G, m, NO_BOTTOM);
  get('gold').box(0, 0.3, 0, 1.22, 0.06, 0.82, G, m, { top: false, bottom: false });
  const lids = ['gold', 'lapis', 'basalt', 'alabaster'];
  const v = 0.9 + 0.15 * h, a = get('alabaster');
  let k = 0;
  for (const jz of [-0.18, 0.18]) for (const jx of [-0.3, 0.3]) {
    a.cylinder(jx, 0.65, jz, 0.1, 0.15, 0.24, [v, v, v], m, 8, false);
    a.cylinder(jx, 0.89, jz, 0.15, 0.1, 0.1, [v, v, v], m, 8, false);
    get(lids[k++]).sphere(jx, 1.06, jz, 0.11, G, m, 4, 6, 1.0);
  }
}

/** Heaped gold lumps, coins, ingots and goblets (layout seeded by position). */
function buildGoldPile(get, m, p) {
  const rng = new Rng(Math.floor(p.x * 733 + p.z * 1931) >>> 0);
  const g = get('gold'), G = [1, 1, 1];
  g.sphere(0, 0, 0, 0.6, [0.95, 0.95, 0.95], m, 4, 10, 0.5); // the heap itself
  for (let i = rng.int(7, 10); i > 0; i--) {
    const a = rng.range(0, 6.28), r = rng.range(0.1, 0.7), s = rng.range(0.12, 0.26);
    g.sphere(Math.cos(a) * r, Math.max(0.05, 0.3 - r * 0.35), Math.sin(a) * r, s, [rng.range(0.85, 1.1), rng.range(0.85, 1), 0.9], m, 3, 6, 0.6);
  }
  for (let i = 0; i < 5; i++) { // loose coins
    const a = rng.range(0, 6.28), r = rng.range(0.6, 0.8);
    g.cylinder(Math.cos(a) * r, 0, Math.sin(a) * r, 0.07, 0.07, 0.02, G, m, 6, true);
  }
  g.box(-0.35, 0.06, 0.55, 0.3, 0.12, 0.14, G, m, NO_BOTTOM); // ingots
  g.box(-0.05, 0.06, 0.62, 0.3, 0.12, 0.14, G, m, NO_BOTTOM);
  for (const [gx, gz] of [[0.5, 0.35], [-0.55, -0.35]]) { // goblets
    g.cylinder(gx, 0, gz, 0.09, 0.09, 0.03, G, m, 6, true);
    g.cylinder(gx, 0.03, gz, 0.03, 0.03, 0.18, G, m, 4, false);
    g.cylinder(gx, 0.21, gz, 0.05, 0.12, 0.16, G, m, 8, true);
  }
}

/** Scribe's table with an unrolled papyrus, scroll rolls and an ink palette. */
function buildScrollTable(get, m, h) {
  const w = get('wood'), c = [1.2, 1.1, 1.0];
  w.box(0, 0.78, 0, 1.5, 0.08, 0.85, c, m);
  for (const lx of [-0.66, 0.66]) for (const lz of [-0.34, 0.34]) w.box(lx, 0.37, lz, 0.08, 0.74, 0.08, c, m, NO_BOTTOM);
  get('cloth').box(0.12, 0.825, 0.04, 0.62, 0.01, 0.44, [1.0, 0.9, 0.66], m, NO_BOTTOM); // papyrus sheet
  get('cloth').box(-0.19, 0.83, 0.04, 0.05, 0.05, 0.46, [0.95, 0.85, 0.6], m, NO_BOTTOM);
  for (const [x, z, yaw] of [[-0.5, -0.22, 0.2], [-0.48, 0.12, -0.15], [0.58, -0.28, 1.4]]) {
    const r = sub(m, x, 0.88, z, yaw, Math.PI / 2); // lying roll: cylinder axis turned horizontal
    get('cloth').cylinder(0, -0.22, 0, 0.055, 0.055, 0.44, [0.95, 0.86, 0.62], r, 6, true);
  }
  get('lapis').box(0.55, 0.84, 0.2, 0.16, 0.04, 0.26, [1, 1, 1], m, NO_BOTTOM); // ink palette
  get('basalt').box(0.4, 0.84, 0.24, 0.02, 0.02, 0.3, [2, 2, 2], m, NO_BOTTOM); // reed pen
  get('clay').sphere(0.3, 0.2, -0.55, 0.18, [1, 0.95, 0.9 + 0.1 * h], m, 4, 6, 1.2); // scroll jar by the legs
}

/** Stepped stone pedestal holding a gold ankh. */
function buildAnkhPedestal(get, m, h) {
  const c = shade(h, 0.88, 0.15), s = get('sandstone'), G = [1, 1, 1];
  s.box(0, 0.1, 0, 1.5, 0.2, 1.5, shade(h, 0.72, 0.1), m, NO_BOTTOM);
  s.box(0, 0.25, 0, 1.15, 0.1, 1.15, c, m, NO_BOTTOM);
  s.box(0, 0.75, 0, 0.6, 0.9, 0.6, c, m, NO_BOTTOM);
  get('lapis').box(0, 0.75, 0, 0.62, 0.5, 0.4, G, m, { top: false, bottom: false });
  s.box(0, 1.25, 0, 0.8, 0.1, 0.8, c, m, NO_BOTTOM);
  const g = get('gold');
  g.cylinder(0, 1.3, 0, 0.26, 0.26, 0.03, G, m, 10, true); // gold dish
  g.box(0, 1.6, 0, 0.12, 0.55, 0.1, G, m); // stem
  g.box(0, 1.9, 0, 0.56, 0.11, 0.1, G, m); // arms
  for (let k = 0; k < 10; k++) { // loop, as a ring of small blocks
    const a = (k / 10) * Math.PI * 2;
    g.box(0, 0, 0, 0.1, 0.1, 0.1, G, sub(m, Math.sin(a) * 0.14, 2.12 + Math.cos(a) * 0.17, 0, 0, -a));
  }
}

/** Funerary barque on a stand: wooden hull with curled papyrus ends and a gilded cabin (~3.6 long, two tiles). */
function buildBoat(get, m, h, stand = true) {
  const G = [1, 1, 1], wc = [1.25, 1.1, 1.0];
  if (stand) get('sandstone').box(0, 0.15, 0, 1.1, 0.3, 3.0, shade(h, 0.72, 0.1), m, NO_BOTTOM); // stand
  for (const tz of [-0.8, 0.8]) get('wood').box(0, 0.48, tz, 0.8, 0.36, 0.22, [0.9, 0.85, 0.8], m, NO_BOTTOM);
  const SEG = 7, L = 0.24;
  for (let k = -SEG; k <= SEG; k++) { // hull slices: narrower and higher toward the ends
    const t = Math.abs(k) / (SEG + 0.5);
    const width = 1.05 * (1 - 0.8 * t * t);
    const y0 = 0.62 + 0.45 * t * t * t, y1 = 1.0 + 0.35 * t * t;
    get('wood').box(0, (y0 + y1) / 2, k * L, width, y1 - y0, L, wc, m);
    if (k % 2 === 0) get('gold').box(0, y1 - 0.06, k * L, width + 0.03, 0.06, L, G, m, { top: false, bottom: false }); // gilded band
  }
  for (const sgn of [-1, 1]) { // curled prow / stern posts
    for (let j = 0; j < 5; j++) {
      const z = sgn * (SEG * L + 0.12 + 0.11 * j - 0.025 * j * j), y = 1.38 + 0.2 * j;
      get(j === 4 ? 'gold' : 'wood').box(0, y, z, 0.16 - j * 0.015, 0.24, 0.16, wc, m);
    }
  }
  for (const ox of [-0.42, 0.42]) get('wood').box(0, 0, 0, 0.05, 0.05, 1.1, wc, sub(m, ox, 1.0, -1.45, 0, 0, -0.45)); // steering oars, dipping aft
  for (const px of [-0.3, 0.3]) for (const pz of [-0.4, 0.4]) get('wood').box(px, 1.35, pz, 0.06, 0.7, 0.06, wc, m, NO_BOTTOM); // canopy posts
  get('gold').box(0, 1.73, 0, 0.82, 0.06, 1.02, G, m); // canopy roof
  nemesStripes(get, m, 1.775, 0, 0.82, 1.02, 5);
  get('gold').box(0, 1.22, 0, 0.36, 0.44, 0.5, G, m, NO_BOTTOM); // little shrine
  get('lapis').box(0, 1.24, 0.255, 0.2, 0.26, 0.01, G, m, NO_BOTTOM);
}
