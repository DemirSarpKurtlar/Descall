"use strict";

/**
 * Ayarlar › Gizlilik (Settings v4): the stored privacy choices and who a viewer is to a person.
 * Rules (who sees what) live in lib/privacyRules.mjs, shared with the tab's preview.
 *
 * Stored:
 *   user_activity_settings.privacy        friends | servers | hidden (legacy "only-me" = hidden)
 *   user_activity_settings.hidden_apps     text[] "Asla paylaşılmayacak uygulamalar"
 *   users.typing_indicator                 "Yazıyor göstergesi" (default on)
 *   users.error_reports                    "Hata raporlarını gönder" (default on)
 *
 * The three new columns and the "servers" value come from
 * supabase/migrations/20261130g_privacy_controls.sql. Before it runs: hidden_apps reads as
 * empty, both switches read as on, saves answer not_ready, and the "servers" audience is
 * refused (not_ready) so the tab disables that one choice.
 */

const { isMissingColumn } = require("./forwardedMessage");

let rulesPromise = null;
/** The shared rule module (ESM). */
function rules() {
  if (!rulesPromise) rulesPromise = import("./privacyRules.mjs");
  return rulesPromise;
}

function db() {
  return require("../db/supabase");
}

const SETTINGS_COLS = "privacy, show_game_activity, show_app_activity, show_browser, show_descall_time";
const IGNORABLE = new Set(["PGRST116", "42P01"]);

// Migration state, learned from the first query that touches the new columns. Rechecked
// every 10 minutes so applying the migration needs no restart.
const RECHECK_MS = 10 * 60 * 1000;
const missing = { hidden_apps: 0, typing_indicator: 0, error_reports: 0 };
function isMissing(col, now = Date.now()) {
  return missing[col] && now - missing[col] < RECHECK_MS;
}
function markMissing(col) {
  missing[col] = Date.now();
}
function markPresent(col) {
  missing[col] = 0;
}

/** A user's activity settings, normalized ({ settings, ready: { hiddenApps } }). */
async function loadActivitySettings(userId) {
  const { normalizeSettings } = await rules();
  if (!userId) return { settings: normalizeSettings(null), ready: { hiddenApps: !isMissing("hidden_apps") } };
  const withApps = !isMissing("hidden_apps");
  let { data, error } = await db()
    .from("user_activity_settings")
    .select(withApps ? `${SETTINGS_COLS}, hidden_apps` : SETTINGS_COLS)
    .eq("user_id", userId)
    .maybeSingle();
  if (error && withApps && isMissingColumn(error, "hidden_apps")) {
    markMissing("hidden_apps");
    ({ data, error } = await db().from("user_activity_settings").select(SETTINGS_COLS).eq("user_id", userId).maybeSingle());
  } else if (!error && withApps) {
    markPresent("hidden_apps");
  }
  if (error && !IGNORABLE.has(String(error.code || ""))) {
    // Unknown failure: the most private reading (nobody sees the activity).
    return { settings: { ...normalizeSettings(data), privacy: "hidden" }, ready: { hiddenApps: !isMissing("hidden_apps") }, failed: true };
  }
  return { settings: normalizeSettings(data), ready: { hiddenApps: !isMissing("hidden_apps") } };
}

/** Many users' settings at once: Map userId -> normalized settings. */
async function loadActivitySettingsMany(ids) {
  const { normalizeSettings } = await rules();
  const out = new Map();
  const list = [...new Set((ids || []).filter(Boolean))];
  if (!list.length) return out;
  const withApps = !isMissing("hidden_apps");
  let { data, error } = await db()
    .from("user_activity_settings")
    .select(withApps ? `user_id, ${SETTINGS_COLS}, hidden_apps` : `user_id, ${SETTINGS_COLS}`)
    .in("user_id", list);
  if (error && withApps && isMissingColumn(error, "hidden_apps")) {
    markMissing("hidden_apps");
    ({ data, error } = await db().from("user_activity_settings").select(`user_id, ${SETTINGS_COLS}`).in("user_id", list));
  }
  const byId = new Map((data || []).map((r) => [r.user_id, r]));
  for (const id of list) {
    out.set(id, error ? { ...normalizeSettings(null), privacy: "hidden" } : normalizeSettings(byId.get(id)));
  }
  return out;
}

/**
 * Save part of the activity settings. Returns { ok, error? }: "not_ready" when the patch
 * needs the migration (hidden_apps or the "servers" audience) and it has not run.
 */
async function saveActivitySettings(userId, patch) {
  const row = { user_id: userId, updated_at: new Date().toISOString(), ...patch };
  if ("hidden_apps" in row && isMissing("hidden_apps")) return { ok: false, error: "not_ready" };
  if (row.privacy === "servers" && isMissing("hidden_apps")) return { ok: false, error: "not_ready" };
  const { error } = await db().from("user_activity_settings").upsert(row, { onConflict: "user_id" });
  if (!error) {
    if ("hidden_apps" in row) markPresent("hidden_apps");
    return { ok: true };
  }
  if (isMissingColumn(error, "hidden_apps")) {
    markMissing("hidden_apps");
    return { ok: false, error: "not_ready" };
  }
  // The old CHECK on privacy (before the migration) refuses "servers".
  if (String(error.code || "") === "23514") return { ok: false, error: "not_ready" };
  return { ok: false, error: "failed" };
}

// ─── Account switches (users.typing_indicator / users.error_reports) ─────────
const TTL_MS = 60 * 1000;
const prefCache = new Map(); // userId -> { typingIndicator, errorReports, at }

async function loadPrefs(userId, { now = Date.now() } = {}) {
  const fallback = { typingIndicator: true, errorReports: true };
  if (!userId) return { ...fallback, ready: false };
  const hit = prefCache.get(userId);
  if (hit && now - hit.at < TTL_MS) return { typingIndicator: hit.typingIndicator, errorReports: hit.errorReports, ready: true };
  if (isMissing("typing_indicator", now)) return { ...fallback, ready: false };
  const { data, error } = await db().from("users").select("typing_indicator, error_reports").eq("id", userId).maybeSingle();
  if (error) {
    if (isMissingColumn(error, "typing_indicator") || isMissingColumn(error, "error_reports")) {
      markMissing("typing_indicator");
      markMissing("error_reports");
    }
    return { ...fallback, ready: !isMissing("typing_indicator") };
  }
  markPresent("typing_indicator");
  markPresent("error_reports");
  const out = { typingIndicator: data?.typing_indicator !== false, errorReports: data?.error_reports !== false };
  prefCache.set(userId, { ...out, at: now });
  return { ...out, ready: true };
}

/** Patch { typingIndicator?, errorReports? }. { ok, typingIndicator, errorReports } | { ok: false, error }. */
async function savePrefs(userId, patch = {}) {
  const row = {};
  if (typeof patch.typingIndicator === "boolean") row.typing_indicator = patch.typingIndicator;
  if (typeof patch.errorReports === "boolean") row.error_reports = patch.errorReports;
  if (!Object.keys(row).length) return { ok: false, error: "nothing_to_save" };
  if (isMissing("typing_indicator")) return { ok: false, error: "not_ready" };
  const { error } = await db().from("users").update(row).eq("id", userId);
  if (error) {
    if (isMissingColumn(error, "typing_indicator") || isMissingColumn(error, "error_reports")) {
      markMissing("typing_indicator");
      markMissing("error_reports");
      return { ok: false, error: "not_ready" };
    }
    return { ok: false, error: "failed" };
  }
  prefCache.delete(userId);
  const fresh = await loadPrefs(userId);
  return { ok: true, typingIndicator: fresh.typingIndicator, errorReports: fresh.errorReports };
}

/** "Yazıyor göstergesi": may this user's typing reach anyone? (on when unknown) */
async function typingEnabled(userId) {
  try {
    return (await loadPrefs(userId)).typingIndicator !== false;
  } catch {
    return true;
  }
}

/** "Hata raporlarını gönder": does this account want its error reports stored? */
async function errorReportsEnabled(userId) {
  try {
    return (await loadPrefs(userId)).errorReports !== false;
  } catch {
    return true;
  }
}

// ─── Who is the viewer to the person ─────────────────────────────────────────
/** Servers both users belong to (temporary guest seats do not count). */
async function sharesServer(a, b) {
  if (!a || !b || a === b) return false;
  const { data, error } = await db().from("server_members").select("server_id, user_id, temporary").in("user_id", [a, b]);
  if (error || !Array.isArray(data)) return false;
  const mine = new Set();
  const theirs = new Set();
  for (const r of data) {
    if (r.temporary) continue;
    if (r.user_id === a) mine.add(r.server_id);
    else if (r.user_id === b) theirs.add(r.server_id);
  }
  for (const id of mine) if (theirs.has(id)) return true;
  return false;
}

/**
 * self | friend | server | other. A block either way is "other" (sees nothing).
 * `needServer`: only look up shared servers when the answer can change something.
 */
async function relationOf(viewerId, targetId, { needServer = true } = {}) {
  if (!viewerId || !targetId) return "other";
  if (String(viewerId) === String(targetId)) return "self";
  try {
    const { isBlockedEitherWay } = require("./blocking");
    if (await isBlockedEitherWay(viewerId, targetId)) return "other";
  } catch {
    /* no block list: go on */
  }
  let friends = false;
  try {
    const { areAcceptedFriends } = require("./groupMembership");
    friends = await areAcceptedFriends(viewerId, targetId);
  } catch {
    friends = false;
  }
  if (friends) return "friend";
  if (needServer && (await sharesServer(viewerId, targetId))) return "server";
  return "other";
}

function _resetForTests() {
  prefCache.clear();
  for (const k of Object.keys(missing)) missing[k] = 0;
}

module.exports = {
  rules,
  loadActivitySettings,
  loadActivitySettingsMany,
  saveActivitySettings,
  loadPrefs,
  savePrefs,
  typingEnabled,
  errorReportsEnabled,
  sharesServer,
  relationOf,
  _resetForTests,
};
