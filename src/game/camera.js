// Camera follow: damped chase of the player with a little look-ahead in the
// direction of travel, a wider view inside the boss arena, and screen shake
// handed to the renderer through fx.shake.

import { damp, clamp } from '../core/math.js';
import { CAMERA } from './tuning.js';

/** World direction of screen-up / screen-right for the fixed camera yaw. */
export function screenToWorld(mx, my, yaw = CAMERA.yaw) {
  const s = Math.sin(yaw), c = Math.cos(yaw);
  // up = (-sin, -cos), right = (cos, -sin)  (see CONTRACT.md, Renderer)
  return { x: c * mx - s * my, z: -s * mx - c * my };
}

export function snapCamera(g, x, z) {
  g.camera.x = x;
  g.camera.z = z;
}

export function updateCamera(g, dt) {
  const p = g.player;
  const cam = g.camera;
  if (p) {
    const lx = clamp(p.vx * CAMERA.lead, -CAMERA.maxLead, CAMERA.maxLead);
    const lz = clamp(p.vz * CAMERA.lead, -CAMERA.maxLead, CAMERA.maxLead);
    cam.x = damp(cam.x, p.x + lx, CAMERA.follow, dt);
    cam.z = damp(cam.z, p.z + lz, CAMERA.follow, dt);
  }
  const wantH = g.boss && g.boss.awake ? CAMERA.bossHeight : CAMERA.height;
  cam.height = damp(cam.height, wantH, 2, dt);
  cam.shake = Math.max(0, cam.shake - CAMERA.shakeDecay * dt);
  g.fx.shake = cam.shake * cam.shake; // squared: big hits read big, small rumbles stay subtle
}

/** Fill the RenderFrame camera block in place. */
export function writeFrameCamera(g, out) {
  out.target[0] = g.camera.x;
  out.target[1] = 0.8;
  out.target[2] = g.camera.z;
  out.height = g.camera.height;
  out.pitch = CAMERA.pitch;
  out.yaw = CAMERA.yaw;
  return out;
}
