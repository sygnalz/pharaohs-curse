// Stand-in for world/levelmesh.js (selftest only): one box per floor.
import { GeomBuilder } from '../../core/geom.js';
import { MATERIALS } from '../../core/materials.js';
export function buildFloorGeometry(floor) {
  const b = new GeomBuilder();
  b.box(floor.w, -0.1, floor.h, floor.w * 2, 0.2, floor.h * 2, [1, 1, 1]);
  return [{ geom: b.build(), material: MATERIALS.sandstoneFloor }];
}
