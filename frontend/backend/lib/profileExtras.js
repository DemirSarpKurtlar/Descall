"use strict";

/**
 * Settings v4 "Profil" (draft A): profile links, per-field visibility and the custom status
 * timer. Pure rules shared by the store (lib/profilePrivacy.js), the routes
 * (routes/profileExtras.js) and every payload that shows another user's profile
 * (lib/userProfile.js toPublicUser, GET /auth/users/:id, /friends/mutual, slash cards).
 *
 *   visibility  { bio, status, links, country, joined: "everyone" | "friends", sharedServers: bool }
 *   links       [{ url: "https://…", verifiedAt?: ISO }]  (https only, max 5)
 *
 * Relation of the viewer: "self" and "friend" see everything; "other" sees only the fields
 * set to "everyone". When the owner's settings are not known on this node yet ("unknown"),
 * the fields that can be friends-only are left out of a stranger's payload (country stays:
 * it is a chat cosmetic and hiding it on every cache miss would blank flags in chat).
 */

const VIS_FIELDS = Object.freeze(["bio", "status", "links", "country", "joined"]);
const VIS_VALUES = Object.freeze(["everyone", "friends"]);
const DEFAULT_VISIBILITY = Object.freeze({ bio: "everyone", status: "everyone", links: "everyone", country: "everyone", joined: "everyone", sharedServers: true });

const MAX_LINKS = 5;
const MAX_URL_LENGTH = 200;
/** Status timer: at least a minute ahead, at most 31 days. */
const MIN_EXPIRY_MS = 60 * 1000;
const MAX_EXPIRY_MS = 31 * 24 * 60 * 60 * 1000;

/** host (without www.) → link kind. Anything else is a "website". */
const KIND_HOSTS = Object.freeze({
  "github.com": "github",
  "gitlab.com": "gitlab",
  "youtube.com": "youtube",
  "m.youtube.com": "youtube",
  "youtu.be": "youtube",
  "music.youtube.com": "youtube",
  "twitch.tv": "twitch",
  "m.twitch.tv": "twitch",
  "x.com": "x",
  "twitter.com": "x",
  "mobile.twitter.com": "x",
  "instagram.com": "instagram",
  "tiktok.com": "tiktok",
  "linkedin.com": "linkedin",
  "reddit.com": "reddit",
  "old.reddit.com": "reddit",
  "open.spotify.com": "spotify",
  "spotify.com": "spotify",
  "steamcommunity.com": "steam",
  "store.steampowered.com": "steam",
  "soundcloud.com": "soundcloud",
  "t.me": "telegram",
  "telegram.me": "telegram",
  "behance.net": "behance",
  "dribbble.com": "dribbble",
  "pinterest.com": "pinterest",
  "patreon.com": "patreon",
  "facebook.com": "facebook",
  "threads.net": "threads",
  "linktr.ee": "linktree",
  "medium.com": "medium",
});
const LINK_KINDS = Object.freeze(["website", ...new Set(Object.values(KIND_HOSTS))]);

const CONTROL_RE = /[\u0000-\u001f\u007f‎‏‪-‮⁦-⁩]/;

function normalizeVisibility(raw) {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};
  const out = { ...DEFAULT_VISIBILITY };
  for (const f of VIS_FIELDS) if (VIS_VALUES.includes(src[f])) out[f] = src[f];
  if (typeof src.sharedServers === "boolean") out.sharedServers = src.sharedServers;
  return out;
}

/** Strict check of a client visibility patch. Unknown keys / values are refused. */
function parseVisibilityInput(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: "visibility_invalid" };
  for (const [k, v] of Object.entries(raw)) {
    if (k === "sharedServers") {
      if (typeof v !== "boolean") return { ok: false, error: "visibility_invalid" };
    } else if (!VIS_FIELDS.includes(k) || !VIS_VALUES.includes(v)) {
      return { ok: false, error: "visibility_invalid" };
    }
  }
  return { ok: true, value: normalizeVisibility(raw) };
}

function hostOf(u) {
  return String(u.hostname || "").toLowerCase().replace(/\.$/, "");
}

function linkKind(url) {
  let u;
  try {
    u = new URL(String(url));
  } catch {
    return "website";
  }
  const host = hostOf(u).replace(/^www\./, "");
  return KIND_HOSTS[host] || "website";
}

/** "github.com/descall" (no scheme, no www., no trailing slash, no query). */
function displayUrl(url) {
  let u;
  try {
    u = new URL(String(url));
  } catch {
    return String(url || "");
  }
  const host = hostOf(u).replace(/^www\./, "");
  const path = decodeSafe(u.pathname).replace(/\/+$/, "");
  return `${host}${path}`;
}

function decodeSafe(s) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

/**
 * One link from user input. "github.com/x" gets https:// in front; http:// is refused
 * (https only), as are credentials, other ports, IP addresses and local names.
 */
function parseLink(raw) {
  let text = typeof raw === "string" ? raw.trim() : typeof raw?.url === "string" ? raw.url.trim() : "";
  if (!text) return { ok: false, error: "link_empty" };
  if (text.length > MAX_URL_LENGTH) return { ok: false, error: "link_too_long" };
  if (CONTROL_RE.test(text) || /\s/.test(text)) return { ok: false, error: "link_invalid" };
  if (/^http:\/\//i.test(text)) return { ok: false, error: "link_https_only" };
  if (!/^[a-z][a-z0-9+.-]*:/i.test(text)) text = `https://${text.replace(/^\/+/, "")}`;
  let u;
  try {
    u = new URL(text);
  } catch {
    return { ok: false, error: "link_invalid" };
  }
  if (u.protocol !== "https:") return { ok: false, error: "link_https_only" };
  if (u.username || u.password) return { ok: false, error: "link_invalid" };
  if (u.port && u.port !== "443") return { ok: false, error: "link_invalid" };
  const host = hostOf(u);
  if (!host || !host.includes(".") || /^[\d.]+$/.test(host) || host.includes(":") || host.startsWith("[")) return { ok: false, error: "link_invalid" };
  if (/(^|\.)(localhost|local|internal|home\.arpa|invalid|test)$/.test(host)) return { ok: false, error: "link_invalid" };
  if (!/^[a-z0-9.-]+$/.test(host) && !/^xn--/.test(host)) return { ok: false, error: "link_invalid" };
  u.hash = "";
  const url = u.toString();
  if (url.length > MAX_URL_LENGTH) return { ok: false, error: "link_too_long" };
  return { ok: true, url, kind: linkKind(url) };
}

/** A whole links list from the client: max 5, deduplicated, verification kept for unchanged URLs. */
function parseLinksInput(raw, previous = []) {
  if (!Array.isArray(raw)) return { ok: false, error: "links_invalid" };
  if (raw.length > MAX_LINKS) return { ok: false, error: "links_too_many" };
  const prevVerified = new Map(normalizeStoredLinks(previous).filter((l) => l.verifiedAt).map((l) => [l.url, l.verifiedAt]));
  const out = [];
  const seen = new Set();
  for (const item of raw) {
    const parsed = parseLink(item);
    if (!parsed.ok) return parsed;
    if (seen.has(parsed.url)) continue;
    seen.add(parsed.url);
    const entry = { url: parsed.url };
    if (prevVerified.has(parsed.url)) entry.verifiedAt = prevVerified.get(parsed.url);
    out.push(entry);
  }
  return { ok: true, value: out };
}

/** Stored jsonb → clean list (anything malformed is dropped, never thrown). */
function normalizeStoredLinks(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (const item of raw) {
    const parsed = parseLink(item);
    if (!parsed.ok || seen.has(parsed.url)) continue;
    seen.add(parsed.url);
    const entry = { url: parsed.url };
    const v = item && typeof item === "object" ? item.verifiedAt : null;
    if (typeof v === "string" && !Number.isNaN(Date.parse(v))) entry.verifiedAt = v;
    out.push(entry);
    if (out.length >= MAX_LINKS) break;
  }
  return out;
}

/** What a viewer gets: url, kind, display text, verified (true only after a real rel="me" check). */
function publicLinks(links) {
  return normalizeStoredLinks(links).map((l) => ({ url: l.url, kind: linkKind(l.url), label: displayUrl(l.url), verified: Boolean(l.verifiedAt) }));
}

/** null clears; an ISO time must be 1 minute to 31 days ahead. */
function parseStatusExpiry(raw, now = Date.now()) {
  if (raw === null || raw === undefined || raw === "") return { ok: true, value: null };
  if (typeof raw !== "string" || raw.length > 40) return { ok: false, error: "expiry_invalid" };
  const t = Date.parse(raw);
  if (!Number.isFinite(t)) return { ok: false, error: "expiry_invalid" };
  if (t < now + MIN_EXPIRY_MS - 5000) return { ok: false, error: "expiry_past" };
  if (t > now + MAX_EXPIRY_MS) return { ok: false, error: "expiry_too_far" };
  return { ok: true, value: new Date(t).toISOString() };
}

function statusExpired(expiresAt, now = Date.now()) {
  if (!expiresAt) return false;
  const t = Date.parse(expiresAt);
  return Number.isFinite(t) && t <= now;
}

/**
 * Fields a viewer must not get. relation: "self" | "friend" | "other".
 * `known` false = the owner's settings were not loaded (strangers get the safe subset).
 */
function hiddenFields(visibility, relation, { known = true } = {}) {
  if (relation === "self" || relation === "friend") return [];
  if (!known) return ["bio", "status", "links", "joined"];
  const vis = normalizeVisibility(visibility);
  return VIS_FIELDS.filter((f) => vis[f] === "friends");
}

/**
 * Apply the owner's choices to a public user payload (camelCase + snake_case twins).
 * Returns a new object; `profileLinks` is set from `links` when visible.
 */
function applyVisibility(pub, { visibility, links, expiresAt, relation = "other", known = true, now = Date.now() } = {}) {
  if (!pub || typeof pub !== "object") return pub;
  const out = { ...pub };
  const hidden = hiddenFields(visibility, relation, { known });
  if (statusExpired(expiresAt, now)) {
    out.customStatus = null;
    if ("custom_status" in out) out.custom_status = null;
  }
  if (hidden.includes("bio")) {
    out.bio = null;
  }
  if (hidden.includes("status")) {
    out.customStatus = null;
    if ("custom_status" in out) out.custom_status = null;
  }
  if (hidden.includes("joined")) {
    if ("created_at" in out) out.created_at = null;
    if ("createdAt" in out) out.createdAt = null;
  }
  if (hidden.includes("country")) out.equippedCountry = null;
  out.profileLinks = hidden.includes("links") ? [] : publicLinks(links);
  out.profileHidden = hidden;
  return out;
}

/** Mutual servers list for a viewer (self never asks; strangers and friends follow the switch). */
function sharedServersVisible(visibility) {
  return normalizeVisibility(visibility).sharedServers !== false;
}

function isMissingColumnError(error) {
  const code = String(error?.code || "");
  return code === "42703" || code === "PGRST204" || /column .* does not exist|schema cache/i.test(String(error?.message || ""));
}

function isMissingTableError(error) {
  const code = String(error?.code || "");
  return code === "42P01" || code === "PGRST205" || /relation .* does not exist|Could not find the table/i.test(String(error?.message || ""));
}

module.exports = {
  VIS_FIELDS,
  VIS_VALUES,
  DEFAULT_VISIBILITY,
  MAX_LINKS,
  MAX_URL_LENGTH,
  LINK_KINDS,
  normalizeVisibility,
  parseVisibilityInput,
  parseLink,
  parseLinksInput,
  normalizeStoredLinks,
  publicLinks,
  linkKind,
  displayUrl,
  parseStatusExpiry,
  statusExpired,
  hiddenFields,
  applyVisibility,
  sharedServersVisible,
  isMissingColumnError,
  isMissingTableError,
};
