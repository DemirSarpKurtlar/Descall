// Owner report 17 Dec 2026: Yönetici Paneli stuck on yesterday's numbers with "Bağlantı gecikti"
// and only Genel Bakış in the menu, and the sign-in card said "Descall'a ulaşılamıyor" while
// Render answered. Every REST path must leave a PC node that does not serve, not only http.js.
// Run: node src/lib/nodeFailover.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const PC = "https://pc.descall.com";

// The singleton routing, assigned to the PC by a fake boot answer.
globalThis.fetch = async () => ({ ok: true, status: 200, json: async () => ({ nodeId: "pc-test", url: PC, socketUrl: PC, ttlSec: 600 }) });
const nr = await import("./nodeRouting.js");
await nr.initNodeRouting();
const primary = nr.primaryApiBase();
assert.equal(nr.apiBase(), PC, "boot put this tab on the PC");

// 1. Which answers mean "the node is not serving".
for (const s of [408, 502, 503, 504, 520, 522, 524, 530]) assert.equal(nr.isNodeDownStatus(s), true, `${s} = node down`);
for (const s of [200, 400, 401, 403, 404, 409, 429, 500]) assert.equal(nr.isNodeDownStatus(s), false, `${s} is the server's own answer`);

// 2. A 200 keeps the PC, a Cloudflare 530 moves REST to Render.
nr.failoverOnNodeDownResponse({ status: 200 });
assert.equal(nr.apiBase(), PC);
const res = { status: 530 };
assert.equal(nr.failoverOnNodeDownResponse(res), res, "the answer is passed through");
assert.equal(nr.apiBase(), primary, "530 from the PC -> Render");

// 3. Every REST helper reads the base per try and fails over (source checks).
const src = (p) => readFileSync(join(here, p), "utf8");
const admin = src("../api/adminHttp.js");
assert.match(admin, /fetch\(`\$\{primaryApiBase\(\)\}\/admin\$\{path\}`/, "admin calls always go to Render");
assert.doesNotMatch(admin, /\bapiBase\(\)/, "never the routed (PC) base");
for (const f of ["../api/http.js", "../api/authedHttp.js", "../api/adaptiveSignup.js"]) {
  assert.match(src(f), /failoverOnNodeDownResponse/, `${f} fails over on a node-down status`);
}
const app = src("../App.jsx");
const pre = app.slice(app.indexOf("const verifyBackendEndpoint"), app.indexOf("const emitDmActive"));
assert.match(pre, /fallbackToPrimaryNode\("health"\)/, "sign-in pre-check falls back to Render");
assert.match(pre, /await probe\(\);\s*\}\s*catch[\s\S]*await probe\(\)/, "and asks once more there");

console.log("nodeFailover.selftest: ok");
