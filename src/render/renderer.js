// Pharaoh's Curse renderer: low-res HDR deferred-ish pipeline.
//
//   shadow cube (torch) → scene (PBR + additive + particles) → SSAO →
//   volumetric haze (half res) → composite → tilt-shift DoF → bloom
//   pyramid → final grade / posterise → canvas (upscaled by CSS, pixelated)
//
// See docs/CONTRACT.md §1 for the public API.

import { mat4, mat4LookAt, mat4Ortho, mat4Multiply, mat4Perspective, clamp } from '../core/math.js';
import { Program, probeFloatTargets, createTarget, destroyTarget, createShadowCube, destroyShadowCube } from './gl.js';
import * as S from './shaders.js';

const PATTERN_IDS = { none: 0, floor: 1, wall: 2, sand: 3, gold: 4, glyph: 5 };
const MAX_LIGHTS = 8;
// The ortho camera sits far back so nothing in a level clips the near plane.
const CAM_DIST = 60;
const CAM_NEAR = 1;
const CAM_FAR = 140;

/** Per-level settings. `extraDiv` lowers the internal resolution further. */
const QUALITY = [
  { extraDiv: 1, aoSamples: 6, volSteps: 8, dofTaps: 8, bloomLevels: 3, shadowSize: 256 },
  { extraDiv: 0, aoSamples: 8, volSteps: 10, dofTaps: 12, bloomLevels: 4, shadowSize: 256 },
  { extraDiv: 0, aoSamples: 10, volSteps: 12, dofTaps: 14, bloomLevels: 5, shadowSize: 512 },
  { extraDiv: 0, aoSamples: 12, volSteps: 14, dofTaps: 16, bloomLevels: 5, shadowSize: 512 },
];

// Render resolution modes. perPx = device pixels per scene pixel,
// maxH = cap on the internal height, smooth = filtered (not pixelated) upscale.
const DETAIL = {
  pixel: { perPx: 2.5, maxH: 540, smooth: false },
  balanced: { perPx: 1.5, maxH: 900, smooth: true },
  sharp: { perPx: 1, maxH: 1440, smooth: true },
};
export const DETAIL_MODES = Object.keys(DETAIL);

// Cube face orientation (forward, up) in GL's TEXTURE_CUBE_MAP_* order.
const CUBE_FACES = [
  [[1, 0, 0], [0, -1, 0]],
  [[-1, 0, 0], [0, -1, 0]],
  [[0, 1, 0], [0, 0, 1]],
  [[0, -1, 0], [0, 0, -1]],
  [[0, 0, 1], [0, -1, 0]],
  [[0, 0, -1], [0, -1, 0]],
];

const ONE3 = [1, 1, 1];
const ZERO3 = [0, 0, 0];

/** Upper-left 3x3 inverse-transpose of a mat4 (for normals under scaling). */
function normalMatrix(out, m) {
  const a00 = m[0], a01 = m[1], a02 = m[2];
  const a10 = m[4], a11 = m[5], a12 = m[6];
  const a20 = m[8], a21 = m[9], a22 = m[10];
  const b01 = a22 * a11 - a12 * a21;
  const b11 = -a22 * a10 + a12 * a20;
  const b21 = a21 * a10 - a11 * a20;
  let det = a00 * b01 + a01 * b11 + a02 * b21;
  det = det ? 1 / det : 0;
  // inverse rows become transpose columns
  out[0] = b01 * det;
  out[1] = (-a22 * a01 + a02 * a21) * det;
  out[2] = (a12 * a01 - a02 * a11) * det;
  out[3] = b11 * det;
  out[4] = (a22 * a00 - a02 * a20) * det;
  out[5] = (-a12 * a00 + a02 * a10) * det;
  out[6] = b21 * det;
  out[7] = (-a21 * a00 + a01 * a20) * det;
  out[8] = (a11 * a00 - a01 * a10) * det;
  // that is the inverse (column-major); transpose it in place
  let t;
  t = out[1]; out[1] = out[3]; out[3] = t;
  t = out[2]; out[2] = out[6]; out[6] = t;
  t = out[5]; out[5] = out[7]; out[7] = t;
  return out;
}

export function createRenderer(canvas) {
  const gl = canvas.getContext('webgl2', {
    antialias: false, alpha: false, depth: false, stencil: false,
    premultipliedAlpha: false, powerPreference: 'high-performance',
  });
  if (!gl) throw new Error('WebGL2 is not available');

  const floatOK = probeFloatTargets(gl);
  // Without float targets we store HDR at 1/4 scale in RGBA8.
  const hdrEnc = floatOK ? 1 : 0.25;
  const header = (defines = []) => S.fsHeader({ hdrEnc, packedShadow: !floatOK, defines });
  const fs = (body, defines) => header(defines) + S.COMMON + body;
  const post = (body, label) => new Program(gl, S.FULLSCREEN_VS, fs(body), label);

  const progs = {
    opaque: new Program(gl, S.MESH_VS, fs(S.MATERIAL_FS), 'material'),
    additive: new Program(gl, S.MESH_VS, fs(S.MATERIAL_FS, ['ADDITIVE']), 'additive'),
    shadow: new Program(gl, S.MESH_VS, fs(S.SHADOW_FS), 'shadow'),
    particles: new Program(gl, S.PARTICLE_VS, fs(S.PARTICLE_FS), 'particles'),
    ssao: post(S.SSAO_FS, 'ssao'),
    volume: post(S.VOLUME_FS, 'volume'),
    composite: post(S.COMPOSITE_FS, 'composite'),
    dof: post(S.DOF_FS, 'dof'),
    bloomThreshold: post(S.BLOOM_THRESHOLD_FS, 'bloomThreshold'),
    bloomDown: post(S.BLOOM_DOWN_FS, 'bloomDown'),
    bloomUp: post(S.BLOOM_UP_FS, 'bloomUp'),
    final: post(S.FINAL_FS, 'final'),
  };

  const emptyVao = gl.createVertexArray();
  const maxPoint = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)[1] || 64;
  // Meshes without vertex colours read this constant attribute value.
  gl.vertexAttrib3f(3, 1, 1, 1);

  // Particles: one dynamic interleaved buffer, stride 8 floats.
  const particleVao = gl.createVertexArray();
  const particleBuf = gl.createBuffer();
  gl.bindVertexArray(particleVao);
  gl.bindBuffer(gl.ARRAY_BUFFER, particleBuf);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 32, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 32, 12);
  gl.enableVertexAttribArray(2);
  gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 32, 16);
  gl.bindVertexArray(null);
  let particleCapacity = 0;

  // ------------------------------------------------------------ state
  let cssW = 1, cssH = 1, dpr = 1;
  let iw = 1, ih = 1;
  let rt = null;            // render targets, rebuilt on resize
  let shadow = null;        // cube shadow map
  let level = 2;            // current quality
  let maxLevel = 3;         // ceiling chosen via setQuality
  let detail = 'balanced';  // render resolution mode, see DETAIL
  const auto = { avgMs: 16.7, slow: 0, fast: 0, cooldown: 2, lastRaise: -99, banLevel: 99, banUntil: 0, lastT: 0 };

  const camera = {
    view: mat4(), proj: mat4(), viewProj: mat4(),
    position: [0, 0, 0], forward: [0, 0, -1], right: [1, 0, 0], up: [0, 1, 0],
    halfWidth: 1, halfHeight: 1,
  };

  const lightPos = new Float32Array(MAX_LIGHTS * 4);
  const lightCol = new Float32Array(MAX_LIGHTS * 4);
  let lightCount = 0;
  const shadowProj = mat4();
  const faceView = mat4();
  const faceViewProj = mat4();
  const normalMat = new Float32Array(9);
  const materialIds = new WeakMap();
  let nextMaterialId = 1;
  let nextMeshId = 1;
  const opaqueList = [];
  const additiveList = [];
  const recordPool = [];

  function ensureShadow() {
    const size = QUALITY[level].shadowSize;
    if (shadow && shadow.size === size) return;
    destroyShadowCube(gl, shadow);
    shadow = createShadowCube(gl, size, floatOK);
  }

  function buildTargets() {
    if (rt) {
      for (const k of ['scene', 'ao', 'vol', 'a', 'b']) destroyTarget(gl, rt[k]);
      for (const t of rt.down) destroyTarget(gl, t);
      for (const t of rt.up) destroyTarget(gl, t);
    }
    const hw = Math.max(1, Math.ceil(iw / 2)), hh = Math.max(1, Math.ceil(ih / 2));
    rt = {
      scene: createTarget(gl, iw, ih, { floatOK, depth: true }),
      ao: createTarget(gl, iw, ih, { hdr: false }),
      vol: createTarget(gl, hw, hh, { floatOK }),
      a: createTarget(gl, iw, ih, { floatOK }),
      b: createTarget(gl, iw, ih, { floatOK }),
      down: [],
      up: [],
    };
    let w = iw, h = ih;
    for (let i = 0; i < 5; i++) {
      w = Math.max(1, Math.ceil(w / 2));
      h = Math.max(1, Math.ceil(h / 2));
      rt.down.push(createTarget(gl, w, h, { floatOK }));
      rt.up.push(createTarget(gl, w, h, { floatOK }));
    }
  }

  function resize(cssWidth, cssHeight, devicePixelRatio = 1) {
    cssW = Math.max(1, cssWidth);
    cssH = Math.max(1, cssHeight);
    dpr = devicePixelRatio || 1;
    // Device pixels per scene pixel comes from the detail mode; cap the
    // internal height so 4K screens stay cheap. Pixel-art mode keeps an
    // integer divisor so its hard-edged upscale stays even.
    const mode = DETAIL[detail];
    let div = mode.perPx * dpr;
    if (!mode.smooth) div = Math.max(2, Math.round(div));
    div = Math.max(div, (cssH * dpr) / mode.maxH, 1);
    div += QUALITY[level].extraDiv * mode.perPx * 0.4;
    const w = Math.max(64, Math.ceil((cssW * dpr) / div));
    const h = Math.max(36, Math.ceil((cssH * dpr) / div));
    if (w === iw && h === ih && rt) return;
    iw = w;
    ih = h;
    canvas.width = iw;
    canvas.height = ih;
    // Hard pixel edges suit the chunky mode; the finer modes upscale smoothly.
    canvas.style.imageRendering = mode.smooth ? 'auto' : 'pixelated';
    buildTargets();
  }

  /** 'pixel' (chunky, fastest) | 'balanced' | 'sharp' (near native resolution). */
  function setDetail(name) {
    if (!DETAIL[name] || name === detail) return;
    detail = name;
    iw = 0; // force rebuild
    resize(cssW, cssH, dpr);
  }

  function applyLevel(n) {
    n = clamp(Math.round(n), 0, QUALITY.length - 1);
    if (n === level) return;
    const divChanged = QUALITY[n].extraDiv !== QUALITY[level].extraDiv;
    level = n;
    if (divChanged) {
      iw = 0; // force rebuild
      resize(cssW, cssH, dpr);
    }
  }

  /**
   * Frame-time driven quality: drop quickly when frames are long, climb
   * slowly when there is headroom, and refuse to climb back to a level that
   * just failed (avoids oscillating every few seconds).
   */
  function autoQuality(now) {
    const dt = auto.lastT ? (now - auto.lastT) / 1000 : 0;
    auto.lastT = now;
    if (dt <= 0 || dt > 0.1 || (typeof document !== 'undefined' && document.hidden)) return;
    auto.avgMs += (dt * 1000 - auto.avgMs) * 0.06;
    auto.cooldown -= dt;
    if (auto.avgMs > 19.5) auto.slow += dt;
    else auto.slow = Math.max(0, auto.slow - dt * 2);
    if (auto.avgMs < 17.4) auto.fast += dt;
    else auto.fast = 0;
    if (auto.cooldown > 0) return;
    const secs = now / 1000;
    if (auto.slow > 1.2 && level > 0) {
      if (secs - auto.lastRaise < 8) {
        auto.banLevel = level;
        auto.banUntil = secs + 90;
      }
      applyLevel(level - 1);
      auto.slow = auto.fast = 0;
      auto.cooldown = 2.5;
      auto.avgMs = 16.7;
    } else if (auto.fast > 6 && level < maxLevel && !(level + 1 >= auto.banLevel && secs < auto.banUntil)) {
      applyLevel(level + 1);
      auto.fast = 0;
      auto.cooldown = 3;
      auto.lastRaise = secs;
    }
  }

  // ------------------------------------------------------------ meshes
  function createMesh(geom) {
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buffers = [];
    const attrib = (loc, data, size) => {
      if (!data || !data.length) return;
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0);
      buffers.push(buf);
    };
    attrib(0, geom.positions, 3);
    attrib(1, geom.normals, 3);
    attrib(2, geom.uvs, 2);
    attrib(3, geom.colors, 3);
    const ibo = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    const indices = geom.indices instanceof Uint32Array ? geom.indices : new Uint32Array(geom.indices || []);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    gl.bindVertexArray(null);

    // Local bounding sphere (box centre + max distance) for culling.
    const p = geom.positions || [];
    let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
    for (let i = 0; i < p.length; i += 3) {
      const x = p[i], y = p[i + 1], z = p[i + 2];
      if (x < x0) x0 = x; if (x > x1) x1 = x;
      if (y < y0) y0 = y; if (y > y1) y1 = y;
      if (z < z0) z0 = z; if (z > z1) z1 = z;
    }
    const center = p.length ? [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2] : [0, 0, 0];
    let r2 = 0;
    for (let i = 0; i < p.length; i += 3) {
      const dx = p[i] - center[0], dy = p[i + 1] - center[1], dz = p[i + 2] - center[2];
      const d = dx * dx + dy * dy + dz * dz;
      if (d > r2) r2 = d;
    }
    return { id: nextMeshId++, vao, buffers, ibo, count: indices.length, center, radius: Math.sqrt(r2), alive: true };
  }

  function destroyMesh(mesh) {
    if (!mesh || !mesh.alive) return;
    for (const b of mesh.buffers) gl.deleteBuffer(b);
    gl.deleteBuffer(mesh.ibo);
    gl.deleteVertexArray(mesh.vao);
    mesh.alive = false;
  }

  function materialId(m) {
    let id = materialIds.get(m);
    if (!id) {
      id = nextMaterialId++;
      materialIds.set(m, id);
    }
    return id;
  }

  // ------------------------------------------------------------ camera
  function updateCamera(cam, fx, time) {
    const t = cam.target || ZERO3;
    const h = cam.height || 9;
    const pitch = cam.pitch ?? 0.82;
    const yaw = cam.yaw ?? Math.PI / 4;
    const cp = Math.cos(pitch), sp = Math.sin(pitch), cy = Math.cos(yaw), sy = Math.sin(yaw);
    const back = [sy * cp, sp, cy * cp];
    const right = [cy, 0, -sy];
    // up = back × right
    const up = [back[1] * right[2] - back[2] * right[1], back[2] * right[0] - back[0] * right[2], back[0] * right[1] - back[1] * right[0]];

    // Smooth pseudo-random shake in the screen plane.
    const shake = (fx && fx.shake) || 0;
    const sx = shake * 0.35 * (Math.sin(time * 37.1) * 0.6 + Math.sin(time * 23.7 + 1.3) * 0.4);
    const su = shake * 0.35 * (Math.sin(time * 31.3 + 2.1) * 0.6 + Math.sin(time * 19.9 + 0.4) * 0.4);
    let tx = t[0] + right[0] * sx + up[0] * su;
    let ty = t[1] + right[1] * sx + up[1] * su;
    let tz = t[2] + right[2] * sx + up[2] * su;

    // Snap the camera to whole scene pixels so static geometry doesn't
    // shimmer as the camera glides (classic low-res 3D trick).
    const texel = (2 * h) / ih;
    const pr = tx * right[0] + ty * right[1] + tz * right[2];
    const pu = tx * up[0] + ty * up[1] + tz * up[2];
    const dr = Math.round(pr / texel) * texel - pr;
    const du = Math.round(pu / texel) * texel - pu;
    tx += right[0] * dr + up[0] * du;
    ty += right[1] * dr + up[1] * du;
    tz += right[2] * dr + up[2] * du;

    const eye = [tx + back[0] * CAM_DIST, ty + back[1] * CAM_DIST, tz + back[2] * CAM_DIST];
    mat4LookAt(camera.view, eye, [tx, ty, tz], [0, 1, 0]);
    const halfW = h * (iw / ih);
    mat4Ortho(camera.proj, -halfW, halfW, -h, h, CAM_NEAR, CAM_FAR);
    mat4Multiply(camera.viewProj, camera.proj, camera.view);
    camera.position = eye;
    camera.forward = [-back[0], -back[1], -back[2]];
    camera.right = right;
    camera.up = up;
    camera.halfWidth = halfW;
    camera.halfHeight = h;
    camera.target = [t[0], t[1], t[2]];
  }

  function worldToScreen(p) {
    const m = camera.viewProj;
    const x = p[0], y = p[1], z = p[2];
    const w = m[3] * x + m[7] * y + m[11] * z + m[15] || 1;
    const nx = (m[0] * x + m[4] * y + m[8] * z + m[12]) / w;
    const ny = (m[1] * x + m[5] * y + m[9] * z + m[13]) / w;
    const nz = (m[2] * x + m[6] * y + m[10] * z + m[14]) / w;
    const visible = nx >= -1 && nx <= 1 && ny >= -1 && ny <= 1 && nz >= -1 && nz <= 1;
    return [(nx * 0.5 + 0.5) * cssW, (0.5 - ny * 0.5) * cssH, visible];
  }

  // ------------------------------------------------------------ lights
  function selectLights(lights, target) {
    lightCount = 0;
    if (!lights || !lights.length) return null;
    const push = (l) => {
      const i = lightCount++;
      const k = l.intensity ?? 1;
      const c = l.color || ONE3;
      lightPos.set([l.pos[0], l.pos[1], l.pos[2], Math.max(0.01, l.range || 6)], i * 4);
      lightCol.set([c[0] * k, c[1] * k, c[2] * k, 0], i * 4);
    };
    push(lights[0]);
    if (lights.length > 1) {
      const rest = [];
      for (let i = 1; i < lights.length; i++) {
        const l = lights[i];
        if (!l || (l.intensity ?? 1) <= 0) continue;
        const dx = l.pos[0] - target[0], dy = l.pos[1] - target[1], dz = l.pos[2] - target[2];
        rest.push({ l, d: dx * dx + dy * dy + dz * dz });
      }
      rest.sort((a, b) => a.d - b.d);
      for (let i = 0; i < rest.length && lightCount < MAX_LIGHTS; i++) push(rest[i].l);
    }
    for (let i = lightCount; i < MAX_LIGHTS; i++) {
      lightPos.fill(0, i * 4, i * 4 + 4);
      lightCol.fill(0, i * 4, i * 4 + 4);
    }
    return lights[0];
  }

  // ------------------------------------------------------------ draw lists
  function collectDraws(draws) {
    opaqueList.length = 0;
    additiveList.length = 0;
    if (!draws) return;
    const v = camera.view;
    const hw = camera.halfWidth, hh = camera.halfHeight;
    let pi = 0;
    for (const d of draws) {
      const mesh = d && d.mesh;
      if (!mesh || !mesh.alive || !mesh.count || !d.material) continue;
      const m = d.model;
      const c = mesh.center;
      let wx = c[0], wy = c[1], wz = c[2], wr = mesh.radius;
      if (m) {
        wx = m[0] * c[0] + m[4] * c[1] + m[8] * c[2] + m[12];
        wy = m[1] * c[0] + m[5] * c[1] + m[9] * c[2] + m[13];
        wz = m[2] * c[0] + m[6] * c[1] + m[10] * c[2] + m[14];
        const s = Math.sqrt(Math.max(
          m[0] * m[0] + m[1] * m[1] + m[2] * m[2],
          m[4] * m[4] + m[5] * m[5] + m[6] * m[6],
          m[8] * m[8] + m[9] * m[9] + m[10] * m[10]));
        wr *= s;
      }
      // view-space visibility (ortho box); keep off-screen opaque draws for
      // the shadow pass, they can still cast into view.
      const vx = v[0] * wx + v[4] * wy + v[8] * wz + v[12];
      const vy = v[1] * wx + v[5] * wy + v[9] * wz + v[13];
      const onScreen = Math.abs(vx) <= hw + wr && Math.abs(vy) <= hh + wr;
      const additive = d.material.blend === 'add';
      if (additive && !onScreen) continue;
      let r = recordPool[pi];
      if (!r) r = recordPool[pi] = {};
      pi++;
      r.d = d; r.wx = wx; r.wy = wy; r.wz = wz; r.wr = wr; r.onScreen = onScreen;
      r.key = materialId(d.material) * 1e6 + mesh.id;
      (additive ? additiveList : opaqueList).push(r);
    }
    opaqueList.sort((a, b) => a.key - b.key);
  }

  function setMaterialUniforms(p, mat) {
    p.set('uBaseColor', mat.color || ONE3);
    p.set('uEmissive', mat.emissive || ZERO3);
    p.set('uRoughness', mat.roughness ?? 0.8);
    p.set('uMetalness', mat.metalness ?? 0);
    p.set('uPulse', mat.pulse || 0);
    p.set('uPattern', PATTERN_IDS[mat.pattern] || 0);
    p.set('uStyle', mat.style || 0);
  }

  const IDENTITY = mat4();
  function drawRecord(p, r) {
    const d = r.d;
    const model = d.model || IDENTITY;
    p.set('uModel', model);
    p.set('uNormalMat', normalMatrix(normalMat, model));
    p.set('uTint', d.tint || ONE3);
    p.set('uEmBoost', d.emissiveBoost || 0);
    p.set('uCutaway', d.cutaway ? 1 : 0);
    gl.bindVertexArray(d.mesh.vao);
    gl.drawElements(gl.TRIANGLES, d.mesh.count, gl.UNSIGNED_INT, 0);
  }

  // ------------------------------------------------------------ passes
  function shadowPass(light) {
    ensureShadow();
    const p = progs.shadow.use();
    const lp = light.pos;
    const range = Math.max(0.01, light.range || 6);
    mat4Perspective(shadowProj, Math.PI / 2, 1, 0.05, range);
    gl.bindFramebuffer(gl.FRAMEBUFFER, shadow.fb);
    gl.viewport(0, 0, shadow.size, shadow.size);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.clearColor(1, 1, 1, 1);
    p.set('uLightPos', lp);
    p.set('uRange', range);
    p.set('uNormalMat', normalMat);

    // only casters that reach the light's sphere
    const casters = [];
    for (const r of opaqueList) {
      const dx = r.wx - lp[0], dy = r.wy - lp[1], dz = r.wz - lp[2];
      if (dx * dx + dy * dy + dz * dz < (range + r.wr) ** 2) casters.push(r);
    }
    for (let f = 0; f < 6; f++) {
      const [fw, up] = CUBE_FACES[f];
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_CUBE_MAP_POSITIVE_X + f, shadow.tex, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      mat4LookAt(faceView, lp, [lp[0] + fw[0], lp[1] + fw[1], lp[2] + fw[2]], up);
      mat4Multiply(faceViewProj, shadowProj, faceView);
      p.set('uViewProj', faceViewProj);
      // right axis of this face, for a cheap cone test
      const rx = fw[1] * up[2] - fw[2] * up[1], ry = fw[2] * up[0] - fw[0] * up[2], rz = fw[0] * up[1] - fw[1] * up[0];
      for (const r of casters) {
        const dx = r.wx - lp[0], dy = r.wy - lp[1], dz = r.wz - lp[2];
        const a = dx * fw[0] + dy * fw[1] + dz * fw[2];
        const pad = r.wr * 1.5;
        if (a < -r.wr) continue;
        if (Math.abs(dx * rx + dy * ry + dz * rz) > a + pad) continue;
        if (Math.abs(dx * up[0] + dy * up[1] + dz * up[2]) > a + pad) continue;
        p.set('uModel', r.d.model || IDENTITY);
        gl.bindVertexArray(r.d.mesh.vao);
        gl.drawElements(gl.TRIANGLES, r.d.mesh.count, gl.UNSIGNED_INT, 0);
      }
    }
    gl.clearColor(0, 0, 0, 1);
  }

  function setSceneUniforms(p, frame, shadowOn) {
    p.set('uViewProj', camera.viewProj);
    p.set('uTime', frame.time || 0);
    p.set('uCamFwd', camera.forward);
    p.set('uCamTarget', camera.target);
    // Cutaway centre defaults to the camera target (the player), lifted to torso height.
    const cut = frame.cutaway || {};
    p.set('uCutCenter', cut.pos || [camera.target[0], camera.target[1] + 0.9, camera.target[2]]);
    p.set('uCutRadius', cut.radius ?? 3.8);
    const amb = frame.ambient || {};
    p.set('uSky', amb.sky || [0.05, 0.045, 0.04]);
    p.set('uGround', amb.ground || [0.02, 0.018, 0.015]);
    p.set('uLightPos', lightPos);
    p.set('uLightCol', lightCol);
    p.set('uLightCount', lightCount);
    p.set('uShadowOn', shadowOn ? 1 : 0);
    if (shadow) p.tex('uShadowCube', shadow.tex, gl.TEXTURE_CUBE_MAP);
    const fog = frame.fog || {};
    p.set('uFogColor', fog.color || ZERO3);
    p.set('uFogDensity', fog.density || 0);
  }

  function scenePass(frame, shadowOn) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, rt.scene.fb);
    gl.viewport(0, 0, iw, ih);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // opaque, batched by material
    let p = progs.opaque.use();
    setSceneUniforms(p, frame, shadowOn);
    p.set('uCutPass', 1); // solid: leave the cutaway hole empty
    let lastMat = null;
    for (const r of opaqueList) {
      if (!r.onScreen) continue;
      if (r.d.material !== lastMat) {
        lastMat = r.d.material;
        setMaterialUniforms(p, lastMat);
      }
      drawRecord(p, r);
    }

    // ghost: redraw cutaway geometry inside the hole, alpha-blended so the
    // wall fades out smoothly around the player. Depth-tested, not written.
    gl.enable(gl.BLEND);
    gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
    gl.depthMask(false);
    p.set('uCutPass', 2);
    lastMat = null;
    for (const r of opaqueList) {
      if (!r.onScreen || !r.d.cutaway) continue;
      if (r.d.material !== lastMat) {
        lastMat = r.d.material;
        setMaterialUniforms(p, lastMat);
      }
      drawRecord(p, r);
    }
    p.set('uCutPass', 0);
    gl.depthMask(true);
    gl.disable(gl.BLEND);

    // additive glow: after opaque, depth-tested but not written
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.depthMask(false);
    if (additiveList.length) {
      p = progs.additive.use();
      setSceneUniforms(p, frame, false);
      lastMat = null;
      for (const r of additiveList) {
        if (r.d.material !== lastMat) {
          lastMat = r.d.material;
          setMaterialUniforms(p, lastMat);
        }
        drawRecord(p, r);
      }
    }

    // particles: additive round sprites sized in world units
    const parts = frame.particles;
    if (parts && parts.count > 0 && parts.data) {
      const n = Math.min(parts.count, Math.floor(parts.data.length / 8));
      gl.bindBuffer(gl.ARRAY_BUFFER, particleBuf);
      if (n * 8 > particleCapacity) {
        particleCapacity = Math.max(n * 8, particleCapacity * 2, 8 * 1024);
        gl.bufferData(gl.ARRAY_BUFFER, particleCapacity * 4, gl.DYNAMIC_DRAW);
      }
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, parts.data, 0, n * 8);
      p = progs.particles.use();
      p.set('uViewProj', camera.viewProj);
      p.set('uPxPerUnit', ih / (2 * camera.halfHeight));
      p.set('uMaxPoint', maxPoint);
      p.set('uCamTarget', camera.target);
      p.set('uFogDensity', (frame.fog && frame.fog.density) || 0);
      gl.bindVertexArray(particleVao);
      gl.drawArrays(gl.POINTS, 0, n);
    }

    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  }

  function fullscreen(target, w, h) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fb : null);
    gl.viewport(0, 0, target ? target.w : w, target ? target.h : h);
    gl.bindVertexArray(emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  function setDepthUniforms(p) {
    p.tex('uDepth', rt.scene.depthTex);
    p.set('uNear', CAM_NEAR);
    p.set('uFar', CAM_FAR);
    p.set('uFrustum', [camera.halfWidth * 2, camera.halfHeight * 2]);
  }

  function postPasses(frame, shadowOn) {
    const Q = QUALITY[level];
    const fx = frame.fx || {};
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.depthMask(false);

    // SSAO
    let p = progs.ssao.use();
    setDepthUniforms(p);
    p.set('uRes', [iw, ih]);
    p.set('uRadius', 0.9);
    p.set('uStrength', 0.9);
    p.set('uSamples', Q.aoSamples);
    fullscreen(rt.ao);

    // volumetric haze (half res)
    p = progs.volume.use();
    setDepthUniforms(p);
    if (shadow) p.tex('uShadowCube', shadow.tex, gl.TEXTURE_CUBE_MAP);
    p.set('uCamPos', camera.position);
    p.set('uCamRight', camera.right);
    p.set('uCamUp', camera.up);
    p.set('uCamFwd', camera.forward);
    p.set('uTime', frame.time || 0);
    p.set('uShadowOn', shadowOn ? 1 : 0);
    p.set('uSteps', Q.volSteps);
    const fogD = (frame.fog && frame.fog.density) || 0.03;
    p.set('uDensity', 0.05 * clamp(fogD / 0.03, 0.5, 2.5));
    p.set('uGlow', 0.006 * clamp(fogD / 0.03, 0.5, 2.5));
    p.set('uLightPos', lightPos);
    p.set('uLightCol', lightCol);
    p.set('uLightCount', lightCount);
    fullscreen(rt.vol);

    // composite
    p = progs.composite.use();
    p.tex('uScene', rt.scene.tex);
    p.tex('uAO', rt.ao.tex);
    p.tex('uVol', rt.vol.tex);
    p.set('uRes', [iw, ih]);
    p.set('uAOAmount', 1);
    fullscreen(rt.a);

    // tilt-shift / depth of field
    p = progs.dof.use();
    setDepthUniforms(p);
    p.tex('uColor', rt.a.tex);
    p.set('uRes', [iw, ih]);
    p.set('uFocus', CAM_DIST);
    p.set('uMaxR', ih * 0.012);
    p.set('uDepthK', (ih * 0.012) / 14);
    p.set('uTaps', Q.dofTaps);
    fullscreen(rt.b);

    // bloom pyramid
    const n = Q.bloomLevels;
    p = progs.bloomThreshold.use();
    p.tex('uColor', rt.b.tex);
    p.set('uPx', [1 / iw, 1 / ih]);
    p.set('uThreshold', 1.3);
    fullscreen(rt.down[0]);
    p = progs.bloomDown.use();
    for (let i = 1; i < n; i++) {
      const src = rt.down[i - 1];
      p.tex('uColor', src.tex);
      p.set('uPx', [1 / src.w, 1 / src.h]);
      fullscreen(rt.down[i]);
    }
    p = progs.bloomUp.use();
    let low = rt.down[n - 1];
    for (let i = n - 2; i >= 0; i--) {
      p.tex('uColor', rt.down[i].tex);
      p.tex('uLow', low.tex);
      p.set('uPx', [1 / low.w, 1 / low.h]);
      fullscreen(rt.up[i]);
      low = rt.up[i];
    }

    // final grade to the canvas
    p = progs.final.use();
    p.tex('uColor', rt.b.tex);
    p.tex('uBloom', low.tex);
    p.set('uRes', [iw, ih]);
    p.set('uTime', frame.time || 0);
    p.set('uExposure', 1.3);
    p.set('uBloomStr', 0.35);
    p.set('uLevels', 28);
    p.set('uDither', 0.85);
    p.set('uGrain', 0.018);
    p.set('uVignette', 0.5);
    p.set('uHurt', clamp(fx.hurt || 0, 0, 1));
    p.set('uFlash', clamp(fx.flash || 0, 0, 1));
    p.set('uFade', clamp(fx.fade ?? 1, 0, 1));
    p.set('uDesat', clamp(fx.desat || 0, 0, 1));
    fullscreen(null, iw, ih);

    gl.depthMask(true);
    gl.bindVertexArray(null);
  }

  // ------------------------------------------------------------ frame
  function render(frame) {
    if (!rt) resize(canvas.clientWidth || 640, canvas.clientHeight || 360, globalThis.devicePixelRatio || 1);
    autoQuality(typeof performance !== 'undefined' ? performance.now() : Date.now());
    gl.disable(gl.CULL_FACE);

    updateCamera(frame.camera || {}, frame.fx, frame.time || 0);
    const torch = selectLights(frame.lights, camera.target);
    collectDraws(frame.draws);

    const shadowOn = !!(torch && torch.shadow && lightCount > 0);
    if (shadowOn) shadowPass(torch);
    else ensureShadow();   // keep a valid cube bound for the samplers

    scenePass(frame, shadowOn);
    postPasses(frame, shadowOn);
  }

  function setQuality(n) {
    maxLevel = clamp(Math.round(n), 0, QUALITY.length - 1);
    applyLevel(maxLevel);
  }

  return {
    resize,
    createMesh,
    destroyMesh,
    render,
    worldToScreen,
    camera,
    setQuality,
    setDetail,
    get detail() {
      return detail;
    },
    /** Extra (not in contract): current state, handy for debug overlays. */
    get stats() {
      return { level, maxLevel, detail, width: iw, height: ih, frameMs: auto.avgMs, floatTargets: floatOK };
    },
  };
}
