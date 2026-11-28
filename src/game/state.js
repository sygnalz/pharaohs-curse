// The shared gameplay context `g`. Every system receives it, reads what it
// needs and writes its own part. Keeping it one plain object makes the data
// flow easy to follow (and easy to poke at from the browser console via
// window.__game.game.debug).

import { createParticles } from './particles.js';
import { CAMERA, PYRAMID } from './tuning.js';
import { loadSave, writeSave } from './save.js';

export function createContext({ renderer, models, input, hud, audio }) {
  return {
    renderer, models, input, hud, audio,

    screen: 'title',       // what the HUD shows: title|floorIntro|playing|paused|dead|victory
    screenTime: 0,         // seconds since the screen last changed
    unlocked: false,       // audio unlocked on first key press
    runSeed: 0,
    rng: null,             // gameplay Rng for the current floor
    time: 0,               // run time (seconds of play)
    floorTime: 0,
    worldTime: 0,          // always ticking, drives shaders and flicker
    score: 0,
    save: loadSave(),      // persistent wallet / unlocks / next-run loadout (save.js)
    runGold: 0,            // gold collected since the last title screen (all pyramids)
    pyramid: 1,            // 1 = first pyramid; higher = tougher enemies, more gold
    diff: { hp: 1, damage: 1, gold: 1 },
    saveT: 0,

    floor: null,           // FloorData from world/generate.js
    floorIndex: 0,
    meshes: [],            // [{ mesh, material }] static chunks of the current floor
    explored: null,        // Uint8Array w*h
    keySeen: false,
    stairsSeen: false,
    door: null,            // { gx, gz, x, z, rot, state: 'closed'|'opening'|'open', t }
    tombRoom: null,

    player: null,
    enemies: [],
    boss: null,
    shots: [],             // flying projectiles (arrows, bolts, orbs, sand blasts)
    rings: [],             // expanding ring waves (water spirit, boss shockwave)
    strikes: [],           // delayed lightning strikes / ground slams
    traps: [],
    pickups: [],
    pots: [],              // breakable clay pots from floor.pots (dynamic, drop hearts)
    blessings: [],         // floating ankhs granting permanent boons (blessings.js)
    movingWalls: [],       // corridor blocks that rise and sink (movingwalls.js)
    lids: [],              // sarcophagus lids over sleeping mummies
    particles: createParticles(),
    extraLights: [],       // short-lived flashes: { x,y,z, color, intensity, range, life, maxLife }

    camera: { x: 0, z: 0, height: CAMERA.height, shake: 0 },
    fx: { hurt: 0, flash: 0, fade: 0, desat: 0, shake: 0 },
    hitStop: 0,
    timeScale: 1,
    transition: null,      // { t, next } fade-out before the next floor
    dying: 0,              // seconds into the death slow-mo
    victoryT: 0,

    messages: [],          // [{ text, age }]
    labels: [],            // world-space floating text [{ x,y,z, text, color, age }]
    msgCooldown: {},       // key → time, so repeating warnings don't spam
    music: '',
  };
}

const MAX_MESSAGES = 6;

/** Push a line into the message feed. `key` rate-limits repeats. */
export function message(g, text, key = null, cooldown = 4) {
  if (key) {
    const last = g.msgCooldown[key];
    if (last !== undefined && g.worldTime - last < cooldown) return;
    g.msgCooldown[key] = g.worldTime;
  }
  g.messages.push({ text, age: 0 });
  if (g.messages.length > MAX_MESSAGES) g.messages.shift();
}

/** Floating world-space text (score popups, damage numbers). */
export function label(g, x, y, z, text, color = '#ffd27a') {
  g.labels.push({ x, y, z, text, color, age: 0 });
  if (g.labels.length > 24) g.labels.shift();
}

export function addScore(g, n, x, z) {
  g.score += Math.round(n);
  if (x !== undefined) label(g, x, 1.8, z, `+${Math.round(n)}`);
}

/** Recompute the difficulty multipliers for the current pyramid. */
export function setPyramid(g, n) {
  g.pyramid = Math.max(1, n | 0);
  const k = g.pyramid - 1;
  g.diff.hp = PYRAMID.hp ** k;
  g.diff.damage = PYRAMID.damage ** k;
  g.diff.gold = PYRAMID.gold ** k;
}

/** Gold straight into the saved wallet (kept even if you die), with a popup. */
export function addGold(g, n, x, z) {
  if (!g.save || !(n > 0)) return 0;
  const v = Math.max(1, Math.round(n * g.diff.gold * (g.goldMult || 1))); // goldMult: floor twist
  g.save.gold += v;
  g.runGold += v;
  if (x !== undefined) label(g, x, 2.2, z, `+${v}g`, '#ffd65a');
  if (g.worldTime - g.saveT > 2) persist(g);
  return v;
}

export function persist(g) {
  g.saveT = g.worldTime;
  if (g.save) writeSave(g.save);
}

export function shake(g, amount) {
  g.camera.shake = Math.min(1, Math.max(g.camera.shake, amount));
}

export function flash(g, amount) {
  g.fx.flash = Math.min(1, Math.max(g.fx.flash, amount));
}

/** A brief point light (lightning, explosions, pickups). */
export function lightFlash(g, x, y, z, color, intensity, range, life) {
  g.extraLights.push({ x, y, z, color, intensity, range, life, maxLife: life });
  if (g.extraLights.length > 12) g.extraLights.shift();
}

/** Positional sound helper; tolerant of a missing audio module. */
export function sfx(g, name, x, z, volume = 1, pitch = 1) {
  g.audio?.play?.(name, { x, z, volume, pitch: pitch * (0.94 + Math.random() * 0.12) });
}

export function ageFeeds(g, dt) {
  for (const m of g.messages) m.age += dt;
  while (g.messages.length && g.messages[0].age > 5) g.messages.shift();
  for (const l of g.labels) { l.age += dt; l.y += dt * 0.8; }
  while (g.labels.length && g.labels[0].age > 1.2) g.labels.shift();
}
