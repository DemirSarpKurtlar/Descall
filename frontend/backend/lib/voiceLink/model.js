"use strict";

/**
 * Doğrudan ses linki (owner pick draft A "Davet kartı", docs/design/voice-link/): pure rules.
 *
 * A voice link is a server invite (server_invites) whose channel_id is a voice / stage channel
 * of that server, shared as descall.com/v/<code>. It never goes past the channel's own rules:
 * joining the server is the normal invite join, entering the voice channel still needs VIEW +
 * CONNECT, no timeout, accepted rules and a free seat. No I/O here (selftest: model.selftest.cjs).
 */

const HOUR = 3600;
const DAY = 24 * HOUR;

/** Geçerlilik choices of the copy submenu, seconds; 0 = never expires. Default 7 days. */
const EXPIRY_OPTIONS = Object.freeze([30 * 60, HOUR, 6 * HOUR, 12 * HOUR, DAY, 7 * DAY, 0]);
const DEFAULT_EXPIRY = 7 * DAY;
/** Kullanım choices; 0 = Sınırsız (default). */
const USES_OPTIONS = Object.freeze([0, 1, 5, 10, 25, 50, 100]);
const DEFAULT_USES = 0;

/** How many people the public card lists (names and photos only). */
const ROSTER_LIMIT = 8;
/** A speaking heartbeat (every ~15 s while talking) younger than this reads "konuşuyor". */
const SPEAKING_WINDOW_MS = 20_000;

const CODE_RE = /^[A-Za-z0-9_-]{4,32}$/;

function isVoiceType(type) {
  return type === "voice" || type === "stage";
}

function cleanCode(raw) {
  const v = String(raw ?? "").trim();
  return CODE_RE.test(v) ? v : null;
}

/**
 * Body of POST /servers/:id/channels/:channelId/voice-link -> { maxAgeSeconds, maxUses, silent }
 * or { error: "INVALID_VOICE_LINK_SETTINGS" }. Only the menu's choices are accepted.
 */
function normalizeCreate(body) {
  const b = body && typeof body === "object" ? body : {};
  const age = b.maxAgeSeconds == null || b.maxAgeSeconds === "" ? DEFAULT_EXPIRY : Number(b.maxAgeSeconds);
  const uses = b.maxUses == null || b.maxUses === "" ? DEFAULT_USES : Number(b.maxUses);
  if (!EXPIRY_OPTIONS.includes(age) || !USES_OPTIONS.includes(uses)) return { error: "INVALID_VOICE_LINK_SETTINGS" };
  const silent = b.silent == null ? true : b.silent === true;
  if (b.silent != null && typeof b.silent !== "boolean") return { error: "INVALID_VOICE_LINK_SETTINGS" };
  return { maxAgeSeconds: age, maxUses: uses, silent };
}

function https(url) {
  const s = typeof url === "string" ? url.trim() : "";
  return /^https:\/\/[^\s"'<>]+$/i.test(s) ? s : null;
}

/**
 * The public "who is in voice" part of the card: count, up to ROSTER_LIMIT people with a name
 * and an https photo (nothing else: no ids, no mute / camera state), who is speaking right now
 * (a recent verified speaking heartbeat) and since when the room is open.
 * participants: seat entries ({ id, username, displayName, avatarUrl, joinedAt });
 * speakingAt: Map userId -> last speaking ms.
 */
function rosterView({ participants = [], speakingAt = null, startTime = null, now = Date.now() } = {}) {
  const list = Array.isArray(participants) ? participants.filter((p) => p && p.id != null) : [];
  const spoke = (p) => {
    const at = speakingAt && typeof speakingAt.get === "function" ? Number(speakingAt.get(String(p.id))) : 0;
    return Number.isFinite(at) && at > 0 && now - at <= SPEAKING_WINDOW_MS ? at : 0;
  };
  const ordered = list
    .map((p, i) => ({ p, i, at: spoke(p) }))
    .sort((a, b) => (b.at > 0) - (a.at > 0) || (Number(a.p.joinedAt) || 0) - (Number(b.p.joinedAt) || 0) || a.i - b.i);
  const members = ordered.slice(0, ROSTER_LIMIT).map(({ p, at }) => ({
    name: String(p.displayName || p.display_name || p.username || "").slice(0, 64),
    avatarUrl: https(p.avatarUrl || p.avatar_url),
    speaking: at > 0,
  }));
  const speaker = ordered.find((x) => x.at > 0);
  const start = Number(startTime);
  return {
    count: list.length,
    members,
    speakingName: speaker ? String(speaker.p.displayName || speaker.p.display_name || speaker.p.username || "").slice(0, 64) : null,
    openSince: list.length && Number.isFinite(start) && start > 0 && start <= now ? new Date(start).toISOString() : null,
  };
}

/**
 * Can this person enter the voice channel once they are a member?
 *   "ok" | "no_access" (no VIEW / CONNECT) | "timeout" | "rules" (rules_pending) | "full"
 * access: { canView, canConnect, timedOut, rulesPending, isOwner, canMoveMembers,
 *           seated (people in the room), userLimit (0 = none), alreadyIn }
 */
function voiceAccess(access = {}) {
  const a = access || {};
  if (!a.canView || !a.canConnect) return "no_access";
  if (a.timedOut && !a.isOwner) return "timeout";
  if (a.rulesPending) return "rules";
  const limit = Number(a.userLimit) || 0;
  if (limit > 0 && !a.alreadyIn && !a.canMoveMembers && (Number(a.seated) || 0) >= limit) return "full";
  return "ok";
}

/**
 * What the public preview may say about the channel to someone who is not (yet) inside:
 * the roster is shown only when the channel is visible to the viewer (a member: their own
 * bits; a visitor / non-member: what a fresh member, @everyone only, would get).
 */
function previewChannelVisible({ isMember, memberCanView, newcomerCanView }) {
  return isMember ? Boolean(memberCanView) : Boolean(newcomerCanView);
}

/** Seconds left until expiresAt (null = never), floored at 0. */
function secondsLeft(expiresAt, now = Date.now()) {
  if (!expiresAt) return null;
  const t = new Date(expiresAt).getTime();
  if (!Number.isFinite(t)) return null;
  return Math.max(0, Math.floor((t - now) / 1000));
}

module.exports = {
  EXPIRY_OPTIONS,
  DEFAULT_EXPIRY,
  USES_OPTIONS,
  DEFAULT_USES,
  ROSTER_LIMIT,
  SPEAKING_WINDOW_MS,
  CODE_RE,
  isVoiceType,
  cleanCode,
  normalizeCreate,
  rosterView,
  voiceAccess,
  previewChannelVisible,
  secondsLeft,
};
