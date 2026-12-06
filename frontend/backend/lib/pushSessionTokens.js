"use strict";

/**
 * Push tokens belong to the session that registered them (Dec 2026, owner report:
 * an iPhone kept getting the account's notifications after "Çıkış yap").
 *
 * - Saving: routes/webPush.js tags every APNs alert / PushKit VoIP / FCM token
 *   (device_push_tokens) and web push subscription (web_push_subscriptions) with
 *   the JWT session id (`withSession`).
 * - Logout: POST /auth/logout deletes the tokens the client lists (works before
 *   the migration) and every row tagged with the session (`dropForLogout`).
 * - Any other session end (revoke one / others / all, freeze, password change,
 *   admin revoke, the oldest session pushed out by a new sign-in) goes through
 *   lib/sessions.js, which calls `dropForSessions` without waiting.
 *
 * Migration supabase/migrations/20261206g_push_token_sessions.sql adds the
 * nullable `session_id` columns. Before it, a write that names the column fails
 * (PGRST204 / 42703): the row is saved without it and the column is not tried
 * again for 10 minutes; session deletes are skipped the same way.
 */

const COLUMN_RETRY_MS = 10 * 60 * 1000;
const TABLES = ["device_push_tokens", "web_push_subscriptions"];
const MAX_TOKENS = 8;
const MAX_TOKEN_LEN = 512;
const MAX_ENDPOINT_LEN = 2048;

let columnMissingUntil = 0;
let warned = false;

function getDb() {
  return require("../db/supabase");
}

function now() {
  return Date.now();
}

/** True when the error says the session_id column is not there yet. */
function isMissingColumnError(error) {
  if (!error) return false;
  const code = String(error.code || "");
  const msg = String(error.message || "");
  return (code === "PGRST204" || code === "42703" || /column/i.test(msg)) && /session_id/i.test(msg);
}

function columnUsable() {
  return now() >= columnMissingUntil;
}

function noteColumnMissing() {
  columnMissingUntil = now() + COLUMN_RETRY_MS;
  if (!warned) {
    warned = true;
    console.warn("[PushSessions] session_id column missing (migration 20261206g not applied); push rows saved without it");
  }
}

function cleanSessionId(sid) {
  const s = typeof sid === "string" ? sid.trim() : "";
  return s && s.length <= 128 ? s : "";
}

/** Adds session_id to a row to be saved, when the column is known to exist. */
function withSession(row, sessionId) {
  const sid = cleanSessionId(sessionId);
  if (!sid || !columnUsable()) return { ...row };
  return { ...row, session_id: sid };
}

/**
 * Runs a write with session_id; on a missing-column error retries once without it.
 * `run(row)` returns a PostgREST result `{ error }`.
 */
async function saveWithSession(row, sessionId, run) {
  const tagged = withSession(row, sessionId);
  let res = await run(tagged);
  if (res?.error && "session_id" in tagged && isMissingColumnError(res.error)) {
    noteColumnMissing();
    const plain = { ...tagged };
    delete plain.session_id;
    res = await run(plain);
  }
  return res;
}

/** Normalizes the `push` part of a logout body: { tokens: string[], endpoints: string[] }. */
function cleanLogoutPush(body) {
  const src = body && typeof body === "object" ? body : {};
  const push = src.push && typeof src.push === "object" ? src.push : src;
  const list = (value, max) => {
    const arr = Array.isArray(value) ? value : typeof value === "string" ? [value] : [];
    const out = [];
    for (const v of arr) {
      if (typeof v !== "string") continue;
      const s = v.trim();
      if (!s || s.length > max || out.includes(s)) continue;
      out.push(s);
      if (out.length >= MAX_TOKENS) break;
    }
    return out;
  };
  return {
    tokens: list(push.tokens ?? push.pushTokens, MAX_TOKEN_LEN),
    endpoints: list(push.endpoints ?? push.webPushEndpoints, MAX_ENDPOINT_LEN),
  };
}

/** Deletes these device tokens / web push endpoints of `userId` (never another account's rows). */
async function dropTokens(userId, { tokens = [], endpoints = [] } = {}) {
  const out = { tokens: 0, endpoints: 0 };
  if (!userId) return out;
  const db = getDb();
  if (tokens.length) {
    const { error } = await db.from("device_push_tokens").delete().eq("user_id", userId).in("token", tokens);
    if (error) console.warn("[PushSessions] token delete failed:", error.message);
    else out.tokens = tokens.length;
  }
  if (endpoints.length) {
    const { error } = await db.from("web_push_subscriptions").delete().eq("user_id", userId).in("endpoint", endpoints);
    if (error) console.warn("[PushSessions] endpoint delete failed:", error.message);
    else out.endpoints = endpoints.length;
  }
  return out;
}

/** Deletes every push row of `userId` that was registered by one of these sessions. */
async function dropForSessions(userId, sessionIds) {
  const ids = [...new Set((sessionIds || []).map(cleanSessionId).filter(Boolean))];
  if (!userId || !ids.length || !columnUsable()) return { skipped: !columnUsable(), tables: 0 };
  const db = getDb();
  let tables = 0;
  for (const table of TABLES) {
    const { error } = await db.from(table).delete().eq("user_id", userId).in("session_id", ids);
    if (error) {
      if (isMissingColumnError(error)) {
        noteColumnMissing();
        return { skipped: true, tables };
      }
      console.warn(`[PushSessions] ${table} session delete failed:`, error.message);
      continue;
    }
    tables += 1;
  }
  return { skipped: false, tables };
}

/** Fire-and-forget form for lib/sessions.js (a session ending never waits on push cleanup). */
function dropForSessionsLater(userId, sessionIds) {
  if (!userId || !Array.isArray(sessionIds) || !sessionIds.length) return;
  setImmediate(() => {
    dropForSessions(userId, sessionIds).catch((err) => {
      console.warn("[PushSessions] cleanup failed:", err?.message || err);
    });
  });
}

/** POST /auth/logout: the client's own tokens first (pre-migration safe), then the session's rows. */
async function dropForLogout(userId, sessionId, body) {
  const listed = cleanLogoutPush(body);
  const byToken = await dropTokens(userId, listed);
  const bySession = sessionId ? await dropForSessions(userId, [sessionId]) : { skipped: true, tables: 0 };
  return { ...byToken, sessionTables: bySession.tables, sessionSkipped: Boolean(bySession.skipped) };
}

function _resetForTests() {
  columnMissingUntil = 0;
  warned = false;
}

module.exports = {
  COLUMN_RETRY_MS,
  isMissingColumnError,
  withSession,
  saveWithSession,
  cleanLogoutPush,
  dropTokens,
  dropForSessions,
  dropForSessionsLater,
  dropForLogout,
  _resetForTests,
};
