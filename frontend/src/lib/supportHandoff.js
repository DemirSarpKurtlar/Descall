/**
 * Sign-in to the help center (support.descall.com) from a Descall account.
 *
 * The help site links to descall.com/app/support-signin?lang=<seg>. This app (signed in,
 * or after the person signs in) asks POST /api/support/handoff for a 2-minute single-use
 * code and sends the browser to support.descall.com/<seg>/signin#code=<code>. The code
 * rides in the fragment (never sent to a server, never in a Referer); the help site trades
 * it for its own token bound to this session (POST /api/support/session). The app token
 * never leaves this origin.
 */
import { authedRequest } from "../api/authedHttp";

export const SUPPORT_SIGNIN_PATH = "/app/support-signin";
export const SUPPORT_SITE_URL = "https://support.descall.com";
const KEY = "descall:supportSignin";
const TTL_MS = 10 * 60 * 1000;
const SEGMENTS = ["tr", "en", "de", "es", "fr", "pt-br", "ru"];

/** The help site language segment of a support sign-in URL, else null (not that page). */
export function parseSupportSignin(pathname, search = "") {
  const path = String(pathname || "").replace(/\/+$/, "");
  if (path !== SUPPORT_SIGNIN_PATH) return null;
  let lang = "en";
  try {
    const q = new URLSearchParams(String(search || "")).get("lang");
    if (q && SEGMENTS.includes(q.toLowerCase())) lang = q.toLowerCase();
  } catch {
    /* default */
  }
  return { lang };
}

/** Where the browser goes with the code. Only the fixed help site origin (or a local dev one). */
export function supportReturnUrl(code, lang, base = SUPPORT_SITE_URL) {
  const seg = SEGMENTS.includes(String(lang || "").toLowerCase()) ? String(lang).toLowerCase() : "en";
  let origin = SUPPORT_SITE_URL;
  try {
    const u = new URL(String(base || ""));
    const local = u.protocol === "http:" && (u.hostname === "localhost" || u.hostname === "127.0.0.1");
    if (local || (u.protocol === "https:" && u.hostname === "support.descall.com")) origin = u.origin + u.pathname.replace(/\/+$/, "");
  } catch {
    /* fixed origin */
  }
  return `${origin}/${seg}/signin#code=${encodeURIComponent(String(code || ""))}`;
}

export function rememberSupportSignin(lang, store = globalThis.sessionStorage) {
  try {
    store?.setItem(KEY, JSON.stringify({ lang, at: Date.now() }));
  } catch {
    /* private mode */
  }
}

export function takeSupportSignin(store = globalThis.sessionStorage, now = Date.now()) {
  try {
    const raw = store?.getItem(KEY);
    if (!raw) return null;
    store.removeItem(KEY);
    const v = JSON.parse(raw);
    if (!v || typeof v.at !== "number" || now - v.at > TTL_MS) return null;
    return { lang: SEGMENTS.includes(v.lang) ? v.lang : "en" };
  } catch {
    return null;
  }
}

/** Ask for the code and leave for the help site. Resolves false when the API said no. */
export async function runSupportHandoff({ lang }) {
  try {
    const out = await authedRequest("/api/support/handoff", { method: "POST", body: {} });
    if (!out?.code) return false;
    const base = import.meta.env?.VITE_SUPPORT_SITE_URL || SUPPORT_SITE_URL;
    window.location.replace(supportReturnUrl(out.code, lang, base));
    return true;
  } catch {
    return false;
  }
}
