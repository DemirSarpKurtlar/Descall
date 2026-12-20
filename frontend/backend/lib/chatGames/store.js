"use strict";

/**
 * Chat games: database access (service role, through PostgREST, so the DB breaker in
 * lib/dbLoad/dbBreaker.js guards every call; a breaker refusal surfaces as "db_busy", 503).
 *
 * Before supabase/migrations/20261219e_chat_games.sql is applied the tables are missing: the
 * first such error marks the feature not ready for 10 minutes (status answers ready:false,
 * writes answer 503 not_ready), so a missing migration costs one request per 10 minutes.
 *
 * State writes are compare-and-set on `version` (`casUpdate`): two nodes (or two taps) moving
 * at once cannot both win, the loser re-reads and re-applies.
 */

const NOT_READY_PAUSE_MS = 10 * 60000;
const GAME_COLS =
  "id, kind, scope, server_id, channel_id, group_id, dm_user_lo, dm_user_hi, conv_key, message_id, creator_id, status, state, version, deadline_at, pair_lo, pair_hi, rematch_of, created_at, updated_at, ended_at";
const SCORE_COLS = "user_lo, user_hi, kind, lo_wins, hi_wins, draws, lo_points, hi_points";

let notReadyUntil = 0;
let dbOverride = null;

function db() {
  return dbOverride || require("../../db/supabase");
}

function isMissing(error) {
  const code = String(error?.code || "");
  if (["42P01", "PGRST205", "PGRST202", "42883"].includes(code)) return true;
  const msg = String(error?.message || "");
  return /relation .*chat_game.* does not exist|Could not find the table 'public\.chat_game/i.test(msg);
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
  if (String(error.code || "") === "23505") throw storeError("conflict", 409);
  const e = storeError("db_error", 500);
  e.cause = error;
  throw e;
}

/** Rows are copied so a caller can keep the "before" row next to the stored "after" one. */
function copy(v) {
  return v == null ? v : JSON.parse(JSON.stringify(v));
}

function assertReady() {
  if (!ready()) throw storeError("not_ready", 503);
}

/** Probe: true when the tables exist (one cheap read, then the 10 min pause decides). */
async function probe() {
  if (!ready()) return false;
  try {
    check(await db().from("chat_games").select("id").limit(1));
    return true;
  } catch (err) {
    if (err.code === "not_ready") return false;
    throw err;
  }
}

async function insertGame(row) {
  assertReady();
  const res = check(await db().from("chat_games").insert(row).select(GAME_COLS).single());
  return copy(res.data);
}

async function getGame(id) {
  assertReady();
  const res = check(await db().from("chat_games").select(GAME_COLS).eq("id", id).maybeSingle());
  return copy(res.data) || null;
}

async function getOpenByConv(convKey) {
  assertReady();
  const res = check(await db().from("chat_games").select(GAME_COLS).eq("conv_key", convKey).neq("status", "ended").order("created_at", { ascending: false }).limit(1));
  return copy((res.data || [])[0]) || null;
}

async function listByMessageIds(ids) {
  assertReady();
  if (!ids.length) return [];
  const res = check(await db().from("chat_games").select(GAME_COLS).in("message_id", ids));
  return copy(res.data || []);
}

async function listByIds(ids) {
  assertReady();
  if (!ids.length) return [];
  const res = check(await db().from("chat_games").select(GAME_COLS).in("id", ids));
  return copy(res.data || []);
}

/** Writes `patch` only while the row still has `version`; returns the new row or null (lost). */
async function casUpdate(id, version, patch) {
  assertReady();
  const res = check(
    await db()
      .from("chat_games")
      .update({ ...patch, version: version + 1, updated_at: new Date().toISOString() })
      .eq("id", id)
      .eq("version", version)
      .select(GAME_COLS),
  );
  return copy((res.data || [])[0]) || null;
}

async function setMessageId(id, messageId) {
  assertReady();
  check(await db().from("chat_games").update({ message_id: String(messageId) }).eq("id", id));
}

async function deleteGame(id) {
  assertReady();
  check(await db().from("chat_games").delete().eq("id", id));
}

/** Open games whose deadline has passed (the sweeper settles them). */
async function listDue(nowIso, limit = 50) {
  assertReady();
  const res = check(await db().from("chat_games").select(GAME_COLS).neq("status", "ended").lte("deadline_at", nowIso).order("deadline_at", { ascending: true }).limit(limit));
  return copy(res.data || []);
}

/** Earliest open deadline, ms (null when nothing is open). */
async function nextDeadline() {
  assertReady();
  const res = check(await db().from("chat_games").select("deadline_at").neq("status", "ended").order("deadline_at", { ascending: true }).limit(5));
  const at = (res.data || []).map((r) => Date.parse(r.deadline_at)).filter(Number.isFinite);
  return at.length ? Math.min(...at) : null;
}

async function getScores(lo, hi) {
  assertReady();
  const res = check(await db().from("chat_game_scores").select(SCORE_COLS).eq("user_lo", lo).eq("user_hi", hi));
  return res.data || [];
}

const SCORE_COUNTERS = Object.freeze(["lo_wins", "hi_wins", "draws", "lo_points", "hi_points"]);

/**
 * Adds one finished game to a pair score without losing a concurrent one: the row is created
 * once (ON CONFLICT DO NOTHING), then every change is a compare-and-set on all five counters
 * (they only grow, so an unchanged set means nobody wrote in between). Two games of the same
 * pair and kind ending at once (a DM game and a group game, two nodes) both count; the plain
 * read-then-upsert this replaces kept only the last write.
 * `next(row)` returns the new row; returns the stored row.
 */
async function bumpScore(lo, hi, kind, next, { attempts = 8 } = {}) {
  assertReady();
  const table = () => db().from("chat_game_scores");
  for (let i = 0; i < attempts; i += 1) {
    let row = (await getScores(lo, hi)).find((r) => r.kind === kind) || null;
    if (!row) {
      const zero = { user_lo: lo, user_hi: hi, kind, lo_wins: 0, hi_wins: 0, draws: 0, lo_points: 0, hi_points: 0, updated_at: new Date().toISOString() };
      check(await table().upsert(zero, { onConflict: "user_lo,user_hi,kind", ignoreDuplicates: true }));
      continue;
    }
    const want = next(row);
    const patch = { updated_at: new Date().toISOString() };
    for (const c of SCORE_COUNTERS) patch[c] = Number(want[c]) || 0;
    let q = table().update(patch).eq("user_lo", lo).eq("user_hi", hi).eq("kind", kind);
    for (const c of SCORE_COUNTERS) q = q.eq(c, Number(row[c]) || 0);
    const res = check(await q.select(SCORE_COLS));
    const stored = (res.data || [])[0];
    if (stored) return stored;
  }
  throw storeError("busy", 409);
}

/**
 * A server or channel was deleted: its games go too (chat_games has no FK to servers or
 * channels). Returns the number of rows removed.
 */
async function deleteByServer(serverId) {
  assertReady();
  const res = check(await db().from("chat_games").delete().eq("server_id", serverId).select("id"));
  return (res.data || []).length;
}

async function deleteByChannel(channelId) {
  assertReady();
  const res = check(await db().from("chat_games").delete().eq("channel_id", channelId).select("id"));
  return (res.data || []).length;
}

/** Last finished games of a pair, newest first. */
async function recentPairGames(lo, hi, limit = 5) {
  assertReady();
  const res = check(await db().from("chat_games").select("id, kind, state, ended_at").eq("pair_lo", lo).eq("pair_hi", hi).eq("status", "ended").order("ended_at", { ascending: false }).limit(limit));
  return res.data || [];
}

function _setDbForTests(d) {
  dbOverride = d || null;
}

function _resetForTests() {
  notReadyUntil = 0;
  dbOverride = null;
}

module.exports = {
  GAME_COLS,
  ready,
  probe,
  insertGame,
  getGame,
  getOpenByConv,
  listByMessageIds,
  listByIds,
  casUpdate,
  setMessageId,
  deleteGame,
  listDue,
  nextDeadline,
  getScores,
  bumpScore,
  recentPairGames,
  deleteByServer,
  deleteByChannel,
  storeError,
  _setDbForTests,
  _resetForTests,
};
