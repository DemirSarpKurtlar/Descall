"use strict";

/**
 * Doğum günü service (owner pick draft B "Kutlama kartı", docs/design/birthday/).
 *
 *  feed(me)                 the home column section, DM rows, chat header chip: own settings + own
 *                           date, own celebrations today, accepted friends whose birthday is visible
 *                           (sorted by days until), with today's celebration count and what I sent.
 *  saveSettings(me, body)   { visibility: friends | none, showYear } (answers the first-open sheet).
 *  mute(me, peerId, muted)  bell on a row: no morning notice for that friend.
 *  today(me, ownerId)       the in-DM card: count, a few names (only the viewer's own friends are
 *                           named), what I already sent, 3 gift suggestions from my current Market
 *                           2.0 offer that the birthday person does not own. 404 unless an accepted
 *                           friend whose birthday is visible and is today.
 *  sendCard(me, ownerId)    the Kutlama kartı: a real DM (media_type birthday_card, reply_to
 *                           { birthday }) through lib/notifyActions, once per pair per day.
 *  mine(me)                 the birthday person's "Gelen kutlamalar" list for today.
 *  noteDm / noteGift        fire-and-forget hooks (socket dm:send, shop2 gifts.send).
 *
 * Visibility: only accepted friends, not blocked either way, the owner not banned, the owner's
 * visibility 'friends'. The year only with show_year, never the age. Nothing of this is ever in a
 * public profile payload (lib/userProfile.js toPublicUser has no birth fields).
 */

const M = require("./model");

const FEED_TTL_MS = 30000;
const MAX_FRIENDS = 400;
const NAMED = 2;

function svcError(code, status = 400) {
  const e = new Error(code);
  e.code = code;
  e.status = status;
  return e;
}

async function defaultOffer(viewerId, { now = Date.now(), base = "" } = {}) {
  const catalog = require("../shop2/catalog");
  const sets = require("../shop2/sets");
  const rotationStore = require("../shop2/rotationStore");
  const sfs = require("../shop2/storefrontService");
  const time = require("../shop2/time");
  const [cat, ctx] = await Promise.all([catalog.getCatalog(), sets.contextFor(viewerId, now)]);
  const rot = await rotationStore.snapshot(now, ctx.sets);
  const onSale = (it) => Boolean(it && catalog.sellable(it) && rot.allowed(it));
  const out = [];
  // Today's storefront cards first (the ones the sender sees), then the rotation set pieces.
  const row = await sfs.readRow(viewerId, time.dayKey(now)).catch(() => null);
  for (const s of row?.slots || []) {
    const it = cat.byId.get(String(s.itemId));
    if (onSale(it)) out.push({ item: catalog.publicItem(it, base), price: Number(it.price) || 0, source: "today" });
  }
  for (const set of ctx.sets || []) {
    if (set.inRotation === false || set.status === "recalled") continue;
    for (const piece of set.items || []) {
      const it = cat.byId.get(String(piece.id)) || piece;
      if (onSale(it)) out.push({ item: catalog.publicItem(it, base), price: Number(it.price) || 0, source: "set", setKey: set.key });
    }
  }
  return out;
}

function defaultDeps() {
  return {
    now: () => Date.now(),
    store: require("./store"),
    friendsOf: (id) => require("../dmMessages").listAcceptedFriendIds(String(id)),
    isFriend: (a, b) => require("../dmMessages").isAcceptedFriend(String(a), String(b)),
    blockedSet: async (id) => {
      try {
        return new Set((await require("../blocking").getBlockedList(String(id))).map(String));
      } catch {
        return new Set();
      }
    },
    isBanned: (id) => {
      try {
        return require("../../runtime/sharedState").bannedUserIds.has(String(id));
      } catch {
        return false;
      }
    },
    offerFor: defaultOffer,
    ownedIds: (id) => require("../shop2/people").ownedIds(String(id)),
    itemsById: async (ids, base = "") => {
      const catalog = require("../shop2/catalog");
      const cat = await catalog.getCatalog();
      const out = new Map();
      for (const id of ids) {
        const it = cat.byId.get(String(id));
        if (it) out.set(String(id), catalog.publicItem(it, base));
      }
      return out;
    },
    io: () => require("../reengage/io").getIo(),
    emit: (userId, ev, payload) => require("../reengage/io").emitToUser(userId, ev, payload),
    actions: () => require("../notifyActions").createNotifyActions(),
    wakeNotify: (ms) => require("./notify").wake(ms),
    log: console,
  };
}

let D = defaultDeps();

function configure(over = {}) {
  D = { ...defaultDeps(), ...over };
  feedCache.clear();
  todayCache.clear();
}

/* ---- caches (cleared on every write; a write anywhere touches few people) ---- */

const feedCache = new Map(); // userId -> { at, data }
const todayCache = new Map(); // `${day}:${ownerId}` -> { at, isToday }

function invalidateAll() {
  feedCache.clear();
}

/* ---- helpers ------------------------------------------------------------- */

function publicUser(u) {
  if (!u) return null;
  return { id: String(u.id), username: u.username || "", displayName: u.display_name || u.username || "", avatarUrl: u.avatar_url || null };
}

function nameOf(u) {
  return String(u?.display_name || u?.username || "").trim() || "Descall";
}

async function blockedEitherWay(a, b, cache) {
  const get = async (id) => {
    if (cache?.has(id)) return cache.get(id);
    const s = await D.blockedSet(id);
    cache?.set(id, s);
    return s;
  };
  const [sa, sb] = await Promise.all([get(String(a)), get(String(b))]);
  return sa.has(String(b)) || sb.has(String(a));
}

/** The owner's birthday as `viewerId` may see it, or null. */
async function visibleTo(viewerId, ownerId, { day } = {}) {
  if (!M.isUuid(String(ownerId)) || String(viewerId) === String(ownerId)) return null;
  if (D.isBanned(ownerId)) return null;
  if (!(await D.isFriend(String(viewerId), String(ownerId)))) return null;
  if (await blockedEitherWay(viewerId, ownerId, new Map())) return null;
  const [settings, users] = await Promise.all([D.store.getSettings(ownerId), D.store.usersOf([ownerId])]);
  const user = users.get(String(ownerId));
  if (!user || user.is_banned) return null;
  const birth = M.parseBirth(user.birth_date);
  const view = M.friendView(birth, settings, day || M.dayKey(D.now()));
  if (!view) return null;
  return { user, birth, settings: M.normalizeSettings(settings), view };
}

/* ---- feed ---------------------------------------------------------------- */

async function feed(me) {
  const now = D.now();
  if (!D.store.ready(now)) return { ready: false };
  const hit = feedCache.get(String(me));
  if (hit && now - hit.at < FEED_TTL_MS) return hit.data;
  const day = M.dayKey(now);
  const friendIds = ((await D.friendsOf(me)) || []).map(String).filter((id) => id !== String(me) && !D.isBanned(id)).slice(0, 2000);
  const [settingsMap, users] = await Promise.all([D.store.settingsOf([me, ...friendIds]), D.store.usersOf([me, ...friendIds])]);
  const mineRaw = settingsMap.get(String(me)) || null;
  const mine = M.normalizeSettings(mineRaw);
  const meUser = users.get(String(me));
  const ownBirth = M.parseBirth(meUser?.birth_date);
  const ownView = M.ownView(ownBirth, day);
  const muted = new Set(mine.mutedIds);
  const cache = new Map();
  const friends = [];
  for (const id of friendIds) {
    const u = users.get(id);
    if (!u || u.is_banned) continue;
    const view = M.friendView(M.parseBirth(u.birth_date), settingsMap.get(id), day);
    if (!view) continue;
    if (await blockedEitherWay(me, id, cache)) continue;
    friends.push({ user: publicUser(u), birthday: view, muted: muted.has(id) });
  }
  friends.sort((a, b) => a.birthday.daysUntil - b.birthday.daysUntil || a.user.displayName.localeCompare(b.user.displayName));
  const list = friends.slice(0, MAX_FRIENDS);
  const todayIds = list.filter((f) => f.birthday.today).map((f) => f.user.id);
  const ownToday = Boolean(ownView?.today) && mine.visibility === "friends";
  const wishes = todayIds.length || ownToday ? await D.store.wishesFor([...todayIds, ...(ownToday ? [String(me)] : [])], day) : [];
  for (const f of list) {
    if (!f.birthday.today) continue;
    const rows = wishes.filter((w) => String(w.owner_id) === f.user.id);
    f.celebrated = M.summarize(rows).count;
    const mineRows = rows.filter((w) => String(w.from_user_id) === String(me));
    f.sent = { card: mineRows.some((w) => w.kind === "card"), message: mineRows.some((w) => w.kind === "message"), gift: mineRows.some((w) => w.kind === "gift") };
  }
  const ownRows = ownToday ? wishes.filter((w) => String(w.owner_id) === String(me)) : [];
  const ownSummary = M.summarize(ownRows);
  const data = {
    ready: true,
    day,
    settings: { visibility: mine.visibility, showYear: mine.showYear, asked: mine.asked },
    me: { date: ownView, today: ownToday, celebrated: ownSummary.count, gifts: ownSummary.gifts, names: ownSummary.people.slice(0, NAMED).map((id) => nameOf(users.get(id))).filter(Boolean) },
    friends: list,
  };
  feedCache.set(String(me), { at: now, data });
  return data;
}

/* ---- settings ------------------------------------------------------------ */

async function getSettings(me) {
  const now = D.now();
  if (!D.store.ready(now)) return { ready: false };
  const [raw, users] = await Promise.all([D.store.getSettings(me), D.store.usersOf([me])]);
  const s = M.normalizeSettings(raw);
  return { ready: true, settings: { visibility: s.visibility, showYear: s.showYear, asked: s.asked }, date: M.ownView(M.parseBirth(users.get(String(me))?.birth_date), M.dayKey(now)) };
}

async function saveSettings(me, body) {
  const { patch, error } = M.cleanSettingsPatch(body || {});
  if (error) throw svcError(error, 400);
  const row = await D.store.saveSettings(me, patch, { now: D.now(), asked: true });
  invalidateAll();
  const s = M.normalizeSettings(row);
  const out = { visibility: s.visibility, showYear: s.showYear, asked: s.asked };
  try {
    D.emit(String(me), "birthday:settings", out);
  } catch { /* best effort */ }
  // Opting in during the morning window: today's notices still go out.
  if (s.visibility === "friends") {
    try {
      D.wakeNotify(5000);
    } catch { /* best effort */ }
  }
  return out;
}

async function mute(me, peerId, muted) {
  if (!M.isUuid(String(peerId)) || String(peerId) === String(me)) throw svcError("not_found", 404);
  if (!(await D.isFriend(String(me), String(peerId)))) throw svcError("not_found", 404);
  const raw = await D.store.getSettings(me);
  const s = M.normalizeSettings(raw);
  const set = new Set(s.mutedIds);
  if (muted) set.add(String(peerId));
  else set.delete(String(peerId));
  if (set.size > M.MAX_MUTED) throw svcError("too_many", 400);
  // Muting is not an answer to the first-open question: asked stays as it was.
  await D.store.saveSettings(me, { muted_ids: [...set] }, { now: D.now(), asked: false });
  invalidateAll();
  return { muted: Boolean(muted) };
}

/* ---- the in-DM card ------------------------------------------------------ */

async function today(me, ownerId, { base = "" } = {}) {
  const now = D.now();
  if (!D.store.ready(now)) throw svcError("not_ready", 503);
  const day = M.dayKey(now);
  const v = await visibleTo(me, ownerId, { day });
  if (!v || !v.view.today) throw svcError("not_found", 404);
  const rows = await D.store.wishesFor([ownerId], day);
  const sum = M.summarize(rows);
  const myFriends = new Set(((await D.friendsOf(me)) || []).map(String));
  const nameable = sum.people.filter((id) => id === String(me) || myFriends.has(id));
  const users = await D.store.usersOf(nameable.slice(0, 6));
  const faces = nameable.slice(0, 4).map((id) => publicUser(users.get(id))).filter(Boolean);
  const mineRows = rows.filter((w) => String(w.from_user_id) === String(me));
  let gifts = [];
  try {
    const [offer, owned] = await Promise.all([D.offerFor(String(me), { now, base }), D.ownedIds(String(ownerId))]);
    gifts = M.pickGifts(offer, owned).map((o) => ({ item: o.item, price: o.price, setKey: o.setKey || null }));
  } catch (err) {
    D.log.warn?.("[birthdays] gift suggestions failed:", err?.message || err);
  }
  return {
    ready: true,
    day,
    user: publicUser(v.user),
    birthday: v.view,
    celebrated: sum.count,
    people: faces,
    named: faces.slice(0, NAMED).map((u) => u.displayName),
    sent: { card: mineRows.some((w) => w.kind === "card"), message: mineRows.some((w) => w.kind === "message"), gift: mineRows.some((w) => w.kind === "gift") },
    gifts,
  };
}

async function sendCard(me, ownerId) {
  const now = D.now();
  if (!D.store.ready(now)) throw svcError("not_ready", 503);
  const day = M.dayKey(now);
  const v = await visibleTo(me, ownerId, { day });
  if (!v || !v.view.today) throw svcError("not_found", 404);
  const rows = await D.store.wishesFor([ownerId], day);
  if (rows.some((w) => String(w.from_user_id) === String(me) && w.kind === "card")) throw svcError("already_sent", 409);
  const senders = await D.store.usersOf([me]);
  const { rt } = require("./copy");
  const name = nameOf(v.user);
  const text = rt(senders.get(String(me))?.language, "cardText", { name });
  let result;
  try {
    result = await D.actions().reply(D.io(), String(me), { conv: `dm:${ownerId}`, text, replyTo: { birthday: { ownerId: String(ownerId), day, name } } });
  } catch (err) {
    const code = String(err?.code || err?.message || "send_failed");
    throw svcError(code === "not_friends" ? "not_found" : code, err?.status || 502);
  }
  const messageId = result?.messageId != null ? String(result.messageId) : null;
  const ok = await D.store.insertWish({ owner_id: String(ownerId), from_user_id: String(me), day, kind: "card", message_id: messageId, created_at: new Date(now).toISOString() });
  if (ok) afterWish(String(ownerId), String(me), "card");
  return { sent: true, messageId };
}

/* ---- the birthday person's page ------------------------------------------ */

async function mine(me, { base = "" } = {}) {
  const now = D.now();
  if (!D.store.ready(now)) return { ready: false };
  const day = M.dayKey(now);
  const [raw, users] = await Promise.all([D.store.getSettings(me), D.store.usersOf([me])]);
  const s = M.normalizeSettings(raw);
  const own = M.ownView(M.parseBirth(users.get(String(me))?.birth_date), day);
  const isToday = Boolean(own?.today) && s.visibility === "friends";
  if (!isToday) return { ready: true, today: false, day, items: [], celebrated: 0, gifts: 0 };
  const rows = (await D.store.wishesFor([me], day)).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  const people = await D.store.usersOf(rows.map((r) => r.from_user_id));
  const itemIds = rows.filter((r) => r.item_id).map((r) => r.item_id);
  const items = itemIds.length ? await D.itemsById(itemIds, base).catch(() => new Map()) : new Map();
  const list = [];
  for (const r of rows) {
    const from = people.get(String(r.from_user_id));
    if (!from || from.is_banned) continue;
    list.push({
      id: String(r.id),
      kind: r.kind,
      from: publicUser(from),
      messageId: r.message_id || null,
      giftId: r.gift_id || null,
      item: r.item_id ? items.get(String(r.item_id)) || { id: String(r.item_id) } : null,
      note: r.note || null,
      createdAt: r.created_at,
    });
  }
  const sum = M.summarize(rows);
  return { ready: true, today: true, day, items: list, celebrated: sum.count, gifts: sum.gifts, names: sum.people.slice(0, NAMED).map((id) => nameOf(people.get(id))) };
}

/* ---- hooks --------------------------------------------------------------- */

function afterWish(ownerId, fromId, kind) {
  invalidateAll();
  try {
    D.emit(ownerId, "birthday:wish", { fromId, kind });
    D.emit(fromId, "birthday:sent", { ownerId, kind });
  } catch { /* best effort */ }
}

/** Is it `ownerId`'s visible birthday today? Cached per day (the hook runs on every DM). */
async function isTodayFor(ownerId, day) {
  const key = `${day}:${ownerId}`;
  const hit = todayCache.get(key);
  const now = D.now();
  if (hit && now - hit.at < 10 * 60000) return hit.isToday;
  const [settings, users] = await Promise.all([D.store.getSettings(ownerId), D.store.usersOf([ownerId])]);
  const v = M.friendView(M.parseBirth(users.get(String(ownerId))?.birth_date), settings, day);
  const isToday = Boolean(v?.today);
  if (todayCache.size > 5000) todayCache.clear();
  todayCache.set(key, { at: now, isToday });
  return isToday;
}

/** socket dm:send: a typed birthday wish to a friend whose birthday is today. Never throws. */
function noteDm(fromId, toId, text, messageId) {
  if (!M.isWish(text)) return;
  const now = D.now();
  if (!D.store.ready(now)) return;
  const day = M.dayKey(now);
  void (async () => {
    if (!(await isTodayFor(String(toId), day))) return;
    if (!(await D.isFriend(String(fromId), String(toId)))) return;
    const ok = await D.store.insertWish({ owner_id: String(toId), from_user_id: String(fromId), day, kind: "message", message_id: messageId != null ? String(messageId) : null, note: M.cleanNote(text), created_at: new Date(now).toISOString() });
    if (ok) afterWish(String(toId), String(fromId), "message");
  })().catch((err) => D.log.warn?.("[birthdays] noteDm failed:", err?.message || err));
}

/** shop2 gifts.send: a delivered, named gift on the recipient's birthday. Never throws. */
function noteGift(gift) {
  if (!gift || gift.anonymous || gift.status !== "delivered") return;
  const now = D.now();
  if (!D.store.ready(now)) return;
  const day = M.dayKey(now);
  const ownerId = String(gift.to_user || "");
  const fromId = String(gift.from_user || "");
  if (!M.isUuid(ownerId) || !M.isUuid(fromId)) return;
  void (async () => {
    if (!(await isTodayFor(ownerId, day))) return;
    const ok = await D.store.insertWish({
      owner_id: ownerId,
      from_user_id: fromId,
      day,
      kind: "gift",
      gift_id: String(gift.id),
      item_id: Array.isArray(gift.item_ids) && gift.item_ids.length ? String(gift.item_ids[0]) : null,
      created_at: new Date(now).toISOString(),
    });
    if (ok) afterWish(ownerId, fromId, "gift");
  })().catch((err) => D.log.warn?.("[birthdays] noteGift failed:", err?.message || err));
}

function __resetForTests() {
  feedCache.clear();
  todayCache.clear();
}

module.exports = { configure, feed, getSettings, saveSettings, mute, today, sendCard, mine, noteDm, noteGift, visibleTo, __resetForTests };
