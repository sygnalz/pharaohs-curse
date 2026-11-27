// CPU-side geometry builder shared by the level builder and the model library.
// Produces plain typed arrays the renderer turns into GPU meshes:
//   { positions: Float32Array(n*3), normals: Float32Array(n*3),
//     uvs: Float32Array(n*2), colors: Float32Array(n*3), indices: Uint32Array }
// Every shape takes a vertex color [r,g,b] (linear, 0..1) and an optional
// column-major mat4 that transforms it before it is added.

import { transformPoint, transformDir, v3norm, TAU } from './math.js';

export class GeomBuilder {
  constructor() {
    this.p = [];
    this.n = [];
    this.uv = [];
    this.c = [];
    this.i = [];
  }

  get vertexCount() {
    return this.p.length / 3;
  }

  /** Low-level: add one vertex, returns its index. */
  vertex(pos, nrm, uv, col, m) {
    if (m) {
      pos = transformPoint(m, pos);
      nrm = v3norm(transformDir(m, nrm));
    }
    this.p.push(pos[0], pos[1], pos[2]);
    this.n.push(nrm[0], nrm[1], nrm[2]);
    this.uv.push(uv[0], uv[1]);
    this.c.push(col[0], col[1], col[2]);
    return this.vertexCount - 1;
  }

  tri(a, b, c) {
    this.i.push(a, b, c);
  }

  /** Quad from 4 corners (counter-clockwise when seen from the front). */
  quad(p0, p1, p2, p3, nrm, col, m, uvScale = [1, 1]) {
    const a = this.vertex(p0, nrm, [0, 0], col, m);
    const b = this.vertex(p1, nrm, [uvScale[0], 0], col, m);
    const c = this.vertex(p2, nrm, [uvScale[0], uvScale[1]], col, m);
    const d = this.vertex(p3, nrm, [0, uvScale[1]], col, m);
    this.tri(a, b, c);
    this.tri(a, c, d);
    return this;
  }

  /**
   * Axis-aligned box centred at (cx,cy,cz) with full size (sx,sy,sz).
   * faces: optional {top,bottom,px,nx,pz,nz} booleans (default all true) so
   * the level builder can skip hidden faces.
   */
  box(cx, cy, cz, sx, sy, sz, col, m = null, faces = null) {
    const x0 = cx - sx / 2, x1 = cx + sx / 2;
    const y0 = cy - sy / 2, y1 = cy + sy / 2;
    const z0 = cz - sz / 2, z1 = cz + sz / 2;
    const f = faces || {};
    const on = (k) => f[k] !== false;
    if (on('top')) this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], col, m, [sx, sz]);
    if (on('bottom')) this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], col, m, [sx, sz]);
    if (on('pz')) this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], col, m, [sx, sy]);
    if (on('nz')) this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], col, m, [sx, sy]);
    if (on('px')) this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], col, m, [sz, sy]);
    if (on('nx')) this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], col, m, [sz, sy]);
    return this;
  }

  /**
   * Vertical cylinder / cone / frustum. Base centre at (cx,y0,cz), height h,
   * bottom radius r0, top radius r1 (0 for a cone). Caps optional.
   */
  cylinder(cx, y0, cz, r0, r1, h, col, m = null, segments = 8, caps = true) {
    const y1 = y0 + h;
    const slope = (r0 - r1) / h;
    for (let s = 0; s < segments; s++) {
      const a0 = (s / segments) * TAU, a1 = ((s + 1) / segments) * TAU;
      const c0 = Math.cos(a0), s0 = Math.sin(a0), c1 = Math.cos(a1), s1 = Math.sin(a1);
      const n0 = v3norm([c0, slope, s0]), n1 = v3norm([c1, slope, s1]);
      const u0 = s / segments, u1 = (s + 1) / segments;
      const a = this.vertex([cx + c0 * r0, y0, cz + s0 * r0], n0, [u0, 0], col, m);
      const b = this.vertex([cx + c1 * r0, y0, cz + s1 * r0], n1, [u1, 0], col, m);
      const c = this.vertex([cx + c1 * r1, y1, cz + s1 * r1], n1, [u1, 1], col, m);
      const d = this.vertex([cx + c0 * r1, y1, cz + s0 * r1], n0, [u0, 1], col, m);
      this.tri(a, c, b);
      this.tri(a, d, c);
    }
    if (caps) {
      if (r1 > 0) this.disc(cx, y1, cz, r1, [0, 1, 0], col, m, segments);
      if (r0 > 0) this.disc(cx, y0, cz, r0, [0, -1, 0], col, m, segments);
    }
    return this;
  }

  /** Flat horizontal disc facing +Y or -Y (nrm). */
  disc(cx, y, cz, r, nrm, col, m = null, segments = 8) {
    const centre = this.vertex([cx, y, cz], nrm, [0.5, 0.5], col, m);
    const ring = [];
    for (let s = 0; s < segments; s++) {
      const a = (s / segments) * TAU;
      ring.push(this.vertex([cx + Math.cos(a) * r, y, cz + Math.sin(a) * r], nrm, [0.5 + Math.cos(a) * 0.5, 0.5 + Math.sin(a) * 0.5], col, m));
    }
    for (let s = 0; s < segments; s++) {
      const a = ring[s], b = ring[(s + 1) % segments];
      if (nrm[1] > 0) this.tri(centre, b, a);
      else this.tri(centre, a, b);
    }
    return this;
  }

  /** Low-poly UV sphere centred at (cx,cy,cz). sy lets you squash it. */
  sphere(cx, cy, cz, r, col, m = null, rings = 6, segments = 8, sy = 1) {
    const start = this.vertexCount;
    for (let y = 0; y <= rings; y++) {
      const v = y / rings, phi = v * Math.PI;
      for (let s = 0; s <= segments; s++) {
        const u = s / segments, th = u * TAU;
        const nx = Math.sin(phi) * Math.cos(th), ny = Math.cos(phi), nz = Math.sin(phi) * Math.sin(th);
        this.vertex([cx + nx * r, cy + ny * r * sy, cz + nz * r], v3norm([nx, ny / (sy || 1), nz]), [u, v], col, m);
      }
    }
    const row = segments + 1;
    for (let y = 0; y < rings; y++) {
      for (let s = 0; s < segments; s++) {
        const a = start + y * row + s, b = a + 1, c = a + row, d = c + 1;
        this.tri(a, b, d);
        this.tri(a, d, c);
      }
    }
    return this;
  }

  /** Square pyramid (base centred at cx,y0,cz). Useful for spikes, capstones. */
  pyramid(cx, y0, cz, base, h, col, m = null) {
    const b = base / 2, top = [cx, y0 + h, cz];
    const c = [[cx - b, y0, cz - b], [cx + b, y0, cz - b], [cx + b, y0, cz + b], [cx - b, y0, cz + b]];
    for (let k = 0; k < 4; k++) {
      const p0 = c[k], p1 = c[(k + 1) % 4];
      const e1 = [p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]];
      const e2 = [top[0] - p0[0], top[1] - p0[1], top[2] - p0[2]];
      const n = v3norm([e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]);
      const flip = n[1] < 0 ? -1 : 1;
      const nn = [n[0] * -flip, Math.abs(n[1]), n[2] * -flip];
      const ia = this.vertex(p0, nn, [0, 0], col, m);
      const ib = this.vertex(p1, nn, [1, 0], col, m);
      const ic = this.vertex(top, nn, [0.5, 1], col, m);
      this.tri(ia, ic, ib);
    }
    this.quad(c[0], c[1], c[2], c[3], [0, -1, 0], col, m);
    return this;
  }

  /** Append another builder's geometry, optionally transformed. */
  merge(other, m = null) {
    const base = this.vertexCount;
    const n = other.vertexCount;
    for (let k = 0; k < n; k++) {
      this.vertex(
        [other.p[k * 3], other.p[k * 3 + 1], other.p[k * 3 + 2]],
        [other.n[k * 3], other.n[k * 3 + 1], other.n[k * 3 + 2]],
        [other.uv[k * 2], other.uv[k * 2 + 1]],
        [other.c[k * 3], other.c[k * 3 + 1], other.c[k * 3 + 2]],
        m,
      );
    }
    for (const idx of other.i) this.i.push(idx + base);
    return this;
  }

  isEmpty() {
    return this.i.length === 0;
  }

  /** Freeze into typed arrays for renderer.createMesh(). */
  build() {
    return {
      positions: new Float32Array(this.p),
      normals: new Float32Array(this.n),
      uvs: new Float32Array(this.uv),
      colors: new Float32Array(this.c),
      indices: new Uint32Array(this.i),
    };
  }
}
