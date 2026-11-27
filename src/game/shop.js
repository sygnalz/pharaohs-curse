// Shop rules: what's for sale, prices, limits, buying and equipping. Pure
// functions over the save object (see save.js) so the menu UI stays dumb and
// the rules are easy to test.

import { WEAPONS, WEAPON_ORDER, BLESSINGS, SHOP, PLAYER } from './tuning.js';

const BLESS_ORDER = Object.keys(BLESSINGS);

export const SUPPLIES = {
  jar: { name: 'Canopic Jar', desc: 'Start the run with an extra heal jar.', price: () => SHOP.jar },
  oil: { name: 'Lamp Oil', desc: 'Your torch holds 50% more oil this run.', price: () => SHOP.oil },
  map: { name: 'Map Scroll', desc: "Reveals floor 1's whole map.", price: () => SHOP.map },
  rebirth: { name: 'Ankh of Rebirth', desc: 'Revive once at half health instead of dying.', price: () => SHOP.rebirth },
};

const blessCount = (save) => Object.values(save.loadout.bless).reduce((a, b) => a + b, 0);

/**
 * Everything on the shelves, grouped by tab. Each item:
 * { id, tab, name, desc, price, state: 'buy'|'owned'|'equipped'|'ready'|'max', have, canAfford, color? }
 */
export function catalog(save) {
  const out = { weapons: [], blessings: [], supplies: [] };
  for (const id of WEAPON_ORDER) {
    const w = WEAPONS[id];
    const owned = save.owned.includes(id);
    out.weapons.push({
      id: `weapon:${id}`, tab: 'weapons', name: w.name, desc: w.desc, price: w.price,
      state: save.equipped === id ? 'equipped' : owned ? 'owned' : 'buy',
      canAfford: save.gold >= w.price,
    });
  }
  const full = blessCount(save) >= SHOP.maxBlessings;
  for (const k of BLESS_ORDER) {
    const b = BLESSINGS[k], have = save.loadout.bless[k] || 0;
    out.blessings.push({
      id: `bless:${k}`, tab: 'blessings', name: b.name, desc: b.desc, price: SHOP.blessing, have,
      color: b.color, state: full || have >= b.max ? 'max' : 'buy', canAfford: save.gold >= SHOP.blessing,
    });
  }
  for (const [k, it] of Object.entries(SUPPLIES)) {
    const lo = save.loadout;
    const have = k === 'jar' ? lo.jars : lo[k] ? 1 : 0;
    const max = k === 'jar' ? PLAYER.maxJars : 1;
    out.supplies.push({
      id: `supply:${k}`, tab: 'supplies', name: it.name, desc: it.desc, price: it.price(), have,
      state: have >= max ? 'max' : 'buy', canAfford: save.gold >= it.price(),
    });
  }
  return out;
}

/** Buy (or, for an owned weapon, equip) an item. Returns { ok, msg }. */
export function buy(save, id) {
  const [kind, key] = String(id).split(':');
  if (kind === 'weapon') {
    const w = WEAPONS[key];
    if (!w) return { ok: false, msg: 'Unknown weapon.' };
    if (save.owned.includes(key)) {
      save.equipped = key;
      return { ok: true, msg: `${w.name} equipped.` };
    }
    if (save.gold < w.price) return { ok: false, msg: 'Not enough gold.' };
    save.gold -= w.price;
    save.owned.push(key);
    save.equipped = key;
    return { ok: true, msg: `${w.name} bought and equipped!` };
  }
  if (kind === 'bless') {
    const b = BLESSINGS[key];
    if (!b) return { ok: false, msg: 'Unknown blessing.' };
    if (blessCount(save) >= SHOP.maxBlessings) return { ok: false, msg: `You can take ${SHOP.maxBlessings} blessings into a run.` };
    if ((save.loadout.bless[key] || 0) >= b.max) return { ok: false, msg: 'That blessing is at its limit.' };
    if (save.gold < SHOP.blessing) return { ok: false, msg: 'Not enough gold.' };
    save.gold -= SHOP.blessing;
    save.loadout.bless[key] = (save.loadout.bless[key] || 0) + 1;
    return { ok: true, msg: `${b.name} will bless your next run.` };
  }
  if (kind === 'supply') {
    const it = SUPPLIES[key];
    if (!it) return { ok: false, msg: 'Unknown item.' };
    const lo = save.loadout;
    if (key === 'jar' ? lo.jars >= PLAYER.maxJars : lo[key]) return { ok: false, msg: 'You already have that for the next run.' };
    const price = it.price();
    if (save.gold < price) return { ok: false, msg: 'Not enough gold.' };
    save.gold -= price;
    if (key === 'jar') lo.jars++;
    else lo[key] = true;
    return { ok: true, msg: `${it.name} packed for your next run.` };
  }
  return { ok: false, msg: 'Unknown item.' };
}

/** Is anything packed for the next run? (shown on the title screen) */
export function loadoutSummary(save) {
  const lo = save.loadout, parts = [];
  for (const [k, n] of Object.entries(lo.bless)) if (n) parts.push(`${BLESSINGS[k].name.replace('Blessing of ', '')}${n > 1 ? ' ×' + n : ''}`);
  if (lo.jars) parts.push(`${lo.jars} jar${lo.jars > 1 ? 's' : ''}`);
  if (lo.oil) parts.push('lamp oil');
  if (lo.map) parts.push('map scroll');
  if (lo.rebirth) parts.push('Ankh of Rebirth');
  return parts;
}
