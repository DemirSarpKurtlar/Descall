/**
 * First-party product analytics (Descall API). Never throws.
 * Third-party PostHog / Google Ads stay in site/analytics.js.
 */

import { apiBase } from "./nodeRouting";
import { getVisitorKey, peekAttribution } from "./attribution";
import { getToken } from "./storage";
import { signupClientPlatform } from "./signupContext.js";

const VISIT_DAY_KEY = "descall:analytics:visitDay";
const SIGNUP_STARTED_KEY = "descall:analytics:signupStarted";
const APP_OPENED_KEY = "descall:analytics:appOpenedSession";

function postCollect(event, extra = {}) {
  try {
    if (typeof window === "undefined" || !event) return;
    const visitorKey = extra.visitorKey || getVisitorKey();
    if (!visitorKey) return;
    const body = JSON.stringify({
      event,
      visitorKey,
      attribution: peekAttribution() || undefined,
      props: extra.props && typeof extra.props === "object" ? extra.props : {},
    });
    const url = `${apiBase()}/api/analytics/collect`;
    const token = extra.token || getToken();
    const headers = { "Content-Type": "application/json" };
    if (token) headers.Authorization = `Bearer ${token}`;
    fetch(url, {
      method: "POST",
      headers,
      body,
      keepalive: true,
    }).catch(() => {});
  } catch {
    /* analytics must never break the app */
  }
}

export function trackVisit() {
  try {
    const day = new Date().toISOString().slice(0, 10);
    if (sessionStorage.getItem(VISIT_DAY_KEY) === day) return;
    sessionStorage.setItem(VISIT_DAY_KEY, day);
  } catch {
    /* still send once this load */
  }
  postCollect("visit");
}

/**
 * A product event by name (backend lib/userAnalytics.js ALLOWED_EVENTS decides what is kept;
 * props: path, source, method, campaign). The sign-up card's Ölçüm uses it.
 */
export function trackProductEvent(event, props = {}) {
  postCollect(event, { props });
}

const SIGNUP_METHODS = new Set(["email", "google", "apple", "passkey"]);

/**
 * Where a sign-up starts: platform (web | electron | tauri | ios | android) and device
 * (mobile | tablet | desktop). Closed lists, no user agent string ever leaves the page.
 */
export function signupStartContext(win = typeof window !== "undefined" ? window : null) {
  const raw = signupClientPlatform(win || undefined);
  if (raw === "electron" || raw === "tauri") return { platform: raw, device: "desktop" };
  if (raw === "ipad") return { platform: "ios", device: "tablet" };
  if (raw === "ios" || raw === "android") return { platform: raw, device: "mobile" };
  let device = "desktop";
  try {
    const nav = win?.navigator || {};
    const ua = String(nav.userAgent || "");
    const touch = Number(nav.maxTouchPoints) > 1 || Boolean(win?.matchMedia?.("(pointer: coarse)")?.matches);
    const width = Math.min(Number(win?.screen?.width) || 0, Number(win?.screen?.height) || 0) || Number(win?.innerWidth) || 0;
    if (/iPad|Tablet/i.test(ua) || (/Macintosh/.test(ua) && touch) || (/Android/i.test(ua) && !/Mobile/i.test(ua))) device = "tablet";
    else if (/Mobi|iPhone|Android/i.test(ua) || (touch && width > 0 && width < 600)) device = "mobile";
  } catch {
    /* desktop */
  }
  return { platform: "web", device };
}

/**
 * signup_started, once per browser (the server keeps one per visitor): the first sign-up
 * the person actually began, with its method (email | google | apple | passkey) and where.
 * Without a known method nothing is sent (opening the sign-in sheet is not a start).
 */
export function trackSignupStarted({ method } = {}) {
  const m = String(method || "").toLowerCase();
  if (!SIGNUP_METHODS.has(m)) return false;
  try {
    if (localStorage.getItem(SIGNUP_STARTED_KEY) === "1") return false;
    localStorage.setItem(SIGNUP_STARTED_KEY, "1");
  } catch {
    /* continue */
  }
  postCollect("signup_started", { props: { path: "register", method: m, ...signupStartContext() } });
  return true;
}

export function trackAppOpened() {
  try {
    if (sessionStorage.getItem(APP_OPENED_KEY) === "1") return;
    sessionStorage.setItem(APP_OPENED_KEY, "1");
  } catch {
    /* continue */
  }
  postCollect("app_opened");
  postCollect("session_started");
}
