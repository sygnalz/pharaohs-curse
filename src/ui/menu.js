// DOM menus layered over the game canvas: the title menu (PLAY / SHOP /
// CONTROLS), the shop, the pause menu, and the choices after a run ends
// (Back To Title Screen / Continue To Another Pyramid / Try Again).
//
// The game owns the state; this module only reads the HUD state each frame,
// shows the matching view, and calls the game's menu actions. Works with the
// mouse, touch, keyboard (arrows / WASD + Enter, Esc to go back) and gamepads
// (d-pad / stick + A, B to go back).

import { catalog, buy, loadoutSummary } from '../game/shop.js';
import { WEAPONS, PYRAMID } from '../game/tuning.js';

const STYLE = `
.pm-root { position: fixed; inset: 0; z-index: 30; pointer-events: none; font-family: Georgia, 'Times New Roman', serif; color: #f3e6c4; }
.pm-view { position: absolute; inset: 0; display: flex; flex-direction: column; align-items: center; pointer-events: none; }
.pm-view > * { pointer-events: auto; }
.pm-stack { display: flex; flex-direction: column; gap: 12px; align-items: stretch; min-width: min(300px, 82vw); }
.pm-btn { font: inherit; font-weight: bold; letter-spacing: 3px; font-size: 18px; color: #ffe39a; cursor: pointer;
  padding: 12px 22px; border: 2px solid rgba(232,184,74,0.75); border-radius: 3px;
  background: linear-gradient(180deg, rgba(40,30,60,0.92), rgba(14,11,24,0.94)); box-shadow: 0 0 0 1px rgba(0,0,0,0.6), inset 0 0 0 1px rgba(255,227,154,0.12);
  text-transform: uppercase; transition: transform 0.08s, background 0.12s, border-color 0.12s; outline: none; }
.pm-btn:hover, .pm-btn:focus-visible, .pm-btn.pm-focus { border-color: #ffe39a; background: linear-gradient(180deg, rgba(92,64,22,0.95), rgba(36,24,10,0.95)); transform: translateY(-1px); }
.pm-btn:active { transform: translateY(1px); }
.pm-btn[disabled] { opacity: 0.45; cursor: default; transform: none; }
.pm-btn.pm-primary { font-size: 22px; padding: 14px 22px; border-color: #ffe39a; }
.pm-btn.pm-small { font-size: 13px; letter-spacing: 1.5px; padding: 8px 12px; }
.pm-gold { font-family: ui-monospace, Menlo, Consolas, monospace; font-weight: bold; color: #ffd65a; font-size: 18px; display: inline-flex; align-items: center; gap: 8px; }
.pm-coin { width: 14px; height: 14px; border-radius: 50%; background: radial-gradient(circle at 40% 35%, #fff1b0, #e8b84a 55%, #8a5a18); box-shadow: 0 0 6px rgba(255,200,80,0.6); display: inline-block; }
.pm-note { font-style: italic; color: rgba(243,230,196,0.78); font-size: 14px; text-align: center; max-width: 86vw; }
.pm-panel { background: rgba(10,8,18,0.97); border: 2px solid rgba(232,184,74,0.6); box-shadow: 0 0 0 1px #000, 0 10px 40px rgba(0,0,0,0.6); border-radius: 4px; }
.pm-title-menu { margin-top: max(52vh, 300px); margin-bottom: 12px; }
.pm-title-bar { position: absolute; top: 14px; right: 16px; padding: 8px 14px; }
.pm-shop { position: absolute; inset: max(16px, 3vh) max(12px, 3vw); display: flex; flex-direction: column; padding: 16px 18px; gap: 12px; overflow: hidden; }
.pm-shop-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.pm-h1 { font-size: 26px; font-weight: bold; letter-spacing: 5px; color: #ffe39a; margin: 0; }
.pm-tabs { display: flex; gap: 8px; flex-wrap: wrap; }
.pm-tab.pm-on { border-color: #ffe39a; background: linear-gradient(180deg, rgba(120,84,26,0.95), rgba(50,34,12,0.95)); }
.pm-grid { flex: 1; overflow-y: auto; display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 12px; padding: 2px; align-content: start; }
.pm-card { display: flex; flex-direction: column; gap: 8px; padding: 12px; border: 1px solid rgba(232,184,74,0.35); border-radius: 3px; background: rgba(30,22,40,0.75); }
.pm-card.pm-equipped { border-color: #7dff9a; box-shadow: inset 0 0 0 1px rgba(125,255,154,0.25); }
.pm-card-name { font-weight: bold; font-size: 17px; color: #ffe39a; display: flex; align-items: center; gap: 8px; }
.pm-dot { width: 12px; height: 12px; border-radius: 50%; display: inline-block; box-shadow: 0 0 8px currentColor; }
.pm-card-desc { font-size: 13.5px; color: rgba(243,230,196,0.85); flex: 1; line-height: 1.35; }
.pm-card-foot { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.pm-tag { font-size: 12px; letter-spacing: 1.5px; color: #7dff9a; text-transform: uppercase; }
.pm-toast { min-height: 20px; text-align: center; color: #ffe39a; font-style: italic; font-size: 14px; }
.pm-toast.pm-bad { color: #ff8a6a; }
.pm-controls { margin-top: 12vh; padding: 18px 22px; max-width: 92vw; }
.pm-controls table { border-collapse: collapse; font-size: 14.5px; }
.pm-controls td { padding: 5px 12px; border-bottom: 1px solid rgba(232,184,74,0.18); }
.pm-controls td:first-child { color: #ffe39a; }
.pm-end { margin-top: auto; margin-bottom: max(7vh, 28px); max-width: 92vw; }
.pm-end .pm-btn { letter-spacing: 1.5px; }
.pm-pause { margin-top: max(58vh, 320px); }
.pm-hint { font-size: 12.5px; color: rgba(243,230,196,0.6); text-align: center; }
@media (max-height: 560px) { .pm-title-menu { margin-top: 44vh; } .pm-btn { padding: 8px 16px; font-size: 15px; } .pm-btn.pm-primary { font-size: 17px; } }
`;

const fmt = (n) => Math.floor(n || 0).toLocaleString('en-US');
const roman = (n) => ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'][n] || String(n);
const cssCol = (c) => { const m = Math.max(...c, 1e-3); return `rgb(${c.map((v) => Math.round(255 * Math.min(1, v / m) ** 0.8)).join(',')})`; };

const CONTROLS = [
  ['Move', 'WASD / arrows', 'left stick', 'left thumb'],
  ['Attack (3-hit combo)', 'J / Space / left click', 'A / X', 'strike button'],
  ['Sprint (hold)', 'Shift', 'LT / RT', 'sprint button'],
  ['Dash', 'K / L', 'B / RB', 'dash button'],
  ['Throw hatchet', 'R / right click', 'LB', 'throw button'],
  ['Drink canopic jar', 'E / Q', 'Y', 'heal button'],
  ['Pause', 'Esc / P', 'Start', 'pause button'],
  ['Graphics detail', 'V', '', ''],
];

export function createMenu(game, root = document.body) {
  const style = document.createElement('style');
  style.textContent = STYLE;
  document.head.appendChild(style);
  const el = document.createElement('div');
  el.className = 'pm-root';
  root.appendChild(el);

  let view = null;          // current view key
  let shopTab = 'weapons';
  let toast = { text: '', bad: false, t: 0 };
  let lastState = null;
  let shown = 0;            // seconds the current end screen has been up
  const padPrev = [];

  const save = () => game.getSave();

  // ---------- small DOM helpers ----------
  function h(tag, cls, text) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    return n;
  }
  function button(label, onClick, cls = '') {
    const b = h('button', `pm-btn ${cls}`, label);
    b.type = 'button';
    b.addEventListener('click', (e) => { e.stopPropagation(); onClick(); });
    return b;
  }
  function goldTag(n) {
    const s = h('span', 'pm-gold');
    s.append(h('span', 'pm-coin'), document.createTextNode(fmt(n)));
    return s;
  }

  // ---------- views ----------
  function render(next) {
    view = next;
    el.replaceChildren();
    if (!next) return;
    const v = h('div', 'pm-view');
    el.appendChild(v);
    if (next === 'title') renderTitle(v);
    else if (next === 'shop') renderShop(v);
    else if (next === 'controls') renderControls(v);
    else if (next === 'victory') renderEnd(v, true);
    else if (next === 'dead') renderEnd(v, false);
    else if (next === 'paused') renderPause(v);
    focusFirst();
  }

  function renderTitle(v) {
    const s = save();
    const bar = h('div', 'pm-panel pm-title-bar');
    bar.appendChild(goldTag(s.gold));
    v.appendChild(bar);
    const stack = h('div', 'pm-stack pm-title-menu');
    stack.appendChild(button('Play', () => { game.startRun(); render(null); }, 'pm-primary'));
    stack.appendChild(button('Shop', () => { shopTab = 'weapons'; render('shop'); }));
    stack.appendChild(button('Controls', () => render('controls')));
    v.appendChild(stack);
    const w = WEAPONS[s.equipped] || WEAPONS.khopesh;
    const packed = loadoutSummary(s);
    const lines = [`Weapon: ${w.name}`];
    if (packed.length) lines.push(`Packed for the next run: ${packed.join(', ')}`);
    if (s.best && s.best.wins) lines.push(`Pharaohs defeated: ${s.best.wins} · deepest pyramid: ${roman(s.best.pyramid)}`);
    for (const l of lines) v.appendChild(h('div', 'pm-note', l));
    v.lastChild.style.marginBottom = '0';
  }

  function renderShop(v) {
    const s = save();
    const shop = h('div', 'pm-panel pm-shop');
    const head = h('div', 'pm-shop-head');
    head.appendChild(h('h2', 'pm-h1', 'BAZAAR OF THE DEAD'));
    head.appendChild(goldTag(s.gold));
    shop.appendChild(head);

    const tabs = h('div', 'pm-tabs');
    for (const [key, label] of [['weapons', 'Weapons'], ['blessings', 'Blessings'], ['supplies', 'Supplies']]) {
      const b = button(label, () => { shopTab = key; render('shop'); }, `pm-small pm-tab ${shopTab === key ? 'pm-on' : ''}`);
      b.dataset.tab = key;
      tabs.appendChild(b);
    }
    const back = button('Back', () => render('title'), 'pm-small');
    back.style.marginLeft = 'auto';
    tabs.appendChild(back);
    shop.appendChild(tabs);

    const note = {
      weapons: 'Weapons are yours forever once bought. Equip one to take it into the pyramid.',
      blessings: 'Blessings bought here last for your next run only (up to 3 per run).',
      supplies: 'Supplies are used up by your next run.',
    }[shopTab];
    shop.appendChild(h('div', 'pm-hint', note));

    const grid = h('div', 'pm-grid');
    for (const it of catalog(s)[shopTab]) {
      const card = h('div', `pm-card ${it.state === 'equipped' ? 'pm-equipped' : ''}`);
      const name = h('div', 'pm-card-name');
      if (it.color) { const d = h('span', 'pm-dot'); d.style.background = cssCol(it.color); d.style.color = cssCol(it.color); name.appendChild(d); }
      name.appendChild(document.createTextNode(it.name));
      card.appendChild(name);
      card.appendChild(h('div', 'pm-card-desc', it.desc));
      const foot = h('div', 'pm-card-foot');
      if (it.state === 'equipped') foot.appendChild(h('span', 'pm-tag', 'Equipped'));
      else if (it.have) foot.appendChild(h('span', 'pm-tag', it.tab === 'supplies' && it.id !== 'supply:jar' ? 'Packed' : `Packed ×${it.have}`));
      else if (it.price) foot.appendChild(goldTag(it.price));
      else foot.appendChild(h('span', 'pm-tag', 'Free'));
      let label, disabled = false;
      if (it.state === 'equipped') { card.appendChild(foot); grid.appendChild(card); continue; } // the tag says it all
      else if (it.state === 'owned') label = 'Equip';
      else if (it.state === 'max') { label = it.tab === 'blessings' && it.have === 0 ? 'Limit' : 'Max'; disabled = true; }
      else if (!it.canAfford) { label = `Need ${fmt(it.price)}`; disabled = true; }
      else label = it.tab === 'weapons' ? 'Buy' : 'Buy';
      const b = button(label, () => {
        const r = buy(s, it.id);
        toast = { text: r.msg, bad: !r.ok, t: 3 };
        if (r.ok) game.saveNow();
        render('shop');
        // keep the focus on the same card after re-rendering
        const again = el.querySelector(`[data-item="${it.id}"]`);
        if (again && !again.disabled) again.focus();
      }, 'pm-small');
      b.dataset.item = it.id;
      b.disabled = disabled;
      foot.appendChild(b);
      card.appendChild(foot);
      grid.appendChild(card);
    }
    shop.appendChild(grid);
    const t = h('div', `pm-toast ${toast.bad ? 'pm-bad' : ''}`, toast.t > 0 ? toast.text : '');
    t.dataset.toast = '1';
    shop.appendChild(t);
    v.appendChild(shop);
  }

  function renderControls(v) {
    const box = h('div', 'pm-panel pm-controls');
    box.appendChild(h('h2', 'pm-h1', 'CONTROLS'));
    const table = h('table');
    const head = h('tr');
    for (const c of ['', 'Keyboard / mouse', 'Gamepad', 'Touch']) head.appendChild(h('td', '', c));
    table.appendChild(head);
    for (const row of CONTROLS) {
      const tr = h('tr');
      for (const c of row) tr.appendChild(h('td', '', c));
      table.appendChild(tr);
    }
    box.appendChild(table);
    const b = button('Back', () => render('title'), 'pm-small');
    b.style.marginTop = '14px';
    box.appendChild(b);
    v.appendChild(box);
  }

  function renderEnd(v, won) {
    const stack = h('div', 'pm-stack pm-end');
    if (won) {
      stack.appendChild(button('Continue To Another Pyramid', () => { game.continuePyramid(); render(null); }, 'pm-primary'));
      const up = (k) => Math.round((k - 1) * 100);
      stack.appendChild(h('div', 'pm-hint', `Keep your blessings, health and weapon. Enemies +${up(PYRAMID.hp)}% health, +${up(PYRAMID.damage)}% damage; gold +${up(PYRAMID.gold)}%.`));
      stack.appendChild(button('Back To Title Screen', () => { game.backToTitle(); }));
    } else {
      stack.appendChild(button('Back To Title Screen', () => { game.backToTitle(); }, 'pm-primary'));
      stack.appendChild(button('Try Again', () => { game.startRun(); render(null); }));
      stack.appendChild(h('div', 'pm-hint', 'Your gold is safe: spend it in the shop on the title screen.'));
    }
    v.appendChild(stack);
  }

  function renderPause(v) {
    const stack = h('div', 'pm-stack pm-pause');
    stack.appendChild(button('Resume', () => { game.resume(); render(null); }, 'pm-primary'));
    stack.appendChild(button('Quit To Title Screen', () => { game.backToTitle(); }));
    stack.appendChild(h('div', 'pm-hint', 'Quitting keeps the gold you collected.'));
    v.appendChild(stack);
  }

  // ---------- focus / keyboard / gamepad ----------
  const focusables = () => [...el.querySelectorAll('.pm-btn:not([disabled])')];
  function focusFirst() {
    const list = focusables();
    if (list.length) list[0].focus({ preventScroll: true });
  }
  function moveFocus(dir) {
    const list = focusables();
    if (!list.length) return;
    const i = list.indexOf(document.activeElement);
    const n = i < 0 ? 0 : (i + dir + list.length) % list.length;
    list[n].focus({ preventScroll: true });
  }
  function goBack() {
    if (view === 'shop' || view === 'controls') render('title');
    else if (view === 'paused') { game.resume(); render(null); }
  }
  function activate() {
    const a = document.activeElement;
    if (a && el.contains(a) && a.classList.contains('pm-btn') && !a.disabled) a.click();
    else focusFirst();
  }

  window.addEventListener('keydown', (e) => {
    if (!view) return;
    const k = e.code;
    if (k === 'ArrowDown' || k === 'KeyS' || k === 'ArrowRight' || k === 'KeyD') { moveFocus(1); e.preventDefault(); }
    else if (k === 'ArrowUp' || k === 'KeyW' || k === 'ArrowLeft' || k === 'KeyA') { moveFocus(-1); e.preventDefault(); }
    else if (k === 'Enter' || k === 'Space' || k === 'NumpadEnter') { if (!e.repeat) activate(); e.preventDefault(); }
    else if (k === 'Escape' || k === 'Backspace') { if (view !== 'paused') { goBack(); e.preventDefault(); } }
  }, true);

  function pollPads(dt) {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (const gp of pads) {
      if (!gp || !gp.connected) continue;
      const prev = padPrev[gp.index] || (padPrev[gp.index] = { t: 0 });
      const btn = (i) => !!(gp.buttons[i] && gp.buttons[i].pressed);
      const ay = gp.axes[1] || 0, ax = gp.axes[0] || 0;
      const dir = btn(13) || btn(15) || ay > 0.6 || ax > 0.6 ? 1 : btn(12) || btn(14) || ay < -0.6 || ax < -0.6 ? -1 : 0;
      prev.t -= dt;
      if (dir && (dir !== prev.dir || prev.t <= 0)) { moveFocus(dir); prev.t = prev.dir === dir ? 0.16 : 0.35; }
      prev.dir = dir;
      if (btn(0) && !prev.a) activate();
      if (btn(1) && !prev.b) goBack();
      prev.a = btn(0); prev.b = btn(1);
    }
  }

  // ---------- per frame ----------
  /** Show the view that matches the game screen. */
  function update(state, dt = 1 / 60) {
    lastState = state;
    const screen = state && state.screen;
    let want = null;
    if (screen === 'title') want = view === 'shop' || view === 'controls' ? view : 'title';
    else if (screen === 'victory' || screen === 'dead') {
      shown += dt;
      want = shown > 1.4 ? screen : null; // let the end screen land first
    } else if (screen === 'paused') want = 'paused';
    if (screen !== 'victory' && screen !== 'dead') shown = 0;
    if (want !== view) render(want);
    if (view === 'shop' && toast.t > 0) {
      toast.t -= dt;
      if (toast.t <= 0) { const t = el.querySelector('[data-toast]'); if (t) t.textContent = ''; }
    }
    if (view) pollPads(dt);
  }

  return { update, get view() { return view; } };
}
