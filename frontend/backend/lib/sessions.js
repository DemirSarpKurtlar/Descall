"use strict";

// Session ids: RFC 4122 v4 from node:crypto (same format the uuid package produced).
const { randomUUID } = require("node:crypto");
const supabase = require("../db/supabase");

const MAX_SESSIONS_PER_USER = 10;

/** Lightweight device/browser label from a User-Agent string — no extra deps. */
function describeDevice(userAgent = "") {
  const ua = String(userAgent || "");
  if (/Descall-Electron/i.test(ua) || /Electron/i.test(ua)) return "Descall Desktop";
  if (/Descall-Android|; wv\)/i.test(ua) || (/Android/i.test(ua) && /Descall/i.test(ua))) return "Descall Android";

  let os = "Unknown OS";
  if (/Windows/i.test(ua)) os = "Windows";
  else if (/iPhone|iPad|iPod/i.test(ua)) os = "iOS";
  else if (/Android/i.test(ua)) os = "Android";
  else if (/Mac OS X/i.test(ua)) os = "macOS";
  else if (/Linux/i.test(ua)) os = "Linux";

  let browser = "Browser";
  if (/Edg\//i.test(ua)) browser = "Edge";
  else if (/OPR\//i.test(ua) || /Opera/i.test(ua)) browser = "Opera";
  else if (/Chrome\//i.test(ua) && !/Chromium/i.test(ua)) browser = "Chrome";
  else if (/Firefox\//i.test(ua)) browser = "Firefox";
  else if (/Safari\//i.test(ua) && !/Chrome/i.test(ua)) browser = "Safari";

  return `${browser} on ${os}`;
}

function clientIp(req) {
  // Express resolves req.ip from the trusted hop (trust proxy = 1 on Render).
  // The first X-Forwarded-For value is client-controlled and must not be used.
  if (req?.ip) return req.ip;
  const fwd = req?.headers?.["x-forwarded-for"];
  if (typeof fwd === "string" && fwd.length) {
    const parts = fwd.split(",").map((s) => s.trim()).filter(Boolean);
    return parts[parts.length - 1] || "unknown";
  }
  return req?.socket?.remoteAddress || "unknown";
}

/**
 * Append a new session to the user's active_sessions column, keep only the
 * most recent MAX_SESSIONS_PER_USER, and return the created session + full
 * list. active_sessions is the durable source of truth shown in Settings;
 * instant revocation is layered on top via an in-memory set (see
 * runtime/sharedState.revokedSessionIds) checked on every request.
 */
const SIGN_IN_METHODS = new Set(["password", "passkey", "google", "apple", "2fa_totp", "2fa_recovery", "2fa_email", "register"]);

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Client-measured time from the sign-in screen to the request, in ms (150 ms .. 3 min). */
function cleanSignInMs(v) {
  const n = Math.round(Number(v));
  return Number.isFinite(n) && n >= 150 && n <= 180000 ? n : null;
}

/**
 * Coarse place of the sign-in from the CDN geo headers ({ country, city }, never the IP),
 * shown in Ayarlar > Güvenlik > Aktif oturumlar. Nothing when the edge sent none.
 */
function placeField(headers) {
  if (!headers) return {};
  try {
    const p = require("./passkeys/center").placeFromHeaders(headers);
    return p && p.country ? { place: { country: p.country, city: p.city || "" } } : {};
  } catch {
    return {};
  }
}

/**
 * @param {string} [opts.method] how this session signed in (shown in Settings > Sessions,
 *   e.g. "passkey"); unknown values are dropped.
 * @param {string} [opts.passkeyId] the passkey row that opened it (Settings > Passkeys can end
 *   the sessions of a passkey it removes).
 * @param {number} [opts.signInMs] client-measured sign-in time (the passkey center compares
 *   passkey and password sign-in speed).
 */
async function createSession(userId, { userAgent, ip, deviceId, method, passkeyId, signInMs, headers } = {}) {
  // 3.5.0: keyed hash of the app's device id, so an admin can ban this device
  // (lib/accessBans.js). Never sent back to clients (routes/auth.js strips it).
  let deviceHash = null;
  try {
    deviceHash = require("./accessBans").fingerprintOf({ deviceId }).device;
  } catch {
    deviceHash = null;
  }
  const session = {
    id: randomUUID(),
    device: describeDevice(userAgent),
    ip: ip || "unknown",
    ...(deviceHash ? { deviceHash } : {}),
    userAgent: String(userAgent || "").slice(0, 300),
    ...(SIGN_IN_METHODS.has(method) ? { method } : {}),
    ...(typeof passkeyId === "string" && UUID_RE.test(passkeyId) ? { passkeyId } : {}),
    ...(cleanSignInMs(signInMs) ? { signInMs: cleanSignInMs(signInMs) } : {}),
    ...placeField(headers),
    createdAt: new Date().toISOString(),
    lastActiveAt: new Date().toISOString(),
  };

  const { data: userRow } = await supabase
    .from("users")
    .select("active_sessions")
    .eq("id", userId)
    .maybeSingle();

  const existing = Array.isArray(userRow?.active_sessions) ? userRow.active_sessions : [];
  const next = [session, ...existing].slice(0, MAX_SESSIONS_PER_USER);
  const droppedIds = existing.slice(MAX_SESSIONS_PER_USER - 1).map((s) => s && s.id).filter(Boolean);

  await supabase.from("users").update({ active_sessions: next }).eq("id", userId);

  // Oldest sessions pushed out by this sign-in: guard + their push tokens.
  rememberDropped(userId, droppedIds);

  return { session, sessions: next, droppedIds };
}

async function listSessions(userId) {
  const { data } = await supabase
    .from("users")
    .select("active_sessions")
    .eq("id", userId)
    .maybeSingle();
  return Array.isArray(data?.active_sessions) ? data.active_sessions : [];
}

/**
 * A session that ends also stops this device's notifications: its push tokens and
 * web push subscriptions are deleted (lib/pushSessionTokens.js, not awaited).
 * `pushHandled`: the caller already did it (POST /auth/logout awaits it).
 */
function rememberDropped(userId, ids, { pushHandled = false } = {}) {
  try {
    const { noteDroppedSessions } = require("./sessionGuard");
    noteDroppedSessions(userId, ids);
  } catch {
    /* session guard is best-effort on top of the row update */
  }
  if (pushHandled) return;
  try {
    require("./pushSessionTokens").dropForSessionsLater(userId, ids);
  } catch {
    /* push cleanup is best-effort on top of the row update */
  }
}

async function removeSession(userId, sessionId, opts = {}) {
  const sessions = await listSessions(userId);
  const next = sessions.filter((s) => s.id !== sessionId);
  await supabase.from("users").update({ active_sessions: next }).eq("id", userId);
  rememberDropped(userId, [sessionId], opts);
  return next;
}

async function removeOtherSessions(userId, keepSessionId) {
  const sessions = await listSessions(userId);
  const removed = sessions.filter((s) => s.id !== keepSessionId).map((s) => s.id);
  const next = sessions.filter((s) => s.id === keepSessionId);
  await supabase.from("users").update({ active_sessions: next }).eq("id", userId);
  rememberDropped(userId, removed);
  return { removed, sessions: next };
}

async function clearAllSessions(userId) {
  const sessions = await listSessions(userId);
  const removed = sessions.map((s) => s && s.id).filter(Boolean);
  await supabase.from("users").update({ active_sessions: [] }).eq("id", userId);
  rememberDropped(userId, removed);
  return removed;
}

async function touchSession(userId, sessionId) {
  if (!userId || !sessionId) return;
  try {
    const sessions = await listSessions(userId);
    const idx = sessions.findIndex((s) => s.id === sessionId);
    if (idx === -1) return;
    sessions[idx] = { ...sessions[idx], lastActiveAt: new Date().toISOString() };
    await supabase.from("users").update({ active_sessions: sessions }).eq("id", userId);
  } catch {
    /* best-effort */
  }
}

/** Remove these sessions (ids) of the user; returns the ids that were there. */
async function removeSessions(userId, ids) {
  const want = new Set((ids || []).filter(Boolean));
  if (!want.size) return [];
  const sessions = await listSessions(userId);
  const removed = sessions.filter((s) => want.has(s.id)).map((s) => s.id);
  if (!removed.length) return [];
  await supabase.from("users").update({ active_sessions: sessions.filter((s) => !want.has(s.id)) }).eq("id", userId);
  rememberDropped(userId, removed);
  return removed;
}

module.exports = {
  removeSessions,
  cleanSignInMs,
  describeDevice,
  clientIp,
  createSession,
  listSessions,
  removeSession,
  removeOtherSessions,
  clearAllSessions,
  touchSession,
  MAX_SESSIONS_PER_USER,
};
