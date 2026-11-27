// GLSL ES 3.0 sources for every pass. Each fragment shader is assembled as
// header + shared helpers + body, so capability switches (float targets,
// packed shadow distances) are compile-time defines instead of branches.

/**
 * Fragment header. hdrEnc scales HDR colour on write (and 1/hdrEnc on read)
 * so RGBA8 fallback targets keep some headroom above 1.0.
 */
export function fsHeader({ hdrEnc = 1, packedShadow = false, defines = [] } = {}) {
  const f = (x) => (Number.isInteger(x) ? x.toFixed(1) : String(x));
  return `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp samplerCube;
#define HDR_ENC ${f(hdrEnc)}
#define HDR_DEC ${f(1 / hdrEnc)}
${packedShadow ? '#define PACKED_SHADOW 1' : ''}
${defines.map((d) => `#define ${d} 1`).join('\n')}
`;
}

// ---------------------------------------------------------------- helpers
export const COMMON = /* glsl */ `
const float PI = 3.14159265;
float sat(float x) { return clamp(x, 0.0, 1.0); }

// Cheap hashes / value noise. Good enough at our low internal resolution.
float hash12(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  float a = hash12(i);
  float b = hash12(i + vec2(1.0, 0.0));
  float c = hash12(i + vec2(0.0, 1.0));
  float d = hash12(i + vec2(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
float fbm(vec2 p) {
  return 0.5 * vnoise(p) + 0.3 * vnoise(p * 2.03 + 17.1) + 0.2 * vnoise(p * 4.11 + 41.7);
}
// Interleaved gradient noise: well distributed per-pixel jitter.
float ign(vec2 px) {
  return fract(52.9829189 * fract(dot(px, vec2(0.06711056, 0.00583715))));
}

float decodeShadow(vec4 t) {
#ifdef PACKED_SHADOW
  return t.r + t.g / 255.0;
#else
  return t.r;
#endif
}
vec4 encodeShadow(float v) {
#ifdef PACKED_SHADOW
  v = clamp(v, 0.0, 1.0);
  float hi = floor(v * 255.0) / 255.0;
  return vec4(hi, (v - hi) * 255.0, 0.0, 1.0);
#else
  return vec4(v, 0.0, 0.0, 1.0);
#endif
}
vec3 decHDR(vec4 c) { return c.rgb * HDR_DEC; }
vec4 encHDR(vec3 c) { return vec4(c * HDR_ENC, 1.0); }
`;

// ---------------------------------------------------------------- meshes
export const MESH_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNormal;
layout(location = 2) in vec2 aUv;
layout(location = 3) in vec3 aColor;
uniform mat4 uModel;
uniform mat3 uNormalMat;
uniform mat4 uViewProj;
out vec3 vWorld;
out vec3 vNormal;
out vec2 vUv;
out vec3 vColor;
void main() {
  vec4 w = uModel * vec4(aPos, 1.0);
  vWorld = w.xyz;
  vNormal = uNormalMat * aNormal;
  vUv = aUv;
  vColor = aColor;
  gl_Position = uViewProj * w;
}
`;

/** Writes distance-to-light / range into the cube face. */
export const SHADOW_FS = /* glsl */ `
in vec3 vWorld;
uniform vec3 uLightPos;
uniform float uRange;
out vec4 fragColor;
void main() {
  fragColor = encodeShadow(length(vWorld - uLightPos) / uRange);
}
`;

/**
 * Main surface shader. Compiled twice: opaque PBR, and with ADDITIVE for
 * unlit glow (colour * emissive, blended ONE/ONE).
 */
export const MATERIAL_FS = /* glsl */ `
in vec3 vWorld;
in vec3 vNormal;
in vec2 vUv;
in vec3 vColor;
out vec4 fragColor;

uniform vec3 uBaseColor;
uniform vec3 uEmissive;
uniform vec3 uTint;
uniform float uRoughness;
uniform float uMetalness;
uniform float uPulse;
uniform float uEmBoost;
uniform int uPattern;      // 0 none, 1 floor, 2 wall, 3 sand, 4 gold
uniform float uTime;
uniform vec3 uCamFwd;
uniform vec3 uCamTarget;
uniform vec3 uSky;
uniform vec3 uGround;
uniform vec4 uLightPos[8];  // xyz, range
uniform vec4 uLightCol[8];  // rgb * intensity
uniform int uLightCount;
uniform samplerCube uShadowCube;
uniform float uShadowOn;
uniform vec3 uFogColor;
uniform float uFogDensity;

float fogAmount(vec3 p) {
  float d = length(p - uCamTarget);
  return 1.0 - exp(-uFogDensity * max(d - 3.0, 0.0));
}

float pulseFactor() {
  return 1.0 - uPulse * 0.5 + uPulse * 0.5 * sin(uTime * 3.1 + vWorld.x * 0.7 + vWorld.z * 0.9 + vWorld.y * 1.3);
}

#ifdef ADDITIVE
void main() {
  vec3 c = uBaseColor * vColor * uTint * uEmissive * pulseFactor() * (1.0 + uEmBoost);
  c *= 1.0 - fogAmount(vWorld);
  fragColor = encHDR(c);
}
#else

// ---- procedural surface detail ------------------------------------------
float sdSeg(vec2 p, vec2 a, vec2 b) {
  vec2 pa = p - a;
  vec2 ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h);
}

// Five simple hieroglyph-like marks in a unit cell (x across, y up).
float glyphDist(vec2 p, float h) {
  float d = 1e3;
  if (h < 0.2) {            // ankh
    d = abs(length((p - vec2(0.5, 0.74)) * vec2(1.0, 0.8)) - 0.13);
    d = min(d, sdSeg(p, vec2(0.5, 0.08), vec2(0.5, 0.6)));
    d = min(d, sdSeg(p, vec2(0.26, 0.55), vec2(0.74, 0.55)));
  } else if (h < 0.4) {     // eye
    vec2 q = (p - vec2(0.5, 0.62)) * vec2(1.0, 2.0);
    d = abs(length(q) - 0.3);
    d = min(d, length(p - vec2(0.5, 0.62)) - 0.06);
    d = min(d, sdSeg(p, vec2(0.42, 0.47), vec2(0.34, 0.12)));
    d = min(d, sdSeg(p, vec2(0.62, 0.47), vec2(0.76, 0.22)));
  } else if (h < 0.6) {     // water ripples
    for (int i = 0; i < 3; i++) {
      float y = 0.22 + 0.26 * float(i);
      float zig = y + 0.07 * (abs(fract(p.x * 3.0) - 0.5) * 4.0 - 1.0);
      d = min(d, abs(p.y - zig));
    }
    d = max(d, abs(p.x - 0.5) - 0.36);
  } else if (h < 0.8) {     // staff / bird
    d = sdSeg(p, vec2(0.38, 0.08), vec2(0.38, 0.88));
    d = min(d, sdSeg(p, vec2(0.38, 0.88), vec2(0.68, 0.74)));
    d = min(d, sdSeg(p, vec2(0.38, 0.5), vec2(0.7, 0.28)));
  } else {                  // sun disc on two legs
    d = length(p - vec2(0.5, 0.66)) - 0.17;
    d = min(d, sdSeg(p, vec2(0.38, 0.45), vec2(0.3, 0.08)));
    d = min(d, sdSeg(p, vec2(0.62, 0.45), vec2(0.7, 0.08)));
  }
  return d;
}
float glyphMask(vec2 p, float h) {
  return 1.0 - smoothstep(0.05, 0.1, glyphDist(p, h));
}

// Sandstone blocks with mortar grooves, plus a carved frieze band.
void wallDetail(vec3 P, vec3 Ng, inout vec3 alb, inout vec3 N, inout float rough) {
  bool top = Ng.y > 0.6;
  vec2 q;
  vec3 tU;
  vec3 tV;
  float seed;
  if (top) {
    q = P.xz; tU = vec3(1.0, 0.0, 0.0); tV = vec3(0.0, 0.0, 1.0); seed = 3.0;
  } else if (abs(Ng.x) > abs(Ng.z)) {
    q = vec2(P.z, P.y); tU = vec3(0.0, 0.0, 1.0); tV = vec3(0.0, 1.0, 0.0);
    seed = floor(P.x + 0.5) * 7.0 + sign(Ng.x) * 3.0;
  } else {
    q = vec2(P.x, P.y); tU = vec3(1.0, 0.0, 0.0); tV = vec3(0.0, 1.0, 0.0);
    seed = floor(P.z + 0.5) * 11.0 + sign(Ng.z) * 5.0;
  }

  vec2 bs = top ? vec2(1.0, 1.0) : vec2(1.0, 0.5);
  float row = floor(q.y / bs.y);
  vec2 b = vec2(q.x / bs.x + 0.5 * mod(row, 2.0) + hash12(vec2(row, seed)) * 0.3, q.y / bs.y);
  vec2 id = floor(b);
  vec2 f = fract(b);
  vec2 e = min(f, 1.0 - f) * bs;          // distance to block edges in world units
  float edge = min(e.x, e.y);
  float groove = 1.0 - smoothstep(0.03, 0.06, edge);
  float bevel = 1.0 - smoothstep(0.03, 0.11, edge);
  vec2 away = vec2(f.x < 0.5 ? -1.0 : 1.0, f.y < 0.5 ? -1.0 : 1.0);
  vec2 g = e.x < e.y ? vec2(away.x, 0.0) : vec2(0.0, away.y);

  float bh = hash12(id + seed * 1.37);
  float grain = fbm(q * 3.1 + seed);
  float tone = (0.84 + 0.3 * bh) * (0.82 + 0.36 * grain);
  vec3 nOff = (tU * g.x + tV * g.y) * bevel * 0.55;
  // small chips and pits
  float pit = smoothstep(0.72, 0.8, vnoise(q * 9.0 + bh * 13.0));
  tone *= 1.0 - pit * 0.25;

  if (!top) {
    // carved frieze between 1.6 and 2.2: plastered band with glyphs
    const float LO = 1.6;
    const float HI = 2.2;
    float y = P.y;
    float inBand = step(LO, y) * step(y, HI);
    float frame = 1.0 - smoothstep(0.025, 0.055, min(abs(y - LO), abs(y - HI)));
    groove = max(groove * (1.0 - inBand), frame);
    if (inBand > 0.5) {
      const float CW = 0.42;
      float cx = q.x / CW;
      float cell = floor(cx);
      float gh = hash12(vec2(cell, seed + 1.7));
      vec2 gp = vec2(fract(cx), (y - LO) / (HI - LO));
      gp = (gp - 0.5) * vec2(1.2, 1.15) + 0.5;
      float m = glyphMask(gp, gh);
      const float E = 0.07;
      float mx = glyphMask(gp + vec2(E, 0.0), gh) - glyphMask(gp - vec2(E, 0.0), gh);
      float my = glyphMask(gp + vec2(0.0, E), gh) - glyphMask(gp - vec2(0.0, E), gh);
      nOff = (tU * mx + tV * my) * 0.9;
      tone *= 1.06;
      // faded pigment in some carvings: ochre, lapis, malachite
      float ph = hash12(vec2(cell * 3.1, seed));
      vec3 pigment = ph < 0.33 ? vec3(0.75, 0.3, 0.15) : (ph < 0.66 ? vec3(0.2, 0.32, 0.6) : vec3(0.25, 0.5, 0.35));
      alb = mix(alb, alb * pigment * 1.6, m * 0.45);
      tone *= 1.0 - m * 0.45;
      rough = mix(rough, 1.0, m);
    }
    // grime collects near the floor
    tone *= 0.62 + 0.38 * smoothstep(0.0, 0.9, y);
  }

  alb *= tone * (1.0 - groove * 0.55);
  rough = mix(rough, 1.0, groove);
  N = normalize(N + nOff);
}

// Hieroglyph walls: the normal sandstone blocks, overlaid with a tall carved
// panel of glyph columns inlaid with gold. The inlay glows with the
// material's emissive colour, and the glow shimmers: a slow light wave
// sweeps along the wall while each glyph twinkles on its own clock.
void glyphDetail(vec3 P, vec3 Ng, inout vec3 alb, inout vec3 N, inout float rough, inout vec3 em) {
  wallDetail(P, Ng, alb, N, rough);
  if (Ng.y > 0.6) return;                       // wall tops stay plain
  bool alongX = abs(Ng.x) <= abs(Ng.z);
  float u = alongX ? P.x : P.z;
  vec3 tU = alongX ? vec3(1.0, 0.0, 0.0) : vec3(0.0, 0.0, 1.0);
  vec3 tV = vec3(0.0, 1.0, 0.0);
  float seed = alongX ? floor(P.z + 0.5) * 11.0 + sign(Ng.z) * 5.0 : floor(P.x + 0.5) * 7.0 + sign(Ng.x) * 3.0;

  const float LO = 0.45;
  const float HI = 2.75;
  if (P.y < LO - 0.06 || P.y > HI + 0.06) return;
  // Smooth plaster panel with a thin gold frame line.
  float frameD = min(abs(P.y - LO), abs(P.y - HI));
  float frameLine = 1.0 - smoothstep(0.02, 0.045, frameD);
  if (P.y < LO || P.y > HI) {
    alb = mix(alb, vec3(0.9, 0.62, 0.24), frameLine);
    return;
  }
  // Columns of glyphs separated by carved rules.
  const float CW = 0.46;   // column width
  const float RH = 0.42;   // glyph row height
  float col = floor(u / CW);
  float cu = fract(u / CW);
  float row = floor((P.y - LO) / RH);
  float rv = fract((P.y - LO) / RH);
  float rule = 1.0 - smoothstep(0.015, 0.035, min(cu, 1.0 - cu) * CW);
  float gh = hash12(vec2(col * 1.7 + row * 13.1, seed));
  vec2 gp = (vec2(cu, rv) - 0.5) * vec2(1.25, 1.2) + 0.5;
  float m = glyphMask(gp, gh);
  const float E = 0.06;
  float mx = glyphMask(gp + vec2(E, 0.0), gh) - glyphMask(gp - vec2(E, 0.0), gh);
  float my = glyphMask(gp + vec2(0.0, E), gh) - glyphMask(gp - vec2(0.0, E), gh);
  N = normalize(N + (tU * mx + tV * my) * 0.8);

  // Pale plaster ground, darker in the carved rules, gold in the glyphs.
  alb = mix(alb, alb * 1.15 + vec3(0.04, 0.03, 0.01), 0.6) * (1.0 - rule * 0.5);
  alb = mix(alb, vec3(1.0, 0.7, 0.26), m);
  rough = mix(rough, 0.3, m);

  // Shimmer: a sweeping wave along the wall plus a per-glyph twinkle.
  float wave = pow(0.5 + 0.5 * sin(uTime * 1.4 - u * 0.9 - P.y * 0.5 + seed), 6.0);
  float twinkle = smoothstep(0.55, 1.0, sin(uTime * (1.3 + gh * 2.2) + gh * 40.0));
  float glow = 0.12 + 0.9 * wave + 0.6 * twinkle;
  em += uEmissive * m * glow + uEmissive * frameLine * 0.15;
}

// Large 2x2 tiles with gaps, per-tile tone and the odd crack.
void floorDetail(vec3 P, vec3 Ng, inout vec3 alb, inout vec3 N, inout float rough) {
  if (Ng.y < 0.5) return;
  vec2 t = P.xz * 0.5;
  vec2 id = floor(t);
  vec2 f = fract(t);
  vec2 e = min(f, 1.0 - f) * 2.0;
  float edge = min(e.x, e.y);
  float gap = 1.0 - smoothstep(0.035, 0.07, edge);
  float bevel = 1.0 - smoothstep(0.035, 0.14, edge);
  vec2 away = vec2(f.x < 0.5 ? -1.0 : 1.0, f.y < 0.5 ? -1.0 : 1.0);
  vec2 g = e.x < e.y ? vec2(away.x, 0.0) : vec2(0.0, away.y);
  float h1 = hash12(id);
  float h2 = hash12(id + 19.7);
  float h3 = hash12(id + 41.3);

  float tone = (0.82 + 0.3 * h1) * (0.8 + 0.4 * fbm(P.xz * 2.3)) * (0.82 + 0.3 * fbm(P.xz * 0.17 + 5.0));
  vec3 hue = mix(vec3(1.0), vec3(1.06, 0.97, 0.88), h2);
  // a slight per-tile tilt so the light catches tiles differently
  vec3 tilt = vec3(h2 - 0.5, 0.0, h3 - 0.5) * 0.08;
  vec3 nOff = vec3(g.x, 0.0, g.y) * bevel * 0.6 + tilt;

  // cracks: thin isolines of warped noise, only on some tiles
  float crack = 0.0;
  if (h3 > 0.55) {
    vec2 cp = P.xz * 1.1 + id * 7.0;
    float n = vnoise(cp + vnoise(cp * 2.0) * 0.8);
    crack = 1.0 - smoothstep(0.0, 0.035, abs(n - 0.5));
    crack *= smoothstep(0.05, 0.2, edge);
  }
  tone *= 1.0 - crack * 0.6;
  alb *= hue * tone * (1.0 - gap * 0.65);
  rough = mix(rough * (0.85 + 0.3 * h1), 1.0, max(gap, crack));
  N = normalize(N + nOff);
}

// Wind ripples in sand.
void sandDetail(vec3 P, vec3 Ng, inout vec3 alb, inout vec3 N) {
  vec2 dir = vec2(0.8, 0.6);
  float phase = dot(P.xz, dir) * 5.5 + fbm(P.xz * 0.7) * 6.0;
  float r = sin(phase);
  N = normalize(N + vec3(dir.x, 0.0, dir.y) * cos(phase) * 0.25 * Ng.y);
  float sparkle = step(0.97, hash12(floor(P.xz * 18.0)));
  alb *= (0.9 + 0.08 * r) * (0.85 + 0.3 * fbm(P.xz * 3.0)) + sparkle * 0.15;
}

// Brushed metal: fine streaks modulate roughness and tone, plus a slow sheen.
void goldDetail(vec3 P, inout vec3 alb, inout float rough, inout vec3 em) {
  float streak = vnoise(vec2((P.x + P.z) * 2.0, P.y * 70.0)) * 0.6 + vnoise(vec2((P.x - P.z) * 70.0, P.y * 2.0)) * 0.4;
  rough = clamp(rough * (0.6 + 0.8 * streak), 0.08, 1.0);
  alb *= 0.88 + 0.2 * streak;
  float sweep = pow(max(sin((P.x + P.y * 0.7 + P.z) * 1.3 - uTime * 1.6), 0.0), 24.0);
  em += alb * sweep * 0.35;
}

// ---- lighting -----------------------------------------------------------
vec3 gN;
vec3 gV;
vec3 gDiff;
vec3 gF0;
float gA2;
float gNdV;

// GGX specular + Lambert diffuse for one light, scaled by PI so a light of
// intensity 1 at full attenuation lights a surface to roughly its albedo.
vec3 shade(vec3 L, vec3 radiance) {
  float NdL = dot(gN, L);
  if (NdL <= 0.0) return vec3(0.0);
  vec3 H = normalize(L + gV);
  float NdH = max(dot(gN, H), 0.0);
  float VdH = max(dot(gV, H), 0.0);
  float dd = NdH * NdH * (gA2 - 1.0) + 1.0;
  float D = gA2 / (PI * dd * dd);
  float a = sqrt(gA2);
  float vis = 0.5 / max(NdL * (gNdV * (1.0 - a) + a) + gNdV * (NdL * (1.0 - a) + a), 1e-4);
  vec3 F = gF0 + (1.0 - gF0) * pow(1.0 - VdH, 5.0);
  return (gDiff * (1.0 - F) + PI * D * vis * F) * radiance * NdL;
}

float rangeWindow(float d, float r) {
  float x = d / r;
  x *= x;
  x = sat(1.0 - x * x);
  return x * x;
}

// Five-tap soft shadow with a per-pixel rotated kernel.
float cubeShadow(vec3 P) {
  vec3 lv = P - uLightPos[0].xyz;
  float dl = length(lv);
  float ref = dl / uLightPos[0].w - 0.012;
  vec3 d = lv / dl;
  vec3 t1 = normalize(cross(d, abs(d.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  vec3 t2 = cross(d, t1);
  float spread = 0.022;
  float ang = ign(gl_FragCoord.xy) * 6.2831853;
  float sum = step(ref, decodeShadow(texture(uShadowCube, d)));
  for (int i = 0; i < 4; i++) {
    float a = ang + float(i) * 1.5707963;
    vec2 o = vec2(cos(a), sin(a)) * spread;
    sum += step(ref, decodeShadow(texture(uShadowCube, d + t1 * o.x + t2 * o.y)));
  }
  return sum * 0.2;
}

// Very cheap stand-in for an environment probe: the ambient hemisphere plus
// a warm low glow, so metals have something to reflect.
vec3 envLight(vec3 R, float rough) {
  vec3 hemi = mix(uGround, uSky, R.y * 0.5 + 0.5);
  return hemi * 1.6 + vec3(0.06, 0.035, 0.015) * (1.0 - rough) * sat(R.y + 0.4);
}

// Wall cutaway: walls between the camera and the player fade out smoothly so
// they never hide the hero. Drawn in two passes:
//   pass 1 (solid):  cut-zone fragments are discarded, everything else is opaque
//   pass 2 (ghost):  only cut-zone fragments, alpha-blended with a smooth falloff
uniform float uCutaway;     // 1 for level chunks, 0 for everything else
uniform int uCutPass;       // 1 = solid pass, 2 = ghost pass
uniform vec3 uCutCenter;    // player position (world)
uniform float uCutRadius;   // world units, measured across the screen plane
const float GHOST_ALPHA = 0.12; // faint outline left at the centre of the hole

float cutFade(vec3 P) {
  if (uCutaway < 0.5 || P.y < 0.15) return 0.0;      // never cut floors
  vec3 d = P - uCutCenter;
  float towardCam = -dot(d, uCamFwd);                  // > 0: closer to the camera than the player
  if (towardCam < -0.25) return 0.0;
  vec3 across = d + uCamFwd * towardCam;               // offset in the screen plane
  float r = length(across);
  // Fade both across the screen (soft circle) and in depth (walls level with
  // the player only partly fade, walls clearly in front fade fully).
  return smoothstep(uCutRadius, uCutRadius * 0.4, r) * smoothstep(-0.25, 0.9, towardCam);
}

void main() {
  vec3 Ng = normalize(vNormal);
  vec3 P = vWorld;
  // Level surfaces facing away from the (orthographic) camera are always
  // hidden inside solid walls; drop them so the cutaway never exposes them.
  if (uCutaway > 0.5 && dot(Ng, uCamFwd) > 0.02) discard;
  float fade = cutFade(P);
  if (uCutPass == 1 && fade > 0.002) discard;          // leave the hole for the ghost pass
  if (uCutPass == 2 && fade <= 0.002) discard;         // ghost pass only fills the hole
  float alpha = mix(1.0, GHOST_ALPHA, fade);
  vec3 alb = uBaseColor * vColor * uTint;
  float rough = uRoughness;
  float metal = uMetalness;
  vec3 N = Ng;
  // Glyph walls use the emissive colour only inside the inlay, not everywhere.
  vec3 em = uPattern == 5 ? vec3(0.0) : uEmissive * pulseFactor();

  if (uPattern == 5) glyphDetail(P, Ng, alb, N, rough, em);
  else if (uPattern == 1) floorDetail(P, Ng, alb, N, rough);
  else if (uPattern == 2) wallDetail(P, Ng, alb, N, rough);
  else if (uPattern == 3) sandDetail(P, Ng, alb, N);
  else if (uPattern == 4) goldDetail(P, alb, rough, em);

  rough = clamp(rough, 0.06, 1.0);
  gN = N;
  gV = -uCamFwd;
  gNdV = clamp(dot(N, gV), 0.001, 1.0);
  gA2 = rough * rough * rough * rough;
  gDiff = alb * (1.0 - metal);
  gF0 = mix(vec3(0.04), alb, metal);

  // ambient: diffuse hemisphere + rough specular from the fake environment
  vec3 col = gDiff * mix(uGround, uSky, N.y * 0.5 + 0.5);
  vec3 Fa = gF0 + (max(vec3(1.0 - rough), gF0) - gF0) * pow(1.0 - gNdV, 5.0);
  col += envLight(reflect(-gV, N), rough) * Fa * (1.0 - rough * 0.6);

  vec3 Ps = P + Ng * 0.05;   // normal offset fights shadow acne
  for (int i = 0; i < 8; i++) {
    if (i >= uLightCount) break;
    vec4 lp = uLightPos[i];
    vec3 dv = lp.xyz - P;
    float dl = length(dv);
    float w = rangeWindow(dl, lp.w);
    if (w <= 0.0) continue;
    float att = w / (1.0 + 0.12 * dl * dl);
    if (i == 0 && uShadowOn > 0.5) att *= cubeShadow(Ps);
    col += shade(dv / max(dl, 1e-4), uLightCol[i].rgb * att);
  }

  col += em * (1.0 + uEmBoost) + alb * uEmBoost;
  col = mix(col, uFogColor, fogAmount(P));
  fragColor = vec4(encHDR(col).rgb, alpha);
}
#endif
`;

// ---------------------------------------------------------------- particles
export const PARTICLE_VS = /* glsl */ `#version 300 es
layout(location = 0) in vec3 aPos;
layout(location = 1) in float aSize;
layout(location = 2) in vec4 aColor;
uniform mat4 uViewProj;
uniform float uPxPerUnit;
uniform float uMaxPoint;
uniform vec3 uCamTarget;
uniform float uFogDensity;
out vec4 vColor;
void main() {
  gl_Position = uViewProj * vec4(aPos, 1.0);
  float px = aSize * uPxPerUnit;
  gl_PointSize = clamp(px, 1.0, uMaxPoint);
  // sub-pixel particles fade instead of popping
  float cover = clamp(px * px, 0.0, 1.0);
  float fog = 1.0 - exp(-uFogDensity * max(length(aPos - uCamTarget) - 3.0, 0.0));
  vColor = vec4(aColor.rgb * aColor.a * cover * (1.0 - fog), 1.0);
}
`;

export const PARTICLE_FS = /* glsl */ `
in vec4 vColor;
out vec4 fragColor;
void main() {
  vec2 c = gl_PointCoord * 2.0 - 1.0;
  float r2 = dot(c, c);
  if (r2 > 1.0) discard;
  float a = (1.0 - r2);
  fragColor = encHDR(vColor.rgb * a * a);
}
`;

// ---------------------------------------------------------------- post
export const FULLSCREEN_VS = /* glsl */ `#version 300 es
out vec2 vUv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`;

// Shared by passes that reconstruct positions from the ortho depth buffer.
const DEPTH_HELPERS = /* glsl */ `
uniform sampler2D uDepth;
uniform float uNear;
uniform float uFar;
uniform vec2 uFrustum;   // full visible width/height in world units
float viewZ(vec2 uv) { return uNear + texture(uDepth, uv).r * (uFar - uNear); }
`;

/** Screen-space AO: normal from depth, disc of samples, falloff by range. */
export const SSAO_FS = /* glsl */ `
in vec2 vUv;
out vec4 fragColor;
${DEPTH_HELPERS}
uniform vec2 uRes;
uniform float uRadius;
uniform float uStrength;
uniform int uSamples;
void main() {
  float d0 = texture(uDepth, vUv).r;
  if (d0 > 0.99999) { fragColor = vec4(1.0); return; }
  float z0 = uNear + d0 * (uFar - uNear);
  vec2 px = 1.0 / uRes;
  vec2 wpp = uFrustum / uRes;
  float zl = viewZ(vUv - vec2(px.x, 0.0));
  float zr = viewZ(vUv + vec2(px.x, 0.0));
  float zd = viewZ(vUv - vec2(0.0, px.y));
  float zu = viewZ(vUv + vec2(0.0, px.y));
  // pick the smaller one-sided difference so normals don't smear over edges
  float dx = abs(zr - z0) < abs(z0 - zl) ? zr - z0 : z0 - zl;
  float dy = abs(zu - z0) < abs(z0 - zd) ? zu - z0 : z0 - zd;
  vec3 n = normalize(vec3(dx * wpp.y, dy * wpp.x, wpp.x * wpp.y));
  float rot = ign(gl_FragCoord.xy) * 6.2831853;
  float rpx = uRadius / wpp.x;
  float occ = 0.0;
  for (int i = 0; i < 16; i++) {
    if (i >= uSamples) break;
    float fi = float(i) + 0.5;
    float r = sqrt(fi / float(uSamples)) * rpx;
    float a = rot + fi * 2.3999632;
    vec2 o = vec2(cos(a), sin(a)) * r;
    float zs = viewZ(vUv + o * px);
    vec3 v = vec3(o * wpp, z0 - zs);
    float vv = dot(v, v);
    float range = smoothstep(uRadius * 2.0, uRadius * 0.7, abs(z0 - zs));
    occ += max(dot(n, v) - 0.03, 0.0) / (vv + 0.03) * range;
  }
  float ao = clamp(1.0 - uStrength * occ / float(uSamples), 0.0, 1.0);
  fragColor = vec4(ao, ao, ao, 1.0);
}
`;

/**
 * Volumetric haze: raymarch the torch's sphere of influence with its cube
 * shadow and animated density, then add a closed-form glow for the other
 * lights (integral of inverse-square scattering along the ray).
 */
export const VOLUME_FS = /* glsl */ `
in vec2 vUv;
out vec4 fragColor;
${DEPTH_HELPERS}
uniform samplerCube uShadowCube;
uniform vec3 uCamPos;
uniform vec3 uCamRight;
uniform vec3 uCamUp;
uniform vec3 uCamFwd;
uniform float uTime;
uniform float uShadowOn;
uniform int uSteps;
uniform float uDensity;
uniform float uGlow;
uniform vec4 uLightPos[8];
uniform vec4 uLightCol[8];
uniform int uLightCount;

float haze(vec3 p) {
  vec2 a = p.xz * 0.45 + p.y * vec2(0.31, 0.47) + uTime * vec2(0.08, -0.05);
  vec2 b = p.xz * 1.2 - p.y * vec2(0.4, 0.2) + uTime * vec2(-0.06, 0.1) + 3.7;
  return vnoise(a) * 0.6 + vnoise(b) * 0.4;
}

void main() {
  float d = texture(uDepth, vUv).r;
  float tScene = uNear + d * (uFar - uNear);
  vec3 O = uCamPos + uCamRight * ((vUv.x - 0.5) * uFrustum.x) + uCamUp * ((vUv.y - 0.5) * uFrustum.y);
  vec3 acc = vec3(0.0);

  if (uLightCount > 0) {
    vec4 L = uLightPos[0];
    float R = L.w;
    vec3 oc = L.xyz - O;
    float b = dot(oc, uCamFwd);
    float h2 = dot(oc, oc) - b * b;
    if (h2 < R * R) {
      float s = sqrt(R * R - h2);
      float t0 = max(b - s, 0.0);
      float t1 = min(b + s, tScene);
      if (t1 > t0) {
        float jit = ign(gl_FragCoord.xy + fract(uTime * 7.31) * 41.0);
        float dt = (t1 - t0) / float(uSteps);
        float sum = 0.0;
        for (int i = 0; i < 32; i++) {
          if (i >= uSteps) break;
          float t = t0 + (float(i) + jit) * dt;
          vec3 p = O + uCamFwd * t;
          vec3 lv = p - L.xyz;
          float dl = length(lv);
          float w = max(1.0 - dl / R, 0.0);
          float att = w * w / (1.0 + dl * dl * 0.35);
          float vis = 1.0;
          if (uShadowOn > 0.5) vis = step(dl / R - 0.02, decodeShadow(texture(uShadowCube, lv)));
          float dens = (0.4 + haze(p)) * exp(-max(p.y, 0.0) * 0.25);
          sum += att * vis * dens;
        }
        acc += uLightCol[0].rgb * sum * dt * uDensity;
      }
    }
  }

  for (int i = 1; i < 8; i++) {
    if (i >= uLightCount) break;
    vec4 lp = uLightPos[i];
    float rg = lp.w * 0.7;
    vec3 o2 = lp.xyz - O;
    float bb = dot(o2, uCamFwd);
    float hh = max(dot(o2, o2) - bb * bb, 0.0);
    if (hh > rg * rg) continue;
    float q = sqrt(hh + 0.35);
    float tS = bb - rg;
    float tE = min(bb + rg, tScene);
    if (tE <= tS) continue;
    float f = 1.0 - sqrt(hh) / rg;
    acc += uLightCol[i].rgb * (atan((tE - bb) / q) - atan((tS - bb) / q)) / q * f * f * uGlow;
  }
  fragColor = encHDR(acc);
}
`;

/** Apply AO (less on bright pixels) and add the half-res volumetrics. */
export const COMPOSITE_FS = /* glsl */ `
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uScene;
uniform sampler2D uAO;
uniform sampler2D uVol;
uniform vec2 uRes;
uniform float uAOAmount;
void main() {
  vec3 c = decHDR(texture(uScene, vUv));
  vec2 px = 0.5 / uRes;
  float ao = (texture(uAO, vUv + vec2(px.x, px.y)).r + texture(uAO, vUv + vec2(-px.x, px.y)).r +
              texture(uAO, vUv + vec2(px.x, -px.y)).r + texture(uAO, vUv + vec2(-px.x, -px.y)).r) * 0.25;
  float lum = dot(c, vec3(0.3, 0.5, 0.2));
  c *= mix(1.0, ao, uAOAmount * (1.0 - sat(lum * 0.4)));
  c += decHDR(texture(uVol, vUv));
  fragColor = encHDR(c);
}
`;

/**
 * Tilt-shift + depth of field: circle of confusion from screen height
 * (sharp middle band) and from distance to the focus plane, gathered with
 * a golden-angle disc.
 */
export const DOF_FS = /* glsl */ `
in vec2 vUv;
out vec4 fragColor;
${DEPTH_HELPERS}
uniform sampler2D uColor;
uniform vec2 uRes;
uniform float uFocus;
uniform float uMaxR;
uniform float uDepthK;
uniform int uTaps;
float coc(vec2 uv) {
  float d = texture(uDepth, uv).r;
  float ty = abs(uv.y - 0.5);
  float tilt = uMaxR * pow(smoothstep(0.1, 0.5, ty), 1.2);
  float dof = d > 0.99999 ? uMaxR * 0.5 : abs(uNear + d * (uFar - uNear) - uFocus) * uDepthK;
  dof *= smoothstep(0.05, 0.2, ty);
  return min(max(tilt, dof), uMaxR);
}
void main() {
  float c0 = coc(vUv);
  vec3 base = decHDR(texture(uColor, vUv));
  if (c0 < 0.5) { fragColor = encHDR(base); return; }
  vec3 acc = base;
  float wsum = 1.0;
  float rot = ign(gl_FragCoord.xy) * 6.2831853;
  vec2 px = 1.0 / uRes;
  for (int i = 0; i < 24; i++) {
    if (i >= uTaps) break;
    float fi = float(i) + 0.5;
    float r = sqrt(fi / float(uTaps)) * c0;
    float a = rot + fi * 2.3999632;
    vec2 suv = vUv + vec2(cos(a), sin(a)) * r * px;
    float cs = coc(suv);
    float w = smoothstep(r - 1.0, r + 0.5, max(cs, c0 * 0.4));
    vec3 s = decHDR(texture(uColor, suv));
    w *= 1.0 + 0.5 * min(dot(s, vec3(0.333)), 4.0);   // bright samples bloom into bokeh
    acc += s * w;
    wsum += w;
  }
  fragColor = encHDR(acc / wsum);
}
`;

/** Bloom bright-pass with a soft knee, downsampling 2x on the way. */
export const BLOOM_THRESHOLD_FS = /* glsl */ `
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uColor;
uniform vec2 uPx;
uniform float uThreshold;
void main() {
  vec3 c = (decHDR(texture(uColor, vUv + uPx * vec2(0.5, 0.5))) + decHDR(texture(uColor, vUv + uPx * vec2(-0.5, 0.5))) +
            decHDR(texture(uColor, vUv + uPx * vec2(0.5, -0.5))) + decHDR(texture(uColor, vUv + uPx * vec2(-0.5, -0.5)))) * 0.25;
  float m = max(c.r, max(c.g, c.b));
  float k = max(m - uThreshold, 0.0);
  k = k * k / (k + 0.5);
  fragColor = encHDR(min(c * (k / max(m, 1e-4)), vec3(6.0)));
}
`;

export const BLOOM_DOWN_FS = /* glsl */ `
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uColor;
uniform vec2 uPx;
void main() {
  vec3 c = decHDR(texture(uColor, vUv)) * 0.5;
  c += (decHDR(texture(uColor, vUv + uPx)) + decHDR(texture(uColor, vUv - uPx)) +
        decHDR(texture(uColor, vUv + uPx * vec2(1.0, -1.0))) + decHDR(texture(uColor, vUv + uPx * vec2(-1.0, 1.0)))) * 0.125;
  fragColor = encHDR(c);
}
`;

export const BLOOM_UP_FS = /* glsl */ `
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uColor;
uniform sampler2D uLow;
uniform vec2 uPx;     // texel of uLow
void main() {
  vec3 lo = (decHDR(texture(uLow, vUv + uPx * vec2(1.0, 1.0))) + decHDR(texture(uLow, vUv + uPx * vec2(-1.0, 1.0))) +
             decHDR(texture(uLow, vUv + uPx * vec2(1.0, -1.0))) + decHDR(texture(uLow, vUv + uPx * vec2(-1.0, -1.0)))) * 0.25;
  fragColor = encHDR(decHDR(texture(uColor, vUv)) + lo);
}
`;

/** Tone map, grade, screen effects, then posterise with ordered dither. */
export const FINAL_FS = /* glsl */ `
in vec2 vUv;
out vec4 fragColor;
uniform sampler2D uColor;
uniform sampler2D uBloom;
uniform vec2 uRes;
uniform float uTime;
uniform float uExposure;
uniform float uBloomStr;
uniform float uLevels;
uniform float uDither;
uniform float uGrain;
uniform float uVignette;
uniform float uHurt;
uniform float uFlash;
uniform float uFade;
uniform float uDesat;

vec3 acesFit(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}
// One level of the recursive Bayer matrix for single bits x, y.
float bayerBit(int x, int y) { return float(2 * (x ^ y) + y); }
float bayer8(ivec2 p) {
  float v = 16.0 * bayerBit(p.x & 1, p.y & 1)
          + 4.0 * bayerBit((p.x >> 1) & 1, (p.y >> 1) & 1)
          + bayerBit((p.x >> 2) & 1, (p.y >> 2) & 1);
  return (v + 0.5) / 64.0;
}

void main() {
  vec3 c = decHDR(texture(uColor, vUv)) + decHDR(texture(uBloom, vUv)) * uBloomStr;
  c = acesFit(c * uExposure);
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  // muted deep shadows, richer mids and highlights
  c = mix(vec3(l), c, mix(0.72, 1.12, smoothstep(0.03, 0.5, l)));
  // split tone: cool shadows, warm highlights
  c += vec3(-0.012, 0.0, 0.028) * (1.0 - smoothstep(0.0, 0.3, l));
  c *= mix(vec3(1.0), vec3(1.07, 1.0, 0.9), smoothstep(0.35, 1.0, l));
  l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(c, vec3(l * 0.9), uDesat);

  vec2 q = vUv - 0.5;
  float v = smoothstep(0.95, 0.3, length(q * vec2(1.0, 1.2)));
  c *= mix(1.0 - uVignette, 1.0, v);
  c += vec3(0.6, 0.03, 0.02) * uHurt * (1.0 - v * 0.8);
  c += vec3(1.0, 0.94, 0.85) * uFlash;
  c *= uFade;
  c += (hash12(gl_FragCoord.xy + fract(uTime * 3.7) * 97.0) - 0.5) * uGrain * uFade;

  c = pow(max(c, 0.0), vec3(1.0 / 2.2));
  float b = bayer8(ivec2(gl_FragCoord.xy)) - 0.5;
  c = floor(c * uLevels + 0.5 + b * uDither) / uLevels;
  fragColor = vec4(c, 1.0);
}
`;
