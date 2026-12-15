"use strict";

/**
 * POST /api/node/register `lastExit` (Descall Node: why the PC's backend crashed) over the fake
 * db, the real node event path (cluster ring + node_events) and real HTTP:
 *  - a valid report is one `pc_exit` event with { nodeId, kind, code, hint, exitAt }
 *  - kind from the closed list, code an integer (or null), hint a string <= 200 characters
 *    without control characters (secret shapes masked once more); anything else is ignored
 *    and the register still answers ok
 *  - at most one pc_exit per node per minute; another node is not held back
 *  - a register without lastExit writes no event
 */

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";
delete process.env.REDIS_URL;

const http = require("http");
const { createFakeSupabase } = require("./fakeSupabase.cjs");

const fake = createFakeSupabase({ node_keys: [], node_settings: [], node_events: [] });
const supabasePath = require.resolve("../db/supabase");
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: fake };

const ring = [];
const fakeCluster = {
  nodeId: "render",
  role: "primary",
  publicUrl: "https://des-call.onrender.com",
  enabled: () => true,
  async getNodes() {
    return [];
  },
  async getCfg() {
    return { ramMb: 3072 };
  },
  async pushEvent(kind, detail) {
    ring.unshift({ at: new Date().toISOString(), kind, detail });
  },
  async getEvents(limit) {
    return ring.slice(0, limit);
  },
};
const clusterPath = require.resolve("../lib/cluster");
require.cache[clusterPath] = { id: clusterPath, filename: clusterPath, loaded: true, exports: fakeCluster };

const express = require("express");
const { createNodeRoutes, cleanLastExit, EXIT_KINDS } = require("../routes/node");

function assert(cond, msg) {
  if (!cond) throw new Error("FAIL: " + msg);
}

const KEY = "dsk_node_TESTKEYvalue0123456789abcdefghij";
const keys = { verify: async (secret) => (secret === KEY ? { ok: true, keyId: "nk_1" } : null) };
const router = { decide: async () => ({}), recordRegistration: () => false };
const runtime = { isDraining: () => false, notifyDrained() {}, acceptsConnections: () => true };

let clock = Date.parse("2026-12-15T12:00:00.000Z");

async function main() {
  // The app and the primary agree on the kinds (desktop/crates/descall-node/src/exit.rs KINDS).
  const rust = require("fs").readFileSync(require("path").join(__dirname, "../../../desktop/crates/descall-node/src/exit.rs"), "utf8");
  const appKinds = JSON.parse(/pub const KINDS: &\[&str\] = &(\[[^\]]*\]);/.exec(rust)[1]);
  assert(JSON.stringify([...appKinds].sort()) === JSON.stringify([...EXIT_KINDS].sort()), `kinds differ: ${appKinds} vs ${[...EXIT_KINDS]}`);

  // Pure cleaning first.
  const now = clock;
  assert(cleanLastExit(null, now) === null && cleanLastExit("x", now) === null && cleanLastExit([], now) === null, "not an object");
  assert(cleanLastExit({ kind: "boom", code: 1 }, now) === null, "kind from the closed list only");
  assert(cleanLastExit({ kind: "crash", code: 1.5 }, now) === null, "code must be an integer");
  assert(cleanLastExit({ kind: "crash", code: "1" }, now) === null, "code must be a number");
  assert(cleanLastExit({ kind: "crash", code: 1, hint: { a: 1 } }, now) === null, "hint must be a string");
  const c = cleanLastExit({ at: now - 60_000, code: -1073741801, kind: "oom", hint: "a\u0000b\u001b[31mc\n\u2028d " + "x".repeat(400) }, now);
  assert(c && c.kind === "oom" && c.code === -1073741801, `cleaned: ${JSON.stringify(c)}`);
  assert(c.hint.length === 200 && !/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/.test(c.hint) && c.hint.startsWith("a b [31mc d"), `hint: ${c.hint.slice(0, 20)}`);
  assert(c.at === new Date(now - 60_000).toISOString(), "the PC time is kept when sane");
  assert(cleanLastExit({ at: now + 3_600_000, kind: "crash" }, now).at === new Date(now).toISOString(), "a time in the future becomes the server time");
  assert(cleanLastExit({ kind: "timeout" }, now).code === null && cleanLastExit({ kind: "timeout" }, now).hint === "", "code and hint are optional");
  const masked = cleanLastExit({ kind: "crash", hint: "connect rediss://default:p4ssw0rd-long@host:6379 dsk_node_AbCdEfGhIjKlMnOp eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2ln" }, now);
  assert(!/p4ssw0rd|AbCdEfGh|eyJhbGci/.test(masked.hint), `masked: ${masked.hint}`);

  const routes = createNodeRoutes({ cluster: fakeCluster, router, runtime, nodeKeys: keys, env: { NODE_ENV: "test" }, now: () => clock });
  const app = express();
  app.use(express.json());
  app.use("/api/node", routes);
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const register = async (body, key = KEY) => {
    const res = await fetch(`${base}/api/node/register`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` }, body: JSON.stringify({ id: "pc-a1b2c3", url: "https://pc.descall.com", version: "1.0.0", memoryMb: 3072, cores: 4, ...body }) });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  };
  const exits = () => (fake._tables.node_events?.rows || []).filter((e) => e.kind === "pc_exit");
  const settle = () => new Promise((r) => setTimeout(r, 20));
  try {
    let r = await register({});
    assert(r.status === 200 && r.body.ok === true, `plain beat: ${r.status}`);
    await settle();
    assert(exits().length === 0, "no lastExit, no event");

    const report = { at: clock - 5_000, code: 134, kind: "oom", hint: "FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory" };
    r = await register({ lastExit: report });
    assert(r.status === 200 && r.body.ok === true, "beat with a crash report");
    await settle();
    let rows = exits();
    assert(rows.length === 1, `one durable event: ${rows.length}`);
    const d = rows[0].detail;
    assert(rows[0].node_id === "pc-a1b2c3" && d.kind === "oom" && d.code === 134 && d.hint === report.hint && d.exitAt === new Date(report.at).toISOString(), `detail: ${JSON.stringify(rows[0])}`);
    assert(ring.some((e) => e.kind === "pc_exit" && e.detail.nodeId === "pc-a1b2c3"), "also in the cluster ring");

    // Throttle: one a minute per node.
    clock += 30_000;
    r = await register({ lastExit: { ...report, kind: "crash", code: 1 } });
    await settle();
    assert(r.status === 200 && exits().length === 1, "a second report within a minute is dropped");
    clock += 31_000;
    r = await register({ lastExit: { ...report, kind: "port", code: 1, hint: "Error: listen EADDRINUSE: address already in use 127.0.0.1:3210" } });
    await settle();
    rows = exits();
    assert(rows.length === 2 && rows.some((e) => e.detail.kind === "port"), "after a minute the next one is kept");

    // Bad shapes: ignored, the beat still works.
    clock += 120_000;
    for (const bad of [{ kind: "nope" }, { kind: "crash", code: "x" }, "oom", 5, { kind: "crash", hint: ["a"] }]) {
      r = await register({ lastExit: bad });
      assert(r.status === 200 && r.body.ok === true, `bad lastExit still registers: ${JSON.stringify(bad)}`);
    }
    await settle();
    assert(exits().length === 2, "nothing recorded for a bad report");

    // A wrong key never records anything.
    r = await register({ lastExit: report }, "dsk_node_wrongKEYvalue0123456789abcdefgh");
    assert(r.status === 401, `wrong key: ${r.status}`);
    await settle();
    assert(exits().length === 2, "refused beat records nothing");
    console.log("nodeLastExit.integration: ok");
  } finally {
    server.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
