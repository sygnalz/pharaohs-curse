// 2D canvas HUD overlay. Drawn at device-pixel resolution with integer-snapped
// geometry so lines stay crisp. All layout is expressed in "UI units" (u) that
// scale with the screen, so the same code works from phone portrait to 4K.

import { THEMES } from '../core/materials.js';

const GOLD = '#e8b84a';
const GOLD_LIGHT = '#ffe39a';
const GOLD_DIM = 'rgba(232,184,74,0.45)';
const LAPIS = '#2a4bb0';
const LAPIS_DARK = '#16245e';
const PANEL_BG = 'rgba(12,10,18,0.72)';
const TEXT = '#f3e6c4';
const SERIF = "Georgia, 'Times New Roman', Times, serif";
const MONO = "ui-monospace, 'SFMono-Regular', Menlo, Consolas, 'Courier New', monospace";
const CAMERA_YAW = Math.PI / 4;     // must match the renderer camera so the map lines up
const MAP_VIEW_CELLS = 22;          // minimap width in tiles (zoomed in around the player)

const ROMAN = [[1000, 'M'], [900, 'CM'], [500, 'D'], [400, 'CD'], [100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']];
export function toRoman(n) {
  n = Math.max(1, Math.floor(n));
  let s = '';
  for (const [v, r] of ROMAN) while (n >= v) { s += r; n -= v; }
  return s;
}

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const R = Math.round;

/** Linear [r,g,b] (theme accents) -> CSS sRGB string. Strings pass through. */
function cssColor(c, alpha = 1) {
  if (typeof c === 'string') return c;
  if (!Array.isArray(c)) return `rgba(255,255,255,${alpha})`;
  const enc = (v) => R(255 * clamp(v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(v, 1 / 2.4) - 0.055, 0, 1));
  return `rgba(${enc(c[0])},${enc(c[1])},${enc(c[2])},${alpha})`;
}

function formatTime(sec) {
  sec = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
  const mm = String(m).padStart(h ? 2 : 1, '0'), ss = String(s).padStart(2, '0');
  return h ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export function createHud(canvas) {
  const ctx = canvas.getContext('2d');
  let W = 1, H = 1, dpr = 1, u = 1;         // device px size, device px per UI unit
  let time = 0;
  let lastScreen = null, screenTime = 0;
  let bossShown = 0, bossGhost = 1;          // smoothed boss bar values
  let bossShownName = '';
  let staminaAlpha = 1;
  let lastGold = 0, goldPulse = 0;
  const sand = [];                           // title-screen sand grains
  const shimmerCanvas = document.createElement('canvas');
  const shimmerCtx = shimmerCanvas.getContext('2d');

  // ---------- low-level drawing helpers (device pixels) ----------
  const font = (sizeU, family = SERIF, weight = '') => {
    ctx.font = `${weight ? weight + ' ' : ''}${Math.max(8, R(sizeU * u))}px ${family}`;
  };
  // Line width snapped to whole device pixels, and the offset needed to land on pixel centres.
  const lw = (units) => Math.max(1, R(units * u));
  const half = (w) => (w % 2 ? 0.5 : 0);

  function strokeRect(x, y, w, h, color, width) {
    const o = half(width);
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.strokeRect(R(x) + o, R(y) + o, R(w) - 2 * o, R(h) - 2 * o);
  }

  /** Dark translucent panel with a thin gold double border and corner studs. */
  function panel(x, y, w, h, opts = {}) {
    x = R(x); y = R(y); w = R(w); h = R(h);
    ctx.fillStyle = opts.bg || PANEL_BG;
    ctx.fillRect(x, y, w, h);
    const l1 = lw(1);
    const gap = Math.max(2, R(3 * u));
    strokeRect(x, y, w, h, opts.border || GOLD, l1);
    strokeRect(x + gap, y + gap, w - gap * 2, h - gap * 2, opts.inner || 'rgba(70,110,220,0.55)', l1);
    if (opts.studs !== false) {
      const s = Math.max(2, R(2.5 * u));
      ctx.fillStyle = opts.border || GOLD;
      for (const [cx, cy] of [[x, y], [x + w, y], [x, y + h], [x + w, y + h]]) diamond(cx, cy, s);
    }
  }

  function diamond(cx, cy, r) {
    ctx.beginPath();
    ctx.moveTo(R(cx), R(cy - r));
    ctx.lineTo(R(cx + r), R(cy));
    ctx.lineTo(R(cx), R(cy + r));
    ctx.lineTo(R(cx - r), R(cy));
    ctx.closePath();
    ctx.fill();
  }

  function text(str, x, y, { size = 14, family = SERIF, color = TEXT, align = 'left', baseline = 'alphabetic', weight = '', shadow = true, spacing = 0 } = {}) {
    font(size, family, weight);
    ctx.textAlign = align;
    ctx.textBaseline = baseline;
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${R(spacing * u)}px`;
    if (shadow) {
      ctx.fillStyle = 'rgba(0,0,0,0.75)';
      ctx.fillText(str, R(x), R(y + Math.max(1, u)));
    }
    ctx.fillStyle = color;
    ctx.fillText(str, R(x), R(y));
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
  }

  function textWidth(str, size, family = SERIF, weight = '', spacing = 0) {
    font(size, family, weight);
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${R(spacing * u)}px`;
    const w = ctx.measureText(str).width;
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
    return w;
  }

  /** Horizontal ornament: line - lotus diamond - line, like a carved divider. */
  function divider(cx, y, halfW, color = GOLD) {
    const l1 = lw(1);
    ctx.fillStyle = color;
    ctx.fillRect(R(cx - halfW), R(y), R(halfW - 8 * u), l1);
    ctx.fillRect(R(cx + 8 * u), R(y), R(halfW - 8 * u), l1);
    diamond(cx, y + l1 / 2, 4 * u);
    diamond(cx - halfW, y + l1 / 2, 2 * u);
    diamond(cx + halfW, y + l1 / 2, 2 * u);
    // tiny "eye" dots either side of the lotus
    ctx.fillRect(R(cx - 13 * u), R(y - 2 * u), Math.max(1, R(2 * u)), Math.max(1, R(2 * u)));
    ctx.fillRect(R(cx + 11 * u), R(y - 2 * u), Math.max(1, R(2 * u)), Math.max(1, R(2 * u)));
  }

  // ---------- icons (paths in a local 0..1 box, scaled by size) ----------
  function ankhPath(x, y, s) {
    // loop (teardrop), crossbar and stem; stroke-only shape.
    ctx.beginPath();
    ctx.moveTo(x + s * 0.5, y + s * 0.44);
    ctx.bezierCurveTo(x + s * 0.2, y + s * 0.3, x + s * 0.24, y + s * 0.02, x + s * 0.5, y + s * 0.02);
    ctx.bezierCurveTo(x + s * 0.76, y + s * 0.02, x + s * 0.8, y + s * 0.3, x + s * 0.5, y + s * 0.44);
    ctx.moveTo(x + s * 0.14, y + s * 0.47);
    ctx.lineTo(x + s * 0.86, y + s * 0.47);
    ctx.moveTo(x + s * 0.5, y + s * 0.44);
    ctx.lineTo(x + s * 0.5, y + s * 0.98);
  }

  /** fill: 0 empty, 0.5 half, 1 full. */
  function ankh(x, y, s, fill) {
    x = R(x); y = R(y);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const w = Math.max(2, R(s * 0.16));
    ankhPath(x, y, s);
    ctx.lineWidth = w + Math.max(2, R(u * 1.5));
    ctx.strokeStyle = 'rgba(0,0,0,0.6)';
    ctx.stroke();
    ctx.lineWidth = w;
    ctx.strokeStyle = 'rgba(90,70,40,0.75)';
    ctx.stroke();
    if (fill > 0) {
      ctx.save();
      if (fill < 1) { ctx.beginPath(); ctx.rect(x - s, y - s, s * 1.5, s * 3); ctx.clip(); }   // left half
      ankhPath(x, y, s);
      const g = ctx.createLinearGradient(x, y, x, y + s);
      g.addColorStop(0, GOLD_LIGHT);
      g.addColorStop(1, '#c08a2a');
      ctx.strokeStyle = g;
      ctx.lineWidth = w;
      ctx.stroke();
      ctx.restore();
    }
  }

  function flame(cx, by, s, t) {
    // s = height. Two-layer teardrop that flickers.
    const fl = 1 + Math.sin(t * 17) * 0.05 + Math.sin(t * 29) * 0.04;
    const h = s * fl, w = s * 0.55;
    const layer = (hh, ww, color) => {
      ctx.beginPath();
      ctx.moveTo(cx, by - hh);
      ctx.bezierCurveTo(cx + ww * 0.15, by - hh * 0.6, cx + ww * 0.55, by - hh * 0.45, cx + ww * 0.45, by - hh * 0.18);
      ctx.bezierCurveTo(cx + ww * 0.38, by + hh * 0.02, cx - ww * 0.38, by + hh * 0.02, cx - ww * 0.45, by - hh * 0.18);
      ctx.bezierCurveTo(cx - ww * 0.55, by - hh * 0.45, cx - ww * 0.15, by - hh * 0.6, cx, by - hh);
      ctx.fillStyle = color;
      ctx.fill();
    };
    layer(h, w, '#e2561c');
    layer(h * 0.7, w * 0.62, '#ffb43c');
    layer(h * 0.38, w * 0.32, '#fff3c0');
  }

  function jarIcon(x, y, s) {
    // Canopic jar: rounded body, neck, and a jackal-ish head lid.
    ctx.beginPath();
    ctx.moveTo(x + s * 0.3, y + s * 0.42);
    ctx.quadraticCurveTo(x + s * 0.12, y + s * 0.62, x + s * 0.28, y + s * 0.96);
    ctx.lineTo(x + s * 0.72, y + s * 0.96);
    ctx.quadraticCurveTo(x + s * 0.88, y + s * 0.62, x + s * 0.7, y + s * 0.42);
    ctx.closePath();
    ctx.fillStyle = '#c9a26a';
    ctx.fill();
    ctx.fillStyle = LAPIS;
    ctx.fillRect(R(x + s * 0.2), R(y + s * 0.6), R(s * 0.6), Math.max(1, R(s * 0.08)));
    // lid / head
    ctx.beginPath();
    ctx.moveTo(x + s * 0.28, y + s * 0.42);
    ctx.lineTo(x + s * 0.32, y + s * 0.18);
    ctx.lineTo(x + s * 0.38, y + s * 0.02);
    ctx.lineTo(x + s * 0.45, y + s * 0.16);
    ctx.lineTo(x + s * 0.55, y + s * 0.16);
    ctx.lineTo(x + s * 0.62, y + s * 0.02);
    ctx.lineTo(x + s * 0.68, y + s * 0.18);
    ctx.lineTo(x + s * 0.72, y + s * 0.42);
    ctx.closePath();
    ctx.fillStyle = GOLD;
    ctx.fill();
  }

  function scarab(cx, cy, s, color, glow = 0) {
    if (glow > 0) {
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, s * 1.3);
      g.addColorStop(0, `rgba(255,210,90,${0.55 * glow})`);
      g.addColorStop(1, 'rgba(255,210,90,0)');
      ctx.fillStyle = g;
      ctx.fillRect(cx - s * 1.3, cy - s * 1.3, s * 2.6, s * 2.6);
    }
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = Math.max(1, R(s * 0.08));
    ctx.lineCap = 'round';
    // legs
    ctx.beginPath();
    for (const side of [-1, 1]) {
      for (const k of [-0.15, 0.12, 0.38]) {
        ctx.moveTo(cx + side * s * 0.25, cy + s * k);
        ctx.lineTo(cx + side * s * 0.52, cy + s * (k + 0.1));
      }
    }
    ctx.stroke();
    // head
    ctx.beginPath();
    ctx.ellipse(cx, cy - s * 0.4, s * 0.17, s * 0.12, 0, 0, Math.PI * 2);
    ctx.fill();
    // body (two wing cases)
    ctx.beginPath();
    ctx.ellipse(cx, cy + s * 0.1, s * 0.3, s * 0.4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(0,0,0,0.45)';
    ctx.fillRect(R(cx - Math.max(1, s * 0.03)), R(cy - s * 0.22), Math.max(1, R(s * 0.06)), R(s * 0.7));
  }

  // ---------- gameplay HUD pieces ----------
  function drawStatus(state, x, y) {
    const p = state.player || {};
    const maxHp = Math.max(1, p.maxHp || 6);
    const hp = clamp(p.hp ?? maxHp, 0, maxHp);
    // Each ankh = 2 hp, so maxHp 6 -> 3 ankhs... but small counts look sparse, so 1 ankh = 2 hp only if maxHp > 10.
    const perAnkh = maxHp > 10 ? 2 : 1;
    const count = Math.ceil(maxHp / perAnkh);
    const s = R(20 * u), gapA = R(4 * u), pad = R(10 * u);
    const rowW = count * s + (count - 1) * gapA;
    const barW = Math.max(rowW, R(150 * u));
    const w = barW + pad * 2 + R(22 * u);
    const h = R(84 * u);
    panel(x, y, w, h);

    // Ankhs. A hurt pulse makes the last filled one blink when low.
    const low = hp / maxHp <= 0.25;
    for (let i = 0; i < count; i++) {
      const v = clamp((hp - i * perAnkh) / perAnkh, 0, 1);
      const fill = v >= 1 ? 1 : v >= 0.5 ? 0.5 : 0;
      ctx.globalAlpha = low && fill > 0 && Math.sin(time * 8) > 0.3 ? 0.55 : 1;
      ankh(x + pad + i * (s + gapA), y + pad, s, fill);
    }
    ctx.globalAlpha = 1;

    // Oil bar with a flame icon whose size follows the oil.
    const oilT = clamp((p.oil ?? 1) / Math.max(1e-6, p.maxOil ?? 1), 0, 1);
    const by = y + pad + s + R(10 * u);
    const bh = R(10 * u);
    const fx = x + pad + R(8 * u);
    flame(fx, by + bh + R(2 * u), R((10 + 10 * oilT) * u), time);
    const bx = x + pad + R(22 * u);
    const bw = barW - R(4 * u);
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    ctx.fillRect(R(bx), R(by), R(bw), bh);
    const g = ctx.createLinearGradient(bx, 0, bx + bw, 0);
    g.addColorStop(0, '#8a3a10');
    g.addColorStop(0.5, '#e07a20');
    g.addColorStop(1, '#ffd36a');
    ctx.fillStyle = oilT < 0.2 && Math.sin(time * 6) > 0 ? '#ff4a20' : g;
    ctx.fillRect(R(bx), R(by), R(bw * oilT), bh);
    // tick marks every 10%
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    for (let i = 1; i < 10; i++) ctx.fillRect(R(bx + (bw * i) / 10), R(by), Math.max(1, R(u)), bh);
    strokeRect(bx - lw(1), by - lw(1), bw + 2 * lw(1), bh + 2 * lw(1), GOLD_DIM, lw(1));

    // Jars + key + dash readiness row.
    const ry = by + bh + R(8 * u);
    const js = R(18 * u);
    jarIcon(x + pad, ry, js);
    text(`×${p.jars ?? 0}`, x + pad + js + R(3 * u), ry + js - R(3 * u), { size: 14, family: MONO, color: TEXT });
    const kx = x + pad + js + R(44 * u);
    const keyGlow = p.hasKey ? 0.7 + 0.3 * Math.sin(time * 4) : 0;
    scarab(kx + js / 2, ry + js / 2, js, p.hasKey ? GOLD_LIGHT : 'rgba(150,140,120,0.35)', keyGlow);
    // Dash readiness: a small chevron that fills.
    const dx = kx + js + R(18 * u);
    const dr = clamp(p.dashReady ?? 1, 0, 1);
    ctx.lineWidth = Math.max(1, R(2.2 * u));
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.strokeStyle = dr >= 1 ? GOLD : 'rgba(232,184,74,0.3)';
    ctx.beginPath();
    for (const off of [0, 7]) {
      ctx.moveTo(R(dx + off * u), R(ry + 3 * u));
      ctx.lineTo(R(dx + (off + 6) * u), R(ry + js / 2));
      ctx.lineTo(R(dx + off * u), R(ry + js - 3 * u));
    }
    ctx.stroke();
    if (dr < 1) {
      ctx.fillStyle = GOLD;
      ctx.fillRect(R(dx), R(ry + js + 1 * u), R(14 * u * dr), Math.max(1, R(2 * u)));
    }
    return { w, h };
  }

  /** Blessing badges under the status panel: an ankh in the blessing's colour + its rank. */
  function drawBlessings(state, x, y) {
    const list = state.player?.blessings || [];
    if (!list.length) return 0;
    const r = R(12 * u), gap = R(6 * u);
    let cx = x + r;
    const cy = y + r;
    for (const b of list) {
      const m = Math.max(...b.color, 1e-3);
      const col = cssColor(b.color.map((v) => v / m));
      const glow = 0.55 + 0.45 * Math.sin(time * 2.4 + cx * 0.01);
      ctx.fillStyle = PANEL_BG;
      ctx.beginPath(); ctx.arc(R(cx), R(cy), r, 0, Math.PI * 2); ctx.fill();
      ctx.save();
      ctx.shadowColor = col; ctx.shadowBlur = R(8 * u * glow);
      ctx.strokeStyle = col; ctx.lineWidth = lw(1.6);
      ctx.beginPath(); ctx.arc(R(cx), R(cy), r - lw(1), 0, Math.PI * 2); ctx.stroke();
      // small coloured ankh
      const s2 = R(13 * u);
      ankhPath(R(cx - s2 / 2), R(cy - s2 / 2), s2);
      ctx.lineWidth = Math.max(2, R(s2 * 0.16)); ctx.lineCap = 'round'; ctx.strokeStyle = col;
      ctx.stroke();
      ctx.restore();
      if (b.n > 1) text(toRoman(b.n), R(cx + r * 0.75), R(cy + r * 1.05), { size: 10, family: SERIF, weight: 'bold', align: 'center', color: GOLD_LIGHT });
      cx += r * 2 + gap;
    }
    return r * 2 + R(6 * u);
  }

  /** Stamina: a slim bar at the bottom centre. Dims when full, flashes red when exhausted. */
  function drawStamina(state, bottomReserve) {
    const p = state.player || {};
    const max = Math.max(1, p.maxStamina || 100);
    const t = clamp((p.stamina ?? max) / max, 0, 1);
    staminaAlpha += ((t >= 1 && !p.sprinting ? 0.35 : 1) - staminaAlpha) * 0.12;
    const bw = R(clamp(W * 0.28, 160 * u, 320 * u) * Math.min(1.6, max / 100) ** 0.5);
    const bh = R(9 * u);
    const x = R(W / 2 - bw / 2);
    const y = R(H - bottomReserve - R(22 * u) - bh);
    ctx.globalAlpha = staminaAlpha;
    ctx.fillStyle = PANEL_BG;
    ctx.fillRect(x - lw(3), y - lw(3), bw + lw(6), bh + lw(6));
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    ctx.fillRect(x, y, bw, bh);
    const g = ctx.createLinearGradient(x, 0, x + bw, 0);
    if (p.exhausted) { const k = Math.sin(time * 9) > 0; g.addColorStop(0, k ? '#ff4a30' : '#8a2a18'); g.addColorStop(1, k ? '#ff8a50' : '#a8402a'); }
    else { g.addColorStop(0, '#2f7a4a'); g.addColorStop(0.6, '#5fc77a'); g.addColorStop(1, '#c8f2a0'); }
    ctx.fillStyle = g;
    ctx.fillRect(x, y, R(bw * t), bh);
    // restart threshold notch while exhausted
    strokeRect(x - lw(1), y - lw(1), bw + 2 * lw(1), bh + 2 * lw(1), GOLD_DIM, lw(1));
    text('STAMINA', R(W / 2), y - R(5 * u), { size: 10, family: SERIF, weight: 'bold', align: 'center', color: p.exhausted ? '#ff8a60' : GOLD, spacing: 2 });
    ctx.globalAlpha = 1;
    return bh + R(40 * u);
  }

  function drawFloorBanner(state, cx, y) {
    const f = state.floor || {};
    const idx = f.index ?? 0;
    const total = f.total ?? 7;
    const name = f.name || THEMES[idx]?.name || '';
    const accent = cssColor(f.accent || THEMES[idx]?.accent || [1, 0.7, 0.3]);
    const line1 = `${(state.pyramid || 1) > 1 ? `PYRAMID ${toRoman(state.pyramid)} · ` : ''}FLOOR ${toRoman(idx + 1)} / ${toRoman(total)}`;
    const w1 = textWidth(line1, 15, SERIF, 'bold', 2);
    const w2 = textWidth(name, 12, SERIF, 'italic');
    const w = Math.max(w1, w2) + R(40 * u);
    const h = R(46 * u);
    cx = clamp(cx, R(12 * u) + w / 2, W - R(12 * u) - w / 2); // never off-screen on narrow layouts
    panel(cx - w / 2, y, w, h, { studs: true });
    text(line1, cx, y + R(20 * u), { size: 15, align: 'center', color: GOLD, weight: 'bold', spacing: 2 });
    text(name, cx, y + R(37 * u), { size: 12, align: 'center', color: accent, weight: 'italic' });
    return { w, h };
  }

  function drawScore(state, rightX, y) {
    const str = String(Math.floor(state.score || 0)).padStart(6, '0');
    const w = textWidth(str, 16, MONO, 'bold') + R(46 * u);
    const h = R(28 * u);
    panel(rightX - w, y, w, h, { studs: false });
    // score: a small lapis diamond (gold coins are the money, below)
    const cx = rightX - w + R(14 * u), cy = y + h / 2;
    ctx.fillStyle = '#6f8cff';
    diamond(cx, cy, R(6 * u));
    text(str, rightX - R(10 * u), y + h / 2 + R(1 * u), { size: 16, family: MONO, weight: 'bold', color: TEXT, align: 'right', baseline: 'middle' });
    return { w, h };
  }

  /** Gold wallet (what the shop spends). */
  function drawGold(state, rightX, y) {
    const str = Math.floor(state.gold || 0).toLocaleString('en-US');
    const w = Math.max(textWidth(str, 16, MONO, 'bold') + R(46 * u), R(110 * u));
    const h = R(28 * u);
    panel(rightX - w, y, w, h, { studs: false });
    const cx = rightX - w + R(14 * u), cy = y + h / 2;
    const pulse = goldPulse > 0 ? 1 + goldPulse * 0.4 : 1;
    ctx.fillStyle = GOLD;
    ctx.beginPath(); ctx.arc(R(cx), R(cy), R(6 * u * pulse), 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#7a5418';
    ctx.fillRect(R(cx - u), R(cy - 3 * u), Math.max(1, R(2 * u)), R(6 * u));
    text(str, rightX - R(10 * u), y + h / 2 + R(1 * u), { size: 16, family: MONO, weight: 'bold', color: GOLD_LIGHT, align: 'right', baseline: 'middle' });
    return { w, h };
  }

  function drawMinimap(state, x, y, size) {
    const f = state.floor;
    panel(x, y, size, size);
    if (!f || !f.grid || !f.w) return;
    const inset = R(6 * u);
    const ix = R(x + inset), iy = R(y + inset), is = R(size - inset * 2);
    ctx.save();
    ctx.beginPath();
    ctx.rect(ix, iy, is, is);
    ctx.clip();
    ctx.fillStyle = 'rgba(5,6,14,0.55)';
    ctx.fillRect(ix, iy, is, is);

    // Zoomed view centred on the player: about MAP_VIEW_CELLS tiles across.
    // Small floors that fit entirely are shown whole instead.
    const span = Math.min(Math.max(f.w, f.h) * Math.SQRT2, MAP_VIEW_CELLS);
    const cs = (is * 0.98) / span;           // device px per cell
    const cx = ix + is / 2, cy = iy + is / 2;
    const c = Math.cos(CAMERA_YAW), sn = Math.sin(CAMERA_YAW);
    const pl = f.player;
    const wholeFloor = span < MAP_VIEW_CELLS;
    const hx = wholeFloor || !pl ? f.w / 2 : (pl.fx ?? pl.gx + 0.5);
    const hz = wholeFloor || !pl ? f.h / 2 : (pl.fz ?? pl.gz + 0.5);
    const reach = Math.ceil(span * 0.75) + 1; // cells beyond this radius are off the map
    // Screen-right = world (cos, -sin), screen-up = world (-sin, -cos): this is a plain 2D rotation by yaw.
    const toMap = (gx, gz) => {
      const dx = gx - hx, dz = gz - hz;
      return [cx + (dx * c - dz * sn) * cs, cy + (dx * sn + dz * c) * cs];
    };

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(CAMERA_YAW);
    ctx.scale(cs, cs);
    ctx.translate(-hx, -hz);
    const explored = f.explored;
    const floorPath = new Path2D(), wallPath = new Path2D();
    const pad = 0.04;                         // overlap a touch to hide AA seams between cells
    const gz0 = Math.max(0, Math.floor(hz - reach)), gz1 = Math.min(f.h - 1, Math.ceil(hz + reach));
    const gx0 = Math.max(0, Math.floor(hx - reach)), gx1 = Math.min(f.w - 1, Math.ceil(hx + reach));
    for (let gz = gz0; gz <= gz1; gz++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        const i = gz * f.w + gx;
        if (explored && !explored[i]) continue;
        const cell = f.grid[i];
        (cell === 0 ? wallPath : floorPath).rect(gx - pad, gz - pad, 1 + 2 * pad, 1 + 2 * pad);
      }
    }
    ctx.fillStyle = 'rgba(196,160,104,0.55)';
    ctx.fill(floorPath);
    ctx.fillStyle = 'rgba(70,92,170,0.9)';
    ctx.fill(wallPath);
    // Pits (5) darker.
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    for (let i = 0; i < f.grid.length; i++) {
      if (f.grid[i] === 5 && (!explored || explored[i])) ctx.fillRect(i % f.w, Math.floor(i / f.w), 1, 1);
    }
    ctx.restore();

    // Markers drawn unrotated so they stay readable.
    const isExp = (p) => p && (!explored || explored[p.gz * f.w + p.gx]);
    const mk = Math.max(3, Math.min(R(5 * u), R(cs * 1.1)));
    // Known landmarks outside the zoomed view stick to the map's edge so they still point the way.
    const edge = R(mk * 1.6);
    const pin = (gx, gz) => {
      const [mx, my] = toMap(gx, gz);
      return [clamp(mx, ix + edge, ix + is - edge), clamp(my, iy + edge, iy + is - edge)];
    };
    if (f.door && isExp(f.door) && f.grid[f.door.gz * f.w + f.door.gx] === 2) {
      const [mx, my] = pin(f.door.gx + 0.5, f.door.gz + 0.5);
      ctx.fillStyle = GOLD;
      ctx.fillRect(R(mx - mk), R(my - mk * 0.6), R(mk * 2), R(mk * 1.2));
      ctx.fillStyle = '#5a2a10';
      ctx.fillRect(R(mx - mk * 0.25), R(my - mk * 0.6), Math.max(1, R(mk * 0.5)), R(mk * 1.2));
    }
    if (f.stairs) {
      const [mx, my] = pin(f.stairs.gx + 0.5, f.stairs.gz + 0.5);
      ctx.fillStyle = '#9fe0ff';
      ctx.beginPath();
      ctx.moveTo(R(mx), R(my - mk * 1.3));
      ctx.lineTo(R(mx + mk * 1.2), R(my + mk));
      ctx.lineTo(R(mx - mk * 1.2), R(my + mk));
      ctx.closePath();
      ctx.fill();
    }
    if (f.key && !(state.player && state.player.hasKey)) {
      const [mx, my] = pin(f.key.gx + 0.5, f.key.gz + 0.5);
      scarab(mx, my, Math.max(6, mk * 2.4), GOLD_LIGHT, 0.6 + 0.4 * Math.sin(time * 5));
    }
    if (f.player) {
      const [mx, my] = toMap(f.player.fx ?? f.player.gx + 0.5, f.player.fz ?? f.player.gz + 0.5);
      const r = Math.max(2, Math.min(R(3.5 * u), R(cs * 0.6 + u)));
      const pulse = 0.5 + 0.5 * Math.sin(time * 6);
      ctx.fillStyle = `rgba(255,240,200,${0.25 + 0.25 * pulse})`;
      ctx.beginPath(); ctx.arc(R(mx), R(my), r * 2.2, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#fff6dc';
      ctx.beginPath(); ctx.arc(R(mx), R(my), r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  function drawBossBar(state, dt, topY = null) {
    const b = state.boss;
    if (b) {
      const t = clamp(b.hp / Math.max(1, b.maxHp), 0, 1);
      bossShownName = b.name || 'THE PHARAOH';
      bossShown = t;
      // Ghost bar trails behind: shows chunks of recent damage.
      bossGhost = bossGhost < t ? t : Math.max(t, bossGhost - dt * 0.35);
    } else {
      bossGhost = 1;
      return 0;
    }
    const bw = R(Math.min(W * 0.8, 560 * u));
    const bh = R(14 * u);
    const bx = R((W - bw) / 2);
    // Normally bottom-centre; on touch screens the buttons own the bottom, so it moves up.
    const by = topY !== null ? R(topY + 30 * u) : R(H - bh - 26 * u);
    // Name with divider
    text(bossShownName.toUpperCase(), W / 2, by - R(10 * u), { size: 16, align: 'center', color: GOLD_LIGHT, weight: 'bold', spacing: 4 });
    // Frame
    ctx.fillStyle = PANEL_BG;
    ctx.fillRect(bx - R(6 * u), by - R(5 * u), bw + R(12 * u), bh + R(10 * u));
    strokeRect(bx - R(6 * u), by - R(5 * u), bw + R(12 * u), bh + R(10 * u), GOLD, lw(1));
    strokeRect(bx - R(3 * u), by - R(2 * u), bw + R(6 * u), bh + R(4 * u), 'rgba(70,110,220,0.6)', lw(1));
    ctx.fillStyle = 'rgba(0,0,0,0.6)';
    ctx.fillRect(bx, by, bw, bh);
    ctx.fillStyle = 'rgba(255,240,200,0.55)';
    ctx.fillRect(bx, by, R(bw * bossGhost), bh);
    const g = ctx.createLinearGradient(0, by, 0, by + bh);
    g.addColorStop(0, '#e0503a');
    g.addColorStop(0.5, '#a01e18');
    g.addColorStop(1, '#5a0c0c');
    ctx.fillStyle = g;
    ctx.fillRect(bx, by, R(bw * bossShown), bh);
    // gold highlight line + segment ticks (one per 10%)
    ctx.fillStyle = 'rgba(255,220,140,0.6)';
    ctx.fillRect(bx, by, R(bw * bossShown), Math.max(1, R(u)));
    ctx.fillStyle = 'rgba(0,0,0,0.4)';
    for (let i = 1; i < 10; i++) ctx.fillRect(R(bx + (bw * i) / 10), by, Math.max(1, R(u)), bh);
    // Ornate end caps: a gold wedjat-ish diamond with a lapis eye.
    for (const ex of [bx - R(12 * u), bx + bw + R(12 * u)]) {
      ctx.fillStyle = GOLD;
      diamond(ex, by + bh / 2, R(11 * u));
      ctx.fillStyle = LAPIS_DARK;
      diamond(ex, by + bh / 2, R(6 * u));
      ctx.fillStyle = GOLD_LIGHT;
      diamond(ex, by + bh / 2, R(2 * u));
    }
    return topY !== null ? 0 : H - (by - R(34 * u));
  }

  function drawMessages(state, bottomReserve, liftForTouch) {
    const msgs = state.messages || [];
    if (!msgs.length) return;
    const x = R(16 * u + safeLeft());
    let y = H - R(18 * u) - bottomReserve - (liftForTouch ? R(190 * dpr) : 0)   // keep clear of the touch joystick;
    const lineH = R(20 * u);
    // Newest last, drawn at the bottom; older ones stack upwards.
    for (let i = msgs.length - 1, n = 0; i >= 0 && n < 6; i--) {
      const m = msgs[i];
      const age = m.age || 0;
      if (age > 3.2) continue;
      const a = Math.min(clamp(age / 0.15, 0, 1), age < 2.5 ? 1 : clamp(1 - (age - 2.5) / 0.7, 0, 1));
      if (a <= 0) continue;
      ctx.globalAlpha = a;
      const tw = textWidth(m.text, 14);
      ctx.fillStyle = 'rgba(12,10,18,0.55)';
      ctx.fillRect(x - R(6 * u), R(y - lineH + 4 * u), R(tw + 18 * u), lineH);
      ctx.fillStyle = GOLD;
      ctx.fillRect(x - R(6 * u), R(y - lineH + 4 * u), Math.max(1, R(2 * u)), lineH);
      text(m.text, x + R(4 * u), y, { size: 14, color: m.color ? cssColor(m.color) : TEXT });
      y -= lineH + R(3 * u);
      n++;
    }
    ctx.globalAlpha = 1;
  }

  function drawLabels(state) {
    for (const l of state.labels || []) {
      const a = l.alpha ?? 1;
      if (a <= 0) continue;
      ctx.globalAlpha = clamp(a, 0, 1);
      const size = (l.size || 15) * (l.scale || 1);
      font(size, MONO, 'bold');
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const x = R(l.x * dpr), y = R(l.y * dpr);
      ctx.lineWidth = Math.max(2, R(3 * u));
      ctx.lineJoin = 'round';
      ctx.strokeStyle = 'rgba(0,0,0,0.85)';
      ctx.strokeText(l.text, x, y);
      ctx.fillStyle = cssColor(l.color || TEXT);
      ctx.fillText(l.text, x, y);
    }
    ctx.globalAlpha = 1;
  }

  // Safe-area insets aren't readable from canvas; approximate with a small margin on notched phones.
  const safeLeft = () => 0;

  function drawGameplay(state, dt) {
    const m = R(12 * u);
    const narrow = W < H * 0.9 || W / u < 640;
    const st = drawStatus(state, m, m);
    st.h += drawBlessings(state, m, m + st.h + R(6 * u));
    const mapSize = R(clamp(Math.min(W, H) * 0.26, 104 * u, 230 * u));
    drawMinimap(state, W - m - mapSize, m, mapSize);
    const sc = drawScore(state, W - m, m + mapSize + R(6 * u));
    if (state.gold !== lastGold) { if (state.gold > lastGold) goldPulse = 1; lastGold = state.gold; }
    goldPulse = Math.max(0, goldPulse - dt * 3);
    drawGold(state, W - m, m + mapSize + R(10 * u) + sc.h);
    if (narrow) drawFloorBanner(state, m + st.w / 2, m + st.h + R(8 * u));
    else drawFloorBanner(state, W / 2, m);
    const touch = state.touch ?? coarsePointer;
    const reserve = drawBossBar(state, dt, touch ? m + mapSize + R(40 * u) : null);
    const stam = state.screen === 'playing' || state.screen === 'paused' ? drawStamina(state, reserve + (touch ? R(150 * dpr) : 0)) : 0;
    drawMessages(state, reserve + (touch ? 0 : stam), touch);
    drawLabels(state);
  }

  // ---------- full screens ----------
  function overlay(color) {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, W, H);
  }

  function vignette(strength = 0.8) {
    const g = ctx.createRadialGradient(W / 2, H / 2, Math.min(W, H) * 0.25, W / 2, H / 2, Math.hypot(W, H) * 0.6);
    g.addColorStop(0, 'rgba(0,0,0,0)');
    g.addColorStop(1, `rgba(0,0,0,${strength})`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }

  /** Big serif headline with an animated gold gradient sweep. */
  function goldTitle(str, cx, cy, sizeU, t) {
    let size = sizeU;
    // Shrink to fit width on narrow screens.
    const maxW = W * 0.9;
    const w0 = textWidth(str, size, SERIF, 'bold', size * 0.04);
    if (w0 > maxW) size *= maxW / w0;
    font(size, SERIF, 'bold');
    if ('letterSpacing' in ctx) ctx.letterSpacing = `${R(size * 0.04 * u)}px`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const px = size * u;
    const tw = ctx.measureText(str).width;
    // Drop shadow + dark outline for depth
    ctx.fillStyle = 'rgba(0,0,0,0.7)';
    ctx.fillText(str, R(cx + px * 0.03), R(cy + px * 0.05));
    ctx.lineWidth = Math.max(2, R(px * 0.05));
    ctx.strokeStyle = '#3a2408';
    ctx.lineJoin = 'round';
    ctx.strokeText(str, R(cx), R(cy));
    const g = ctx.createLinearGradient(0, cy - px * 0.5, 0, cy + px * 0.5);
    g.addColorStop(0, '#fff2b8');
    g.addColorStop(0.45, '#e8b84a');
    g.addColorStop(0.55, '#b07a22');
    g.addColorStop(1, '#ffd979');
    ctx.fillStyle = g;
    ctx.fillText(str, R(cx), R(cy));
    if (t !== undefined) {
      // Shimmer: a bright diagonal band sweeping across the glyphs. It is drawn into an
      // offscreen canvas holding only the text, so 'source-atop' can't touch the background.
      const ow = Math.ceil(tw + px * 2), oh = Math.ceil(px * 2);
      if (shimmerCanvas.width < ow || shimmerCanvas.height < oh) { shimmerCanvas.width = ow; shimmerCanvas.height = oh; }
      const sc = shimmerCtx;
      sc.setTransform(1, 0, 0, 1, 0, 0);
      sc.globalCompositeOperation = 'source-over';
      sc.clearRect(0, 0, shimmerCanvas.width, shimmerCanvas.height);
      sc.font = ctx.font;
      if ('letterSpacing' in sc) sc.letterSpacing = ctx.letterSpacing;
      sc.textAlign = 'center';
      sc.textBaseline = 'middle';
      sc.fillStyle = '#fff';
      sc.fillText(str, R(ow / 2), R(oh / 2));
      sc.globalCompositeOperation = 'source-in';
      const sweep = ((t * 0.25) % 1.6) - 0.3;
      const sx = px + tw * sweep;
      const sg = sc.createLinearGradient(sx - px, 0, sx + px, oh);
      sg.addColorStop(0, 'rgba(255,255,240,0)');
      sg.addColorStop(0.5, 'rgba(255,255,240,0.7)');
      sg.addColorStop(1, 'rgba(255,255,240,0)');
      sc.fillStyle = sg;
      sc.fillRect(0, 0, ow, oh);
      ctx.drawImage(shimmerCanvas, 0, 0, ow, oh, R(cx - ow / 2), R(cy - oh / 2), ow, oh);
    }
    if ('letterSpacing' in ctx) ctx.letterSpacing = '0px';
    return size;
  }

  function drawTitle(state, dt) {
    // Background: deep night gradient so the title works with or without a scene behind.
    const g = ctx.createLinearGradient(0, 0, 0, H);
    g.addColorStop(0, 'rgba(8,10,28,0.92)');
    g.addColorStop(0.6, 'rgba(30,18,12,0.85)');
    g.addColorStop(1, 'rgba(60,36,14,0.9)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);

    // Pyramid silhouette with a faint gold edge.
    const py = H * 0.9, ph = Math.min(H * 0.4, W * 0.42), pw = ph * 1.6;
    ctx.beginPath();
    ctx.moveTo(R(W / 2), R(py - ph));
    ctx.lineTo(R(W / 2 + pw / 2), R(py));
    ctx.lineTo(R(W / 2 - pw / 2), R(py));
    ctx.closePath();
    ctx.fillStyle = 'rgba(20,14,10,0.7)';
    ctx.fill();
    ctx.lineWidth = lw(1.5);
    ctx.strokeStyle = 'rgba(232,184,74,0.35)';
    ctx.stroke();
    // Course lines on the pyramid
    ctx.fillStyle = 'rgba(232,184,74,0.08)';
    for (let i = 1; i < 12; i++) {
      const yy = py - (ph * i) / 12;
      const hw = (pw / 2) * (1 - i / 12);
      ctx.fillRect(R(W / 2 - hw), R(yy), R(hw * 2), lw(1));
    }
    // Eye of Horus near the apex, softly pulsing.
    const ex = W / 2, ey = py - ph * 0.72, es = ph * 0.07;
    ctx.globalAlpha = 0.5 + 0.25 * Math.sin(time * 1.3);
    ctx.strokeStyle = GOLD;
    ctx.lineWidth = lw(2);
    ctx.beginPath();
    ctx.moveTo(ex - es, ey);
    ctx.quadraticCurveTo(ex, ey - es * 0.9, ex + es, ey);
    ctx.quadraticCurveTo(ex, ey + es * 0.7, ex - es, ey);
    ctx.moveTo(ex - es * 0.2, ey + es * 0.45);
    ctx.lineTo(ex - es * 0.35, ey + es * 1.1);
    ctx.quadraticCurveTo(ex - es * 0.5, ey + es * 1.3, ex - es * 0.7, ey + es * 1.1);
    ctx.stroke();
    ctx.fillStyle = GOLD;
    ctx.beginPath(); ctx.arc(ex, ey, es * 0.25, 0, Math.PI * 2); ctx.fill();
    ctx.globalAlpha = 1;

    // Drifting sand: integer-snapped squares blown right, gently bobbing.
    const want = R(Math.min(260, (W * H) / (9000 * dpr * dpr)));
    while (sand.length < want) sand.push({ x: Math.random() * W, y: Math.random() * H, v: 0.3 + Math.random(), s: Math.random() < 0.85 ? 1 : 2, ph: Math.random() * 6.28 });
    sand.length = Math.min(sand.length, want);
    for (const p of sand) {
      p.x += p.v * 40 * u * dt;
      p.y += Math.sin(time * 1.5 + p.ph) * 6 * u * dt + 4 * u * dt;
      if (p.x > W) { p.x -= W; p.y = Math.random() * H; }
      if (p.y > H) p.y -= H;
      const a = 0.25 + 0.35 * (0.5 + 0.5 * Math.sin(time * 3 + p.ph));
      ctx.fillStyle = `rgba(240,200,130,${a})`;
      const sz = Math.max(1, R(p.s * dpr));
      ctx.fillRect(R(p.x), R(p.y), sz, sz);
    }

    const cy = H * 0.34;
    const size = goldTitle((state.title || "Pharaoh's Curse").toUpperCase(), W / 2, cy, 64, time);
    divider(W / 2, R(cy + size * u * 0.62), Math.min(W * 0.35, 200 * u));
    text('A descent upward through seven cursed floors', W / 2, cy + size * u * 0.62 + R(26 * u), { size: 14, align: 'center', color: 'rgba(243,230,196,0.8)', weight: 'italic' });

    if (state.menu) { vignette(0.6); return; } // the DOM menu (ui/menu.js) draws the buttons
    const blink = 0.55 + 0.45 * Math.sin(time * 3);
    ctx.globalAlpha = blink;
    const touch = state.touch ?? coarsePointer;
    const promptY = Math.max(cy + size * u * 0.62 + R(64 * u), Math.min(H * 0.62, py - ph - R(22 * u)));
    text(touch ? 'TAP TO BEGIN' : 'PRESS ANY KEY', W / 2, promptY, { size: 18, align: 'center', color: GOLD_LIGHT, weight: 'bold', spacing: 3 });
    ctx.globalAlpha = 1;

    const hint = touch
      ? 'Left thumb: move   ·   Right: attack, sprint, dash, heal'
      : 'WASD move  ·  Shift sprint  ·  J / Space / Click attack  ·  K dash  ·  E heal  ·  Esc pause';
    const hintSize = Math.min(12, (W * 0.92) / Math.max(1, textWidth(hint, 12, SERIF) / 12));
    text(hint, W / 2, H - R(40 * u), { size: hintSize, align: 'center', color: 'rgba(243,230,196,0.7)' });
    if (state.seed !== undefined && state.seed !== null) {
      text(`seed ${state.seed}`, W / 2, H - R(18 * u), { size: 11, family: MONO, align: 'center', color: 'rgba(232,184,74,0.5)' });
    }
    vignette(0.6);
  }

  function card(cx, cy, w, h) {
    panel(cx - w / 2, cy - h / 2, w, h, { bg: 'rgba(10,8,16,0.86)' });
  }

  function drawPaused() {
    overlay('rgba(4,4,10,0.6)');
    const w = R(Math.min(W * 0.86, 360 * u)), h = R(150 * u);
    card(W / 2, H / 2, w, h);
    text('PAUSED', W / 2, H / 2 - R(18 * u), { size: 32, align: 'center', color: GOLD, weight: 'bold', spacing: 6 });
    divider(W / 2, R(H / 2 + 2 * u), w * 0.35);
    text('Esc / Start to resume', W / 2, H / 2 + R(34 * u), { size: 14, align: 'center', color: TEXT, weight: 'italic' });
  }

  function drawFloorIntro(state) {
    const t = clamp(state.intro ?? 0, 0, 1);
    // Fade in quickly, hold, fade out at the end.
    const a = Math.min(clamp(t / 0.15, 0, 1), clamp((1 - t) / 0.25, 0, 1));
    if (a <= 0) return;
    ctx.globalAlpha = a;
    const f = state.floor || {};
    const idx = f.index ?? 0;
    const name = f.name || THEMES[idx]?.name || '';
    const accent = cssColor(f.accent || THEMES[idx]?.accent || [1, 0.7, 0.3]);
    const w = R(Math.min(W * 0.9, 480 * u)), h = R(150 * u);
    const cy = H * 0.42 - (1 - a) * 10 * u;
    card(W / 2, cy, w, h);
    text(`PYRAMID ${toRoman(state.pyramid || 1)} · TOMB OF ${(state.ruler || 'THE PHARAOH').toUpperCase()}`, W / 2, cy - R(52 * u), { size: 12, align: 'center', color: '#ff9a6a', weight: 'bold', spacing: 3 });
    text(`FLOOR ${toRoman(idx + 1)}`, W / 2, cy - R(20 * u), { size: 40, align: 'center', color: GOLD_LIGHT, weight: 'bold', spacing: 6 });
    divider(W / 2, R(cy + 6 * u), w * 0.36, accent);
    let ns = 20;
    const nw = textWidth(name, ns, SERIF, 'italic');
    if (nw > w * 0.9) ns *= (w * 0.9) / nw;
    text(name, W / 2, cy + R(42 * u), { size: ns, align: 'center', color: accent, weight: 'italic' });
    ctx.globalAlpha = 1;
  }

  /** Letterbox bars, a caption and a skip hint over an in-engine cutscene. */
  function drawCutscene(state) {
    const c = state.cutscene;
    if (!c) return;
    const t = c.t, dur = c.dur;
    // bars slide in, then out at the very end
    const k = Math.min(clamp(t / 0.4, 0, 1), clamp((dur - t) / 0.35, 0, 1));
    const bar = R(H * 0.11 * k);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, W, bar);
    ctx.fillRect(0, H - bar, W, bar);
    // caption fades in after a beat and out before the end
    const a = Math.min(clamp((t - 0.5) / 0.5, 0, 1), clamp((dur - 0.4 - t) / 0.5, 0, 1));
    if (a > 0) {
      ctx.globalAlpha = a;
      const cy = H - bar - R(58 * u);
      const accent = c.kind === 'nile' ? '#ff9a6a' : c.kind === 'death' ? '#ff6a5a' : GOLD_LIGHT;
      text(c.title, W / 2, cy, { size: 30, align: 'center', color: accent, weight: 'bold', spacing: 6 });
      let ns = 17;
      const nw = textWidth(c.subtitle, ns, SERIF, 'italic');
      if (nw > W * 0.85) ns *= (W * 0.85) / nw;
      text(c.subtitle, W / 2, cy + R(30 * u), { size: ns, align: 'center', color: '#e8d9b0', weight: 'italic' });
      ctx.globalAlpha = 1;
    }
    if (c.canSkip && k > 0.5) {
      ctx.globalAlpha = 0.55 * k;
      text(state.touch ? 'Tap to skip' : 'Press any key to skip', W - R(18 * u), H - bar / 2, { size: 12, align: 'right', color: '#d8c8a0', spacing: 1 });
      ctx.globalAlpha = 1;
    }
  }

  function drawEnd(state, kind) {
    const a = clamp(screenTime / 1.2, 0, 1);
    ctx.globalAlpha = a;
    if (kind === 'dead') {
      overlay('rgba(30,2,2,0.72)');
      vignette(0.9);
    } else {
      const g = ctx.createRadialGradient(W / 2, H * 0.4, 0, W / 2, H * 0.4, Math.hypot(W, H) * 0.6);
      g.addColorStop(0, 'rgba(120,84,20,0.75)');
      g.addColorStop(1, 'rgba(10,8,20,0.92)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, W, H);
      // Rays of light from behind the title.
      ctx.save();
      ctx.translate(W / 2, H * 0.36);
      ctx.rotate(time * 0.05);
      ctx.fillStyle = 'rgba(255,220,140,0.045)';
      const L = Math.hypot(W, H);
      for (let i = 0; i < 12; i++) {
        ctx.rotate(Math.PI / 6);
        ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(L, -L * 0.08); ctx.lineTo(L, L * 0.08); ctx.closePath(); ctx.fill();
      }
      ctx.restore();
    }
    const cy = state.menu ? H * 0.2 : H * 0.36; // leave room for the menu buttons below
    const headline = kind === 'dead' ? 'THE CURSE CLAIMS YOU' : 'THE PHARAOH SLEEPS AGAIN';
    if (kind === 'dead') {
      let size = 44;
      const w0 = textWidth(headline, size, SERIF, 'bold', 3);
      if (w0 > W * 0.92) size *= (W * 0.92) / w0;
      text(headline, W / 2, cy, { size, align: 'center', baseline: 'middle', color: '#e05a40', weight: 'bold', spacing: 3 });
    } else {
      goldTitle(headline, W / 2, cy, 46, time);
    }
    const dw = Math.min(W * 0.35, 220 * u);
    divider(W / 2, R(cy + 40 * u), dw, kind === 'dead' ? '#b04030' : GOLD);

    // Stats card
    const rows = [['SCORE', String(Math.floor(state.score || 0))], ['GOLD EARNED', Math.floor(state.runGold || 0).toLocaleString('en-US')]];
    rows.push(['PYRAMID', `${toRoman(state.pyramid || 1)} — ${state.ruler || ''}`]);
    if (kind === 'dead') {
      const f = state.floor || {};
      rows.push(['FLOOR REACHED', `${toRoman((f.index ?? 0) + 1)} — ${f.name || THEMES[f.index ?? 0]?.name || ''}`]);
    } else {
      rows.push(['TIME', formatTime(state.time)]);
    }
    let y = cy + R(80 * u);
    for (const [k, v] of rows) {
      text(k, W / 2, y, { size: 12, align: 'center', color: 'rgba(232,184,74,0.75)', spacing: 3 });
      let vs = 22;
      const vw = textWidth(v, vs, MONO, 'bold');
      if (vw > W * 0.9) vs *= (W * 0.9) / vw;
      text(v, W / 2, y + R(26 * u), { size: vs, align: 'center', family: MONO, color: TEXT, weight: 'bold' });
      y += R((state.menu ? 52 : 62) * u);
    }
    if (screenTime > 1.2 && !state.menu) {
      ctx.globalAlpha = a * (0.55 + 0.45 * Math.sin(time * 3));
      const touch = state.touch ?? coarsePointer;
      text(touch ? 'TAP TO CONTINUE' : 'PRESS ANY KEY', W / 2, Math.max(y + R(20 * u), H * 0.82), { size: 16, align: 'center', color: GOLD_LIGHT, weight: 'bold', spacing: 3 });
    }
    ctx.globalAlpha = 1;
  }

  // ---------- public ----------
  const coarsePointer = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

  function resize(cssW, cssH, devicePixelRatio = 1) {
    dpr = devicePixelRatio || 1;
    W = Math.max(1, Math.round(cssW * dpr));
    H = Math.max(1, Math.round(cssH * dpr));
    if (canvas.width !== W) canvas.width = W;
    if (canvas.height !== H) canvas.height = H;
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;
    // UI unit: 1 CSS px on a ~620px-tall screen, growing on big screens, shrinking a bit on phones.
    const s = clamp(Math.min(cssW / 1.1, cssH) / 620, 0.72, 2.6);
    u = s * dpr;
    sand.length = 0;
  }

  function draw(state, dt = 1 / 60) {
    if (!state) return;
    dt = Math.min(dt, 0.1);
    time += dt;
    if (state.screen !== lastScreen) { lastScreen = state.screen; screenTime = 0; }
    else screenTime += dt;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, W, H);
    switch (state.screen) {
      case 'title': drawTitle(state, dt); break;
      case 'playing': drawGameplay(state, dt); break;
      case 'paused': drawGameplay(state, 0); drawPaused(); break;
      case 'floorIntro': drawGameplay(state, dt); drawFloorIntro(state); break;
      case 'dead': drawEnd(state, 'dead'); break;
      case 'victory': drawEnd(state, 'victory'); break;
      case 'cutscene': drawCutscene(state); break;
      default: break;
    }
  }

  return { resize, draw };
}
