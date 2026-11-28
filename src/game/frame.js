// Builds the RenderFrame each frame. All arrays, matrices, draw and light
// objects are pooled and reused so a frame allocates (almost) nothing.

import { mat4, mat4FromTRS } from '../core/math.js';
import { THEMES } from '../core/materials.js';
import { writeFrameCamera } from './camera.js';
import { drawPlayer, drawHatchet } from './player.js';
import { drawEnemies, enemyLights } from './enemies/index.js';
import { drawBoss, bossLights } from './boss.js';
import { drawTraps } from './traps.js';
import { drawPickups, pickupLights } from './pickups.js';
import { drawDoor } from './floor.js';
import { drawPots } from './pots.js';
import { drawBlessings, blessingLights } from './blessings.js';
import { drawMovingWalls } from './movingwalls.js';
import { COLORS } from './particles.js';
import { drawCutscene, inPlace } from './cutscene.js';
import { drawRitual, ritualLights } from './ritual.js';

const DARK_SKY = [0, 0, 0], DARK_GROUND = [0, 0, 0]; // dimmed ambient on dark floors

const IDENTITY = mat4();

export function createFrameBuilder() {
  const frame = {
    time: 0,
    camera: { target: [0, 0, 0], height: 8.5, pitch: 0.82, yaw: Math.PI / 4 },
    draws: [],
    lights: [],
    ambient: { sky: [0.05, 0.045, 0.04], ground: [0.025, 0.02, 0.015] },
    particles: { count: 0, data: new Float32Array(8) },
    fog: { color: [0.08, 0.06, 0.045], density: 0.03 },
    fx: { hurt: 0, flash: 0, fade: 1, desat: 0, shake: 0 },
  };

  // ----- pools -----
  const mats = [];
  let matN = 0;
  const takeMat = () => (matN < mats.length ? mats[matN++] : (mats[matN++] = mat4()));

  const ownDraws = [];
  let drawN = 0;
  const takeDraw = () => {
    const d = drawN < ownDraws.length ? ownDraws[drawN] : (ownDraws[drawN] = { mesh: null, material: null, model: null });
    drawN++;
    d.tint = undefined;
    d.emissiveBoost = undefined;
    d.cutaway = false;
    return d;
  };

  const lightPool = [];
  let lightN = 0;
  const pushLight = (x, y, z, color, intensity, range, shadow = false) => {
    if (!(intensity > 0) || !Number.isFinite(x + y + z)) return;
    const l = lightN < lightPool.length ? lightPool[lightN] : (lightPool[lightN] = { pos: [0, 0, 0], color: [1, 1, 1], intensity: 0, range: 1, shadow: false });
    lightN++;
    l.pos[0] = x; l.pos[1] = y; l.pos[2] = z;
    l.color[0] = color[0]; l.color[1] = color[1]; l.color[2] = color[2];
    l.intensity = intensity; l.range = range; l.shadow = shadow;
    frame.lights.push(l);
  };

  const anim = { t: 0, move: 0, attack: 0, hurt: 0, state: 'idle' };

  function build(g) {
    g.models?.beginFrame?.();
    matN = 0; drawN = 0; lightN = 0;
    const draws = frame.draws;
    draws.length = 0;
    frame.lights.length = 0;
    frame.time = g.worldTime;
    writeFrameCamera(g, frame.camera);

    if (g.screen === 'cutscene' && g.cutscene && !inPlace(g.cutscene.kind)) {
      drawCutscene(g, frame, { draws, takeMat, takeDraw, anim, pushLight });
      frame.particles = g.particles.pack();
      const fx = frame.fx;
      fx.hurt = 0; fx.flash = 0; fx.fade = g.fx.fade; fx.desat = 0; fx.shake = 0;
      return frame;
    }

    const floor = g.floor;
    const theme = (floor && floor.theme) || THEMES[g.floorIndex] || THEMES[0];

    if (floor) {
      // static level chunks: one persistent draw per chunk, identity transform
      for (const m of g.meshes) {
        // cutaway: the renderer may carve these open around the player (walls in front of them)
        if (!m.draw) m.draw = { mesh: m.mesh, material: m.material, model: IDENTITY, cutaway: true };
        draws.push(m.draw);
      }
      drawTraps(g, draws, takeMat, takeDraw);
      drawDoor(g, draws, takeMat, anim);
      drawPots(g, draws, takeMat, anim);
      drawMovingWalls(g, draws, takeMat, takeDraw);
      drawBlessings(g, draws, takeMat, takeDraw);
      drawPickups(g, draws, takeMat, anim);
      drawEnemies(g, draws, takeMat, anim);
      drawBoss(g, draws, takeMat, anim);
      drawShots(g, draws, takeMat, anim);
      if (g.player && g.screen !== 'title') {
        drawPlayer(g, mat4FromTRS(takeMat(), g.player.x, g.player.y, g.player.z, g.player.facing), anim, draws);
        drawHatchet(g, draws, takeMat, anim);
        drawRitual(g, draws, takeMat, anim);
      }
      buildLights(g, theme);
    }

    // dark floors: almost no ambient light either, only what your torch reaches
    const dk = g.floor && g.floor.dark && g.screen !== 'title' ? 0.35 : 1;
    frame.ambient.sky = theme.sky;
    frame.ambient.ground = theme.ground;
    if (dk < 1) {
      for (let i = 0; i < 3; i++) { DARK_SKY[i] = theme.sky[i] * dk; DARK_GROUND[i] = theme.ground[i] * dk; }
      frame.ambient.sky = DARK_SKY; frame.ambient.ground = DARK_GROUND;
    }

    // dusty warm fog tinted by the floor theme; thicker in the sandstorm and in the dark
    const storm = g.sandstorm || 0;
    const dark = g.player && g.player.oil <= 0 && g.screen !== 'title' ? 1 : 0;
    const fc = frame.fog.color;
    fc[0] = theme.sky[0] * 1.5 + 0.035 + storm * 0.06;
    fc[1] = theme.sky[1] * 1.5 + 0.026 + storm * 0.045;
    fc[2] = theme.sky[2] * 1.5 + 0.016 + storm * 0.02;
    frame.fog.density = 0.03 + storm * 0.06 + dark * 0.015;

    frame.particles = g.particles.pack();

    const fx = frame.fx;
    fx.hurt = g.fx.hurt;
    fx.flash = g.fx.flash;
    fx.fade = g.fx.fade;
    fx.desat = Math.max(g.fx.desat, storm * 0.45);
    fx.shake = g.fx.shake;
    // death / triumph cutscenes play over the floor: they only take over camera and light
    if (g.screen === 'cutscene' && g.cutscene && inPlace(g.cutscene.kind)) {
      drawCutscene(g, frame, { draws, takeMat, takeDraw, anim, pushLight });
      fx.shake = 0;
    }
    return frame;
  }

  function buildLights(g, theme) {
    const p = g.player;
    const t = g.worldTime;
    // lights[0]: the player's torch, always first, always shadowed
    if (p && g.screen !== 'title') {
      const L = p.torch;
      pushLight(L.x, L.y, L.z, L.color || theme.torch, Math.max(0.05, L.intensity), L.range, true);
    } else {
      // title screen: a soft light hanging over the camera target so the floor reads
      pushLight(g.camera.x, 3, g.camera.z, theme.torch, 1.6, 12, true);
    }
    // wall braziers / sconces / glows (renderer keeps the 7 nearest)
    const cx = g.camera.x, cz = g.camera.z;
    const lights = g.floor.lights || [];
    for (let i = 0; i < lights.length; i++) {
      const l = lights[i];
      const dx = l.x - cx, dz = l.z - cz;
      if (dx * dx + dz * dz > 26 * 26) continue;
      const fl = l.kind === 'glow' ? 0.92 + 0.08 * Math.sin(t * 1.3 + i)
        : 0.85 + 0.08 * Math.sin(t * 9.7 + i * 2.3) + 0.07 * Math.sin(t * 23.1 + i * 5.1);
      pushLight(l.x, l.y, l.z, l.color, l.intensity * fl, l.range);
    }
    for (const s of g.shots) if (s.glow) pushLight(s.x, s.y, s.z, s.color, 0.9, 3.5);
    for (const e of g.extraLights) pushLight(e.x, e.y, e.z, e.color, e.intensity * (e.life / e.maxLife), e.range);
    enemyLights(g, pushLight);
    pickupLights(g, pushLight);
    blessingLights(g, pushLight);
    bossLights(g, pushLight);
    if (p && g.screen !== 'title') ritualLights(g, pushLight);
  }

  return { build };
}

function drawShots(g, out, takeMat, anim) {
  for (const s of g.shots) {
    const yaw = Math.atan2(s.vx, s.vz);
    anim.t = s.t; anim.move = 1; anim.attack = 0; anim.hurt = 0;
    anim.state = s.element || s.kind;
    const scale = s.kind === 'sand' ? 1.7 : s.kind === 'curse' ? 1.2 : 1;
    g.models.draw(s.model || 'orb', mat4FromTRS(takeMat(), s.x, s.y, s.z, yaw, scale), anim, out);
  }
}

// ---------------- ambient particle emitters (called from update) ----------------

/** Flames over braziers/sconces, dust motes around the player, sandstorm. */
export function emitAmbient(g, dt) {
  const parts = g.particles, f = g.floor;
  if (!f) return;
  const cx = g.camera.x, cz = g.camera.z;
  for (const l of f.lights || []) {
    const dx = l.x - cx, dz = l.z - cz;
    if (dx * dx + dz * dz > 20 * 20) continue;
    if (l.kind === 'glow') {
      if (Math.random() < dt * 2) parts.spawn(l.x + (Math.random() - 0.5), l.y, l.z + (Math.random() - 0.5), 0, 0.2, 0, 2, 0.05, 0.01, l.color[0] * 0.8, l.color[1] * 0.8, l.color[2] * 0.8, 0.6);
      continue;
    }
    const big = l.kind === 'brazier';
    const rate = big ? 45 : 22;
    let n = rate * dt;
    while (n > 0) {
      if (n < 1 && Math.random() > n) break;
      n -= 1;
      const spread = big ? 0.28 : 0.1;
      // a quarter of the particles form a hotter yellow-orange core
      const c = Math.random() < 0.25 ? COLORS.flameCore : COLORS.flame;
      parts.spawn(l.x + (Math.random() - 0.5) * spread, l.y + Math.random() * 0.1, l.z + (Math.random() - 0.5) * spread,
        (Math.random() - 0.5) * 0.3, 1 + Math.random() * 0.8, (Math.random() - 0.5) * 0.3,
        0.3 + Math.random() * 0.25, big ? 0.16 : 0.1, 0.02, c[0], c[1], c[2], 0.95, -0.4, 1.2);
    }
    if (Math.random() < dt * (big ? 4 : 1.5)) {
      parts.spawn(l.x, l.y + 0.2, l.z, (Math.random() - 0.5) * 0.6, 1.4 + Math.random(), (Math.random() - 0.5) * 0.6, 1.5, 0.035, 0.01, ...COLORS.ember, 1, -0.1, 0.6);
    }
  }

  // dust motes drifting through the torchlight
  const p = g.player;
  const mx = p && g.screen !== 'title' ? p.x : cx, mz = p && g.screen !== 'title' ? p.z : cz;
  if (Math.random() < dt * 18) {
    const a = Math.random() * Math.PI * 2, r = Math.random() * 6;
    parts.spawn(mx + Math.cos(a) * r, 0.3 + Math.random() * 2.4, mz + Math.sin(a) * r,
      (Math.random() - 0.5) * 0.15, (Math.random() - 0.4) * 0.08, (Math.random() - 0.5) * 0.15,
      4 + Math.random() * 3, 0.03, 0.03, ...COLORS.dust, 0.35, 0, 0);
  }

  // sandstorm: streaks of sand blowing across the arena
  const storm = g.sandstorm || 0;
  if (storm > 0) {
    let n = storm * 90 * dt;
    while (n > 0) {
      if (n < 1 && Math.random() > n) break;
      n -= 1;
      parts.spawn(mx - 9 + Math.random() * 4, 0.2 + Math.random() * 3, mz + (Math.random() - 0.5) * 18,
        9 + Math.random() * 4, (Math.random() - 0.5) * 0.5, 2 + Math.random() * 2, 1.6, 0.07, 0.05, ...COLORS.sand, 0.5, 0, 0);
    }
  }
}
