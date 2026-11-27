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
import { FLOORS, STATES } from './tuning.js';
import { createContext, ageFeeds, message, sfx } from './state.js';
import { loadFloor, updateExplored, updateDoorAndStairs } from './floor.js';
import { updatePlayer } from './player.js';
import { updateEnemies } from './enemies/index.js';
import { updateBoss, bossDefeated } from './boss.js';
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

const TRANSITION_TIME = 0.7; // fade-out on the stairs before the next floor

export function createGame({ renderer, models, input, hud, audio }) {
  const g = createContext({ renderer, models, input, hud, audio });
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
      if (g.transition.t >= TRANSITION_TIME) { startFloor(g.transition.next); return; }
    } else g.fx.fade = damp(g.fx.fade, 1, 6, dt);

    // death: slow motion, colour drains, then the death screen
    let simDt = dt;
    if (g.dying > 0) {
      g.dying += dt;
      simDt = dt * STATES.deathTimeScale;
      g.fx.desat = Math.min(0.85, g.dying / STATES.deathSlowmo);
      if (g.dying >= STATES.deathSlowmo) { setScreen('dead'); setMusic('none'); return; }
    }

    // hit-stop: freeze the simulation for a few frames on a solid hit
    if (g.hitStop > 0) { g.hitStop -= dt; return; }
    simulate(simDt);

    if (bossDefeated(g)) {
      g.victoryT += dt;
      if (g.victoryT > 0.6) {
        setScreen('victory');
        setMusic('victory');
        const bonus = Math.max(0, 1800 - g.time) * 2;
        g.score += Math.round(bonus);
      }
    }
  }

  function update(rawDt) {
    const dt = Number.isFinite(rawDt) ? Math.min(0.05, Math.max(0, rawDt)) : 0;
    g.worldTime += dt;
    g.screenTime += dt;
    if (input.anyKey) audio?.unlock?.(); // cheap; browsers need a gesture

    switch (g.screen) {
      case 'title':
        // camera drifts over the title floor
        g.camera.x += Math.cos(g.worldTime * 0.13) * dt * 1.2;
        g.camera.z += Math.sin(g.worldTime * 0.09) * dt * 1.2;
        g.fx.fade = damp(g.fx.fade, 0.75, 1.5, dt);
        if (input.anyKey && g.screenTime > 0.25) { sfx(g, 'uiSelect'); newRun(); }
        break;
      case 'floorIntro':
        g.fx.fade = smoothstep(0.2, STATES.introTime, g.screenTime);
        updateExplored(g, dt);
        if (g.screenTime >= STATES.introTime) setScreen('playing');
        break;
      case 'playing':
        updatePlaying(dt);
        break;
      case 'paused':
        if ((input.pause || input.anyKey) && g.screenTime > 0.1) { setScreen('playing'); sfx(g, 'uiSelect'); }
        break;
      case 'dead':
        g.fx.fade = damp(g.fx.fade, 0.45, 2, dt);
        if (input.anyKey && g.screenTime > 1) { sfx(g, 'uiSelect'); newRun(); }
        break;
      case 'victory':
        g.fx.fade = damp(g.fx.fade, 0.8, 1, dt);
        if (input.anyKey && g.screenTime > 2) { sfx(g, 'uiSelect'); enterTitle(); }
        break;
    }

    // always-on systems: effects keep moving even while menus are up
    if (g.screen !== 'paused') {
      g.particles.update(dt);
      emitAmbient(g, dt);
      for (const l of g.extraLights) l.life -= dt;
      while (g.extraLights.length && g.extraLights[0].life <= 0) g.extraLights.shift();
      if (g.screen !== 'title') updateCamera(g, dt);
      ageFeeds(g, dt);
    }
    g.fx.hurt = Math.max(0, g.fx.hurt - dt * 1.8);
    g.fx.flash = Math.max(0, g.fx.flash - dt * 1.5);
    if (g.dying <= 0) g.fx.desat = Math.max(0, g.fx.desat - dt);
    if (g.player && g.screen !== 'title') audio?.setListener?.(g.player.x, g.player.z);
    else audio?.setListener?.(g.camera.x, g.camera.z);
  }

  enterTitle();

  return {
    update,
    renderFrame: () => frameBuilder.build(g),
    hudState: () => hudBuilder.build(g, STATES.introTime),
    debug: g, // console access: window.__game.game.debug
  };
}
