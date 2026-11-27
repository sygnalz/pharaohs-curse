// Small WebGL2 helpers: programs with auto-discovered uniforms, render
// targets, and capability probes. Kept separate so renderer.js reads as a
// list of passes rather than a pile of GL boilerplate.

/** Compile one shader stage; throws with a numbered listing on failure. */
function compileShader(gl, type, src, label) {
  const sh = gl.createShader(type);
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh);
    const listing = src.split('\n').map((l, i) => `${String(i + 1).padStart(4)}: ${l}`).join('\n');
    console.error(`[render] ${label} ${type === gl.VERTEX_SHADER ? 'VS' : 'FS'} failed:\n${log}\n${listing}`);
    gl.deleteShader(sh);
    throw new Error(`Shader compile failed: ${label}: ${log}`);
  }
  return sh;
}

const SAMPLER_TYPES = new Set([
  WebGL2RenderingContext.SAMPLER_2D,
  WebGL2RenderingContext.SAMPLER_CUBE,
  WebGL2RenderingContext.SAMPLER_3D,
  WebGL2RenderingContext.SAMPLER_2D_SHADOW,
]);

/**
 * A linked program plus a name → {loc,type,size,unit} uniform table.
 * Samplers get fixed texture units at link time, so binding a texture is
 * just `p.tex('uName', texture)`.
 */
export class Program {
  constructor(gl, vsSrc, fsSrc, label) {
    this.gl = gl;
    this.label = label;
    const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc, label);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc, label);
    const prog = gl.createProgram();
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error(`Program link failed: ${label}: ${gl.getProgramInfoLog(prog)}`);
    }
    this.prog = prog;
    this.u = {};
    gl.useProgram(prog);
    let unit = 0;
    const n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(prog, i);
      const name = info.name.replace(/\[0\]$/, '');
      const entry = { loc: gl.getUniformLocation(prog, info.name), type: info.type, size: info.size, unit: -1 };
      if (SAMPLER_TYPES.has(info.type)) {
        entry.unit = unit++;
        gl.uniform1i(entry.loc, entry.unit);
      }
      this.u[name] = entry;
    }
  }

  use() {
    this.gl.useProgram(this.prog);
    return this;
  }

  /** Set a uniform by name; silently ignores uniforms the compiler removed. */
  set(name, v) {
    const u = this.u[name];
    if (!u) return this;
    const gl = this.gl;
    switch (u.type) {
      case gl.FLOAT: u.size > 1 ? gl.uniform1fv(u.loc, v) : gl.uniform1f(u.loc, v); break;
      case gl.FLOAT_VEC2: gl.uniform2fv(u.loc, v); break;
      case gl.FLOAT_VEC3: gl.uniform3fv(u.loc, v); break;
      case gl.FLOAT_VEC4: gl.uniform4fv(u.loc, v); break;
      case gl.INT: case gl.BOOL: gl.uniform1i(u.loc, v); break;
      case gl.FLOAT_MAT3: gl.uniformMatrix3fv(u.loc, false, v); break;
      case gl.FLOAT_MAT4: gl.uniformMatrix4fv(u.loc, false, v); break;
      default: break;
    }
    return this;
  }

  /** Bind a texture to the sampler uniform's unit. */
  tex(name, texture, target = this.gl.TEXTURE_2D) {
    const u = this.u[name];
    if (!u) return this;
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + u.unit);
    gl.bindTexture(target, texture);
    return this;
  }
}

/** True when an RGBA16F texture can be rendered into (EXT_color_buffer_float). */
export function probeFloatTargets(gl) {
  if (!gl.getExtension('EXT_color_buffer_float')) return false;
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, 4, 4, 0, gl.RGBA, gl.HALF_FLOAT, null);
  const fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.deleteFramebuffer(fb);
  gl.deleteTexture(tex);
  return ok;
}

function texParams(gl, target, filter, wrap = gl.CLAMP_TO_EDGE) {
  gl.texParameteri(target, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(target, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(target, gl.TEXTURE_WRAP_S, wrap);
  gl.texParameteri(target, gl.TEXTURE_WRAP_T, wrap);
  if (target === gl.TEXTURE_CUBE_MAP) gl.texParameteri(target, gl.TEXTURE_WRAP_R, wrap);
}

/**
 * Colour render target, optionally with a sampleable depth texture.
 * hdr: RGBA16F when supported, otherwise RGBA8 (shaders scale values down
 * via HDR_ENC so some headroom above 1.0 survives).
 */
export function createTarget(gl, w, h, { hdr = true, floatOK = true, depth = false, filter = gl.LINEAR } = {}) {
  const t = { w, h, fb: gl.createFramebuffer(), tex: gl.createTexture(), depthTex: null };
  gl.bindTexture(gl.TEXTURE_2D, t.tex);
  if (hdr && floatOK) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
  else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  texParams(gl, gl.TEXTURE_2D, filter);
  gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.tex, 0);
  if (depth) {
    t.depthTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t.depthTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, w, h, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
    texParams(gl, gl.TEXTURE_2D, gl.NEAREST);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, t.depthTex, 0);
  }
  const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
  if (status !== gl.FRAMEBUFFER_COMPLETE) console.warn('[render] incomplete framebuffer', status.toString(16));
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return t;
}

export function destroyTarget(gl, t) {
  if (!t) return;
  gl.deleteFramebuffer(t.fb);
  gl.deleteTexture(t.tex);
  if (t.depthTex) gl.deleteTexture(t.depthTex);
}

/**
 * Omnidirectional shadow map: a cube texture storing distance/range, plus a
 * framebuffer and depth renderbuffer reused for all six faces.
 * Without float targets the distance is packed into two 8-bit channels and
 * must be sampled with NEAREST.
 */
export function createShadowCube(gl, size, floatOK) {
  const s = { size, floatOK, tex: gl.createTexture(), fb: gl.createFramebuffer(), depth: gl.createRenderbuffer() };
  gl.bindTexture(gl.TEXTURE_CUBE_MAP, s.tex);
  for (let f = 0; f < 6; f++) {
    const face = gl.TEXTURE_CUBE_MAP_POSITIVE_X + f;
    if (floatOK) gl.texImage2D(face, 0, gl.R16F, size, size, 0, gl.RED, gl.HALF_FLOAT, null);
    else gl.texImage2D(face, 0, gl.RGBA8, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  }
  texParams(gl, gl.TEXTURE_CUBE_MAP, floatOK ? gl.LINEAR : gl.NEAREST);
  gl.bindRenderbuffer(gl.RENDERBUFFER, s.depth);
  gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, size, size);
  gl.bindFramebuffer(gl.FRAMEBUFFER, s.fb);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, s.depth);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return s;
}

export function destroyShadowCube(gl, s) {
  if (!s) return;
  gl.deleteTexture(s.tex);
  gl.deleteFramebuffer(s.fb);
  gl.deleteRenderbuffer(s.depth);
}
