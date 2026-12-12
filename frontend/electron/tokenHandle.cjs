'use strict';

/**
 * Session token isolation, pure rules (docs/desktop/token-isolation.md). No electron import;
 * tested by tokenHandle.selftest.mjs.
 *
 * The page holds an opaque handle ("dsh1.<43 base64url>", "dsh1a." for an admin-token
 * session) instead of the JWT. Main keeps the token and swaps it in on requests to the exact
 * API origins only (tokenBroker.cjs, session.webRequest.onBeforeSendHeaders).
 */

const HANDLE_RE = /^dsh1a?\.[A-Za-z0-9_-]{43}$/;
const SESSION_PREFIX = 'dsh1.';
const ADMIN_PREFIX = 'dsh1a.';
/** Admin Token sessions (backend lib/adminTokens, frontend tokenModel.js TOKEN_PREFIX). */
const ADMIN_TOKEN_PREFIX = 'dsk_admin_';

/**
 * Where the token may go. Same values as src/config/api.js PRODUCTION_URL and
 * src/config/nodeOrigins.js NODE_ORIGINS (tokenHandle.selftest.mjs compares them), plus the
 * WebSocket twins. The Cloudflare edge hub (wss://rt.descall.com) is NOT here: it reads the
 * token from the WebSocket subprotocol, which the hook cannot rewrite, so handle sessions
 * never use it (src/socket.js).
 */
const API_HTTP_ORIGINS = Object.freeze(['https://des-call.onrender.com', 'https://pc.descall.com']);
const API_ORIGINS = Object.freeze([
  ...API_HTTP_ORIGINS,
  ...API_HTTP_ORIGINS.map((o) => o.replace(/^https:/, 'wss:')),
]);
/** webRequest URL filter (the listener checks every request again with requestOrigin). */
const API_URL_PATTERNS = Object.freeze(API_ORIGINS.map((o) => `${o}/*`));

/** A signed-out handle keeps resolving this long (logout keepalive, push-token DELETEs). */
const RETIRE_GRACE_MS = 15000;
/** Earlier handles of a file that was signed in again without a sign-out in between. */
const MAX_ALIASES = 16;
const MAX_RETIRED = 32;

function isTokenHandle(value) {
  return typeof value === 'string' && HANDLE_RE.test(value);
}

/** 'admin' for an Admin Token session, else 'session'. */
function tokenKind(token) {
  return String(token || '').startsWith(ADMIN_TOKEN_PREFIX) ? 'admin' : 'session';
}

/** New handle; randomBytes(n) -> Buffer (crypto.randomBytes in main). */
function makeHandle(kind, randomBytes) {
  const body = Buffer.from(randomBytes(32)).toString('base64url');
  if (body.length !== 43) throw new Error('bad random source');
  return `${kind === 'admin' ? ADMIN_PREFIX : SESSION_PREFIX}${body}`;
}

/** Exact origin of an http(s) / ws(s) URL, or null (credentials, other schemes, junk). */
function requestOrigin(url) {
  let u;
  try {
    u = new URL(String(url || ''));
  } catch (_) {
    return null;
  }
  if (u.username || u.password) return null;
  if (!['http:', 'https:', 'ws:', 'wss:'].includes(u.protocol)) return null;
  return u.origin;
}

function isApiOrigin(origin, origins = API_ORIGINS) {
  return typeof origin === 'string' && origins.includes(origin);
}

function headerKey(headers, name) {
  const want = name.toLowerCase();
  for (const k of Object.keys(headers || {})) if (k.toLowerCase() === want) return k;
  return null;
}

/**
 * In-memory map of token files -> { token, kind, handle, aliases } and of retired handles.
 * Pure: randomBytes and the clock are passed in.
 */
function createTokenVault({ randomBytes, now = () => Date.now() } = {}) {
  if (typeof randomBytes !== 'function') throw new Error('randomBytes required');
  const files = new Map(); // file -> { token, kind, handle, aliases: string[] }
  const owner = new Map(); // live handle (current or alias) -> file
  const retired = new Map(); // handle -> { file, token, until }
  const resolved = new Map(); // file -> count of app requests resolved this run

  function prune(t = now()) {
    for (const [h, r] of retired) if (r.until <= t) retired.delete(h);
    while (retired.size > MAX_RETIRED) retired.delete(retired.keys().next().value);
  }

  function retireEntry(file, entry) {
    const until = now() + RETIRE_GRACE_MS;
    for (const h of [entry.handle, ...entry.aliases]) {
      owner.delete(h);
      retired.set(h, { file, token: entry.token, until });
    }
    prune();
  }

  /**
   * The token of `file` is `token` (read from disk or just stored). Same token: the handle
   * stays. Another token: a new handle; the previous ones of this file become aliases of
   * the new token (same window, signed in again without a sign-out).
   */
  function remember(file, token) {
    const value = String(token || '');
    if (!file || !value) return null;
    const cur = files.get(file);
    if (cur && cur.token === value) return cur.handle;
    const kind = tokenKind(value);
    const handle = makeHandle(kind, randomBytes);
    const aliases = cur ? [cur.handle, ...cur.aliases].slice(0, MAX_ALIASES) : [];
    if (cur) for (const h of [cur.handle, ...cur.aliases].slice(MAX_ALIASES)) owner.delete(h);
    files.set(file, { token: value, kind, handle, aliases });
    owner.set(handle, file);
    for (const h of aliases) owner.set(h, file);
    return handle;
  }

  /** Signed out (or the file vanished): every handle of the file retires for the grace. */
  function forget(file) {
    const cur = files.get(file);
    if (!cur) return false;
    files.delete(file);
    retireEntry(file, cur);
    return true;
  }

  function handleFor(file) {
    return files.get(file)?.handle || null;
  }

  function tokenFor(file) {
    return files.get(file)?.token || null;
  }

  /** Token for `handle` sent from a session whose token file is `file`, or null. */
  function resolve(handle, file) {
    if (!isTokenHandle(handle) || !file) return null;
    if (owner.get(handle) === file) return files.get(file)?.token || null;
    prune();
    const r = retired.get(handle);
    if (r && r.file === file) return r.token;
    return null;
  }

  function noteResolved(file) {
    resolved.set(file, (resolved.get(file) || 0) + 1);
  }

  function resolvedCount(file) {
    return resolved.get(file) || 0;
  }

  return { remember, forget, handleFor, tokenFor, resolve, noteResolved, resolvedCount, _sizes: () => ({ files: files.size, owner: owner.size, retired: retired.size }) };
}

/**
 * What to do with one request. Returns null (leave it) or
 * { requestHeaders, action: 'replace' | 'strip' | 'add' }.
 *
 *  url, initiatorOrigin, requestHeaders: from the webRequest details
 *  file: token file of the session the request belongs to
 *  appOrigins: appTrust.appOrigins({ isDev })
 */
function planRequestHeaders({ url, initiatorOrigin, requestHeaders, file, vault, appOrigins, origins = API_ORIGINS }) {
  const origin = requestOrigin(url);
  if (!isApiOrigin(origin, origins)) return null;
  const headers = { ...(requestHeaders || {}) };
  const fromApp = typeof initiatorOrigin === 'string' && Array.isArray(appOrigins) && appOrigins.includes(initiatorOrigin);
  const authKey = headerKey(headers, 'authorization');
  if (authKey) {
    const m = /^Bearer\s+(\S+)\s*$/i.exec(String(headers[authKey] || ''));
    const bearer = m ? m[1] : '';
    if (!isTokenHandle(bearer)) return null; // a real token (raw mode, main's own net.fetch) or none
    const token = fromApp ? vault.resolve(bearer, file) : null;
    if (token) {
      headers[authKey] = `Bearer ${token}`;
      return { requestHeaders: headers, action: 'replace' };
    }
    delete headers[authKey];
    return { requestHeaders: headers, action: 'strip' };
  }
  // A WebSocket handshake cannot carry a header from the page: socket.js puts the handle in
  // the query (dh=) and main adds the header to an app page's own Socket.IO requests (the
  // upgrade and the polling transport alike; added here, the polling requests stay simple
  // CORS requests, no preflight, as before).
  if (!fromApp) return null;
  let u;
  try {
    u = new URL(url);
  } catch (_) {
    return null;
  }
  if (!u.pathname.startsWith('/socket.io/')) return null;
  const dh = u.searchParams.get('dh');
  if (!isTokenHandle(dh)) return null;
  const token = vault.resolve(dh, file);
  if (!token) return null;
  headers.Authorization = `Bearer ${token}`;
  return { requestHeaders: headers, action: 'add' };
}

/**
 * May main switch a session back to raw tokens after the page reported that the server got
 * a handle? Only while the hook has not resolved a single app request for that file in this
 * run: once it has, the hook demonstrably works and a page script must not be able to get
 * the JWT back through this call.
 */
function mayFallBackToRaw({ handleMode, resolvedCount }) {
  return Boolean(handleMode) && !(Number(resolvedCount) > 0);
}

/** userData/token-isolation.json: off for this app version only (the next update retries). */
function isolationOffFor(record, appVersion) {
  return Boolean(record && record.off === true && typeof record.version === 'string' && record.version === String(appVersion || ''));
}

module.exports = {
  HANDLE_RE,
  SESSION_PREFIX,
  ADMIN_PREFIX,
  ADMIN_TOKEN_PREFIX,
  API_HTTP_ORIGINS,
  API_ORIGINS,
  API_URL_PATTERNS,
  RETIRE_GRACE_MS,
  MAX_ALIASES,
  isTokenHandle,
  tokenKind,
  makeHandle,
  requestOrigin,
  isApiOrigin,
  createTokenVault,
  planRequestHeaders,
  mayFallBackToRaw,
  isolationOffFor,
};
