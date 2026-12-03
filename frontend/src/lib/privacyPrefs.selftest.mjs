// node src/lib/privacyPrefs.selftest.mjs
// Ayarlar › Gizlilik: "Yazıyor göstergesi" and "Hata raporlarını gönder" on the client.
// The server enforces both; the client mirror stops SENDING (typing:start, Sentry,
// /api/errors) from the first moment.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const mem = new Map();
globalThis.localStorage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
const { errorReportsEnabled, storePrivacyPrefs, subscribePrivacyPrefs, syncPrivacyPrefs, typingIndicatorEnabled } = await import("./privacyPrefs.js");

assert.equal(typingIndicatorEnabled(), true, "on when unknown");
assert.equal(errorReportsEnabled(), true, "on when unknown");
let pings = 0;
const off = subscribePrivacyPrefs(() => { pings += 1; });
storePrivacyPrefs({ typingIndicator: false });
assert.equal(typingIndicatorEnabled(), false);
assert.equal(errorReportsEnabled(), true, "the other switch is untouched");
assert.equal(pings, 1);
storePrivacyPrefs({ typingIndicator: false });
assert.equal(pings, 1, "no change, no ping");
storePrivacyPrefs({ errorReports: "no" });
assert.equal(errorReportsEnabled(), true, "booleans only");
off();

// Sync after sign-in: the account wins; a not-ready server (before the migration) changes nothing.
await syncPrivacyPrefs(async () => ({ typingIndicator: true, errorReports: false, ready: true }));
assert.equal(typingIndicatorEnabled(), true);
assert.equal(errorReportsEnabled(), false);
await syncPrivacyPrefs(async () => ({ typingIndicator: false, errorReports: true, ready: false }));
assert.equal(errorReportsEnabled(), false, "ready:false is ignored");
assert.equal(await syncPrivacyPrefs(async () => { throw new Error("offline"); }), null, "never throws");

// Wiring.
const rd = (f) => readFileSync(new URL(f, import.meta.url), "utf8");
const app = rd("../App.jsx");
for (const ctx of ["dm", "server", "group"]) {
  assert.match(app, new RegExp(`if \\(!typingIndicatorEnabled\\(\\)\\) return;[^\\n]*\\n\\s*socketRef\\.current\\?\\.emit\\("typing:start", \\{ context: "${ctx}"`), `typing:start (${ctx}) is not sent when off`);
}
assert.ok(!/typingIndicatorEnabled\(\)\) return;[^\n]*\n\s*socketRef\.current\?\.emit\("typing:stop"/.test(app), "typing:stop always goes (clears a started indicator)");
const sentry = rd("./sentry.js");
assert.match(sentry, /beforeSend: \(event\) => \(errorReportsEnabled\(\) \? scrubEvent\(event\) : null\)/, "Sentry drops events when off");
for (const fn of ["reportMainProcessError", "reportReactError", "reportDiagnostic", "onEarlyError", "onEarlyRejection"]) {
  assert.match(sentry, new RegExp(`function ${fn}\\([^)]*\\) \\{\\s*(?:if \\(!isErrorReportingEnabled\\(\\) \\|\\| )?!?errorReportsEnabled\\(\\)|function ${fn}\\([^)]*\\) \\{\\s*if \\(!errorReportsEnabled\\(\\)\\)`), `${fn} checks the switch`);
}
const handler = rd("../utils/errorHandler.js");
assert.match(handler, /export async function captureError\(error, context = \{\}\) \{\s*\/\/[^\n]*\n\s*if \(!errorReportsEnabled\(\)\) return;/, "/api/errors (captureError) checks the switch");
assert.match(handler, /export function reportHandled\([^)]*\) \{\s*if \(!errorReportsEnabled\(\)\) return;/, "reportHandled (desktop shell errors) checks the switch");
const boundary = rd("../components/ErrorBoundary.jsx");
assert.match(boundary, /logErrorToBackend = async \(error, errorInfo\) => \{[\s\S]{0,200}if \(!errorReportsEnabled\(\)\) return;/, "ErrorBoundary report checks the switch");
assert.match(rd("../components/chat/ChatSheetsHost.jsx"), /void syncPrivacyPrefs\(\);/, "mirror synced after sign-in");
// lib/sentry.js is in the first-paint entry: privacyPrefs must stay dependency-free.
assert.ok(!/^import /m.test(rd("./privacyPrefs.js")), "privacyPrefs.js has no static imports");
console.log("privacyPrefs selftest ok");
