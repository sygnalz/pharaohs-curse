// Floor lifecycle: generate → build static meshes → spawn everything; plus
// the sealed door, the stairs, and the explored-cells "fog of war" map.

import { generateFloor } from '../world/generate.js';
import { buildFloorGeometry } from '../world/levelmesh.js';
import { lineOfSight, isSolid } from '../world/collision.js';
import { Rng, deriveSeed } from '../core/rng.js';
import { mat4FromTRS } from '../core/math.js';
import { FLOORS, SCORE, REWARDS, GOLD } from './tuning.js';
import { CELL, cellCenter, toCell } from './grid.js';
import { createPlayer, placePlayer } from './player.js';
import { spawnFloorEnemies } from './enemies/index.js';
import { spawnBoss } from './boss.js';
import { spawnSphinx, guardianAlive } from './sphinx.js';
import { pyramidTheme } from './pharaohs.js';
import { setupTraps } from './traps.js';
import { setupPickups } from './pickups.js';
import { setupPots } from './pots.js';
import { setupBlessings } from './blessings.js';
import { setupMovingWalls } from './movingwalls.js';
import { clearProjectiles } from './projectiles.js';
import { snapCamera } from './camera.js';
import { message, sfx, shake, addScore, addGold, persist } from './state.js';

const EXPLORE_RADIUS = 5; // tiles
const DOOR_OPEN_TIME = 1.3;

export function loadFloor(g, index) {
  unloadFloorMeshes(g);
  const ov = g.darkOverride && g.darkOverride[g.runSeed + ':' + index];
  const floor = generateFloor(g.runSeed, index, pyramidTheme(g.pyramid || 1, index), ov == null ? null : ov);
  g.floor = floor;
  g.floorIndex = index;
  g.floorTime = 0;
  g.rng = new Rng(deriveSeed(g.runSeed, 1000 + index));

  for (const chunk of buildFloorGeometry(floor) || []) {
    if (!chunk || !chunk.geom) continue;
    g.meshes.push({ mesh: g.renderer.createMesh(chunk.geom), material: chunk.material });
  }

  g.explored = new Uint8Array(floor.w * floor.h);
  g.keySeen = false;
  g.stairsSeen = false;
  g.exploreT = 0;
  g.tombRoom = (floor.rooms || []).find((r) => r.kind === 'tomb') || null;

  const d = floor.door;
  g.door = d ? { gx: d.gx, gz: d.gz, x: cellCenter(d.gx), z: cellCenter(d.gz), rot: doorRotation(floor, d.gx, d.gz), state: 'closed', t: 0 } : null;

  const sx = cellCenter(floor.start.gx), sz = cellCenter(floor.start.gz);
  if (!g.player) g.player = createPlayer(sx, sz);
  else placePlayer(g.player, sx, sz);
  if (floor.start) {
    // face into the level rather than at a wall
    const p = g.player;
    const dirs = [[0, 1], [1, 0], [0, -1], [-1, 0]];
    for (const [dx, dz] of dirs) if (!isSolid(floor, floor.start.gx + dx, floor.start.gz + dz)) { p.facing = Math.atan2(dx, dz); break; }
  }

  clearProjectiles(g);
  g.particles.clear();
  g.extraLights.length = 0;
  g.boss = null;
  g.sandstorm = 0;
  spawnFloorEnemies(g);
  if (index === FLOORS - 1) spawnBoss(g);
  spawnSphinx(g); // floor 4: the Sphinx guards the stairs
  setupTraps(g);
  setupPickups(g);
  setupPots(g);
  setupBlessings(g);
  setupMovingWalls(g); // after blessings so walls avoid them
  snapCamera(g, g.player.x, g.player.z);
  updateExplored(g, 1);
  if (floor.dark) {
    // no light at all on this floor: you set off with a full torch and must find the way up before it burns out
    g.player.oil = g.player.maxOil;
    g.player.darkT = 0;
    message(g, 'This floor lies in total darkness. No braziers, no oil. Find the way up before your torch burns out!', 'darkFloor', 6);
  }
}

export function unloadFloorMeshes(g) {
  for (const m of g.meshes) g.renderer.destroyMesh(m.mesh);
  g.meshes.length = 0;
}

/** A door slab is 2 wide; turn it to span the corridor it blocks. */
function doorRotation(floor, gx, gz) {
  const wallsEW = isSolid(floor, gx - 1, gz) && isSolid(floor, gx + 1, gz);
  return wallsEW ? 0 : Math.PI / 2;
}

/** Mark cells within a few tiles that the player can actually see. */
export function updateExplored(g, dt) {
  g.exploreT -= dt;
  if (g.exploreT > 0) return;
  g.exploreT = 0.15;
  const f = g.floor, p = g.player, ex = g.explored;
  const pgx = toCell(p.x), pgz = toCell(p.z), R = EXPLORE_RADIUS;
  for (let gz = pgz - R; gz <= pgz + R; gz++) {
    if (gz < 0 || gz >= f.h) continue;
    for (let gx = pgx - R; gx <= pgx + R; gx++) {
      if (gx < 0 || gx >= f.w) continue;
      const i = gz * f.w + gx;
      if (ex[i]) continue;
      const dx = gx - pgx, dz = gz - pgz;
      if (dx * dx + dz * dz > R * R + 1) continue;
      // aim at the near edge of solid cells so walls bordering a room get revealed too
      let tx = cellCenter(gx), tz = cellCenter(gz);
      if (isSolid(f, gx, gz)) {
        const l = Math.hypot(p.x - tx, p.z - tz) || 1;
        tx += ((p.x - tx) / l) * 1.05; tz += ((p.z - tz) / l) * 1.05;
      }
      if ((dx === 0 && dz === 0) || lineOfSight(f, p.x, p.z, tx, tz)) ex[i] = 1;
    }
  }
  if (f.key && ex[f.key.gz * f.w + f.key.gx]) g.keySeen = true;
  if (f.stairs && ex[f.stairs.gz * f.w + f.stairs.gx]) g.stairsSeen = true;
}

/** Door opening on touch with the key; stairs start the floor transition. */
export function updateDoorAndStairs(g, dt) {
  const p = g.player, d = g.door, f = g.floor;
  if (p.dead) return;
  if (d && d.state === 'closed') {
    if (Math.hypot(p.x - d.x, p.z - d.z) < 1.55) {
      if (p.hasKey) {
        d.state = 'opening';
        d.t = 0;
        sfx(g, 'doorOpen', d.x, d.z);
        shake(g, 0.5);
        message(g, f.index === FLOORS - 1 ? 'The tomb is unsealed...' : 'The seal breaks. The way up is open.');
      } else message(g, 'The door is sealed by a golden scarab. Find the key.', 'sealed', 5);
    }
  } else if (d && d.state === 'opening') {
    d.t += dt;
    if (Math.random() < 0.8) g.particles.burst(d.x + (Math.random() - 0.5) * 2, 0.1, d.z + (Math.random() - 0.5) * 2, 1, 1.5, 0.9, 0.25, [0.7, 0.58, 0.4], { a: 0.5, up: 0.4 });
    // the cell becomes passable once the slab is mostly underground
    if (d.t > DOOR_OPEN_TIME * 0.6) f.grid[d.gz * f.w + d.gx] = CELL.FLOOR;
    if (d.t >= DOOR_OPEN_TIME) d.state = 'open';
  }

  // stairs (there are none to take on the last floor: the boss is the exit)
  if (f.index < FLOORS - 1 && f.stairs && !g.transition && (!d || d.state === 'open')) {
    if (toCell(p.x) === f.stairs.gx && toCell(p.z) === f.stairs.gz && guardianAlive(g)) {
      message(g, 'The Great Sphinx bars the way up. Defeat it first!', 'sphinxBlock', 4);
    } else if (toCell(p.x) === f.stairs.gx && toCell(p.z) === f.stairs.gz) {
      sfx(g, 'stairs', p.x, p.z);
      const bonus = SCORE.floorClear * (f.index + 1) + Math.max(0, SCORE.timeBonusSeconds - g.floorTime) * SCORE.timeBonusRate;
      addScore(g, bonus, p.x, p.z);
      const gold = addGold(g, GOLD.floorClear * (f.index + 1));
      message(g, `Floor cleared: +${Math.round(bonus)} score, +${gold} gold`);
      persist(g);
      // reward: a few hit points back for every floor climbed
      const before = p.hp;
      p.hp = Math.min(p.maxHp, p.hp + REWARDS.floorHeal);
      if (p.hp > before) { message(g, `Strength returns: +${+(p.hp - before).toFixed(1)} HP`); sfx(g, 'heal', p.x, p.z, 0.7); }
      g.transition = { t: 0, next: f.index + 1 };
    }
  }
}

export function drawDoor(g, out, takeMat, anim) {
  const d = g.door;
  if (!d || d.state === 'open') return;
  const k = d.state === 'opening' ? Math.min(1, d.t / DOOR_OPEN_TIME) : 0;
  const shakeX = d.state === 'opening' ? Math.sin(g.worldTime * 50) * 0.03 : 0;
  anim.t = k; anim.move = 0; anim.attack = 0; anim.hurt = 0;
  anim.state = d.state;
  g.models.draw('door', mat4FromTRS(takeMat(), d.x + shakeX, -k * k * 3.05, d.z, d.rot), anim, out);
}
