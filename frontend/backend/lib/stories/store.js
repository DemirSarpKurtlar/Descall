"use strict";

/**
 * In-app stories: database and storage access (service role). Every read / write goes through
 * PostgREST, so the DB breaker (lib/dbLoad/dbBreaker.js) already guards it; a breaker refusal
 * surfaces here as err.code "db_busy" (503).
 *
 * Before supabase/migrations/20261215a_stories.sql is applied the tables are missing: the first
 * such error marks the feature not ready for 10 minutes (reads answer ready:false, writes 503
 * not_ready) so a missing migration costs one request per 10 minutes, not one per call.
 */

const PRIVATE_BUCKET = "media-private";
const NOT_READY_PAUSE_MS = 10 * 60000;
const CHUNK = 150;

const STORY_COLS = "id, user_id, kind, media_path, thumb_path, media_type, width, height, duration_ms, body, created_at, expires_at, deleted_at";
// Yakın arkadaşlar (20261219i_close_friends.sql) adds stories.audience. Before that migration a
// read with the column fails (42703): the store reads without it for 10 minutes (every row then
// reads "all") and a "close" story cannot be stored (not_ready).
const STORY_COLS_AUDIENCE = `${STORY_COLS}, audience`;

let notReadyUntil = 0;
let audienceMissingUntil = 0;
let stickersNotReadyUntil = 0;
let dbOverride = null;

function db() {
  return dbOverride || require("../../db/supabase");
}

function isMissing(error) {
  const code = String(error?.code || "");
  if (["42P01", "PGRST205", "PGRST202", "42883"].includes(code)) return true;
  const msg = String(error?.message || "");
  return /relation .*(stories|story_views|story_mutes|story_settings).* does not exist|Could not find the table 'public\.(stories|story_views|story_mutes|story_settings)'/i.test(msg);
}

function ready(now = Date.now()) {
  return now >= notReadyUntil;
}

function markNotReady(now = Date.now()) {
  notReadyUntil = now + NOT_READY_PAUSE_MS;
}

function storeError(code, status) {
  const e = new Error(code);
  e.code = code;
  e.status = status;
  return e;
}

/** Throws for a PostgREST error: not_ready (missing table), db_busy (breaker), db_error. */
function check(res) {
  const error = res?.error;
  if (!error) return res;
  if (isMissing(error)) {
    markNotReady();
    throw storeError("not_ready", 503);
  }
  if (String(error.code || "") === "DB_CIRCUIT_OPEN") throw storeError("db_busy", 503);
  const e = storeError("db_error", 500);
  e.cause = error;
  throw e;
}

function audienceReady(now = Date.now()) {
  return now >= audienceMissingUntil;
}

function isMissingAudience(error) {
  const code = String(error?.code || "");
  return (code === "42703" || code === "PGRST204") && /audience/i.test(String(error?.message || ""));
}

function storyCols() {
  return audienceReady() ? STORY_COLS_AUDIENCE : STORY_COLS;
}

/** Runs a stories read with the audience column; once without it when the column is missing. */
async function readStories(build) {
  const res = await build(storyCols());
  if (res?.error && isMissingAudience(res.error)) {
    audienceMissingUntil = Date.now() + NOT_READY_PAUSE_MS;
    return build(STORY_COLS);
  }
  return res;
}

function assertReady() {
  if (!ready()) throw storeError("not_ready", 503);
}

function chunks(list, size = CHUNK) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/* ---- stories ------------------------------------------------------------ */

/** Active (not deleted, not expired) stories of these owners. */
async function activeByUsers(userIds, nowIso) {
  const ids = [...new Set((userIds || []).map(String))];
  const out = [];
  for (const part of chunks(ids)) {
    const res = check(
      await readStories((cols) => db().from("stories").select(cols).in("user_id", part).gt("expires_at", nowIso).is("deleted_at", null).order("created_at", { ascending: true }).limit(2000))
    );
    out.push(...(res.data || []));
  }
  return out;
}

async function getStory(id) {
  const res = check(await readStories((cols) => db().from("stories").select(cols).eq("id", id).maybeSingle()));
  return res.data || null;
}

async function countActive(userId, nowIso) {
  const res = check(await db().from("stories").select("id").eq("user_id", userId).gt("expires_at", nowIso).is("deleted_at", null).limit(100));
  return (res.data || []).length;
}

/** Creates in the window (deleted ones too: they stay as tombstones until they expire). */
async function countCreatedSince(userId, sinceIso) {
  const res = check(await db().from("stories").select("id").eq("user_id", userId).gte("created_at", sinceIso).limit(200));
  return (res.data || []).length;
}

async function insertStory(input) {
  // "all" is the column default: leave it out so a database without the column still takes it.
  const row = { ...input };
  if (row.audience !== "close") delete row.audience;
  if (row.audience === "close" && !audienceReady()) throw storeError("not_ready", 503);
  let res = await db().from("stories").insert(row).select(row.audience ? STORY_COLS_AUDIENCE : storyCols()).single();
  if (res?.error && isMissingAudience(res.error)) {
    audienceMissingUntil = Date.now() + NOT_READY_PAUSE_MS;
    if (row.audience === "close") throw storeError("not_ready", 503);
    res = await db().from("stories").insert(row).select(STORY_COLS).single();
  }
  // stories.body is capped by a check (8 KB before 20261216a_story_stickers.sql, 64 KB after).
  if (res?.error && String(res.error.code || "") === "23514") throw storeError("too_complex", 413);
  return check(res).data;
}

/** Owner delete: tombstone without media (the row goes when it expires). */
async function markDeleted(id, nowIso) {
  check(await db().from("stories").update({ deleted_at: nowIso, media_path: null, thumb_path: null }).eq("id", id));
}

/** Stories whose media object is this path (media safety take-down). */
async function byMediaPath(path) {
  const [a, b] = await Promise.all([
    readStories((cols) => db().from("stories").select(cols).eq("media_path", path).limit(20)),
    readStories((cols) => db().from("stories").select(cols).eq("thumb_path", path).limit(20)),
  ]);
  check(a);
  check(b);
  const seen = new Set();
  return [...(a.data || []), ...(b.data || [])].filter((r) => (seen.has(r.id) ? false : seen.add(r.id)));
}

/** Rows due for the sweeper: expired, or deleted with media still set. */
async function dueForSweep(nowIso, limit = 200) {
  const [expired, deleted] = await Promise.all([
    db().from("stories").select("id, user_id, media_path, thumb_path, created_at, expires_at, deleted_at").lte("expires_at", nowIso).order("expires_at", { ascending: true }).limit(limit),
    db().from("stories").select("id, user_id, media_path, thumb_path, created_at, expires_at, deleted_at").not("deleted_at", "is", null).not("media_path", "is", null).limit(limit),
  ]);
  check(expired);
  check(deleted);
  return { expired: expired.data || [], deletedWithMedia: deleted.data || [] };
}

/** Earliest expires_at still ahead (ms) or null. */
async function nextExpiry(nowIso) {
  const res = check(await db().from("stories").select("expires_at").gt("expires_at", nowIso).order("expires_at", { ascending: true }).limit(1));
  const t = Date.parse(res.data?.[0]?.expires_at || "");
  return Number.isFinite(t) ? t : null;
}

async function deleteRows(ids) {
  for (const part of chunks(ids.map(String))) check(await db().from("stories").delete().in("id", part));
}

async function clearMedia(ids) {
  for (const part of chunks(ids.map(String))) check(await db().from("stories").update({ media_path: null, thumb_path: null }).in("id", part));
}

/* ---- views -------------------------------------------------------------- */

async function viewsBy(viewerId, storyIds) {
  const out = [];
  for (const part of chunks((storyIds || []).map(String))) {
    const res = check(await db().from("story_views").select("story_id, viewer_id, viewed_at, reaction, replied").eq("viewer_id", viewerId).in("story_id", part));
    out.push(...(res.data || []));
  }
  return out;
}

async function viewsOf(storyIds) {
  const out = [];
  for (const part of chunks((storyIds || []).map(String))) {
    const res = check(await db().from("story_views").select("story_id, viewer_id, viewed_at, reaction, replied").in("story_id", part).order("viewed_at", { ascending: false }).limit(5000));
    out.push(...(res.data || []));
  }
  return out;
}

async function getView(storyId, viewerId) {
  const res = check(await db().from("story_views").select("story_id, viewer_id, viewed_at, reaction, replied").eq("story_id", storyId).eq("viewer_id", viewerId).maybeSingle());
  return res.data || null;
}

/** Records a view; returns { row, created }. Never changes viewed_at of an existing row. */
async function ensureView(storyId, viewerId, nowIso) {
  const existing = await getView(storyId, viewerId);
  if (existing) return { row: existing, created: false };
  const res = await db().from("story_views").insert({ story_id: storyId, viewer_id: viewerId, viewed_at: nowIso, reaction: null, replied: false }).select("story_id, viewer_id, viewed_at, reaction, replied").single();
  if (res.error && String(res.error.code) === "23505") return { row: await getView(storyId, viewerId), created: false };
  check(res);
  return { row: res.data, created: true };
}

async function updateView(storyId, viewerId, patch) {
  check(await db().from("story_views").update(patch).eq("story_id", storyId).eq("viewer_id", viewerId));
}

/* ---- sticker answers (story editor draft A, 20261216a_story_stickers.sql) ----
 * Missing table = only the interactive stickers pause (10 minutes); stories keep working. */

const RESPONSE_COLS = "story_id, sticker_id, user_id, kind, choice, value, text, created_at, updated_at";

function stickersReady(now = Date.now()) {
  return now >= stickersNotReadyUntil;
}

function checkStickers(res) {
  const error = res?.error;
  if (!error) return res;
  const code = String(error.code || "");
  if (["42P01", "PGRST205", "PGRST202"].includes(code) || /story_sticker_responses/i.test(String(error.message || ""))) {
    stickersNotReadyUntil = Date.now() + NOT_READY_PAUSE_MS;
    throw storeError("not_ready", 503);
  }
  if (code === "DB_CIRCUIT_OPEN") throw storeError("db_busy", 503);
  const e = storeError("db_error", 500);
  e.cause = error;
  throw e;
}

async function responsesOf(storyId) {
  const res = checkStickers(await db().from("story_sticker_responses").select(RESPONSE_COLS).eq("story_id", storyId).order("updated_at", { ascending: false }).limit(5000));
  return res.data || [];
}

/** One answer per person and sticker: insert or replace (created_at kept by the default). */
async function upsertResponse(row, nowIso) {
  checkStickers(
    await db()
      .from("story_sticker_responses")
      .upsert({ ...row, updated_at: nowIso }, { onConflict: "story_id,sticker_id,user_id" })
  );
}

/** Take one answer back (stickers polish: Vazgeç on a voice invite). Idempotent. */
async function deleteResponse(storyId, stickerId, userId) {
  checkStickers(await db().from("story_sticker_responses").delete().eq("story_id", storyId).eq("sticker_id", stickerId).eq("user_id", userId));
}

/* ---- settings / mutes --------------------------------------------------- */

async function settingsOf(userIds) {
  const out = new Map();
  for (const part of chunks([...new Set((userIds || []).map(String))])) {
    const res = check(await db().from("story_settings").select("user_id, hide_from, replies, notify_replies, notify_new, updated_at").in("user_id", part));
    for (const r of res.data || []) out.set(String(r.user_id), r);
  }
  return out;
}

async function saveSettings(userId, patch, nowIso) {
  const res = check(await db().from("story_settings").upsert({ user_id: userId, ...patch, updated_at: nowIso }, { onConflict: "user_id" }).select("user_id, hide_from, replies, notify_replies, notify_new, updated_at").single());
  return res.data;
}

async function mutesOf(userId) {
  const res = check(await db().from("story_mutes").select("muted_id, created_at").eq("user_id", userId).limit(2000));
  return (res.data || []).map((r) => String(r.muted_id));
}

/** Of these viewers, the ones who muted `ownerId`. */
async function mutedOwnerAmong(viewerIds, ownerId) {
  const out = new Set();
  for (const part of chunks([...new Set((viewerIds || []).map(String))])) {
    const res = check(await db().from("story_mutes").select("user_id").eq("muted_id", ownerId).in("user_id", part));
    for (const r of res.data || []) out.add(String(r.user_id));
  }
  return out;
}

async function addMute(userId, mutedId, nowIso) {
  check(await db().from("story_mutes").upsert({ user_id: userId, muted_id: mutedId, created_at: nowIso }, { onConflict: "user_id,muted_id", ignoreDuplicates: true }));
}

async function removeMute(userId, mutedId) {
  check(await db().from("story_mutes").delete().eq("user_id", userId).eq("muted_id", mutedId));
}

/* ---- storage ------------------------------------------------------------ */

async function uploadObject(path, buffer, contentType) {
  const { error } = await db().storage.from(PRIVATE_BUCKET).upload(path, buffer, { contentType, upsert: false });
  if (error) {
    const e = storeError("upload_failed", 502);
    e.cause = error;
    throw e;
  }
}

/** Best effort; returns false when storage refused. */
async function removeObjects(paths) {
  const list = [...new Set((paths || []).filter(Boolean))];
  if (!list.length) return true;
  try {
    const { error } = await db().storage.from(PRIVATE_BUCKET).remove(list);
    return !error;
  } catch {
    return false;
  }
}

/* ---- people ------------------------------------------------------------- */

async function usersByIds(ids) {
  const out = new Map();
  for (const part of chunks([...new Set((ids || []).map(String))])) {
    const res = await db().from("users").select("id, username, display_name, avatar_url, language").in("id", part);
    if (res.error) {
      if (String(res.error.code || "") === "DB_CIRCUIT_OPEN") throw storeError("db_busy", 503);
      continue;
    }
    for (const u of res.data || []) out.set(String(u.id), u);
  }
  return out;
}

function __setDbForTests(client) {
  dbOverride = client || null;
}

function __resetForTests() {
  notReadyUntil = 0;
  audienceMissingUntil = 0;
  stickersNotReadyUntil = 0;
  dbOverride = null;
}

module.exports = {
  PRIVATE_BUCKET,
  STORY_COLS,
  isMissing,
  ready,
  markNotReady,
  assertReady,
  audienceReady,
  storeError,
  activeByUsers,
  getStory,
  countActive,
  countCreatedSince,
  insertStory,
  markDeleted,
  byMediaPath,
  dueForSweep,
  nextExpiry,
  deleteRows,
  clearMedia,
  viewsBy,
  viewsOf,
  getView,
  ensureView,
  updateView,
  settingsOf,
  saveSettings,
  mutesOf,
  mutedOwnerAmong,
  addMute,
  removeMute,
  uploadObject,
  removeObjects,
  usersByIds,
  stickersReady,
  responsesOf,
  upsertResponse,
  deleteResponse,
  __setDbForTests,
  __resetForTests,
};
