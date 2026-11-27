// Standalone renderer demo: a small tomb room with walls, pillars, gold,
// braziers, a wandering torch-bearer and particles.
// Keys: Q/E rotate camera, 0-3 quality cap, H hurt, F flash, D desaturate,
//       S toggle torch shadow, Z/X zoom.

import { createRenderer } from './renderer.js';
import { GeomBuilder } from '../core/geom.js';
import { MATERIALS, THEMES } from '../core/materials.js';
import { mat4, mat4FromTRS, damp } from '../core/math.js';

const canvas = document.getElementById('gl');
const info = document.getElementById('info');
const label = document.getElementById('label');
const renderer = createRenderer(canvas);

function onResize() {
  renderer.resize(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1);
}
window.addEventListener('resize', onResize);
onResize();

const theme = THEMES[0];
const W = 12; // room size in tiles
const T = 2;
// 1 = wall
const map = [];
for (let z = 0; z < W; z++) {
  for (let x = 0; x < W; x++) {
    const edge = x === 0 || z === 0 || x === W - 1 || z === W - 1;
    const inner = (x === 6 && z > 2 && z < 6) || (z === 8 && x > 1 && x < 5);
    map.push(edge || inner ? 1 : 0);
  }
}
const isWall = (x, z) => x < 0 || z < 0 || x >= W || z >= W || map[z * W + x] === 1;

// ---- static geometry, one mesh per material
const floorB = new GeomBuilder();
const wallB = new GeomBuilder();
const stoneB = new GeomBuilder();
const goldB = new GeomBuilder();
const sandB = new GeomBuilder();
const bronzeB = new GeomBuilder();
const white = [1, 1, 1];

for (let z = 0; z < W; z++) {
  for (let x = 0; x < W; x++) {
    const cx = x * T + 1, cz = z * T + 1;
    if (isWall(x, z)) {
      wallB.box(cx, 1.5, cz, 2, 3, 2, white, null, {
        bottom: false,
        px: !isWall(x + 1, z), nx: !isWall(x - 1, z), pz: !isWall(x, z + 1), nz: !isWall(x, z - 1),
      });
    } else {
      floorB.box(cx, -0.1, cz, 2, 0.2, 2, white, null, { bottom: false, px: false, nx: false, pz: false, nz: false });
    }
  }
}
// pillars
for (const [px, pz] of [[9, 13], [15, 13], [9, 19], [15, 19]]) {
  stoneB.box(px, 0.15, pz, 1.2, 0.3, 1.2, [0.9, 0.85, 0.8]);
  wallB.cylinder(px, 0.3, pz, 0.45, 0.4, 2.4, white, null, 10);
  stoneB.box(px, 2.85, pz, 1.1, 0.3, 1.1, [0.9, 0.85, 0.8]);
}
// sand drift in a corner
sandB.box(19, 0.03, 5, 6, 0.06, 6, white, null, { bottom: false });
// treasure: gold chest and coin pile
goldB.box(12, 0.35, 20, 1.2, 0.7, 0.8, white);
for (let i = 0; i < 14; i++) {
  const a = i * 2.4, r = 0.3 + (i % 4) * 0.15;
  goldB.sphere(13.6 + Math.cos(a) * r, 0.12, 19.6 + Math.sin(a) * r, 0.16, white, null, 4, 6);
}
// braziers
const braziers = [[4, 4], [20, 20], [4, 20]];
for (const [bx, bz] of braziers) {
  bronzeB.cylinder(bx, 0, bz, 0.25, 0.18, 0.9, white, null, 8);
  bronzeB.cylinder(bx, 0.9, bz, 0.25, 0.45, 0.3, white, null, 8);
}

const staticDraws = [
  [floorB, MATERIALS.sandstoneFloor],
  [wallB, MATERIALS.sandstoneWall],
  [stoneB, MATERIALS.darkStone],
  [goldB, MATERIALS.gold],
  [sandB, MATERIALS.sand],
  [bronzeB, MATERIALS.bronze],
].map(([b, material]) => ({ mesh: renderer.createMesh(b.build()), material, model: mat4() }));

// ---- dynamic meshes
const flameMesh = renderer.createMesh(new GeomBuilder().sphere(0, 0, 0, 0.22, white, null, 5, 8, 1.6).build());
const orbMesh = renderer.createMesh(new GeomBuilder().sphere(0, 0, 0, 0.3, white, null, 6, 10).build());
const bodyB = new GeomBuilder();
bodyB.box(0, 0.55, 0, 0.5, 1.1, 0.32, [0.8, 0.75, 0.62]);
bodyB.sphere(0, 1.3, 0, 0.2, [0.62, 0.42, 0.3], null, 5, 8);
bodyB.cylinder(0, 1.42, 0, 0.32, 0.18, 0.12, [0.55, 0.42, 0.25], null, 10); // hat
const bodyMesh = renderer.createMesh(bodyB.build());
const eyeMesh = renderer.createMesh(new GeomBuilder().box(0, 1.33, 0.19, 0.22, 0.05, 0.03, white).build());
const torchMesh = renderer.createMesh(new GeomBuilder().cylinder(0, 0, 0, 0.04, 0.05, 0.7, white, null, 6).build());

// ---- particles (CPU sim)
const MAXP = 1500;
const pdata = new Float32Array(MAXP * 8);
const pvel = new Float32Array(MAXP * 4); // vx, vy, vz, life
let pcount = 0;
function emit(x, y, z, vx, vy, vz, size, r, g, b, life) {
  if (pcount >= MAXP) return;
  const i = pcount++;
  pdata.set([x, y, z, size, r, g, b, 1], i * 8);
  pvel.set([vx, vy, vz, life], i * 4);
}
function stepParticles(dt) {
  for (let i = 0; i < pcount; i++) {
    const o = i * 8, v = i * 4;
    pvel[v + 3] -= dt;
    if (pvel[v + 3] <= 0) {
      // swap-remove
      pcount--;
      pdata.copyWithin(o, pcount * 8, pcount * 8 + 8);
      pvel.copyWithin(v, pcount * 4, pcount * 4 + 4);
      i--;
      continue;
    }
    pdata[o] += pvel[v] * dt;
    pdata[o + 1] += pvel[v + 1] * dt;
    pdata[o + 2] += pvel[v + 2] * dt;
    pdata[o + 7] = Math.min(1, pvel[v + 3] * 1.5);
  }
}
// dust motes everywhere
for (let i = 0; i < 160; i++) {
  emit(2 + Math.random() * 20, 0.3 + Math.random() * 2.5, 2 + Math.random() * 20, (Math.random() - 0.5) * 0.1, 0.02, (Math.random() - 0.5) * 0.1, 0.05, 0.5, 0.42, 0.3, 1e9);
}

// ---- input
const keys = new Set();
const state = { yaw: Math.PI / 4, height: 9, hurt: 0, flash: 0, desat: 0, shadow: true };
window.addEventListener('keydown', (e) => {
  keys.add(e.key.toLowerCase());
  const k = e.key.toLowerCase();
  if (k >= '0' && k <= '3') renderer.setQuality(Number(k));
  if (k === 'h') state.hurt = 1;
  if (k === 'f') state.flash = 1;
  if (k === 'd') state.desat = state.desat > 0.5 ? 0 : 1;
  if (k === 's') state.shadow = !state.shadow;
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));

// ---- loop
let last = performance.now();
let time = 0;
let fpsAvg = 60;
const tmp = mat4();

function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  time += dt;
  fpsAvg += (1 / Math.max(dt, 1e-3) - fpsAvg) * 0.05;
  if (keys.has('q')) state.yaw -= dt * 1.2;
  if (keys.has('e')) state.yaw += dt * 1.2;
  if (keys.has('z')) state.height = Math.max(4, state.height - dt * 6);
  if (keys.has('x')) state.height = Math.min(18, state.height + dt * 6);
  state.hurt = damp(state.hurt, 0, 3, dt);
  state.flash = damp(state.flash, 0, 6, dt);

  // torch-bearer walks a figure-eight around the pillars
  const px = 12 + Math.sin(time * 0.35) * 6.5;
  const pz = 15 + Math.sin(time * 0.7) * 4.5;
  const heading = Math.atan2(Math.cos(time * 0.35) * 6.5 * 0.35, Math.cos(time * 0.7) * 4.5 * 0.7);
  const flicker = 1 + Math.sin(time * 17) * 0.05 + Math.sin(time * 29.3) * 0.04;
  const tx = px + Math.cos(heading) * 0.35, tz = pz - Math.sin(heading) * 0.35;

  const draws = staticDraws.slice();
  draws.push({ mesh: bodyMesh, material: MATERIALS.cloth, model: mat4FromTRS(mat4(), px, 0, pz, heading) });
  draws.push({ mesh: eyeMesh, material: MATERIALS.eyeGlow, model: mat4FromTRS(mat4(), px, 0, pz, heading) });
  draws.push({ mesh: torchMesh, material: MATERIALS.wood, model: mat4FromTRS(mat4(), tx, 0.9, tz, 0) });
  draws.push({ mesh: flameMesh, material: MATERIALS.flame, model: mat4FromTRS(mat4(), tx, 1.72, tz, 0, 0.6) });
  for (const [bx, bz] of braziers) {
    draws.push({ mesh: flameMesh, material: MATERIALS.flame, model: mat4FromTRS(mat4(), bx, 1.35, bz, time * 2, 1.1, 1.1 + Math.sin(time * 9 + bx) * 0.15) });
  }
  const orbY = 1.3 + Math.sin(time * 2) * 0.2;
  draws.push({ mesh: orbMesh, material: MATERIALS.keyGlow, model: mat4FromTRS(tmp.slice(), 18, orbY, 9, 0) });

  // particles: embers from flames
  if (Math.random() < dt * 40) emit(tx + (Math.random() - 0.5) * 0.1, 1.8, tz + (Math.random() - 0.5) * 0.1, (Math.random() - 0.5) * 0.3, 0.8 + Math.random() * 0.6, (Math.random() - 0.5) * 0.3, 0.07, 3, 1.4, 0.4, 0.6 + Math.random() * 0.5);
  for (const [bx, bz] of braziers) {
    if (Math.random() < dt * 30) emit(bx + (Math.random() - 0.5) * 0.4, 1.4, bz + (Math.random() - 0.5) * 0.4, (Math.random() - 0.5) * 0.4, 1 + Math.random(), (Math.random() - 0.5) * 0.4, 0.1, 3.5, 1.5, 0.4, 0.5 + Math.random() * 0.6);
  }
  if (Math.random() < dt * 20) emit(18 + (Math.random() - 0.5) * 0.6, orbY, 9 + (Math.random() - 0.5) * 0.6, 0, 0.3, 0, 0.12, 1.5, 1.1, 0.3, 1.2);
  stepParticles(dt);

  const lights = [
    { pos: [tx, 2.0, tz], color: theme.torch, intensity: 3.2 * flicker, range: 10, shadow: state.shadow },
    ...braziers.map(([bx, bz], i) => ({ pos: [bx, 1.5, bz], color: [1, 0.5, 0.18], intensity: 2.2 * (1 + Math.sin(time * 13 + i) * 0.06), range: 7, shadow: false })),
    { pos: [18, orbY, 9], color: [1, 0.75, 0.3], intensity: 1.2, range: 4, shadow: false },
  ];

  renderer.render({
    time,
    camera: { target: [px, 0.8, pz], height: state.height, pitch: 0.82, yaw: state.yaw },
    draws,
    lights,
    ambient: { sky: theme.sky, ground: theme.ground },
    particles: { count: pcount, data: pdata },
    fog: { color: [0.02, 0.016, 0.012], density: 0.04 },
    fx: { hurt: state.hurt, flash: state.flash, fade: Math.min(1, time * 0.8), desat: state.desat, shake: state.hurt * 0.6 },
  });

  const [lx, ly, vis] = renderer.worldToScreen([18, orbY + 0.5, 9]);
  label.style.display = vis ? 'block' : 'none';
  label.style.left = `${lx}px`;
  label.style.top = `${ly}px`;
  const s = renderer.stats;
  info.textContent = `fps ${fpsAvg.toFixed(0)}  quality ${s.level}/${s.maxLevel}  ${s.width}x${s.height}  float:${s.floatTargets}\n` +
    `Q/E rotate  Z/X zoom  0-3 quality  H hurt  F flash  D desat  S shadow(${state.shadow ? 'on' : 'off'})`;
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
