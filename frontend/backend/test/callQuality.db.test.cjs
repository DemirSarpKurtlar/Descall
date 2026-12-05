"use strict";

/**
 * Ses kalitesi against a real Postgres: 20261206d_call_quality.sql applies twice cleanly,
 * call_quality_add ADDS counters and token maps (two nodes flushing the same hour), skips
 * bad rows, and the stored rows read back into the same report as the in-memory counters.
 * Service role only. Skips without SPECIAL_BADGES_TEST_PG_URL / PROMO_TEST_PG_URL; the
 * "Special badges (Postgres)" CI job sets it.
 */

const assert = require("assert");
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const BASE = process.env.SPECIAL_BADGES_TEST_PG_URL || process.env.PROMO_TEST_PG_URL || "";
if (!BASE || spawnSync("psql", ["--version"]).status !== 0) {
  console.log("callQuality.db.test.cjs: skipped (set SPECIAL_BADGES_TEST_PG_URL to a throwaway Postgres)");
  process.exit(0);
}

const model = require("../lib/callQuality/model");

const MIGRATION = path.join(__dirname, "../../../supabase/migrations/20261206d_call_quality.sql");
const withDb = (url, db) => url.replace(/\/[^/?]*(\?|$)/, `/${db}$1`);
function psql(url, sql) {
  const r = spawnSync("psql", [url, "-v", "ON_ERROR_STOP=1", "-qtA"], { input: sql, encoding: "utf8" });
  return { ok: r.status === 0, out: (r.stdout || "").trim(), err: r.stderr || "" };
}
function must(url, sql, msg) {
  const r = psql(url, sql);
  if (!r.ok) throw new Error(`FAIL: ${msg}\n${r.err}`);
  return r.out;
}
const lit = (v) => `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb`;

const name = `call_quality_${process.pid}`;
const admin = withDb(BASE, "postgres");
must(admin, `DROP DATABASE IF EXISTS ${name} WITH (FORCE); CREATE DATABASE ${name};`, "create db");
const url = withDb(BASE, name);
try {
  must(
    url,
    "DO $$ BEGIN " +
      "IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF; " +
      "IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF; " +
      "IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role; END IF; END $$;",
    "roles"
  );
  const sql = fs.readFileSync(MIGRATION, "utf8");
  must(url, sql, "migration applies");
  must(url, sql, "migration re-applies (idempotent)");

  // Two nodes see calls in the same hour; each flushes its own counters.
  let t = Date.parse("2026-12-05T10:15:00Z");
  const nodeA = model.createAggregator({ now: () => t });
  const nodeB = model.createAggregator({ now: () => t });
  nodeA.add({ kind: "server", platform: "electron", result: "dropped", dropReason: "disconnected", peers: 3, peersAudio: 2, sessionS: 1800, sockDrops: 2, iceRestarts: 4, pair: "relay/srflx", nsEngine: "gtcrn", nsUnderruns: 6, rttMs: 80, lossPm: 10 });
  nodeA.add({ kind: "server", platform: "electron", result: "link-failed", linkFail: "no-relay" });
  nodeB.add({ kind: "server", platform: "electron", result: "ended", peers: 2, peersAudio: 2, sessionS: 1800, pair: "host/host", nsEngine: "rnnoise" });
  nodeB.add({ kind: "server", platform: "electron", result: "link-failed", linkFail: "no-relay" });
  nodeB.add({ kind: "dm", platform: "ios-app", result: "done", answerRecv: 900, ice: 1200, pair: "srflx/srflx" });
  t = Date.parse("2026-12-05T11:05:00Z");
  nodeB.add({ kind: "group", platform: "web", result: "failed", peers: 0 });
  const rowsA = nodeA.drain();
  const rowsB = nodeB.drain();
  const all = [...rowsA, ...rowsB];

  assert.equal(must(url, `SELECT public.call_quality_add(${lit(rowsA)});`, "add A"), String(rowsA.length));
  assert.equal(must(url, `SELECT public.call_quality_add(${lit(rowsB)});`, "add B"), String(rowsB.length));
  // Bad rows are skipped, not fatal.
  const bad = [
    { hour: "2026-12-05T10:00:00Z", kind: "voice", platform: "web", sessions: 5 },
    { hour: "not a time", kind: "dm", platform: "web", sessions: 5 },
    { hour: "2026-12-05T10:00:00Z", kind: "dm", platform: "mars", sessions: 5 },
    { hour: "2026-12-05T10:40:00Z", kind: "dm", platform: "web", sessions: -3, results: { done: "x", ok: 2 } },
  ];
  assert.equal(must(url, `SELECT public.call_quality_add(${lit(bad)});`, "add bad"), "1", "only the valid row is written");
  assert.equal(must(url, "SELECT public.call_quality_add('null'::jsonb);", "null batch"), "0");

  const srv = must(url, "SELECT sessions || '|' || talk_seconds || '|' || link_attempts || '|' || link_ok || '|' || link_failed || '|' || pair_known || '|' || pair_relay || '|' || ns_bad_sessions || '|' || (link_fail->>'no-relay') || '|' || (results->>'dropped') || '|' || (results->>'ended') FROM public.call_quality_hourly WHERE kind = 'server' AND platform = 'electron';", "server row");
  assert.equal(srv, "2|3600|5|4|2|2|1|1|2|1|1", "counters and maps of both nodes added up");
  assert.equal(must(url, "SELECT to_char(hour AT TIME ZONE 'UTC', 'YYYY-MM-DD HH24:MI') FROM public.call_quality_hourly WHERE kind = 'group';", "hour"), "2026-12-05 11:00");
  assert.equal(must(url, "SELECT sessions || '|' || results::text FROM public.call_quality_hourly WHERE kind = 'dm' AND platform = 'web';", "clamped"), '0|{"ok": 2}', "negative counts become 0, non-numeric map values are dropped");

  // Read back (as PostgREST would return it) and build the same report as from memory.
  const stored = JSON.parse(
    must(url, "SELECT coalesce(json_agg(row_to_json(c)), '[]') FROM (SELECT * FROM public.call_quality_hourly WHERE platform <> 'web' OR kind <> 'dm') c;", "read")
  );
  const nowMs = Date.parse("2026-12-05T12:00:00Z");
  const fromDb = model.buildReport(stored, { days: 1, nowMs });
  const fromMem = model.buildReport(all, { days: 1, nowMs });
  assert.deepEqual(fromDb.kpis, fromMem.kpis, "the database adds exactly like the aggregator");
  assert.deepEqual(fromDb.linkFail, [{ key: "no-relay", count: 2 }]);

  // Service role only.
  assert.equal(must(url, "SELECT relrowsecurity FROM pg_class WHERE relname = 'call_quality_hourly';", "rls"), "t");
  assert.equal(must(url, "SELECT has_table_privilege('anon', 'public.call_quality_hourly', 'SELECT')::text;", "anon"), "false");
  assert.equal(must(url, "SELECT has_table_privilege('authenticated', 'public.call_quality_hourly', 'INSERT')::text;", "auth"), "false");
  assert.equal(must(url, "SELECT has_function_privilege('anon', 'public.call_quality_add(jsonb)', 'EXECUTE')::text;", "anon fn"), "false");
  assert.equal(must(url, "SELECT has_function_privilege('service_role', 'public.call_quality_add(jsonb)', 'EXECUTE')::text;", "service fn"), "true");
  console.log("callQuality.db.test.cjs: ok");
} finally {
  psql(admin, `DROP DATABASE IF EXISTS ${name} WITH (FORCE);`);
}
