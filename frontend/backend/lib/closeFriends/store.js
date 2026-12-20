"use strict";

/**
 * Yakın arkadaşlar: database access (service role, PostgREST, so the DB breaker guards every
 * call; a breaker refusal surfaces as err.code "db_busy", 503).
 *
 * Before supabase/migrations/20261219i_close_friends.sql the table is missing: the first such
 * error marks the feature not ready for 10 minutes (reads answer ready:false, writes 503
 * not_ready, close stories are not offered) so a missing migration costs one request per
 * 10 minutes, not one per call.
 */

const NOT_READY_PAUSE_MS = 10 * 60000;
const CHUNK = 150;

let notReadyUntil = 0;
let dbOverride = null;

function db() {
  return dbOverride || require("../../db/supabase");
}

function storeError(code, status) {
  const e = new Error(code);
  e.code = code;
  e.status = status;
  return e;
}

function isMissing(error) {
  const code = String(error?.code || "");
  if (["42P01", "PGRST205", "PGRST202"].includes(code)) return true;
  return /close_friends/i.test(String(error?.message || "")) && /does not exist|Could not find/i.test(String(error?.message || ""));
}

function ready(now = Date.now()) {
  return now >= notReadyUntil;
}

function markNotReady(now = Date.now()) {
  notReadyUntil = now + NOT_READY_PAUSE_MS;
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

function chunks(list, size = CHUNK) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** The owner's list, oldest first: [{ friend_id, created_at }]. */
async function listOf(ownerId) {
  const res = check(await db().from("close_friends").select("friend_id, created_at").eq("owner_id", ownerId).order("created_at", { ascending: true }).limit(500));
  return (res.data || []).map((r) => ({ friend_id: String(r.friend_id).toLowerCase(), created_at: r.created_at }));
}

/** Of these owners, the ones whose list has `friendId` (one read for the whole feed). */
async function ownersListing(friendId, ownerIds) {
  const out = new Set();
  const ids = [...new Set((ownerIds || []).map((x) => String(x).toLowerCase()))];
  for (const part of chunks(ids)) {
    const res = check(await db().from("close_friends").select("owner_id").eq("friend_id", friendId).in("owner_id", part));
    for (const r of res.data || []) out.add(String(r.owner_id).toLowerCase());
  }
  return out;
}

async function isListed(ownerId, friendId) {
  const res = check(await db().from("close_friends").select("owner_id").eq("owner_id", ownerId).eq("friend_id", friendId).limit(1));
  return (res.data || []).length > 0;
}

async function addRows(ownerId, friendIds, nowIso) {
  const ids = [...new Set((friendIds || []).map((x) => String(x).toLowerCase()))];
  for (const part of chunks(ids)) {
    check(
      await db()
        .from("close_friends")
        .upsert(part.map((friend_id) => ({ owner_id: ownerId, friend_id, created_at: nowIso })), { onConflict: "owner_id,friend_id", ignoreDuplicates: true })
    );
  }
}

async function removeRows(ownerId, friendIds) {
  const ids = [...new Set((friendIds || []).map((x) => String(x).toLowerCase()))];
  for (const part of chunks(ids)) check(await db().from("close_friends").delete().eq("owner_id", ownerId).in("friend_id", part));
}

/** Both directions of one pair (unfriend / block). Returns { aHadB, bHadA }. */
async function removePair(a, b) {
  const [x, y] = [String(a).toLowerCase(), String(b).toLowerCase()];
  const [r1, r2] = await Promise.all([
    db().from("close_friends").delete().eq("owner_id", x).eq("friend_id", y).select("owner_id"),
    db().from("close_friends").delete().eq("owner_id", y).eq("friend_id", x).select("owner_id"),
  ]);
  check(r1);
  check(r2);
  return { aHadB: (r1.data || []).length > 0, bHadA: (r2.data || []).length > 0 };
}

/** This week's DM rows of `me` (both directions, capped) for the suggestions. */
async function recentDmRows(me, sinceIso, limit = 3000) {
  const [sent, got] = await Promise.all([
    db().from("dm_messages").select("from_user_id, to_user_id, created_at").eq("from_user_id", me).gte("created_at", sinceIso).order("created_at", { ascending: false }).limit(limit),
    db().from("dm_messages").select("from_user_id, to_user_id, created_at").eq("to_user_id", me).gte("created_at", sinceIso).order("created_at", { ascending: false }).limit(limit),
  ]);
  if (sent.error || got.error) {
    const err = sent.error || got.error;
    if (String(err?.code || "") === "DB_CIRCUIT_OPEN") throw storeError("db_busy", 503);
    return [];
  }
  return [...(sent.data || []), ...(got.data || [])];
}

async function usersByIds(ids) {
  const out = new Map();
  for (const part of chunks([...new Set((ids || []).map(String))])) {
    const res = await db().from("users").select("id, username, display_name, avatar_url, deleted_at").in("id", part);
    if (res.error) {
      if (String(res.error.code || "") === "DB_CIRCUIT_OPEN") throw storeError("db_busy", 503);
      continue;
    }
    for (const u of res.data || []) if (!u.deleted_at) out.set(String(u.id).toLowerCase(), u);
  }
  return out;
}

function __setDbForTests(client) {
  dbOverride = client || null;
}

function __resetForTests() {
  notReadyUntil = 0;
  dbOverride = null;
}

module.exports = {
  isMissing,
  ready,
  markNotReady,
  storeError,
  listOf,
  ownersListing,
  isListed,
  addRows,
  removeRows,
  removePair,
  recentDmRows,
  usersByIds,
  __setDbForTests,
  __resetForTests,
};
