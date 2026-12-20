"use strict";

/**
 * Yakın arkadaşlar listesi service (owner pick draft A "Instagram gibi",
 * docs/design/close-friends/). routes/closeFriends.js is the HTTP caller; lib/stories reads
 * `ownersListing` / `isListed` / `listIds` to decide who sees a "close" story; routes/friends.js,
 * socket friend:remove and lib/blocking.js call `onFriendshipEnded`; the KVKK export reads the
 * table itself (lib/dataExport.js closeFriends).
 *
 * Privacy: the list is only ever answered to its owner. Nobody is told they were added or
 * removed (no notice, no socket to them); a person on the list only notices the green ring of a
 * close story. When the owner changes the list, active close stories appear for the people who
 * were added (story:new, a ring refresh) and go away for the people who were removed
 * (story:deleted) at once. The owner's own devices get close-friends:updated { ids }.
 */

const M = require("./model");

function svcError(code, status = 400, extra = {}) {
  const e = new Error(code);
  e.code = code;
  e.status = status;
  Object.assign(e, extra);
  return e;
}

function defaultDeps() {
  return {
    now: () => Date.now(),
    store: require("./store"),
    friendsOf: (id) => require("../dmMessages").listAcceptedFriendIds(String(id)),
    blockedSet: async (id) => {
      try {
        return new Set((await require("../blocking").getBlockedList(String(id))).map((x) => String(x).toLowerCase()));
      } catch {
        return new Set();
      }
    },
    io: () => require("../reengage/io").getIo(),
    stories: () => require("../stories"),
    log: console,
  };
}

let D = defaultDeps();

/** Tests: replace some dependencies (the rest stay real). */
function configure(over = {}) {
  D = { ...defaultDeps(), ...over };
  suggestCache.clear();
}

const lower = (v) => String(v == null ? "" : v).toLowerCase();

function emit(userIds, event, payload) {
  const io = D.io();
  if (!io) return;
  for (const id of new Set((userIds || []).map(String))) {
    try {
      io.to(`user:${id}`).emit(event, payload);
    } catch {
      /* best effort */
    }
  }
}

function ready() {
  return D.store.ready();
}

async function friendSetOf(me) {
  return new Set(((await D.friendsOf(me)) || []).map(lower).filter((id) => id !== lower(me)));
}

/** Blocked either way between `me` and any of `ids` (my list + their lists). */
async function blockedEitherWay(me, ids) {
  const mine = await D.blockedSet(me);
  const out = new Set([...mine].map(lower));
  for (const id of ids) {
    if (out.has(lower(id))) continue;
    const theirs = await D.blockedSet(id);
    if (theirs && [...theirs].map(lower).includes(lower(me))) out.add(lower(id));
  }
  return out;
}

function publicUser(u) {
  if (!u) return null;
  return { id: String(u.id).toLowerCase(), username: u.username || null, displayName: u.display_name || null, avatarUrl: u.avatar_url || null };
}

/* ---- reads used by lib/stories (fail closed: a missing table = nobody is on a list) ---- */

/** Of these owners, the ones who put `viewerId` on their list. */
async function ownersListing(viewerId, ownerIds) {
  if (!ownerIds?.length || !ready()) return new Set();
  try {
    return await D.store.ownersListing(lower(viewerId), ownerIds.map(lower));
  } catch (err) {
    if (err?.code === "not_ready") return new Set();
    throw err;
  }
}

/** Is `viewerId` on `ownerId`'s list? */
async function isListed(ownerId, viewerId) {
  if (!ready()) return false;
  try {
    return await D.store.isListed(lower(ownerId), lower(viewerId));
  } catch (err) {
    if (err?.code === "not_ready") return false;
    throw err;
  }
}

/** The owner's list ids (current friends only). */
async function listIds(ownerId) {
  if (!ready()) return [];
  try {
    const rows = await D.store.listOf(lower(ownerId));
    return rows.map((r) => r.friend_id);
  } catch (err) {
    if (err?.code === "not_ready") return [];
    throw err;
  }
}

/* ---- owner endpoints ---------------------------------------------------- */

/** GET /api/close-friends: the owner's ids (+ friend ids, for the menus). */
async function status(me) {
  if (!ready()) return { ready: false, max: M.MAX_SIZE, ids: [], count: 0, friendIds: [] };
  try {
    const [rows, friends] = await Promise.all([D.store.listOf(lower(me)), friendSetOf(me)]);
    const ids = rows.map((r) => r.friend_id).filter((id) => friends.has(id));
    return { ready: true, max: M.MAX_SIZE, ids, count: ids.length, friendIds: [...friends] };
  } catch (err) {
    if (err?.code === "not_ready") return { ready: false, max: M.MAX_SIZE, ids: [], count: 0, friendIds: [] };
    throw err;
  }
}

const SUGGEST_TTL_MS = 5 * 60000;
const suggestCache = new Map(); // me -> { at, stats }

async function weekStats(me) {
  const now = D.now();
  const hit = suggestCache.get(lower(me));
  if (hit && now - hit.at < SUGGEST_TTL_MS) return hit.stats;
  const rows = await D.store.recentDmRows(lower(me), new Date(now - M.SUGGESTION_WINDOW_MS).toISOString());
  const stats = M.messageStats(me, rows);
  suggestCache.set(lower(me), { at: now, stats });
  if (suggestCache.size > 5000) suggestCache.delete(suggestCache.keys().next().value);
  return stats;
}

/**
 * GET /api/close-friends/manage: the list window. list (on the list, oldest first),
 * friends (every friend, name order, `onList`), suggestions (most messages this week, not on
 * the list, `messages`).
 */
async function manage(me) {
  if (!ready()) return { ready: false, max: M.MAX_SIZE, list: [], friends: [], suggestions: [] };
  let rows;
  try {
    rows = await D.store.listOf(lower(me));
  } catch (err) {
    if (err?.code === "not_ready") return { ready: false, max: M.MAX_SIZE, list: [], friends: [], suggestions: [] };
    throw err;
  }
  const friends = await friendSetOf(me);
  const blocked = await blockedEitherWay(me, [...friends]);
  const usable = [...friends].filter((id) => !blocked.has(id));
  const onList = rows.map((r) => r.friend_id).filter((id) => usable.includes(id));
  const people = await D.store.usersByIds(usable);
  let stats = new Map();
  try {
    stats = await weekStats(me);
  } catch (err) {
    if (err?.code === "db_busy") stats = new Map();
    else throw err;
  }
  const onSet = new Set(onList);
  const row = (id) => {
    const u = publicUser(people.get(id));
    return u ? { ...u, onList: onSet.has(id) } : null;
  };
  const nameOf = (x) => String(x.displayName || x.username || "").toLocaleLowerCase("tr");
  const list = onList.map(row).filter(Boolean);
  const all = usable.map(row).filter(Boolean).sort((a, b) => nameOf(a).localeCompare(nameOf(b), "tr") || a.id.localeCompare(b.id));
  const suggestions = M.rankSuggestions({ friendIds: usable, listIds: onList, stats })
    .map((s) => {
      const u = row(s.id);
      return u ? { ...u, messages: s.messages } : null;
    })
    .filter(Boolean);
  return { ready: true, max: M.MAX_SIZE, list, friends: all, suggestions };
}

/**
 * After the owner's list changed: their active close stories appear for the added people and
 * go for the removed ones, their story feeds are rebuilt, the owner's devices sync.
 */
async function afterChange(me, { added = [], removed = [] }, ids) {
  emit([me], "close-friends:updated", { ids });
  if (!added.length && !removed.length) return;
  let st = null;
  try {
    st = D.stories();
  } catch {
    st = null;
  }
  if (!st) return;
  try {
    if (typeof st.invalidate === "function") st.invalidate(me, added, removed);
    const close = typeof st.activeCloseStoryIds === "function" ? await st.activeCloseStoryIds(me) : [];
    if (!close.length) return;
    for (const storyId of close) emit(removed, "story:deleted", { userId: String(me), storyId });
    if (added.length) {
      const shown = [];
      for (const f of added) if (typeof st.canSeeOwner === "function" && (await st.canSeeOwner(f, me).catch(() => false))) shown.push(f);
      emit(shown, "story:new", { userId: String(me) });
    }
  } catch (err) {
    D.log.warn("[closeFriends] story refresh skipped:", err?.code || err?.message || err);
  }
}

async function writeList(me, nextIds) {
  const nowIso = new Date(D.now()).toISOString();
  const before = (await D.store.listOf(lower(me))).map((r) => r.friend_id);
  const d = M.diffLists(before, nextIds);
  if (d.removed.length) await D.store.removeRows(lower(me), d.removed);
  if (d.added.length) await D.store.addRows(lower(me), d.added, nowIso);
  const ids = (await D.store.listOf(lower(me))).map((r) => r.friend_id);
  await afterChange(me, d, ids);
  return { ids, added: d.added, removed: d.removed };
}

/** Only accepted friends who are not blocked either way may be on the list. */
async function checkEligible(me, ids) {
  if (!ids.length) return [];
  const friends = await friendSetOf(me);
  const blocked = await blockedEitherWay(me, ids.filter((id) => friends.has(lower(id))));
  return M.eligible(ids, { friendSet: friends, blockedSet: blocked });
}

/** PUT /api/close-friends { ids }: the whole list ("Bitti" in the window). */
async function setList(me, input) {
  if (!ready()) throw svcError("not_ready", 503);
  const c = M.cleanIds(input, { selfId: me });
  if (!c.ok) throw svcError(c.code, c.code === "too_many" ? 409 : 400, c.code === "too_many" ? { limit: M.MAX_SIZE } : {});
  const ok = await checkEligible(me, c.ids);
  if (ok.length !== c.ids.length) throw svcError("not_friends", 400);
  const out = await writeList(me, ok);
  return { ok: true, ready: true, max: M.MAX_SIZE, ids: out.ids, count: out.ids.length };
}

/** PUT /api/close-friends/:userId (hover card, right click menu). Idempotent. */
async function add(me, userId) {
  if (!ready()) throw svcError("not_ready", 503);
  if (!M.isUuid(userId) || lower(userId) === lower(me)) throw svcError("bad_id", 400);
  const id = lower(userId);
  const ok = await checkEligible(me, [id]);
  if (!ok.length) throw svcError("not_friends", 400);
  const before = (await D.store.listOf(lower(me))).map((r) => r.friend_id);
  if (before.includes(id)) return { ok: true, ready: true, max: M.MAX_SIZE, ids: before, count: before.length, onList: true };
  if (before.length >= M.MAX_SIZE) throw svcError("too_many", 409, { limit: M.MAX_SIZE });
  const out = await writeList(me, [...before, id]);
  return { ok: true, ready: true, max: M.MAX_SIZE, ids: out.ids, count: out.ids.length, onList: true };
}

/** DELETE /api/close-friends/:userId. Idempotent; works for an ex-friend too. */
async function remove(me, userId) {
  if (!ready()) throw svcError("not_ready", 503);
  if (!M.isUuid(userId) || lower(userId) === lower(me)) throw svcError("bad_id", 400);
  const id = lower(userId);
  const before = (await D.store.listOf(lower(me))).map((r) => r.friend_id);
  if (!before.includes(id)) return { ok: true, ready: true, max: M.MAX_SIZE, ids: before, count: before.length, onList: false };
  const out = await writeList(me, before.filter((x) => x !== id));
  return { ok: true, ready: true, max: M.MAX_SIZE, ids: out.ids, count: out.ids.length, onList: false };
}

/**
 * Unfriend / block (either side): the pair leaves both lists. Fire and forget from the callers;
 * never throws.
 */
async function onFriendshipEnded(a, b) {
  if (!a || !b || !ready()) return { aHadB: false, bHadA: false };
  try {
    const out = await D.store.removePair(lower(a), lower(b));
    if (out.aHadB) emit([a], "close-friends:updated", { ids: (await D.store.listOf(lower(a))).map((r) => r.friend_id) });
    if (out.bHadA) emit([b], "close-friends:updated", { ids: (await D.store.listOf(lower(b))).map((r) => r.friend_id) });
    try {
      const st = D.stories();
      if (typeof st?.invalidate === "function") st.invalidate(a, b);
    } catch {
      /* stories optional */
    }
    return out;
  } catch (err) {
    if (err?.code !== "not_ready") D.log.warn("[closeFriends] pair cleanup failed:", err?.code || err?.message || err);
    return { aHadB: false, bHadA: false };
  }
}

module.exports = {
  svcError,
  configure,
  ready,
  ownersListing,
  isListed,
  listIds,
  status,
  manage,
  setList,
  add,
  remove,
  onFriendshipEnded,
};
