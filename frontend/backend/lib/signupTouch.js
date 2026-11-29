"use strict";

/**
 * Privacy-safe first / last touch for a new account (users.signup_attribution, jsonb,
 * supabase/migrations/20261128c_signup_attribution_v2.sql).
 *
 * What is kept, per touch:
 *   ref_host      referrer host only ("google.com.tr"), never the path or query
 *   landing_path  landing path with ids, codes and names replaced by ":id"
 *   utm           utm_source / medium / campaign / term / content (short, lower case)
 *   click_ids     which ad click ids were present ("gclid", "ttclid"), never their value
 *   in_app        app whose in-app browser the visit was in ("instagram", "tiktok", ...)
 *   hop           true when the referrer was recovered across our own redirect
 * And for the sign-up itself: the platform, the in-app browser of the sign-up request and
 * the Google Play install referrer (source / medium / campaign only). No IP, no user
 * agent, no full URL.
 */

const { detectInAppBrowser, cleanInAppKey } = require("./inAppBrowser");

const CLICK_IDS = ["gclid", "gbraid", "wbraid", "fbclid", "ttclid", "msclkid", "twclid", "yclid", "li_fat_id", "rdt_cid", "sccid", "epik"];
const UTM_KEYS = ["source", "medium", "campaign", "term", "content"];
const LOCALE_SEG = /^(tr|en|de|es|fr|pt-br|ru)$/i;
// Paths whose next segments name a person, a server, a call or an invite code.
const PRIVATE_PREFIX = /^(servers|server|direct|dm|groups|group|invite|i|s|u|user|users|profile|channels|channel|call|calls|join|r|ref|@.*)$/i;
const KEEP_AFTER_PRIVATE = /^(join|s|invite)$/i;
const SLUG_RE = /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/;
// Sign-in screens send the visitor back with their own referrer: never a source.
const OAUTH_HOST_RE = /(^|\.)(accounts\.google\.[a-z.]+|appleid\.apple\.com|accounts\.youtube\.com|login\.live\.com)$/;

function isOAuthHost(host) {
  return OAUTH_HOST_RE.test(String(host || ""));
}

function str(value, max) {
  // Bounded before any regex, and angle brackets dropped one by one: a tag-stripping
  // pattern is quadratic on "<<<<..." and can leave "<script" behind (CodeQL).
  return String(value == null ? "" : value)
    .slice(0, max * 2)
    .replace(/[<>\u0000-\u001f\u007f]/g, "")
    .trim()
    .slice(0, max);
}

/** "https://www.google.com.tr/search?q=x" -> "google.com.tr"; "android-app://com.x/" -> "android-app:com.x". */
function refHost(referrer) {
  const raw = str(referrer, 600);
  if (!raw) return "";
  if (/^android-app:\/\//i.test(raw)) {
    const pkg = raw.replace(/^android-app:\/\//i, "").split(/[/?#]/)[0].toLowerCase();
    return /^[a-z0-9_.]{3,80}$/.test(pkg) ? `android-app:${pkg}` : "";
  }
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return "";
    const host = url.hostname.replace(/^www\./, "").toLowerCase();
    return /^[a-z0-9.-]{1,120}$/.test(host) ? host : "";
  } catch {
    return "";
  }
}

/**
 * Landing path without anything personal: "/servers/join/AbC123" -> "/servers/join/:id",
 * "/direct/ali/call/voice" -> "/direct/:id", "/tr/blog/discord-vs-descall" stays.
 * Query and hash are dropped. Four segments at most.
 */
function templatePath(value) {
  let raw = str(value, 600);
  if (!raw) return "";
  if (!raw.startsWith("/")) {
    try {
      raw = new URL(raw).pathname || "/";
    } catch {
      return "";
    }
  }
  const segs = raw.split(/[?#]/)[0].split("/").filter(Boolean).slice(0, 6);
  const out = [];
  for (let i = 0; i < segs.length && out.length < 4; i += 1) {
    let seg;
    try {
      seg = decodeURIComponent(segs[i]);
    } catch {
      seg = segs[i];
    }
    if (PRIVATE_PREFIX.test(seg)) {
      out.push(seg.startsWith("@") ? ":id" : seg.toLowerCase());
      const next = segs[i + 1];
      if (next && KEEP_AFTER_PRIVATE.test(next) && !seg.startsWith("@")) {
        out.push(next.toLowerCase());
        i += 1;
      }
      if (segs[i + 1]) out.push(":id");
      break;
    }
    const lower = seg.toLowerCase();
    const idLike = seg.length > 48 || !SLUG_RE.test(seg) || /^\d+$/.test(seg) || /[0-9a-f]{8}-[0-9a-f]{4}/i.test(seg) || (/\d/.test(seg) && /[a-z]/i.test(seg) && !lower.includes("-") && seg.length >= 6);
    out.push(idLike && !LOCALE_SEG.test(seg) ? ":id" : lower);
  }
  return `/${out.join("/")}`.slice(0, 80);
}

function queryOf(snap) {
  for (const key of ["landing_page", "landing_url"]) {
    const raw = str(snap?.[key], 1200);
    if (!raw || !raw.includes("?")) continue;
    try {
      return new URL(raw, "https://descall.invalid").searchParams;
    } catch {
      /* try the next */
    }
  }
  return null;
}

/** Ad click ids that were present, by name only. */
function clickIdsOf(snap = {}) {
  const q = queryOf(snap);
  const listed = Array.isArray(snap.click_ids) ? snap.click_ids.map((k) => String(k).toLowerCase()) : [];
  return CLICK_IDS.filter((k) => Boolean(snap[k]) || listed.includes(k) || Boolean(q && q.get(k)));
}

function utmValue(value) {
  const v = str(value, 64).toLowerCase().replace(/\s+/g, "_");
  // An e-mail address or a phone number is never a campaign name.
  if (!v || /@/.test(v) || /\d{7,}/.test(v)) return "";
  return v;
}

function utmOf(snap = {}) {
  const q = queryOf(snap);
  const out = {};
  for (const k of UTM_KEYS) {
    const v = utmValue(snap[`utm_${k}`] || (q && q.get(`utm_${k}`)) || "");
    if (v) out[k] = v;
  }
  return out;
}

function isoOrNull(value) {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

/** One touch (first or last) as stored. Empty fields are left out. */
function sanitizeTouch(snap) {
  if (!snap || typeof snap !== "object") return null;
  // The client recovers the real referrer when our own page redirected before it could
  // read document.referrer (src/lib/attribution.js, index.html locale redirect).
  const hopHost = refHost(snap.hop_referrer);
  const direct = refHost(snap.referrer);
  const host = hopHost || (isOAuthHost(direct) ? "" : direct);
  const out = {};
  if (host) out.ref_host = host;
  if (hopHost) out.hop = true;
  const landing = templatePath(snap.landing_path || snap.landing_page);
  if (landing) out.landing_path = landing;
  const entry = templatePath(snap.entry_path);
  if (entry && entry !== landing) out.entry_path = entry;
  const utm = utmOf(snap);
  if (Object.keys(utm).length) out.utm = utm;
  const clicks = clickIdsOf(snap);
  if (clicks.length) out.click_ids = clicks;
  const inApp = cleanInAppKey(snap.in_app);
  if (inApp) out.in_app = inApp;
  const at = isoOrNull(snap.captured_at);
  if (at) out.at = at;
  return Object.keys(out).length ? out : null;
}

/**
 * Google Play install referrer ("utm_source=google-play&utm_medium=organic", or a
 * campaign link's utm_* / gclid). Only source / medium / campaign and click id names.
 */
function parseInstallReferrer(raw) {
  const text = str(typeof raw === "object" && raw ? raw.referrer : raw, 600);
  if (!text) return null;
  let q;
  try {
    q = new URLSearchParams(text.startsWith("?") ? text.slice(1) : text);
  } catch {
    return null;
  }
  const source = utmValue(q.get("utm_source"));
  const medium = utmValue(q.get("utm_medium"));
  const campaign = utmValue(q.get("utm_campaign"));
  const click_ids = CLICK_IDS.filter((k) => q.get(k));
  if (!source && !medium && !campaign && !click_ids.length) return null;
  const organic = (!source || source === "google-play" || source === "(not set)") && (!medium || medium === "organic" || medium === "(not set)") && !campaign && !click_ids.length;
  const out = { store: "google_play", organic };
  if (source) out.source = source;
  if (medium) out.medium = medium;
  if (campaign) out.campaign = campaign;
  if (click_ids.length) out.click_ids = click_ids;
  return out;
}

/**
 * A Play campaign install that opened the app with no web touch: its utm becomes the
 * first touch, so the legacy first_touch_source names the campaign instead of "direct".
 */
function mergeInstallIntoFirst(first, install) {
  if (!install || install.organic || !install.source) return first;
  const f = first && typeof first === "object" ? { ...first } : {};
  const hasSignal = f.utm_source || f.utm_medium || f.gclid || f.fbclid || refHost(f.referrer);
  if (hasSignal) return f;
  f.utm_source = install.source;
  if (install.medium) f.utm_medium = install.medium;
  if (install.campaign) f.utm_campaign = install.campaign;
  if (install.click_ids?.includes("gclid")) f.gclid = "1";
  return f;
}

/**
 * The users.signup_attribution value.
 * @param {object} opts
 * @param {object} [opts.attribution] client snapshot ({ first, last, install? })
 * @param {string} [opts.userAgent] sign-up request user agent (read, never stored)
 * @param {string} [opts.platform] resolved signup_platform
 */
function buildSignupAttribution({ attribution, userAgent, platform } = {}) {
  const a = attribution && typeof attribution === "object" ? attribution : {};
  const firstRaw = a.first && typeof a.first === "object" ? a.first : a.landing_page || a.referrer || a.utm_source ? a : null;
  const lastRaw = a.last && typeof a.last === "object" ? a.last : null;
  const native = /^(electron_|tauri_|ios_app|ipad_app|android_app|watch)/.test(String(platform || ""));
  const out = { v: 2 };
  const first = sanitizeTouch(firstRaw);
  const last = sanitizeTouch(lastRaw);
  if (first) out.first = first;
  if (last && JSON.stringify(last) !== JSON.stringify(first)) out.last = last;
  if (platform) out.platform = String(platform).slice(0, 32);
  // The request's own user agent: an Instagram / TikTok webview, but never our own apps.
  const inApp = native ? "" : detectInAppBrowser(userAgent);
  if (inApp) out.in_app = inApp;
  const install = parseInstallReferrer(a.install);
  if (install) out.install = install;
  return out;
}

module.exports = {
  CLICK_IDS,
  isOAuthHost,
  refHost,
  templatePath,
  clickIdsOf,
  utmOf,
  sanitizeTouch,
  parseInstallReferrer,
  mergeInstallIntoFirst,
  buildSignupAttribution,
};
