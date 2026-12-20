/**
 * Doğrudan ses linki (owner pick draft A "Davet kartı", docs/design/voice-link/): client rules.
 *
 * A voice link is a server invite bound to a voice / stage channel, shared as
 * descall.com/v/<code>. Opening it shows an invite-like card (who is in voice, mic test);
 * a signed-in member skips the card and goes straight into the channel. The option lists
 * mirror backend/lib/voiceLink/model.js (selftest checks both). Pure, no React, no I/O.
 */

export const VOICE_LINK_CODE_RE = /^[A-Za-z0-9_-]{4,32}$/;

const HOUR = 3600;
const DAY = 24 * HOUR;
/** Geçerlilik choices, seconds; 0 = never. Same list as the server. */
export const EXPIRY_OPTIONS = Object.freeze([30 * 60, HOUR, 6 * HOUR, 12 * HOUR, DAY, 7 * DAY, 0]);
export const DEFAULT_EXPIRY = 7 * DAY;
/** Kullanım choices; 0 = Sınırsız. */
export const USES_OPTIONS = Object.freeze([0, 1, 5, 10, 25, 50, 100]);
export const DEFAULT_USES = 0;
/** "YENİ" badge on a voice row after someone came in through a link. */
export const NEW_BADGE_MS = 10 * 60 * 1000;
/** Bars of the mic meter on the card. */
export const METER_BARS = 12;

function clean(raw) {
  let v = String(raw ?? "").trim();
  try {
    v = decodeURIComponent(v);
  } catch {
    return null;
  }
  return VOICE_LINK_CODE_RE.test(v) ? v : null;
}

/** In-app path (also the share path) for a voice link code. */
export function voiceLinkPath(code) {
  const c = clean(code);
  return c ? `/v/${encodeURIComponent(c)}` : null;
}

/** Code from a location ({ pathname }), or null. */
export function parseVoiceLinkFromLocation(loc) {
  const m = String(loc?.pathname || "").match(/^\/v\/([^/?#]+)\/?$/i);
  return m ? clean(m[1]) : null;
}

/** "descall.com/v/k7Q2mX": the link as the toast shows it (no scheme). */
export function displayVoiceLink(url) {
  return String(url || "").replace(/^https?:\/\//i, "").replace(/\/$/, "");
}

/** i18n key + vars for an expiry choice ("7 gün", "30 dakika", "Süresiz"). */
export function expiryLabel(seconds) {
  const s = Number(seconds) || 0;
  if (s <= 0) return { key: "vlk.expiryNever", vars: {} };
  if (s < HOUR) return { key: "vlk.expiryMinutes", vars: { n: Math.round(s / 60) } };
  if (s < DAY) return { key: "vlk.expiryHours", vars: { n: Math.round(s / HOUR) } };
  return { key: "vlk.expiryDays", vars: { n: Math.round(s / DAY) } };
}

/** i18n key + vars for a use limit ("Sınırsız", "10 kullanım"). */
export function usesLabel(uses) {
  const n = Number(uses) || 0;
  return n <= 0 ? { key: "vlk.usesUnlimited", vars: {} } : { key: "vlk.usesN", vars: { n } };
}

/** Next value of a <select>-like cycle (keyboard / tap on the option row). */
export function cycleOption(list, value, dir = 1) {
  const i = list.indexOf(value);
  const n = list.length;
  return list[(((i < 0 ? 0 : i + dir) % n) + n) % n];
}

/**
 * "1 sa 12 dk" since the room opened. Returns { key, vars } or null for no time.
 * Under a minute = "az önce".
 */
export function openForLabel(openSince, now = Date.now()) {
  const t = Number(openSince);
  if (!Number.isFinite(t) || t <= 0 || t > now + 60_000) return null;
  const mins = Math.max(0, Math.floor((now - t) / 60_000));
  if (mins < 1) return { key: "vlk.openJustNow", vars: {} };
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h <= 0) return { key: "vlk.openM", vars: { m } };
  if (m === 0) return { key: "vlk.openH", vars: { h } };
  return { key: "vlk.openHM", vars: { h, m } };
}

/** How many of METER_BARS light up for an RMS level 0..1 (speech sits around 0.02 - 0.2). */
export function meterLit(level) {
  const v = Number(level);
  if (!Number.isFinite(v) || v <= 0) return 0;
  // Log scale: -60 dBFS = 0 bars, -10 dBFS = all bars.
  const db = 20 * Math.log10(Math.max(v, 1e-6));
  const frac = (db + 60) / 50;
  return Math.max(0, Math.min(METER_BARS, Math.round(frac * METER_BARS)));
}

/**
 * What the landing shows for a preview answer.
 *   { kind: "direct" }   signed in and already a member: no card, straight into voice
 *   { kind: "card" }     the invite card (signed out, or signed in but not a member)
 *   { kind: "banned" }   signed in and banned from the server
 */
export function landingPlan(preview, { signedIn } = {}) {
  if (!preview?.server) return { kind: "card" };
  if (signedIn && preview.server.banned) return { kind: "banned" };
  if (signedIn && preview.server.isMember) return { kind: "direct" };
  return { kind: "card" };
}

/**
 * After a join answer (or a member's direct join): what to do with the voice channel.
 *   { kind: "enter" }           join it now
 *   { kind: "switch", other }   the user is in another voice channel: ask first ("Kanala geç?")
 *   { kind: "here" }            already in it
 *   { kind: "refused", reason } server says no: no_access / timeout / rules / full
 */
export function voicePlan(voice, { activeChannelId = null, activeChannelName = "" } = {}) {
  const access = voice?.access || "no_access";
  const channelId = voice?.channel?.id || null;
  if (activeChannelId && channelId && String(activeChannelId) === String(channelId)) return { kind: "here" };
  if (access !== "ok" || !channelId) return { kind: "refused", reason: access === "ok" ? "no_access" : access };
  if (activeChannelId) return { kind: "switch", other: activeChannelName || "" };
  return { kind: "enter" };
}

/** The error row of the card for a refused join / dead link (null = no row). */
export function errorRow(kind) {
  switch (kind) {
    case "no_access":
      return { tone: "amber", icon: "lock", title: "vlk.errNoAccess", sub: "vlk.errNoAccessSub" };
    case "full":
      return { tone: "blue", icon: "users", title: "vlk.errFull", sub: "vlk.errFullSub" };
    case "expired":
      return { tone: "red", icon: "clock", title: "vlk.errExpired", sub: "vlk.errExpiredSub" };
    case "timeout":
      return { tone: "amber", icon: "clock", title: "vlk.errTimeout", sub: "vlk.errTimeoutSub" };
    case "rules":
      return { tone: "blue", icon: "lock", title: "vlk.errRules", sub: "vlk.errRulesSub" };
    case "banned":
      return { tone: "red", icon: "ban", title: "vlk.errBanned", sub: "vlk.errBannedSub" };
    case "invalid":
      return { tone: "red", icon: "clock", title: "vlk.errInvalid", sub: "vlk.errInvalidSub" };
    default:
      return null;
  }
}

/** Error kind for a failed preview / join request. */
export function errorKindOf(err) {
  const code = err?.code || err?.body?.code || "";
  const status = Number(err?.status || err?.statusCode || 0);
  if (code === "INVITE_EXPIRED" || status === 410) return "expired";
  if (code === "BANNED") return "banned";
  if (code === "INVITE_INVALID" || code === "NOT_VOICE_LINK" || status === 404) return "invalid";
  if (status === 429) return "rate";
  if (status >= 400 && status < 500) return "other";
  return "network";
}

/** "Selin bağlantıyla katıldı" toast payload, or null when the event is not for this room. */
export function joinedToast(event, { activeChannelId, meId } = {}) {
  if (!event?.user?.id || !event.channelId) return null;
  if (meId != null && String(event.user.id) === String(meId)) return null;
  if (!activeChannelId || String(activeChannelId) !== String(event.channelId)) return null;
  return { name: String(event.user.name || ""), inviter: String(event.inviterName || "") };
}

/** Small in-memory store of "came in through a link" marks (YENİ badge), per user id. */
export function createNewcomerStore({ now = () => Date.now(), ttl = NEW_BADGE_MS } = {}) {
  const marks = new Map();
  const subs = new Set();
  const emit = () => subs.forEach((fn) => fn());
  return {
    mark(userId) {
      if (userId == null) return;
      marks.set(String(userId), now());
      emit();
    },
    has(userId) {
      if (userId == null) return false;
      const at = marks.get(String(userId));
      if (at == null) return false;
      if (now() - at > ttl) {
        marks.delete(String(userId));
        return false;
      }
      return true;
    },
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
    size: () => marks.size,
  };
}
