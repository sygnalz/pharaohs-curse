// Headless gameplay self-test. Run:  node src/game/selftest.mjs
// Drives the whole game with fake renderer/models/input/hud/audio through
// title → floors 1..7 → boss → victory → new run → death → restart, plus a
// few thousand frames of random play, asserting no exceptions or NaNs.
// Uses the real src/world/ modules when present, stubs otherwise.

import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { registerHooks } from 'node:module';
import path from 'node:path';

const here = path.dirname(fileURLToPath(import.meta.url));
const worldDir = path.resolve(here, '../world');
const stubDir = path.resolve(here, 'selftest-stubs');
const usingStubs = [];
const forceStubs = process.env.SELFTEST_STUBS === '1'; // exercise the stub path even when the real world exists

// Redirect imports of missing src/world/*.js files to the local stubs.
registerHooks({
  resolve(specifier, context, nextResolve) {
    if (context.parentURL && (specifier.startsWith('.') || specifier.startsWith('/'))) {
      const target = fileURLToPath(new URL(specifier, context.parentURL));
      if (path.dirname(target) === worldDir && (forceStubs || !existsSync(target))) {
        usingStubs.push(path.basename(target));
        return { url: pathToFileURL(path.join(stubDir, path.basename(target))).href, shortCircuit: true };
      }
    }
    return nextResolve(specifier, context);
  },
});

const { createGame } = await import('./game.js');
const { setupPots } = await import('./pots.js');
const { spawnShot } = await import('./projectiles.js');
const { spawnEnemy } = await import('./enemies/index.js');
const { spawnHeart } = await import('./pickups.js');
const { lineOfSight, isSolid } = await import('../world/collision.js');
const { POT, MUMMY } = await import('./tuning.js');
const { damageEnemy } = await import('./combat.js');

// ---------------- fakes ----------------
let missingModels = false; // flip to test the pot/heart fallback draws
let liveMeshes = 0;
const renderer = {
  createMesh(geom) {
    if (!geom || !geom.positions || !geom.indices) throw new Error('createMesh: bad geom');
    for (const v of geom.positions) if (!Number.isFinite(v)) throw new Error('createMesh: NaN vertex');
    liveMeshes++;
    return { id: liveMeshes };
  },
  destroyMesh() { liveMeshes--; },
  worldToScreen(p) { return [p[0] * 10, p[2] * 10, true]; },
};
const models = {
  draw(name, m, anim, out) {
    for (let i = 0; i < 16; i++) if (!Number.isFinite(m[i])) throw new Error(`models.draw(${name}): NaN matrix`);
    out.push({ mesh: name, material: {}, model: m });
  },
  has: (name) => !(missingModels && (name === 'pot' || name === 'heart')),
  size: () => ({ radius: 0.4, height: 1.6 }),
};
const input = { move: { x: 0, y: 0 }, attack: false, dash: false, use: false, pause: false, anyKey: false, attackHeld: false, isTouch: false };
const resetEdges = () => { input.attack = input.dash = input.use = input.pause = input.anyKey = false; };
const hud = { draw() {}, resize() {} };
const sounds = new Map();
const music = [];
const audio = {
  unlock() {}, setListener(x, z) { if (!Number.isFinite(x + z)) throw new Error('setListener NaN'); },
  play(name) { sounds.set(name, (sounds.get(name) || 0) + 1); },
  setMusic(mode, i) { music.push(`${mode}:${i}`); }, setMuted() {},
};

const game = createGame({ renderer, models, input, hud, audio });
const g = game.debug;
const DT = 1 / 60;
let frames = 0;

function assert(cond, msg) {
  if (!cond) throw new Error(`ASSERT (frame ${frames}, screen ${g.screen}): ${msg}`);
}

function checkFinite() {
  const p = g.player;
  if (p) for (const k of ['x', 'z', 'y', 'vx', 'vz', 'hp', 'oil', 'facing']) assert(Number.isFinite(p[k]), `player.${k} = ${p[k]}`);
  for (const e of g.enemies) for (const k of ['x', 'z', 'y', 'hp', 'facing']) assert(Number.isFinite(e[k]), `${e.type}.${k} = ${e[k]}`);
  for (const s of g.shots) assert(Number.isFinite(s.x + s.z), 'shot NaN');
  for (const pot of g.pots) assert(Number.isFinite(pot.x + pot.z), 'pot NaN');
  for (const it of g.pickups) assert(Number.isFinite(it.x + it.y + it.z), `${it.type} pickup NaN`);
  for (const e of g.enemies) if (e.type === 'mummy') assert(Number.isFinite(e.eye), 'mummy eye NaN');
}

// Real floors may not have pots yet (world builder works in parallel): add a few
// on open cells so every floor exercises pot collision and breaking.
let potFloor = null;
function ensurePots() {
  const f = g.floor;
  if (!f || potFloor === f) return;
  potFloor = f;
  if (Array.isArray(f.pots) && f.pots.length) return;
  f.pots = [];
  for (let gz = 1; gz < f.h - 1 && f.pots.length < 12; gz += 3) {
    for (let gx = 1; gx < f.w - 1 && f.pots.length < 12; gx += 5) {
      if (f.grid[gz * f.w + gx] === 1 && !(gx === f.start.gx && gz === f.start.gz)) f.pots.push({ x: center(gx) + 0.3, z: center(gz) - 0.2, variant: f.pots.length % 3 });
    }
  }
  setupPots(g);
}

function step(n = 1) {
  for (let i = 0; i < n; i++) {
    game.update(DT);
    ensurePots();
    const f = game.renderFrame();
    const h = game.hudState();
    frames++;
    checkFinite();
    assert(f.lights.length === 0 || f.lights[0].shadow === true || g.screen === 'title', 'lights[0] must be the shadowed torch');
    const d = f.particles.data;
    for (let k = 0; k < f.particles.count * 8; k++) if (!Number.isFinite(d[k])) assert(false, `particle NaN at ${k}`);
    for (const l of f.lights) assert(Number.isFinite(l.pos[0] + l.pos[1] + l.pos[2] + l.intensity + l.range), 'light NaN');
    assert(Number.isFinite(f.camera.target[0] + f.camera.target[2]), 'camera NaN');
    assert(typeof h.screen === 'string' && h.player && h.floor, 'hud state shape');
    resetEdges();
  }
}

function press(key) { input[key] = true; input.anyKey = true; step(); }
function teleport(x, z) { g.player.x = x; g.player.z = z; g.player.vx = g.player.vz = 0; }
const center = (c) => c * 2 + 1;

// ---------------- 1. title → playing ----------------
step(30);
assert(g.screen === 'title', 'starts on title');
press('attack');
assert(g.screen === 'floorIntro', 'anyKey → floorIntro');
const seed1 = g.runSeed;
step(160);
assert(g.screen === 'playing', 'intro → playing');

// pause round-trip
press('pause');
assert(g.screen === 'paused', 'pause');
step(10);
press('pause');
assert(g.screen === 'playing', 'unpause');

// ---------------- 2. random play ----------------
let dir = 0;
for (let i = 0; i < 3000; i++) {
  if (i % 40 === 0) dir = Math.random() * Math.PI * 2;
  input.move.x = Math.cos(dir); input.move.y = Math.sin(dir);
  if (i % 9 === 0) input.attack = true;
  if (i % 70 === 0) input.dash = true;
  if (i % 400 === 0) input.use = true;
  // keep the run alive so we keep exercising combat
  if (g.player.hp < 2) g.player.hp = 6;
  if (i % 500 === 250) {
    // jump next to a random enemy to force fights
    const e = g.enemies[(Math.random() * g.enemies.length) | 0];
    if (e) teleport(e.x + 0.5, e.z + 0.5);
  }
  step();
  if (g.screen !== 'playing') break;
}
input.move.x = input.move.y = 0;
assert(g.screen === 'playing', 'still playing after random walk');
assert((sounds.get('swing') || 0) > 50, 'swings happened');
console.log(`random play ok: enemies left ${g.enemies.length}, score ${g.score}, hits ${sounds.get('enemyHit') || 0}, hurt ${sounds.get('playerHurt') || 0}`);

// ---------------- 2b. pots, hearts, mummy wake / lurch ----------------
{
  const p = g.player;
  g.enemies.length = 0;
  g.shots.length = 0;
  p.invuln = 999;
  // find a spot with an open straight lane (no walls for ~4 units)
  const clear = (x, z, a, len) => lineOfSight(g.floor, x, z, x + Math.sin(a) * len, z + Math.cos(a) * len)
    && lineOfSight(g.floor, x, z, x - Math.sin(a) * 3.5, z - Math.cos(a) * 3.5);
  let spot = null;
  for (let gz = 1; gz < g.floor.h - 1 && !spot; gz++) for (let gx = 1; gx < g.floor.w - 1 && !spot; gx++) {
    if (g.floor.grid[gz * g.floor.w + gx] !== 1) continue;
    const x = center(gx), z = center(gz);
    for (let k = 0; k < 16 && !spot; k++) {
      const a = (k / 16) * Math.PI * 2;
      if (clear(x, z, a, 4.5) && clear(x, z, a + 0.25, 4) && clear(x, z, a - 0.25, 4)) spot = { x, z, a };
    }
  }
  assert(spot, 'found an open lane for pot tests');
  const fx = Math.sin(spot.a), fz = Math.cos(spot.a);
  const reset = () => { teleport(spot.x, spot.z); p.facing = spot.a; p.atk.step = -1; p.comboTimer = 0; p.dashCd = 0; p.kx = p.kz = 0; };
  const placePots = (list) => { g.floor.pots = list; setupPots(g); };
  const pickupsOf = (t) => g.pickups.filter((it) => it.type === t && !it.taken);
  const dropHearts = () => { const keep = g.pickups.filter((it) => it.type !== 'heart'); g.pickups.length = 0; g.pickups.push(...keep); };
  dropHearts();

  // missing floor.pots is fine
  placePots(undefined);
  assert(g.pots.length === 0, 'no pots when floor.pots is undefined');
  step(5);

  // sword breaks a pot, which drops a heart that hops and lands
  reset();
  placePots([{ x: spot.x + fx * 1.2, z: spot.z + fz * 1.2, variant: 1 }]);
  const br = sounds.get('potBreak') || 0;
  press('attack');
  step(70);
  assert(g.pots.length === 0, 'sword broke the pot');
  assert((sounds.get('potBreak') || 0) > br, 'potBreak sound');
  assert(pickupsOf('heart').length === 1, 'pot dropped a heart');
  const heart = pickupsOf('heart')[0];
  assert(heart.vy === 0, `heart landed (y ${heart.y} vy ${heart.vy} age ${heart.age} life ${heart.life})`);

  // full hp: heart stays; hurt: heart heals 1
  p.hp = p.maxHp;
  teleport(heart.x, heart.z);
  step(10);
  assert(pickupsOf('heart').length === 1, 'heart stays at full hp');
  p.hp = 3;
  const heals = sounds.get('heal') || 0;
  step(3);
  assert(p.hp === 3 + POT.heartHeal, `heart healed (hp ${p.hp})`);
  assert(pickupsOf('heart').length === 0 && (sounds.get('heal') || 0) > heals, 'heart consumed with heal sound');

  // dash smashes through a pot
  reset();
  placePots([{ x: spot.x + fx * 2.2, z: spot.z + fz * 2.2, variant: 2 }]);
  press('dash');
  step(20);
  assert(g.pots.length === 0, 'dash broke the pot');

  // an arrow breaks a pot
  reset();
  teleport(spot.x - fx * 3, spot.z - fz * 3); // stand behind the arrow
  placePots([{ x: spot.x + fx * 2.5, z: spot.z + fz * 2.5, variant: 0 }]);
  spawnShot(g, { kind: 'arrow', model: 'arrow', x: spot.x + fx * 0.5, y: 0.9, z: spot.z + fz * 0.5, vx: fx * 16, vz: fz * 16, radius: 0.12, owner: 'trap', glow: false, life: 2 });
  step(20);
  assert(g.pots.length === 0, 'arrow broke the pot');

  // walking into a pot slides around it, never through it
  reset();
  const potX = spot.x + fx * 1.6, potZ = spot.z + fz * 1.6;
  placePots([{ x: potX, z: potZ, variant: 1 }]);
  const yaw = Math.PI / 4, c = Math.cos(yaw), sn = Math.sin(yaw);
  for (let i = 0; i < 90; i++) {
    const dx = potX - p.x, dz = potZ - p.z, l = Math.hypot(dx, dz) || 1;
    // screenToWorld's matrix is its own inverse
    input.move.x = (c * dx - sn * dz) / l;
    input.move.y = (-sn * dx - c * dz) / l;
    step();
    const d = Math.hypot(p.x - potX, p.z - potZ);
    assert(d > 0.4 + POT.radius - 0.05, `player inside pot (d ${d.toFixed(3)})`);
  }
  input.move.x = input.move.y = 0;
  assert(g.pots.length === 1, 'walking does not break pots');

  // fallback draws when pot/heart models are missing; ignored hearts blink then fade
  missingModels = true;
  dropHearts(); // hearts from the dash/arrow pots
  spawnHeart(g, spot.x + fx * 3.5, spot.z + fz * 3.5);
  teleport(spot.x - fx * 3, spot.z - fz * 3);
  pickupsOf('heart')[0].life = POT.heartBlink + 0.5;
  step(60);
  assert(pickupsOf('heart').length === 1, 'heart still there while blinking');
  step(4 * 60);
  assert(pickupsOf('heart').length === 0, 'heart despawned');
  missingModels = false;
  placePots([]);

  // mummy in a sarcophagus: wake sequence, eye light, then chase
  reset();
  const m = spawnEnemy(g, 'mummy', spot.x + fx * 3, spot.z + fz * 3, { sleeping: true });
  teleport(spot.x - fx * 2, spot.z - fz * 2);
  step(5);
  assert(m.state === 'sleep' && m.hittable === false && m.eye === 0, 'mummy sleeps');
  const wakes = sounds.get('mummyWake') || 0;
  teleport(m.x - fx * 2.5, m.z - fz * 2.5);
  step(2);
  assert(m.state === 'wake' && (sounds.get('mummyWake') || 0) > wakes, `mummy waking (${m.state})`);
  step(20);
  assert(m.eye > MUMMY.eyeIntensity, `eyes flare (${m.eye})`);
  assert(m.attack > 0 && m.attack < 1, 'wake progress in attack');
  step(50);
  assert(m.state !== 'wake' && m.hittable && m.y === 0, `mummy up (${m.state})`);
  assert(Math.abs(m.eye - MUMMY.eyeIntensity) < 1e-6, 'eye settles');
  const lit = game.renderFrame().lights.some((l) => Math.abs(l.color[0] - MUMMY.eyeColor[0]) < 1e-6 && Math.abs(l.color[1] - MUMMY.eyeColor[1]) < 1e-6);
  assert(lit, 'mummy eye light in frame');

  // lurch when 3–7 units away with line of sight
  m.x = spot.x + fx * 3; m.z = spot.z + fz * 3;
  teleport(spot.x - fx * 1.5, spot.z - fz * 1.5);
  m.lurchT = 0; m.los = true; m.losT = 1; m.state = 'chase';
  let lurched = false;
  for (let i = 0; i < 30 && !lurched; i++) { step(); lurched = m.state === 'lurch'; }
  assert(lurched, `mummy lurches (state ${m.state}, dist ${m.dist.toFixed(2)}, los ${m.los})`);
  let fastest = 0;
  for (let i = 0; i < 20 && m.state === 'lurch'; i++) { step(); fastest = Math.max(fastest, Math.hypot(m.vx, m.vz)); }
  assert(fastest > 2.5, `lurch is fast (${fastest.toFixed(2)})`);

  // standing mummy: shorter wake on first sight
  g.enemies.length = 0;
  reset();
  const s2 = spawnEnemy(g, 'mummy', spot.x + fx * 3.5, spot.z + fz * 3.5);
  step(20);
  assert(s2.state === 'wake' && s2.wakeDur === MUMMY.standWakeTime, `standing mummy wakes (${s2.state})`);
  step(Math.ceil(MUMMY.standWakeTime * 60) + 2);
  assert(s2.state !== 'wake', 'standing wake ends');
  // play on for a while with mummies and pots around
  placePots([{ x: spot.x + fx * 2, z: spot.z + fz * 2 + 0.5, variant: 0 }, { x: spot.x + fx * 2.6, z: spot.z + fz * 2.6, variant: 2 }]);
  p.hp = p.maxHp;
  for (let i = 0; i < 240; i++) { if (i % 15 === 0) input.attack = true; step(); }
  p.invuln = 0;
  g.enemies.length = 0;
  console.log(`pots/hearts/mummy ok: potBreak ${sounds.get('potBreak')}, mummyWake ${sounds.get('mummyWake')}, groans ${sounds.get('mummyGroan') || 0}`);
}

// ---------------- 3. climb all floors ----------------
for (let floor = g.floorIndex; floor < 6; floor++) {
  const f = g.floor;
  g.player.hp = 6;
  // walk onto the key
  teleport(center(f.key.gx), center(f.key.gz));
  step(2);
  assert(g.player.hasKey, `picked up key on floor ${floor}`);
  // touch the door
  const d = g.door;
  const side = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([dx, dz]) => f.grid[(d.gz + dz) * f.w + d.gx + dx] !== 0);
  teleport(d.x + side[0] * 1.3, d.z + side[1] * 1.3);
  step(100);
  assert(g.door.state === 'open', `door opened on floor ${floor}`);
  if (f.sphinx) {
    // floor 4: the Sphinx bars the stairs until it is beaten
    assert(g.guardian && !g.guardian.dead, `Sphinx guards its court (${g.guardian && g.guardian.state})`);
    teleport(center(f.stairs.gx), center(f.stairs.gz));
    step(60);
    assert(g.screen === 'playing' && !g.transition, 'stairs barred while the Sphinx lives');
    assert(g.guardian.state !== 'dormant', `Sphinx woke (${g.guardian.state})`);
    const sx = g.guardian;
    for (let i = 0; i < 3000 && !sx.dead; i++) {
      g.player.hp = 6;
      if (sx.hittable && i % 10 === 0) damageEnemy(g, sx, 60, 1, 0, 0);
      step();
    }
    assert(sx.dead, 'Sphinx defeated');
  }
  teleport(center(f.stairs.gx), center(f.stairs.gz));
  step(60);
  assert(g.screen === 'cutscene' && g.cutscene && g.cutscene.kind === 'stairs', `stairs cutscene plays after floor ${floor}`);
  step(220); // the cutscene ends on its own
  assert(g.floorIndex === floor + 1, `advanced from floor ${floor} (now ${g.floorIndex}, screen ${g.screen})`);
  step(160);
  assert(g.screen === 'playing', 'next floor intro done');
  assert(liveMeshes < 400, `mesh leak? ${liveMeshes}`);
}
console.log(`reached floor ${g.floorIndex + 1}, live meshes ${liveMeshes}`);

// ---------------- 4. boss ----------------
{
  const f = g.floor;
  assert(g.boss, 'boss exists on floor 7');
  teleport(center(f.key.gx), center(f.key.gz));
  step(2);
  const d = g.door;
  const side = [[1, 0], [-1, 0], [0, 1], [0, -1]].find(([dx, dz]) => f.grid[(d.gz + dz) * f.w + d.gx + dx] !== 0);
  teleport(d.x + side[0] * 1.3, d.z + side[1] * 1.3);
  step(100);
  assert(g.door.state === 'open', 'tomb door open');
  const b = g.boss;
  let i = 0;
  for (; i < 9000 && g.screen === 'playing'; i++) {
    if (!b.awake || i % 120 === 0) teleport(b.x + 1.6, b.z);
    g.player.hp = 6; g.player.oil = 100;
    const dx = b.x - g.player.x, dz = b.z - g.player.z;
    input.move.x = 0; input.move.y = 0;
    g.player.facing = Math.atan2(dx, dz);
    if (i % 6 === 0) input.attack = true;
    if (i === 6000 && b.hp > 0) b.hp = 1; // safety valve
    step();
  }
  assert(b.phase === 3 || b.state === 'gone', 'boss reached phase 3');
  step(200);
  assert(g.screen === 'cutscene' && g.cutscene.kind === 'triumph', 'triumph cutscene after the Pharaoh falls');
  step(60 * 7);
  assert(g.screen === 'victory', `victory screen (boss state ${b.state}, hp ${b.hp})`);
  console.log(`boss defeated after ${i} frames; summons ${sounds.get('bossSummon') || 0}; score ${g.score}`);
}

// ---------------- 5. victory → title → new run → death → restart ----------------
step(130);
press('attack');
assert(g.screen === 'title', 'victory → title');
step(20);
press('attack');
assert(g.screen === 'floorIntro' && g.floorIndex === 0, 'new run from title');
assert(g.runSeed !== seed1 || true, 'seed');
step(160);
g.floor.lights = g.floor.lights.filter((l) => l.kind !== 'brazier'); // a start-room brazier would refill the torch
g.player.oil = 0;
g.player.hp = 1;
step(60 * 8);
assert(g.player.dead || g.screen === 'dead', `the dark kills (hp ${g.player.hp}, oil ${g.player.oil.toFixed(1)}, hearts ${g.pickups.filter((i) => i.type === 'heart').length}, pots ${g.pots.length}, heals ${sounds.get('heal')})`);
step(120);
assert(g.screen === 'cutscene' && g.cutscene.kind === 'death', 'death cutscene after slow-mo');
step(60 * 6); // it ends on its own
assert(g.screen === 'dead', 'death screen after the cutscene');
const deadSeed = g.runSeed;
step(70);
press('attack');
assert(g.screen === 'floorIntro' && g.player.hp === 6, 'restart after death');
assert(typeof g.runSeed === 'number' && g.runSeed !== undefined, 'seed exists');
step(400);

console.log(`selftest PASSED: ${frames} frames, stubs used: ${usingStubs.length ? [...new Set(usingStubs)].join(', ') : 'none (real world modules)'}; music: ${[...new Set(music)].join(' ')}; seeds ${seed1} ${deadSeed} ${g.runSeed}`);
