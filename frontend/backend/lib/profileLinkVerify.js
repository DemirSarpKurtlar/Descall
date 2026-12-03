"use strict";

/**
 * Settings v4 "Profil": a profile link is "verified" only when the linked page really points
 * back to the owner's Descall profile with rel="me" (the same check Mastodon and IndieWeb use;
 * GitHub, for example, renders the social links of a profile with rel="me"):
 *
 *   <a rel="me" href="https://descall.com/r/<username>">…</a>   or   <link rel="me" href="…">
 *
 * The page is fetched through lib/linkPreview.js safeGet (https/http 80/443 only, every DNS
 * answer public, the socket pinned to the checked address, redirects re-checked, 6 s, 512 KB),
 * so this cannot be used to reach internal hosts.
 */

const { safeGet } = require("./linkPreview");

const PROFILE_HOSTS = new Set(["descall.com", "www.descall.com"]);
const MAX_BYTES = 512 * 1024;
const TIMEOUT_MS = 6000;

function attr(tag, name) {
  const re = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i");
  const m = re.exec(tag);
  return m ? (m[2] ?? m[3] ?? m[4] ?? "") : null;
}

/** The URL people are sent to for this account (descall.com/r/<username>). */
function profileUrl(username) {
  return `https://descall.com/r/${encodeURIComponent(String(username || "").toLowerCase())}`;
}

/** True when `href` (resolved against `base`) is this user's Descall profile link. */
function pointsToProfile(href, base, username) {
  let u;
  try {
    u = new URL(String(href || "").trim(), base);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return false;
  if (!PROFILE_HOSTS.has(u.hostname.toLowerCase())) return false;
  const m = /^\/r\/([^/]+)\/?$/.exec(u.pathname);
  if (!m) return false;
  let name = m[1];
  try {
    name = decodeURIComponent(name);
  } catch {
    return false;
  }
  return name.toLowerCase() === String(username || "").toLowerCase();
}

/** Pure: does this HTML carry a rel="me" link (a or link tag) to the profile? */
function hasRelMe(html, baseUrl, username) {
  const text = String(html || "").slice(0, MAX_BYTES);
  for (const m of text.matchAll(/<(a|link)\b[^>]*>/gi)) {
    const tag = m[0];
    const rel = attr(tag, "rel");
    if (!rel || !rel.toLowerCase().split(/\s+/).includes("me")) continue;
    if (pointsToProfile(attr(tag, "href"), baseUrl, username)) return true;
  }
  return false;
}

/**
 * Fetch the page and check it. Resolves { verified: boolean, reason? } and never throws.
 * `fetchPage(url)` is injectable for tests; it resolves { body: Buffer|string, finalUrl }.
 */
async function verifyLink(url, username, { fetchPage = null } = {}) {
  try {
    const page = fetchPage
      ? await fetchPage(url)
      : await safeGet(url, { deadline: Date.now() + TIMEOUT_MS, maxBytes: MAX_BYTES, accept: "text/html,application/xhtml+xml", stopAt: /<\/body>/i });
    const body = Buffer.isBuffer(page?.body) ? page.body.toString("utf8") : String(page?.body || "");
    if (hasRelMe(body, page?.finalUrl || url, username)) return { verified: true };
    return { verified: false, reason: "no_rel_me" };
  } catch {
    return { verified: false, reason: "unreachable" };
  }
}

module.exports = { profileUrl, pointsToProfile, hasRelMe, verifyLink };
