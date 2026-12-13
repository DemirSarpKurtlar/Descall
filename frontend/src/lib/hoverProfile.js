/**
 * Full profile for the desktop hover card (3.7.11).
 *
 * The card used to render only the message author object (name, avatar,
 * country), so nothing bought in the shop showed. On hover we load the same
 * public profile the big profile card reads (`GET /auth/users/:id`), cache it
 * for a minute, share one request between hovers and merge it over the base
 * user. Live presence (status, lastSeen) always comes from the base.
 */

import { profileColorClass, profileColorStyle } from "./profileColors.js";
import { onProfileDropped, peekProfile } from "./profileCache.js";
import { t as runtimeT, getLocale } from "../i18n/runtime.js";
import { upper } from "../i18n/format.js";

const TTL_MS = 60_000;
const MAX_ENTRIES = 200;
const cache = new Map(); // id -> { at, data }
const inflight = new Map(); // id -> Promise

/** Fields that describe "right now" and must not be overwritten by a cached profile. */
const LIVE_FIELDS = ["status", "lastSeen", "last_seen", "isOnline"];

export function mergeHoverProfile(base, full) {
  if (!base) return full || null;
  if (!full || typeof full !== "object") return base;
  if (base.id != null && full.id != null && String(base.id) !== String(full.id)) return base;
  const out = { ...base };
  for (const [key, value] of Object.entries(full)) {
    if (LIVE_FIELDS.includes(key)) continue;
    if (value === null || value === undefined || value === "") continue;
    out[key] = value;
  }
  return out;
}

export function cachedHoverProfile(userId, now = Date.now()) {
  const hit = cache.get(String(userId));
  return hit && now - hit.at < TTL_MS ? hit.data : null;
}

/**
 * What the card can paint at once: its own fresh entry, else the profile the profile window
 * already loaded (lib/profileCache.js). The card then refreshes as usual.
 */
export function instantHoverProfile(userId, now = Date.now()) {
  if (userId == null || userId === "") return null;
  return cachedHoverProfile(userId, now) || peekProfile(userId) || null;
}

// A profile update (user:profile:updated, own user:updated, logout) drops the shared cache;
// the hover card's entry goes with it, so a changed look never lingers for the 60 s TTL.
onProfileDropped((id) => {
  if (id == null) {
    cache.clear();
    inflight.clear();
    return;
  }
  cache.delete(String(id));
  inflight.delete(String(id));
});

function remember(id, data, now) {
  cache.set(id, { at: now, data });
  if (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value);
}

/**
 * Load (or reuse) the public profile. `fetchProfile(id)` resolves to the user
 * object or null; injected so the selftest runs without a network.
 */
export function loadHoverProfile(userId, fetchProfile, now = Date.now()) {
  if (userId == null || userId === "") return Promise.resolve(null);
  const id = String(userId);
  const hit = cachedHoverProfile(id, now);
  if (hit) return Promise.resolve(hit);
  if (inflight.has(id)) return inflight.get(id);
  const p = Promise.resolve()
    .then(() => fetchProfile(id))
    .then((data) => {
      if (data && typeof data === "object") remember(id, data, Date.now());
      return data || null;
    })
    .catch(() => null)
    .finally(() => inflight.delete(id));
  inflight.set(id, p);
  return p;
}

export function clearHoverProfileCache() {
  cache.clear();
  inflight.clear();
}

/** Everything the hover card paints, from the merged user. */
function hiddenIn(user, field) {
  return Array.isArray(user?.profileHidden) && user.profileHidden.includes(field);
}

export function hoverCardModel(user) {
  if (!user) return null;
  const bannerUrl = user.equippedBanner?.asset_url || user.bannerUrl || user.banner_url || null;
  const backgroundUrl = user.equippedBackground?.asset_url || null;
  const aura = user.equippedProfileAura?.effect_key;
  return {
    bannerUrl,
    backgroundUrl,
    // A profile background image wins over a card colour, same as the big card.
    colorClass: backgroundUrl ? "" : profileColorClass(user),
    colorStyle: backgroundUrl ? null : profileColorStyle(user),
    auraClass: aura ? `cosmetic-profile-aura aura-${aura}` : "",
    // Settings v4 "Profil": a field the owner keeps for friends arrives empty and is listed in
    // profileHidden; the message author it is merged over must not bring it back.
    createdAt: hiddenIn(user, "joined") ? null : user.createdAt || user.created_at || null,
    bio: hiddenIn(user, "bio") ? "" : String(user.bio || "").trim(),
    customStatus: hiddenIn(user, "status") ? "" : String(user.customStatus || user.custom_status || "").trim(),
    links: hiddenIn(user, "links") || !Array.isArray(user.profileLinks) ? [] : user.profileLinks,
  };
}

/**
 * Compact duration since an ISO time ("12 min", "1 h 5 min", "3 d"; Turkish "12 dk",
 * "1 sa 5 dk", "3 gün"); "" when unknown. Words come from shell.since.* in the
 * catalogs, so every UI language reads right. `translate` defaults to the runtime t().
 */
export function sinceLabel(iso, now = Date.now(), translate = runtimeT) {
  const at = new Date(iso).getTime();
  if (!iso || !Number.isFinite(at) || now < at) return "";
  const min = Math.floor((now - at) / 60000);
  if (min < 1) return translate("shell.since.justNow");
  if (min < 60) return translate("shell.since.minutes", { count: min });
  const h = Math.floor(min / 60);
  if (h < 24) return min % 60 ? translate("shell.since.hoursMinutes", { hours: h, minutes: min % 60 }) : translate("shell.since.hours", { count: h });
  const d = Math.floor(h / 24);
  return translate("shell.since.days", { count: d });
}

/**
 * What the person is doing right now, for the "Şu an" section.
 * Voice channel first (we can see it only for servers we are subscribed to),
 * then the shared app / game activity (friends only, privacy-gated on the
 * server). Returns null when nothing is known.
 */
export function currentActivity(
  userId,
  { friendPresence, voiceStatesByServer, servers } = {},
  now = Date.now(),
  { t: translate = runtimeT, locale = getLocale() } = {}
) {
  if (userId == null) return null;
  const id = String(userId);
  const byServer = voiceStatesByServer && typeof voiceStatesByServer === "object" ? voiceStatesByServer : {};
  for (const [serverId, channels] of Object.entries(byServer)) {
    for (const [channelId, state] of Object.entries(channels || {})) {
      const members = Array.isArray(state?.members) ? state.members : [];
      if (!members.some((m) => m && String(m.id) === id)) continue;
      const server = (servers || []).find((s) => s && String(s.id) === String(serverId)) || null;
      const channel = (server?.channels || []).find((c) => c && String(c.id) === String(channelId)) || null;
      return {
        kind: "voice",
        title: channel?.name || translate("shell.since.voiceChannel"),
        subtitle: server?.name || "",
        count: state.memberCount ?? members.length,
        iconUrl: server?.iconUrl || server?.icon_url || null,
        initial: upper(String(server?.name || "S").trim().charAt(0), locale) || "S",
      };
    }
  }
  const p = friendPresence && typeof friendPresence === "object" ? friendPresence[id] : null;
  if (p && (p.displayName || p.appName)) {
    return {
      kind: p.isManual ? "status" : p.appType === "game" ? "game" : "app",
      title: p.displayName || p.appName,
      subtitle: sinceLabel(p.startedAt, now, translate),
      count: null,
      iconUrl: null,
      initial: upper(String(p.appName || p.displayName || "A").trim().charAt(0), locale) || "A",
    };
  }
  return null;
}

const mutualCache = new Map(); // username -> { at, data }
const mutualInflight = new Map();

/** Mutual friends + servers, cached for a minute like the profile. */
export function loadMutual(username, fetchMutual, now = Date.now()) {
  const key = String(username || "").toLowerCase();
  if (!key) return Promise.resolve(null);
  const hit = mutualCache.get(key);
  if (hit && now - hit.at < TTL_MS) return Promise.resolve(hit.data);
  if (mutualInflight.has(key)) return mutualInflight.get(key);
  const p = Promise.resolve()
    .then(() => fetchMutual(username))
    .then((data) => {
      const clean = data && typeof data === "object"
        ? {
            friends: Array.isArray(data.mutualFriends) ? data.mutualFriends : [],
            servers: Array.isArray(data.mutualServers) ? data.mutualServers : [],
          }
        : null;
      if (clean) mutualCache.set(key, { at: Date.now(), data: clean });
      return clean;
    })
    .catch(() => null)
    .finally(() => mutualInflight.delete(key));
  mutualInflight.set(key, p);
  return p;
}

export function cachedMutual(username, now = Date.now()) {
  const hit = mutualCache.get(String(username || "").toLowerCase());
  return hit && now - hit.at < TTL_MS ? hit.data : null;
}

/** Hover-intent timings: leave the trigger → close after GRACE unless the pointer reaches the card.
 *  Owner decision (Dec 2026): the card goes almost at once (~100 ms; 260 ms read as "it stays").
 *  The card sits 8 px from the avatar, so 100 ms still covers the trip onto it; a focused or
 *  filled message box keeps it open (UserHoverCard `leave`). */
export const HOVER_CLOSE_GRACE_MS = 100;
