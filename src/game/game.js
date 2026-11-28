// Gameplay entry point (CONTRACT §4). Owns the game-state machine:
//
//   title ──anyKey──▶ floorIntro (2.5 s card) ──▶ playing ⇄ paused
//                         ▲                         │
//                         └──── stairs (fade) ◀─────┤
//   dead ◀── death slow-mo ◀── hp 0 ────────────────┤
//   victory ◀── Pharaoh crumbles ◀──────────────────┘
//
// The systems themselves live in the sibling files; this one wires them
// together in a fixed update order.

import { randomSeed } from '../core/rng.js';
import { smoothstep, damp } from '../core/math.js';
import { FLOORS, STATES, BLESSINGS, SHOP, TORCH, PLAYER, SPRINT } from './tuning.js';
import { createContext, ageFeeds, message, sfx, setPyramid, persist } from './state.js';
import { blessMods } from './blessings.js';
import { loadFloor, updateExplored, updateDoorAndStairs } from './floor.js';
import { updatePlayer } from './player.js';
import { updateEnemies } from './enemies/index.js';
import { updateBoss, bossDefeated, defeatAllPharaohs } from './boss.js';
import { updateTraps } from './traps.js';
import { updatePickups } from './pickups.js';
import { updatePots } from './pots.js';
import { updateBlessings } from './blessings.js';
import { updateMovingWalls } from './movingwalls.js';
import { COLORS } from './particles.js';
import { updateProjectiles } from './projectiles.js';
import { updateCamera } from './camera.js';
import { createFrameBuilder, emitAmbient } from './frame.js';
import { createHudStateBuilder } from './hudstate.js';
import { startCutscene, updateCutscene } from './cutscene.js';
import { WEAPONS, FLOORS as FLOOR_COUNT } from './tuning.js';
import { pharaohFor, PHARAOHS } from './pharaohs.js';
import { spawnEnemy } from './enemies/index.js';
import { createBoss } from './boss.js';
import { createSphinx } from './sphinx.js';
import { killEnemy } from './combat.js';
import { freeSpotNear } from './grid.js';
import { darkFloors } from '../world/generate.js';
import { BLESSING_KINDS } from './blessings.js';
import { snapCamera } from './camera.js';
import { defeatAllSphinxes } from './sphinx.js';

const TRANSITION_TIME = 0.7; // fade-out on the stairs before the next floor

/**
 * menu: true when a DOM menu drives the title / end screens (main.js). Without
 * it (the Node self-test) any key starts a run, as in the original design.
 */
export function createGame({ renderer, models, input, hud, audio, menu = false }) {
  const g = createContext({ renderer, models, input, hud, audio });
  g.menu = menu;
  g.dev = { open: false, god: false, noclip: false, infiniteLight: false }; // dev panel (ui/devpanel.js)
  g.darkOverride = {}; // dev panel: 'runSeed:floor' -> true (dark) / false (lit)
  const frameBuilder = createFrameBuilder();
  const hudBuilder = createHudStateBuilder();

  function setScreen(s) {
    g.screen = s;
    g.screenTime = 0;
  }

  function setMusic(mode) {
    const key = `${mode}:${g.floorIndex}`;
    if (g.music === key) return;
    g.music = key;
    audio?.setMusic?.(mode, g.floorIndex);
  }

  /** The title screen shows a real (random) floor slowly drifting by. */
  function enterTitle() {
    if (g.player) recordBest();
    persist(g);
    g.runGold = 0;
    setPyramid(g, 1);
    g.runSeed = randomSeed();
    g.player = null;
    loadFloor(g, 0);
    g.fx.fade = 0;
    g.fx.desat = 0;
    g.dying = 0;
    g.transition = null;
    g.messages.length = 0;
    setScreen('title');
    setMusic('title');
  }

  function newRun() {
    setPyramid(g, 1);
    g.runGold = 0;
    g.runSeed = randomSeed();
    g.score = 0;
    g.time = 0;
    g.player = null; // fresh hp, oil, jars
    g.dying = 0;
    g.victoryT = 0;
    g.timeScale = 1;
    g.transition = null;
    g.messages.length = 0;
    g.labels.length = 0;
    g.fx.desat = 0;
    g.fx.hurt = 0;
    startFloor(0);
    applyLoadout();
  }

  /** Equip the saved weapon and use up the one-run items bought in the shop. */
  function applyLoadout() {
    const p = g.player, save = g.save;
    if (!p || !save) return;
    p.weapon = save.owned.includes(save.equipped) ? save.equipped : 'khopesh';
    const lo = save.loadout;
    let any = false;
    for (const [k, n] of Object.entries(lo.bless || {})) {
      if (!BLESSINGS[k] || !n) continue;
      p.bless[k] = Math.min(BLESSINGS[k].max, (p.bless[k] || 0) + n);
      if (k === 'vigor') { p.maxHp += BLESSINGS.vigor.hp * n; p.hp = p.maxHp; }
      any = true;
    }
    p.maxStamina = p.stamina = SPRINT.max * blessMods(p).stamina;
    if (lo.jars) { p.jars = Math.min(PLAYER.maxJars, p.jars + lo.jars); any = true; }
    if (lo.oil) { p.maxOil = p.oil = TORCH.maxOil * (1 + SHOP.oilBonus); any = true; }
    if (lo.rebirth) { p.rebirth = 1; any = true; }
    if (lo.map && g.explored) { g.explored.fill(1); any = true; }
    if (any) message(g, 'Your supplies from the bazaar are packed.');
    save.loadout = { bless: {}, jars: 0, oil: false, map: false, rebirth: false };
    persist(g);
  }

  /** After beating the Pharaoh: a new, tougher pyramid; you keep everything. */
  function continuePyramid() {
    if (g.screen !== 'victory') return;
    recordBest();
    setPyramid(g, g.pyramid + 1);
    g.runSeed = randomSeed();
    g.victoryT = 0;
    g.dying = 0;
    g.transition = null;
    g.messages.length = 0;
    g.labels.length = 0;
    g.fx.desat = 0;
    const p = g.player;
    if (p) { p.oil = p.maxOil; p.dead = false; }
    persist(g);
    // sail down the Nile to the next pyramid, then enter it
    playCutscene('nile', { pyramid: g.pyramid, floor: 0 }, () => {
      startFloor(0);
      message(g, `Pyramid ${g.pyramid}: the dead here are stronger, and richer.`);
    });
  }

  function playCutscene(kind, opts, done) {
    startCutscene(g, kind, opts, done);
    setScreen('cutscene');
  }

  function recordBest() {
    const b = g.save?.best;
    if (!b) return;
    b.score = Math.max(b.score, Math.floor(g.score));
    b.pyramid = Math.max(b.pyramid, g.pyramid);
  }

  function startFloor(index) {
    loadFloor(g, index);
    g.transition = null;
    g.fx.fade = 0;
    setScreen('floorIntro');
    setMusic('explore');
    if (index === 0) message(g, 'Find the scarab key. Keep your torch burning.');
    if (index === FLOORS - 1) {
      message(g, 'The air is cold. Something ancient sleeps here.');
      // the final floor: the gods restore you fully for the fight ahead
      const p = g.player;
      if (p && p.hp < p.maxHp) {
        p.hp = p.maxHp;
        message(g, 'The gods restore you. Your health is full.');
        g.particles.burst(p.x, 1, p.z, 30, 2.5, 1.2, 0.1, COLORS.heal, { up: 1.5, drag: 2 });
      }
    }
  }

  // ---------------- per-state update ----------------

  function simulate(dt) {
    g.time += dt;
    g.floorTime += dt;
    updatePlayer(g, dt);
    updateEnemies(g, dt);
    updateBoss(g, dt);
    updateTraps(g, dt);
    updateProjectiles(g, dt);
    updatePickups(g, dt);
    updatePots(g, dt);
    updateBlessings(g, dt);
    updateMovingWalls(g, dt);
    updateDoorAndStairs(g, dt);
    updateExplored(g, dt);
  }

  function updatePlaying(dt) {
    if (input.pause && !g.player.dead && !g.transition) { setScreen('paused'); return; }

    // stairs: fade out, then load the next floor
    if (g.transition) {
      g.transition.t += dt;
      g.fx.fade = 1 - smoothstep(0, TRANSITION_TIME, g.transition.t);
      if (g.transition.t >= TRANSITION_TIME) {
        const next = g.transition.next;
        g.transition = null;
        // climb the stairs, then a shorter title card (the cutscene already named the floor)
        playCutscene('stairs', { floor: next }, () => { startFloor(next); g.screenTime = STATES.introTime * 0.45; });
        return;
      }
    } else g.fx.fade = damp(g.fx.fade, 1, 6, dt);

    // death: slow motion, colour drains, then the death screen
    let simDt = dt;
    if (g.dying > 0) {
      g.dying += dt;
      simDt = dt * STATES.deathTimeScale;
      g.fx.desat = Math.min(0.85, g.dying / STATES.deathSlowmo);
      if (g.dying >= STATES.deathSlowmo) {
        setMusic('none');
        recordBest();
        persist(g);
        // the death cutscene, then the death screen
        playCutscene('death', { floor: g.floorIndex }, () => { setScreen('dead'); g.fx.fade = 0; });
        return;
      }
    }

    // hit-stop: freeze the simulation for a few frames on a solid hit
    if (g.hitStop > 0) { g.hitStop -= dt; return; }
    simulate(simDt);

    if (bossDefeated(g)) {
      g.victoryT += dt;
      if (g.victoryT > 0.6) {
        setMusic('victory');
        if (g.save) g.save.best.wins++;
        recordBest();
        persist(g);
        const bonus = Math.max(0, 1800 - g.time) * 2;
        g.score += Math.round(bonus);
        // the Pharaoh's spirit is freed, then the victory card
        playCutscene('triumph', { floor: g.floorIndex }, () => setScreen('victory'));
      }
    }
  }

  function update(rawDt) {
    const dt = Number.isFinite(rawDt) ? Math.min(0.05, Math.max(0, rawDt)) : 0;
    if (g.dev.open) return; // the dev panel freezes the game while it is up
    g.worldTime += dt;
    g.screenTime += dt;
    if (input.anyKey) audio?.unlock?.(); // cheap; browsers need a gesture

    switch (g.screen) {
      case 'title':
        // camera drifts over the title floor
        g.camera.x += Math.cos(g.worldTime * 0.13) * dt * 1.2;
        g.camera.z += Math.sin(g.worldTime * 0.09) * dt * 1.2;
        g.fx.fade = damp(g.fx.fade, 0.75, 1.5, dt);
        if (!g.menu && input.anyKey && g.screenTime > 0.25) { sfx(g, 'uiSelect'); newRun(); }
        break;
      case 'floorIntro':
        g.fx.fade = smoothstep(0.2, STATES.introTime, g.screenTime);
        updateExplored(g, dt);
        if (g.screenTime >= STATES.introTime) setScreen('playing');
        break;
      case 'cutscene':
        // the world keeps moving, slowly, around the fallen explorer
        if (g.cutscene && g.cutscene.kind === 'death') {
          const slow = dt * 0.3;
          updatePlayer(g, slow);
          updateEnemies(g, slow);
          updateBoss(g, slow);
          updateProjectiles(g, slow);
        }
        updateCutscene(g, dt, input.anyKey);
        break;
      case 'playing':
        updatePlaying(dt);
        break;
      case 'paused':
        // with the menu, only Esc/Start (or its Resume button) resumes; any key would fight the buttons
        if ((input.pause || (!g.menu && input.anyKey)) && g.screenTime > 0.1) { setScreen('playing'); sfx(g, 'uiSelect'); }
        break;
      case 'dead':
        g.fx.fade = damp(g.fx.fade, 0.45, 2, dt);
        if (!g.menu && input.anyKey && g.screenTime > 1) { sfx(g, 'uiSelect'); newRun(); }
        break;
      case 'victory':
        g.fx.fade = damp(g.fx.fade, 0.8, 1, dt);
        if (!g.menu && input.anyKey && g.screenTime > 2) { sfx(g, 'uiSelect'); enterTitle(); }
        break;
    }

    // always-on systems: effects keep moving even while menus are up
    if (g.screen !== 'paused') {
      g.particles.update(dt);
      if (g.screen !== 'cutscene') emitAmbient(g, dt);
      for (const l of g.extraLights) l.life -= dt;
      while (g.extraLights.length && g.extraLights[0].life <= 0) g.extraLights.shift();
      if (g.screen !== 'title') updateCamera(g, dt);
      ageFeeds(g, dt);
    }
    g.fx.hurt = Math.max(0, g.fx.hurt - dt * 1.8);
    g.fx.flash = Math.max(0, g.fx.flash - dt * 1.5);
    if (g.dying <= 0) g.fx.desat = Math.max(0, g.fx.desat - dt);
    input.setThrowVisible?.(!!(g.player && g.screen !== 'title' && (WEAPONS[g.player.weapon]?.throw || WEAPONS[g.player.weapon]?.ritual)));
    if (g.player && g.screen !== 'title') audio?.setListener?.(g.player.x, g.player.z);
    else audio?.setListener?.(g.camera.x, g.camera.z);
  }

  // ---------------- dev panel actions ----------------
  const inRun = () => !!(g.player && g.floor && g.screen !== 'title' && g.screen !== 'dead' && g.screen !== 'victory');
  function ensureRun() {
    if (g.screen === 'cutscene') { g.cutscene = null; }
    if (!inRun()) newRun();
  }
  /** Leave any cutscene / stairs fade and land on a floor of the current pyramid. */
  function jumpTo(index) {
    g.cutscene = null;
    g.transition = null;
    g.boss = null;
    g.victoryT = 0;
    g.dying = 0;
    g.fx.desat = 0;
    if (g.player) { g.player.dead = false; if (g.player.hp <= 0) g.player.hp = g.player.maxHp; }
    startFloor(index);
  }
  function nearPlayer(r = 3) {
    const p = g.player;
    return freeSpotNear(g, p.x, p.z, r);
  }
  const darkList = () => {
    if (g.runSeed == null) return [];
    const out = [];
    for (let i = 0; i < FLOOR_COUNT; i++) {
      const ov = g.darkOverride[g.runSeed + ':' + i];
      if (ov == null ? darkFloors(g.runSeed).includes(i) : ov) out.push(i);
    }
    return out;
  };
  const dev = {
    info: () => ({
      screen: g.screen, pyramid: g.pyramid, ruler: pharaohFor(g.pyramid).name, floor: g.floorIndex,
      gold: g.save ? g.save.gold : 0, weapon: inRun() ? g.player.weapon : g.save?.equipped,
      owned: g.save ? g.save.owned.slice() : [], god: g.dev.god, inRun: inRun(), dark: darkList(),
      noclip: g.dev.noclip, infiniteLight: g.dev.infiniteLight, floorDark: !!(g.floor && g.floor.dark),
      oil: g.player ? g.player.oil : 0, maxOil: g.player ? g.player.maxOil : 0,
      bless: g.player ? { ...g.player.bless } : {},
      pharaohCount: g.enemies.filter((e) => e.type === 'pharaoh' && e.state !== 'dying' && e.state !== 'gone').length,
      sphinxCount: g.enemies.filter((e) => e.type === 'sphinx' && !e.dead && e.state !== 'dying').length,
      enemies: g.enemies.filter((e) => !e.dead).length,
    }),
    setOpen: (on) => { g.dev.open = !!on; },
    addGold: (n) => { if (!g.save) return; g.save.gold = Math.max(0, Math.floor(g.save.gold + n)); persist(g); },
    setGold: (n) => { if (!g.save) return; g.save.gold = Math.max(0, Math.floor(n) || 0); persist(g); },
    giveWeapon: (id) => {
      if (!WEAPONS[id] || !g.save) return false;
      if (!g.save.owned.includes(id)) g.save.owned.push(id);
      g.save.equipped = id;
      if (g.player) { g.player.weapon = id; g.player.hatchet = null; g.player.ritual = null; }
      persist(g);
      return true;
    },
    gotoFloor: (i) => {
      i = Math.max(0, Math.min(FLOOR_COUNT - 1, i | 0));
      ensureRun();
      jumpTo(i);
      message(g, `Dev: floor ${i + 1}.`);
    },
    setPyramid: (n) => {
      n = Math.max(1, n | 0);
      ensureRun();
      setPyramid(g, n);
      g.runSeed = randomSeed(); // a fresh layout in the new pyramid's colours
      const at = Math.min(g.floorIndex || 0, FLOOR_COUNT - 1);
      jumpTo(at);
      message(g, `Dev: Pyramid ${n}, the tomb of ${pharaohFor(n).name}.`);
    },
    spawn: (type, element) => {
      ensureRun();
      const s = nearPlayer(3.5);
      const e = spawnEnemy(g, type, s.x, s.z, { awake: true, element });
      if (e) g.particles.burst(s.x, 0.4, s.z, 16, 2.5, 0.8, 0.2, COLORS.sand, { a: 0.7, up: 1 });
      return !!e;
    },
    spawnPharaoh: (key) => {
      ensureRun();
      // any number of Pharaohs: each new one joins the others (the newest one leads the health bar)
      const s = nearPlayer(4.5);
      createBoss(g, s.x, s.z, key || pharaohFor(g.pyramid), { awake: true });
      return true;
    },
    heal: () => { const p = g.player; if (!p) return; p.hp = p.maxHp; p.oil = p.maxOil; p.stamina = p.maxStamina; },
    giveKey: () => { if (g.player) { g.player.hasKey = true; message(g, 'Dev: you hold the scarab key.'); } },
    revealMap: () => { if (g.explored) g.explored.fill(1); },
    spawnSphinx: () => {
      ensureRun();
      const s = nearPlayer(4.5);
      createSphinx(g, s.x, s.z, { awake: true, facing: Math.atan2(g.player.x - s.x, g.player.z - s.z) });
      return true;
    },
    defeatSphinx: () => defeatAllSphinxes(g),
    killAll: () => { let n = 0; for (const e of g.enemies) if (!e.dead && !e.isBoss && !e.heavy) { killEnemy(g, e); n++; } return n; },
    defeatPharaoh: () => defeatAllPharaohs(g),
    toggleGod: () => (g.dev.god = !g.dev.god),
    toggleNoclip: () => (g.dev.noclip = !g.dev.noclip),
    toggleInfiniteLight: () => { g.dev.infiniteLight = !g.dev.infiniteLight; if (g.dev.infiniteLight && g.player) g.player.oil = g.player.maxOil; return g.dev.infiniteLight; },
    /** Set the torch's oil to a percentage of a full torch (0 to 100). */
    setOil: (pct) => {
      const p = g.player; if (!p) return false;
      p.oil = Math.max(0, Math.min(1, (Number(pct) || 0) / 100)) * p.maxOil;
      p.darkT = 0; p.lowWarned = false;
      return true;
    },
    /** Make the current floor dark (or lit) and reload it; you stay where you are. */
    setFloorDark: (on) => {
      if (!inRun()) return false;
      const p = g.player, x = p.x, z = p.z, hp = p.hp, oil = p.oil, key = p.hasKey, i = g.floorIndex;
      g.darkOverride[g.runSeed + ':' + i] = !!on;
      jumpTo(i);
      p.x = x; p.z = z; p.hp = hp; p.hasKey = key;
      if (!on) p.oil = oil; // a dark floor hands you a full torch; going back to light keeps what you had
      snapCamera(g, p.x, p.z);
      g.screenTime = 99; // skip the floor title card
      message(g, on ? 'Dev: this floor is now dark.' : 'Dev: this floor is lit again.');
      return true;
    },
    /** Set a blessing's level (0 removes it). */
    setBlessing: (kind, n) => {
      const p = g.player; if (!p || !BLESSINGS[kind]) return false;
      const def = BLESSINGS[kind], was = p.bless[kind] || 0;
      n = Math.max(0, Math.min(def.max, n | 0));
      if (n) p.bless[kind] = n; else delete p.bless[kind];
      if (kind === 'vigor') { p.maxHp += (n - was) * def.hp; p.hp = Math.max(1, Math.min(p.maxHp, p.hp + Math.max(0, n - was) * def.hp)); }
      if (kind === 'endurance') { p.maxStamina = SPRINT.max * blessMods(p).stamina; p.stamina = Math.min(p.stamina, p.maxStamina); }
      return true;
    },
    clearBlessings: () => { for (const k of BLESSING_KINDS) dev.setBlessing(k, 0); },
    maxBlessings: () => { for (const k of BLESSING_KINDS) dev.setBlessing(k, BLESSINGS[k].max); },
    blessings: () => BLESSING_KINDS.map((k) => ({ key: k, name: BLESSINGS[k].name.replace('Blessing of the ', '').replace('Blessing of ', ''), max: BLESSINGS[k].max })),
    pharaohs: () => PHARAOHS.map((p) => ({ key: p.key, name: p.name, epithet: p.epithet, twist: p.twist })),
  };

  enterTitle();

  return {
    dev,
    update,
    // menu actions (ui/menu.js)
    startRun: () => { if (g.screen === 'title' || g.screen === 'dead') { sfx(g, 'uiSelect'); newRun(); } },
    backToTitle: () => { if (g.screen === 'victory' || g.screen === 'dead' || g.screen === 'paused') { sfx(g, 'uiSelect'); enterTitle(); } },
    continuePyramid: () => { sfx(g, 'uiSelect'); continuePyramid(); },
    saveNow: () => persist(g),
    getSave: () => g.save,
    resume: () => { if (g.screen === 'paused') { setScreen('playing'); sfx(g, 'uiSelect'); } },
    renderFrame: () => frameBuilder.build(g),
    hudState: () => hudBuilder.build(g, STATES.introTime),
    debug: g, // console access: window.__game.game.debug
  };
}
