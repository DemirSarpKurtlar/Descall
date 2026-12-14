// Run: node src/lib/adminStepUp.selftest.mjs
// Admin step-up on the client (3.2.0): prompt once on STEP_UP_REQUIRED, retry
// with the token, reuse it for 15 min, gate on ADMIN_2FA_REQUIRED.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

globalThis.window = new EventTarget();
globalThis.CustomEvent = class extends Event { constructor(type, init) { super(type); this.detail = init?.detail; } };
const m = await import("./adminStepUp.js");

// No host listening → the prompt rejects at once (never hangs a request).
await assert.rejects(m.requestStepUp(), (e) => e.code === "STEP_UP_REQUIRED");

// Host answers with a code → token stored → request retried with the header.
let prompts = 0;
window.addEventListener(m.STEP_UP_EVENT, (e) => {
  e.detail.handled = true;
  prompts += 1;
  queueMicrotask(() => { m.setStepUpToken("tok-1", 900); e.detail.resolve("tok-1"); });
});
const seen = [];
const send = async (headers) => {
  seen.push(headers["X-Admin-Step-Up"] || null);
  if (!headers["X-Admin-Step-Up"]) throw Object.assign(new Error("need code"), { code: "STEP_UP_REQUIRED" });
  return "done";
};
assert.equal(await m.runWithStepUp(send), "done");
assert.deepEqual(seen, [null, "tok-1"]);
assert.equal(prompts, 1);
// Token reused (no new prompt) until it expires.
assert.equal(await m.runWithStepUp(send), "done");
assert.equal(prompts, 1);
assert.deepEqual(m.stepUpHeaders(Date.now() + 15 * 60 * 1000), {}, "expires (renewed a minute early)");

// Parallel requests share one prompt.
m.clearStepUpToken();
const [a, b] = await Promise.all([m.runWithStepUp(send), m.runWithStepUp(send)]);
assert.equal(a, "done"); assert.equal(b, "done");
assert.equal(prompts, 2);

// ADMIN_2FA_REQUIRED → gate event, error rethrown.
let gate = 0;
window.addEventListener(m.ADMIN_2FA_EVENT, () => { gate += 1; });
await assert.rejects(m.runWithStepUp(async () => { throw Object.assign(new Error("x"), { code: "ADMIN_2FA_REQUIRED" }); }));
assert.equal(gate, 1);

// Paths.
assert.equal(m.isAdminApiPath("/api/admin/shop/gift"), true);
assert.equal(m.isAdminApiPath("/admin/overview"), true);
assert.equal(m.isAdminApiPath("/api/auth/2fa/status"), false);

// Wiring: every admin request path goes through it.
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
assert.match(read("../api/adminHttp.js"), /return runWithStepUp\(\(extra\) => adminFetchOnce\(/);
assert.match(read("../api/authedHttp.js"), /if \(isAdminApiPath\(path\)\) return runWithStepUp/);
assert.doesNotMatch(read("../components/admin/AdminPanel.jsx"), /await fetch\(`\$\{(?:API_BASE_URL|apiBase\(\))\}\/api\/admin/);
assert.match(read("../components/admin/AdminPanel.jsx"), /<AdminStepUpHost \/>/);
assert.match(read("../components/admin/AdminPanel.jsx"), /admin2faRequired \? \(\s*<Admin2faGate/);

// Desktop admin window (Tauri, Dec 2026): renewable token kept alive in memory until the
// window closes; elsewhere nothing changes.
{
  m.configureWindowSession(null);
  m.clearStepUpToken();
  assert.deepEqual(m.stepUpRequestExtra(), {}, "plain clients send nothing extra");
  const realSet = globalThis.setTimeout;
  const realClear = globalThis.clearTimeout;
  const timers = [];
  globalThis.setTimeout = (fn, ms) => { const t = { fn, ms, live: true }; timers.push(t); return t; };
  globalThis.clearTimeout = (t) => { if (t) t.live = false; };
  const fire = async () => { const t = timers.filter((x) => x.live).pop(); assert.ok(t, "a renewal is scheduled"); t.live = false; await t.fn(); };
  try {
    const calls = [];
    let answer = (h) => ({ token: `w-${calls.length}`, expiresInSec: 900, renewable: true });
    m.configureWindowSession({ renew: async (headers) => { calls.push(headers["X-Admin-Step-Up"]); const a = answer(headers); if (a instanceof Error) throw a; return a; } });
    assert.deepEqual(m.stepUpRequestExtra(), { window: "admin" });
    // A non-renewable token schedules nothing.
    m.setStepUpToken("plain", 900);
    assert.equal(timers.filter((x) => x.live).length, 0);
    // A renewable one renews 3 minutes before it runs out, and again after each renewal.
    m.setStepUpToken("w-0", 900, Date.now(), { renewable: true });
    assert.equal(timers.filter((x) => x.live).at(-1).ms, (900 - 180) * 1000);
    await fire();
    assert.deepEqual(calls, ["w-0"]);
    assert.deepEqual(m.stepUpHeaders(), { "X-Admin-Step-Up": "w-1" });
    await fire();
    assert.deepEqual(calls, ["w-0", "w-1"]);
    assert.deepEqual(m.stepUpHeaders(), { "X-Admin-Step-Up": "w-2" });
    // Network error: retried in 30 s, token kept.
    answer = () => Object.assign(new Error("offline"), { status: 0 });
    await fire();
    assert.deepEqual(m.stepUpHeaders(), { "X-Admin-Step-Up": "w-2" });
    assert.equal(timers.filter((x) => x.live).at(-1).ms, 30_000);
    // Refused (12 h over / other session): token dropped, next change asks for the code.
    answer = () => Object.assign(new Error("need code"), { code: "STEP_UP_REQUIRED", status: 403 });
    await fire();
    assert.deepEqual(m.stepUpHeaders(), {});
    assert.equal(timers.filter((x) => x.live).length, 0);
    // Window closes: session off, a pending renewal is cancelled.
    answer = (h) => ({ token: "w-x", expiresInSec: 900, renewable: true });
    m.setStepUpToken("w-9", 900, Date.now(), { renewable: true });
    m.configureWindowSession(null);
    assert.equal(timers.filter((x) => x.live).length, 0);
    assert.deepEqual(m.stepUpRequestExtra(), {});
  } finally {
    globalThis.setTimeout = realSet;
    globalThis.clearTimeout = realClear;
    m.clearStepUpToken();
  }
  assert.match(read("../components/admin/AdminPanelPage.jsx"), /if \(!isTauriShell\(\)\) return undefined;\s*configureWindowSession\(\{ renew: adminStepUpRenew \}\);/);
  assert.match(read("../components/admin/AdminStepUpHost.jsx"), /renewable: res\.renewable === true/);
  assert.match(read("../api/adminHttp.js"), /JSON\.stringify\(\{ code, \.\.\.stepUpRequestExtra\(\) \}\)/);
}
console.log("adminStepUp.selftest ok");
