"use strict";

/**
 * Ayarlar v4 Hesabım + Güvenlik: the pure rules (no database, no clock unless passed).
 *
 *   prefs           sign-in alert choices with their defaults (new device, failed passwords,
 *                   channel e-mail | app | both). Password / e-mail changes always alert.
 *   deviceKey       what "a device we saw before" means: the keyed hash of the app's install
 *                   id when the request carried one, else a coarse "browser + OS" key, so a
 *                   client without the id still does not alert on every sign-in.
 *   deviceLabel     language-neutral device name for alerts ("Chrome · Windows",
 *                   "Descall · iPhone").
 *   throttle        at most one alert of a kind per account per window, and a daily cap.
 *   failure counter three wrong passwords in a row within 15 minutes = one alert.
 *   sign-in methods what can still sign this account in, and whether a provider may go.
 */

const ALERT_CHANNELS = Object.freeze(["email", "app", "both"]);
const DEFAULT_PREFS = Object.freeze({ newDevice: true, failedAttempts: true, channel: "both" });
const TRUST_DAYS = 30;
const FAILED_THRESHOLD = 3;
const FAILED_WINDOW_MS = 15 * 60 * 1000;
const THROTTLE = Object.freeze({
  newDevice: { windowMs: 10 * 60 * 1000, perDay: 6 },
  failed: { windowMs: 60 * 60 * 1000, perDay: 4 },
  change: { windowMs: 60 * 1000, perDay: 20 },
  freeze: { windowMs: 60 * 1000, perDay: 10 },
});
const DAY_MS = 24 * 60 * 60 * 1000;
const PROVIDERS = Object.freeze(["google", "apple"]);

/** Row of public.account_security (or null) -> the prefs the UI and the alerts use. */
function prefsFromRow(row) {
  if (!row) return { ...DEFAULT_PREFS };
  return {
    newDevice: row.alert_new_device !== false,
    failedAttempts: row.alert_failed !== false,
    channel: ALERT_CHANNELS.includes(row.alert_channel) ? row.alert_channel : DEFAULT_PREFS.channel,
  };
}

/**
 * Validates a PUT body. Returns { ok, patch } with only the keys that were sent, or
 * { ok: false, error } for a wrong type / unknown channel. An empty body is an error.
 */
function cleanPrefsPatch(body) {
  const b = body && typeof body === "object" ? body : {};
  const patch = {};
  if ("newDevice" in b) {
    if (typeof b.newDevice !== "boolean") return { ok: false, error: "newDevice" };
    patch.alert_new_device = b.newDevice;
  }
  if ("failedAttempts" in b) {
    if (typeof b.failedAttempts !== "boolean") return { ok: false, error: "failedAttempts" };
    patch.alert_failed = b.failedAttempts;
  }
  if ("channel" in b) {
    if (!ALERT_CHANNELS.includes(b.channel)) return { ok: false, error: "channel" };
    patch.alert_channel = b.channel;
  }
  if (!Object.keys(patch).length) return { ok: false, error: "empty" };
  return { ok: true, patch };
}

function wantsEmail(prefs) {
  return prefs.channel === "email" || prefs.channel === "both";
}
function wantsApp(prefs) {
  return prefs.channel === "app" || prefs.channel === "both";
}

/** { os, client } from a User-Agent: client "descall" for the apps, else the browser. */
function parseAgent(userAgent = "") {
  const ua = String(userAgent || "");
  let os = "other";
  if (/iPad/i.test(ua)) os = "ipad";
  else if (/iPhone|iPod/i.test(ua)) os = "iphone";
  else if (/Android/i.test(ua)) os = "android";
  else if (/Windows/i.test(ua)) os = "windows";
  else if (/Mac OS X|Macintosh/i.test(ua)) os = "macos";
  else if (/CrOS/i.test(ua)) os = "chromeos";
  else if (/Linux/i.test(ua)) os = "linux";

  let client = "browser";
  if (/Descall|Electron|Tauri/i.test(ua)) client = "descall";
  else if ((os === "iphone" || os === "ipad") && !/Safari\//i.test(ua) && !/CriOS|FxiOS|EdgiOS/i.test(ua)) client = "descall";
  else if (os === "android" && /; wv\)/i.test(ua)) client = "descall";
  else if (/Edg\//i.test(ua) || /EdgiOS/i.test(ua)) client = "edge";
  else if (/OPR\//i.test(ua) || /Opera/i.test(ua)) client = "opera";
  else if (/Firefox\//i.test(ua) || /FxiOS/i.test(ua)) client = "firefox";
  else if (/Chrome\//i.test(ua) || /CriOS/i.test(ua)) client = "chrome";
  else if (/Safari\//i.test(ua)) client = "safari";
  return { os, client };
}

const OS_NAME = Object.freeze({ windows: "Windows", macos: "macOS", linux: "Linux", chromeos: "ChromeOS", iphone: "iPhone", ipad: "iPad", android: "Android", other: "" });
const CLIENT_NAME = Object.freeze({ descall: "Descall", chrome: "Chrome", firefox: "Firefox", safari: "Safari", edge: "Edge", opera: "Opera", browser: "" });

/** "Chrome · Windows", "Descall · iPhone"; never empty ("Descall" at worst). */
function deviceLabel(userAgent) {
  const { os, client } = parseAgent(userAgent);
  const parts = [CLIENT_NAME[client], OS_NAME[os]].filter(Boolean);
  return parts.length ? parts.join(" · ") : "Descall";
}

/**
 * Key of "this device" for the new-device check: "d:<hash>" from the app's install id,
 * else "a:<client>-<os>" (coarse: a second Chrome on Windows is not a new device).
 */
function deviceKey({ deviceHash, userAgent } = {}) {
  const h = String(deviceHash || "").trim();
  if (/^[a-f0-9]{16,96}$/i.test(h)) return `d:${h.toLowerCase()}`;
  const { os, client } = parseAgent(userAgent);
  return `a:${client}-${os}`;
}

/**
 * Decides the new-device alert. `known` = device keys this account signed in from before,
 * `sessionKeys` = keys of the sessions open right before this one. The first sign-in after
 * the table exists (nothing known yet) only learns: no alert storm on the day it ships.
 */
function newDeviceVerdict({ key, known = [], sessionKeys = [] }) {
  const seen = new Set([...(known || []), ...(sessionKeys || [])]);
  if (!known || known.length === 0) return { alert: false, learn: true, reason: "first" };
  if (seen.has(key)) return { alert: false, learn: true, reason: "known" };
  return { alert: true, learn: true, reason: "new" };
}

/**
 * Throttle book: Map key -> { last, day: [timestamps] }. Returns true (and records) when
 * an alert of `kind` for `userId` may go out at `now`.
 */
function allowAlert(book, userId, kind, now = Date.now()) {
  const rule = THROTTLE[kind] || THROTTLE.change;
  const k = `${userId}:${kind}`;
  const entry = book.get(k) || { last: 0, day: [] };
  const day = entry.day.filter((t) => now - t < DAY_MS);
  if (entry.last && now - entry.last < rule.windowMs) return false;
  if (day.length >= rule.perDay) return false;
  day.push(now);
  book.set(k, { last: now, day });
  if (book.size > 20000) {
    // Oldest entries go first (insertion order); the cap keeps memory bounded.
    const drop = book.size - 15000;
    let i = 0;
    for (const key of book.keys()) {
      if (i++ >= drop) break;
      book.delete(key);
    }
  }
  return true;
}

/**
 * Wrong-password streak: Map userId -> [timestamps]. Returns the streak length after this
 * failure, counted inside the window; `alert` is true exactly when it reaches the threshold.
 */
function noteFailure(streaks, userId, now = Date.now()) {
  const list = (streaks.get(userId) || []).filter((t) => now - t < FAILED_WINDOW_MS);
  list.push(now);
  streaks.set(userId, list.slice(-20));
  if (streaks.size > 20000) {
    const first = streaks.keys().next().value;
    streaks.delete(first);
  }
  return { count: list.length, alert: list.length === FAILED_THRESHOLD };
}

/**
 * Sign-in methods of an account. `passkeys` counts as a way in, but the rule for removing
 * Google / Apple only counts the password and the other provider: a passkey lives on one
 * device and is not offered on every platform, so it can not be the last way in.
 */
function signInMethods({ hasPassword, googleLinked, appleLinked, passkeys = 0 }) {
  const list = [];
  if (hasPassword) list.push("password");
  if (googleLinked) list.push("google");
  if (appleLinked) list.push("apple");
  if (passkeys > 0) list.push("passkey");
  return list;
}

function canUnlink(provider, state) {
  if (!PROVIDERS.includes(provider)) return { ok: false, reason: "unknown" };
  const linked = provider === "google" ? state.googleLinked : state.appleLinked;
  if (!linked) return { ok: false, reason: "not_linked" };
  const other = provider === "google" ? state.appleLinked : state.googleLinked;
  if (!state.hasPassword && !other) return { ok: false, reason: "last_method" };
  return { ok: true };
}

/** auth_provider after linking / unlinking ("local", "google", "local+google", "local+apple" …). */
function providerAfter(current, provider, linked) {
  const parts = new Set(
    String(current || "local")
      .split("+")
      .map((s) => s.trim())
      .filter((s) => s && s !== "deleted")
  );
  if (linked) parts.add(provider);
  else parts.delete(provider);
  if (!parts.size) parts.add("local");
  const order = ["local", "password", "google", "apple"];
  const known = order.filter((p) => parts.has(p));
  const rest = [...parts].filter((p) => !order.includes(p)).sort();
  return [...known, ...rest].join("+");
}

/** Trusted-device expiry from `now`. */
function trustExpiry(now = Date.now()) {
  return new Date(now + TRUST_DAYS * DAY_MS).toISOString();
}

function isTrustActive(row, now = Date.now()) {
  if (!row?.expires_at) return false;
  const t = Date.parse(row.expires_at);
  return Number.isFinite(t) && t > now;
}

/** "85.105.x.x" style mask for an IPv4, "2a02:4e0:…" for IPv6 (sessions list, alerts). */
function maskIp(ip) {
  const s = String(ip || "").trim().replace(/^::ffff:/i, "");
  const v4 = s.match(/^(\d{1,3})\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
  if (v4) return `${v4[1]}.${v4[2]}.•••.•••`;
  if (s.includes(":")) {
    const parts = s.split(":").filter(Boolean);
    return parts.length ? `${parts.slice(0, 2).join(":")}:••••` : "";
  }
  return "";
}

module.exports = {
  ALERT_CHANNELS,
  DEFAULT_PREFS,
  TRUST_DAYS,
  FAILED_THRESHOLD,
  FAILED_WINDOW_MS,
  THROTTLE,
  PROVIDERS,
  prefsFromRow,
  cleanPrefsPatch,
  wantsEmail,
  wantsApp,
  parseAgent,
  deviceLabel,
  deviceKey,
  newDeviceVerdict,
  allowAlert,
  noteFailure,
  signInMethods,
  canUnlink,
  providerAfter,
  trustExpiry,
  isTrustActive,
  maskIp,
};
