// Floor-twist effects: the shafts of daylight on the Sunken Galleries floor
// (game/floortwist.js). Built at unit radius; the caller scales it.

import { ModelDef, tube, ellipsoid } from './rig.js';

export function buildSunbeam() {
  const m = new ModelDef('sunbeam', { radius: 1.2, height: 5 });
  // a slanted shaft falling from a crack in the ceiling, fading as it rises
  const shaft = m.part('shaft', [0, 0, 0]);
  const g = shaft.g('sunShaft');
  const top = [0.45, 5.0, 0.25];
  const N = 6;
  for (let i = 0; i < N; i++) {
    const a = i / N, b = (i + 1) / N;
    const p0 = [top[0] * a, top[1] * a, top[2] * a], p1 = [top[0] * b, top[1] * b, top[2] * b];
    const k = 0.13 * (1 - a) * (1 - a) + 0.02;
    tube(g, p0, p1, 0.85 + 0.15 * a, 0.85 + 0.15 * b, [k, k, k], 20, false);
  }
  // a brighter core and the pool of light on the floor
  for (let i = 0; i < 3; i++) {
    const a = i / 3, b = (i + 1) / 3, k = 0.1 * (1 - a);
    tube(g, [top[0] * a, top[1] * a, top[2] * a], [top[0] * b, top[1] * b, top[2] * b], 0.45, 0.45, [k, k, k], 14, false);
  }
  const pool = m.part('pool', [0, 0, 0]);
  ellipsoid(pool.g('sunShaft'), [0, 0.02, 0], [1.0, 0.01, 1.0], [0.06, 0.06, 0.06], null, 2, 24);
  m.pose((A, P) => {
    const s = 1 + 0.04 * Math.sin(A.t * 0.9);
    P.scale('shaft', s, 1, s).glowPart('pool', 0.05 * Math.sin(A.t * 0.7));
  });
  return m;
}
