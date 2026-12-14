/**
 * Full-page desktop Store of the new desktop navigation (owner pick draft A "Vitrin rafları",
 * docs/design/desk-store/draft-a.*). Pure rules; the page is components/store/DeskStorePage.jsx.
 *
 * Owner rule (Dec 2026, restated 13 Dec): the store is the wide version of Ayarlar > Mağaza and
 * shows exactly what Market 2.0 (shop2) sells right now, nothing else:
 *   1. the 2 rotation sets of this period (GET /api/shop2/sets + /sets/:key, 2 sets every 21
 *      days, `rotation.endsAt`): the hero and the set pages,
 *   2. today's 4 personal storefront cards (GET /api/shop2/storefront, 4 random cards from 4
 *      different categories, new at 00:00 Istanbul = `resetsAt`), in slot order, whatever
 *      their category, owned ones included (like the Vitrin tab),
 *   3. the night market while a night is open (GET /night-market; cards turned over here).
 * No category shelves, no category chips, no "all products": a user never browses the catalog
 * here. Owned items are reached through Envanter (the Market 2.0 inventory, opened in place).
 */

/**
 * Categories the store never shows (closed for good, or never sold by Market 2.0). Market 2.0
 * badges (s2- sku, `SHOP2_REVIVED_CATEGORIES` on the server) ARE sold: the storefront deals them
 * and Ayarlar > Mağaza shows them, so profile_badge is not hidden here.
 */
export const STORE_HIDDEN_CATEGORIES = Object.freeze(["profile_background", "profile_title", "sound_pack", "countries"]);

/** Cards of the daily storefront (Vitrin). */
export const TODAY_SLOTS = 4;

/** Item field on the user object for an equipped category (same map as lib/shop2Logic.js). */
export const STORE_EQUIP_FIELD = Object.freeze({
  avatar_frame: "equippedAvatarFrame",
  banner: "equippedBanner",
  profile_color: "equippedProfileColor",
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
  profile_badge: "equippedBadge",
});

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
    // Storefront cards are shown whatever their category (Market 2.0 dealt them); set pieces
    // and night cards skip closed categories.
    if (!e.id || (e.source !== "storefront" && !storeCategoryVisible(e.category))) return;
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

/** Search order: still to buy first (on sale first, then cheapest), owned last. */
export function sortShelf(entries) {
  return [...arr(entries)].sort((a, b) =>
    Number(a.owned) - Number(b.owned)
    || b.discountPct - a.discountPct
    || a.price - b.price
    || String(a.id).localeCompare(String(b.id)));
}

/**
 * Günün ürünleri: today's storefront cards in slot order (max 4), each as its offer entry
 * (the same item may be cheaper through its rotation set; the offer keeps the cheaper source).
 * Owned cards stay (shown as "Sende"), exactly like the Vitrin tab.
 */
export function buildToday(offer, storefront) {
  const byId = new Map(arr(offer).map((e) => [e.id, e]));
  const out = [];
  const seen = new Set();
  const slots = [...arr(storefront?.slots)].sort((a, b) => num(a?.index, 0) - num(b?.index, 0));
  for (const s of slots) {
    const id = idOf(s?.item);
    if (!id || seen.has(id) || s.available === false) continue;
    const e = byId.get(id);
    if (!e) continue;
    seen.add(id);
    out.push(e);
    if (out.length >= TODAY_SLOTS) break;
  }
  return out;
}

/** Night market cards already turned over (buyable or bought), in card order. */
export function buildNightCards(offer, night) {
  if (!night?.open) return [];
  const byId = new Map(arr(offer).map((e) => [e.id, e]));
  return arr(night.cards)
    .filter((c) => c?.flipped && c.item)
    .sort((a, b) => num(a.index, 0) - num(b.index, 0))
    .map((c) => byId.get(idOf(c.item)))
    .filter(Boolean);
}

/** Night market summary for the section head: open, cards, turned, flips left, closes at. */
export function nightSummary(night) {
  if (!night?.open) return null;
  const cards = arr(night.cards);
  return {
    total: cards.length,
    turned: cards.filter((c) => c?.flipped).length,
    flipsLeft: night.flipsLeft != null ? num(night.flipsLeft, 0) : null,
    closesAt: night.closesAt ?? null,
    eligible: night.eligible !== false,
  };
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
 * query, else the first names on sale now (max 3, never the whole catalog).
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
  for (const e of sortShelf(offer)) {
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

/**
 * Home page "Bu dönemin setleri" (owner pick desk-store-fill draft A "Set panoları",
 * docs/design/desk-store-fill/draft-a.*): both rotation sets as panels with their pieces, then
 * the closed night market as one strip.
 */

/** Market 2.0 order of a set's 9 pieces (the panels list them in this order, 3 x 3). */
export const SET_PIECE_ORDER = Object.freeze([
  "avatar_frame",
  "banner",
  "profile_badge",
  "chat_bubble",
  "profile_color",
  "profile_aura",
  "avatar_effect",
  "voice_tile",
  "join_sound",
]);

const pieceRank = (category) => {
  const i = SET_PIECE_ORDER.indexOf(category);
  return i < 0 ? SET_PIECE_ORDER.length : i;
};

/**
 * One panel per hero slide (this period's sets, buildHero) with the set's pieces as their offer
 * entries: the same entry the cards use (cheapest source, owned / equipped state), so a piece
 * that is also one of today's cards shows today's price. Hidden categories are dropped, pieces
 * come in SET_PIECE_ORDER; a set whose pieces did not load gets no panel.
 */
export function buildSetBoards(slides, offer, setDetails = {}) {
  const byId = new Map(arr(offer).map((e) => [e.id, e]));
  return arr(slides)
    .map((s) => {
      const d = s ? setDetails?.[s.key] : null;
      const seen = new Set();
      const pieces = arr(d?.pieces)
        .filter((p) => p?.item && storeCategoryVisible(p.item.category))
        .map((p) => byId.get(idOf(p.item)))
        .filter((e) => e && !seen.has(e.id) && seen.add(e.id))
        .map((e, i) => ({ e, i }))
        .sort((a, b) => pieceRank(a.e.category) - pieceRank(b.e.category) || a.i - b.i)
        .map((x) => x.e);
      return s ? { ...s, pieces } : null;
    })
    .filter((b) => b && b.pieces.length);
}

/** Section line numbers: how many sets and pieces the panels show. */
export function setBoardsSummary(boards) {
  const list = arr(boards);
  return { sets: list.length, pieces: list.reduce((n, b) => n + arr(b?.pieces).length, 0) };
}

/** When this period's sets turn over: the rotation end, else the earliest set end. */
export function rotationEndsAt(rotation, slides = []) {
  const r = rotation?.endsAt;
  if (r != null && Number.isFinite(Number(r))) return Number(r);
  const ends = arr(slides).map((s) => Number(s?.endsAt)).filter((v) => Number.isFinite(v));
  return ends.length ? Math.min(...ends) : null;
}

const sameLocalDay = (a, b) => {
  const x = new Date(a);
  const y = new Date(b);
  return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate();
};

/**
 * The closed night market strip: the next night's window and size, as the server sent them
 * (normalizeNightMarket: nextOpensAt / nextClosesAt / nextCards / nextFlips / nextDiscountMax).
 * null while a night is open, when no night is planned or its start is already past.
 * `tonight` = it opens on the viewer's current calendar day ("Bu gece").
 */
export function nightClosedInfo(night, now = Date.now()) {
  if (!night || night.open) return null;
  const opensAt = Number(night.nextOpensAt ?? night.opensAt);
  if (!Number.isFinite(opensAt) || opensAt <= now) return null;
  const closes = Number(night.nextClosesAt);
  const count = (v) => (v != null && Number.isFinite(Number(v)) && Number(v) > 0 ? Math.round(Number(v)) : null);
  return {
    opensAt,
    closesAt: Number.isFinite(closes) && closes > opensAt ? closes : null,
    cards: count(night.nextCards),
    flips: count(night.nextFlips),
    discountMax: count(night.nextDiscountMax),
    tonight: sameLocalDay(opensAt, now),
  };
}

// Dative ending of a number read aloud in Turkish (vowel harmony + buffer y), by its last
// spoken word: ones "sifir bir iki uc dort bes alti yedi sekiz dokuz", tens "on yirmi otuz kirk
// elli altmis yetmis seksen doksan", hundred "yuz".
const TR_DAT_ONES = ["a", "e", "ye", "e", "e", "e", "ya", "ye", "e", "a"];
const TR_DAT_TENS = ["", "a", "ye", "a", "a", "ye", "a", "e", "e", "a"];

/** Turkish dative of a percentage read aloud: 60 -> "%60'a", 50 -> "%50'ye", 70 -> "%70'e". */
export function trPercentDative(n) {
  const v = Math.max(0, Math.round(num(n)));
  const end = v % 10 ? TR_DAT_ONES[v % 10] : v % 100 ? TR_DAT_TENS[(v % 100) / 10] : v ? "e" : TR_DAT_ONES[0];
  return `%${v}'${end}`;
}
