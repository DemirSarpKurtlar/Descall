"use strict";

/**
 * Ayarlar v4 Hesabım + Güvenlik, the service the sign-in paths and routes/accountSecurity.js call.
 *
 *   onSignIn            every finished sign-in (password, Google, Apple, passkey, two-step code):
 *                       remembers the device and sends the "new device" alert when the account
 *                       never signed in from it (keyed hash of the install id, lib/accessBans.js).
 *   onFailedPassword    three wrong passwords in a row within 15 minutes = one alert.
 *   onAccountChange     password / e-mail change: the e-mail goes out as before (routes/auth.js
 *                       notifyAccountChange); here the in-app notice, the "last changed" time and,
 *                       for a new password, every trusted device is forgotten.
 *   onProviderChange    Google / Apple sign-in linked or removed (always e-mailed).
 *   reactivateIfFrozen  the next sign-in of a frozen account wakes it up, with a notice.
 *   skipSecondFactor    "Bu cihazı hatırla": the second step is skipped on a trusted device.
 *
 * Delivery follows the account's choice (e-mail, in-app or both; e-mail only to a verified
 * address) and is throttled per account (model.THROTTLE). Everything is best effort and never
 * throws into a sign-in; before the migration nothing is sent except what was sent before.
 */

const model = require("./model");
const store = require("./store");
const { buildAlertEmail } = require("./alertEmail");

const book = new Map();
const streaks = new Map();
let mailer = null;
let notifier = null;

function db() {
  return require("../../db/supabase");
}

function sendMail(msg) {
  if (mailer) return mailer(msg);
  return require("../mailer").sendEmail(msg);
}

function notify(io, userId, n) {
  if (notifier) return notifier(io, userId, n);
  if (!io) return undefined;
  try {
    const { pushNotification } = require("../../socket/handlers");
    if (typeof pushNotification === "function") pushNotification(io, String(userId), n);
  } catch (err) {
    console.warn("[accountSecurity] in-app notice failed:", err?.message || err);
  }
  return undefined;
}

function headersOf(req) {
  return (req && req.headers) || {};
}

function langOf(req) {
  const { langFrom } = require("../emailTemplates");
  return langFrom(headersOf(req)["accept-language"]);
}

function placeOf(req) {
  try {
    return require("../passkeys/center").placeFromHeaders(headersOf(req));
  } catch {
    return { country: "", city: "" };
  }
}

function timeZoneOf(req) {
  const raw = String(headersOf(req)["cf-timezone"] || headersOf(req)["x-vercel-ip-timezone"] || "");
  return /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)+$/.test(raw) ? raw : undefined;
}

function ioOf(req, io) {
  if (io) return io;
  try {
    return req?.app?.get?.("io") || require("../auditRuntime").getIo() || null;
  } catch {
    return null;
  }
}

async function loadUser(userId) {
  try {
    const { data } = await db().from("users").select("id, username, email, email_confirmed_at").eq("id", userId).maybeSingle();
    return data || null;
  } catch {
    return null;
  }
}

/** Sends the e-mail (when wanted and the address is verified) and the in-app notice. */
async function deliver({ req, io, userId, user, prefs, kind, emailVars = {}, app = null, forceEmail = false, forceApp = false }) {
  const who = user || (await loadUser(userId));
  const out = { email: false, app: false };
  const p = prefs || model.DEFAULT_PREFS;
  if ((forceEmail || model.wantsEmail(p)) && who?.email && who.email_confirmed_at) {
    try {
      const mail = buildAlertEmail({ kind, lang: langOf(req), place: placeOf(req), timeZone: timeZoneOf(req), at: new Date().toISOString(), ...emailVars });
      const res = await sendMail({ to: who.email, subject: mail.subject, text: mail.text, html: mail.html });
      out.email = Boolean(res?.sent || res?.skipped);
    } catch (err) {
      console.warn("[accountSecurity] alert e-mail failed:", err?.message || err);
    }
  }
  if (app && (forceApp || model.wantsApp(p))) {
    notify(ioOf(req, io), userId, { type: "security_alert", ...app, meta: { kind, ...(app.meta || {}) } });
    out.app = true;
  }
  return out;
}

/** Device hash of the request (X-Descall-Device), keyed like the sessions' deviceHash. */
function requestDeviceHash(req) {
  try {
    const raw = typeof req?.get === "function" ? req.get("x-descall-device") : headersOf(req)["x-descall-device"];
    return require("../accessBans").fingerprintOf({ deviceId: raw }).device || null;
  } catch {
    return null;
  }
}

async function onSignIn({ req, io, userId, session } = {}) {
  try {
    if (!userId) return { alerted: false };
    streaks.delete(String(userId));
    if (!session) return { alerted: false };
    const key = model.deviceKey({ deviceHash: session.deviceHash, userAgent: session.userAgent });
    const label = model.deviceLabel(session.userAgent);
    const known = await store.knownDeviceKeys(userId);
    if (!known.ready) return { alerted: false, ready: false };
    let others = [];
    try {
      const { listSessions } = require("../sessions");
      others = (await listSessions(userId)).filter((s) => s && s.id !== session.id);
    } catch {
      others = [];
    }
    const sessionKeys = others.map((s) => model.deviceKey({ deviceHash: s.deviceHash, userAgent: s.userAgent }));
    const verdict = model.newDeviceVerdict({ key, known: known.keys, sessionKeys });
    const learn = [{ key, label }];
    if (verdict.reason === "first") {
      for (const s of others) learn.push({ key: model.deviceKey({ deviceHash: s.deviceHash, userAgent: s.userAgent }), label: model.deviceLabel(s.userAgent) });
    }
    await store.rememberDevices(userId, learn);
    if (!verdict.alert) return { alerted: false, reason: verdict.reason };
    const { prefs } = await store.readPrefs(userId);
    if (!prefs.newDevice) return { alerted: false, reason: "off" };
    if (!model.allowAlert(book, String(userId), "newDevice")) return { alerted: false, reason: "throttled" };
    const sent = await deliver({
      req,
      io,
      userId,
      prefs,
      kind: "newDevice",
      emailVars: { device: label },
      app: { titleKey: "bot.notify.securityNewDeviceTitle", bodyKey: "bot.notify.securityNewDeviceBody", vars: { device: label }, meta: { sessionId: session.id } },
    });
    return { alerted: true, ...sent };
  } catch (err) {
    console.warn("[accountSecurity] onSignIn:", err?.message || err);
    return { alerted: false };
  }
}

async function onFailedPassword({ req, io, user } = {}) {
  try {
    if (!user?.id) return { alerted: false };
    const { count, alert } = model.noteFailure(streaks, String(user.id));
    if (!alert) return { alerted: false, count };
    const { ready, prefs } = await store.readPrefs(user.id);
    if (!ready || !prefs.failedAttempts) return { alerted: false, count };
    if (!model.allowAlert(book, String(user.id), "failed")) return { alerted: false, count, reason: "throttled" };
    const sent = await deliver({
      req,
      io,
      userId: user.id,
      user: user.email !== undefined ? user : null,
      prefs,
      kind: "failed",
      emailVars: { count },
      app: { titleKey: "bot.notify.securityFailedTitle", bodyKey: "bot.notify.securityFailedBody", vars: { count } },
    });
    return { alerted: true, count, ...sent };
  } catch (err) {
    console.warn("[accountSecurity] onFailedPassword:", err?.message || err);
    return { alerted: false };
  }
}

/** Password / e-mail change. The e-mail itself is sent by routes/auth.js notifyAccountChange. */
async function onAccountChange({ req, io, user, kind } = {}) {
  try {
    if (!user?.id) return;
    if (kind === "password") {
      await store.notePasswordChanged(user.id);
      // A new password forgets every "remember this device": the next sign-in asks again.
      await store.clearTrusted(user.id);
    }
    const { ready, prefs } = await store.readPrefs(user.id);
    if (!ready) return;
    if (!model.allowAlert(book, String(user.id), "change")) return;
    if (model.wantsApp(prefs)) {
      notify(ioOf(req, io), user.id, {
        type: "security_alert",
        titleKey: kind === "password" ? "bot.notify.securityPasswordTitle" : "bot.notify.securityEmailTitle",
        bodyKey: kind === "password" ? "bot.notify.securityPasswordBody" : "bot.notify.securityEmailBody",
        meta: { kind },
      });
    }
  } catch (err) {
    console.warn("[accountSecurity] onAccountChange:", err?.message || err);
  }
}

async function onProviderChange({ req, io, user, provider, linked } = {}) {
  const name = provider === "apple" ? "Apple" : "Google";
  const { prefs } = await store.readPrefs(user.id);
  return deliver({
    req,
    io,
    userId: user.id,
    user,
    prefs,
    kind: linked ? "linked" : "unlinked",
    emailVars: { provider: name },
    forceEmail: true,
    app: { titleKey: linked ? "bot.notify.securityLinkedTitle" : "bot.notify.securityUnlinkedTitle", bodyKey: "bot.notify.securityProviderBody", vars: { provider: name } },
  }).catch(() => ({}));
}

/** E-mail after a freeze (the account has no session left for an in-app notice). */
async function onFrozen({ req, user } = {}) {
  if (!user?.id) return {};
  return deliver({ req, userId: user.id, user, kind: "frozen", forceEmail: true }).catch(() => ({}));
}

/** Freezes the account (the caller ends the sessions). */
async function freeze(userId) {
  return store.setFrozen(userId, new Date().toISOString());
}

/**
 * Called by every sign-in path once all gates passed: a frozen account is active again and
 * gets a notice (e-mail + in-app, whatever the alert choice: it is about the account itself).
 */
async function reactivateIfFrozen({ req, io, userId } = {}) {
  try {
    const { ready, row } = await store.readRow(userId);
    if (!ready || !row?.frozen_at) return false;
    const res = await store.setFrozen(userId, null);
    if (!res.ok) return false;
    frozenCache.delete(String(userId));
    await deliver({
      req,
      io,
      userId,
      prefs: model.prefsFromRow(row),
      kind: "reactivated",
      forceEmail: true,
      forceApp: true,
      app: { titleKey: "bot.notify.securityReactivatedTitle", bodyKey: "bot.notify.securityReactivatedBody" },
    });
    return true;
  } catch (err) {
    console.warn("[accountSecurity] reactivate:", err?.message || err);
    return false;
  }
}

/* Frozen lookups for profile reads (GET /auth/users/:id): cached 60 s per account. */
const frozenCache = new Map();
const FROZEN_TTL_MS = 60 * 1000;
async function isFrozen(userId, now = Date.now()) {
  const id = String(userId || "");
  if (!id) return false;
  const hit = frozenCache.get(id);
  if (hit && now - hit.at < FROZEN_TTL_MS) return hit.frozen;
  const set = await store.frozenSet([id]);
  const frozen = set.has(id);
  frozenCache.set(id, { frozen, at: now });
  if (frozenCache.size > 5000) frozenCache.delete(frozenCache.keys().next().value);
  return frozen;
}
function noteFrozen(userId, frozen) {
  frozenCache.set(String(userId), { frozen: Boolean(frozen), at: Date.now() });
}

/** True when this request comes from a device the account trusts (second step skipped). */
async function skipSecondFactor(req, userId) {
  const hash = requestDeviceHash(req);
  if (!hash || !userId) return false;
  const ok = await store.isTrusted(userId, hash);
  if (ok) void store.touchTrusted(userId, hash);
  return ok;
}

function __setTransportForTests({ mail, notice } = {}) {
  mailer = mail || null;
  notifier = notice || null;
  book.clear();
  streaks.clear();
  frozenCache.clear();
}

module.exports = {
  model,
  store,
  onSignIn,
  onFailedPassword,
  onAccountChange,
  onProviderChange,
  onFrozen,
  freeze,
  reactivateIfFrozen,
  isFrozen,
  noteFrozen,
  skipSecondFactor,
  requestDeviceHash,
  __setTransportForTests,
};
