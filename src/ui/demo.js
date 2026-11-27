// Standalone check page for input.js, hud.js and audio.js using fake game state.
// Serve the pharaohs-curse folder and open /src/ui/demo.html.

import { createInput } from './input.js';
import { createHud } from './hud.js';
import { createAudio } from '../audio/audio.js';
import { THEMES } from '../core/materials.js';

const canvas = document.getElementById('hud');
const input = createInput(document.body);
const hud = createHud(canvas);
const audio = createAudio();

// ---------- fake floor: random maze with rooms ----------
function makeFloor(index) {
  const n = [41, 37, 33, 29, 25, 23, 21][index];
  const grid = new Uint8Array(n * n);            // 0 = wall
  const carve = (x, z, v = 1) => { if (x > 0 && z > 0 && x < n - 1 && z < n - 1) grid[z * n + x] = v; };
  // Recursive-backtracker maze on odd cells.
  const stack = [[1, 1]];
  carve(1, 1);
  while (stack.length) {
    const [x, z] = stack[stack.length - 1];
    const dirs = [[2, 0], [-2, 0], [0, 2], [0, -2]].filter(([dx, dz]) => {
      const nx = x + dx, nz = z + dz;
      return nx > 0 && nz > 0 && nx < n - 1 && nz < n - 1 && grid[nz * n + nx] === 0;
    });
    if (!dirs.length) { stack.pop(); continue; }
    const [dx, dz] = dirs[(Math.random() * dirs.length) | 0];
    carve(x + dx / 2, z + dz / 2);
    carve(x + dx, z + dz);
    stack.push([x + dx, z + dz]);
  }
  for (let r = 0; r < 4; r++) {                  // a few rooms
    const rx = 2 + ((Math.random() * (n - 9)) | 0), rz = 2 + ((Math.random() * (n - 9)) | 0);
    for (let z = rz; z < rz + 5; z++) for (let x = rx; x < rx + 5; x++) carve(x, z);
  }
  const stairs = { gx: n - 2, gz: n - 2 };
  const door = { gx: n - 3, gz: n - 2 };
  carve(stairs.gx, stairs.gz, 3);
  carve(door.gx, door.gz, 2);
  carve(n - 4, n - 2);
  const key = { gx: n - 2, gz: 1 };
  carve(key.gx, key.gz);
  return { n, grid, stairs, door, key, explored: new Uint8Array(n * n) };
}

let floorIndex = 0;
let floor = makeFloor(0);
const player = { x: 1.5, z: 1.5, hp: 5, maxHp: 6, oil: 70, maxOil: 100, jars: 2, hasKey: false, dashReady: 1 };
let score = 1250, time = 0;
const messages = [];
const labels = [];
let boss = null;
let screen = 'title';
let intro = 0;
let autoCycle = false, cycleT = 0;
const SCREENS = ['title', 'playing', 'paused', 'floorIntro', 'dead', 'victory'];

function say(text) { messages.push({ text, age: 0 }); if (messages.length > 8) messages.shift(); }

function reveal() {
  const r = 4;
  const { n } = floor;
  for (let z = Math.floor(player.z) - r; z <= Math.floor(player.z) + r; z++)
    for (let x = Math.floor(player.x) - r; x <= Math.floor(player.x) + r; x++)
      if (x >= 0 && z >= 0 && x < n && z < n) floor.explored[z * n + x] = 1;
}

function setFloor(i) {
  floorIndex = (i + 7) % 7;
  floor = makeFloor(floorIndex);
  player.x = 1.5; player.z = 1.5; player.hasKey = false;
  boss = floorIndex === 6 ? { name: 'Pharaoh Neferkaten', hp: 100, maxHp: 100 } : null;
  audio.setMusic(boss ? 'boss' : 'explore', floorIndex);
  setScreen('floorIntro');
}

function setScreen(s) {
  screen = s;
  intro = 0;
  if (s === 'title') audio.setMusic('title');
  else if (s === 'victory') audio.setMusic('victory');
  else if (s === 'dead') { audio.setMusic('none'); audio.play('playerDie'); }
  else if (s === 'playing' || s === 'floorIntro') audio.setMusic(boss ? 'boss' : 'explore', floorIndex);
  refreshButtons();
}

// ---------- panel ----------
const el = (id) => document.getElementById(id);
function button(parent, label, fn) {
  const b = document.createElement('button');
  b.textContent = label;
  b.tabIndex = -1;                               // keep Space/Enter for the game, not the button
  b.addEventListener('click', (e) => { audio.unlock(); fn(e); b.blur(); });
  el(parent).appendChild(b);
  return b;
}
const screenBtns = {};
for (const s of SCREENS) screenBtns[s] = button('screens', s, () => { autoCycle = false; setScreen(s); });
const cycleBtn = button('screens', 'auto-cycle', () => { autoCycle = !autoCycle; cycleT = 0; refreshButtons(); });
function refreshButtons() {
  for (const s of SCREENS) screenBtns[s].classList.toggle('on', s === screen);
  cycleBtn.classList.toggle('on', autoCycle);
}
button('stateBtns', 'floor −', () => setFloor(floorIndex - 1));
button('stateBtns', 'floor +', () => setFloor(floorIndex + 1));
button('stateBtns', 'hurt', () => { player.hp = Math.max(0, player.hp - 0.5); audio.play('playerHurt'); });
button('stateBtns', 'heal', () => { player.hp = Math.min(player.maxHp, player.hp + 1); audio.play('heal'); });
button('stateBtns', 'oil −', () => { player.oil = Math.max(0, player.oil - 15); });
button('stateBtns', 'key', () => { player.hasKey = !player.hasKey; if (player.hasKey) { audio.play('key'); say('You found the scarab key!'); } });
button('stateBtns', 'boss', () => { boss = boss ? null : { name: 'Pharaoh Neferkaten', hp: 100, maxHp: 100 }; audio.setMusic(boss ? 'boss' : 'explore', floorIndex); });
button('stateBtns', 'boss dmg', () => { if (boss) boss.hp = Math.max(0, boss.hp - 12); });
button('stateBtns', 'reveal all', () => floor.explored.fill(1));
button('stateBtns', 'message', () => say(['A cold draft whispers…', 'The torch gutters.', 'Gold glints in the dark.', 'Something stirs in a sarcophagus.'][(Math.random() * 4) | 0]));
for (const m of ['none', 'title', 'explore', 'boss', 'victory']) button('music', m, () => audio.setMusic(m, floorIndex));
let mutedFlag = false;
button('music', 'mute', (e) => { mutedFlag = !mutedFlag; audio.setMuted(mutedFlag); e.target.classList.toggle('on', mutedFlag); });
for (const name of audio.soundNames) {
  button('sounds', name, () => {
    // Every few plays, place the sound off to one side to test panning.
    const side = Math.random() < 0.5 ? -1 : 1;
    const pos = Math.random() < 0.5 ? {} : { x: player.x * 2 + side * 6 * Math.cos(Math.PI / 4), z: player.z * 2 - side * 6 * Math.sin(Math.PI / 4) };
    audio.play(name, pos);
  });
}
el('toggle').addEventListener('click', () => el('panel').classList.toggle('hidden'));

// First gesture anywhere unlocks audio.
const unlockOnce = () => { audio.unlock(); audio.setMusic(screen === 'title' ? 'title' : 'explore', floorIndex); };
window.addEventListener('pointerdown', unlockOnce, { once: true });
window.addEventListener('keydown', unlockOnce, { once: true });

// ---------- loop ----------
function resize() {
  hud.resize(window.innerWidth, window.innerHeight, window.devicePixelRatio || 1);
}
window.addEventListener('resize', resize);
resize();

let last = performance.now();
let stepT = 0;
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  input.poll();

  if (autoCycle) {
    cycleT += dt;
    if (cycleT > 4) { cycleT = 0; setScreen(SCREENS[(SCREENS.indexOf(screen) + 1) % SCREENS.length]); }
  }

  // Menu-ish behaviour driven by real input.
  if (screen === 'title' || screen === 'dead' || screen === 'victory') {
    if (input.anyKey && !autoCycle && screen === 'title') { audio.play('uiSelect'); setScreen('floorIntro'); }
    else if (input.anyKey && !autoCycle && screen !== 'title') setScreen('title');
  } else if (screen === 'paused') {
    if (input.pause) setScreen('playing');
  } else {
    if (screen === 'floorIntro') { intro += dt / 3; if (intro >= 1 && !autoCycle) setScreen('playing'); }
    if (input.pause) setScreen('paused');
    // Move: screen stick -> world using the camera yaw (screen up = world (-sin, -cos)).
    const yaw = Math.PI / 4, sp = 4 * dt;
    const wx = input.move.x * Math.cos(yaw) - input.move.y * Math.sin(yaw);
    const wz = -input.move.x * Math.sin(yaw) - input.move.y * Math.cos(yaw);
    const nx = player.x + wx * sp, nz = player.z + wz * sp;
    const cellOk = (x, z) => floor.grid[Math.floor(z) * floor.n + Math.floor(x)] !== 0;
    if (cellOk(nx, player.z)) player.x = nx;
    if (cellOk(player.x, nz)) player.z = nz;
    if (Math.hypot(wx, wz) > 0.1) { stepT += dt; if (stepT > 0.3) { stepT = 0; audio.play('step'); } }
    audio.setListener(player.x * 2, player.z * 2);
    reveal();
    if (input.attack) {
      audio.play('swing');
      const dmg = 5 + ((Math.random() * 20) | 0);
      labels.push({ x: window.innerWidth / 2 + (Math.random() - 0.5) * 60, y: window.innerHeight / 2 - 30, text: String(dmg), color: '#ffd36a', age: 0 });
      score += dmg;
      if (boss) boss.hp = Math.max(0, boss.hp - dmg / 4);
    }
    if (input.dash) { audio.play('dash'); player.dashReady = 0; }
    if (input.use && player.jars > 0) { player.jars--; player.hp = Math.min(player.maxHp, player.hp + 2); audio.play('heal'); say('The canopic jar restores you.'); }
    player.dashReady = Math.min(1, player.dashReady + dt);
    player.oil = Math.max(0, player.oil - dt * 1.2);
    time += dt;
  }

  for (const m of messages) m.age += dt;
  for (let i = labels.length - 1; i >= 0; i--) {
    const l = labels[i];
    l.age += dt; l.y -= 40 * dt; l.alpha = 1 - l.age / 1.2;
    if (l.age > 1.2) labels.splice(i, 1);
  }

  const { n } = floor;
  hud.draw({
    screen,
    title: "Pharaoh's Curse",
    seed: 1234567,
    floor: {
      index: floorIndex, total: 7, name: THEMES[floorIndex].name, w: n, h: n,
      grid: floor.grid, explored: floor.explored,
      player: { gx: Math.floor(player.x), gz: Math.floor(player.z) },
      key: floor.explored[floor.key.gz * n + floor.key.gx] ? floor.key : null,
      stairs: floor.explored[floor.stairs.gz * n + floor.stairs.gx] ? floor.stairs : null,
      door: floor.door,
    },
    player,
    boss,
    score, time,
    messages,
    labels,
    intro: Math.min(1, intro),
    touch: input.isTouch,
  }, dt);

  el('log').textContent =
    `move  ${input.move.x.toFixed(2)}, ${input.move.y.toFixed(2)}\n` +
    `held  attack:${input.attackHeld}  touch:${input.isTouch}\n` +
    `edges ${['attack', 'dash', 'use', 'pause', 'anyKey'].filter((k) => input[k]).join(' ') || '-'}\n` +
    `last  ${lastEdges}\n` +
    `audio ${audio.unlocked ? 'running' : 'locked (click/press to unlock)'}`;
  const edges = ['attack', 'dash', 'use', 'pause'].filter((k) => input[k]);
  if (edges.length) lastEdges = edges.join(' ') + ' @ ' + (now / 1000).toFixed(2);
  requestAnimationFrame(frame);
}
let lastEdges = '-';
say('Welcome to the demo. Click a screen button or press a key.');
requestAnimationFrame(frame);
window.__demo = { input, hud, audio, setScreen, setFloor };
