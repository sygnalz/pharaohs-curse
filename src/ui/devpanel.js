// Developer panel. A small invisible hotspot in the top-left corner of the
// screen (over the first heart) opens a keypad; the code opens the panel.
// While the keypad or panel is up the game is frozen.
//
// This is a convenience for testing, not security: the code lives in the
// page and anyone reading the source can find it.

import { WEAPONS, WEAPON_ORDER, DEV_WEAPONS, FLOORS } from '../game/tuning.js';

const CODE = '5115';
const ROMAN = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];
const roman = (n) => ROMAN[n - 1] || String(n);
const fmt = (n) => Math.floor(n || 0).toLocaleString('en-US');

const STYLE = `
.dv-hot { position: fixed; left: 0; top: 0; width: 46px; height: 46px; z-index: 60; background: transparent; cursor: default; -webkit-tap-highlight-color: transparent; }
.dv-shade { position: fixed; inset: 0; z-index: 61; background: rgba(4,3,8,0.55); display: flex; align-items: center; justify-content: center; font-family: Georgia, 'Times New Roman', serif; color: #f3e6c4; }
.dv-box { background: rgba(10,8,18,0.97); border: 2px solid rgba(232,184,74,0.65); border-radius: 4px; box-shadow: 0 10px 40px rgba(0,0,0,0.7); }
.dv-pad { padding: 18px; display: flex; flex-direction: column; gap: 12px; align-items: center; width: min(300px, 88vw); }
.dv-pad.dv-shake { animation: dv-shake 0.35s; }
@keyframes dv-shake { 20%, 60% { transform: translateX(-8px); } 40%, 80% { transform: translateX(8px); } }
.dv-h { font-size: 18px; font-weight: bold; letter-spacing: 4px; color: #ffe39a; margin: 0; }
.dv-digits { display: flex; gap: 10px; }
.dv-digit { width: 38px; height: 46px; border: 2px solid rgba(232,184,74,0.5); border-radius: 3px; display: flex; align-items: center; justify-content: center; font: bold 24px ui-monospace, Menlo, Consolas, monospace; color: #ffe39a; }
.dv-keys { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; width: 100%; }
.dv-btn { font: inherit; font-weight: bold; font-size: 14px; letter-spacing: 1px; color: #ffe39a; cursor: pointer; padding: 9px 10px;
  border: 1.5px solid rgba(232,184,74,0.6); border-radius: 3px; background: linear-gradient(180deg, rgba(40,30,60,0.95), rgba(14,11,24,0.95)); }
.dv-btn:hover, .dv-btn:focus-visible { border-color: #ffe39a; background: linear-gradient(180deg, rgba(92,64,22,0.95), rgba(36,24,10,0.95)); outline: none; }
.dv-btn:active { transform: translateY(1px); }
.dv-btn.dv-on { border-color: #7dff9a; color: #c8ffd4; box-shadow: inset 0 0 0 1px rgba(125,255,154,0.3); }
.dv-btn.dv-wide { grid-column: span 3; }
.dv-msg { min-height: 18px; font-style: italic; font-size: 13.5px; color: #ffe39a; text-align: center; }
.dv-msg.dv-bad { color: #ff8a6a; }
.dv-panel { position: fixed; top: 10px; right: 10px; bottom: 10px; width: min(430px, calc(100vw - 20px)); display: flex; flex-direction: column; }
.dv-top { display: flex; align-items: center; justify-content: space-between; gap: 10px; padding: 12px 14px 8px; border-bottom: 1px solid rgba(232,184,74,0.25); }
.dv-status { padding: 6px 14px 8px; font-size: 13px; color: rgba(243,230,196,0.85); line-height: 1.45; border-bottom: 1px solid rgba(232,184,74,0.25); }
.dv-status b { color: #ffe39a; }
.dv-body { flex: 1; overflow-y: auto; padding: 8px 14px 14px; display: flex; flex-direction: column; gap: 12px; }
.dv-sec h3 { margin: 4px 0 6px; font-size: 12.5px; letter-spacing: 2.5px; color: #e8b84a; text-transform: uppercase; }
.dv-row { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.dv-row .dv-btn { padding: 7px 9px; font-size: 13px; }
.dv-in { font: 14px ui-monospace, Menlo, Consolas, monospace; width: 110px; padding: 6px 8px; color: #ffe39a; background: rgba(0,0,0,0.5); border: 1.5px solid rgba(232,184,74,0.5); border-radius: 3px; }
.dv-sub { font-size: 12px; color: rgba(243,230,196,0.65); font-style: italic; margin-top: 4px; }
`;

export function createDevPanel(game, root = document.body) {
  const dev = game.dev;
  if (!dev) return { update() {} };
  const style = document.createElement('style');
  style.textContent = STYLE;
  document.head.appendChild(style);

  let unlocked = false; // once per page load
  let mode = null;      // null | 'pad' | 'panel'
  let entry = '';
  let shade = null, msgEl = null, statusEl = null, refreshers = [];

  const h = (tag, cls, text) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text !== undefined) n.textContent = text;
    n.setAttribute('data-ui-ignore', ''); // the game's input ignores these
    return n;
  };
  const btn = (label, fn, cls = '') => {
    const b = h('button', `dv-btn ${cls}`, label);
    b.type = 'button';
    b.addEventListener('click', (e) => { e.stopPropagation(); fn(b); refresh(); });
    return b;
  };

  // ---------- hotspot ----------
  const hot = h('div', 'dv-hot');
  hot.title = '';
  hot.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    e.preventDefault();
    if (mode) return;
    if (unlocked) openPanel(); else openPad();
  });
  root.appendChild(hot);

  // keyboard: digits for the pad, Esc closes; nothing reaches the game meanwhile
  window.addEventListener('keydown', (e) => {
    if (!mode) return;
    const typing = e.target instanceof Element && e.target.closest('input');
    if (e.key === 'Escape') { close(); }
    else if (mode === 'pad' && /^[0-9]$/.test(e.key)) pressDigit(e.key);
    else if (mode === 'pad' && e.key === 'Backspace') { entry = entry.slice(0, -1); drawDigits(); }
    else if (typing) return; // let the gold box receive its keys
    e.stopImmediatePropagation();
    e.preventDefault();
  }, true);

  function freeze(on) { dev.setOpen(on); }

  function makeShade() {
    shade = h('div', 'dv-shade');
    // swallow pointer events so clicks here never become attacks
    for (const ev of ['pointerdown', 'mousedown', 'touchstart', 'contextmenu']) shade.addEventListener(ev, (e) => e.stopPropagation());
    shade.addEventListener('click', (e) => { if (e.target === shade && mode === 'pad') close(); });
    root.appendChild(shade);
  }

  function close() {
    mode = null;
    entry = '';
    refreshers = [];
    if (shade) shade.remove();
    shade = null;
    freeze(false);
  }

  // ---------- keypad ----------
  let digitsEl = null, padEl = null;
  function openPad() {
    mode = 'pad';
    entry = '';
    freeze(true);
    makeShade();
    padEl = h('div', 'dv-box dv-pad');
    padEl.append(h('p', 'dv-h', 'ENTER CODE'));
    digitsEl = h('div', 'dv-digits');
    padEl.append(digitsEl);
    const keys = h('div', 'dv-keys');
    for (const d of ['1', '2', '3', '4', '5', '6', '7', '8', '9']) keys.append(btn(d, () => pressDigit(d)));
    keys.append(btn('⌫', () => { entry = entry.slice(0, -1); drawDigits(); }), btn('0', () => pressDigit('0')), btn('✕', close));
    padEl.append(keys);
    msgEl = h('div', 'dv-msg');
    padEl.append(msgEl);
    shade.append(padEl);
    drawDigits();
  }
  function drawDigits() {
    if (!digitsEl) return;
    digitsEl.replaceChildren();
    for (let i = 0; i < 4; i++) digitsEl.append(h('div', 'dv-digit', entry[i] ? '•' : ''));
  }
  function pressDigit(d) {
    if (mode !== 'pad' || entry.length >= 4) return;
    entry += d;
    drawDigits();
    if (entry.length < 4) return;
    if (entry === CODE) {
      unlocked = true;
      shade.remove(); shade = null;
      openPanel();
    } else {
      entry = '';
      msgEl.textContent = 'Wrong code.';
      msgEl.className = 'dv-msg dv-bad';
      padEl.classList.remove('dv-shake'); void padEl.offsetWidth; padEl.classList.add('dv-shake');
      setTimeout(drawDigits, 250);
    }
  }

  // ---------- panel ----------
  function say(text, bad = false) {
    if (!msgEl) return;
    msgEl.textContent = text;
    msgEl.className = bad ? 'dv-msg dv-bad' : 'dv-msg';
  }
  function section(body, title) {
    const s = h('div', 'dv-sec');
    s.append(h('h3', '', title));
    body.append(s);
    return s;
  }
  function row(parent) { const r = h('div', 'dv-row'); parent.append(r); return r; }

  function openPanel() {
    mode = 'panel';
    freeze(true);
    makeShade();
    shade.style.background = 'rgba(4,3,8,0.25)';
    shade.style.justifyContent = 'flex-end';
    refreshers = [];
    const panel = h('div', 'dv-box dv-panel');
    const top = h('div', 'dv-top');
    top.append(h('p', 'dv-h', 'DEV PANEL'), btn('Close ✕', close));
    statusEl = h('div', 'dv-status');
    msgEl = h('div', 'dv-msg');
    const body = h('div', 'dv-body');
    panel.append(top, statusEl, body);
    shade.append(panel);

    // gold
    const gold = section(body, 'Gold');
    const g1 = row(gold);
    for (const n of [100, 1000, 10000]) g1.append(btn(`+${fmt(n)}`, () => { dev.addGold(n); say(`+${fmt(n)} gold`); }));
    g1.append(btn('−1,000', () => { dev.addGold(-1000); say('−1,000 gold'); }));
    const g2 = row(gold);
    const amt = h('input', 'dv-in');
    amt.type = 'number'; amt.min = '0'; amt.placeholder = 'amount';
    g2.append(amt, btn('Set gold', () => { const n = Number(amt.value); if (!Number.isFinite(n) || amt.value === '') return say('Type an amount first.', true); dev.setGold(n); say(`Gold set to ${fmt(n)}.`); }),
      btn('Zero', () => { dev.setGold(0); say('Gold set to 0.'); }));

    // weapons
    const wpn = section(body, 'Weapons (give + equip)');
    const wr = row(wpn);
    for (const id of [...WEAPON_ORDER, ...DEV_WEAPONS]) {
      const b = btn(WEAPONS[id].name, () => { dev.giveWeapon(id); say(`${WEAPONS[id].name} equipped.`); });
      wr.append(b);
      refreshers.push((i) => b.classList.toggle('dv-on', i.weapon === id));
    }

    // floors
    const fl = section(body, 'Go to floor (this pyramid)');
    const fr = row(fl);
    for (let i = 0; i < FLOORS; i++) {
      const b = btn(roman(i + 1), () => { dev.gotoFloor(i); say(`Floor ${roman(i + 1)}.`); });
      fr.append(b);
      refreshers.push((info) => { b.classList.toggle('dv-on', info.inRun && info.floor === i); b.textContent = roman(i + 1) + ((info.dark || []).includes(i) ? ' (dark)' : ''); });
    }
    fl.append(h('div', 'dv-sub', 'Two floors in each pyramid are dark: no braziers, torches or oil.'));

    // pyramids
    const py = section(body, 'Pyramid');
    const pr = row(py);
    pr.append(btn('◀ Previous', () => { const i = dev.info(); if (i.pyramid <= 1) return say('Already at Pyramid I.', true); dev.setPyramid(i.pyramid - 1); say(`Pyramid ${roman(i.pyramid - 1)}.`); }),
      btn('Next ▶', () => { const i = dev.info(); dev.setPyramid(i.pyramid + 1); say(`Pyramid ${roman(i.pyramid + 1)}.`); }));
    const pr2 = row(py);
    dev.pharaohs().forEach((ph, k) => {
      const b = btn(`${roman(k + 1)} ${ph.name}`, () => { dev.setPyramid(k + 1); say(`Pyramid ${roman(k + 1)}: tomb of ${ph.name}.`); });
      pr2.append(b);
      refreshers.push((info) => b.classList.toggle('dv-on', info.inRun && info.pyramid === k + 1));
    });

    // enemies
    const en = section(body, 'Spawn enemies (next to you)');
    const er = row(en);
    const spawnBtn = (label, type, element) => btn(label, () => { dev.spawn(type, element); say(`${label} spawned.`); });
    er.append(spawnBtn('Mummy', 'mummy'), spawnBtn('Bat', 'bat'), spawnBtn('Scarab', 'scarab'), spawnBtn('Cobra', 'cobra'), spawnBtn('Dog statue', 'dog'), spawnBtn('Cat statue', 'cat'));
    const er2 = row(en);
    for (const el of ['fire', 'water', 'sand', 'storm']) er2.append(spawnBtn(`${el[0].toUpperCase()}${el.slice(1)} spirit`, 'spirit', el));

    // pharaohs
    const ph = section(body, 'Spawn Pharaohs & Sphinxes (awake, as many as you like)');
    const phr = row(ph);
    for (const p of dev.pharaohs()) phr.append(btn(p.name, () => { dev.spawnPharaoh(p.key); say(`${p.name}, ${p.epithet}, awakens.`); }));
    ph.append(h('div', 'dv-sub', 'Each click adds another. Beating the last Pharaoh standing ends the pyramid, as in the real fight.'));
    const sxr = row(ph);
    sxr.append(btn('Great Sphinx', () => { dev.spawnSphinx(); say('A Great Sphinx rises.'); }),
      btn('Defeat all Sphinxes', () => { const n = dev.defeatSphinx(); say(n ? `${n} Sphinx${n > 1 ? 'es crumble' : ' crumbles'}.` : 'No Sphinx here.'); }));

    // torch
    const tc = section(body, 'Torch (light meter)');
    const tr = row(tc);
    for (const pct of [0, 10, 25, 50, 100]) tr.append(btn(`${pct}%`, () => { if (!dev.setOil(pct)) return say('Start a run first.', true); say(`Torch set to ${pct}%.`); }));
    const tr2 = row(tc);
    const oilIn = h('input', 'dv-in');
    oilIn.type = 'number'; oilIn.min = '0'; oilIn.max = '100'; oilIn.placeholder = '0-100 %';
    const inf = btn('Infinite light', () => { const on = dev.toggleInfiniteLight(); say(on ? 'Infinite light on: the torch never burns down.' : 'Infinite light off.'); });
    refreshers.push((i) => inf.classList.toggle('dv-on', i.infiniteLight));
    tr2.append(oilIn, btn('Set torch', () => {
      const n = Number(oilIn.value);
      if (oilIn.value === '' || !Number.isFinite(n)) return say('Type a percentage first.', true);
      if (!dev.setOil(n)) return say('Start a run first.', true);
      say(`Torch set to ${Math.max(0, Math.min(100, n))}%.`);
    }), inf);
    const tr3 = row(tc);
    const darkBtn = btn('Make this floor dark', () => {
      const want = !dev.info().floorDark;
      if (!dev.setFloorDark(want)) return say('Start a run first.', true);
      say(want ? 'This floor is now dark.' : 'This floor is lit again.');
    });
    refreshers.push((i) => { darkBtn.textContent = i.floorDark ? 'Make this floor lit' : 'Make this floor dark'; darkBtn.classList.toggle('dv-on', i.floorDark); });
    tr3.append(darkBtn);
    tc.append(h('div', 'dv-sub', 'Switching reloads the floor (enemies and pickups reset); you stay where you are.'));

    // blessings
    const bl = section(body, 'Blessings');
    for (const b of dev.blessings()) {
      const r = row(bl);
      const name = h('span', '', b.name);
      name.style.minWidth = '118px';
      const val = h('b', '', '0');
      val.style.minWidth = '34px'; val.style.textAlign = 'center'; val.style.color = '#ffe39a';
      r.append(name,
        btn('−', () => { const n = (dev.info().bless[b.key] || 0) - 1; if (!dev.setBlessing(b.key, n)) return say('Start a run first.', true); say(`${b.name}: ${Math.max(0, n)}.`); }),
        val,
        btn('+', () => { const n = (dev.info().bless[b.key] || 0) + 1; if (!dev.setBlessing(b.key, n)) return say('Start a run first.', true); say(`${b.name}: ${Math.min(b.max, n)}.`); }));
      refreshers.push((i) => { val.textContent = `${i.bless[b.key] || 0}/${b.max}`; });
    }
    const blr = row(bl);
    blr.append(btn('All blessings (max)', () => { dev.maxBlessings(); say('Every blessing at its highest level.'); }),
      btn('Remove all', () => { dev.clearBlessings(); say('All blessings removed.'); }));

    // player & world
    const pl = section(body, 'Player & world');
    const plr = row(pl);
    const god = btn('God mode', () => { const on = dev.toggleGod(); say(on ? 'God mode on: nothing can hurt you.' : 'God mode off.'); });
    refreshers.push((i) => god.classList.toggle('dv-on', i.god));
    const noclip = btn('Noclip', () => { const on = dev.toggleNoclip(); say(on ? 'Noclip on: walk through walls.' : 'Noclip off.'); });
    refreshers.push((i) => noclip.classList.toggle('dv-on', i.noclip));
    plr.append(god, noclip,btn('Full heal', () => { dev.heal(); say('Health, oil and stamina refilled.'); }),
      btn('Give key', () => { dev.giveKey(); say('Key given.'); }), btn('Reveal map', () => { dev.revealMap(); say('Map revealed.'); }));
    const plr2 = row(pl);
    plr2.append(btn('Kill all enemies', () => say(`${dev.killAll()} enemies destroyed.`)),
      btn('Defeat all Pharaohs', () => { const n = dev.defeatPharaoh(); say(n ? `${n} Pharaoh${n > 1 ? 's fall' : ' falls'}.` : 'No Pharaoh here.'); }));

    body.append(msgEl);
    refresh();
  }

  function refresh() {
    if (mode !== 'panel' || !statusEl) return;
    const i = dev.info();
    statusEl.innerHTML = '';
    const line = (label, value) => { const d = h('div'); d.append(document.createTextNode(label + ' '), h('b', '', value)); statusEl.append(d); };
    line('Screen:', i.inRun ? 'in a run' : i.screen);
    line('Pyramid:', `${roman(i.pyramid)} · tomb of ${i.ruler}`);
    line('Floor:', i.inRun ? `${roman(i.floor + 1)} / ${roman(FLOORS)}` : '—');
    line('Gold:', fmt(i.gold));
    line('Weapon:', WEAPONS[i.weapon]?.name || i.weapon || '—');
    if (i.inRun) {
      line('Torch:', `${Math.round((i.oil / (i.maxOil || 1)) * 100)}%${i.infiniteLight ? ' (infinite)' : ''}${i.floorDark ? ' · dark floor' : ''}`);
      if (i.pharaohCount || i.sphinxCount) line('Bosses:', `${i.pharaohCount} Pharaoh${i.pharaohCount === 1 ? '' : 's'}, ${i.sphinxCount} Sphinx${i.sphinxCount === 1 ? '' : 'es'}`);
    }
    for (const r of refreshers) r(i);
  }

  return { update() {}, isOpen: () => !!mode };
}
