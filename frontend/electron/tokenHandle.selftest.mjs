// Session token isolation rules (docs/desktop/token-isolation.md).
// Run from frontend/: node electron/tokenHandle.selftest.mjs
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
import crypto from "node:crypto";

const require = createRequire(import.meta.url);
const H = require("./tokenHandle.cjs");
const { appOrigins } = require("./appTrust.cjs");

const APP = appOrigins({ isDev: false });
const DEV = appOrigins({ isDev: true });
// Fake test token, built from parts so secret scanners do not read it as a real one.
const JWT = ["eyJhbGciOiJIUzI1NiJ9", "eyJzdWIiOiJ1LTEiLCJzaWQiOiJzLTEifQ", "c2lnbmF0dXJlLWJ5dGVz"].join(".");
// Fake test token, built from parts so secret scanners do not read it as a real one.
const JWT2 = ["eyJhbGciOiJIUzI1NiJ9", "eyJzdWIiOiJ1LTIiLCJzaWQiOiJzLTIifQ", "b3RoZXItc2lnbmF0dXJl"].join(".");
const ADMIN_TOKEN = "dsk_admin_0123456789abcdef0123456789abcdef";
const MAIN = "/u/auth-token.bin";
const ACCT = "/u/premium/accounts/a1/auth-token.bin";

// ---- handle shape ------------------------------------------------------------------------
const h1 = H.makeHandle("session", crypto.randomBytes);
const h2 = H.makeHandle("admin", crypto.randomBytes);
assert.match(h1, /^dsh1\.[A-Za-z0-9_-]{43}$/);
assert.match(h2, /^dsh1a\.[A-Za-z0-9_-]{43}$/);
assert.ok(H.isTokenHandle(h1) && H.isTokenHandle(h2));
assert.notEqual(h1, H.makeHandle("session", crypto.randomBytes), "random, never derived from the token");
for (const v of [JWT, ADMIN_TOKEN, "", null, undefined, 42, "dsh1.short", `${h1}x`, `x${h1}`, `dsh2.${"a".repeat(43)}`, `dsh1.${"a".repeat(42)}!`, ` ${h1}`]) {
  assert.equal(H.isTokenHandle(v), false, `${String(v).slice(0, 20)} is not a handle`);
}
assert.equal(H.tokenKind(ADMIN_TOKEN), "admin");
assert.equal(H.tokenKind(JWT), "session");
assert.throws(() => H.makeHandle("session", () => Buffer.alloc(3)), /bad random source/);

// ---- exact origins -------------------------------------------------------------------------
assert.deepEqual([...H.API_ORIGINS].sort(), ["https://des-call.onrender.com", "https://pc.descall.com", "wss://des-call.onrender.com", "wss://pc.descall.com"]);
const yes = [
  "https://des-call.onrender.com/auth/me",
  "https://DES-CALL.onrender.com/api/x?y=1",
  "https://des-call.onrender.com:443/api/x",
  "wss://des-call.onrender.com/socket.io/?EIO=4&transport=websocket",
  "https://pc.descall.com/api/node/assign",
  "wss://pc.descall.com/socket.io/",
];
for (const u of yes) assert.ok(H.isApiOrigin(H.requestOrigin(u)), `${u} is an API origin`);
const no = [
  "http://des-call.onrender.com/auth/me", // plain http never
  "ws://des-call.onrender.com/socket.io/",
  "https://des-call.onrender.com.evil.example/auth/me",
  "https://evil.example/des-call.onrender.com",
  "https://evil.example/?https://des-call.onrender.com",
  "https://x.des-call.onrender.com/auth/me",
  "https://onrender.com/auth/me",
  "https://des-call.onrender.com:8443/auth/me",
  "https://user:pw@des-call.onrender.com/auth/me",
  "https://des-call.onrender.com@evil.example/",
  "https://descall.com/api/x",
  "https://api.descall.com/api/x",
  "wss://rt.descall.com/", // edge hub: handles never go there
  "https://pc.descall.com.evil.example/",
  "descall://app/index.html",
  "file:///C:/x",
  "",
  null,
];
for (const u of no) assert.equal(H.isApiOrigin(H.requestOrigin(u)), false, `${u} is not an API origin`);
assert.deepEqual([...H.API_URL_PATTERNS].sort(), ["https://des-call.onrender.com/*", "https://pc.descall.com/*", "wss://des-call.onrender.com/*", "wss://pc.descall.com/*"]);

// Same origins as the page's config (src/config/api.js PRODUCTION_URL, nodeOrigins.js NODE_ORIGINS).
const apiJs = readFileSync(new URL("../src/config/api.js", import.meta.url), "utf8");
const prod = /const PRODUCTION_URL = "([^"]+)";/.exec(apiJs)?.[1];
const { NODE_ORIGINS, PC_NODE_WS_ORIGIN } = await import("../src/config/nodeOrigins.js");
assert.deepEqual([...H.API_HTTP_ORIGINS].sort(), [prod, ...NODE_ORIGINS].sort(), "API origins = PRODUCTION_URL + NODE_ORIGINS");
assert.ok(H.API_ORIGINS.includes(PC_NODE_WS_ORIGIN));
// The edge hub hosts are never a token destination (subprotocol cannot be rewritten).
const { RT_HOSTS } = await import("../src/lib/edgeRealtime.js");
for (const host of RT_HOSTS) assert.equal(H.isApiOrigin(`wss://${host}`), false, `${host} gets no token`);

// Same handle shape on all three sides.
const page = await import("../src/lib/desktopTokenHandle.js");
const server = require("../backend/lib/desktopTokenHandle.js");
assert.equal(page.TOKEN_HANDLE_RE.source, H.HANDLE_RE.source);
assert.equal(server.HANDLE_RE.source, H.HANDLE_RE.source);
assert.equal(page.ADMIN_HANDLE_PREFIX, H.ADMIN_PREFIX);
assert.equal(page.UNRESOLVED_HANDLE_CODE, server.UNRESOLVED_CODE);

// ---- vault ---------------------------------------------------------------------------------
let clock = 1000;
const vault = H.createTokenVault({ randomBytes: crypto.randomBytes, now: () => clock });
assert.throws(() => H.createTokenVault({}), /randomBytes/);
const a = vault.remember(MAIN, JWT);
assert.ok(H.isTokenHandle(a) && a.startsWith("dsh1."));
assert.equal(vault.remember(MAIN, JWT), a, "same token, same handle");
assert.equal(vault.handleFor(MAIN), a);
assert.equal(vault.resolve(a, MAIN), JWT);
assert.equal(vault.resolve(a, ACCT), null, "a handle never resolves on another account partition");
assert.equal(vault.resolve(a, null), null);
assert.equal(vault.resolve(JWT, MAIN), null, "a raw token is not a handle");
const acct = vault.remember(ACCT, ADMIN_TOKEN);
assert.ok(acct.startsWith("dsh1a."), "admin-token session -> dsh1a.");
assert.equal(vault.resolve(acct, MAIN), null);
assert.equal(vault.resolve(acct, ACCT), ADMIN_TOKEN);
// Signed in again without a sign-out (username change mints a new JWT): new handle, the old
// one follows the current token (a socket that captured it still reconnects).
const b = vault.remember(MAIN, JWT2);
assert.notEqual(b, a, "a new token gets a new handle");
assert.equal(vault.resolve(b, MAIN), JWT2);
assert.equal(vault.resolve(a, MAIN), JWT2, "earlier handle of the file = its current token");
// Sign-out: both handles keep the old token for the grace only.
assert.equal(vault.forget(MAIN), true);
assert.equal(vault.forget(MAIN), false);
assert.equal(vault.handleFor(MAIN), null);
assert.equal(vault.resolve(b, MAIN), JWT2, "logout keepalive still signed during the grace");
assert.equal(vault.resolve(b, ACCT), null);
clock += H.RETIRE_GRACE_MS + 1;
assert.equal(vault.resolve(b, MAIN), null, "after the grace a signed-out handle is dead");
assert.equal(vault.resolve(a, MAIN), null);
// Signing in after the sign-out never revives the old handles.
const c = vault.remember(MAIN, JWT);
assert.notEqual(c, a);
assert.equal(vault.resolve(a, MAIN), null);
assert.equal(vault.resolve(c, MAIN), JWT);
// Alias list is bounded.
for (let i = 0; i < 40; i += 1) vault.remember(MAIN, `${JWT}${i}`);
assert.ok(vault._sizes().owner <= 1 + H.MAX_ALIASES + 2, "aliases are bounded");

// ---- header plans ----------------------------------------------------------------------------
clock = 50_000;
const v2 = H.createTokenVault({ randomBytes: crypto.randomBytes, now: () => clock });
const hm = v2.remember(MAIN, JWT);
const ha = v2.remember(ACCT, JWT2);
const plan = (o) => H.planRequestHeaders({ vault: v2, appOrigins: APP, file: MAIN, initiatorOrigin: "descall://app", ...o });
const bearer = (h) => ({ Authorization: `Bearer ${h}`, Accept: "application/json" });

// Replace on an API origin, from the app.
let p = plan({ url: "https://des-call.onrender.com/auth/me", requestHeaders: bearer(hm) });
assert.equal(p.action, "replace");
assert.equal(p.requestHeaders.Authorization, `Bearer ${JWT}`);
assert.equal(p.requestHeaders.Accept, "application/json", "other headers kept");
p = plan({ url: "https://pc.descall.com/api/x", requestHeaders: { authorization: `bearer ${hm}` } });
assert.equal(p.requestHeaders.authorization, `Bearer ${JWT}`, "header name and scheme case-insensitive");
// Dev run: the Vite page is an app origin too, a packaged build never.
assert.equal(H.planRequestHeaders({ vault: v2, appOrigins: DEV, file: MAIN, initiatorOrigin: "http://localhost:5173", url: "https://des-call.onrender.com/x", requestHeaders: bearer(hm) }).action, "replace");
assert.equal(plan({ initiatorOrigin: "http://localhost:5173", url: "https://des-call.onrender.com/x", requestHeaders: bearer(hm) }).action, "strip");

// Never to a third party, whatever the header holds.
for (const url of no) assert.equal(plan({ url, requestHeaders: bearer(hm) }), null, `${url}: untouched`);
// Raw tokens (raw mode, main's own net.fetch) and other schemes are left alone.
assert.equal(plan({ url: "https://des-call.onrender.com/x", requestHeaders: bearer(JWT) }), null);
assert.equal(plan({ url: "https://des-call.onrender.com/x", initiatorOrigin: undefined, requestHeaders: bearer(JWT) }), null);
assert.equal(plan({ url: "https://des-call.onrender.com/x", requestHeaders: { Authorization: `Basic ${hm}` } }), null);
assert.equal(plan({ url: "https://des-call.onrender.com/x", requestHeaders: {} }), null);

// Not from the app (foreign frame, data: page, main's own request): the handle is removed.
for (const initiatorOrigin of ["https://evil.example", "null", "descall://app.evil", "descall://evil", "", undefined, "https://des-call.onrender.com"]) {
  p = plan({ url: "https://des-call.onrender.com/x", initiatorOrigin, requestHeaders: bearer(hm) });
  assert.equal(p.action, "strip", `initiator ${initiatorOrigin}: stripped`);
  assert.equal(p.requestHeaders.Authorization, undefined);
}
// Unknown handles and another partition's handle are removed, never forwarded.
p = plan({ url: "https://des-call.onrender.com/x", requestHeaders: bearer(H.makeHandle("session", crypto.randomBytes)) });
assert.equal(p.action, "strip");
p = plan({ url: "https://des-call.onrender.com/x", requestHeaders: bearer(ha) });
assert.equal(p.action, "strip", "account partition handle on the main session");
p = plan({ url: "https://des-call.onrender.com/x", file: ACCT, requestHeaders: bearer(ha) });
assert.equal(p.requestHeaders.Authorization, `Bearer ${JWT2}`, "the partition resolves its own");
p = plan({ url: "https://des-call.onrender.com/x", file: null, requestHeaders: bearer(hm) });
assert.equal(p.action, "strip", "a session without a token file resolves nothing");

// Socket.IO: dh=<handle> on the handshake (WebSocket upgrade and polling), header added.
const sock = (h, path = "/socket.io/") => `wss://des-call.onrender.com${path}?EIO=4&transport=websocket&dh=${encodeURIComponent(h)}`;
p = plan({ url: sock(hm), requestHeaders: { Origin: "descall://app" } });
assert.equal(p.action, "add");
assert.equal(p.requestHeaders.Authorization, `Bearer ${JWT}`);
assert.equal(p.requestHeaders.Origin, "descall://app");
p = plan({ url: `https://pc.descall.com/socket.io/?EIO=4&transport=polling&t=x&dh=${hm}`, requestHeaders: {} });
assert.equal(p.action, "add", "polling requests get the header too (no preflight added)");
assert.equal(plan({ url: sock(hm), initiatorOrigin: "https://evil.example", requestHeaders: {} }), null, "foreign page: no header added");
assert.equal(plan({ url: sock(hm), initiatorOrigin: undefined, requestHeaders: {} }), null);
assert.equal(plan({ url: sock(ha), requestHeaders: {} }), null, "other partition's handle: nothing added");
assert.equal(plan({ url: sock(H.makeHandle("session", crypto.randomBytes)), requestHeaders: {} }), null);
assert.equal(plan({ url: sock(hm, "/api/x"), requestHeaders: {} }), null, "only Socket.IO handshakes");
assert.equal(plan({ url: sock(hm, "/socket.iox/"), requestHeaders: {} }), null);
assert.equal(plan({ url: "wss://des-call.onrender.com/socket.io/?EIO=4", requestHeaders: {} }), null, "no dh, nothing added");
assert.equal(plan({ url: `wss://rt.descall.com/?dh=${hm}`, requestHeaders: {} }), null, "edge hub: never");
assert.equal(plan({ url: `wss://evil.example/socket.io/?dh=${hm}`, requestHeaders: {} }), null);
// The world namespace rides the same handshake path.
assert.equal(plan({ url: `wss://des-call.onrender.com/socket.io/?EIO=4&transport=websocket&dh=${hm}`, requestHeaders: {} }).action, "add");

// After sign-out: the grace, then stripped.
v2.forget(MAIN);
assert.equal(plan({ url: "https://des-call.onrender.com/auth/logout", requestHeaders: bearer(hm) }).requestHeaders.Authorization, `Bearer ${JWT}`);
clock += H.RETIRE_GRACE_MS + 1;
p = plan({ url: "https://des-call.onrender.com/auth/me", requestHeaders: bearer(hm) });
assert.equal(p.action, "strip");
assert.equal(plan({ url: sock(hm), requestHeaders: {} }), null);

// ---- fallback rules --------------------------------------------------------------------------
assert.equal(H.mayFallBackToRaw({ handleMode: true, resolvedCount: 0 }), true);
assert.equal(H.mayFallBackToRaw({ handleMode: true, resolvedCount: 1 }), false, "once the hook worked, no way back to the JWT");
assert.equal(H.mayFallBackToRaw({ handleMode: false, resolvedCount: 0 }), false);
assert.equal(H.isolationOffFor({ off: true, version: "4.4.9" }, "4.4.9"), true);
assert.equal(H.isolationOffFor({ off: true, version: "4.4.9" }, "4.4.10"), false, "the next update tries again");
assert.equal(H.isolationOffFor({ off: "true", version: "4.4.9" }, "4.4.9"), false);
assert.equal(H.isolationOffFor(null, "4.4.9"), false);

// ---- wiring --------------------------------------------------------------------------------
const broker = readFileSync(new URL("./tokenBroker.cjs", import.meta.url), "utf8");
assert.match(broker, /onBeforeSendHeaders\(\{ urls: \[\.\.\.API_URL_PATTERNS\] \}/, "the hook filter lists the API origins only");
const premiumIndex = readFileSync(new URL("./premium/index.cjs", import.meta.url), "utf8");
assert.match(premiumIndex, /!isTokenHandle\(payload\.token\)/, "Descall+ never uses a handle as its fallback token");
const socketJs = readFileSync(new URL("../src/socket.js", import.meta.url), "utf8");
assert.match(socketJs, /options\.edgeUrl && !isTokenHandle\(token\)/, "handle sessions skip the edge hub");
assert.match(socketJs, /\.\.\.socketHandleOptions\(token\)/);
const worldJs = readFileSync(new URL("../src/world3d/net/worldSocket.js", import.meta.url), "utf8");
assert.match(worldJs, /\.\.\.socketHandleOptions\(token\)/);
for (const f of ["./preload.cjs", "./adminPreload.cjs"]) {
  const src = readFileSync(new URL(f, import.meta.url), "utf8");
  assert.match(src, /reportUnresolved: \(\) => ipcRenderer\.sendSync\('secure-token:report-unresolved'\)/, `${f} exposes reportUnresolved`);
}

console.log("tokenHandle.selftest: ok");
