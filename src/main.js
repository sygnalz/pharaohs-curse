// Entry point: wires the modules together and runs the frame loop.
// Each module's API is described in docs/CONTRACT.md.

import { createRenderer, DETAIL_MODES } from './render/renderer.js';
import { createModels } from './models/models.js';
import { createInput } from './ui/input.js';
import { createHud } from './ui/hud.js';
import { createAudio } from './audio/audio.js';
import { createGame } from './game/game.js';
import { createMenu } from './ui/menu.js';
import { createDevPanel } from './ui/devpanel.js';

const MAX_DT = 0.05; // clamp long frames (tab switches, hitches) so physics stays stable
const DEFAULT_DETAIL = 'sharp';
const DETAIL_LABELS = { pixel: 'pixel art', balanced: 'balanced', sharp: 'sharp' };

function showFatal(message) {
  const el = document.getElementById('fatal');
  el.style.display = 'flex';
  el.textContent = message;
}

function start() {
  const glCanvas = document.getElementById('gl');
  const hudCanvas = document.getElementById('hud');

  const renderer = createRenderer(glCanvas);
  const models = createModels(renderer);
  const input = createInput(document.body);
  const hud = createHud(hudCanvas);
  const audio = createAudio();
  const game = createGame({ renderer, models, input, hud, audio, menu: true });
  const menu = createMenu(game);
  const devPanel = createDevPanel(game);

  const resize = () => {
    const w = window.innerWidth, h = window.innerHeight, dpr = window.devicePixelRatio || 1;
    renderer.resize(w, h, dpr);
    hud.resize(w, h, dpr);
  };
  // Detail mode: V cycles pixel-art → balanced → sharp; the choice is remembered.
  const DETAIL_KEY = 'pharaohs-curse.detail';
  const savedDetail = localStorage.getItem(DETAIL_KEY);
  if (DETAIL_MODES.includes(savedDetail)) renderer.setDetail(savedDetail);
  else renderer.setDetail(DEFAULT_DETAIL);
  window.addEventListener('keydown', (e) => {
    if (e.code !== 'KeyV' || e.repeat) return;
    const next = DETAIL_MODES[(DETAIL_MODES.indexOf(renderer.detail) + 1) % DETAIL_MODES.length];
    renderer.setDetail(next);
    localStorage.setItem(DETAIL_KEY, next);
    game.debug?.messages?.push({ text: `Graphics: ${DETAIL_LABELS[next]}`, age: 0 });
  });

  window.addEventListener('resize', resize);
  resize();

  // Browsers keep audio locked until the first user gesture.
  const unlock = () => audio.unlock();
  window.addEventListener('pointerdown', unlock);
  window.addEventListener('keydown', unlock);

  let last = performance.now();
  function frame(now) {
    const dt = Math.min(MAX_DT, Math.max(0, (now - last) / 1000));
    last = now;
    try {
      input.poll();
      game.update(dt);
      renderer.render(game.renderFrame());
      const hs = game.hudState();
      hud.draw(hs, dt);
      menu.update(hs, dt);
    } catch (err) {
      console.error(err);
      showFatal(`Something broke:\n${err && err.message}`);
      return; // stop the loop so the error stays visible
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // Handy for debugging from the browser console.
  window.__game = { renderer, models, input, hud, audio, game, menu, devPanel };
  window.addEventListener('pagehide', () => game.saveNow());
}

try {
  if (!document.createElement('canvas').getContext('webgl2')) {
    showFatal("Pharaoh's Curse needs a browser with WebGL2.");
  } else {
    start();
  }
} catch (err) {
  console.error(err);
  showFatal(`Pharaoh's Curse failed to start:\n${err && err.message}`);
}
