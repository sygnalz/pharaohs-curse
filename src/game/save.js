// Persistent progress, kept in the browser's localStorage: the gold wallet,
// owned and equipped weapons, the one-run items bought for the next run, and
// a few records. Falls back to an in-memory save where storage is missing
// (Node self-tests, private browsing that blocks storage).

const KEY = 'pharaohs-curse.save.v1';

export function defaultSave() {
  return {
    v: 1,
    gold: 0,
    owned: ['khopesh'],
    equipped: 'khopesh',
    // bought in the shop, applied (and cleared) when the next run starts
    loadout: { bless: {}, jars: 0, oil: false, map: false, rebirth: false },
    best: { score: 0, pyramid: 0, wins: 0 },
  };
}

function storage() {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
}

export function loadSave() {
  const d = defaultSave();
  const st = storage();
  if (!st) return d;
  try {
    const raw = st.getItem(KEY);
    if (!raw) return d;
    const s = JSON.parse(raw);
    // merge onto defaults so older saves pick up new fields
    return {
      ...d, ...s,
      gold: Math.max(0, Math.floor(Number(s.gold) || 0)),
      owned: Array.isArray(s.owned) && s.owned.length ? s.owned : d.owned,
      loadout: { ...d.loadout, ...(s.loadout || {}), bless: { ...(s.loadout && s.loadout.bless) } },
      best: { ...d.best, ...(s.best || {}) },
    };
  } catch {
    return d;
  }
}

export function writeSave(save) {
  const st = storage();
  if (!st) return false;
  try { st.setItem(KEY, JSON.stringify(save)); return true; } catch { return false; }
}
