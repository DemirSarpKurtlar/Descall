"use strict";

/**
 * Kayıt İstatistikleri › Kaynaklar: what a "direct" sign-up really was (read time).
 *
 * users.first_touch_source says "direct" whenever the first page had no referrer and no
 * UTM. Prod (30 days to 28 Nov 2026): 414 of 732 sign-ups. Most of them are not people
 * who typed descall.com: the Windows and iOS apps (a file:// or capacitor:// page has no
 * referrer), invite links opened in the app, iPhone in-app browsers, and visitors whose
 * referrer our own locale redirect replaced with descall.com. This module splits them from
 * columns every row already has, so old rows are split too. Nothing is written.
 *
 * Order (first match wins):
 *   1 invite       server / vanity / group / friend invite
 *   2 in_app       another app's in-app browser (Instagram, TikTok, ...)
 *   3 recovered    the other touch (last touch, or first touch in the last-touch view) or the
 *                  real referrer behind our own redirect named a search engine, site, campaign
 *   4 app          a native app with no web touch (iOS App Store, Google Play, Windows, ...)
 *   5 said         no technical signal, but the person answered "How did you hear about us?"
 *   6 landing      inside the site / download page / a deep link
 *   7 none         typed or bookmarked (home page, no signal), or no capture at all
 */

const { classifySignupSource, hostOf } = require("./signupSourceTaxonomy");

const OWN_HOST_RE = /(^|\.)descall\.com$|^localhost$|^127\.0\.0\.1$|^descall\.vercel\.app$|\.pages\.dev$/;
const HEARD = new Set(["google", "ai_assistant", "instagram", "tiktok", "youtube", "friend", "discord", "forum", "other"]);
const NATIVE_RE = /^(electron_|tauri_|ios_app|ipad_app|android_app|watch)/;
const HOME_RE = /^\/(?:(?:tr|en|de|es|fr|pt-br|ru)\/?)?$/i;
const APP_ENTRY_RE = /^\/(?:(?:tr|en|de|es|fr|pt-br|ru)\/)?(app|login|register|signup|index\.html)\/?$/i;
const DOWNLOAD_RE = /^\/(?:(?:tr|en|de|es|fr|pt-br|ru)\/)?(download|indir)(\/|$)/i;

/** Every sub-source key the split can return, by family (the admin UI groups by family). */
const DIRECT_SUBS = {
  invite: ["invite_server", "invite_vanity", "invite_group", "invite_friend"],
  in_app: ["inapp_instagram", "inapp_tiktok", "inapp_whatsapp", "inapp_facebook", "inapp_x", "inapp_snapchat", "inapp_discord", "inapp_telegram", "inapp_threads", "inapp_other", "inapp_unknown"],
  recovered: ["search_google", "search_bing", "search_yandex", "search_duckduckgo", "search_other", "ai_assistant", "social", "site", "campaign", "paid"],
  app: ["app_ios", "app_android", "app_windows", "app_desktop_rust", "app_macos", "app_linux"],
  said: [...HEARD].map((k) => `said_${k}`),
  landing: ["internal_nav", "download_page", "deep_link"],
  none: ["typed", "no_data"],
};
const FAMILY_OF = {};
for (const [family, subs] of Object.entries(DIRECT_SUBS)) for (const s of subs) FAMILY_OF[s] = family;

/** Direct sub-sources that do not say where the person came from. */
const UNEXPLAINED = new Set(["typed", "no_data", "internal_nav"]);

const lc = (v, max = 160) => String(v == null ? "" : v).trim().slice(0, max).toLowerCase();

function attrOf(row) {
  const a = row?.signup_attribution;
  if (!a) return null;
  if (typeof a === "object") return a;
  try {
    const parsed = JSON.parse(String(a));
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

/** Path part of a stored landing URL or bare path ("" when none). */
function landingPathOf(raw) {
  const s = String(raw || "").trim();
  if (!s) return "";
  if (s.startsWith("/")) return s.split(/[?#]/)[0];
  try {
    return new URL(s).pathname || "/";
  } catch {
    return "";
  }
}

/**
 * Where the sign-up happened. A bare stored landing path ("/index.html", "/") means the
 * page was not http(s): the Electron / Tauri app (file://, tauri://) or the iOS / Android
 * app (capacitor://), also on rows from before the app sent its platform.
 */
function effectivePlatform(row = {}) {
  const attr = attrOf(row);
  const stored = lc(row.signup_platform || attr?.platform, 40);
  if (NATIVE_RE.test(stored)) return stored;
  const lp = String(row.first_touch_landing_page || "");
  const bare = lp.startsWith("/") && !row.first_touch_referrer;
  const os = lc(row.signup_os, 16);
  const browser = lc(row.signup_browser, 16);
  const device = lc(row.signup_device, 16);
  if (bare) {
    if (os === "ios") return device === "tablet" ? "ipad_app" : "ios_app";
    if (os === "android") return "android_app";
    if (os === "windows") return "electron_windows";
    // Safari-less WebKit on a Mac user agent: the iPad app (iPadOS asks for desktop sites).
    if (os === "macos") return browser === "other" || !browser ? "ipad_app" : "electron_macos";
    if (os === "linux") return "electron_linux";
  }
  if (stored) return stored;
  if (device === "mobile") return "web_mobile";
  if (device === "tablet") return "web_tablet";
  if (device === "desktop") return "web_desktop";
  return "unknown";
}

function appSub(platform) {
  if (platform === "ios_app" || platform === "ipad_app" || platform === "watch") return "app_ios";
  if (platform === "android_app") return "app_android";
  if (/^tauri_/.test(platform)) return "app_desktop_rust";
  if (platform === "electron_macos") return "app_macos";
  if (platform === "electron_linux") return "app_linux";
  return "app_windows";
}

function inviteSub(row) {
  const joined = lc(row.joined_via_invite_code, 80);
  const kind = joined.includes(":") ? joined.slice(0, joined.indexOf(":")) : "";
  if (kind === "server") return "invite_server";
  if (kind === "vanity") return "invite_vanity";
  if (kind === "group") return "invite_group";
  if (kind === "friend") return "invite_friend";
  const ik = lc(row.signup_invite_kind, 20);
  if (ik === "server") return "invite_server";
  if (ik === "vanity") return "invite_vanity";
  if (ik === "group") return "invite_group";
  if (row.referred_by) return "invite_friend";
  if (lc(row.signup_source_group) === "invite") {
    const sub = lc(row.signup_source_sub, 40);
    if (sub === "server_invite") return "invite_server";
    if (sub === "group_invite") return "invite_group";
    return "invite_friend";
  }
  return "";
}

const IN_APP_SUBS = new Set(["instagram", "tiktok", "whatsapp", "facebook", "x", "snapchat", "discord", "telegram", "threads"]);
function inAppSub(key) {
  if (!key) return "";
  if (key === "google_app") return "search_google";
  if (key === "webview") return "inapp_unknown";
  return IN_APP_SUBS.has(key) ? `inapp_${key}` : "inapp_other";
}

/** A taxonomy {group, sub} of the "other" touch, as a recovered sub-source. */
function recoveredFrom(c, host) {
  if (!c || ["direct", "unknown", "app_direct"].includes(c.group)) return null;
  if (c.group === "search") {
    if (c.sub === "ai_assistant") return { sub: "ai_assistant", detail: host || "" };
    const known = ["google", "bing", "yandex", "duckduckgo"];
    return known.includes(c.sub) ? { sub: `search_${c.sub}`, detail: "" } : { sub: "search_other", detail: c.sub };
  }
  if (c.group === "paid") return { sub: "paid", detail: c.sub };
  if (["social", "video", "community", "messaging"].includes(c.group)) return { sub: "social", detail: c.sub };
  if (c.group === "invite") return { sub: c.sub === "server_invite" ? "invite_server" : c.sub === "group_invite" ? "invite_group" : "invite_friend", detail: "" };
  if (c.group === "email" || c.group === "campaign") return { sub: "campaign", detail: c.detail || c.sub };
  return { sub: "site", detail: host || c.detail || "" };
}

/** Legacy source slug -> taxonomy input (utm slugs such as "chatgptcom" are utm_source). */
function legacyTouchInput(row, prefix) {
  const src = lc(row[`${prefix}_source`], 64);
  const input = { referrer: row[`${prefix}_referrer`] || "", landing_page: row[`${prefix}_landing_page`] || "", has_snapshot: true };
  if (src === "google_ads" || src === "bing_ads") {
    input.utm_source = src.replace(/_ads$/, "");
    input.utm_medium = "cpc";
  } else if (src === "google_organic") input.referrer = input.referrer || "https://google.com/";
  else if (src === "bing_organic") input.referrer = input.referrer || "https://bing.com/";
  else if (src === "chatgptcom") input.utm_source = "chatgpt.com";
  else if (src && !["direct", "other", "referral", "unknown"].includes(src)) input.utm_source = src;
  if (src === "referral") input.invite_kind = "friend_invite";
  return { src, input };
}

/** The other touch's signal, when it has one the "direct" touch lacked. */
function recoveredSignal(row, touch) {
  const attr = attrOf(row);
  const own = attr?.[touch];
  // The real referrer behind our own redirect (new rows only).
  if (own?.hop && own.ref_host && !OWN_HOST_RE.test(own.ref_host)) {
    return recoveredFrom(classifySignupSource({ referrer: `https://${own.ref_host}/`, has_snapshot: true }), own.ref_host);
  }
  const otherTouch = touch === "first" ? "last" : "first";
  const other = attr?.[otherTouch];
  if (other && (other.ref_host || other.utm || other.click_ids)) {
    const host = other.ref_host || "";
    if (!host || !OWN_HOST_RE.test(host)) {
      const c = classifySignupSource({
        referrer: host ? `https://${host}/` : "",
        utm_source: other.utm?.source,
        utm_medium: other.utm?.medium,
        utm_campaign: other.utm?.campaign,
        gclid: other.click_ids?.includes("gclid") ? "1" : "",
        ttclid: other.click_ids?.includes("ttclid") ? "1" : "",
        msclkid: other.click_ids?.includes("msclkid") ? "1" : "",
        fbclid: other.click_ids?.includes("fbclid") ? "1" : "",
        has_snapshot: true,
      });
      const r = recoveredFrom(c, host);
      if (r) return r;
    }
  }
  const prefix = touch === "first" ? "last_touch" : "first_touch";
  const { src, input } = legacyTouchInput(row, prefix);
  if (!src || src === "direct" || src === "unknown") return null;
  const raw = hostOf(input.referrer);
  const host = raw && !OWN_HOST_RE.test(raw) ? raw : "";
  if (raw && !host && src === "other") return null;
  return recoveredFrom(classifySignupSource(input), host);
}

/**
 * Sub-source of one sign-up whose `touch` source is "direct" (or empty).
 * @param {object} row users row
 * @param {{touch?: "first"|"last"}} [opts]
 * @returns {{sub:string, family:string, detail:string, platform:string}}
 */
function directSubSource(row = {}, { touch = "first" } = {}) {
  const platform = effectivePlatform(row);
  const attr = attrOf(row);
  const done = (sub, detail = "") => ({ sub, family: FAMILY_OF[sub] || "none", detail: String(detail || "").slice(0, 80), platform });
  const prefix = touch === "last" ? "last_touch" : "first_touch";
  const landing = landingPathOf(row[`${prefix}_landing_page`] || row.first_touch_landing_page);
  const refHost = hostOf(row[`${prefix}_referrer`] || "");

  // 1. Invites (also those the app consumed after sign-up: joined_via_invite_code).
  const inv = inviteSub(row);
  if (inv) return done(inv);
  const lpInvite = /^\/(servers\/join|invite\/s|s)\/|^\/(invite|i)\//i.test(landing);
  if (lpInvite) return done(/^\/(invite|i)\//i.test(landing) ? "invite_group" : "invite_server");

  // 2. Another app's in-app browser (never our own apps).
  if (!NATIVE_RE.test(platform)) {
    const key = attr?.in_app || attr?.[touch]?.in_app || attr?.first?.in_app || "";
    const sub = inAppSub(key);
    if (sub) return done(sub, key === "google_app" ? "google_app" : "");
    // Before the in-app capture: an iPhone page without Safari's token is a WKWebView
    // (Instagram, TikTok, Facebook, ...). The iOS app itself has a bare landing path.
    const os = lc(row.signup_os, 16);
    if (os === "ios" && lc(row.signup_browser, 16) === "other" && /^https?:/i.test(String(row.first_touch_landing_page || ""))) {
      return done("inapp_unknown", "ios_webview");
    }
  }

  // 3. A signal the other touch (or the redirect hop) still has.
  const rec = recoveredSignal(row, touch);
  if (rec) return done(rec.sub, rec.detail);

  // 4. Native apps with no web touch.
  if (NATIVE_RE.test(platform)) {
    const install = attr?.install;
    return done(appSub(platform), install ? (install.organic ? "google_play" : install.source || "") : "");
  }

  // 5. Self-reported.
  const heard = lc(row.heard_about, 24);
  if (heard && heard !== "skipped") return done(`said_${HEARD.has(heard) ? heard : "other"}`);

  // 6. Landing.
  const hasCapture = Boolean(row.first_touch_landing_page || row.first_touch_referrer || attr?.first);
  if (!hasCapture) return done("no_data");
  if (refHost && OWN_HOST_RE.test(refHost)) return done("internal_nav", landingSection(landing));
  if (DOWNLOAD_RE.test(landing)) return done("download_page");
  if (HOME_RE.test(landing) || APP_ENTRY_RE.test(landing) || !landing) return done("typed");
  return done("deep_link", landingSection(landing));
}

/** "/tr/blog/discord-vs-descall" -> "/tr/blog", "/servers/x/y" -> "/servers". */
function landingSection(path) {
  const segs = String(path || "").split("/").filter(Boolean);
  if (!segs.length) return "/";
  const out = [];
  for (const s of segs) {
    out.push(/^[a-z0-9-]{1,24}$/.test(s) && !/\d{3,}/.test(s) ? s : ":id");
    if (out.length >= 2 || !/^(tr|en|de|es|fr|pt-br|ru)$/i.test(s)) break;
  }
  return `/${out.join("/")}`;
}

/** Legacy source key of a row for the given touch ("" / "invite" normalized). */
function sourceKey(row, touch = "first") {
  const k = lc(row[touch === "last" ? "last_touch_source" : "first_touch_source"], 64);
  if (!k || k === "unknown") return touch === "last" && row.first_touch_source ? sourceKey(row, "first") : "unknown";
  if (k === "invite") return "referral";
  return k;
}

function pct(n, total) {
  return total ? Math.round((n / total) * 1000) / 10 : 0;
}

function bump(map, key, n = 1) {
  if (!key) return;
  map.set(key, (map.get(key) || 0) + n);
}
const list = (map, limit = 12) =>
  [...map.entries()]
    .map(([key, count]) => ({ key, count }))
    .sort((a, b) => b.count - a.count || String(a.key).localeCompare(String(b.key)))
    .slice(0, limit);

/**
 * Sources of the sign-ups in a range, "direct" split into sub-sources and "other" by host.
 * @param {object[]} rows users rows of the range
 * @param {{touch?: "first"|"last"}} [opts]
 */
function aggregateSourceSplit(rows = [], { touch = "first" } = {}) {
  const total = rows.length;
  const top = new Map();
  const subs = new Map();
  const otherHosts = new Map();
  const families = new Map();
  let withSignal = 0;
  for (const row of rows) {
    const key = sourceKey(row, touch);
    bump(top, key);
    if (key === "direct") {
      const r = directSubSource(row, { touch });
      bump(families, r.family);
      if (!subs.has(r.sub)) subs.set(r.sub, { count: 0, platforms: new Map(), heard: new Map(), details: new Map() });
      const s = subs.get(r.sub);
      s.count += 1;
      bump(s.platforms, r.platform);
      const h = lc(row.heard_about, 24);
      if (h && h !== "skipped") bump(s.heard, HEARD.has(h) ? h : "other");
      if (r.detail) bump(s.details, r.detail);
      // A visit that began on another Descall page lost its source: not explained either.
      if (!UNEXPLAINED.has(r.sub)) withSignal += 1;
    } else {
      if (key !== "unknown") withSignal += 1;
      if (key === "other") bump(otherHosts, hostOf(row[touch === "last" ? "last_touch_referrer" : "first_touch_referrer"]) || "");
    }
  }
  const directCount = top.get("direct") || 0;
  const subList = [...subs.entries()]
    .map(([key, s]) => ({
      key,
      family: FAMILY_OF[key] || "none",
      count: s.count,
      pct: pct(s.count, total),
      pctOfDirect: pct(s.count, directCount),
      platforms: list(s.platforms, 8),
      heard: list(s.heard, 9),
      details: list(s.details, 10),
    }))
    .sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
  const sources = list(top, 40).map((s) => ({
    ...s,
    pct: pct(s.count, total),
    ...(s.key === "direct" ? { subs: subList } : {}),
    ...(s.key === "other" && otherHosts.size ? { hosts: list(otherHosts, 10) } : {}),
  }));
  const typed = subs.get("typed")?.count || 0;
  const noData = subs.get("no_data")?.count || 0;
  const lost = subs.get("internal_nav")?.count || 0;
  return {
    touch,
    total,
    sources,
    direct: {
      count: directCount,
      pct: pct(directCount, total),
      explained: directCount - typed - noData - lost,
      explainedPct: pct(directCount - typed - noData - lost, directCount),
      typed,
      noData,
      lost,
      families: list(families, 10).map((f) => ({ ...f, pctOfDirect: pct(f.count, directCount) })),
    },
    coverage: { withSignal, pct: pct(withSignal, total) },
  };
}

/** users columns the split reads (newest first; the route falls back when one is missing). */
const SPLIT_COLS = [
  "first_touch_referrer",
  "first_touch_landing_page",
  "last_touch_source",
  "last_touch_referrer",
  "last_touch_landing_page",
  "signup_platform",
  "signup_os",
  "signup_browser",
  "signup_device",
];

module.exports = {
  DIRECT_SUBS,
  FAMILY_OF,
  directSubSource,
  effectivePlatform,
  aggregateSourceSplit,
  landingSection,
  sourceKey,
  SPLIT_COLS,
};
