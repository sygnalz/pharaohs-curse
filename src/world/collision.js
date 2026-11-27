// Grid collision and navigation queries against a FloorData grid.
// World units: tile (gx, gz) spans x in [gx*2, gx*2+2], z in [gz*2, gz*2+2].

import { TILE, CELL } from './generate.js';

/** WALL or DOOR, or outside the map. */
export function isSolid(floor, gx, gz) {
  if (gx < 0 || gz < 0 || gx >= floor.w || gz >= floor.h) return true;
  const c = floor.grid[gz * floor.w + gx];
  return c === CELL.WALL || c === CELL.DOOR;
}

export function cellAt(floor, x, z) {
  return { gx: Math.floor(x / TILE), gz: Math.floor(z / TILE) };
}

/**
 * Push a circle out of every solid cell it overlaps. Uses the closest point on
 * each cell's square, so flat walls give a straight push (sliding) and convex
 * corners give a diagonal push (rounding the corner smoothly).
 * Returns the corrected position and whether anything was touched.
 */
function resolve(floor, x, z, r) {
  let hit = false;
  for (let iter = 0; iter < 4; iter++) {
    let moved = false;
    const gx0 = Math.floor((x - r) / TILE), gx1 = Math.floor((x + r) / TILE);
    const gz0 = Math.floor((z - r) / TILE), gz1 = Math.floor((z + r) / TILE);
    for (let gz = gz0; gz <= gz1; gz++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        if (!isSolid(floor, gx, gz)) continue;
        const bx0 = gx * TILE, bx1 = bx0 + TILE, bz0 = gz * TILE, bz1 = bz0 + TILE;
        const cx = Math.max(bx0, Math.min(x, bx1)), cz = Math.max(bz0, Math.min(z, bz1));
        let ox = x - cx, oz = z - cz;
        const d2 = ox * ox + oz * oz;
        if (d2 >= r * r) continue;
        hit = moved = true;
        if (d2 > 1e-12) {
          const d = Math.sqrt(d2), push = r - d + 1e-5;
          x += (ox / d) * push;
          z += (oz / d) * push;
        } else {
          // Centre is inside the cell: leave by the nearest open side.
          const opts = [
            [x - bx0 + r, -1, 0, gx - 1, gz],
            [bx1 - x + r, 1, 0, gx + 1, gz],
            [z - bz0 + r, 0, -1, gx, gz - 1],
            [bz1 - z + r, 0, 1, gx, gz + 1],
          ].sort((a, b) => (isSolid(floor, a[3], a[4]) - isSolid(floor, b[3], b[4])) || a[0] - b[0]);
          const [dist, dx, dz] = opts[0];
          x += dx * (dist + 1e-5);
          z += dz * (dist + 1e-5);
        }
      }
    }
    if (!moved) break;
  }
  return { x, z, hit };
}

/**
 * Move a circle by (dx, dz) and slide along walls. Substeps so a step never
 * exceeds half the radius, which means it cannot tunnel through a wall.
 */
export function moveCircle(floor, x, z, dx, dz, radius) {
  const len = Math.hypot(dx, dz);
  const maxStep = Math.max(0.05, Math.min(radius * 0.5, 0.4));
  const steps = Math.max(1, Math.ceil(len / maxStep));
  const sx = dx / steps, sz = dz / steps;
  let hitWall = false;
  // Start from a valid spot even if something (e.g. a closing door) overlaps us.
  let r = resolve(floor, x, z, radius);
  x = r.x; z = r.z; hitWall = r.hit;
  for (let i = 0; i < steps; i++) {
    r = resolve(floor, x + sx, z + sz, radius);
    x = r.x; z = r.z;
    if (r.hit) hitWall = true;
  }
  return { x, z, hitWall };
}

/** True if the straight segment between two world points crosses no solid cell (grid DDA). */
export function lineOfSight(floor, x0, z0, x1, z1) {
  let gx = Math.floor(x0 / TILE), gz = Math.floor(z0 / TILE);
  const tx = Math.floor(x1 / TILE), tz = Math.floor(z1 / TILE);
  const dx = x1 - x0, dz = z1 - z0;
  const stepX = dx > 0 ? 1 : -1, stepZ = dz > 0 ? 1 : -1;
  const tDeltaX = dx !== 0 ? Math.abs(TILE / dx) : Infinity;
  const tDeltaZ = dz !== 0 ? Math.abs(TILE / dz) : Infinity;
  let tMaxX = dx !== 0 ? ((stepX > 0 ? (gx + 1) * TILE - x0 : x0 - gx * TILE) / Math.abs(dx)) : Infinity;
  let tMaxZ = dz !== 0 ? ((stepZ > 0 ? (gz + 1) * TILE - z0 : z0 - gz * TILE) / Math.abs(dz)) : Infinity;
  const maxSteps = Math.abs(tx - gx) + Math.abs(tz - gz) + 2;
  for (let i = 0; i <= maxSteps; i++) {
    if (isSolid(floor, gx, gz)) return false;
    if (gx === tx && gz === tz) return true;
    if (tMaxX < tMaxZ) { tMaxX += tDeltaX; gx += stepX; }
    else { tMaxZ += tDeltaZ; gz += stepZ; }
  }
  return true;
}

/**
 * A* over walkable cells, 4-way. Returns the path from start to goal
 * (both included) or null if not found within maxNodes expansions.
 */
export function findPath(floor, fromGx, fromGz, toGx, toGz, maxNodes = 600) {
  if (isSolid(floor, toGx, toGz) || isSolid(floor, fromGx, fromGz)) return null;
  const W = floor.w, H = floor.h;
  const startI = fromGz * W + fromGx, goalI = toGz * W + toGx;
  if (startI === goalI) return [{ gx: fromGx, gz: fromGz }];
  const g = new Map([[startI, 0]]);
  const came = new Map();
  const closed = new Set();
  const h = (i) => Math.abs((i % W) - toGx) + Math.abs(((i / W) | 0) - toGz);
  // Binary heap of [f, h, index]; ties broken toward lower h (straighter paths).
  const heap = [[h(startI), h(startI), startI]];
  const less = (a, b) => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);
  const push = (n) => {
    heap.push(n);
    let i = heap.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (!less(heap[i], heap[p])) break; [heap[i], heap[p]] = [heap[p], heap[i]]; i = p; }
  };
  const pop = () => {
    const top = heap[0], last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < heap.length && less(heap[l], heap[m])) m = l;
        if (r < heap.length && less(heap[r], heap[m])) m = r;
        if (m === i) break;
        [heap[i], heap[m]] = [heap[m], heap[i]];
        i = m;
      }
    }
    return top;
  };
  let expanded = 0;
  while (heap.length && expanded < maxNodes) {
    const [, , cur] = pop();
    if (closed.has(cur)) continue;
    if (cur === goalI) {
      const path = [];
      for (let i = cur; i !== undefined; i = came.get(i)) path.push({ gx: i % W, gz: (i / W) | 0 });
      return path.reverse();
    }
    closed.add(cur);
    expanded++;
    const cx = cur % W, cz = (cur / W) | 0, gc = g.get(cur);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = cx + dx, nz = cz + dz;
      if (nx < 0 || nz < 0 || nx >= W || nz >= H || isSolid(floor, nx, nz)) continue;
      const ni = nz * W + nx;
      if (closed.has(ni)) continue;
      const ng = gc + 1;
      if (ng < (g.has(ni) ? g.get(ni) : Infinity)) {
        g.set(ni, ng);
        came.set(ni, cur);
        const hn = h(ni);
        push([ng + hn, hn, ni]);
      }
    }
  }
  return null;
}
