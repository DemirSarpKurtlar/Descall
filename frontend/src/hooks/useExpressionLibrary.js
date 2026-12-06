/**
 * Picker data shared by every composer and reaction sheet (draft C extras 3 and 5):
 *   - favourites: pinned emoji / starred stickers (GET|PUT /api/servers/expressions/favorites),
 *     loaded once per session, toggled optimistically;
 *   - mine: emoji / stickers of the account's other servers with `plus`
 *     (GET /api/servers/expressions/mine), cached for a minute.
 * Before the 20261206i migration favourites read `ready: false` and the star stays hidden.
 */
import { useEffect, useSyncExternalStore } from "react";
import { getExpressionFavorites, getMyServerExpressions, setExpressionFavorite } from "../api/servers";
import { isServerExpressionsLoaded, registerServerExpressions } from "../lib/serverEmojis";

const MINE_TTL_MS = 60_000;
const listeners = new Set();
let state = { favorites: [], favoritesReady: false, favoritesLoaded: false, mine: [], plus: false, mineAt: 0 };
let favInflight = null;
let mineInflight = null;

function set(patch) {
  state = { ...state, ...patch };
  for (const fn of listeners) {
    try { fn(); } catch { /* ignore */ }
  }
}

function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function snapshot() {
  return state;
}

export function loadFavorites({ force = false } = {}) {
  if (state.favoritesLoaded && !force) return Promise.resolve(state.favorites);
  if (favInflight) return favInflight;
  favInflight = getExpressionFavorites()
    .then((r) => {
      set({ favorites: Array.isArray(r?.items) ? r.items.map((i) => ({ kind: i.kind, id: String(i.id).toLowerCase(), serverId: i.serverId || null })) : [], favoritesReady: r?.ready !== false, favoritesLoaded: true });
      return state.favorites;
    })
    .catch(() => {
      set({ favoritesLoaded: true });
      return state.favorites;
    })
    .finally(() => { favInflight = null; });
  return favInflight;
}

export function loadMine({ force = false } = {}) {
  if (!force && state.mineAt && Date.now() - state.mineAt < MINE_TTL_MS) return Promise.resolve(state.mine);
  if (mineInflight) return mineInflight;
  mineInflight = getMyServerExpressions()
    .then((r) => {
      const mine = Array.isArray(r?.servers) ? r.servers : [];
      // Messages of those servers (Descall+ tokens elsewhere) then draw from the known URL.
      for (const srv of mine) {
        if (!isServerExpressionsLoaded(srv.id, "emoji")) registerServerExpressions(srv.id, "emoji", srv.emojis || []);
        if (!isServerExpressionsLoaded(srv.id, "sticker")) registerServerExpressions(srv.id, "sticker", srv.stickers || []);
      }
      set({ mine, plus: Boolean(r?.plus), mineAt: Date.now() });
      return state.mine;
    })
    .catch(() => {
      set({ mineAt: Date.now() });
      return state.mine;
    })
    .finally(() => { mineInflight = null; });
  return mineInflight;
}

/** Star / unstar. Resolves { ok } or { ok: false, code } and rolls back on failure. */
export async function toggleFavorite(kind, id, on) {
  const key = String(id || "").toLowerCase();
  const prev = state.favorites;
  const next = on
    ? (prev.some((f) => f.kind === kind && f.id === key) ? prev : [...prev, { kind, id: key }])
    : prev.filter((f) => !(f.kind === kind && f.id === key));
  set({ favorites: next });
  try {
    await setExpressionFavorite(kind, key, on);
    return { ok: true };
  } catch (err) {
    set({ favorites: prev });
    return { ok: false, code: err?.code || err?.body?.code || null };
  }
}

/** { favorites, favoritesReady, mine, plus }; loads on first use while `enabled`. */
export function useExpressionLibrary(enabled = true) {
  const s = useSyncExternalStore(subscribe, snapshot, snapshot);
  useEffect(() => {
    if (!enabled) return;
    void loadFavorites();
    void loadMine();
  }, [enabled]);
  return s;
}

/** Tests only. */
export function __resetExpressionLibrary() {
  state = { favorites: [], favoritesReady: false, favoritesLoaded: false, mine: [], plus: false, mineAt: 0 };
}
