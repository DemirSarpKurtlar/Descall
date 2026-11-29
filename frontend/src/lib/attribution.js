/**
 * First-party signup attribution capture.
 * Marketing source (UTM / gclid / referrer) is independent of Google OAuth.
 *
 * Besides the UTM / referrer snapshot a touch also notes (Nov 2026, "direct" split):
 *   click_ids     which ad click ids were in the URL (the server stores the names only)
 *   in_app        the app whose in-app browser this is (Instagram, TikTok, ...), from the UA
 *   hop_referrer  the real referrer when our own page redirected first (index.html locale
 *                 mirror and /invite/:code redirects keep it in sessionStorage)
 * and the Android app adds the Google Play install referrer (lib/installReferrer.js).
 */
import { detectInAppBrowser } from "./inAppBrowser.js";

const FIRST_KEY = "descall:attribution:first";
const LAST_KEY = "descall:attribution:last";
const SESSION_KEY = "descall:attribution:session";
const HOP_KEY = "descall:attribution:hop";
const INSTALL_KEY = "descall:attribution:install";
const HOP_MAX_AGE_MS = 2 * 60 * 1000;
const VID_KEY = "descall:vid";
const VID_RE = /^[a-zA-Z0-9_-]{8,64}$/;

const PARAMS = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gclid", "fbclid"];
// Ad click ids noted by name (presence only on the server).
export const CLICK_IDS = ["gclid", "gbraid", "wbraid", "fbclid", "ttclid", "msclkid", "twclid", "yclid", "li_fat_id", "rdt_cid", "sccid", "epik"];
const OWN_ORIGIN_RE = /^https?:\/\/([^/]*\.)?descall\.com(\/|$)|^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/|$)/i;

// Round-trips of our own flow (our pages, Google/Apple OAuth screens) must not
// overwrite last-touch when they carry no new marketing signal.
const PASS_THROUGH = /\/\/[^/]*(accounts\.google|appleid\.apple|descall\.com)/;

function readJson(key, storage) {
  if (!storage) return null;
  try {
    const raw = storage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

function writeJson(key, value, storage) {
  if (!storage) return;
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    /* quota / private mode */
  }
}

export function collectSnapshotFromLocation({
  search = "",
  href = "",
  pathname = "/",
  referrer = "",
  now = new Date().toISOString(),
  userAgent = "",
  hop = null,
} = {}) {
  const params = new URLSearchParams(search.startsWith("?") ? search : search ? `?${search}` : "");
  const snap = {
    referrer: String(referrer || ""),
    landing_page: String(href || "").split("#")[0],
    landing_path: String(pathname || "/") || "/",
    captured_at: now,
  };
  for (const key of PARAMS) snap[key] = params.get(key) || "";
  const clickIds = CLICK_IDS.filter((k) => params.get(k));
  if (clickIds.length) snap.click_ids = clickIds;
  const inApp = detectInAppBrowser(userAgent);
  if (inApp) snap.in_app = inApp;
  // Our own redirect replaced the referrer with descall.com: use the one it kept.
  if (hop?.r && (!snap.referrer || OWN_ORIGIN_RE.test(snap.referrer))) {
    snap.hop_referrer = String(hop.r).slice(0, 200);
    if (hop.p) snap.entry_path = String(hop.p).slice(0, 120);
  }
  return snap;
}

export function hasMarketingSignal(snap) {
  return Boolean(snap && typeof snap === "object" && (PARAMS.some((k) => snap[k]) || snap.hop_referrer || (Array.isArray(snap.click_ids) && snap.click_ids.length)));
}

/** The referrer index.html kept before its redirect (read once, only while fresh). */
export function readHop(sessionStorage, now = Date.now()) {
  if (!sessionStorage) return null;
  try {
    const raw = sessionStorage.getItem(HOP_KEY);
    if (!raw) return null;
    sessionStorage.removeItem(HOP_KEY);
    const hop = JSON.parse(raw);
    if (!hop || typeof hop.r !== "string" || !/^https?:\/\//i.test(hop.r)) return null;
    if (!(Number(hop.t) > 0) || now - Number(hop.t) > HOP_MAX_AGE_MS) return null;
    return { r: hop.r, p: typeof hop.p === "string" ? hop.p : "" };
  } catch {
    return null;
  }
}

/** Google Play install referrer, kept once by lib/installReferrer.js (Android app only). */
export function saveInstallReferrer(value, storage = typeof window !== "undefined" ? window.localStorage : null) {
  if (!storage || !value || typeof value !== "object" || typeof value.referrer !== "string") return;
  if (readJson(INSTALL_KEY, storage)) return;
  writeJson(INSTALL_KEY, { referrer: value.referrer.slice(0, 500), at: new Date().toISOString() }, storage);
}

/**
 * What goes to our server with a sign-up: click ids by name only ("1"), never the id
 * itself (the marketing tags keep reading the full snapshot through peekAttribution).
 */
export function toServerAttribution(attribution) {
  if (!attribution || typeof attribution !== "object") return attribution;
  const touch = (snap) => {
    if (!snap || typeof snap !== "object") return snap;
    const out = { ...snap };
    const ids = new Set(Array.isArray(snap.click_ids) ? snap.click_ids : []);
    for (const k of CLICK_IDS) {
      if (out[k]) {
        ids.add(k);
        out[k] = "1";
      }
    }
    if (ids.size) out.click_ids = [...ids];
    if (out.landing_page) {
      try {
        const u = new URL(out.landing_page);
        for (const k of CLICK_IDS) if (u.searchParams.has(k)) u.searchParams.set(k, "1");
        out.landing_page = u.toString();
      } catch {
        /* a bare path stays */
      }
    }
    return out;
  };
  return { ...attribution, first: touch(attribution.first), last: touch(attribution.last) };
}

export function getVisitorKey(env = typeof window !== "undefined" ? window : null) {
  const storage = env?.localStorage;
  if (!storage) return "";
  try {
    const existing = storage.getItem(VID_KEY);
    if (existing && VID_RE.test(existing)) return existing;
    const uuid = typeof crypto !== "undefined" && crypto.randomUUID
      ? crypto.randomUUID().replace(/-/g, "")
      : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 14)}`;
    const key = `v${String(uuid).replace(/[^a-zA-Z0-9]/g, "").slice(0, 31)}`;
    if (!VID_RE.test(key)) return "";
    storage.setItem(VID_KEY, key);
    return key;
  } catch {
    return "";
  }
}

export function captureVisit(env = typeof window !== "undefined" ? window : null) {
  if (!env) return null;
  try {
    getVisitorKey(env);
    const localStorage = env.localStorage;
    const sessionStorage = env.sessionStorage;
    const incoming = collectSnapshotFromLocation({
      search: env.location?.search || "",
      href: env.location?.href || "",
      pathname: env.location?.pathname || "/",
      referrer: env.document?.referrer || "",
      now: new Date().toISOString(),
      userAgent: env.navigator?.userAgent || "",
      hop: readHop(sessionStorage),
    });
    if (!readJson(FIRST_KEY, localStorage)) writeJson(FIRST_KEY, incoming, localStorage);
    if (hasMarketingSignal(incoming) || !PASS_THROUGH.test(incoming.referrer)) writeJson(LAST_KEY, incoming, localStorage);
    try {
      sessionStorage?.setItem(SESSION_KEY, "1");
    } catch {
      /* ignore */
    }
    if (typeof window !== "undefined" && env === window) {
      import("./firstPartyAnalytics.js")
        .then((mod) => mod.trackVisit())
        .catch(() => {});
    }
    return peekAttribution(env);
  } catch {
    return null;
  }
}

export function peekAttribution(env = typeof window !== "undefined" ? window : null) {
  if (!env?.localStorage) return null;
  const first = readJson(FIRST_KEY, env.localStorage);
  const last = readJson(LAST_KEY, env.localStorage) || first;
  if (!first && !last) return null;
  const install = readJson(INSTALL_KEY, env.localStorage);
  return {
    first: first || last,
    last: last || first,
    visitorKey: getVisitorKey(env),
    ...(install?.referrer ? { install: { referrer: install.referrer } } : {}),
  };
}
