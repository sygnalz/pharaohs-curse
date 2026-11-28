// Node self-test for the model library: node src/models/selftest.mjs
// Uses a fake renderer, draws every model with a range of anim values and
// checks the output against the contract. Also prints each model's posed
// bounding box next to size() as a sanity check.

import { createModels } from './models.js';
import { MATERIALS } from '../core/materials.js';
import { mat4FromTRS } from '../core/math.js';

let failures = 0;
const fail = (msg) => { failures++; console.error('FAIL:', msg); };

// Fake renderer: validates geometry and returns a counter handle.
let meshCount = 0;
const renderer = {
  createMesh(geom) {
    const n = geom.positions.length / 3;
    if (!Number.isInteger(n) || n === 0) fail('bad position count');
    if (geom.normals.length !== n * 3 || geom.colors.length !== n * 3 || geom.uvs.length !== n * 2) fail('attribute length mismatch');
    if (geom.indices.length % 3) fail('index count not multiple of 3');
    for (const i of geom.indices) if (i >= n) { fail('index out of range'); break; }
    for (const arr of [geom.positions, geom.normals, geom.uvs, geom.colors]) {
      for (const v of arr) if (!Number.isFinite(v)) { fail('non-finite vertex data'); break; }
    }
    return { id: ++meshCount, positions: geom.positions, tris: geom.indices.length / 3 };
  },
};

const models = createModels(renderer);
const matFields = Object.keys(MATERIALS.sandstoneFloor); // color roughness metalness emissive pattern blend
const names = ['player', 'mummy', 'bat', 'scarab', 'cobra', 'sphinx', 'dog', 'dog_statue', 'cat', 'cat_statue', 'spirit_fire', 'spirit_water', 'spirit_sand', 'spirit_storm',
  'pharaoh', 'pharaoh_khufu', 'pharaoh_djoser', 'pharaoh_hatshepsut', 'pharaoh_akhenaten', 'pharaoh_tutankhamun', 'pharaoh_ramesses', 'key', 'door', 'arrow', 'jar', 'oil', 'treasure', 'orb', 'sarcophagus_lid', 'pot', 'heart', 'scorpion', 'priest', 'locusts', 'croc', 'bennu', 'ushabti', 'anubis'];

for (const n of names) if (!models.has(n)) fail(`missing model ${n}`);
if (models.has('nope')) fail('has() true for unknown');
if (models.draw('nope', mat4FromTRS(new Float32Array(16), 0, 0, 0), {}, []) !== 0) fail('unknown model drew');

const states = ['', 'idle', 'run', 'attack1', 'attack2', 'attack3', 'dash', 'dead', 'sleep', 'rise', 'crumble', 'windup', 'lunge', 'recover',
  'slamWind', 'orbWind', 'summon', 'cast', 'closed', 'open', 'phase2', 'phase3', 'opening', 'wind', 'sting', 'throw', 'flee', 'bite', 'dive', 'slam', 'thrust', 'sink', 'bogus-state',
  'fire', 'water', 'sand', 'storm', 'curse', 'wake', 'walk', 'lurch', 'chase', 'attack', 'v0', 'v1', 'v2'];
const anims = [];
for (const t of [0, 0.37, 1.9, 12.345]) {
  for (const move of [0, 0.5, 1]) {
    for (const attack of [0, 0.15, 0.3, 0.42, 0.6, 0.9, 1]) {
      for (const hurt of [0, 0.7]) for (const state of states) anims.push({ t, move, attack, hurt, state });
    }
  }
}
anims.push({}); // all defaults
anims.push({ t: 3, phase: 1.2, tint: [0.5, 0.5, 1] });

const world = mat4FromTRS(new Float32Array(16), 3, 0, -2, 0.7, 1);
let totalDraws = 0;
const rows = [];
for (const name of names) {
  const out = [];
  let minDraws = Infinity;
  for (const anim of anims) {
    models.beginFrame();
    out.length = 0;
    const c = models.draw(name, world, anim, out);
    if (c !== out.length) fail(`${name}: returned count ${c} != pushed ${out.length}`);
    minDraws = Math.min(minDraws, c);
    totalDraws += c;
    for (const d of out) {
      if (!d.mesh || typeof d.mesh.id !== 'number') fail(`${name}: bad mesh`);
      if (!(d.model instanceof Float32Array) || d.model.length !== 16) fail(`${name}: bad matrix`);
      else for (const v of d.model) if (!Number.isFinite(v)) { fail(`${name}: non-finite matrix ${JSON.stringify(anim)}`); break; }
      for (const f of matFields) if (!(f in d.material)) fail(`${name}: material missing ${f}`);
      if (!Array.isArray(d.material.color) || d.material.color.length !== 3) fail(`${name}: material color`);
      if (!Array.isArray(d.material.emissive) || d.material.emissive.length !== 3) fail(`${name}: material emissive`);
      if (d.material.blend !== 'opaque' && d.material.blend !== 'add') fail(`${name}: blend`);
      if (d.tint !== undefined && (d.tint.length !== 3 || !d.tint.every(Number.isFinite))) fail(`${name}: bad tint`);
      if (d.emissiveBoost !== undefined && !(Number.isFinite(d.emissiveBoost) && d.emissiveBoost > 0)) fail(`${name}: bad boost`);
    }
    if (anim.hurt > 0 && c > 0 && !out[0].tint) fail(`${name}: hurt without tint`);
  }
  // Door draws nothing when open; everything else must always draw.
  if (minDraws === 0 && name !== 'door') fail(`${name}: produced no draws for some anim`);

  // Rest-pose bounds in model space.
  models.beginFrame();
  out.length = 0;
  models.draw(name, mat4FromTRS(new Float32Array(16), 0, 0, 0), { t: 0 }, out);
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  let tris = 0;
  for (const d of out) {
    const p = d.mesh.positions, m = d.model;
    tris += d.mesh.tris;
    for (let i = 0; i < p.length; i += 3) {
      const x = p[i], y = p[i + 1], z = p[i + 2];
      const v = [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
      for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], v[k]); hi[k] = Math.max(hi[k], v[k]); }
    }
  }
  const s = models.size(name);
  if (!(s.radius > 0 && s.height > 0)) fail(`${name}: bad size`);
  rows.push(`${name.padEnd(16)} draws ${String(out.length).padStart(3)}  tris ${String(tris).padStart(5)}  ` +
    `x ${lo[0].toFixed(2)}..${hi[0].toFixed(2)}  y ${lo[1].toFixed(2)}..${hi[1].toFixed(2)}  z ${lo[2].toFixed(2)}..${hi[2].toFixed(2)}  ` +
    `size r=${s.radius} h=${s.height}`);
}

// Round 2 specifics.
const origin = mat4FromTRS(new Float32Array(16), 0, 0, 0);
const drawsOf = (name, anim) => { models.beginFrame(); const o = []; models.draw(name, origin, anim, o); return o; };
const maxY = (draws) => {
  let y = -Infinity;
  for (const d of draws) {
    const p = d.mesh.positions, m = d.model;
    for (let i = 0; i < p.length; i += 3) y = Math.max(y, m[1] * p[i] + m[5] * p[i + 1] + m[9] * p[i + 2] + m[13]);
  }
  return y;
};
const eyeDraw = (draws) => draws.find((d) => d.material === models.materials.mummyEye);
// Mummy: ~2.0 tall hunched; eyes dim (not drawn bright) asleep / dead; flare in wake.
const mh = maxY(drawsOf('mummy', { t: 0.5 }));
if (mh < 1.85 || mh > 2.15) fail(`mummy height ${mh.toFixed(2)} not ~2.0`);
for (const state of ['sleep', 'dead']) {
  const o = drawsOf('mummy', { t: 1, state });
  if (eyeDraw(o)) fail(`mummy ${state}: bright eyes drawn`);
  if (!o.some((d) => d.material === models.materials.mummyEyeDim)) fail(`mummy ${state}: no dim eyes`);
  if (o.some((d) => d.material === models.materials.mummyHalo)) fail(`mummy ${state}: halo drawn`);
}
const wakeBoost = (w) => (eyeDraw(drawsOf('mummy', { t: 1, state: 'wake', attack: w })) || {}).emissiveBoost || 0;
if (!(wakeBoost(0.4) > 4 && wakeBoost(0.4) > wakeBoost(0.1) && wakeBoost(0.4) > wakeBoost(0.9))) fail('mummy wake eye flare does not peak near 0.4');
if (!eyeDraw(drawsOf('mummy', { t: 1, state: 'walk', move: 1 }))) fail('mummy walk: no eyes');
// Pose signatures (every part matrix y): states differ, walk animates, sleep is still.
const poseSig = (anim) => {
  const o = drawsOf('mummy', anim);
  return o.map((d) => d.model[13]).join(',');
};
if (poseSig({ t: 1, state: 'walk' }) === poseSig({ t: 1, state: 'wake', attack: 0.4 })) fail('mummy wake pose identical to walk');
if (poseSig({ t: 1, state: 'walk', move: 1 }) === poseSig({ t: 1.3, state: 'walk', move: 1 })) fail('mummy walk not animated');
if (poseSig({ t: 1, state: 'walk', move: 1 }) === poseSig({ t: 1, state: 'lurch', move: 1 })) fail('mummy lurch identical to walk');
if (poseSig({ t: 1, state: 'bogus' }) !== poseSig({ t: 1, state: 'walk' })) fail('mummy unknown state is not walk');
const sleepA = poseSig({ t: 1, state: 'sleep' }), sleepB = poseSig({ t: 7.7, state: 'sleep' });
if (sleepA !== sleepB) fail('mummy sleep pose not still');
// Pot: three distinct variants; unknown state = v0; height and radius in range.
const potMeshes = (state) => drawsOf('pot', { state }).map((d) => d.mesh.id).join(',');
if (new Set([potMeshes('v0'), potMeshes('v1'), potMeshes('v2')]).size !== 3) fail('pot variants not distinct');
if (potMeshes('') !== potMeshes('v0')) fail('pot default is not v0');
for (const v of ['v0', 'v1', 'v2']) {
  const y = maxY(drawsOf('pot', { state: v }));
  if (y < 0.55 || y > 0.92) fail(`pot ${v} height ${y.toFixed(2)}`);
}
const ps = models.size('pot'), hs = models.size('heart'), ms = models.size('mummy');
if (Math.abs(ps.radius - 0.32) > 0.01 || Math.abs(ps.height - 0.8) > 0.01) fail('pot size');
if (Math.abs(hs.radius - 0.3) > 0.01 || Math.abs(hs.height - 1.0) > 0.01) fail('heart size');
if (Math.abs(ms.height - 2.0) > 0.01) fail('mummy size');
// Heart floats and bobs.
if (drawsOf('heart', { t: 0 })[0].model[13] === drawsOf('heart', { t: 0.6 })[0].model[13]) fail('heart does not bob');
if (!drawsOf('heart', { t: 0 }).some((d) => d.material.blend === 'add')) fail('heart has no halo');

// Pool behaviour: matrices from one frame are distinct per part, and
// beginFrame() recycles them.
models.beginFrame();
const f1 = [];
models.draw('player', world, { t: 1 }, f1);
models.draw('mummy', world, { t: 1 }, f1);
const used = models.poolStats();
if (new Set(f1).size !== f1.length) fail('draw objects reused within a frame');
models.beginFrame();
const f2 = [];
models.draw('player', world, { t: 1 }, f2);
if (f2[0] !== f1[0]) fail('pool not recycled after beginFrame');
if (models.poolStats().draws >= used.draws) fail('poolStats not reset');

console.log(rows.join('\n'));
console.log(`\n${meshCount} meshes, ${totalDraws} draws checked across ${anims.length} anims x ${names.length} models.`);
if (failures) {
  console.error(`${failures} failure(s)`);
  process.exit(1);
}
console.log('models selftest: OK');
