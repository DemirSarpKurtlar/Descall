/**
 * Yakın arkadaşlar listesi (close-friends draft A "Instagram gibi", docs/design/close-friends/),
 * pure client rules. Mirror of backend/lib/closeFriends/model.js (same MAX_SIZE and audiences;
 * model.selftest.mjs checks the parity). No React, no DOM.
 */

export const MAX_SIZE = 50;
export const AUDIENCES = Object.freeze(["all", "close"]);
/** List window tabs ("Listen · 9" / "Öneriler" / "Tümü · 48"). */
export const TABS = Object.freeze(["list", "suggest", "all"]);
/** Composer: the last audience is remembered on this device ("Son seçimin hatırlanır."). */
export const AUDIENCE_KEY = "descall:storyAudience";
/** Composer audience card: at most this many faces in the stack. */
export const STACK_SIZE = 4;

const lower = (v) => String(v == null ? "" : v).toLowerCase();

export function normalizeAudience(v) {
  return v === "close" ? "close" : "all";
}

/** Stored audience -> "all" | "close"; "close" only when the list can be used right now. */
export function rememberedAudience(raw, { ready = false, count = 0 } = {}) {
  return normalizeAudience(raw) === "close" && ready && count > 0 ? "close" : "all";
}

/**
 * Toggle one id in a draft list. Adding past `max` is refused (code "full"), the list never
 * holds the same id twice. -> { ids, ok, code? }
 */
export function toggleId(ids, id, { max = MAX_SIZE } = {}) {
  const key = lower(id);
  const list = (ids || []).map(lower);
  if (!key) return { ids: list, ok: false, code: "bad" };
  if (list.includes(key)) return { ids: list.filter((x) => x !== key), ok: true, on: false };
  if (list.length >= max) return { ids: list, ok: false, code: "full" };
  return { ids: [...list, key], ok: true, on: true };
}

/** Same members, order ignored. */
export function sameIds(a, b) {
  const x = new Set((a || []).map(lower));
  const y = new Set((b || []).map(lower));
  if (x.size !== y.size) return false;
  for (const id of x) if (!y.has(id)) return false;
  return true;
}

/** Turkish-insensitive fold for the "Arkadaşlarında ara" field (i / ı / İ / I, accents). */
export function fold(s) {
  return String(s || "")
    .replace(/[İIı]/g, "i")
    .toLocaleLowerCase("tr")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/ş/g, "s")
    .replace(/ğ/g, "g")
    .replace(/ç/g, "c")
    .replace(/ö/g, "o")
    .replace(/ü/g, "u")
    .trim();
}

export function matches(person, query) {
  const q = fold(query);
  if (!q) return true;
  return fold(person?.displayName).includes(q) || fold(person?.username).includes(q);
}

/**
 * What the list window shows for a tab: sections of people.
 *   list    -> [LİSTEN (draft order)] + [ÖNERİLER · EN ÇOK YAZIŞTIKLARIN] (draft screen 3)
 *   suggest -> [ÖNERİLER]
 *   all     -> [TÜM ARKADAŞLARIN] (name order, checks show who is on)
 * `draft` = the ids being edited (checks follow it, not the stored list).
 * -> [{ key, people: [{ ...person, on }] }] (empty sections dropped)
 */
export function sectionsFor(tab, { friends = [], suggestions = [], draft = [], query = "", listOrder = [] } = {}) {
  const on = new Set((draft || []).map(lower));
  const byId = new Map(friends.map((p) => [lower(p.id), p]));
  const mark = (p) => ({ ...p, on: on.has(lower(p.id)) });
  const keep = (p) => p && matches(p, query);
  const order = [...(listOrder || []).map(lower).filter((id) => on.has(id)), ...[...on].filter((id) => !(listOrder || []).map(lower).includes(id))];
  const listPeople = order.map((id) => byId.get(id)).filter(keep).map(mark);
  const sugg = suggestions.filter((s) => !on.has(lower(s.id))).map((s) => ({ ...(byId.get(lower(s.id)) || s), messages: s.messages })).filter(keep).map(mark);
  const out = [];
  if (tab === "all") {
    out.push({ key: "all", people: friends.filter(keep).map(mark) });
  } else if (tab === "suggest") {
    out.push({ key: "suggest", people: sugg });
  } else {
    out.push({ key: "list", people: listPeople });
    out.push({ key: "suggest", people: sugg });
  }
  return out.filter((s) => s.people.length);
}

/** The person can be on my list (a friend, the list is usable). */
export function canList(state, userId) {
  if (!state?.ready || userId == null) return false;
  return (state.friendIds || []).some((id) => lower(id) === lower(userId));
}

export function isOnList(state, userId) {
  if (!state?.ready || userId == null) return false;
  return (state.ids || []).some((id) => lower(id) === lower(userId));
}

/** Story upload meta with the chosen audience ("all" sends nothing new). */
export function withAudience(meta, audience) {
  if (!meta) return meta;
  if (normalizeAudience(audience) !== "close") {
    const { audience: _drop, ...rest } = meta;
    return rest;
  }
  return { ...meta, audience: "close" };
}
