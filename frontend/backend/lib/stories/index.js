"use strict";

/**
 * In-app stories service (draft B, docs/design/in-app-stories/BUILD_SPEC.md). routes/stories.js
 * is the only HTTP caller; lib/mediaSafety calls takeDownMedia(). The KVKK export reads the
 * tables itself (lib/dataExport.js storiesPosted / storiesViewed / storyMutes / storySettings).
 *
 * Visibility: the owner, or an accepted friend who is not blocked either way, not on the owner's
 * hide_from list, and the owner is not banned. Anything else answers 404 (never "forbidden", so
 * a stranger cannot learn that a story exists).
 *
 * Sockets (no content in payloads): story:new { userId } and story:deleted { userId, storyId } to
 * the people who can see the owner's stories (and the owner's own devices); story:viewed
 * { storyId, viewer, reaction, replied } to the owner.
 *
 * Yakın arkadaşlar (draft A "Instagram gibi", lib/closeFriends): a story with audience "close"
 * is visible only to the owner and to the friends on the owner's close friends list (on top of
 * the rules above). Every read path checks it (feed, user/:id, view, react, reply, stickers,
 * thumb); story:new / story:deleted and the notices of a close story go only to those people.
 * Anyone else gets the same 404 as for a story that does not exist.
 */

const crypto = require("crypto");
const M = require("./model");
const LY = require("./layers");
const REM = require("./reminders");
const VI = require("./voiceInvite");
const DC = require("./dmCards");
const CF = require("../closeFriends/model");

const MAX_MENTIONS = 10;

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
    notify: require("./notify"),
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
    io: () => require("../reengage/io").getIo(),
    actions: () => require("../notifyActions").createNotifyActions(),
    db: () => require("../../db/supabase"),
    signUrl: (path, now) => require("../privateMedia").signedUrlForPath(path, now, { expUnix: M.urlExpiry(now) }),
    sweepWake: (ms) => require("./sweep").wake(ms),
    closeFriends: () => require("../closeFriends"),
    log: console,
  };
}

let D = defaultDeps();
// The DM cards module shares this service's database, DM sender, socket and clock.
const linkCards = () => DC.configure({ db: () => D.db(), actions: () => D.actions(), io: () => D.io(), now: () => D.now(), log: D.log });
linkCards();

/** Tests: replace some dependencies (the rest stay real). */
function configure(over = {}) {
  D = { ...defaultDeps(), ...over };
  feedCache.clear();
  linkCards();
}

/* ---- feed cache (15 s per user; cleared on any write that touches that user) ---- */

const feedCache = new Map(); // userId -> { at, data }

function invalidateLocal(userId) {
  if (userId == null) feedCache.clear();
  else feedCache.delete(String(userId));
}
let invalidateLinked = null;
function invalidate(...ids) {
  if (!invalidateLinked) {
    try {
      invalidateLinked = require("../cluster").linkInvalidate("storiesFeed", invalidateLocal);
    } catch {
      invalidateLinked = invalidateLocal;
    }
  }
  for (const id of ids.flat()) if (id != null) invalidateLinked(String(id));
}

/* ---- helpers ------------------------------------------------------------- */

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

function urls(now) {
  return (path) => {
    try {
      return D.signUrl(path, now) || null;
    } catch {
      return null;
    }
  };
}

async function blockedEitherWay(a, b, cache) {
  const get = async (id) => {
    if (cache && cache.has(id)) return cache.get(id);
    const set = await D.blockedSet(id);
    if (cache) cache.set(id, set);
    return set || new Set();
  };
  const [sa, sb] = await Promise.all([get(String(a)), get(String(b))]);
  return sa.has(String(b)) || sb.has(String(a));
}

/** May `viewerId` see `ownerId`'s stories right now? */
async function canSeeOwner(viewerId, ownerId, { settings = null, blockCache = null } = {}) {
  if (String(viewerId) === String(ownerId)) return true;
  if (D.isBanned(ownerId)) return false;
  if (!(await D.isFriend(viewerId, ownerId))) return false;
  if (await blockedEitherWay(viewerId, ownerId, blockCache)) return false;
  const row = settings || (await D.store.settingsOf([ownerId])).get(String(ownerId));
  return M.canSee({ viewerId, ownerId, isFriend: true, blocked: false, hidden: M.hiddenFrom(row, viewerId) });
}

/** Everyone (besides the owner) who may see `ownerId`'s stories. */
async function audienceOf(ownerId, { settings = null } = {}) {
  const friends = (await D.friendsOf(ownerId)) || [];
  if (!friends.length) return [];
  const row = settings || (await D.store.settingsOf([ownerId])).get(String(ownerId));
  const cache = new Map();
  const out = [];
  for (const f of friends) {
    if (M.hiddenFrom(row, f)) continue;
    if (await blockedEitherWay(ownerId, f, cache)) continue;
    out.push(String(f));
  }
  return out;
}

const isClose = (row) => CF.audienceOf(row) === "close";

/** Yakın arkadaşlar: may `viewerId` see this row's audience (owner-level check done)? */
async function audienceOk(viewerId, row) {
  if (!isClose(row) || String(viewerId) === String(row.user_id)) return true;
  return D.closeFriends().isListed(row.user_id, viewerId);
}

/** Who gets the sockets / notices of this row: everyone for "all", the list for "close". */
async function audienceForRow(row, base = null) {
  const all = base || (await audienceOf(row.user_id));
  if (!isClose(row)) return all;
  const list = new Set((await D.closeFriends().listIds(row.user_id)).map((x) => String(x).toLowerCase()));
  return all.filter((id) => list.has(String(id).toLowerCase()));
}

/** The owner's active close stories (lib/closeFriends: list changes add / remove their rings). */
async function activeCloseStoryIds(ownerId) {
  if (!D.store.ready()) return [];
  const rows = await D.store.activeByUsers([String(ownerId)], new Date(D.now()).toISOString());
  return rows.filter((r) => M.isActive(r, D.now()) && isClose(r)).map((r) => r.id);
}

/** A story the caller may see (any owner), else 404. */
async function visibleStory(me, storyId) {
  if (!M.isUuid(storyId)) throw svcError("not_found", 404);
  const row = await D.store.getStory(storyId);
  if (!row || !M.isActive(row, D.now())) throw svcError("not_found", 404);
  if (!(await canSeeOwner(me, row.user_id))) throw svcError("not_found", 404);
  if (!(await audienceOk(me, row))) throw svcError("not_found", 404);
  return row;
}

async function ownStory(me, storyId, { activeOnly = true } = {}) {
  if (!M.isUuid(storyId)) throw svcError("not_found", 404);
  const row = await D.store.getStory(storyId);
  if (!row || String(row.user_id) !== String(me)) throw svcError("not_found", 404);
  if (activeOnly && !M.isActive(row, D.now())) throw svcError("not_found", 404);
  return row;
}

function notReadyFeed() {
  return { ready: false, me: { stories: [] }, people: [] };
}

/* ---- reads --------------------------------------------------------------- */

async function buildFeed(me) {
  const now = D.now();
  const nowIso = new Date(now).toISOString();
  const friendIds = ((await D.friendsOf(me)) || []).map(String).filter((id) => id !== String(me));
  const rows = await D.store.activeByUsers([String(me), ...friendIds], nowIso);
  const byOwner = new Map();
  for (const r of rows) {
    if (!M.isActive(r, now)) continue;
    const k = String(r.user_id);
    if (!byOwner.has(k)) byOwner.set(k, []);
    byOwner.get(k).push(r);
  }
  const ownRows = M.sortStories(byOwner.get(String(me)) || []);
  byOwner.delete(String(me));

  const owners = [...byOwner.keys()];
  const settings = owners.length ? await D.store.settingsOf(owners) : new Map();
  const blockCache = new Map();
  const visibleOwners = [];
  for (const o of owners) {
    if (D.isBanned(o)) continue;
    if (M.hiddenFrom(settings.get(o), me)) continue;
    if (await blockedEitherWay(me, o, blockCache)) continue;
    visibleOwners.push(o);
  }
  // Yakın arkadaşlar: drop close stories of owners whose list does not have me.
  const closeOwners = visibleOwners.filter((o) => byOwner.get(o).some(isClose));
  if (closeOwners.length) {
    const listing = await D.closeFriends().ownersListing(me, closeOwners);
    for (const o of closeOwners) {
      if (listing.has(String(o).toLowerCase())) continue;
      byOwner.set(o, byOwner.get(o).filter((r) => !isClose(r)));
    }
  }
  for (let i = visibleOwners.length - 1; i >= 0; i -= 1) if (!byOwner.get(visibleOwners[i]).length) visibleOwners.splice(i, 1);
  const theirIds = visibleOwners.flatMap((o) => byOwner.get(o).map((r) => r.id));
  const [views, mutes, people, ownViews] = await Promise.all([
    theirIds.length ? D.store.viewsBy(me, theirIds) : [],
    visibleOwners.length ? D.store.mutesOf(me) : [],
    visibleOwners.length ? D.store.usersByIds(visibleOwners) : new Map(),
    ownRows.length ? D.store.viewsOf(ownRows.map((r) => r.id)) : [],
  ]);
  const viewOf = new Map(views.map((v) => [String(v.story_id), v]));
  const muted = new Set(mutes.map(String));
  const counts = new Map();
  for (const v of ownViews) counts.set(String(v.story_id), (counts.get(String(v.story_id)) || 0) + 1);
  const sign = urls(now);

  const list = [];
  for (const o of visibleOwners) {
    const user = M.publicUser(people.get(o));
    if (!user) continue; // deleted account
    const stories = M.sortStories(byOwner.get(o)).map((r) => M.storyJson(r, { urls: sign, view: viewOf.get(String(r.id)) || null }));
    list.push(M.personEntry(user, stories, { muted: muted.has(o) }));
  }
  return {
    ready: true,
    me: { stories: ownRows.map((r) => M.storyJson(r, { urls: sign, own: true, viewCount: counts.get(String(r.id)) || 0 })) },
    people: M.orderPeople(list),
  };
}

/** GET /feed. Cached 15 s per user; a stale copy (<= 2 min) answers while the database is busy. */
async function feed(me) {
  const now = D.now();
  if (!D.store.ready(now)) return notReadyFeed();
  const key = String(me);
  const hit = feedCache.get(key);
  if (hit && now - hit.at < M.FEED_TTL_MS) return hit.data;
  try {
    const data = await buildFeed(me);
    feedCache.set(key, { at: now, data });
    if (feedCache.size > 20000) feedCache.delete(feedCache.keys().next().value);
    return data;
  } catch (err) {
    if (err?.code === "not_ready") return notReadyFeed();
    if (hit && now - hit.at < 120000 && err?.code === "db_busy") return hit.data;
    throw err;
  }
}

/** GET /user/:userId: that person's active stories (self or a visible friend), else 404. */
async function userStories(me, userId) {
  if (!M.isUuid(userId)) throw svcError("not_found", 404);
  const now = D.now();
  if (!D.store.ready(now)) return { ready: false, user: null, stories: [] };
  const own = String(userId) === String(me);
  if (!own && !(await canSeeOwner(me, userId))) throw svcError("not_found", 404);
  let rows = M.sortStories((await D.store.activeByUsers([String(userId)], new Date(now).toISOString())).filter((r) => M.isActive(r, now)));
  if (!own && rows.some(isClose) && !(await D.closeFriends().isListed(userId, me))) rows = rows.filter((r) => !isClose(r));
  if (!own && !rows.length) throw svcError("not_found", 404);
  const sign = urls(now);
  const users = await D.store.usersByIds([String(userId)]);
  const user = M.publicUser(users.get(String(userId)));
  if (!own && !user) throw svcError("not_found", 404);
  let stories;
  if (own) {
    const views = rows.length ? await D.store.viewsOf(rows.map((r) => r.id)) : [];
    const counts = new Map();
    for (const v of views) counts.set(String(v.story_id), (counts.get(String(v.story_id)) || 0) + 1);
    stories = rows.map((r) => M.storyJson(r, { urls: sign, own: true, viewCount: counts.get(String(r.id)) || 0 }));
  } else {
    const views = await D.store.viewsBy(me, rows.map((r) => r.id));
    const viewOf = new Map(views.map((v) => [String(v.story_id), v]));
    const muted = new Set((await D.store.mutesOf(me)).map(String));
    stories = rows.map((r) => M.storyJson(r, { urls: sign, view: viewOf.get(String(r.id)) || null }));
    return { ready: true, user, stories, muted: muted.has(String(userId)) };
  }
  return { ready: true, user, stories, muted: false };
}

/* ---- create -------------------------------------------------------------- */

async function presenceOf(userId) {
  const { data, error } = await D.db().from("user_presence").select("app_name, app_type, display_name, started_at, is_manual").eq("user_id", userId).maybeSingle();
  if (error) return null;
  return data || null;
}

async function streakSnapshot(me, body) {
  const peerId = body.peerId;
  if (peerId === String(me).toLowerCase()) throw svcError("bad_peer", 400);
  if (!(await D.isFriend(me, peerId))) throw svcError("streak_unavailable", 409);
  if (await blockedEitherWay(me, peerId)) throw svcError("streak_unavailable", 409);
  const SM = require("../dmStreaks/model");
  const k = SM.pairKey(me, peerId);
  const { data, error } = await D.db()
    .from("shared_streaks")
    .select("user_a, user_b, count, best, last_day, a_day, b_day, started_on, broken_count, restore_until")
    .eq("user_a", k.user_a)
    .eq("user_b", k.user_b)
    .maybeSingle();
  if (error || !data) throw svcError("streak_unavailable", 409);
  const view = SM.viewFor(data, me, { now: D.now() });
  if (!view || !(view.count > 0) || view.status === "broken") throw svcError("streak_unavailable", 409);
  const peer = M.publicUser((await D.store.usersByIds([peerId])).get(String(peerId)));
  if (!peer) throw svcError("streak_unavailable", 409);
  return {
    peerId,
    count: view.count,
    best: view.best,
    tier: view.tier,
    startedOn: view.startedOn || null,
    nextMilestone: view.nextMilestone || null,
    peer,
  };
}

async function badgeSnapshot(me, body) {
  const { data, error } = await D.db()
    .from("user_special_badges")
    .select("badge_id, serial, granted_at, revoked_at")
    .eq("user_id", me)
    .eq("badge_id", body.badgeId)
    .is("revoked_at", null)
    .maybeSingle();
  if (error || !data) throw svcError("badge_unavailable", 409);
  let cat = null;
  try {
    const rows = await require("../specialBadges").catalog();
    cat = (rows || []).find((r) => r?.id === body.badgeId) || null;
  } catch {
    cat = null;
  }
  if (cat && cat.active === false) throw svcError("badge_unavailable", 409);
  return {
    badgeId: body.badgeId,
    name: cat?.name || null,
    tier: cat?.tier || null,
    serial: data.serial ?? null,
    holders: cat ? Number(cat.holders) || 0 : null,
    grantedAt: data.granted_at || null,
  };
}

async function nowSnapshot(me, body) {
  const presence = await presenceOf(me);
  const out = M.nowBodyFrom(presence, body);
  if (!out) throw svcError("nothing_playing", 409);
  return out;
}

/**
 * Step 1 of a create (before any media work): readiness, kind, body (+ server snapshot for
 * streak / badge / now), limits. Returns a plan { id, kind, body }.
 */
async function prepare(me, meta, { hasFile = false, fileKind = null } = {}) {
  const now = D.now();
  if (!D.store.ready(now)) throw svcError("not_ready", 503);
  const kind = meta?.kind;
  if (!M.KINDS.includes(kind)) throw svcError("bad_kind", 400);
  const isMedia = M.MEDIA_KINDS.includes(kind);
  if (isMedia && !hasFile) throw svcError("file_required", 400);
  if (!isMedia && hasFile) throw svcError("unexpected_file", 400);
  if (isMedia && fileKind !== kind) throw svcError("unsupported_media", 415);
  const norm = M.normalizeBody(kind, meta.body, { now });
  if (!norm.ok) throw svcError(norm.code, norm.code === "too_complex" ? 413 : 400);
  if (meta.audience != null && !CF.AUDIENCES.includes(meta.audience)) throw svcError("bad_audience", 400);
  const audience = CF.normalizeAudience(meta.audience);
  // A close story needs the list (and the stories.audience column): before the migration it is 503.
  if (audience === "close" && (!D.closeFriends().ready() || !D.store.audienceReady())) throw svcError("not_ready", 503);
  await checkLimits(me, now);
  let body = norm.body;
  const layers = body.layers || null;
  if (body.year === true) {
    // Descall Yılın card: only the owner of a ready recap, only while it is shown.
    if (!(await require("../yearRecap").hasReady(me).catch(() => false))) throw svcError("year_unavailable", 409);
    body = { ...body, year: require("../yearRecap/model").YEAR };
  }
  if (kind === "streak") body = await streakSnapshot(me, body);
  else if (kind === "badge") body = await badgeSnapshot(me, body);
  else if (kind === "now") body = await nowSnapshot(me, body);
  let mentions = [];
  if (layers) {
    const snap = await snapshotStickers(me, layers, { audience });
    mentions = snap.mentions;
    if (snap.layers.length) body = { ...body, layers: snap.layers };
    else {
      body = { ...body };
      delete body.layers;
    }
  }
  return { id: crypto.randomUUID(), kind, body, mentions, audience };
}

/**
 * Story editor stickers that show live data are filled in by the server, never from the client:
 * Bahset (only an accepted friend who can see the story; name from the database; at most 10),
 * Şu an (the live activity), Seri (the live DM streak), Rozet (a held special badge). A mention
 * that does not qualify is dropped; Şu an / Seri / Rozet that is no longer true fails the create
 * with the same code as the card of that kind.
 */
async function snapshotStickers(me, layers, { audience = "all" } = {}) {
  const out = [];
  const mentions = [];
  let settings = null;
  // A close story can only mention people on the list (anyone else could not open it).
  let closeList = null;
  const blockCache = new Map();
  for (const l of layers) {
    if (l.type !== "sticker") {
      out.push(l);
      continue;
    }
    if (l.kind === "mention") {
      const uid = String(l.userId).toLowerCase();
      if (uid === String(me).toLowerCase() || mentions.includes(uid) || mentions.length >= MAX_MENTIONS) continue;
      if (!(await D.isFriend(me, uid))) continue;
      if (await blockedEitherWay(me, uid, blockCache)) continue;
      if (!settings) settings = (await D.store.settingsOf([me])).get(String(me)) || null;
      if (M.hiddenFrom(settings, uid)) continue;
      if (audience === "close") {
        if (!closeList) closeList = new Set((await D.closeFriends().listIds(me)).map((x) => String(x).toLowerCase()));
        if (!closeList.has(uid)) continue;
      }
      const u = M.publicUser((await D.store.usersByIds([uid])).get(uid));
      if (!u) continue;
      mentions.push(uid);
      out.push({ ...l, userId: uid, name: LY.cleanText(u.displayName || u.username || "", 40) });
    } else if (l.kind === "now") {
      const snap = await nowSnapshot(me, { type: l.act, subtitle: l.subtitle });
      out.push({ ...l, act: snap.type, title: snap.title, subtitle: snap.subtitle });
    } else if (l.kind === "streak") {
      const snap = await streakSnapshot(me, { peerId: l.peerId });
      out.push({ ...l, count: snap.count, tier: snap.tier, peerName: LY.cleanText(snap.peer?.displayName || snap.peer?.username || "", 40) });
    } else if (l.kind === "badge") {
      const snap = await badgeSnapshot(me, { badgeId: l.badgeId });
      out.push({ ...l, ...(snap.name ? { name: LY.cleanText(snap.name, 40) } : {}), ...(snap.tier ? { tier: snap.tier } : {}), ...(Number(snap.serial) > 0 ? { serial: Math.floor(Number(snap.serial)) } : {}) });
    } else out.push(l);
  }
  return { layers: out, mentions };
}

async function checkLimits(me, now) {
  const nowIso = new Date(now).toISOString();
  const [active, today] = await Promise.all([
    D.store.countActive(me, nowIso),
    D.store.countCreatedSince(me, new Date(now - M.DAY_MS).toISOString()),
  ]);
  if (active >= M.LIMITS.maxActive) throw svcError("too_many", 409, { limit: M.LIMITS.maxActive });
  if (today >= M.LIMITS.maxPerDay) throw svcError("daily_limit", 429, { limit: M.LIMITS.maxPerDay });
}

/**
 * Step 2: store media (processed by lib/stories/media.js and checked by media safety in the
 * route), insert the row, tell the audience. `media` = { buffer, mimeType, width, height,
 * durationMs, thumb } for photo / video. Returns { story, paths: { media, thumb } }.
 */
async function commit(me, plan, media = null) {
  const now = D.now();
  await checkLimits(me, now); // again: another create may have finished meanwhile
  const id = plan.id;
  const paths = { media: null, thumb: null };
  if (media) {
    const ext = media.mimeType === "video/mp4" ? "mp4" : "webp";
    paths.media = `stories/${me}/${id}.${ext}`;
    await D.store.uploadObject(paths.media, media.buffer, media.mimeType);
    if (media.thumb) {
      paths.thumb = `stories/${me}/${id}-t.webp`;
      try {
        await D.store.uploadObject(paths.thumb, media.thumb, "image/webp");
      } catch {
        paths.thumb = null; // the story works without a thumbnail
      }
    }
  }
  const createdIso = new Date(now).toISOString();
  let row;
  try {
    row = await D.store.insertStory({
      id,
      user_id: me,
      kind: plan.kind,
      media_path: paths.media,
      thumb_path: paths.thumb,
      media_type: media ? media.mimeType : null,
      width: media?.width ?? null,
      height: media?.height ?? null,
      duration_ms: media?.durationMs ?? null,
      body: plan.body,
      audience: CF.normalizeAudience(plan.audience),
      created_at: createdIso,
      expires_at: M.expiresAtFor(now),
      deleted_at: null,
    });
  } catch (err) {
    await D.store.removeObjects([paths.media, paths.thumb]);
    throw err;
  }
  // Descall Yılın: stories are deleted after 24 h, so the period's count is kept apart.
  require("../yearRecap").noteStory(me, now);
  if (plan.body?.year) require("../yearRecap").mark(me, "shared").catch(() => {});
  const audience = await audienceForRow({ ...row, user_id: row.user_id || me, audience: row.audience || CF.normalizeAudience(plan.audience) }).catch(() => []);
  invalidate(me, audience);
  emit([me, ...audience], "story:new", { userId: String(me) });
  try {
    D.sweepWake(Date.parse(row.expires_at));
  } catch {
    /* sweeper optional */
  }
  void Promise.resolve()
    .then(async () => {
      const owner = (await D.store.usersByIds([String(me)])).get(String(me)) || { id: me };
      const aud = new Set(audience.map(String));
      const mentioned = (plan.mentions || []).filter((id) => aud.has(String(id)));
      if (mentioned.length && typeof D.notify.onMention === "function") await D.notify.onMention({ owner, story: row, userIds: mentioned }).catch(() => {});
      if (mentioned.length) void DC.sendMentionCards({ owner, row, userIds: mentioned });
      return D.notify.onNew({ owner, story: row, audience: audience.filter((id) => !mentioned.includes(String(id))) });
    })
    .catch(() => {});
  return { story: M.storyJson({ ...row, audience: row.audience || CF.normalizeAudience(plan.audience) }, { urls: urls(now), own: true, viewCount: 0 }), paths };
}

/* ---- delete / view / react / reply ---------------------------------------- */

async function remove(me, storyId) {
  if (!D.store.ready()) throw svcError("not_ready", 503);
  const row = await ownStory(me, storyId, { activeOnly: false });
  if (row.deleted_at) return { ok: true };
  const paths = [row.media_path, row.thumb_path];
  await D.store.markDeleted(row.id, new Date(D.now()).toISOString());
  await D.store.removeObjects(paths);
  const audience = await audienceForRow(row).catch(() => []);
  invalidate(me, audience);
  emit([me, ...audience], "story:deleted", { userId: String(me), storyId: row.id });
  return { ok: true };
}

/** Media safety took this object down: the stories using it are deleted like an owner delete. */
async function takeDownMedia(path) {
  if (typeof path !== "string" || !path.startsWith("stories/")) return 0;
  let rows = [];
  try {
    rows = await D.store.byMediaPath(path);
  } catch {
    return 0;
  }
  let n = 0;
  for (const row of rows) {
    if (row.deleted_at) continue;
    try {
      const others = [row.media_path, row.thumb_path].filter((p) => p && p !== path);
      await D.store.markDeleted(row.id, new Date(D.now()).toISOString());
      await D.store.removeObjects(others);
      const audience = await audienceForRow(row).catch(() => []);
      invalidate(row.user_id, audience);
      emit([row.user_id, ...audience], "story:deleted", { userId: String(row.user_id), storyId: row.id });
      n += 1;
    } catch (err) {
      D.log.warn("[stories] take down failed:", err?.message || err);
    }
  }
  return n;
}

async function viewerUser(me) {
  return (await D.store.usersByIds([String(me)])).get(String(me)) || { id: me };
}

/** POST /:id/view: idempotent; own stories are not recorded. */
async function view(me, storyId) {
  if (!D.store.ready()) throw svcError("not_ready", 503);
  const row = await visibleStory(me, storyId);
  if (String(row.user_id) === String(me)) return { ok: true, own: true };
  const { created } = await D.store.ensureView(row.id, me, new Date(D.now()).toISOString());
  if (created) {
    invalidate(me, row.user_id);
    emit([row.user_id], "story:viewed", { storyId: row.id, viewer: M.publicUser(await viewerUser(me)), reaction: null, replied: false });
  }
  return { ok: true, created };
}

async function ownerContext(row) {
  const [settingsMap, people] = await Promise.all([D.store.settingsOf([row.user_id]), D.store.usersByIds([String(row.user_id)])]);
  return { settings: M.settingsView(settingsMap.get(String(row.user_id))), owner: people.get(String(row.user_id)) || { id: row.user_id } };
}

function dmError(err) {
  const code = String(err?.code || "not_sent").toLowerCase();
  const status = Number(err?.status) || 502;
  return svcError(code === "not_friends" || code === "blocked" ? "not_found" : code, code === "not_friends" || code === "blocked" ? 404 : status);
}

/** POST /:id/react { reaction }. */
async function react(me, storyId, reaction, { io = null } = {}) {
  if (!D.store.ready()) throw svcError("not_ready", 503);
  if (!M.isReaction(reaction)) throw svcError("bad_reaction", 400);
  const row = await visibleStory(me, storyId);
  if (String(row.user_id) === String(me)) throw svcError("own_story", 400);
  const nowIso = new Date(D.now()).toISOString();
  await D.store.ensureView(row.id, me, nowIso);
  await D.store.updateView(row.id, me, { reaction });
  const [ctx, meUser] = await Promise.all([ownerContext(row), viewerUser(me)]);
  invalidate(me, row.user_id);
  emit([row.user_id], "story:viewed", { storyId: row.id, viewer: M.publicUser(meUser), reaction, replied: false });
  let dm = false;
  let count = 1;
  if (ctx.settings.replies !== "off") {
    try {
      // Draft A "Mini hikâye": a reaction right after my last reaction to this story folds into
      // that DM (×N) instead of a new message (lib/stories/dmCards.js).
      const sent = await DC.sendReaction({ io, me: String(me), row, reaction });
      dm = Boolean(sent?.dm);
      if (sent?.merged) count = sent.count || 2;
    } catch (err) {
      D.log.warn("[stories] reaction DM not sent:", err?.code || err?.message || err);
    }
  }
  void D.notify.onReaction({ owner: { ...ctx.owner, id: row.user_id }, from: { ...meUser, id: me }, story: row, reaction });
  return { ok: true, reaction, dm, ...(count > 1 ? { count } : {}) };
}

/** POST /:id/reply { text }: a DM to the owner through the normal DM path. */
async function reply(me, storyId, text, { io = null } = {}) {
  if (!D.store.ready()) throw svcError("not_ready", 503);
  const clean = M.cleanReply(text);
  if (!clean) throw svcError("bad_text", 400);
  const row = await visibleStory(me, storyId);
  if (String(row.user_id) === String(me)) throw svcError("own_story", 400);
  const ctx = await ownerContext(row);
  if (ctx.settings.replies === "off") throw svcError("replies_off", 403);
  let out;
  try {
    out = await D.actions().reply(io || D.io(), String(me), {
      conv: `dm:${row.user_id}`,
      text: clean,
      replyTo: await DC.replyMarkFor(row),
      markRead: false,
    });
  } catch (err) {
    throw dmError(err);
  }
  const nowIso = new Date(D.now()).toISOString();
  await D.store.ensureView(row.id, me, nowIso);
  await D.store.updateView(row.id, me, { replied: true });
  const meUser = await viewerUser(me);
  invalidate(me, row.user_id);
  const prev = await D.store.getView(row.id, me).catch(() => null);
  emit([row.user_id], "story:viewed", { storyId: row.id, viewer: M.publicUser(meUser), reaction: prev?.reaction || null, replied: true });
  void D.notify.onReply({ owner: { ...ctx.owner, id: row.user_id }, from: { ...meUser, id: me }, story: row, text: clean });
  return { ok: true, messageId: out?.messageId || null };
}

/** GET /:id/viewers (owner only). */
async function viewers(me, storyId) {
  if (!D.store.ready()) throw svcError("not_ready", 503);
  const row = await ownStory(me, storyId, { activeOnly: true });
  const views = await D.store.viewsOf([row.id]);
  const people = await D.store.usersByIds(views.map((v) => v.viewer_id));
  const list = views
    .map((v) => ({ user: M.publicUser(people.get(String(v.viewer_id))), viewedAt: v.viewed_at, reaction: v.reaction || null, replied: Boolean(v.replied) }))
    .filter((v) => v.user)
    .sort((a, b) => Date.parse(b.viewedAt) - Date.parse(a.viewedAt));
  return {
    count: list.length,
    reactions: list.filter((v) => v.reaction).length,
    replies: list.filter((v) => v.replied).length,
    viewers: list,
  };
}

/** GET /:id/thumb: owner, or the viewer who replied / reacted (the two people of that DM). */
async function thumb(me, storyId) {
  if (!D.store.ready()) throw svcError("not_ready", 503);
  if (!M.isUuid(storyId)) throw svcError("not_found", 404);
  const row = await D.store.getStory(storyId);
  const now = D.now();
  if (!row || !M.isActive(row, now)) throw svcError("not_found", 404);
  if (String(row.user_id) !== String(me)) {
    const v = await D.store.getView(row.id, me);
    if (!v || !(v.replied || v.reaction)) throw svcError("not_found", 404);
    if (await blockedEitherWay(me, row.user_id)) throw svcError("not_found", 404);
    if (!(await audienceOk(me, row))) throw svcError("not_found", 404);
  }
  const path = row.thumb_path || (row.kind === "photo" ? row.media_path : null);
  return { url: path ? urls(now)(path) : null, kind: row.kind, expiresAt: new Date(Date.parse(row.expires_at)).toISOString() };
}

/* ---- interactive stickers (draft A) --------------------------------------- */

function stickerOf(row, stickerId) {
  const layers = Array.isArray(row?.body?.layers) ? row.body.layers : [];
  return layers.find((l) => l && l.type === "sticker" && l.id === stickerId) || null;
}

/** What this backend can do for the stickers (a newer viewer shows Vazgeç / Hatırlat only then). */
const stickerFeatures = () => ({ leave: true, remind: REM.ready() });

/**
 * Stickers polish (18 Dec 2026): what a viewer sees besides the totals. Voice invites get up to
 * three faces (the viewer first when they joined, then their own friends among the joiners;
 * never a stranger's face) and `remind` (a reminder is set); countdowns they asked to be
 * reminded about read { kind: "countdown", mine: true }.
 */
async function decorateForViewer(me, row, rows, out) {
  const layers = Array.isArray(row.body?.layers) ? row.body.layers : [];
  const voice = layers.filter((l) => l && l.type === "sticker" && l.kind === "voice" && out[l.id]);
  const countdowns = layers.filter((l) => l && l.type === "sticker" && l.kind === "countdown");
  if (voice.length && rows.some((r) => r.kind === "voice")) {
    const friends = new Set(((await D.friendsOf(me).catch(() => [])) || []).map(String));
    const pick = new Map();
    for (const s of voice) {
      const joiners = rows.filter((r) => r.sticker_id === s.id).map((r) => String(r.user_id));
      const ids = [...joiners.filter((id) => id === String(me)), ...joiners.filter((id) => id !== String(me) && friends.has(id))].slice(0, 3);
      pick.set(s.id, ids);
    }
    const all = [...new Set([...pick.values()].flat())];
    const people = all.length ? await D.store.usersByIds(all).catch(() => new Map()) : new Map();
    for (const [id, ids] of pick) out[id].faces = ids.map((u) => M.publicUser(people.get(u))).filter(Boolean);
  }
  if ((voice.length || countdowns.length) && REM.ready()) {
    const mine = await REM.mineOn(row.id, me).catch(() => new Set());
    for (const s of voice) out[s.id].remind = mine.has(s.id);
    for (const s of countdowns) out[s.id] = { kind: "countdown", mine: mine.has(s.id) };
  }
  return out;
}

async function resultsFor(me, row, { owner }) {
  const rows = await D.store.responsesOf(row.id);
  let users = new Map();
  if (owner && rows.length) users = await D.store.usersByIds([...new Set(rows.map((r) => String(r.user_id)))]);
  const out = LY.summarize(row.body?.layers, rows, { viewerId: owner ? null : me, owner, users, publicUser: M.publicUser });
  return owner ? out : decorateForViewer(me, row, rows, out);
}

/** Countdown "Hatırlat": { remind: true } sets a reminder at its end (no answer row). */
async function remindCountdown(me, row, sticker, input, { off = false } = {}) {
  if (!REM.ready()) throw svcError("not_ready", 503);
  if (off || input?.remind === false) await REM.remove(row.id, sticker.id, me);
  else {
    if (input?.remind !== true) throw svcError("bad_answer", 400);
    const at = VI.remindPlan(sticker, row, { now: D.now() });
    if (!at) throw svcError("ended", 409);
    await REM.upsert({ story_id: row.id, sticker_id: sticker.id, user_id: me, owner_id: row.user_id, kind: "countdown", title: LY.cleanText(sticker.title || "", 80) || null, remind_at: at });
  }
  const mine = await REM.mineOn(row.id, me);
  const result = { kind: "countdown", mine: mine.has(sticker.id) };
  return { ok: true, stickerId: sticker.id, result, results: { [sticker.id]: result }, features: stickerFeatures() };
}

/** POST /:id/stickers/:stickerId: a viewer answers a poll / slider / question / voice invite. */
async function respond(me, storyId, stickerId, input) {
  if (!D.store.ready()) throw svcError("not_ready", 503);
  if (typeof stickerId !== "string" || !/^[a-z0-9]{1,16}$/.test(stickerId)) throw svcError("not_found", 404);
  const row = await visibleStory(me, storyId);
  if (String(row.user_id) === String(me)) throw svcError("own_story", 400);
  const sticker = stickerOf(row, stickerId);
  if (sticker && sticker.kind === "countdown") return remindCountdown(me, row, sticker, input);
  if (!D.store.stickersReady()) throw svcError("not_ready", 503);
  if (!sticker || !LY.RESPONSE_KINDS.includes(sticker.kind)) throw svcError("not_found", 404);
  const ans = LY.normalizeAnswer(sticker, input);
  if (!ans.ok) throw svcError(ans.code, 400);
  const now = D.now();
  const hint = typeof input?.startsAt === "string" ? input.startsAt : null;
  if (sticker.kind === "voice" && VI.phaseOf(VI.startMs(sticker, row, hint), now) === "ended") throw svcError("ended", 409);
  const nowIso = new Date(now).toISOString();
  await D.store.ensureView(row.id, me, nowIso);
  await D.store.upsertResponse({ story_id: row.id, sticker_id: stickerId, user_id: me, ...ans.row, updated_at: nowIso }, nowIso);
  if (sticker.kind === "voice") {
    const at = VI.remindPlan(sticker, row, { hint, now });
    if (at && REM.ready()) {
      await REM.upsert({ story_id: row.id, sticker_id: stickerId, user_id: me, owner_id: row.user_id, kind: "voice", title: LY.cleanText(sticker.title || "", 80) || null, remind_at: at }).catch((err) => {
        if (err?.code !== "not_ready") D.log.warn("[stories] voice reminder not set:", err?.code || err?.message || err);
      });
    }
  }
  emit([row.user_id], "story:sticker", { storyId: row.id, stickerId });
  if (sticker.kind === "question" || sticker.kind === "voice") void sendStickerCardFor(me, row, sticker, ans.row);
  const results = await resultsFor(me, row, { owner: false });
  if (sticker.kind === "voice") {
    const total = results[stickerId]?.total || 1;
    void Promise.all([ownerContext(row), viewerUser(me)])
      .then(([ctx, meUser]) => VI.onJoin({ owner: { ...ctx.owner, id: row.user_id }, from: { ...meUser, id: me }, story: row, sticker, total }))
      .catch(() => {});
  }
  return { ok: true, stickerId, result: results[stickerId] || null, results, features: stickerFeatures() };
}

/**
 * DELETE /:id/stickers/:stickerId: take your own answer back (Vazgeç on a voice invite, the
 * countdown reminder off; also works for a poll / slider / question answer). Idempotent.
 */
async function unrespond(me, storyId, stickerId) {
  if (!D.store.ready()) throw svcError("not_ready", 503);
  if (typeof stickerId !== "string" || !/^[a-z0-9]{1,16}$/.test(stickerId)) throw svcError("not_found", 404);
  const row = await visibleStory(me, storyId);
  if (String(row.user_id) === String(me)) throw svcError("own_story", 400);
  const sticker = stickerOf(row, stickerId);
  if (sticker && sticker.kind === "countdown") return remindCountdown(me, row, sticker, null, { off: true });
  if (!sticker || !LY.RESPONSE_KINDS.includes(sticker.kind)) throw svcError("not_found", 404);
  if (!D.store.stickersReady()) throw svcError("not_ready", 503);
  await D.store.deleteResponse(row.id, stickerId, me);
  if (sticker.kind === "voice") await REM.remove(row.id, stickerId, me).catch(() => {});
  emit([row.user_id], "story:sticker", { storyId: row.id, stickerId });
  const results = await resultsFor(me, row, { owner: false });
  return { ok: true, stickerId, result: results[stickerId] || null, results, features: stickerFeatures() };
}

/** Draft A "Mini hikâye": a question answer / voice join also reaches the owner as a DM card. */
async function sendStickerCardFor(me, row, sticker, answer) {
  try {
    const [ctx, meUser] = await Promise.all([ownerContext(row), viewerUser(me)]);
    await DC.sendStickerCard({ me: { ...meUser, id: me }, row, sticker, answer, repliesOff: ctx.settings.replies === "off" });
  } catch (err) {
    D.log.warn("[stories] sticker card skipped:", err?.message || err);
  }
}

/** GET /:id/stickers: totals for a viewer (+ their own answers), everything for the owner. */
async function stickerResults(me, storyId) {
  if (!D.store.ready()) throw svcError("not_ready", 503);
  const row = await visibleStory(me, storyId);
  const owner = String(row.user_id) === String(me);
  if (!D.store.stickersReady()) return { ready: false, owner, results: {}, features: stickerFeatures() };
  try {
    return { ready: true, owner, results: await resultsFor(me, row, { owner }), features: stickerFeatures() };
  } catch (err) {
    if (err?.code === "not_ready") return { ready: false, owner, results: {}, features: stickerFeatures() };
    throw err;
  }
}

/* ---- settings / mutes ---------------------------------------------------- */

async function getSettings(me) {
  if (!D.store.ready()) return { ready: false, ...M.settingsView(null) };
  try {
    const row = (await D.store.settingsOf([me])).get(String(me));
    return { ready: true, ...M.settingsView(row) };
  } catch (err) {
    if (err?.code === "not_ready") return { ready: false, ...M.settingsView(null) };
    throw err;
  }
}

async function saveSettings(me, input) {
  if (!D.store.ready()) throw svcError("not_ready", 503);
  const c = M.cleanSettings(input, { selfId: me });
  if (!c.ok) throw svcError(c.code, 400);
  const before = M.settingsView((await D.store.settingsOf([me])).get(String(me)));
  const row = await D.store.saveSettings(me, c.patch, new Date(D.now()).toISOString());
  const after = M.settingsView(row);
  if (c.patch.hide_from) {
    const was = new Set(before.hideFrom.map((x) => x.toLowerCase()));
    const is = new Set(after.hideFrom.map((x) => x.toLowerCase()));
    const newlyHidden = [...is].filter((x) => !was.has(x));
    const newlyShown = [...was].filter((x) => !is.has(x));
    invalidate(me, newlyHidden, newlyShown);
    if (newlyHidden.length || newlyShown.length) {
      const nowIso = new Date(D.now()).toISOString();
      const mine = await D.store.activeByUsers([String(me)], nowIso).catch(() => []);
      if (mine.length) {
        const list = mine.some(isClose) ? new Set((await D.closeFriends().listIds(me).catch(() => [])).map((x) => String(x).toLowerCase())) : new Set();
        for (const r of mine) emit(isClose(r) ? newlyHidden.filter((id) => list.has(String(id).toLowerCase())) : newlyHidden, "story:deleted", { userId: String(me), storyId: r.id });
        const shown = [];
        for (const f of newlyShown) if (await canSeeOwner(f, me, { settings: row }).catch(() => false)) shown.push(f);
        emit(shown, "story:new", { userId: String(me) });
      }
    }
  }
  return { ready: true, ...after };
}

async function setMute(me, userId, on) {
  if (!D.store.ready()) throw svcError("not_ready", 503);
  if (!M.isUuid(userId) || String(userId).toLowerCase() === String(me).toLowerCase()) throw svcError("bad_id", 400);
  const nowIso = new Date(D.now()).toISOString();
  if (on) await D.store.addMute(me, userId.toLowerCase(), nowIso);
  else await D.store.removeMute(me, userId.toLowerCase());
  invalidate(me);
  return { ok: true, userId: userId.toLowerCase(), muted: Boolean(on) };
}

module.exports = {
  svcError,
  configure,
  invalidate,
  canSeeOwner,
  audienceOf,
  audienceForRow,
  activeCloseStoryIds,
  feed,
  userStories,
  prepare,
  commit,
  remove,
  takeDownMedia,
  view,
  react,
  reply,
  viewers,
  thumb,
  respond,
  unrespond,
  stickerResults,
  snapshotStickers,
  getSettings,
  saveSettings,
  setMute,
};
