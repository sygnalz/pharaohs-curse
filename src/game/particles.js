// CPU particle pool. Simulated as structure-of-arrays for speed, then packed
// into the renderer's stride-8 layout (x,y,z,size,r,g,b,a) once per frame.
// Besides pooled particles there is a per-frame "instant" layer for things
// drawn fresh every frame (telegraph rings, water waves) that have no life.

const MAX = 3000;
const MAX_INSTANT = 1200;
const STRIDE = 8;

export function createParticles() {
  const px = new Float32Array(MAX), py = new Float32Array(MAX), pz = new Float32Array(MAX);
  const vx = new Float32Array(MAX), vy = new Float32Array(MAX), vz = new Float32Array(MAX);
  const life = new Float32Array(MAX), maxLife = new Float32Array(MAX);
  const size0 = new Float32Array(MAX), size1 = new Float32Array(MAX);
  const cr = new Float32Array(MAX), cg = new Float32Array(MAX), cb = new Float32Array(MAX), ca = new Float32Array(MAX);
  const grav = new Float32Array(MAX), drag = new Float32Array(MAX);
  let count = 0;

  const out = new Float32Array((MAX + MAX_INSTANT) * STRIDE);
  let instantCount = 0;
  const frameData = { count: 0, data: out };

  /**
   * Spawn one particle. o: {x,y,z, vx,vy,vz, life, size, size1, color:[r,g,b], a, gravity, drag}
   * When the pool is full we overwrite a random slot: losing one old ember is
   * better than dropping a new hit spark.
   */
  function spawn(x, y, z, vxx, vyy, vzz, lifeS, size, sizeEnd, r, g, b, a = 1, gravity = 0, dragK = 0) {
    let i = count < MAX ? count++ : (Math.random() * MAX) | 0;
    px[i] = x; py[i] = y; pz[i] = z;
    vx[i] = vxx; vy[i] = vyy; vz[i] = vzz;
    life[i] = maxLife[i] = Math.max(0.01, lifeS);
    size0[i] = size; size1[i] = sizeEnd;
    cr[i] = r; cg[i] = g; cb[i] = b; ca[i] = a;
    grav[i] = gravity; drag[i] = dragK;
  }

  /** Radial burst helper used for hits, deaths, pickups. */
  function burst(x, y, z, n, speed, lifeS, size, color, opts = {}) {
    const up = opts.up ?? 0.5, gravity = opts.gravity ?? 0, dragK = opts.drag ?? 2, a = opts.a ?? 1;
    const jitter = opts.colorJitter ?? 0.15;
    for (let k = 0; k < n; k++) {
      const ang = Math.random() * Math.PI * 2;
      const s = speed * (0.35 + Math.random() * 0.65);
      const j = 1 - jitter + Math.random() * jitter * 2;
      spawn(x, y, z, Math.cos(ang) * s, (Math.random() * 2 - 1 + up) * s * 0.6, Math.sin(ang) * s,
        lifeS * (0.6 + Math.random() * 0.6), size * (0.7 + Math.random() * 0.6), opts.sizeEnd ?? size * 0.2,
        color[0] * j, color[1] * j, color[2] * j, a, gravity, dragK);
    }
  }

  /** A particle that lives for exactly this frame (telegraphs, rings). */
  function instant(x, y, z, size, r, g, b, a = 1) {
    if (instantCount >= MAX_INSTANT) return;
    const o = (MAX + instantCount++) * STRIDE; // instant layer sits after the pool region in the scratch buffer
    out[o] = x; out[o + 1] = y; out[o + 2] = z; out[o + 3] = size;
    out[o + 4] = r; out[o + 5] = g; out[o + 6] = b; out[o + 7] = a;
  }

  /** Ring of instant particles on the ground (telegraph markers, shockwaves). */
  function ring(x, y, z, radius, n, size, color, a = 1, phase = 0) {
    for (let k = 0; k < n; k++) {
      const ang = phase + (k / n) * Math.PI * 2;
      instant(x + Math.cos(ang) * radius, y, z + Math.sin(ang) * radius, size, color[0], color[1], color[2], a);
    }
  }

  function update(dt) {
    let i = 0;
    while (i < count) {
      life[i] -= dt;
      if (life[i] <= 0) {
        // swap-remove keeps the live particles packed at the front
        count--;
        if (i !== count) {
          px[i] = px[count]; py[i] = py[count]; pz[i] = pz[count];
          vx[i] = vx[count]; vy[i] = vy[count]; vz[i] = vz[count];
          life[i] = life[count]; maxLife[i] = maxLife[count];
          size0[i] = size0[count]; size1[i] = size1[count];
          cr[i] = cr[count]; cg[i] = cg[count]; cb[i] = cb[count]; ca[i] = ca[count];
          grav[i] = grav[count]; drag[i] = drag[count];
        }
        continue;
      }
      const d = Math.exp(-drag[i] * dt);
      vx[i] *= d; vy[i] = vy[i] * d - grav[i] * dt; vz[i] *= d;
      px[i] += vx[i] * dt; py[i] += vy[i] * dt; pz[i] += vz[i] * dt;
      if (py[i] < 0.02) { py[i] = 0.02; vy[i] *= -0.3; }
      i++;
    }
  }

  /** Pack pool + instant layer into the renderer's buffer. */
  function pack() {
    let o = 0;
    for (let i = 0; i < count; i++) {
      const t = life[i] / maxLife[i];           // 1 → 0 over the lifetime
      const fadeIn = Math.min(1, (1 - t) * 8);  // avoid popping in at full alpha
      out[o] = px[i]; out[o + 1] = py[i]; out[o + 2] = pz[i];
      out[o + 3] = size1[i] + (size0[i] - size1[i]) * t;
      out[o + 4] = cr[i]; out[o + 5] = cg[i]; out[o + 6] = cb[i];
      out[o + 7] = ca[i] * Math.min(1, t * 2.5) * fadeIn;
      o += STRIDE;
    }
    // move the instant layer down so the buffer is contiguous
    if (instantCount > 0) out.copyWithin(o, MAX * STRIDE, (MAX + instantCount) * STRIDE);
    frameData.count = count + instantCount;
    instantCount = 0;
    return frameData;
  }

  function clear() {
    count = 0;
    instantCount = 0;
  }

  return { spawn, burst, instant, ring, update, pack, clear, get count() { return count; } };
}

// Shared palettes so every module's effects feel consistent.
export const COLORS = {
  // Flames are additive and overlap a lot, so keep each particle dim and
  // strongly orange: brighter values stack up and tone-map to white.
  flame: [1.15, 0.36, 0.06],
  flameCore: [1.3, 0.62, 0.14],
  ember: [1.6, 0.45, 0.06],
  spark: [3.5, 2.6, 1.2],
  sand: [0.75, 0.58, 0.36],
  bandage: [0.78, 0.72, 0.58],
  dust: [0.9, 0.75, 0.5],
  blood: [0.5, 0.12, 0.08],
  bat: [0.2, 0.15, 0.15],
  scarab: [0.15, 0.4, 0.3],
  heal: [0.6, 2.2, 0.9],
  gold: [3.0, 2.1, 0.7],
  curse: [0.6, 2.8, 1.4],
  fire: [3.4, 1.3, 0.3],
  water: [0.4, 1.4, 3.2],
  sandSpirit: [2.2, 1.6, 0.7],
  storm: [1.8, 2.0, 3.8],
  warn: [3.0, 0.6, 0.2],
  venom: [0.7, 2.6, 0.3],
  stone: [0.85, 0.78, 0.64],
  natron: [1.6, 2.2, 1.5],
  shadow: [0.07, 0.05, 0.1],
  chitin: [0.35, 0.24, 0.12],
  locust: [0.45, 0.42, 0.18],
  scale: [0.22, 0.3, 0.16],
};

export const ELEMENT_COLOR = { fire: COLORS.fire, water: COLORS.water, sand: COLORS.sandSpirit, storm: COLORS.storm };
