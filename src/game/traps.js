// Pressure plates (click → short delay → arrows from wall shooters) and
// spike pits (cycle down → warning → up). Spike geometry is built once with
// GeomBuilder and drawn per trap with a vertical offset.

import { GeomBuilder } from '../core/geom.js';
import { MATERIALS } from '../core/materials.js';
import { mat4FromTRS } from '../core/math.js';
import { TRAP, TILE } from './tuning.js';
import { hurtPlayer, damageEnemy, noise } from './combat.js';
import { spawnShot } from './projectiles.js';
import { sfx } from './state.js';
import { COLORS } from './particles.js';
import { cellCenter, toCell } from './grid.js';

const SPIKE_PERIOD = TRAP.spikesDown + TRAP.spikesWarn + TRAP.spikesUp;
// Spike pits are sunken 0.6 units (world module); spikes rise out of holes in
// that floor. Heights below are the cones' base y.
const SPIKE_LEN = 0.9;
const PIT_FLOOR = -0.6;
const SPIKE_DOWN_Y = PIT_FLOOR - SPIKE_LEN - 0.02;    // tips just below the pit floor
const SPIKE_WARN_Y = PIT_FLOOR - SPIKE_LEN + 0.22;    // tips poke out
const SPIKE_UP_Y = PIT_FLOOR;                         // fully out, tips ~0.3 above ground

const spikeMaterial = { ...MATERIALS.bronze, color: [0.55, 0.5, 0.45], roughness: 0.45 };

/** Nine bronze cones on a tile-sized footprint, origin at the tile centre. */
function buildSpikeGeom() {
  const b = new GeomBuilder();
  const col = [0.85, 0.8, 0.72];
  for (let i = -1; i <= 1; i++) {
    for (let j = -1; j <= 1; j++) {
      const ox = i * 0.55 + (j % 2) * 0.08, oz = j * 0.55;
      b.cylinder(ox, 0, oz, 0.11, 0, SPIKE_LEN, col, null, 6, false);
    }
  }
  return b.build();
}

export function setupTraps(g) {
  if (!g.spikeMesh) g.spikeMesh = g.renderer.createMesh(buildSpikeGeom());
  g.traps.length = 0;
  g.spikeCells = new Set();
  for (const t of g.floor.traps || []) {
    const x = cellCenter(t.gx), z = cellCenter(t.gz);
    if (t.type === 'plate') {
      g.traps.push({ type: 'plate', gx: t.gx, gz: t.gz, x, z, shooters: t.shooters || [], armed: true, fireT: -1, rearmT: 0 });
    } else if (t.type === 'spikes') {
      g.spikeCells.add(t.gz * g.floor.w + t.gx);
      g.traps.push({ type: 'spikes', gx: t.gx, gz: t.gz, x, z, offset: ((t.gx + t.gz) % 4) * 0.45, phase: 'down', h: SPIKE_DOWN_Y, hitCd: new Map() });
    }
  }
}

function onCell(ent, gx, gz) {
  return toCell(ent.x) === gx && toCell(ent.z) === gz;
}

export function updateTraps(g, dt) {
  const p = g.player;
  for (const t of g.traps) {
    if (t.type === 'plate') updatePlate(g, t, p, dt);
    else updateSpikes(g, t, p, dt);
  }
}

function updatePlate(g, t, p, dt) {
  if (t.armed) {
    let pressed = !p.dead && onCell(p, t.gx, t.gz);
    if (!pressed) for (const e of g.enemies) if (!e.dead && !e.flying && !e.isBoss && onCell(e, t.gx, t.gz)) { pressed = true; break; }
    if (pressed) {
      t.armed = false;
      t.fireT = TRAP.plateDelay;
      sfx(g, 'plateClick', t.x, t.z);
    }
    return;
  }
  if (t.fireT > 0) {
    t.fireT -= dt;
    if (t.fireT <= 0) {
      for (const s of t.shooters) fireArrow(g, s);
      noise(g, t.x, t.z, 8);
      t.rearmT = TRAP.plateRearm;
    }
    return;
  }
  t.rearmT -= dt;
  if (t.rearmT <= 0) t.armed = true;
}

function fireArrow(g, s) {
  const len = Math.hypot(s.dx, s.dz) || 1;
  const dx = s.dx / len, dz = s.dz / len;
  // start just outside the shooter's wall face, at chest height
  const x = cellCenter(s.gx) + dx * (TILE / 2 + 0.08);
  const z = cellCenter(s.gz) + dz * (TILE / 2 + 0.08);
  spawnShot(g, {
    kind: 'arrow', model: 'arrow', x, y: 1, z, vx: dx * TRAP.arrowSpeed, vz: dz * TRAP.arrowSpeed,
    radius: 0.15, damage: TRAP.arrowDamage, enemyDamage: TRAP.arrowEnemyDamage, owner: 'trap', life: 3, glow: false, color: COLORS.spark,
  });
  g.particles.burst(x, 1, z, 5, 1.5, 0.4, 0.12, COLORS.dust, { a: 0.5 });
  sfx(g, 'arrow', x, z, 0.8);
}

function updateSpikes(g, t, p, dt) {
  const local = (g.floorTime + t.offset) % SPIKE_PERIOD;
  let phase, targetH;
  if (local < TRAP.spikesDown) { phase = 'down'; targetH = SPIKE_DOWN_Y; }
  else if (local < TRAP.spikesDown + TRAP.spikesWarn) { phase = 'warn'; targetH = SPIKE_WARN_Y + Math.sin(g.worldTime * 60) * 0.02; }
  else { phase = 'up'; targetH = SPIKE_UP_Y; }
  if (phase === 'up' && t.phase !== 'up') {
    if (Math.hypot(p.x - t.x, p.z - t.z) < 14) sfx(g, 'spikes', t.x, t.z);
    g.particles.burst(t.x, 0.1, t.z, 6, 1.5, 0.5, 0.12, COLORS.dust, { a: 0.4 });
  }
  t.phase = phase;
  // spikes shoot up fast and sink slowly
  const rate = targetH > t.h ? 30 : 4;
  t.h += (targetH - t.h) * Math.min(1, rate * dt);

  if (phase !== 'up' || t.h < SPIKE_UP_Y - 0.3) return;
  if (!p.dead && onCell(p, t.gx, t.gz)) hurtPlayer(g, TRAP.spikesDamage, { x: t.x, z: t.z });
  for (const e of g.enemies) {
    if (e.dead || e.flying || e.isBoss || !onCell(e, t.gx, t.gz)) continue;
    const last = t.hitCd.get(e) || -10;
    if (g.floorTime - last > 1) { t.hitCd.set(e, g.floorTime); damageEnemy(g, e, TRAP.spikesEnemyDamage, 0, 0, 0); }
  }
}

export function drawTraps(g, out, takeMat, takeDraw) {
  for (const t of g.traps) {
    if (t.type !== 'spikes' || t.h <= SPIKE_DOWN_Y + 0.02) continue;
    const d = takeDraw();
    d.mesh = g.spikeMesh;
    d.material = spikeMaterial;
    d.model = mat4FromTRS(takeMat(), t.x, t.h, t.z, 0);
    out.push(d);
  }
}

export function destroyTrapMeshes(g) {
  if (g.spikeMesh) g.renderer.destroyMesh(g.spikeMesh);
  g.spikeMesh = null;
}
