// Model gallery: every model in a row on a sandstone floor, using the real
// renderer. Open src/models/gallery.html from a static server.

import { createRenderer } from '../render/renderer.js';
import { createModels } from './models.js';
import { GeomBuilder } from '../core/geom.js';
import { MATERIALS } from '../core/materials.js';
import { mat4, mat4FromTRS } from '../core/math.js';

const canvas = document.getElementById('c');
const renderer = createRenderer(canvas);
const models = createModels(renderer);
// One slot per model, plus extra slots for fixed variants (pot shapes, a
// sleeping mummy) so they can be compared side by side.
const EXTRA = { pot: ['v1', 'v2'], mummy: ['sleep', 'lurch'] };
const slots = [];
for (const n of models.names) {
  slots.push({ name: n, state: null, label: n });
  for (const st of EXTRA[n] || []) slots.push({ name: n, state: st, label: n + ' ' + st });
}
const names = slots.map((s) => s.name);
const SPACING = 2.6;

const floorGeom = new GeomBuilder().box(((names.length - 1) * SPACING) / 2, -0.05, 0, names.length * SPACING + 4, 0.1, 8, [1, 1, 1]).build();
const floorMesh = renderer.createMesh(floorGeom);
const ident = mat4();

const STATES = ['', 'wake', 'lurch', 'windup', 'attack2', 'attack3', 'phase2', 'phase3', 'opening', 'water', 'sand', 'storm', 'curse', 'rise', 'dead'];
const view = { x: 0, height: 4, walk: false, attackT: -1, hurtT: -1, stateIdx: 0 };

addEventListener('keydown', (e) => {
  if (e.key === 'ArrowLeft') view.x -= SPACING;
  if (e.key === 'ArrowRight') view.x += SPACING;
  if (e.key === 'm' || e.key === 'M') view.walk = !view.walk;
  if (e.key === 'a' || e.key === 'A') view.attackT = 0;
  if (e.key === 'h' || e.key === 'H') view.hurtT = 0;
  if (e.key === 's' || e.key === 'S') view.stateIdx = (view.stateIdx + 1) % STATES.length;
  if (e.key === '+' || e.key === '=') view.height = Math.max(2, view.height - 1);
  if (e.key === '-') view.height += 1;
});

function resize() {
  renderer.resize(innerWidth, innerHeight, devicePixelRatio || 1);
}
addEventListener('resize', resize);
resize();

const labelsEl = document.getElementById('labels');
const labelEls = [];
names.forEach(() => {
  const el = document.createElement('div');
  el.className = 'label';
  el.textContent = slots[labelEls.length].label;
  labelsEl.appendChild(el);
  labelEls.push(el);
});

const mats = names.map(() => mat4());
const slotAnim = { t: 0, move: 0, attack: 0, hurt: 0, state: '' };
const frame = {
  time: 0,
  camera: { target: [0, 0.8, 0], height: 4, pitch: 0.82, yaw: 0 },
  draws: [],
  lights: [],
  ambient: { sky: [0.12, 0.1, 0.09], ground: [0.05, 0.04, 0.03] },
  particles: { count: 0, data: new Float32Array(8) },
  fog: { color: [0.08, 0.06, 0.045], density: 0.01 },
  fx: { hurt: 0, flash: 0, fade: 1, desat: 0, shake: 0 },
};

let last = performance.now();
function tick(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  frame.time += dt;
  if (view.attackT >= 0) { view.attackT += dt / 0.9; if (view.attackT > 1) view.attackT = -1; }
  if (view.hurtT >= 0) { view.hurtT += dt / 0.4; if (view.hurtT > 1) view.hurtT = -1; }

  const anim = {
    t: frame.time,
    move: view.walk ? 1 : 0,
    attack: view.attackT > 0 ? view.attackT : 0,
    hurt: view.hurtT > 0 ? 1 - view.hurtT : 0,
    state: STATES[view.stateIdx],
  };
  frame.camera.target[0] = view.x;
  frame.camera.height = view.height;

  models.beginFrame();
  frame.draws.length = 0;
  frame.draws.push({ mesh: floorMesh, material: MATERIALS.sandstoneFloor, model: ident });
  names.forEach((n, i) => {
    const y = n === 'arrow' || n === 'orb' ? 1.0 : 0;
    const st = slots[i].state;
    if (st) { slotAnim.t = anim.t; slotAnim.move = st === 'lurch' ? 1 : anim.move; slotAnim.attack = anim.attack; slotAnim.hurt = anim.hurt; slotAnim.state = st; }
    models.draw(n, mat4FromTRS(mats[i], i * SPACING, y, 0, 0), st ? slotAnim : anim, frame.draws);
  });
  frame.lights.length = 0;
  frame.lights.push({ pos: [view.x + 1.5, 3, 2.5], color: [1, 0.6, 0.3], intensity: 5, range: 12, shadow: true });
  frame.lights.push({ pos: [view.x - 4, 2.5, 1.5], color: [0.5, 0.7, 1], intensity: 2.5, range: 10, shadow: false });
  renderer.render(frame);

  names.forEach((n, i) => {
    const [x, y, vis] = renderer.worldToScreen([i * SPACING, -0.2, 0.8]);
    labelEls[i].style.display = vis ? '' : 'none';
    labelEls[i].style.left = `${x}px`;
    labelEls[i].style.top = `${y}px`;
  });
  requestAnimationFrame(tick);
}
requestAnimationFrame(tick);
