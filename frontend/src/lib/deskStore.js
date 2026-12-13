/**
 * Full-page desktop Store of the new desktop navigation (owner pick draft A "Vitrin rafları",
 * docs/design/desk-store/draft-a.*). Pure rules; the page is components/store/DeskStorePage.jsx.
 *
 * Owner rule (Dec 2026): the store shows ONLY what is on sale right now, never the whole
 * catalog. "Right now" is exactly what Market 2.0 (shop2) sells at this moment:
 *   1. today's personal storefront cards (GET /api/shop2/storefront, 4 cards, new at 00:00
 *      Istanbul = `resetsAt`),
 *   2. the pieces of this period's rotation sets (GET /api/shop2/sets + /sets/:key, 2 sets
 *      every 21 days, `rotation.endsAt`),
 *   3. the night market cards the user turned over while a night is open (GET /night-market).
 * Countries and other direct-sale rows of the classic catalog have no rotation and are never
 * listed here (they stay in Ayarlar > Mağaza). Owned items outside the offer are reached through
 * Envanter (the Market 2.0 inventory), never through the store.
 */

/** Categories the store never shows (removed by the owner, or never sold by Market 2.0). */
// Market 2.0 sells avatar frames and profile badges again (owner, Nov 2026), so they are listed:
// today's storefront can be four badges. Hidden = categories Market 2.0 never sells.
export const STORE_HIDDEN_CATEGORIES = Object.freeze(["profile_background", "profile_title", "sound_pack", "countries"]);

/** Shelf order (categories missing from the current offer get no shelf). */
export const STORE_CATEGORY_ORDER = Object.freeze([
  "banner",
  "avatar_effect",
  "profile_color",
  "profile_badge",
  "theme",
  "avatar_frame",
  "profile_aura",
  "chat_bubble",
  "name_effect",
  "presence_flare",
  "typing_flare",
  "reaction_burst",
  "call_overlay",
  "voice_tile",
  "join_sound",
]);

/** Item field on the user object for an equipped category (same map as lib/shop2Logic.js). */
export const STORE_EQUIP_FIELD = Object.freeze({
  avatar_frame: "equippedAvatarFrame",
  banner: "equippedBanner",
  profile_color: "equippedProfileColor",
  profile_badge: "equippedBadge",
  avatar_effect: "equippedAvatarEffect",
  chat_bubble: "equippedChatBubble",
  voice_tile: "equippedVoiceTile",
  join_sound: "equippedJoinSound",
  name_effect: "equippedNameEffect",
  profile_aura: "equippedProfileAura",
  presence_flare: "equippedPresenceFlare",
  typing_flare: "equippedTypingFlare",
  reaction_burst: "equippedReactionBurst",
  call_overlay: "equippedCallOverlay",
  theme: "equippedTheme",
});

/** Cards per featured row and the featured filter segments. */
export const FEATURED_VISIBLE = 3;
export const FEATURED_FILTERS = Object.freeze(["all", "new", "sale"]);

const num = (v, d = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : d;
};
const arr = (v) => (Array.isArray(v) ? v : []);
const idOf = (item) => (item && item.id != null ? String(item.id) : "");

export function storeCategoryVisible(category) {
  return Boolean(category) && !STORE_HIDDEN_CATEGORIES.includes(category);
}

/** Lower-case, Turkish dotless i folded, accents removed: "Kış Işığı" ~ "kis isigi". */
export function foldStore(value) {
  return String(value ?? "")
    .replace(/[İIı]/g, "i")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

/** True when the user wears this item (the equipped object on the user carries its id). */
export function isEquipped(me, item) {
  const field = STORE_EQUIP_FIELD[item?.category];
  if (!field || !me) return false;
  const worn = me[field];
  const wornId = worn && typeof worn === "object" ? worn.id : worn;
  return wornId != null && String(wornId) === idOf(item);
}

/** What is worn in that category now (object or null). */
export function wornIn(me, category) {
  const field = STORE_EQUIP_FIELD[category];
  const worn = field && me ? me[field] : null;
  return worn && typeof worn === "object" && worn.id != null ? worn : null;
}

/** Price you pay vs the list price: { price, base, off, pct } (pct is a whole percent). */
export function priceParts(price, base) {
  const p = Math.max(0, Math.round(num(price)));
  const b = Math.max(p, Math.round(num(base, p)));
  const off = b - p;
  return { price: p, base: b, off, pct: b > 0 && off > 0 ? Math.round((off / b) * 100) : 0 };
}

/** Balance after paying `total`: { before, after, enough, short }. Unknown balance = null fields. */
export function balanceAfter(balance, total) {
  if (balance == null || !Number.isFinite(Number(balance))) return { before: null, after: null, enough: true, short: 0 };
  const before = Math.round(Number(balance));
  const t = Math.max(0, Math.round(num(total)));
  const after = before - t;
  return { before, after, enough: after >= 0, short: after < 0 ? -after : 0 };
}

/**
 * One offer entry. source: "storefront" | "set" | "night". Same item from several sources =
 * one entry at the lowest price (storefront wins a tie: its card is the one /items/:id/buy
 * prices from today's storefront).
 */
function entry({ item, source, price, base, owned, me, isNew = false, endsAt = null, setKey = null, setName = null, slot = null, cardIndex = null }) {
  const pp = priceParts(price, base);
  return {
    key: `${source}:${idOf(item)}`,
    id: idOf(item),
    item,
    category: item.category,
    source,
    price: pp.price,
    base: pp.base,
    off: pp.off,
    discountPct: pp.pct,
    owned: Boolean(owned),
    equipped: Boolean(owned) && isEquipped(me, item),
    isNew: Boolean(isNew),
    endsAt: endsAt == null ? null : num(endsAt, null),
    setKey: setKey || item.set_key || null,
    setName,
    slot,
    cardIndex,
  };
}

const SOURCE_RANK = { storefront: 0, night: 1, set: 2 };

/**
 * The current offer from normalized Market 2.0 data:
 *   storefront  normalizeStorefront(...)            sets  normalizeSetSummary(...)[] (this period)
 *   setDetails  { key: normalizeSet(...) }          night normalizeNightMarket(...)
 *   rotation    normalizeRotation(...)              me    the signed-in user (equipped fields)
 * Returns entries (one per item id), hidden categories dropped.
 */
export function buildOffer({ storefront = null, sets = [], setDetails = {}, night = null, rotation = null, me = null } = {}) {
  const byId = new Map();
  const put = (e) => {
    if (!e.id || !storeCategoryVisible(e.category)) return;
    const prev = byId.get(e.id);
    if (!prev) {
      byId.set(e.id, e);
      return;
    }
    // Owned anywhere = owned. Keep the cheaper offer (storefront on a tie).
    const owned = prev.owned || e.owned;
    const better = e.price < prev.price || (e.price === prev.price && SOURCE_RANK[e.source] < SOURCE_RANK[prev.source]);
    const keep = better ? e : prev;
    byId.set(e.id, { ...keep, owned, equipped: owned && isEquipped(me, keep.item), isNew: prev.isNew || e.isNew, setName: keep.setName || prev.setName });
  };

  for (const s of arr(storefront?.slots)) {
    if (!s?.item || s.available === false) continue;
    put(entry({
      item: s.item,
      source: "storefront",
      price: s.price,
      base: s.basePrice,
      owned: s.owned,
      me,
      isNew: arr(s.badges).includes("new_item"),
      endsAt: storefront?.resetsAt ?? null,
      slot: s.index,
    }));
  }

  const rotationEnd = rotation?.endsAt ?? null;
  for (const summary of arr(sets)) {
    if (!summary || summary.inRotation === false || summary.onSale === false) continue;
    const detail = setDetails?.[summary.key];
    if (!detail) continue;
    const ends = detail.endsAt ?? summary.endsAt ?? rotationEnd;
    for (const p of arr(detail.pieces)) {
      if (!p?.item) continue;
      put(entry({
        item: p.item,
        source: "set",
        price: p.priceNow != null ? p.priceNow : p.item.price_descoin,
        base: p.item.price_descoin,
        owned: p.owned,
        me,
        endsAt: ends,
        setKey: summary.key,
        setName: summary.name,
      }));
    }
  }

  if (night?.open) {
    for (const c of arr(night.cards)) {
      if (!c?.flipped || !c.item) continue;
      put(entry({
        item: c.item,
        source: "night",
        price: c.price,
        base: c.basePrice,
        owned: c.bought,
        me,
        endsAt: night.closesAt ?? null,
        cardIndex: c.index,
      }));
    }
  }

  return [...byId.values()];
}

/** Category ids present in the offer, in shelf order. */
export function offerCategories(offer) {
  const have = new Set(arr(offer).map((e) => e.category));
  const known = STORE_CATEGORY_ORDER.filter((c) => have.has(c));
  const extra = [...have].filter((c) => !STORE_CATEGORY_ORDER.includes(c) && storeCategoryVisible(c)).sort();
  return [...known, ...extra];
}

/** Cards of one shelf: still to buy first (on sale first, then cheapest), owned last. */
export function sortShelf(entries) {
  return [...arr(entries)].sort((a, b) =>
    Number(a.owned) - Number(b.owned)
    || b.discountPct - a.discountPct
    || a.price - b.price
    || String(a.id).localeCompare(String(b.id)));
}

/** Shelves: [{ category, entries }] for every category of the offer. */
/**
 * Home page groups (owner, 13 Dec 2026: "mağazada ne varsa o gözüksün", no per-category shelves):
 * today's storefront cards in slot order, then each rotation set's pieces, then the turned
 * night market cards. Only groups that have entries.
 */
export function buildSourceGroups(offer, sets = []) {
  const list = arr(offer);
  const groups = [];
  const today = list.filter((e) => e.source === "storefront").sort((a, b) => (a.slot ?? 99) - (b.slot ?? 99));
  if (today.length) groups.push({ id: "today", kind: "today", entries: today });
  const keys = [];
  for (const s of arr(sets)) if (s?.key && !keys.includes(s.key)) keys.push(s.key);
  for (const e of list) if (e.source === "set" && e.setKey && !keys.includes(e.setKey)) keys.push(e.setKey);
  for (const key of keys) {
    const entries = sortShelf(list.filter((e) => e.source === "set" && e.setKey === key));
    if (entries.length) groups.push({ id: `set-${key}`, kind: "set", setKey: key, setName: entries[0].setName || key, entries });
  }
  const night = list.filter((e) => e.source === "night");
  if (night.length) groups.push({ id: "night", kind: "night", entries: night });
  return groups;
}

export function buildShelves(offer) {
  return offerCategories(offer).map((category) => ({ category, entries: sortShelf(arr(offer).filter((e) => e.category === category)) }));
}

/**
 * Why an entry is featured: "sale" (pays less than the list price), "new" (new to the shop),
 * "today" (today's storefront card), or null.
 */
export function featureReason(e) {
  if (!e || e.owned) return null;
  if (e.discountPct > 0) return "sale";
  if (e.isNew) return "new";
  if (e.source === "storefront") return "today";
  return null;
}

/** Öne çıkanlar for a filter ("all" | "new" | "sale"): sale (biggest first), new, today. */
export function buildFeatured(offer, filter = "all") {
  const rank = { sale: 0, new: 1, today: 2 };
  const list = arr(offer)
    .map((e) => ({ e, why: featureReason(e) }))
    .filter((x) => x.why && (filter === "all" || (filter === "new" ? x.e.isNew : x.e.discountPct > 0)));
  list.sort((a, b) =>
    rank[a.why] - rank[b.why]
    || b.e.discountPct - a.e.discountPct
    || (a.e.endsAt ?? Infinity) - (b.e.endsAt ?? Infinity)
    || String(a.e.id).localeCompare(String(b.e.id)));
  return list.map((x) => ({ ...x.e, why: x.why }));
}

/**
 * Hero slides: this period's sets (cover, prices, pieces, countdown). A set without a cover
 * still gets a slide (the page paints its palette).
 */
export function buildHero({ sets = [], setDetails = {}, rotation = null } = {}) {
  return arr(sets)
    .filter((s) => s && s.inRotation !== false && s.onSale !== false)
    .map((s) => {
      const d = setDetails?.[s.key] || null;
      const pieces = arr(d?.pieces).filter((p) => p?.item);
      const visiblePieces = pieces.filter((p) => storeCategoryVisible(p.item.category));
      const sum = num(d?.sum ?? s.sum, 0);
      const setPrice = num(d?.setPrice ?? s.setPrice, sum);
      const yourPrice = d?.yourPrice ?? s.yourPrice;
      const pay = yourPrice != null ? num(yourPrice, setPrice) : setPrice;
      const owned = pieces.filter((p) => p.owned).length;
      const cover = d?.cover || s.cover || null;
      return {
        key: s.key,
        name: s.name,
        // Sets carry no tagline today: the cover banner's own description stands in.
        tagline: d?.tagline ?? s.tagline ?? cover?.description ?? null,
        palette: arr(d?.palette).length ? d.palette : arr(s.palette),
        cover,
        pieceCount: pieces.length || num(s.pieceCount, 0),
        visiblePieces,
        ownedCount: owned,
        complete: pieces.length > 0 && owned === pieces.length,
        sum,
        setPrice,
        pay,
        rateClosed: Boolean(d?.setRateClosed ?? s.setRateClosed),
        discountPct: num(d?.discountPct ?? s.discountPct, 0),
        endsAt: d?.endsAt ?? s.endsAt ?? rotation?.endsAt ?? null,
        detailLoaded: Boolean(d),
      };
    });
}

/** Text a search matches: localized name, category label, set name. */
export function entryHaystack(e, { nameOf = (it) => it?.name, categoryOf = (c) => c, setNameOf = (n) => n } = {}) {
  return foldStore([nameOf(e.item), categoryOf(e.category), e.setName ? setNameOf(e.setName) : ""].filter(Boolean).join(" "));
}

/** Entries matching every word of the query (offer only). Empty query = []. */
export function searchOffer(offer, query, opts = {}) {
  const words = foldStore(query).split(" ").filter(Boolean);
  if (!words.length) return [];
  return sortShelf(arr(offer).filter((e) => {
    const hay = entryHaystack(e, opts);
    return words.every((w) => hay.includes(w));
  }));
}

/**
 * Suggestions after a search with no result: offer names that share a word start with the
 * query, else the first featured names (max 3, never the whole catalog).
 */
export function searchSuggestions(offer, query, { nameOf = (it) => it?.name, max = 3 } = {}) {
  const q = foldStore(query);
  const firstLetters = new Set(q.split(" ").filter(Boolean).map((w) => w.slice(0, 2)));
  const names = [];
  const seen = new Set();
  const add = (e) => {
    const n = String(nameOf(e.item) || "").trim();
    if (!n || seen.has(n)) return;
    seen.add(n);
    names.push(n);
  };
  for (const e of arr(offer)) {
    const parts = foldStore(nameOf(e.item)).split(" ");
    if (parts.some((p) => firstLetters.has(p.slice(0, 2)))) add(e);
    if (names.length >= max) return names;
  }
  for (const e of buildFeatured(offer)) {
    add(e);
    if (names.length >= max) break;
  }
  return names.slice(0, max);
}

/** Days / hours / minutes left until `endsAt` (ms); null when unknown or past. */
export function timeLeft(endsAt, now = Date.now()) {
  if (endsAt == null || !Number.isFinite(Number(endsAt))) return null;
  const ms = Number(endsAt) - now;
  if (ms <= 0) return null;
  const totalMin = Math.ceil(ms / 60000);
  const days = Math.floor(totalMin / 1440);
  const hours = Math.floor((totalMin % 1440) / 60);
  const minutes = totalMin % 60;
  return { days, hours, minutes, ms };
}

/** Next carousel index (wraps). */
export function heroStep(index, count, dir) {
  const n = Math.max(0, Math.floor(num(count)));
  if (!n) return 0;
  return (((Math.floor(num(index)) + (dir < 0 ? -1 : 1)) % n) + n) % n;
}

/** Arrow-key move inside a shelf: next index or null (Home / End jump to the ends). */
export function shelfKey(index, count, key) {
  const n = Math.max(0, Math.floor(num(count)));
  if (!n) return null;
  const i = Math.min(n - 1, Math.max(0, Math.floor(num(index))));
  if (key === "ArrowRight") return Math.min(n - 1, i + 1);
  if (key === "ArrowLeft") return Math.max(0, i - 1);
  if (key === "Home") return 0;
  if (key === "End") return n - 1;
  return null;
}

/**
 * The purchase the dialog sends for an entry:
 *   { kind: "item", source } -> POST /api/shop2/items/:id/buy
 *   { kind: "night", cardIndex } -> POST /api/shop2/night-market/buy (equip afterwards)
 *   { kind: "set", setKey } -> POST /api/shop2/sets/:key/buy (all missing pieces)
 */
export function purchasePlan(target) {
  if (!target) return null;
  if (target.kind === "set") return { kind: "set", setKey: target.setKey };
  if (target.source === "night" && target.cardIndex != null) return { kind: "night", cardIndex: target.cardIndex };
  return { kind: "item", source: target.source === "set" ? "set" : "storefront" };
}

/** Optimistic state after a purchase: entry marked owned (+ worn when equipping). */
export function markOwned(offer, ids, { equip = false } = {}) {
  const set = new Set(arr(ids).map(String));
  return arr(offer).map((e) => (set.has(e.id) ? { ...e, owned: true, equipped: equip ? true : e.equipped } : e));
}

/** The user object wearing `item` in its slot (null takes the slot off). */
export function wearing(me, category, item) {
  const field = STORE_EQUIP_FIELD[category];
  if (!field) return me;
  return { ...(me || {}), [field]: item || null };
}
