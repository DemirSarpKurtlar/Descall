"use strict";

/**
 * Doğum günü: database access (service role). Every call goes through PostgREST, so the DB breaker
 * (lib/dbLoad/dbBreaker.js) guards it; a refusal surfaces as err.code "db_busy" (503).
 *
 * Before supabase/migrations/20261219h_birthday.sql the three tables are missing: the first such
 * error marks the feature not ready for 10 minutes (reads answer ready:false, writes 503
 * not_ready), so a missing migration costs one request per 10 minutes.
 */

const M = require("./model");

const NOT_READY_PAUSE_MS = 10 * 60000;
const CHUNK = 150;
const SETTINGS_COLS = "user_id, visibility, show_year, asked_at, muted_ids, updated_at";
const WISH_COLS = "id, owner_id, from_user_id, day, kind, message_id, gift_id, item_id, note, created_at";
const USER_COLS = "id, username, display_name, avatar_url, birth_date, language, is_banned";

let notReadyUntil = 0;
let dbOverride = null;

function db() {
  return dbOverride || require("../../db/supabase");
}

function isMissing(error) {
  const code = String(error?.code || "");
  if (["42P01", "PGRST205", "PGRST202", "42883"].includes(code)) return true;
  const msg = String(error?.message || "");
  return /relation .*birthday_(settings|wishes|notices).* does not exist|Could not find the table 'public\.birthday_(settings|wishes|notices)'/i.test(msg);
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

function assertReady() {
  if (!ready()) throw storeError("not_ready", 503);
}

function chunks(list, size = CHUNK) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/* ---- settings ------------------------------------------------------------ */

/** Map userId -> raw settings row (missing = default 'none'). */
async function settingsOf(userIds) {
  assertReady();
  const ids = [...new Set((userIds || []).map(String).filter(M.isUuid))];
  const out = new Map();
  for (const part of chunks(ids)) {
    const res = check(await db().from("birthday_settings").select(SETTINGS_COLS).in("user_id", part));
    for (const r of res.data || []) out.set(String(r.user_id), r);
  }
  return out;
}

async function getSettings(userId) {
  return (await settingsOf([userId])).get(String(userId)) || null;
}

/** Upsert own settings; `asked` marks the first-open question answered. */
async function saveSettings(userId, patch, { now = Date.now(), asked = true } = {}) {
  assertReady();
  const prev = await getSettings(userId);
  const row = {
    user_id: String(userId),
    visibility: prev?.visibility || "none",
    show_year: Boolean(prev?.show_year),
    asked_at: prev?.asked_at || (asked ? new Date(now).toISOString() : null),
    muted_ids: Array.isArray(prev?.muted_ids) ? prev.muted_ids : [],
    ...patch,
    updated_at: new Date(now).toISOString(),
  };
  if (asked && !row.asked_at) row.asked_at = new Date(now).toISOString();
  const res = check(await db().from("birthday_settings").upsert(row, { onConflict: "user_id" }).select(SETTINGS_COLS).single());
  return res.data || row;
}

/** Users who chose "Arkadaşlar" (for the morning sweep), paged by id. */
async function visibleOwnerIds({ limit = 5000 } = {}) {
  assertReady();
  const out = [];
  let after = null;
  for (;;) {
    let q = db().from("birthday_settings").select("user_id").eq("visibility", "friends").order("user_id", { ascending: true }).limit(1000);
    if (after) q = q.gt("user_id", after);
    const res = check(await q);
    const rows = res.data || [];
    for (const r of rows) out.push(String(r.user_id));
    if (rows.length < 1000 || out.length >= limit) break;
    after = String(rows[rows.length - 1].user_id);
  }
  return out.slice(0, limit);
}

/* ---- users --------------------------------------------------------------- */

/** Map id -> { id, username, display_name, avatar_url, birth_date, language, is_banned }. */
async function usersOf(userIds) {
  const ids = [...new Set((userIds || []).map(String).filter(M.isUuid))];
  const out = new Map();
  for (const part of chunks(ids)) {
    const res = await db().from("users").select(USER_COLS).in("id", part);
    if (res.error) {
      if (String(res.error.code || "") === "DB_CIRCUIT_OPEN") throw storeError("db_busy", 503);
      // An older schema without birth_date: read the rest.
      if (/birth_date/i.test(String(res.error.message || ""))) {
        const again = await db().from("users").select("id, username, display_name, avatar_url, language").in("id", part);
        for (const r of again.data || []) out.set(String(r.id), { ...r, birth_date: null });
        continue;
      }
      const e = storeError("db_error", 500);
      e.cause = res.error;
      throw e;
    }
    for (const r of res.data || []) out.set(String(r.id), r);
  }
  return out;
}

/* ---- wishes -------------------------------------------------------------- */

async function wishesFor(ownerIds, day) {
  assertReady();
  const ids = [...new Set((ownerIds || []).map(String).filter(M.isUuid))];
  const out = [];
  for (const part of chunks(ids)) {
    const res = check(await db().from("birthday_wishes").select(WISH_COLS).in("owner_id", part).eq("day", day).order("created_at", { ascending: true }).limit(2000));
    out.push(...(res.data || []));
  }
  return out;
}

/** Inserts one celebration; false when that card / message was already recorded (unique). */
async function insertWish(row) {
  assertReady();
  if (row.kind === "card" || row.kind === "message") {
    const dup = check(await db().from("birthday_wishes").select("id").eq("owner_id", row.owner_id).eq("from_user_id", row.from_user_id).eq("day", row.day).eq("kind", row.kind).maybeSingle());
    if (dup.data) return false;
  }
  if (row.gift_id) {
    const dup = check(await db().from("birthday_wishes").select("id").eq("gift_id", row.gift_id).maybeSingle());
    if (dup.data) return false;
  }
  const res = await db().from("birthday_wishes").insert(row).select(WISH_COLS).single();
  if (res.error && String(res.error.code || "") === "23505") return false;
  check(res);
  return res.data || row;
}

/* ---- notices ------------------------------------------------------------- */

/** Claims (owner, friend, day); false when another node or an earlier pass already sent it. */
async function claimNotice(ownerId, friendId, day, now = Date.now()) {
  assertReady();
  const res = await db().from("birthday_notices").insert({ owner_id: ownerId, friend_id: friendId, day, sent_at: new Date(now).toISOString() }).select("owner_id").single();
  if (res.error && String(res.error.code || "") === "23505") return false;
  check(res);
  return true;
}

/** Friends already noticed of these owners today (one read for a sweep pass). */
async function noticedOn(ownerIds, day) {
  assertReady();
  const out = new Set();
  for (const part of chunks([...new Set((ownerIds || []).map(String))])) {
    const res = check(await db().from("birthday_notices").select("owner_id, friend_id").in("owner_id", part).eq("day", day).limit(5000));
    for (const r of res.data || []) out.add(`${r.owner_id}:${r.friend_id}`);
  }
  return out;
}

function __setDbForTests(fake) {
  dbOverride = fake;
}

function __resetForTests() {
  dbOverride = null;
  notReadyUntil = 0;
}

module.exports = {
  ready,
  markNotReady,
  isMissing,
  check,
  storeError,
  settingsOf,
  getSettings,
  saveSettings,
  visibleOwnerIds,
  usersOf,
  wishesFor,
  insertWish,
  claimNotice,
  noticedOn,
  __setDbForTests,
  __resetForTests,
};
