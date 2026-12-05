"use strict";

/**
 * admin_visitor_summary (Dec 2026, Analitik) against a real Postgres: the migration
 * applies twice cleanly, the SQL totals equal the JS summary of the same rows
 * (lib/adminAnalytics.summarizeVisitorRows, the fallback before the migration), and
 * anon / authenticated cannot call it. Skips without SPECIAL_BADGES_TEST_PG_URL; the
 * "Special badges (Postgres)" CI job sets it.
 */

process.env.NODE_ENV = "test";

const fs = require("fs");
const path = require("path");
const assert = require("assert");
const { spawnSync } = require("child_process");

const BASE = process.env.SPECIAL_BADGES_TEST_PG_URL || process.env.PROMO_TEST_PG_URL || "";
if (!BASE || spawnSync("psql", ["--version"]).status !== 0) {
  console.log("adminAnalytics.db.test.cjs: skipped (set SPECIAL_BADGES_TEST_PG_URL to a throwaway Postgres)");
  process.exit(0);
}

const { summarizeVisitorRows, normalizeVisitorSummary } = require("../lib/adminAnalytics");

const MIGRATION = path.join(__dirname, "../../../supabase/migrations/20261206a_admin_analytics_summary.sql");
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

const ROWS = [
  { visitor_key: "v1", day: "2026-12-01", first_touch_source: "google_ads", has_gclid: false, country: "TR" },
  { visitor_key: "v1", day: "2026-12-02", first_touch_source: null, has_gclid: true, country: "TR" },
  { visitor_key: "v2", day: "2026-12-02", first_touch_source: "direct", has_gclid: false, country: null },
  { visitor_key: "v3", day: "2026-12-02", first_touch_source: null, has_gclid: false, country: "" },
  { visitor_key: "v4", day: "2026-12-03", first_touch_source: "twitter", has_gclid: false, country: "DE" },
  // Before the window: never counted.
  { visitor_key: "v5", day: "2026-11-01", first_touch_source: "google_ads", has_gclid: true, country: "US" },
];
const SINCE = "2026-11-15";

const name = `admin_analytics_${process.pid}`;
const admin = withDb(BASE, "postgres");
must(admin, `DROP DATABASE IF EXISTS ${name} WITH (FORCE); CREATE DATABASE ${name};`, "create db");
const url = withDb(BASE, name);
try {
  must(
    url,
    `DO $$ BEGIN
       IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon; END IF;
       IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated; END IF;
       IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN CREATE ROLE service_role; END IF;
     END $$;
     CREATE TABLE public.analytics_visitor_days (
       visitor_key TEXT NOT NULL, day DATE NOT NULL, first_touch_source TEXT,
       has_gclid BOOLEAN NOT NULL DEFAULT false, country TEXT, device TEXT,
       created_at TIMESTAMPTZ NOT NULL DEFAULT now(), PRIMARY KEY (visitor_key, day));`,
    "base table"
  );
  const sql = fs.readFileSync(MIGRATION, "utf8");
  must(url, sql, "migration applies");
  must(url, sql, "migration re-applies (idempotent)");

  const empty = JSON.parse(must(url, `SELECT public.admin_visitor_summary('${SINCE}')::text;`, "empty call"));
  assert.deepStrictEqual(normalizeVisitorSummary(empty), { total: 0, ads: 0, byDay: {}, byCountry: {} }, "empty table");

  const values = ROWS.map(
    (r) =>
      `('${r.visitor_key}', '${r.day}', ${r.first_touch_source == null ? "NULL" : `'${r.first_touch_source}'`}, ${r.has_gclid}, ${r.country == null ? "NULL" : `'${r.country}'`})`
  ).join(",\n");
  must(url, `INSERT INTO public.analytics_visitor_days (visitor_key, day, first_touch_source, has_gclid, country) VALUES ${values};`, "rows");

  const fromSql = normalizeVisitorSummary(JSON.parse(must(url, `SELECT public.admin_visitor_summary('${SINCE}')::text;`, "call")));
  const fromJs = summarizeVisitorRows(ROWS.filter((r) => r.day >= SINCE));
  assert.deepStrictEqual(fromSql, fromJs, `SQL and JS agree: ${JSON.stringify(fromSql)} vs ${JSON.stringify(fromJs)}`);
  assert.strictEqual(fromSql.total, 5);
  assert.strictEqual(fromSql.ads, 2, "gclid or google_ads");
  assert.deepStrictEqual(fromSql.byCountry, { TR: 2, unknown: 2, DE: 1 }, "null and empty country = unknown");
  assert.deepStrictEqual(fromSql.byDay, { "2026-12-01": 1, "2026-12-02": 3, "2026-12-03": 1 });

  for (const role of ["anon", "authenticated"]) {
    const r = psql(url, `SET ROLE ${role}; SELECT public.admin_visitor_summary('${SINCE}');`);
    assert.ok(!r.ok && /permission denied/i.test(r.err), `${role} cannot call it: ${r.err}`);
  }
  console.log("adminAnalytics.db.test.cjs: ok");
} finally {
  psql(admin, `DROP DATABASE IF EXISTS ${name} WITH (FORCE);`);
}
