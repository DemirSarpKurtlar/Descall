"use strict";

/**
 * Descall Yılın: database access (service role, through PostgREST, so the DB breaker guards
 * every call; a breaker refusal surfaces as err.code "db_busy").
 *
 * Before supabase/migrations/20261219a_descall_year.sql is applied the tables / functions are
 * missing: the first such error marks the feature not ready for 10 minutes (reads answer
 * ready:false, writes 503 not_ready), so a missing migration costs one request per 10 minutes.
 */

const NOT_READY_PAUSE_MS = 10 * 60000;
const CHUNK = 150;
const ROW_COLS = "user_id, year, status, data, computed_at, notify_at, notified_at, seen_at, dismissed_at, shared_at";

let notReadyUntil = 0;
let dbOverride = null;

function db() {
  return dbOverride || require("../../db/supabase");
}

function setDbForTests(fake) {
  dbOverride = fake || null;
  notReadyUntil = 0;
}

function isMissing(error) {
  const code = String(error?.code || "");
  if (["42P01", "PGRST205", "PGRST202", "42883"].includes(code)) return true;
  const msg = String(error?.message || "");
  return /(user_year_recap|story_year_counts|year_recap_prefs|year_recap_runs|year_recap_\w+).*(does not exist|Could not find)|Could not find the (table|function) 'public\.(user_year_recap|story_year_counts|year_recap_\w+)/i.test(msg);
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

/* ---- summaries ---------------------------------------------------------- */

async function getRow(userId, year) {
  assertReady();
  const res = check(await db().from("user_year_recap").select(ROW_COLS).eq("user_id", String(userId)).eq("year", year).maybeSingle());
  return res.data || null;
}

async function saveRow(userId, year, { status, data, notifyAt }, nowIso = new Date().toISOString()) {
  assertReady();
  check(
    await db()
      .from("user_year_recap")
      .upsert(
        { user_id: String(userId), year, status, data: data || null, computed_at: nowIso, notify_at: notifyAt || null },
        { onConflict: "user_id,year" },
      ),
  );
}

/** seen_at / dismissed_at / shared_at: set once, later calls keep the first time. */
async function markOnce(userId, year, field, nowIso = new Date().toISOString()) {
  if (!["seen_at", "dismissed_at", "shared_at"].includes(field)) throw storeError("bad_field", 400);
  assertReady();
  const res = check(
    await db()
      .from("user_year_recap")
      .update({ [field]: nowIso })
      .eq("user_id", String(userId))
      .eq("year", year)
      .eq("status", "ready")
      .is(field, null)
      .select("user_id"),
  );
  return (res.data || []).length > 0;
}

async function dueNotices(year, nowIso, limit = 100) {
  assertReady();
  const res = check(
    await db()
      .from("user_year_recap")
      .select("user_id, year, notify_at")
      .eq("year", year)
      .eq("status", "ready")
      .is("notified_at", null)
      .lte("notify_at", nowIso)
      .order("notify_at", { ascending: true })
      .limit(limit),
  );
  return res.data || [];
}

/** Claim one notice: true only for the caller that set notified_at. */
async function claimNotice(userId, year, nowIso = new Date().toISOString()) {
  const res = check(
    await db()
      .from("user_year_recap")
      .update({ notified_at: nowIso })
      .eq("user_id", String(userId))
      .eq("year", year)
      .is("notified_at", null)
      .select("user_id"),
  );
  return (res.data || []).length > 0;
}

async function nextNoticeAt(year) {
  assertReady();
  const res = check(
    await db()
      .from("user_year_recap")
      .select("notify_at")
      .eq("year", year)
      .eq("status", "ready")
      .is("notified_at", null)
      .not("notify_at", "is", null)
      .order("notify_at", { ascending: true })
      .limit(1),
  );
  const at = res.data?.[0]?.notify_at;
  return at ? Date.parse(at) : null;
}

async function counts(year) {
  assertReady();
  const one = async (status) => {
    const res = check(await db().from("user_year_recap").select("user_id", { count: "exact", head: true }).eq("year", year).eq("status", status));
    return res.count || 0;
  };
  const notified = check(await db().from("user_year_recap").select("user_id", { count: "exact", head: true }).eq("year", year).not("notified_at", "is", null));
  const seen = check(await db().from("user_year_recap").select("user_id", { count: "exact", head: true }).eq("year", year).not("seen_at", "is", null));
  const shared = check(await db().from("user_year_recap").select("user_id", { count: "exact", head: true }).eq("year", year).not("shared_at", "is", null));
  return { ready: await one("ready"), skipped: await one("skipped"), notified: notified.count || 0, seen: seen.count || 0, shared: shared.count || 0 };
}

/* ---- batch run ---------------------------------------------------------- */

async function getRun(year) {
  assertReady();
  const res = check(await db().from("year_recap_runs").select("year, cursor_id, users_done, started_at, finished_at, ranked_at, updated_at").eq("year", year).maybeSingle());
  return res.data || null;
}

async function saveRun(year, patch, nowIso = new Date().toISOString()) {
  assertReady();
  check(await db().from("year_recap_runs").upsert({ year, ...patch, updated_at: nowIso }, { onConflict: "year" }));
}

async function candidates({ fromDay, toDay, after, limit, minDays }) {
  assertReady();
  const res = check(
    await db().rpc("year_recap_candidates", { p_from: fromDay, p_to: toDay, p_after: after || null, p_limit: limit, p_min_days: minDays }),
  );
  return (res.data || []).map((r) => ({ userId: String(r.user_id), activeDays: Number(r.active_days) || 0 }));
}

async function facts(userId, fromIso, toIso) {
  assertReady();
  const res = check(await db().rpc("year_recap_facts", { p_user: String(userId), p_from: fromIso, p_to: toIso }));
  return res.data || {};
}

async function rank(year) {
  assertReady();
  check(await db().rpc("year_recap_rank", { p_year: year }));
}

/* ---- stories counter ------------------------------------------------------ */

async function noteStory(userId, year, { views = null, at = null } = {}) {
  if (!ready()) return;
  check(await db().rpc("year_recap_note_story", { p_user: String(userId), p_year: year, p_views: views, p_at: at || new Date().toISOString() }));
}

/* ---- prefs ---------------------------------------------------------------- */

async function getPrefs(userId) {
  assertReady();
  const res = check(await db().from("year_recap_prefs").select("hide_me").eq("user_id", String(userId)).maybeSingle());
  return { hideMe: Boolean(res.data?.hide_me) };
}

async function setPrefs(userId, { hideMe }, nowIso = new Date().toISOString()) {
  assertReady();
  check(await db().from("year_recap_prefs").upsert({ user_id: String(userId), hide_me: Boolean(hideMe), updated_at: nowIso }, { onConflict: "user_id" }));
}

/** Set of ids (of these) who chose "Arkadaşlarımın Yılın'ında görünme". */
async function hiddenAmong(ids) {
  const list = [...new Set((ids || []).map(String))];
  const out = new Set();
  if (!list.length || !ready()) return out;
  for (const part of chunks(list)) {
    const res = check(await db().from("year_recap_prefs").select("user_id").in("user_id", part).eq("hide_me", true));
    for (const r of res.data || []) out.add(String(r.user_id));
  }
  return out;
}

/* ---- names (live) --------------------------------------------------------- */

async function usersByIds(ids) {
  const list = [...new Set((ids || []).filter(Boolean).map(String))];
  const out = new Map();
  for (const part of chunks(list)) {
    const res = check(await db().from("users").select("id, username, display_name, avatar_url, is_banned, deleted_at, language").in("id", part));
    for (const r of res.data || []) out.set(String(r.id), r);
  }
  return out;
}

/** Map(serverId -> { id, name }) of these servers the user is still a member of. */
async function memberServers(userId, serverIds) {
  const list = [...new Set((serverIds || []).filter(Boolean).map(String))];
  const out = new Map();
  if (!list.length) return out;
  const mem = check(await db().from("server_members").select("server_id").eq("user_id", String(userId)).in("server_id", list));
  const ids = (mem.data || []).map((r) => String(r.server_id));
  if (!ids.length) return out;
  const res = check(await db().from("servers").select("id, name").in("id", ids));
  for (const r of res.data || []) out.set(String(r.id), { id: String(r.id), name: String(r.name || "") });
  return out;
}

async function memberGroups(userId, groupIds) {
  const list = [...new Set((groupIds || []).filter(Boolean).map(String))];
  const out = new Map();
  if (!list.length) return out;
  const mem = check(await db().from("group_members").select("group_id").eq("user_id", String(userId)).in("group_id", list));
  const ids = (mem.data || []).map((r) => String(r.group_id));
  if (!ids.length) return out;
  const res = check(await db().from("groups").select("id, name").in("id", ids));
  for (const r of res.data || []) out.set(String(r.id), { id: String(r.id), name: String(r.name || "") });
  return out;
}

module.exports = {
  NOT_READY_PAUSE_MS,
  setDbForTests,
  isMissing,
  ready,
  markNotReady,
  check,
  getRow,
  saveRow,
  markOnce,
  dueNotices,
  claimNotice,
  nextNoticeAt,
  counts,
  getRun,
  saveRun,
  candidates,
  facts,
  rank,
  noteStory,
  getPrefs,
  setPrefs,
  hiddenAmong,
  usersByIds,
  memberServers,
  memberGroups,
};
