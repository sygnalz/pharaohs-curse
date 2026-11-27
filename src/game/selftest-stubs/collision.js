// Stand-in for world/collision.js (selftest only). Simple but contract-shaped.
import { TILE, CELL } from './generate.js';
export function isSolid(f, gx, gz) {
  if (gx < 0 || gz < 0 || gx >= f.w || gz >= f.h) return true;
  const c = f.grid[gz * f.w + gx];
  return c === CELL.WALL || c === CELL.DOOR;
}
export const cellAt = (f, x, z) => ({ gx: Math.floor(x / TILE), gz: Math.floor(z / TILE) });
function blocked(f, x, z, r) {
  for (const [ox, oz] of [[r, 0], [-r, 0], [0, r], [0, -r], [r * 0.7, r * 0.7], [-r * 0.7, r * 0.7], [r * 0.7, -r * 0.7], [-r * 0.7, -r * 0.7]])
    if (isSolid(f, Math.floor((x + ox) / TILE), Math.floor((z + oz) / TILE))) return true;
  return false;
}
export function moveCircle(f, x, z, dx, dz, r) {
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / (r * 0.5)));
  let hitWall = false;
  for (let i = 0; i < steps; i++) {
    if (!blocked(f, x + dx / steps, z, r)) x += dx / steps; else hitWall = true;
    if (!blocked(f, x, z + dz / steps, r)) z += dz / steps; else hitWall = true;
  }
  return { x, z, hitWall };
}
export function lineOfSight(f, x0, z0, x1, z1) {
  const n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.5) + 1;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    if (isSolid(f, Math.floor((x0 + (x1 - x0) * t) / TILE), Math.floor((z0 + (z1 - z0) * t) / TILE))) return false;
  }
  return true;
}
export function findPath(f, sx, sz, tx, tz, maxNodes = 600) {
  if (isSolid(f, tx, tz) || isSolid(f, sx, sz)) return null;
  const prev = new Map([[sz * f.w + sx, -1]]), q = [sz * f.w + sx];
  for (let qi = 0; qi < q.length && qi < maxNodes; qi++) {
    const i = q[qi], x = i % f.w, z = (i / f.w) | 0;
    if (x === tx && z === tz) {
      const path = [];
      for (let k = i; k !== -1; k = prev.get(k)) path.unshift({ gx: k % f.w, gz: (k / f.w) | 0 });
      return path;
    }
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx, nz = z + dz, ni = nz * f.w + nx;
      if (!isSolid(f, nx, nz) && !prev.has(ni)) { prev.set(ni, i); q.push(ni); }
    }
  }
  return null;
}
