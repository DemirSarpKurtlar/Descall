/**
 * The Tauri desktop app reaches admin > Error logs: its page errors and its shell's crash
 * summaries. Prod error_logs had no row from https://tauri.localhost and none with source
 * desktop-main, ever. This pins the whole path: the URL the page posts to inside Tauri, the
 * Tauri CSP and backend CORS that must let it through, the reporter starting at once in the
 * desktop app, the shell's own reports (desktop/app/src-tauri/src/errors.rs) not being posted
 * twice, and the backend filing all of it under the Windows app.
 * Run: node src/utils/errorHandler.tauri.selftest.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..", "..");
const require = createRequire(import.meta.url);
const RENDER = "https://des-call.onrender.com/api/errors";
const WV2 = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Safari/537.36 Edg/142.0.0.0";

// ---- a Tauri main window as the page sees it --------------------------------------------------
const store = new Map();
const storage = {
  getItem: (k) => (store.has(k) ? store.get(k) : null),
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: (k) => store.delete(k),
};
const listeners = {};
const mainErrorSubs = [];
globalThis.window = {
  location: { href: "https://tauri.localhost/direct", hostname: "tauri.localhost", origin: "https://tauri.localhost", search: "" },
  __TAURI_INTERNALS__: { metadata: { currentWebview: { label: "main" } } },
  electronAPI: {
    isElectron: true,
    isTauri: true,
    appVersion: "4.2.3",
    onMainError: (cb) => {
      mainErrorSubs.push(cb);
      return () => {};
    },
  },
  screen: { width: 1920, height: 1080 },
  innerWidth: 1280,
  innerHeight: 800,
  localStorage: storage,
  addEventListener: (type, fn) => {
    (listeners[type] ||= []).push(fn);
  },
  setTimeout,
};
globalThis.document = { referrer: "" };
globalThis.localStorage = storage;
Object.defineProperty(globalThis, "navigator", { value: { userAgent: WV2, platform: "Win32", language: "tr-TR" }, configurable: true });
const sent = [];
globalThis.fetch = async (url, init) => {
  sent.push({ url, init, body: JSON.parse(init.body) });
  return { ok: true, status: 200 };
};
const quiet = { log: console.log, error: console.error, warn: console.warn };
console.error = () => {};
console.warn = () => {};
const settle = () => new Promise((r) => setTimeout(r, 20));

const { clientErrorReportUrl } = await import("../config/api.js");
const { reportingDelayMs, WEB_REPORTING_DELAY_MS } = await import("../lib/lateBoot.js");
const { installGlobalErrorReporting } = await import("./errorHandler.js");

// 1. Inside Tauri the reports go to the Render API (not the page origin, not a dead host).
assert.equal(clientErrorReportUrl(), RENDER, "live Tauri page");
assert.equal(clientErrorReportUrl({ hostname: "tauri.localhost", userAgent: WV2 }), "https://des-call.onrender.com/api/errors");

// 2. The Tauri CSP lets the page reach that origin, and backend CORS answers its origin.
const conf = JSON.parse(readFileSync(join(repo, "desktop/app/src-tauri/tauri.conf.json"), "utf8"));
const connect = String(conf.app.security.csp["connect-src"]).split(/\s+/);
assert.ok(connect.includes(new URL(RENDER).origin), "connect-src allows the error endpoint");
const cors = require("../../backend/lib/corsOrigins.js");
assert.equal(cors.isAllowedOrigin("https://tauri.localhost"), true, "backend CORS: the Tauri origin");

// 3. The desktop apps report from the first moment (the web waits 3 s for its first paint).
assert.equal(reportingDelayMs(window), 0);
assert.equal(reportingDelayMs({}), WEB_REPORTING_DELAY_MS);
assert.equal(reportingDelayMs({ electronAPI: { isElectron: true } }), 0, "Electron too");

installGlobalErrorReporting();
assert.equal(mainErrorSubs.length, 1, "subscribed to the shell's errors");

// 4. A renderer error in the Tauri app reaches Error logs with the app's URL.
for (const fn of listeners.error || []) fn({ error: new TypeError("Cannot read properties of undefined (reading 'peer')"), message: "x", filename: "https://tauri.localhost/assets/index.js" });
await settle();
assert.equal(sent.length, 1, "renderer error posted");
assert.equal(sent[0].url, RENDER);
assert.equal(sent[0].init.method, "POST");
assert.match(sent[0].body.message, /Cannot read properties of undefined/);
assert.equal(sent[0].body.url, "https://tauri.localhost/direct");
assert.equal(sent[0].body.appVersion, "4.2.3");

// 5. A shell summary the shell did not post itself (Electron, older shells) goes from here...
mainErrorSubs[0]({ kind: "render-process-gone", name: "crashed", message: "WebView2 process failed (kind 1)", stack: "" });
await settle();
assert.equal(sent.length, 2);
assert.equal(sent[1].body.source, "desktop-main");
assert.equal(sent[1].body.message, "[desktop-main] render-process-gone: crashed: WebView2 process failed (kind 1)");
// ...and one the Tauri shell already posted (errors.rs marks it reported) is not sent twice.
mainErrorSubs[0]({ kind: "panic", name: "RustPanic", message: "boom", stack: "", reported: true });
await settle();
assert.equal(sent.length, 2, "no duplicate row for a shell-delivered crash");

// 6. The shell posts to the same endpoint, in the shape the route stores.
const errorsRs = readFileSync(join(repo, "desktop/app/src-tauri/src/errors.rs"), "utf8");
assert.ok(errorsRs.includes(`pub const REPORT_ENDPOINT: &str = "${RENDER}";`), "shell endpoint = page endpoint");
const route = readFileSync(join(here, "../../backend/routes/errors.js"), "utf8");
for (const field of ["stack", "componentStack", "url", "userAgent", "timestamp", "severity", "source"]) assert.ok(route.includes(field), field);
assert.ok(route.includes("req.body?.appVersion") && route.includes("req.body?.message"));
assert.ok(!/router\.post\("\/",\s*requireAuth/.test(route), "anonymous reports are accepted (a crash before sign-in)");

// 7. The backend files every row of the Tauri app under the Windows app.
const eg = require("../../backend/lib/errorGroups.js");
assert.equal(eg.platformOf(WV2, "unknown", sent[0].body.url), "windows-app");
assert.equal(eg.platformOf("Descall-Desktop/4.2.3 (Windows; Tauri)", "desktop-main", "https://tauri.localhost/#desktop-main"), "windows-app");

Object.assign(console, quiet);
console.log("errorHandler.tauri.selftest ok");
