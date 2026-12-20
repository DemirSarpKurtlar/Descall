import { parseAppRoute } from "./appRoutes.js";

/**
 * 3.0.1: links that open the iOS app (`descall://…` custom scheme and
 * https://descall.com universal links) → the in-app route to open.
 * Pure, no DOM / Capacitor (tested by deepLinks.selftest.mjs). The native side
 * (DescallDeepLinkPlugin.swift) only forwards the URL; routing happens here.
 *
 *   descall://open, descall://, descall://home      → /direct (app home)
 *   descall://whats-new                              → /app/whats-new (3.0 notes)
 *   descall://dm/<username>                          → /direct/<username>
 *   descall://group/<id>                             → /groups/<id>
 *   descall://server/<id>[/<channelId>]              → /servers/<id>[/<channelId>]
 *   descall://friends | calls | activity             → /friends | /calls | /activity
 *   descall://settings[/<tab>]                       → /settings[/<tab>]
 *   descall://s/<slug>                               → /s/<slug> (server vanity URL)
 *   https://descall.com/<same app path>              → that path
 *   https://descall.com/invite/<code>, /i/<code>      → /invite/<code> (group invite)
 *   descall://v/<code>, https://descall.com/v/<code>  → /v/<code> (voice link)
 *   https://descall.com/s/<slug>                      → /s/<slug> (server vanity URL)
 * Anything else that is ours opens the home screen; foreign URLs return null.
 */

export const DEEP_LINK_SCHEME = "descall";
export const HOME_PATH = "/direct";
export const WHATS_NEW_PATH = "/app/whats-new";
export const UNIVERSAL_LINK_HOSTS = Object.freeze(["descall.com", "www.descall.com"]);

const SEGMENT_RE = /^[\p{L}\p{N}_.\-]{1,64}$/u;
const WHATS_NEW_ALIASES = new Set(["whats-new", "whatsnew", "yenilikler"]);
const HOME_ALIASES = new Set(["", "open", "home", "app"]);
const SIMPLE_VIEWS = new Set(["friends", "calls", "activity"]);

function cleanSegment(value) {
  let decoded;
  try {
    decoded = decodeURIComponent(String(value || ""));
  } catch {
    return null;
  }
  if (!SEGMENT_RE.test(decoded) || decoded === "." || decoded === "..") return null;
  return decoded;
}

/** Route for path segments (already split, not decoded). */
function routeForSegments(rawSegments) {
  const segments = rawSegments.filter((s) => s !== "");
  if (segments.length === 0) return HOME_PATH;
  const head = String(segments[0]).toLowerCase();
  const rest = segments.slice(1);

  if (head === "app" && rest.length) return routeForSegments(rest);
  if (HOME_ALIASES.has(head)) return HOME_PATH;
  if (WHATS_NEW_ALIASES.has(head)) return WHATS_NEW_PATH;

  if (head === "dm" || head === "direct") {
    const user = rest[0] != null ? cleanSegment(rest[0]) : null;
    return user ? `/direct/${encodeURIComponent(user)}` : HOME_PATH;
  }
  if (head === "group" || head === "groups") {
    const id = rest[0] != null ? cleanSegment(rest[0]) : null;
    return id ? `/groups/${encodeURIComponent(id)}` : "/groups";
  }
  // 3.7.31: server invites keep their code (descall://invite/<code>,
  // descall://join/<code>, descall://servers/join/<code>, and the
  // https://descall.com/servers/join/<code> | /invite/s/<code> universal links).
  if (head === "invite" || head === "join") {
    const target = String(rest[0] || "").toLowerCase() === "s" ? rest[1] : rest[0];
    const code = target != null ? cleanSegment(target) : null;
    return code && /^[A-Za-z0-9_-]{4,32}$/.test(code) ? `/servers/join/${encodeURIComponent(code)}` : "/servers";
  }
  // Doğrudan ses linki: descall://v/<code> (the landing's "Uygulamada aç ve katıl").
  if (head === "v") {
    const code = rest[0] != null ? cleanSegment(rest[0]) : null;
    return code && /^[A-Za-z0-9_-]{4,32}$/.test(code) ? `/v/${encodeURIComponent(code)}` : "/servers";
  }
  if (head === "server" || head === "servers") {
    const id = rest[0] != null ? cleanSegment(rest[0]) : null;
    if (!id) return "/servers";
    if (id.toLowerCase() === "join") return routeForSegments(["join", ...rest.slice(1)]);
    const channel = rest[1] != null ? cleanSegment(rest[1]) : null;
    return channel
      ? `/servers/${encodeURIComponent(id)}/${encodeURIComponent(channel)}`
      : `/servers/${encodeURIComponent(id)}`;
  }
  // Public server page "Sunucuya katıl" (public/server-page-client.js): descall://s/<slug>.
  if (head === "s") {
    const slug = rest[0] != null ? cleanSegment(rest[0]) : null;
    return slug && VANITY_SLUG_RE.test(slug) ? `/s/${slug.toLowerCase()}` : HOME_PATH;
  }
  if (SIMPLE_VIEWS.has(head)) return `/${head}`;
  if (head === "settings") {
    const tab = rest[0] != null ? cleanSegment(rest[0]) : null;
    return tab ? `/settings/${encodeURIComponent(tab.toLowerCase())}` : "/settings";
  }
  return HOME_PATH;
}

const GROUP_INVITE_RE = /^[A-Za-z0-9_-]{1,64}$/;
const VANITY_SLUG_RE = /^[a-z0-9][a-z0-9-]{2,31}$/i;

/**
 * Landing path for a group invite or vanity URL (segments after the host,
 * trailing slash allowed), or null. Same patterns App.jsx parses at startup.
 */
function invitePathForSegments(rawSegments) {
  const segments = rawSegments.length === 3 && rawSegments[2] === "" ? rawSegments.slice(0, 2) : rawSegments;
  if (segments.length !== 2) return null;
  const head = String(segments[0] || "").toLowerCase();
  const value = cleanSegment(segments[1]);
  if (!value) return null;
  if ((head === "invite" || head === "i") && GROUP_INVITE_RE.test(value) && value.toLowerCase() !== "s") {
    return `/invite/${value}`;
  }
  if (head === "s" && VANITY_SLUG_RE.test(value)) return `/s/${value.toLowerCase()}`;
  // Doğrudan ses linki (/v/<code>).
  if (head === "v" && /^[A-Za-z0-9_-]{4,32}$/.test(value)) return `/v/${value}`;
  // Davet Merkezi: personal friend invite (/r/<username>).
  if (head === "r" && /^[A-Za-z0-9_.-]{2,24}$/.test(value)) return `/r/${value}`;
  return null;
}

/**
 * Resolve a URL string to `{ path }`, or null when the URL is not a Descall link.
 * Query strings and fragments are ignored (nothing in them is trusted).
 */
function resolveDeepLinkPath(raw) {
  const text = String(raw || "").trim();
  if (!text || text.length > 2048) return null;
  const match = /^([a-z][a-z0-9+.-]*):(.*)$/i.exec(text);
  if (!match) return null;
  const scheme = match[1].toLowerCase();
  const rest = match[2].split(/[?#]/)[0];

  if (scheme === DEEP_LINK_SCHEME) {
    // descall://whats-new → host "whats-new"; descall:whats-new and
    // descall:///whats-new are accepted too.
    const segments = rest.replace(/^\/+/, "").split("/");
    return { path: routeForSegments(segments) };
  }

  if (scheme === "https") {
    const hostMatch = /^\/\/([^/:]+)(?::443)?(\/.*)?$/i.exec(rest);
    if (!hostMatch) return null;
    const host = hostMatch[1].toLowerCase();
    if (!UNIVERSAL_LINK_HOSTS.includes(host)) return null;
    const pathname = hostMatch[2] || "/";
    const segments = pathname.split("/");
    const head = String(segments[1] || "").toLowerCase();
    if (head === "app") return { path: routeForSegments(segments.slice(2)) };
    // Only real app routes; a marketing page link is not ours to route.
    if (!head) return { path: HOME_PATH };
    if (head === "invite" && String(segments[2] || "").toLowerCase() === "s") {
      return { path: routeForSegments(segments.slice(1)) };
    }
    if (head === "servers" && String(segments[2] || "").toLowerCase() === "join") {
      return { path: routeForSegments(segments) };
    }
    // Android App Links: group invites (/invite/<code>, /i/<code>) and server
    // vanity URLs (/s/<slug>) open their landing (App.jsx reads these paths).
    const landing = invitePathForSegments(segments.slice(1));
    if (landing) return { path: landing };
    if (["direct", "groups", "servers", "friends", "calls", "activity", "settings"].includes(head)) {
      const route = parseAppRoute(pathname);
      if (route.unknown) return { path: HOME_PATH };
      return { path: routeForSegments(segments) };
    }
    return null;
  }

  return null;
}

/** True when an in-app path is the 3.0 "what's new" landing target. */
export function isWhatsNewPath(pathname) {
  const path = String(pathname || "").replace(/\/+$/, "").toLowerCase();
  return path === WHATS_NEW_PATH;
}

/**
 * Public resolver. Two query values survive: `?picker=avatar|banner` on /settings/profile, so
 * the desktop "Telefonundan yükle" QR opens the photo/banner picker, and `?story=<id>` (stories).
 */
export function resolveDeepLink(raw) {
  const out = resolveDeepLinkPath(raw);
  // In-app stories: `?story=<id>` (push deep link) survives on any app route; App opens the viewer.
  const story = out ? /[?&]story=([A-Za-z0-9_-]{1,64})(?:[&#]|$)/.exec(String(raw || "")) : null;
  if (story) return { path: `${out.path}${out.path.includes("?") ? "&" : "?"}story=${story[1]}` };
  if (!out || out.path !== "/settings/profile") return out;
  const m = /[?&]picker=(avatar|banner)(?:[&#]|$)/.exec(String(raw || ""));
  return m ? { path: `${out.path}?picker=${m[1]}` } : out;
}
