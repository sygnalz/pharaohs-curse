// Tiny rigging system for the model library.
//
// A model (ModelDef) is a list of parts. Each part:
//   - has geometry built directly in *model space* (feet at y = 0, facing +Z),
//     split into one GeomBuilder per material,
//   - has a pivot (joint position in model space) and a parent part.
// Every frame a pose function fills per-part rotation / translation / scale
// values (Pose). The part's local matrix is
//   T(pivot + move) * Ry * Rx * Rz * S * T(-pivot)
// so rotations happen around the joint, and the final matrix is
//   parentFinal * local   (the root part's parent is the entity world matrix).
// Because geometry is already in model space, a part at rest pose (all zero)
// sits exactly where it was built — no bind-pose bookkeeping needed.

import { GeomBuilder } from '../core/geom.js';
import { TAU, saturate, v3norm, v3cross, v3len } from '../core/math.js';
import { MAT } from './mats.js';

// ---------- animation helpers ----------
/** 0..1 progress of x through [a0, a1]. */
export const seg = (x, a0, a1) => saturate((x - a0) / (a1 - a0));
export const easeOut = (x) => 1 - (1 - x) * (1 - x) * (1 - x);
export const easeIn = (x) => x * x;
export const easeInOut = (x) => x * x * (3 - 2 * x);
/** Deterministic pseudo-random 0..1 from a number (for build-time variety and flicker). */
export const hash = (n) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};
/** Gait phase in radians: anim.phase if gameplay supplies one, else time * rate. */
export const gait = (A, rate) => (A.phase === A.phase ? A.phase : A.t * rate);
/** 0 → 1 → 0 bump over an attack, for "flare up" style attacks. */
export const flare = (a) => (a > 0 ? Math.sin(Math.min(a, 1) * Math.PI) : 0);

/**
 * Three-stage attack blend. stages = [s1 windup, s2 strike, s3 recover], each 0..1.
 * Returns rest → wind → strike → back to rest.
 */
export const stage3 = (st, rest, wind, strike) => {
  const v = rest + (wind - rest) * st[0];
  const w = v + (strike - v) * st[1];
  return w + (rest - w) * st[2];
};

// ---------- matrix helpers (allocation-free) ----------
/** out = T(p + t) * Ry(ry) * Rx(rx) * Rz(rz) * S(s) * T(-p). Column-major. */
export function composeTRS(out, tx, ty, tz, rx, ry, rz, sx, sy, sz, px = 0, py = 0, pz = 0) {
  const cx = Math.cos(rx), snx = Math.sin(rx);
  const cy = Math.cos(ry), sny = Math.sin(ry);
  const cz = Math.cos(rz), snz = Math.sin(rz);
  // R = Ry * Rx * Rz (row/col notation m<row><col>)
  const m00 = cy * cz + sny * snx * snz, m01 = -cy * snz + sny * snx * cz, m02 = sny * cx;
  const m10 = cx * snz, m11 = cx * cz, m12 = -snx;
  const m20 = -sny * cz + cy * snx * snz, m21 = sny * snz + cy * snx * cz, m22 = cy * cx;
  out[0] = m00 * sx; out[1] = m10 * sx; out[2] = m20 * sx; out[3] = 0;
  out[4] = m01 * sy; out[5] = m11 * sy; out[6] = m21 * sy; out[7] = 0;
  out[8] = m02 * sz; out[9] = m12 * sz; out[10] = m22 * sz; out[11] = 0;
  out[12] = px + tx - (out[0] * px + out[4] * py + out[8] * pz);
  out[13] = py + ty - (out[1] * px + out[5] * py + out[9] * pz);
  out[14] = pz + tz - (out[2] * px + out[6] * py + out[10] * pz);
  out[15] = 1;
  return out;
}

/** out = a * b without allocating. `out` must not be `a`. */
export function mul(out, a, b) {
  for (let c = 0; c < 4; c++) {
    const b0 = b[c * 4], b1 = b[c * 4 + 1], b2 = b[c * 4 + 2], b3 = b[c * 4 + 3];
    out[c * 4] = a[0] * b0 + a[4] * b1 + a[8] * b2 + a[12] * b3;
    out[c * 4 + 1] = a[1] * b0 + a[5] * b1 + a[9] * b2 + a[13] * b3;
    out[c * 4 + 2] = a[2] * b0 + a[6] * b1 + a[10] * b2 + a[14] * b3;
    out[c * 4 + 3] = a[3] * b0 + a[7] * b1 + a[11] * b2 + a[15] * b3;
  }
  return out;
}

/** Build-time transform (allocates): translate, rotate (Ry*Rx*Rz), scale. */
export const xf = (tx, ty, tz, rx = 0, ry = 0, rz = 0, sx = 1, sy = sx, sz = sx) =>
  composeTRS(new Float32Array(16), tx, ty, tz, rx, ry, rz, sx, sy, sz);

function basis(o, x, y, z) {
  return new Float32Array([x[0], x[1], x[2], 0, y[0], y[1], y[2], 0, z[0], z[1], z[2], 0, o[0], o[1], o[2], 1]);
}

// ---------- shape helpers (build time) ----------
/**
 * Box stretched from a to b (a "bone"). w = width across, h = thickness.
 * `up` hints which way the h side faces (default world up, so w is horizontal).
 */
export function beam(g, a, b, w, h, col, up = [0, 1, 0], ext = 0) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const len = v3len(d);
  if (len < 1e-6) return g;
  const z = [d[0] / len, d[1] / len, d[2] / len];
  let x = v3cross(up, z);
  if (v3len(x) < 1e-4) x = v3cross([1, 0, 0], z);
  if (v3len(x) < 1e-4) x = v3cross([0, 0, 1], z);
  x = v3norm(x);
  const y = v3cross(z, x);
  g.box(0, 0, len / 2, w, h, len + ext * 2, col, basis(a, x, y, z));
  return g;
}

/** Cylinder / cone from point a to point b (radii r0 at a, r1 at b). */
export function tube(g, a, b, r0, r1, col, segs = 6, caps = true) {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const len = v3len(d);
  if (len < 1e-6) return g;
  const y = [d[0] / len, d[1] / len, d[2] / len];
  const hint = Math.abs(y[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const x = v3norm(v3cross(y, hint));
  const z = v3cross(x, y);
  g.cylinder(0, 0, 0, r0, r1, len, col, basis(a, x, y, z), segs, caps);
  return g;
}

/** Chain of beams through a list of points; w may be a number or per-segment array. */
export function polyline(g, pts, w, h, col, up = [0, 1, 0], ext = 0.01) {
  for (let i = 0; i < pts.length - 1; i++) {
    beam(g, pts[i], pts[i + 1], Array.isArray(w) ? w[i] : w, h, col, up, ext);
  }
  return g;
}

/** Chain of tubes through a list of points. */
export function polytube(g, pts, r, col, segs = 6) {
  for (let i = 0; i < pts.length - 1; i++) tube(g, pts[i], pts[i + 1], r, r, col, segs, true);
  return g;
}

/**
 * Ellipsoid with correct normals (GeomBuilder.sphere with a non-uniform
 * matrix would skew them). c = centre, r = [rx, ry, rz]. m may rotate/translate.
 */
export function ellipsoid(g, c, r, col, m = null, rings = 6, segs = 8) {
  const start = g.vertexCount;
  for (let y = 0; y <= rings; y++) {
    const v = y / rings, phi = v * Math.PI;
    for (let s = 0; s <= segs; s++) {
      const u = s / segs, th = u * TAU;
      const nx = Math.sin(phi) * Math.cos(th), ny = Math.cos(phi), nz = Math.sin(phi) * Math.sin(th);
      g.vertex(
        [c[0] + nx * r[0], c[1] + ny * r[1], c[2] + nz * r[2]],
        v3norm([nx / r[0], ny / r[1], nz / r[2]]),
        [u, v], col, m,
      );
    }
  }
  const row = segs + 1;
  for (let y = 0; y < rings; y++) {
    for (let s = 0; s < segs; s++) {
      const a = start + y * row + s, b = a + 1, cc = a + row, d = cc + 1;
      g.tri(a, b, d);
      g.tri(a, d, cc);
    }
  }
  return g;
}

/** Flat two-sided polygon (fan from pts[0]) — wings, fins, fletching. */
export function membrane(g, pts, col) {
  const p0 = pts[0], p1 = pts[1], p2 = pts[2];
  const n = v3norm(v3cross([p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]], [p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]]));
  const neg = [-n[0], -n[1], -n[2]];
  const front = pts.map((p) => g.vertex(p, n, [0, 0], col));
  const back = pts.map((p) => g.vertex(p, neg, [0, 0], col));
  for (let k = 1; k < pts.length - 1; k++) {
    g.tri(front[0], front[k], front[k + 1]);
    g.tri(back[0], back[k + 1], back[k]);
  }
  return g;
}

/** Two-sided spiral ribbon around Y (sand funnel). Angles in radians. */
export function helixRibbon(g, y0, y1, r0, r1, a0, turns, span, steps, col) {
  const vf = [], vb = [];
  for (let i = 0; i <= steps; i++) {
    const f = i / steps, y = y0 + (y1 - y0) * f, r = r0 + (r1 - r0) * f, a = a0 + turns * TAU * f;
    for (const da of [0, span]) {
      const ang = a + da, nx = Math.cos(ang), nz = Math.sin(ang);
      const p = [nx * r, y, nz * r];
      vf.push(g.vertex(p, [nx, 0, nz], [f, da ? 1 : 0], col));
      vb.push(g.vertex(p, [-nx, 0, -nz], [f, da ? 1 : 0], col));
    }
  }
  for (let i = 0; i < steps; i++) {
    const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
    g.tri(vf[a], vf[b], vf[d]); g.tri(vf[a], vf[d], vf[c]);
    g.tri(vb[a], vb[d], vb[b]); g.tri(vb[a], vb[c], vb[d]);
  }
  return g;
}

/** Closed zig-zag ring of beams around Y at height y (lightning rings, auras). */
export function zigzagRing(g, r, y, n, amp, w, col, m = null) {
  const pts = [];
  for (let k = 0; k <= n; k++) {
    const a = (k / n) * TAU, yy = y + (k % 2 ? amp : -amp);
    pts.push([Math.cos(a) * r, yy, Math.sin(a) * r]);
  }
  const tmp = new GeomBuilder();
  polyline(tmp, pts, w, w, col, [0, 1, 0], w * 0.5);
  g.merge(tmp, m);
  return g;
}

// ---------- model definition ----------
class PartBuilder {
  constructor(name, index, pivot, parentIndex) {
    this.name = name;
    this.index = index;
    this.pivot = pivot;
    this.parentIndex = parentIndex;
    this.geoms = new Map(); // material object -> GeomBuilder
    this.meshes = []; // filled by finalize: [{ mesh, material }]
  }
  /** GeomBuilder for this part + material (name from MAT, or a material object). */
  g(mat) {
    const m = typeof mat === 'string' ? MAT[mat] : mat;
    if (!m) throw new Error(`unknown material "${mat}" in part ${this.name}`);
    let b = this.geoms.get(m);
    if (!b) this.geoms.set(m, (b = new GeomBuilder()));
    return b;
  }
}

export class ModelDef {
  constructor(name, size) {
    this.name = name;
    this.size = Object.freeze({ radius: size.radius, height: size.height });
    this.parts = [];
    this.index = Object.create(null);
    this.poseFn = () => {};
    this._add('root', [0, 0, 0], -1);
  }
  _add(name, pivot, parentIndex) {
    if (this.index[name] !== undefined) throw new Error(`${this.name}: duplicate part ${name}`);
    const p = new PartBuilder(name, this.parts.length, pivot, parentIndex);
    this.parts.push(p);
    this.index[name] = p.index;
    return p;
  }
  /** Add a part. Parents must be added before children. */
  part(name, pivot = [0, 0, 0], parent = 'root') {
    const pi = this.index[parent];
    if (pi === undefined) throw new Error(`${this.name}: unknown parent ${parent}`);
    return this._add(name, pivot, pi);
  }
  get(name) {
    return this.parts[this.index[name]];
  }
  /** fn(A, P) — A = normalised anim, P = Pose to fill. */
  pose(fn) {
    this.poseFn = fn;
    return this;
  }
  /** Upload geometry: one mesh per part per material. */
  finalize(renderer) {
    for (const p of this.parts) {
      for (const [mat, g] of p.geoms) {
        if (!g.isEmpty()) p.meshes.push({ mesh: renderer.createMesh(g.build()), material: mat });
      }
      p.geoms = null;
    }
    const n = this.parts.length;
    this.params = new Float32Array(n * 9); // rx ry rz tx ty tz sx sy sz
    this.hidden = new Uint8Array(n);
    this.hiddenEff = new Uint8Array(n);
    this.glow = new Float32Array(n);
    this.world = this.parts.map(() => new Float32Array(16));
    this.local = new Float32Array(16);
    this.poser = new Pose(this);
    return this;
  }

  /**
   * Pose the model and push draws. pool supplies recycled matrices / draw
   * objects / tint vectors. Returns number of draws pushed.
   */
  emit(world, A, out, pool) {
    const P = this.poser;
    P.reset();
    this.poseFn(A, P);
    if (P.skip) return 0;

    // Model-wide tint: pose tint * caller tint * hurt flash (warm red).
    let tint;
    const h = A.hurt;
    if (h > 0 || P.tint || A.tint) {
      tint = pool.vec3();
      let r = 1, gg = 1, b = 1;
      if (P.tint) { r *= P.tint[0]; gg *= P.tint[1]; b *= P.tint[2]; }
      if (A.tint) { r *= A.tint[0]; gg *= A.tint[1]; b *= A.tint[2]; }
      if (h > 0) { r *= 1 + 1.8 * h; gg *= 1 - 0.35 * h; b *= 1 - 0.35 * h; }
      tint[0] = r; tint[1] = gg; tint[2] = b;
    }

    const parts = this.parts, prm = this.params, n = parts.length;
    let count = 0;
    for (let i = 0; i < n; i++) {
      const part = parts[i], pi = part.parentIndex;
      const hid = this.hidden[i] || (pi >= 0 && this.hiddenEff[pi]) ? 1 : 0;
      this.hiddenEff[i] = hid;
      if (hid) continue;
      const o = i * 9, pv = part.pivot;
      composeTRS(this.local, prm[o + 3], prm[o + 4], prm[o + 5], prm[o], prm[o + 1], prm[o + 2],
        prm[o + 6], prm[o + 7], prm[o + 8], pv[0], pv[1], pv[2]);
      mul(this.world[i], pi >= 0 ? this.world[pi] : world, this.local);
      const meshes = part.meshes;
      if (meshes.length === 0) continue;
      // One pooled matrix per part, shared by that part's per-material draws.
      const m = pool.mat();
      m.set(this.world[i]);
      const boost = this.glow[i] + P.boost;
      for (let k = 0; k < meshes.length; k++) {
        const pm = meshes[k];
        const d = pool.draw();
        d.mesh = pm.mesh;
        d.material = P.material && pm.material.blend === 'add' ? P.material : pm.material;
        d.model = m;
        d.tint = tint;
        d.emissiveBoost = boost > 0 ? boost : undefined;
        out.push(d);
        count++;
      }
    }
    return count;
  }
}

/** Per-model pose accumulator. rot/move add up, scale multiplies. */
export class Pose {
  constructor(def) {
    this.def = def;
    this.index = def.index;
    this.p = def.params;
    this.reset();
  }
  reset() {
    const p = this.p;
    for (let o = 0; o < p.length; o += 9) {
      p[o] = p[o + 1] = p[o + 2] = p[o + 3] = p[o + 4] = p[o + 5] = 0;
      p[o + 6] = p[o + 7] = p[o + 8] = 1;
    }
    this.def.hidden.fill(0);
    this.def.glow.fill(0);
    this.tint = null; // optional [r,g,b] multiplier for the whole model
    this.boost = 0; // emissiveBoost added to every draw
    this.material = null; // overrides the material of every additive part (orb colours)
    this.skip = false; // draw nothing
  }
  _o(name) {
    const i = this.index[name];
    if (i === undefined) throw new Error(`${this.def.name}: unknown part ${name}`);
    return i * 9;
  }
  rot(name, rx, ry = 0, rz = 0) {
    const o = this._o(name), p = this.p;
    p[o] += rx; p[o + 1] += ry; p[o + 2] += rz;
    return this;
  }
  move(name, x, y = 0, z = 0) {
    const o = this._o(name), p = this.p;
    p[o + 3] += x; p[o + 4] += y; p[o + 5] += z;
    return this;
  }
  scale(name, x, y = x, z = x) {
    const o = this._o(name), p = this.p;
    p[o + 6] *= x; p[o + 7] *= y; p[o + 8] *= z;
    return this;
  }
  hide(name, on = true) {
    if (on) this.def.hidden[this._o(name) / 9] = 1;
    return this;
  }
  /** Extra emissiveBoost for one part (children unaffected). */
  glowPart(name, b) {
    this.def.glow[this._o(name) / 9] += b;
    return this;
  }
}
