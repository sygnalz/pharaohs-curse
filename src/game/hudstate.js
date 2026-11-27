// Packs gameplay state into the HudState object the HUD draws (CONTRACT §5).
// One object is reused every frame.

import { FLOORS } from './tuning.js';
import { bossHud } from './boss.js';
import { sphinxHud } from './sphinx.js';
import { toCell } from './grid.js';
import { blessingHud } from './blessings.js';
import { cutsceneHud } from './cutscene.js';
import { pharaohFor } from './pharaohs.js';

export function createHudStateBuilder() {
  const playerCell = { gx: 0, gz: 0 };
  const floorInfo = { index: 0, total: FLOORS, name: '', w: 0, h: 0, grid: null, explored: null, player: playerCell, key: null, stairs: null, door: null };
  const playerInfo = { hp: 6, maxHp: 6, oil: 100, maxOil: 100, jars: 0, hasKey: false, dashReady: 1, stamina: 100, maxStamina: 100, sprinting: false, exhausted: false, blessings: [] };
  const labels = [];
  const state = {
    screen: 'title', title: "Pharaoh's Curse", seed: 0,
    floor: floorInfo, player: playerInfo, boss: null,
    score: 0, time: 0, messages: [], labels, intro: 0, touch: false,
    gold: 0, runGold: 0, pyramid: 1, menu: false,
  };

  function build(g, introTime) {
    state.screen = g.screen;
    state.seed = g.runSeed;
    state.touch = !!g.input?.isTouch;
    state.score = g.score;
    state.gold = g.save ? g.save.gold : 0;
    state.runGold = g.runGold;
    state.pyramid = g.pyramid;
    state.ruler = pharaohFor(g.pyramid || 1).name;
    state.dev = !!(g.dev && g.dev.god);
    state.menu = !!g.menu;
    state.time = g.time;
    state.messages = g.messages;
    state.intro = g.screen === 'floorIntro' ? Math.min(1, g.screenTime / introTime) : g.screen === 'playing' ? 1 : 0;

    const f = g.floor;
    if (f) {
      floorInfo.index = f.index ?? g.floorIndex;
      floorInfo.name = f.theme?.name || '';
      floorInfo.accent = f.theme?.accent || null;
      floorInfo.w = f.w; floorInfo.h = f.h;
      floorInfo.grid = f.grid;
      floorInfo.explored = g.explored;
      floorInfo.key = g.keySeen && g.player && !g.player.hasKey ? f.key : null;
      // floor 7 has no real stairs (world puts the boss there), so hide them
      floorInfo.stairs = g.stairsSeen && f.index < FLOORS - 1 ? f.stairs : null;
      floorInfo.door = f.door || null;
    }
    const p = g.player;
    if (p) {
      playerCell.gx = toCell(p.x); playerCell.gz = toCell(p.z);
      // exact position in tile units, so the zoomed minimap can scroll smoothly
      playerCell.fx = p.x / 2; playerCell.fz = p.z / 2;
      playerInfo.hp = p.hp; playerInfo.maxHp = p.maxHp;
      playerInfo.oil = p.oil; playerInfo.maxOil = p.maxOil;
      playerInfo.jars = p.jars; playerInfo.hasKey = p.hasKey;
      playerInfo.dashReady = 1 - Math.min(1, p.dashCd / 0.8);
      playerInfo.stamina = p.stamina; playerInfo.maxStamina = p.maxStamina;
      playerInfo.sprinting = p.sprinting; playerInfo.exhausted = p.exhausted;
      playerInfo.blessings = blessingHud(p);
    }
    state.cutscene = g.screen === 'cutscene' ? cutsceneHud(g) : null;
    state.boss = g.screen === 'playing' || g.screen === 'paused' ? bossHud(g) || sphinxHud(g) : null;

    // world-space floating text → CSS pixels via the last rendered camera
    labels.length = 0;
    if (g.screen === 'playing' && g.renderer?.worldToScreen) {
      for (const l of g.labels) {
        const s = g.renderer.worldToScreen([l.x, l.y, l.z]);
        if (!s || !s[2]) continue;
        labels.push({ x: s[0], y: s[1], text: l.text, color: l.color, age: l.age, alpha: Math.max(0, 1 - l.age / 1.2) });
      }
    }
    return state;
  }

  return { build };
}
