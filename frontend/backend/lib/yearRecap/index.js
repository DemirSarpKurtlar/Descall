"use strict";

/**
 * Descall Yılın service. Routes (routes/yearRecap.js, routes/adminYearRecap.js), the stories
 * hooks and the batch / notice jobs call in here; rules live in model.js, data in store.js.
 *
 *   view(userId)              owner view (numbers + live names) or { recap: null }
 *   mark(userId, field)       seen / dismissed / shared, set once
 *   about(viewerId, ownerId)  the one line a friend may see about themselves in a SHARED recap
 *   prefs / setPrefs          "Arkadaşlarımın Yılın'ında görünme"
 *   noteStory / noteStoryViews  story counter (stories are deleted after 24 h)
 *   computeOne(userId)        compute + store one summary (batch)
 *
 * Never reads or returns message text: the SQL facts are counts, times, ids and emoji.
 */

const M = require("./model");

function svcError(code, status = 400) {
  const e = new Error(code);
  e.code = code;
  e.status = status;
  return e;
}

function defaultDeps() {
  return {
    now: () => Date.now(),
    store: require("./store"),
    friendsOf: (id) => require("../dmMessages").listAcceptedFriendIds(String(id)),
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
    log: console,
  };
}

let D = defaultDeps();
const viewCache = new Map(); // userId -> { at, data }
const VIEW_TTL_MS = 60000;
const cacheOn = () => process.env.NODE_ENV !== "test";

function configure(over = {}) {
  D = { ...defaultDeps(), ...over };
  viewCache.clear();
}

function invalidate(userId) {
  viewCache.delete(String(userId));
}

async function friendSet(userId) {
  try {
    return new Set((await D.friendsOf(userId)).map(String));
  } catch {
    return new Set();
  }
}

/** Ids blocked either way between `userId` and each of `ids`. */
async function blockedEitherWay(userId, ids) {
  const mine = await D.blockedSet(userId);
  const out = new Set();
  for (const id of ids) {
    if (mine.has(String(id))) {
      out.add(String(id));
      continue;
    }
    const theirs = await D.blockedSet(id);
    if (theirs.has(String(userId))) out.add(String(id));
  }
  return out;
}

function peopleIdsOf(data) {
  const ids = new Set();
  for (const f of data?.friends || []) ids.add(String(f.id));
  if (data?.first?.peer) ids.add(String(data.first.peer));
  if (data?.streak?.with) ids.add(String(data.streak.with));
  return [...ids];
}

async function buildContext(userId, data) {
  const ids = peopleIdsOf(data);
  const [friendIds, people, blocked, hiddenIds, servers, groups] = await Promise.all([
    friendSet(userId),
    D.store.usersByIds([userId, ...ids]),
    blockedEitherWay(userId, ids),
    D.store.hiddenAmong((data?.friends || []).map((f) => f.id)),
    D.store.memberServers(userId, [...(data?.servers?.ids || []), data?.servers?.topId].filter(Boolean)),
    data?.first?.group ? D.store.memberGroups(userId, [data.first.group]) : new Map(),
  ]);
  for (const id of ids) {
    const u = people.get(String(id));
    if (u && D.isBanned(id)) people.set(String(id), { ...u, is_banned: true });
  }
  return { me: people.get(String(userId)) || {}, people, friendIds, blocked, hiddenIds, servers, groups };
}

async function view(userId) {
  const now = D.now();
  if (!M.isAvailable(now)) return { ready: true, available: false, recap: null };
  if (!D.store.ready(now)) return { ready: false, recap: null };
  const key = String(userId);
  const hit = cacheOn() && viewCache.get(key);
  if (hit && now - hit.at < VIEW_TTL_MS) return hit.data;
  let row;
  try {
    row = await D.store.getRow(key, M.YEAR);
  } catch (e) {
    if (e.code === "not_ready") return { ready: false, recap: null };
    throw e;
  }
  let data;
  if (!row || row.status !== "ready" || !row.data) {
    data = { ready: true, available: true, recap: null };
  } else {
    const ctx = await buildContext(key, row.data);
    data = { ready: true, available: true, ...M.ownerView(row, ctx, now) };
  }
  if (cacheOn()) viewCache.set(key, { at: now, data });
  return data;
}

async function mark(userId, field) {
  const now = D.now();
  if (!M.isAvailable(now)) throw svcError("not_available", 404);
  const map = { seen: "seen_at", dismissed: "dismissed_at", shared: "shared_at" };
  if (!map[field]) throw svcError("bad_field", 400);
  const changed = await D.store.markOnce(String(userId), M.YEAR, map[field], new Date(now).toISOString());
  invalidate(userId);
  return { ok: true, changed };
}

/**
 * The line a friend sees about themselves under a shared Yılın story. 404 for everything that
 * is not exactly "a friend on the owner's live top 3 of a recap the owner shared".
 */
async function about(viewerId, ownerId) {
  const now = D.now();
  const v = String(viewerId);
  const o = String(ownerId);
  if (!M.isUuid(o) || v === o) throw svcError("not_found", 404);
  if (!M.isAvailable(now)) throw svcError("not_found", 404);
  if (D.isBanned(o)) throw svcError("not_found", 404);
  const friends = await friendSet(o);
  if (!friends.has(v)) throw svcError("not_found", 404);
  const blocked = await blockedEitherWay(o, [v]);
  if (blocked.has(v)) throw svcError("not_found", 404);
  const row = await D.store.getRow(o, M.YEAR);
  if (!row || row.status !== "ready" || !row.data || !row.shared_at) throw svcError("not_found", 404);
  const ids = (row.data.friends || []).map((f) => String(f.id));
  const people = await D.store.usersByIds([o, ...ids]);
  const allBlocked = await blockedEitherWay(o, ids);
  for (const id of ids) {
    const u = people.get(id);
    if (u && D.isBanned(id)) people.set(id, { ...u, is_banned: true });
  }
  const line = M.aboutView(row, v, { friendIds: friends, blocked: allBlocked, people });
  if (!line) throw svcError("not_found", 404);
  const owner = people.get(o) || {};
  return { owner: { name: String(owner.display_name || owner.username || "").slice(0, 64), username: String(owner.username || "").slice(0, 40) }, ...line };
}

async function prefs(userId) {
  if (!D.store.ready()) return { ready: false, hideMe: false };
  try {
    return { ready: true, ...(await D.store.getPrefs(userId)) };
  } catch (e) {
    if (e.code === "not_ready") return { ready: false, hideMe: false };
    throw e;
  }
}

async function setPrefs(userId, { hideMe }) {
  if (typeof hideMe !== "boolean") throw svcError("bad_request", 400);
  await D.store.setPrefs(userId, { hideMe }, new Date(D.now()).toISOString());
  return { ok: true, hideMe };
}

/** Does this person have a ready recap that is shown right now? */
async function hasReady(userId) {
  if (!M.isAvailable(D.now()) || !D.store.ready()) return false;
  const row = await D.store.getRow(String(userId), M.YEAR);
  return Boolean(row && row.status === "ready" && row.data);
}

/** A story was posted (counted only inside the recap period). Never throws. */
function noteStory(userId, createdAtMs = D.now()) {
  if (!(createdAtMs >= Date.parse(M.PERIOD.from) && createdAtMs < Date.parse(M.PERIOD.to))) return;
  Promise.resolve()
    .then(() => D.store.noteStory(userId, M.YEAR, { at: new Date(createdAtMs).toISOString() }))
    .catch((e) => D.log.warn?.("[yearRecap] story count failed:", e?.code || e?.message || e));
}

/** A story of the period is about to be swept: keep its view count if it is the best one. */
async function noteStoryViews(userId, views, createdAtMs) {
  if (!(createdAtMs >= Date.parse(M.PERIOD.from) && createdAtMs < Date.parse(M.PERIOD.to))) return;
  const n = Math.max(0, Math.round(Number(views) || 0));
  if (!n) return;
  try {
    await D.store.noteStory(userId, M.YEAR, { views: n, at: new Date(createdAtMs).toISOString() });
  } catch (e) {
    D.log.warn?.("[yearRecap] story views failed:", e?.code || e?.message || e);
  }
}

/** Compute and store one summary. Returns "ready" | "skipped". */
async function computeOne(userId, { activeDays = null } = {}) {
  const now = D.now();
  const facts = await D.store.facts(userId, M.PERIOD.from, M.PERIOD.to);
  const recap = M.buildRecap(facts);
  const days = activeDays ?? recap.activeDays;
  const nowIso = new Date(now).toISOString();
  if (days < M.MIN_ACTIVE_DAYS) {
    await D.store.saveRow(userId, M.YEAR, { status: "skipped", data: null, notifyAt: null }, nowIso);
    return "skipped";
  }
  const at = M.notifyAtFor(recap, now);
  await D.store.saveRow(userId, M.YEAR, { status: "ready", data: recap, notifyAt: at ? new Date(at).toISOString() : null }, nowIso);
  invalidate(userId);
  return "ready";
}

module.exports = { configure, invalidate, view, mark, about, hasReady, prefs, setPrefs, noteStory, noteStoryViews, computeOne, svcError };
