/**
 * Badges you can still earn, for your own vault (owner pick 18 Dec 2026, drafts
 * /mnt/project-files/descall-report/rozetler/ "nerede görünür" 3): the switched-on automatic badges
 * of the new set (art flag `auto`) that you do not own yet, with "18/25" progress from
 * GET /api/special-badges/me/progress. Hidden ones (gecekusu, gizligecit) are only "???".
 */
import { useEffect, useSyncExternalStore } from "react";
import { getEnabledAutoBadges, getSpecialBadgeProgress } from "../api/specialBadges";
import { AUTO_IDS, HIDDEN_IDS } from "../components/badges/specialBadgeArt.jsx";

const TTL = 60_000;
let state = { enabled: [], progress: {}, at: 0, promise: null };
const listeners = new Set();
const emit = () => { for (const fn of listeners) fn(); };
const subscribe = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
const snapshot = () => state;

/** Pure: [{ id, locked: true, hidden, progress: { have, need } | null }] in catalog order. */
export function lockedBadges({ enabled = [], progress = {} } = {}, owned = []) {
  const on = new Set(enabled);
  const have = new Set((owned || []).map((b) => b?.id));
  const out = [];
  for (const id of AUTO_IDS) {
    if (!on.has(id) || have.has(id)) continue;
    const hidden = HIDDEN_IDS.includes(id);
    const p = !hidden && progress && progress[id] ? progress[id] : null;
    const ok = p && Number.isFinite(Number(p.have)) && Number(p.need) > 0;
    out.push({ id, locked: true, hidden, progress: ok ? { have: Math.max(0, Math.min(Number(p.need), Math.floor(Number(p.have)))), need: Math.floor(Number(p.need)) } : null });
  }
  return out;
}

/** Load (or refresh) the switched-on rules and my progress. Errors read as "nothing to earn". */
export function loadLocked({ fresh = false } = {}) {
  if (!fresh && state.at && Date.now() - state.at < TTL) return Promise.resolve(state);
  if (state.promise) return state.promise;
  const promise = Promise.all([
    getEnabledAutoBadges().catch(() => ({ enabled: [] })),
    getSpecialBadgeProgress().catch(() => ({ progress: {} })),
  ]).then(([a, p]) => {
    state = {
      enabled: Array.isArray(a?.enabled) ? a.enabled.map(String) : [],
      progress: p?.progress && typeof p.progress === "object" ? p.progress : {},
      at: Date.now(),
      promise: null,
    };
    emit();
    return state;
  });
  state = { ...state, promise };
  return promise;
}

/** Hook: { enabled, progress } for my vault; pass null when it is not my vault. */
export function useLockedBadges(meId) {
  const s = useSyncExternalStore(subscribe, snapshot, snapshot);
  useEffect(() => {
    if (meId) loadLocked().catch(() => {});
  }, [meId]);
  return meId ? s : { enabled: [], progress: {} };
}

/** Test hook. */
export function __resetLocked() {
  state = { enabled: [], progress: {}, at: 0, promise: null };
  emit();
}
