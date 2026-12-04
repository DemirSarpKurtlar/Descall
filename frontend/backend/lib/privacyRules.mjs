/**
 * Ayarlar › Gizlilik (Settings v4, draft B): who sees what of a person, as ONE pure module.
 *
 * The server applies these rules wherever activity is broadcast or returned
 * (socket/activityHandlers.js, routes/activity.js, routes/activityPresenceBatch.js,
 * routes/premiumGaming.js), typing relays (socket/handlers.js) and read receipts
 * (lib/readReceipts.js); the Gizlilik tab's "Başkaları ne görüyor" preview calls
 * previewFor() with the same settings, so the preview never claims something the
 * server does not do. Imported by the backend with import() and by the web app directly.
 *
 * Relations (viewer → the person):
 *   self    the person themselves (sees everything)
 *   friend  accepted friendship, no block either way
 *   server  shares a server (not a temporary guest seat), not a friend, no block
 *   other   anyone else (and everyone across a block)
 *
 * Activity audience (user_activity_settings.privacy):
 *   friends (default)  friends see the live activity, the history and the Descall time
 *   servers            friends and people who share a server with you
 *   nobody             nobody ("hidden"; the legacy "only-me" reads the same)
 */

export const AUDIENCES = Object.freeze(["friends", "servers", "nobody"]);
export const VIEWERS = Object.freeze(["friend", "server", "other"]);
export const RELATIONS = Object.freeze(["self", "friend", "server", "other"]);
export const MAX_HIDDEN_APPS = 50;
export const MAX_APP_NAME = 100;
/** The client logs time spent in Descall as rows with this app_name (hooks/useActivity.js). */
export const DESCALL_APP_NAME = "Descall";

export const SETTINGS_DEFAULTS = Object.freeze({
  privacy: "friends",
  show_game_activity: true,
  show_app_activity: true,
  show_browser: false,
  show_descall_time: true,
  hidden_apps: Object.freeze([]),
});

/** Stored privacy value → audience. Unknown values fall back to the default (friends). */
export function audienceOf(privacy) {
  const p = String(privacy || "");
  if (p === "servers") return "servers";
  if (p === "hidden" || p === "only-me") return "nobody";
  return "friends";
}

/** Audience → the value stored in user_activity_settings.privacy. */
export function privacyValue(audience) {
  if (audience === "servers") return "servers";
  if (audience === "nobody") return "hidden";
  return "friends";
}

/** One app / game name as stored: trimmed, inner whitespace collapsed, capped. */
export function normalizeAppName(name) {
  if (typeof name !== "string") return "";
  return name.replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim().slice(0, MAX_APP_NAME);
}

/** Matching key of an app identity (case and width insensitive). */
export function appKey(name) {
  const n = normalizeAppName(name);
  if (!n) return "";
  try {
    return n.normalize("NFKC").toLocaleLowerCase("en-US");
  } catch {
    return n.toLowerCase();
  }
}

/** The "never share" list: strings only, no blanks, no duplicates (by key), at most MAX_HIDDEN_APPS. */
export function normalizeHiddenApps(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  const seen = new Set();
  for (const item of list) {
    const name = normalizeAppName(item);
    const key = appKey(name);
    if (!key || seen.has(key) || key === appKey(DESCALL_APP_NAME)) continue;
    seen.add(key);
    out.push(name);
    if (out.length >= MAX_HIDDEN_APPS) break;
  }
  return out;
}

/** A user_activity_settings row (or nothing) with every default filled in. */
export function normalizeSettings(row) {
  const r = row && typeof row === "object" ? row : {};
  return {
    privacy: typeof r.privacy === "string" && r.privacy ? r.privacy : SETTINGS_DEFAULTS.privacy,
    show_game_activity: r.show_game_activity !== false,
    show_app_activity: r.show_app_activity !== false,
    show_browser: r.show_browser === true,
    show_descall_time: r.show_descall_time !== false,
    hidden_apps: normalizeHiddenApps(r.hidden_apps),
  };
}

/** Does the audience let this relation see the activity at all? */
export function relationAllowed(audience, relation) {
  if (relation === "self") return true;
  if (audience === "nobody") return false;
  if (relation === "friend") return audience === "friends" || audience === "servers";
  if (relation === "server") return audience === "servers";
  return false;
}

/** Both row shapes: database (app_name / app_type) and socket / client (appName / appType). */
function fieldsOf(entry) {
  const e = entry && typeof entry === "object" ? entry : {};
  return {
    name: e.app_name ?? e.appName ?? "",
    type: String(e.app_type ?? e.appType ?? "app").toLowerCase(),
    manual: e.is_manual === true || e.isManual === true || String(e.app_type ?? e.appType ?? "") === "manual",
  };
}

/** game | browser | descall | manual | app (music, dev, creative, ... count as app). */
export function activityKind(entry) {
  const { name, type, manual } = fieldsOf(entry);
  if (manual) return "manual";
  if (appKey(name) === appKey(DESCALL_APP_NAME)) return "descall";
  if (type === "game") return "game";
  if (type === "browser") return "browser";
  return "app";
}

/** The switch that governs a kind. A manual status is governed by the audience only. */
export function kindShared(kind, settings) {
  const s = normalizeSettings(settings);
  if (kind === "game") return s.show_game_activity;
  if (kind === "browser") return s.show_browser;
  if (kind === "descall") return s.show_descall_time;
  if (kind === "manual") return true;
  return s.show_app_activity;
}

/** On the "never share" list? Matched on the detected app / game identity (its name). */
export function isExcluded(entry, hiddenApps) {
  const { name, manual } = fieldsOf(typeof entry === "string" ? { app_name: entry } : entry);
  if (manual) return false;
  const key = appKey(name);
  if (!key) return false;
  return normalizeHiddenApps(hiddenApps).some((n) => appKey(n) === key);
}

/** May the activity leave the device / the server at all (any viewer but the person)? */
export function activityShareable(entry, settings) {
  if (!entry) return false;
  const s = normalizeSettings(settings);
  return kindShared(activityKind(entry), s) && !isExcluded(entry, s.hidden_apps);
}

/** The live activity (user_presence row or socket payload) for one viewer. */
export function liveActivityVisible({ relation, settings, activity, invisible = false } = {}) {
  if (!activity) return false;
  if (relation === "self") return true;
  const s = normalizeSettings(settings);
  if (!relationAllowed(audienceOf(s.privacy), relation)) return false;
  if (invisible) return false;
  return activityShareable(activity, s);
}

/** One history row (user_activity_log) for one viewer. */
export function historyRowVisible({ relation, settings, row } = {}) {
  if (!row) return false;
  if (relation === "self") return true;
  const s = normalizeSettings(settings);
  if (!relationAllowed(audienceOf(s.privacy), relation)) return false;
  return activityShareable(row, s);
}

/** "Descall'da bugün 2 sa 14 dk" for one viewer. */
export function usageVisible({ relation, settings } = {}) {
  if (relation === "self") return true;
  const s = normalizeSettings(settings);
  return relationAllowed(audienceOf(s.privacy), relation) && s.show_descall_time;
}

/**
 * Live push to friends after a change: "update" with the activity, or "clear".
 * Server members (audience servers) read it on demand (GET /api/activity/user/:id/glance).
 */
export function broadcastPlan({ settings, activity, invisible = false } = {}) {
  const s = normalizeSettings(settings);
  if (!activity || invisible) return "clear";
  if (audienceOf(s.privacy) === "nobody") return "clear";
  return activityShareable(activity, s) ? "update" : "clear";
}

/** "Görüldü": only in DMs and groups, i.e. with friends, and only while the switch is on. */
export function seenVisible({ relation, readReceipts = true } = {}) {
  if (relation === "self") return readReceipts !== false;
  return relation === "friend" && readReceipts !== false;
}

/** "yazıyor": DMs (friends) and server channels (server members) while the switch is on. */
export function typingVisible({ relation, typingIndicator = true } = {}) {
  if (typingIndicator === false) return false;
  return relation === "self" || relation === "friend" || relation === "server";
}

/** The relation for the preview's viewer switch. */
export function relationOfViewer(viewer) {
  return viewer === "friend" ? "friend" : viewer === "server" ? "server" : "other";
}

/** Seconds spent in Descall since dayStartMs and weekStartMs (rows: history, raw or grouped). */
export function usageTotals(rows, { dayStartMs, weekStartMs } = {}) {
  let today = 0;
  let week = 0;
  for (const r of rows || []) {
    if (activityKind(r) !== "descall") continue;
    const at = Date.parse(r?.started_at ?? r?.startedAt ?? "");
    const sec = Math.max(0, Number(r?.duration_sec ?? r?.durationSec) || 0);
    if (!Number.isFinite(at) || !sec) continue;
    if (Number.isFinite(dayStartMs) && at >= dayStartMs) today += sec;
    if (Number.isFinite(weekStartMs) && at >= weekStartMs) week += sec;
  }
  return { todaySec: Math.round(today), weekSec: Math.round(week) };
}

/** Local midnight today and local Monday 00:00 of this week, in ms. */
export function periodStarts(now = new Date()) {
  const d = new Date(now.getTime ? now.getTime() : Number(now));
  const day = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const dow = (d.getDay() + 6) % 7; // Monday = 0
  const week = new Date(d.getFullYear(), d.getMonth(), d.getDate() - dow).getTime();
  return { dayStartMs: day, weekStartMs: week };
}

/**
 * Everything the preview shows for one viewer.
 *   viewer        friend | server | other
 *   settings      user_activity_settings (normalized here)
 *   readReceipts  users.read_receipts
 *   typingIndicator users.typing_indicator
 *   activity      the live activity as the device has it (or null)
 *   invisible     the person's status is "Görünmez"
 *   usage         { todaySec, weekSec } from their own history
 *   scanner       the device detects games / apps (desktop shells): adds the game / app /
 *                 browser rows to the list; elsewhere those are never detected
 */
export function previewFor({ viewer = "friend", settings, readReceipts = true, typingIndicator = true, activity = null, invisible = false, usage = null, scanner = false } = {}) {
  const relation = relationOfViewer(viewer);
  const s = normalizeSettings(settings);
  const audience = audienceOf(s.privacy);
  const allowed = relationAllowed(audience, relation);
  const live = (kind) => allowed && !invisible && kindShared(kind, s);

  let activityState = "none";
  if (activity) {
    if (!allowed) activityState = "hidden";
    else if (invisible) activityState = "invisible";
    else if (isExcluded(activity, s.hidden_apps)) activityState = "excluded";
    else if (!kindShared(activityKind(activity), s)) activityState = "off";
    else activityState = "shown";
  } else if (!allowed) activityState = "hidden";

  const showUsage = usageVisible({ relation, settings: s });
  const items = [];
  if (scanner) {
    items.push({ key: "game", visible: live("game") });
    items.push({ key: "app", visible: live("app") });
    items.push({ key: "browser", visible: live("browser") });
  }
  items.push({ key: "usage", visible: showUsage });
  items.push({ key: "seen", visible: seenVisible({ relation, readReceipts }) });
  items.push({ key: "typing", visible: typingVisible({ relation, typingIndicator }) });

  return {
    relation,
    audience,
    activity: activityState === "shown" ? activity : null,
    activityState,
    usage: showUsage && usage ? usage : null,
    seen: seenVisible({ relation, readReceipts }),
    typing: typingVisible({ relation, typingIndicator }),
    canMessage: relation === "friend" || relation === "server",
    items,
  };
}
