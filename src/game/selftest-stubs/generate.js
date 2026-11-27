// Minimal stand-in for world/generate.js, used by selftest.mjs ONLY when the
// real module is missing. One big room ringed by corridors.
import { THEMES } from '../../core/materials.js';

export const TILE = 2;
export const CELL = { WALL: 0, FLOOR: 1, DOOR: 2, STAIRS: 3, START: 4, PIT: 5 };

export function generateFloor(seed, index) {
  const w = 21, h = 21, grid = new Uint8Array(w * h);
  for (let z = 1; z < h - 1; z++) for (let x = 1; x < w - 1; x++) grid[z * w + x] = CELL.FLOOR;
  for (let z = 1; z < h - 1; z++) if (z !== 10) grid[z * w + 14] = CELL.WALL; // wall splitting off the sealed part
  const door = { gx: 14, gz: 10 };
  grid[door.gz * w + door.gx] = CELL.DOOR;
  const stairs = { gx: 18, gz: 10 };
  const last = index === 6;
  if (!last) grid[stairs.gz * w + stairs.gx] = CELL.STAIRS;
  grid[5 * w + 8] = CELL.PIT;
  return {
    index, seed, w, h, grid,
    rooms: [{ x: 1, z: 1, w: 13, h: 19, kind: 'start' }, { x: 15, z: 1, w: 5, h: 19, kind: last ? 'tomb' : 'stairs' }],
    start: { gx: 3, gz: 3 }, stairs, door, key: { gx: 11, gz: 16 },
    spawns: [
      { type: 'mummy', gx: 8, gz: 8, sleeping: false }, { type: 'mummy', gx: 10, gz: 4, sleeping: true },
      { type: 'bat', gx: 6, gz: 12 }, { type: 'scarab', gx: 4, gz: 15 }, { type: 'scarab', gx: 4, gz: 15 },
      { type: 'spirit', gx: 12, gz: 12, element: 'fire' }, { type: 'spirit', gx: 12, gz: 6, element: 'water' },
      { type: 'spirit', gx: 2, gz: 18, element: 'sand' }, { type: 'spirit', gx: 9, gz: 18, element: 'storm' },
    ],
    traps: [{ type: 'plate', gx: 6, gz: 3, shooters: [{ gx: 6, gz: 0, dx: 0, dz: 1 }] }, { type: 'spikes', gx: 8, gz: 5 }],
    pickups: [{ type: 'jar', gx: 3, gz: 6 }, { type: 'oil', gx: 5, gz: 6 }, { type: 'treasure', gx: 7, gz: 6 }],
    lights: [{ x: 3, y: 2, z: 1.3, color: [1, 0.6, 0.3], intensity: 2.2, range: 7, kind: 'brazier' }, { x: 15, y: 2, z: 9, color: [1, 0.6, 0.3], intensity: 1.5, range: 6, kind: 'torch' }],
    props: [{ type: 'sarcophagus', x: 21, z: 9, rot: 0 }],
    // Round 2: a cluster of breakable pots against the north wall and one in the open
    pots: [{ x: 9.2, z: 2.8, variant: 0 }, { x: 10.3, z: 2.7, variant: 1 }, { x: 11.4, z: 2.9, variant: 2 }, { x: 16.5, z: 26.5, variant: 1 }],
    boss: last ? { gx: 17, gz: 10 } : null,
    theme: THEMES[index],
  };
}
