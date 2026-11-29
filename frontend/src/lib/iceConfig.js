/**
 * WebRTC ICE server configuration (STUN + optional TURN).
 * Preload on app start; hooks read synchronously via getIceServers().
 *
 * 2.11.2: TURN is only returned to a signed-in caller. The request carries the session
 * token (Authorization: Bearer), credentials are per user and short-lived (1-4 h,
 * `ttlSeconds` / `expiresAt` in the response). The cache is tied to the token it was
 * fetched with, refreshed at half the lifetime, on socket reconnect, when the network
 * comes back, and live peer connections get the fresh list via setConfiguration so the
 * next ICE restart uses valid credentials.
 */
import { getToken } from "./storage.js";
import { apiBase } from "./nodeRouting.js";

const DEFAULT_ICE_SERVERS = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
];

let cachedServers = null;
let cachedAt = 0;
let cachedExpiresAt = 0;
let cachedRefreshMs = 0;
let cachedToken = null;
let cachedAuthenticated = false;
let preloadPromise = null;
/** Upper bound between refreshes even if the server sends a longer lifetime. */
const MAX_REFRESH_MS = 90 * 60 * 1000;
const RETRY_MS = 60 * 1000;
const livePeers = new Set();
/** Backoff between ice-config attempts for a signed-in caller (first = immediate). */
export const FETCH_BACKOFF_MS = Object.freeze([0, 400, 1200]);
let lastFetch = { ok: false, attempts: 0, at: 0, status: 0, turn: false };

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Pure: retry this HTTP status? (5xx, 408, 429). */
export function shouldRetryStatus(status) {
  const n = Number(status) || 0;
  return n === 0 || n === 408 || n === 429 || n >= 500;
}

/** Diagnostics: did the last ice-config fetch work, and does the cache hold TURN. */
export function getIceConfigStatus() {
  return {
    fetchOk: Boolean(lastFetch.ok),
    fetchAttempts: lastFetch.attempts,
    fetchStatus: lastFetch.status || null,
    turnPresent: iceServersHaveTurn(cachedServers),
    authenticated: Boolean(cachedAuthenticated),
  };
}

function parseEnvIceServers() {
  const raw = import.meta.env?.VITE_ICE_SERVERS;
  if (!raw || typeof raw !== "string") return null;
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) && parsed.length > 0 ? parsed : null;
  } catch {
    console.warn("[iceConfig] Invalid VITE_ICE_SERVERS JSON");
    return null;
  }
}

/**
 * ICE URL grammar every engine accepts (same rule as backend/lib/turnUrls.js).
 * Chromium throws from `new RTCPeerConnection()` on anything else ("ICE server
 * parsing failed"), so one malformed entry in the server answer used to break
 * every call and voice channel. Port 53 is dropped as well: browsers block it
 * and it only adds a gathering timeout.
 */
const ICE_URL_RE = /^(stuns?|turns?):(\[[0-9a-f:.]+\]|[a-z0-9.-]+)(:\d{1,5})?(\?transport=(udp|tcp))?$/i;

export function isValidIceUrl(url) {
  const text = String(url || "").trim();
  if (!ICE_URL_RE.test(text)) return false;
  if (/^stuns?:/i.test(text) && text.includes("?")) return false;
  if (/:53(\?|$)/.test(text)) return false;
  return true;
}

export function normalizeIceServers(list) {
  if (!Array.isArray(list) || list.length === 0) return DEFAULT_ICE_SERVERS;
  const out = [];
  for (const entry of list) {
    if (!entry || typeof entry !== "object" || !entry.urls) continue;
    let urls = (Array.isArray(entry.urls) ? entry.urls : [entry.urls]).map((u) => String(u || "").trim()).filter(isValidIceUrl);
    // A TURN URL without credentials also makes the constructor throw: keep its STUN part.
    if (!entry.username || !entry.credential) urls = urls.filter((u) => /^stuns?:/i.test(u));
    if (!urls.length) continue;
    const next = { urls: Array.isArray(entry.urls) ? urls : urls[0] };
    if (entry.username) next.username = entry.username;
    if (entry.credential) next.credential = entry.credential;
    out.push(next);
  }
  return out.length ? out : DEFAULT_ICE_SERVERS;
}

function currentToken() {
  try {
    return getToken() || null;
  } catch {
    return null;
  }
}

/** Pure: how long until the next refresh for a response with this lifetime. */
export function refreshDelayMs(ttlSeconds) {
  const ttl = Number(ttlSeconds);
  if (!Number.isFinite(ttl) || ttl <= 0) return MAX_REFRESH_MS;
  return Math.max(RETRY_MS, Math.min(MAX_REFRESH_MS, (ttl * 1000) / 2));
}

/** Pure decision used by getIceServers / preload (exported for the selftest). */
export function decideStale({ cached, cachedAt: at, refreshMs, expiresAt, cachedToken: tok, cachedAuthenticated: authed, token, now }) {
  if (!cached) return true;
  if ((token || null) !== (tok || null)) return true; // signed in / out / switched account
  if (expiresAt && now >= expiresAt - 5 * 60 * 1000) return true;
  if (token && !authed) return now - at > RETRY_MS; // got STUN-only although signed in
  return now - at > (refreshMs || RETRY_MS);
}

function isStale(now = Date.now()) {
  return decideStale({
    cached: cachedServers,
    cachedAt,
    refreshMs: cachedRefreshMs,
    expiresAt: cachedExpiresAt,
    cachedToken,
    cachedAuthenticated,
    token: currentToken(),
    now,
  });
}

export function getIceServers() {
  // A long-lived window (Electron in the tray for days) must not dial with
  // expired TURN credentials: refresh in the background, use what we have now.
  if (isStale()) preloadIceServers().catch(() => {});
  if (cachedExpiresAt && Date.now() >= cachedExpiresAt) return DEFAULT_ICE_SERVERS;
  return cachedServers || DEFAULT_ICE_SERVERS;
}

export function iceServersHaveTurn(list = cachedServers) {
  return (Array.isArray(list) ? list : []).some((entry) => {
    const urls = Array.isArray(entry?.urls) ? entry.urls : [entry?.urls];
    return urls.some((u) => /^turns?:/i.test(String(u || "")));
  });
}

/** Peer connections that should receive refreshed credentials (setConfiguration). */
export function trackPeerConnection(pc) {
  if (!pc || typeof pc.setConfiguration !== "function") return pc;
  livePeers.add(pc);
  const drop = () => {
    if (pc.connectionState === "closed" || pc.signalingState === "closed") livePeers.delete(pc);
  };
  try {
    pc.addEventListener?.("connectionstatechange", drop);
    pc.addEventListener?.("signalingstatechange", drop);
  } catch {
    /* ignore */
  }
  return pc;
}

/** Open peer connections (the mic failsafe swaps their audio sender). */
export function getLivePeerConnections() {
  return [...livePeers].filter((pc) => pc.signalingState !== "closed" && pc.connectionState !== "closed");
}

function pushToLivePeers(servers) {
  for (const pc of [...livePeers]) {
    if (pc.signalingState === "closed" || pc.connectionState === "closed") {
      livePeers.delete(pc);
      continue;
    }
    try {
      pc.setConfiguration({ ...pc.getConfiguration(), iceServers: servers });
    } catch {
      /* some fields (bundlePolicy, certificates) cannot change; keep the old list */
    }
  }
}

export async function preloadIceServers() {
  if (cachedServers && !isStale()) return cachedServers;
  if (preloadPromise) return preloadPromise;

  preloadPromise = (async () => {
    const fromEnv = parseEnvIceServers();
    if (fromEnv) {
      cachedServers = normalizeIceServers(fromEnv);
      cachedAt = Date.now();
      cachedRefreshMs = 365 * 24 * 3600 * 1000; // build-time config never expires
      cachedExpiresAt = 0;
      cachedToken = currentToken();
      cachedAuthenticated = true;
      return cachedServers;
    }

    // Builds with VITE_API_BASE_URL ask the node this tab is routed to (lib/nodeRouting.js;
    // every node hands out the same TURN credentials); others keep the page origin.
    const base =
      (import.meta.env?.VITE_API_BASE_URL ? apiBase() : "").replace(/\/$/, "") ||
      (typeof window !== "undefined" ? window.location.origin : "");
    const token = currentToken();

    // 3.7.27: a signed-in caller retries a failed fetch (network error, 5xx /
    // 429, empty list) with backoff before falling back. Falling straight to
    // the STUN-only default made two clients behind symmetric / carrier NAT
    // (Mac ↔ Windows reports) fail ICE without any TURN relay, in silence.
    const attempts = token ? FETCH_BACKOFF_MS.length : 1;
    for (let i = 0; i < attempts; i += 1) {
      if (FETCH_BACKOFF_MS[i]) await sleep(FETCH_BACKOFF_MS[i]);
      if (currentToken() !== token) break; // signed out / switched meanwhile
      lastFetch = { ok: false, attempts: i + 1, at: Date.now(), status: 0, turn: false };
      try {
        const headers = { Accept: "application/json" };
        if (token) headers.Authorization = `Bearer ${token}`;
        const res = await fetch(`${base}/api/webrtc/ice-config`, {
          credentials: "omit",
          cache: "no-store",
          headers,
        });
        lastFetch.status = res.status;
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data?.iceServers) && data.iceServers.length > 0) {
            const next = normalizeIceServers(data.iceServers);
            const now = Date.now();
            cachedServers = next;
            cachedAt = now;
            cachedToken = token;
            cachedAuthenticated = Boolean(data.authenticated);
            cachedRefreshMs = data.authenticated ? refreshDelayMs(data.ttlSeconds) : RETRY_MS;
            const exp = Date.parse(data.expiresAt || "");
            cachedExpiresAt = Number.isFinite(exp) ? exp : 0;
            lastFetch = { ...lastFetch, ok: true, turn: iceServersHaveTurn(next) };
            if (iceServersHaveTurn(next)) pushToLivePeers(next);
            // Signed in but the answer has no TURN (server config gap): retry.
            if (!token || data.authenticated === false || lastFetch.turn) return cachedServers;
          }
        } else if (!shouldRetryStatus(res.status)) {
          break;
        }
      } catch {
        /* network error: next attempt */
      }
    }
    if (lastFetch.ok) return cachedServers;
    console.warn(`[iceConfig] ice-config fetch failed after ${lastFetch.attempts} attempt(s) (status ${lastFetch.status || "network"}), STUN only`);

    // Keep a previously fetched list (with TURN) over the bare STUN default,
    // unless it belongs to another session or has expired.
    const now = Date.now();
    if (!cachedServers || cachedToken !== token || (cachedExpiresAt && now >= cachedExpiresAt)) {
      cachedServers = DEFAULT_ICE_SERVERS;
      cachedExpiresAt = 0;
      cachedAuthenticated = false;
      cachedToken = token;
    }
    cachedAt = now;
    cachedRefreshMs = RETRY_MS;
    return cachedServers;
  })().finally(() => {
    preloadPromise = null;
  });

  return preloadPromise;
}

/**
 * Await a usable ICE list before a call's RTCPeerConnection is built.
 *
 * Root cause of "iOS call never connects" (2.13.6): getIceServers() is
 * synchronous and returns the bare STUN default whenever the cached TURN
 * credentials have expired or the first fetch is still in flight. An iPhone
 * resumed from the background (or woken by a call) almost always has an
 * expired cache, so its peer connection was built STUN-only. On cellular /
 * carrier-grade NAT no host/srflx pair works and ICE failed every time.
 * Every call path now awaits this (bounded) before creating the pc.
 */
/**
 * Pure (3.0.0 C1): can a call dial with the cached list right now? True while
 * the credentials are still valid for at least CALL_MARGIN_MS more (the
 * half-TTL background refresh used to make every call wait for a fetch even
 * though the cached TURN credentials had hours left).
 */
export const CALL_MARGIN_MS = 60 * 1000;
export function cachedUsableForCall({ cached, cachedAt: at, refreshMs, expiresAt, cachedToken: tok, token, hasTurn, now }) {
  if (!cached || !cached.length) return false;
  if ((token || null) !== (tok || null)) return false;
  if (token && !hasTurn) return false; // signed in but STUN-only: worth a fetch
  if (expiresAt) return now < expiresAt - CALL_MARGIN_MS;
  // No explicit expiry: refreshMs is half the credential lifetime.
  const lifeMs = Math.max(0, (refreshMs || 0) * 2);
  return now - at < lifeMs - CALL_MARGIN_MS;
}

export async function ensureIceServersForCall({ timeoutMs = 3500 } = {}) {
  const now = Date.now();
  const expired = cachedExpiresAt && now >= cachedExpiresAt;
  const signedIn = Boolean(currentToken());
  if (cachedServers && !expired && !isStale(now) && (!signedIn || iceServersHaveTurn(cachedServers))) {
    return cachedServers;
  }
  if (
    cachedUsableForCall({
      cached: cachedServers,
      cachedAt,
      refreshMs: cachedRefreshMs,
      expiresAt: cachedExpiresAt,
      cachedToken,
      token: currentToken(),
      hasTurn: iceServersHaveTurn(cachedServers),
      now,
    })
  ) {
    // Still valid: dial now, refresh for the next call in the background.
    preloadIceServers().catch(() => {});
    return cachedServers;
  }
  let timer = null;
  try {
    await Promise.race([
      refreshIceServers(),
      new Promise((resolve) => { timer = setTimeout(resolve, timeoutMs); }),
    ]);
  } catch {
    /* fall through to whatever we have */
  } finally {
    if (timer) clearTimeout(timer);
  }
  return getIceServers();
}

/**
 * Diagnostics / tests: `localStorage["descall:ice-relay"] = "1"` forces
 * iceTransportPolicy "relay" (TURN only) so the relay path can be verified.
 */
export function forcedIceTransportPolicy() {
  try {
    const v = typeof localStorage !== "undefined" ? localStorage.getItem("descall:ice-relay") : null;
    return v === "1" ? "relay" : undefined;
  } catch {
    return undefined;
  }
}

/** Re-fetch now (or only when stale). Used on socket reconnect and sign-in. */
export function refreshIceServers({ ifStale = false } = {}) {
  if (ifStale && cachedServers && !isStale()) return Promise.resolve(cachedServers);
  cachedAt = 0;
  cachedRefreshMs = 0;
  return preloadIceServers();
}

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  window.addEventListener("online", () => { refreshIceServers({ ifStale: true }).catch(() => {}); });
  if (typeof document !== "undefined") {
    document.addEventListener?.("visibilitychange", () => {
      if (document.visibilityState === "visible") refreshIceServers({ ifStale: true }).catch(() => {});
    });
  }
}

export function _resetIceConfigForTests() {
  cachedServers = null;
  cachedAt = 0;
  cachedExpiresAt = 0;
  cachedRefreshMs = 0;
  cachedToken = null;
  cachedAuthenticated = false;
  preloadPromise = null;
  lastFetch = { ok: false, attempts: 0, at: 0, status: 0, turn: false };
  livePeers.clear();
}
