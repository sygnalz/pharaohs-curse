// Unified input: keyboard, mouse, gamepad and on-screen touch controls.
//
// Design: DOM events only *record* what happened (held keys, and "pending"
// edge presses). poll() runs once per frame and turns that into the public
// fields. Edge presses are buffered in `pending` so a tap that starts and
// ends between two frames is never lost.

const MOVE_KEYS = {
  KeyW: [0, 1], ArrowUp: [0, 1],
  KeyS: [0, -1], ArrowDown: [0, -1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0],
  KeyD: [1, 0], ArrowRight: [1, 0],
};
const ACTION_KEYS = {
  KeyJ: 'attack', Space: 'attack',
  KeyK: 'dash', KeyL: 'dash',
  // Shift is held for sprint (see SPRINT_KEYS), not an edge action
  KeyE: 'use', KeyQ: 'use',
  KeyR: 'throw',
  Escape: 'pause', KeyP: 'pause',
};

const SPRINT_KEYS = ['ShiftLeft', 'ShiftRight'];

// Standard gamepad mapping button indices.
const PAD = { A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, BACK: 8, L3: 10, START: 9, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };
const PAD_ACTIONS = {
  [PAD.A]: 'attack', [PAD.X]: 'attack',
  [PAD.B]: 'dash', [PAD.RB]: 'dash',
  [PAD.Y]: 'use', [PAD.LB]: 'throw',
  [PAD.START]: 'pause',
};

const JOY_SIZE = 124;           // ring diameter in CSS px
const JOY_RADIUS = JOY_SIZE / 2 - 10;
const DEAD_ZONE = 0.15;
const STICK_DEAD_ZONE = 0.2;    // physical sticks drift more

// Tiny inline SVG icons, gold strokes on transparent.
const ICONS = {
  // Khopesh: straight grip, then a sickle-shaped blade.
  attack: `<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M14 38 L20 32 M17 41 L11 35 M20 32 C24 28 24 22 21 17 C18 12 21 7 28 7 C36 7 41 14 39 22 C37 16 32 13 28 15 C26 16 27 20 28 23 C30 28 27 33 22 34 Z" fill="currentColor" fill-opacity="0.25" stroke="currentColor" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/></svg>`,
  // Double chevron (dash).
  // Spinning hatchet (throw).
  throw: `<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M14 36 L30 14 M26 10 C33 8 39 12 40 19 L31 21 Z M8 26 A16 16 0 0 0 22 42" fill="currentColor" fill-opacity="0.25" stroke="currentColor" stroke-width="3.4" stroke-linejoin="round" stroke-linecap="round"/></svg>`,
  // Running figure lines (sprint).
  sprint: `<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M8 16 H20 M5 24 H17 M8 32 H20 M26 10 L40 24 L26 38" fill="none" stroke="currentColor" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/></svg>`,
  dash: `<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M12 12 L24 24 L12 36 M24 12 L36 24 L24 36" fill="none" stroke="currentColor" stroke-width="4" stroke-linejoin="round" stroke-linecap="round"/></svg>`,
  // Ankh (heal).
  use: `<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M24 22 C17 17 17 6 24 6 C31 6 31 17 24 22 Z M12 24 H36 M24 22 V43" fill="none" stroke="currentColor" stroke-width="3.6" stroke-linejoin="round" stroke-linecap="round"/></svg>`,
  pause: `<svg viewBox="0 0 48 48" aria-hidden="true"><path d="M17 13 V35 M31 13 V35" fill="none" stroke="currentColor" stroke-width="5" stroke-linecap="round"/></svg>`,
};

const STYLE = `
.pc-touch { position: fixed; inset: 0; pointer-events: none; z-index: 20; display: none;
  -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; touch-action: none; }
.pc-touch.pc-on { display: block; }
.pc-joy { position: absolute; width: ${JOY_SIZE}px; height: ${JOY_SIZE}px; margin: -${JOY_SIZE / 2}px 0 0 -${JOY_SIZE / 2}px;
  border-radius: 50%; border: 2px solid rgba(232,184,74,0.55); box-shadow: inset 0 0 0 4px rgba(20,16,28,0.5), inset 0 0 0 5px rgba(232,184,74,0.25);
  background: radial-gradient(circle, rgba(30,40,90,0.25), rgba(12,10,18,0.45)); opacity: 0; transition: opacity 0.15s; }
.pc-joy.pc-active { opacity: 1; }
.pc-knob { position: absolute; left: 50%; top: 50%; width: 52px; height: 52px; margin: -26px 0 0 -26px; border-radius: 50%;
  background: radial-gradient(circle at 40% 35%, rgba(255,226,150,0.9), rgba(200,140,40,0.75) 60%, rgba(110,70,20,0.8));
  border: 2px solid rgba(255,230,160,0.8); box-shadow: 0 2px 8px rgba(0,0,0,0.5); }
.pc-btn { position: absolute; pointer-events: auto; border-radius: 50%; display: flex; align-items: center; justify-content: center;
  color: #e8b84a; background: radial-gradient(circle at 50% 40%, rgba(40,48,100,0.55), rgba(12,10,18,0.7));
  border: 2px solid rgba(232,184,74,0.75); box-shadow: inset 0 0 0 4px rgba(12,10,18,0.55), inset 0 0 0 5px rgba(232,184,74,0.35), 0 2px 10px rgba(0,0,0,0.45);
  touch-action: none; -webkit-tap-highlight-color: transparent; transition: transform 0.06s, background 0.06s; }
.pc-btn svg { width: 56%; height: 56%; }
.pc-btn.pc-pressed { transform: scale(0.92); color: #fff1c4; background: radial-gradient(circle at 50% 40%, rgba(232,184,74,0.55), rgba(60,40,10,0.75)); }
.pc-attack { width: 84px; height: 84px; right: calc(28px + env(safe-area-inset-right)); bottom: calc(40px + env(safe-area-inset-bottom)); }
.pc-throw { width: 58px; height: 58px; right: calc(128px + env(safe-area-inset-right)); bottom: calc(190px + env(safe-area-inset-bottom)); display: none; }
.pc-touch.pc-has-throw .pc-throw { display: flex; }
.pc-sprint { width: 58px; height: 58px; right: calc(128px + env(safe-area-inset-right)); bottom: calc(112px + env(safe-area-inset-bottom)); }
.pc-dash { width: 62px; height: 62px; right: calc(124px + env(safe-area-inset-right)); bottom: calc(30px + env(safe-area-inset-bottom)); }
.pc-use { width: 58px; height: 58px; right: calc(40px + env(safe-area-inset-right)); bottom: calc(138px + env(safe-area-inset-bottom)); }
.pc-pause { width: 40px; height: 40px; left: 50%; margin-left: -20px; top: calc(10px + env(safe-area-inset-top)); opacity: 0.8; }
`;

export function createInput(rootElement = document.body) {
  const held = new Set();                      // keyboard codes currently down
  const pending = { attack: false, dash: false, use: false, pause: false, throw: false, anyKey: false };
  let mouseHeld = false;
  let touchAttackHeld = false;
  let touchSprintHeld = false;

  // Joystick state (touch).
  const joy = { id: null, ox: 0, oy: 0, x: 0, y: 0 };
  const padPrev = [];                          // previous gamepad button states for edges

  const input = {
    move: { x: 0, y: 0 },
    attack: false, dash: false, use: false, pause: false, throw: false, anyKey: false,
    attackHeld: false,
    sprintHeld: false,
    isTouch: false,
    poll,
    destroy,
    /** Show the touch throw button only when a throwable weapon is equipped. */
    setThrowVisible: (v) => overlay.classList.toggle('pc-has-throw', !!v),
  };

  // ---------- DOM: style + touch overlay ----------
  const style = document.createElement('style');
  style.textContent = STYLE;
  document.head.appendChild(style);

  const overlay = document.createElement('div');
  overlay.className = 'pc-touch';
  const joyEl = document.createElement('div');
  joyEl.className = 'pc-joy';
  const knobEl = document.createElement('div');
  knobEl.className = 'pc-knob';
  joyEl.appendChild(knobEl);
  overlay.appendChild(joyEl);

  const buttons = {};
  for (const name of ['attack', 'dash', 'sprint', 'throw', 'use', 'pause']) {
    const b = document.createElement('div');
    b.className = `pc-btn pc-${name}`;
    b.innerHTML = ICONS[name];
    b.dataset.action = name;
    overlay.appendChild(b);
    buttons[name] = { el: b, pointers: new Set() };
  }
  (rootElement === document.documentElement ? document.body : rootElement).appendChild(overlay);

  // ---------- helpers ----------
  const press = (action) => { pending[action] = true; pending.anyKey = true; };

  // Clicks on real UI widgets (demo buttons, menus) shouldn't count as attacks.
  const isUiTarget = (t) => t instanceof Element && !!t.closest('button, input, select, textarea, a, label, [data-ui-ignore]');

  function setTouch() {
    if (input.isTouch) return;
    input.isTouch = true;
    overlay.classList.add('pc-on');
  }

  function releaseAll() {
    held.clear();
    mouseHeld = false;
    touchAttackHeld = false;
    touchSprintHeld = false;
    joy.id = null; joy.x = 0; joy.y = 0;
    joyEl.classList.remove('pc-active');
    for (const b of Object.values(buttons)) { b.pointers.clear(); b.el.classList.remove('pc-pressed'); }
  }

  // ---------- keyboard ----------
  function onKeyDown(e) {
    if (e.target instanceof Element && e.target.closest('input, textarea, select')) return;
    const code = e.code;
    const isGameKey = code in MOVE_KEYS || code in ACTION_KEYS || code === 'Enter';
    if (isGameKey) e.preventDefault();          // stop Space/arrows scrolling the page
    if (e.repeat) return;
    held.add(code);
    pending.anyKey = true;
    const action = ACTION_KEYS[code];
    if (action) press(action);
    if (code === 'Enter') pending.anyKey = true;
  }
  function onKeyUp(e) { held.delete(e.code); }

  // ---------- pointer (mouse + touch) ----------
  function onPointerDown(e) {
    if (e.pointerType === 'mouse') {
      if (isUiTarget(e.target)) return;
      if (e.button === 0) { mouseHeld = true; press('attack'); }
      else if (e.button === 2) press('throw');
      else pending.anyKey = true;
      return;
    }
    // Touch / pen.
    setTouch();
    const btnEl = e.target instanceof Element ? e.target.closest('.pc-btn') : null;
    if (btnEl) {
      e.preventDefault();
      const name = btnEl.dataset.action;
      const b = buttons[name];
      b.pointers.add(e.pointerId);
      b.el.classList.add('pc-pressed');
      press(name);
      if (name === 'attack') touchAttackHeld = true;
      if (name === 'sprint') touchSprintHeld = true;
      try { btnEl.releasePointerCapture?.(e.pointerId); } catch { /* not captured */ }
      return;
    }
    if (isUiTarget(e.target)) return;
    pending.anyKey = true;
    // Floating joystick: spawns under the first thumb on the left half.
    if (joy.id === null && e.clientX < window.innerWidth * 0.5) {
      joy.id = e.pointerId;
      joy.ox = e.clientX; joy.oy = e.clientY;
      joy.x = 0; joy.y = 0;
      joyEl.style.left = `${joy.ox}px`;
      joyEl.style.top = `${joy.oy}px`;
      knobEl.style.transform = 'translate(0px, 0px)';
      joyEl.classList.add('pc-active');
    } else if (e.clientX >= window.innerWidth * 0.5) {
      // Tapping empty space on the right also attacks: forgiving on small screens.
      press('attack');
    }
  }

  function onPointerMove(e) {
    if (e.pointerId !== joy.id) return;
    let dx = e.clientX - joy.ox, dy = e.clientY - joy.oy;
    const len = Math.hypot(dx, dy);
    if (len > JOY_RADIUS) { dx *= JOY_RADIUS / len; dy *= JOY_RADIUS / len; }
    knobEl.style.transform = `translate(${dx}px, ${dy}px)`;
    joy.x = dx / JOY_RADIUS;
    joy.y = -dy / JOY_RADIUS;                   // screen down is +y in DOM, up is +1 for us
  }

  function onPointerUp(e) {
    if (e.pointerType === 'mouse') { if (e.button === 0) mouseHeld = false; return; }
    if (e.pointerId === joy.id) {
      joy.id = null; joy.x = 0; joy.y = 0;
      joyEl.classList.remove('pc-active');
    }
    for (const [name, b] of Object.entries(buttons)) {
      if (b.pointers.delete(e.pointerId) && b.pointers.size === 0) {
        b.el.classList.remove('pc-pressed');
        if (name === 'attack') touchAttackHeld = false;
        if (name === 'sprint') touchSprintHeld = false;
      }
    }
  }

  // Block scroll, pinch zoom, double-tap zoom and the long-press menu while playing.
  const preventTouch = (e) => {
    if (isUiTarget(e.target) && !(e.target instanceof Element && e.target.closest('.pc-btn'))) return;
    if (e.cancelable) e.preventDefault();
  };
  const preventDefault = (e) => e.preventDefault();
  const onContextMenu = (e) => { if (!isUiTarget(e.target)) e.preventDefault(); };
  const onBlur = () => releaseAll();
  const onVisibility = () => { if (document.hidden) releaseAll(); };

  rootElement.style.touchAction = 'none';
  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('pointerdown', onPointerDown, { passive: false });
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);
  window.addEventListener('touchstart', preventTouch, { passive: false });
  window.addEventListener('touchmove', preventTouch, { passive: false });
  window.addEventListener('gesturestart', preventDefault, { passive: false });   // Safari pinch
  window.addEventListener('dblclick', preventDefault);
  window.addEventListener('contextmenu', onContextMenu);
  window.addEventListener('blur', onBlur);
  document.addEventListener('visibilitychange', onVisibility);

  // ---------- per-frame poll ----------
  function applyDeadZone(x, y, dz) {
    const len = Math.hypot(x, y);
    if (len < dz) return [0, 0];
    const scaled = Math.min(1, (len - dz) / (1 - dz));   // rescale so motion starts at 0 past the dead zone
    return [(x / len) * scaled, (y / len) * scaled];
  }

  function pollGamepads() {
    let mx = 0, my = 0, held = false, sprint = false;
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const gp of pads) {
      if (!gp || !gp.connected) continue;
      const prev = padPrev[gp.index] || (padPrev[gp.index] = []);
      const down = (i) => !!(gp.buttons[i] && (gp.buttons[i].pressed || gp.buttons[i].value > 0.5));
      for (let i = 0; i < gp.buttons.length; i++) {
        const d = down(i);
        if (d && !prev[i]) {                      // rising edge
          pending.anyKey = true;
          const action = PAD_ACTIONS[i];
          if (action) pending[action] = true;
        }
        prev[i] = d;
      }
      if (down(PAD.A) || down(PAD.X)) held = true;
      if (down(PAD.LT) || down(PAD.RT) || down(PAD.L3)) sprint = true;

      const [sx, sy] = applyDeadZone(gp.axes[0] || 0, -(gp.axes[1] || 0), STICK_DEAD_ZONE);
      mx += sx; my += sy;
      if (down(PAD.LEFT)) mx -= 1;
      if (down(PAD.RIGHT)) mx += 1;
      if (down(PAD.UP)) my += 1;
      if (down(PAD.DOWN)) my -= 1;
    }
    return { mx, my, held, sprint };
  }

  function poll() {
    let mx = 0, my = 0;
    for (const code of held) {
      const m = MOVE_KEYS[code];
      if (m) { mx += m[0]; my += m[1]; }
    }
    const pad = pollGamepads();
    mx += pad.mx; my += pad.my;
    if (joy.id !== null) {
      const [jx, jy] = applyDeadZone(joy.x, joy.y, DEAD_ZONE);
      mx += jx; my += jy;
    }
    const len = Math.hypot(mx, my);
    if (len > 1) { mx /= len; my /= len; }
    input.move.x = mx;
    input.move.y = my;

    for (const k of ['attack', 'dash', 'use', 'pause', 'throw', 'anyKey']) {
      input[k] = pending[k];
      pending[k] = false;
    }
    input.attackHeld = held.has('KeyJ') || held.has('Space') || mouseHeld || touchAttackHeld || pad.held;
    input.sprintHeld = SPRINT_KEYS.some((k) => held.has(k)) || touchSprintHeld || pad.sprint;
    return input;
  }

  function destroy() {
    window.removeEventListener('keydown', onKeyDown);
    window.removeEventListener('keyup', onKeyUp);
    window.removeEventListener('pointerdown', onPointerDown);
    window.removeEventListener('pointermove', onPointerMove);
    window.removeEventListener('pointerup', onPointerUp);
    window.removeEventListener('pointercancel', onPointerUp);
    window.removeEventListener('touchstart', preventTouch);
    window.removeEventListener('touchmove', preventTouch);
    window.removeEventListener('gesturestart', preventDefault);
    window.removeEventListener('dblclick', preventDefault);
    window.removeEventListener('contextmenu', onContextMenu);
    window.removeEventListener('blur', onBlur);
    document.removeEventListener('visibilitychange', onVisibility);
    overlay.remove();
    style.remove();
  }

  return input;
}
