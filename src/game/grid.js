// Tile/world conversions shared by all gameplay systems.
// 1 tile = 2 units; tile (gx, gz) is centred at (gx*2+1, gz*2+1).

import { CELL } from '../world/generate.js';
import { TILE } from './tuning.js';

export { CELL };

export const cellCenter = (g) => g * TILE + TILE / 2;
export const toCell = (v) => Math.floor(v / TILE);

export function cellType(floor, gx, gz) {
  if (gx < 0 || gz < 0 || gx >= floor.w || gz >= floor.h) return CELL.WALL;
  return floor.grid[gz * floor.w + gx];
}

export function inRoom(room, gx, gz) {
  return room && gx >= room.x && gz >= room.z && gx < room.x + room.w && gz < room.z + room.h;
}

/** Random walkable point near (x,z) – used to place summoned minions. */
export function freeSpotNear(g, x, z, radius, tries = 12) {
  const f = g.floor;
  for (let k = 0; k < tries; k++) {
    const a = g.rng.next() * Math.PI * 2;
    const r = radius * (0.5 + g.rng.next() * 0.5);
    const nx = x + Math.cos(a) * r, nz = z + Math.sin(a) * r;
    const t = cellType(f, toCell(nx), toCell(nz));
    if (t !== CELL.WALL && t !== CELL.DOOR && t !== CELL.PIT) return { x: nx, z: nz };
  }
  return { x, z };
}
