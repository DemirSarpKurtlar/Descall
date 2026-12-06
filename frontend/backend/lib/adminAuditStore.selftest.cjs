"use strict";
// Run: node lib/adminAuditStore.selftest.cjs
// Admin audit entries survive restarts (3.1.3): every appendAudit is written to
// admin_audit, secrets never reach the row, a missing table never breaks an action.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const store = require("./adminAuditStore");

function fakeClient({ error = null, rows = [] } = {}) {
  const inserts = [];
  const filters = [];
  const q = {
    select() { return q; },
    eq(k, v) { filters.push(["eq", k, v]); return q; },
    lt(k, v) { filters.push(["lt", k, v]); return q; },
    order() { return q; },
    limit(n) { filters.push(["limit", n]); return Promise.resolve({ data: rows, error }); },
  };
  return {
    inserts,
    filters,
    from(table) {
      assert.equal(table, "admin_audit");
      return { insert(row) { inserts.push(row); return Promise.resolve({ error }); }, ...q };
    },
  };
}

(async () => {
  // Row shape + secret stripping.
  const c = fakeClient();
  store.__setClientForTests(c);
  const ok = await store.persist({
    id: "1700000000000-abc", at: "2026-10-30T19:00:00.000Z",
    actorId: "3f2504e0-4f89-11d3-9a0c-0305e82c3301", actorUsername: "demir",
    action: "ban", target: "spam_bot",
    meta: { reason: "spam", password: "x", token: "y", resetCode: "123456", nested: { a: 1 } },
  });
  assert.equal(ok, true);
  const row = c.inserts[0];
  assert.equal(row.id, "1700000000000-abc");
  assert.equal(row.action, "ban");
  assert.equal(row.actor_id, "3f2504e0-4f89-11d3-9a0c-0305e82c3301");
  assert.deepEqual(row.meta, { reason: "spam", nested: { a: 1 } }, "password/token/code keys dropped");

  // Non-uuid actor id (legacy) is kept as username only.
  assert.equal(store.toRow({ id: "x", actorId: "admin", action: "a" }).actor_id, null);
  // Huge meta is truncated, not rejected.
  const big = store.cleanMeta({ blob: "z".repeat(10_000) });
  assert.equal(big.truncated, true);
  assert.ok(JSON.stringify(big).length < 4100);

  // Missing table: the action still succeeds; writes pause instead of hammering.
  const missing = fakeClient({ error: { code: "42P01", message: 'relation "admin_audit" does not exist' } });
  store.__setClientForTests(missing);
  const origWarn = console.warn; let warns = 0; console.warn = () => { warns += 1; };
  assert.equal(await store.persist({ id: "a", action: "x" }, { now: 1000 }), false);
  assert.equal(await store.persist({ id: "b", action: "x" }, { now: 2000 }), false);
  assert.equal(missing.inserts.length, 1, "paused after the first missing-table error");
  assert.equal(await store.persist({ id: "c", action: "x" }, { now: 1000 + 11 * 60 * 1000 }), false);
  assert.equal(missing.inserts.length, 2, "retries after the pause");
  console.warn = origWarn;
  assert.equal(warns, 1, "warns once");

  // list(): newest first rows mapped back; filters passed; error → null.
  const reader = fakeClient({ rows: [{ id: "r1", at: "2026-10-30T19:00:00Z", actor_id: null, actor_username: "demir", action: "chat_freeze", target: "true", meta: {} }] });
  store.__setClientForTests(reader);
  const rows = await store.list({ limit: 50, action: "chat_freeze" });
  assert.equal(rows[0].action, "chat_freeze");
  assert.equal(rows[0].durable, true);
  assert.deepEqual(reader.filters.find((f) => f[0] === "eq"), ["eq", "action", "chat_freeze"]);
  store.__setClientForTests(fakeClient({ error: { message: "boom" } }));
  assert.equal(await store.list({}), null);

  // İşlem kaydı: request facts go to their columns; before 20261115_audit_console.sql they ride in meta._req.
  const req = { ipMasked: "88.230.x.x", userAgent: "Descall Desktop", requestId: "req_abc123", endpoint: "POST /admin/users/:id/ban", stepUp: true };
  const withCols = fakeClient();
  store.__setClientForTests(withCols);
  await store.persist({ id: "q1", action: "ban", meta: {}, request: req });
  assert.equal(withCols.inserts[0].ip_masked, "88.230.x.x");
  assert.equal(withCols.inserts[0].step_up, true);
  assert.equal(withCols.inserts[0].meta._req, undefined);
  const noCols = {
    inserts: [],
    from() {
      return {
        insert: (row) => {
          noCols.inserts.push(row);
          return Promise.resolve({ error: "ip_masked" in row ? { code: "PGRST204", message: "Could not find the 'ip_masked' column" } : null });
        },
      };
    },
  };
  store.__setClientForTests(noCols);
  assert.equal(await store.persist({ id: "q2", action: "ban", meta: {}, request: req }), true, "retried without the columns");
  assert.deepEqual(noCols.inserts[1].meta._req, { ip: "88.230.x.x", ua: "Descall Desktop", rid: "req_abc123", ep: "POST /admin/users/:id/ban", su: true });
  assert.equal(store.requestColumns(), false);
  assert.equal(store.fromRow({ id: "q2", meta: noCols.inserts[1].meta }).request.requestId, "req_abc123");

  // Hash chain (20261206b_audit_chain.sql): linear per process, verified from the stored rows.
  const { createFakeSupabase } = require("../test/fakeSupabase.cjs");
  const chainDb = createFakeSupabase({ admin_audit: [] });
  store.__setClientForTests(chainDb);
  const writes = [];
  for (let i = 0; i < 6; i += 1) {
    writes.push(store.persist({
      id: `c${i}`, at: new Date(Date.UTC(2026, 11, 5, 10, 0, i)).toISOString(), actorUsername: "demir",
      action: "ban", target: `u${i}`, meta: { b: i, a: { z: 1, y: [2, 1] } }, request: i % 2 ? req : undefined,
    }));
  }
  assert.deepEqual(await Promise.all(writes), [true, true, true, true, true, true], "concurrent writes all land");
  const chainRows = chainDb._tables.admin_audit.rows;
  assert.equal(chainRows[0].prev_hash, null, "first row starts the chain");
  for (let i = 1; i < chainRows.length; i += 1) assert.equal(chainRows[i].prev_hash, chainRows[i - 1].row_hash, "serialized: each row follows the one before");
  for (const r of chainRows) assert.match(r.row_hash, /^[0-9a-f]{64}$/);
  assert.equal(store.chainState(), true);
  // Key order and timestamp format of the read-back row do not change the hash.
  const r0 = chainRows[0];
  const pgShape = { ...r0, at: r0.at.replace("Z", "+00:00"), meta: { b: 0, a: { y: [2, 1], z: 1 } } };
  assert.equal(store.chainHash(r0.prev_hash, pgShape), r0.row_hash);
  assert.notEqual(store.chainHash(r0.prev_hash, { ...pgShape, meta: { b: 0, a: { y: [1, 2], z: 1 } } }), r0.row_hash, "array order matters");
  let v = await store.verifyChain({ limit: 50 });
  assert.equal(v.ready, true);
  assert.equal(v.ok, true);
  assert.equal(v.checked, 6);
  assert.equal(v.chained, 6);
  assert.equal(v.starts, 1);
  // A later process picks up the stored tip instead of starting a new chain.
  const tipBefore = chainRows[5].row_hash;
  const rows0 = chainRows.map((r) => ({ ...r }));
  const resumed = createFakeSupabase({ admin_audit: rows0 });
  store.__setClientForTests(resumed);
  await store.persist({ id: "c6", at: "2026-12-05T10:00:06.000Z", action: "unban", target: "u1", meta: {} });
  assert.equal(resumed._tables.admin_audit.rows[6].prev_hash, tipBefore, "tip loaded from the newest stored row");
  // Tampering: an edited row fails its hash; a removed row leaves its successor without a predecessor.
  const tampered = createFakeSupabase({ admin_audit: resumed._tables.admin_audit.rows.map((r) => ({ ...r })) });
  tampered._tables.admin_audit.rows[2].meta = { b: 99 };
  tampered._tables.admin_audit.rows.splice(4, 1);
  store.__setClientForTests(tampered);
  v = await store.verifyChain({ limit: 50 });
  assert.equal(v.ok, false);
  assert.deepEqual(v.broken.map((b) => [b.id, b.kind]), [["c5", "missing_prev"], ["c2", "hash"]]);
  assert.equal(v.broken[0].position, 2, "position counts from the newest row");
  // Window edge: the oldest row of a short window links outside it through one lookup.
  store.__setClientForTests(resumed);
  v = await store.verifyChain({ limit: 3 });
  assert.equal(v.ok, true, "predecessor outside the window is found");
  // Before the migration: writes go on without the chain, verification says not ready.
  const preChain = createFakeSupabase({ admin_audit: [] }, { missingColumns: { admin_audit: ["prev_hash", "row_hash"] } });
  store.__setClientForTests(preChain);
  assert.equal(await store.persist({ id: "p1", action: "ban", meta: {}, request: req }), true, "retried without the chain columns");
  assert.equal(preChain._tables.admin_audit.rows[0].row_hash, undefined);
  assert.equal(preChain._tables.admin_audit.rows[0].ip_masked, "88.230.x.x", "request columns still written");
  assert.equal(store.chainState(), false);
  assert.equal((await store.verifyChain()).ready, false);
  // Both migrations missing: request facts move to meta._req and the chain is skipped.
  const preBoth = createFakeSupabase({ admin_audit: [] }, { missingColumns: { admin_audit: ["prev_hash", "row_hash", "ip_masked", "user_agent", "request_id", "endpoint", "step_up"] } });
  store.__setClientForTests(preBoth);
  assert.equal(await store.persist({ id: "p2", action: "ban", meta: {}, request: req }), true);
  assert.equal(preBoth._tables.admin_audit.rows[0].meta._req.rid, "req_abc123");
  // Unchained rows newer than the first chained one are counted (written around the chain).
  const mixed = createFakeSupabase({ admin_audit: [...rows0, { id: "x9", at: "2026-12-05T11:00:00.000Z", action: "ban", meta: {} }] });
  store.__setClientForTests(mixed);
  v = await store.verifyChain();
  assert.equal(v.ok, true);
  assert.equal(v.unchainedRecent, 1);
  const chainSql = fs.readFileSync(path.join(__dirname, "../../../supabase/migrations/20261206b_audit_chain.sql"), "utf8");
  assert.match(chainSql, /ADD COLUMN IF NOT EXISTS prev_hash text/);
  assert.match(chainSql, /ADD COLUMN IF NOT EXISTS row_hash text/);

  // Wiring: the single choke point persists; the audit tab and overview read the table.
  const read = (f) => fs.readFileSync(path.join(__dirname, "..", f), "utf8");
  assert.match(read("runtime/sharedState.js"), /require\("\.\.\/lib\/adminAuditStore"\)\.persist\(entry\)/);
  // GET /admin/audit (İşlem kaydı console) reads admin_audit first, memory fills the gap.
  assert.match(read("routes/admin.js"), /require\("\.\/adminAuditConsole"\)/);
  assert.match(read("lib/auditConsoleStore.js"), /from\("admin_audit"\)/);
  assert.match(read("lib/auditConsoleStore.js"), /state\(\)\.auditLog/);
  assert.match(read("routes/adminOverview.js"), /adminAuditStore\.list\(\{ limit: 8 \}\)/);
  const sql = fs.readFileSync(path.join(__dirname, "../../../supabase/migrations/20261030_admin_audit.sql"), "utf8");
  assert.match(sql, /BEFORE UPDATE OR DELETE ON public\.admin_audit/);
  assert.match(sql, /ENABLE ROW LEVEL SECURITY/);
  store.__setClientForTests(null);
  console.log("adminAuditStore.selftest ok");
})().catch((e) => { console.error(e); process.exit(1); });
