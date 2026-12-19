"use strict";

/**
 * Descall Yılın SQL (supabase/migrations/20261219a_descall_year.sql) on a real throwaway
 * Postgres: candidates (10+ active days, no admins / banned / deleted), facts (first message,
 * call summaries left out, voice seconds, friends only among peers, top reactions, coins without
 * admin grants and refunds, streak), rank, story counter, re-running the migration, and that
 * anon / authenticated can neither read the tables nor run the functions.
 * Skips without YEAR_RECAP_TEST_PG_URL (falls back to SPECIAL_BADGES_TEST_PG_URL); refuses
 * Supabase URLs. Uses the psql client.
 */

const assert = require("node:assert/strict");
const { spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");

const BASE_URL = process.env.YEAR_RECAP_TEST_PG_URL || process.env.SPECIAL_BADGES_TEST_PG_URL || "";
const MIGRATION = path.join(__dirname, "../../../supabase/migrations/20261219a_descall_year.sql");
const FIXTURE = path.join(__dirname, "fixtures/yearRecapBaseSchema.sql");

if (!BASE_URL || spawnSync("psql", ["--version"]).status !== 0) {
  console.log("yearRecap.db.test.cjs: skipped (no YEAR_RECAP_TEST_PG_URL / psql)");
  process.exit(0);
}
if (/supabase\.(co|com)|pooler\.supabase/i.test(BASE_URL)) throw new Error("never point this test at Supabase");

function withDb(url, db) {
  const u = new URL(url);
  u.pathname = `/${db}`;
  return u.toString();
}
function psql(url, sql) {
  const r = spawnSync("psql", [url, "-X", "-q", "-At", "-v", "ON_ERROR_STOP=1"], { input: sql, encoding: "utf8" });
  if (r.status !== 0) throw new Error(`psql failed: ${r.stderr || r.stdout}`);
  return r.stdout.trim();
}

const DB = `yr_test_${process.pid}`;
psql(BASE_URL, `DROP DATABASE IF EXISTS ${DB}; CREATE DATABASE ${DB};`);
const url = withDb(BASE_URL, DB);
const q = (sql) => psql(url, sql);

const AY = "00000000-0000-4000-8000-000000000001";
const ME = "00000000-0000-4000-8000-000000000002"; // Mert, friend
const ZE = "00000000-0000-4000-8000-000000000003"; // not a friend
const AD = "00000000-0000-4000-8000-000000000004"; // admin
const BN = "00000000-0000-4000-8000-000000000005"; // banned
const S1 = "00000000-0000-4000-8000-000000000020";

try {
  q(fs.readFileSync(FIXTURE, "utf8"));
  q(fs.readFileSync(MIGRATION, "utf8"));
  q(fs.readFileSync(MIGRATION, "utf8")); // re-runnable

  q(`
    INSERT INTO users (id, username, is_admin, is_banned) VALUES
      ('${AY}','ayse',false,false), ('${ME}','mert',false,false), ('${ZE}','zeynep',false,false),
      ('${AD}','staff',true,false), ('${BN}','yasak',false,true);
    INSERT INTO user_active_days (user_id, day)
      SELECT u, d::date FROM unnest(ARRAY['${AY}','${AD}','${BN}']::uuid[]) u, generate_series('2026-03-01'::date, '2026-03-14'::date, '1 day') d;
    INSERT INTO user_active_days (user_id, day) SELECT '${ZE}', d::date FROM generate_series('2026-03-01'::date, '2026-03-05'::date, '1 day') d;
    INSERT INTO friendships (user_id, friend_id, status) VALUES ('${AY}','${ME}','accepted');
    INSERT INTO dm_messages (from_user_id, to_user_id, content, media_type, created_at) VALUES
      ('${AY}','${ME}','selam',null,'2025-12-31T21:03:00Z'),
      ('${AY}','${ME}','{"type":"call_summary","durationSeconds":5}',null,'2025-12-31T21:01:00Z'),
      ('${AY}','${ZE}','merhaba',null,'2026-02-01T20:00:00Z'),
      ('${AY}','${ME}','',  'poke','2026-02-02T20:00:00Z'),
      ('${AY}','${ME}','dec','null','2026-12-20T10:00:00Z');
    INSERT INTO dm_calls (caller_id, callee_id, status, started_at, ended_at, duration_seconds) VALUES
      ('${AY}','${ME}','completed','2026-03-01 20:00','2026-03-01 21:00',3600),
      ('${ZE}','${AY}','completed','2026-03-02 20:00','2026-03-02 20:30',1800);
    INSERT INTO server_voice_sessions (server_id, channel_id, user_id, joined_at, left_at, duration_seconds) VALUES
      ('${S1}','${S1}','${AY}','2026-04-01T20:00:00Z','2026-04-01T22:00:00Z',7200);
    INSERT INTO server_members (server_id, user_id, joined_at) VALUES ('${S1}','${AY}','2026-02-01T00:00:00Z');
    INSERT INTO reactions (message_id, user_id, emoji, created_at) VALUES
      ('m1','${AY}','😂','2026-05-01'), ('m2','${AY}','😂','2026-05-02'), ('m3','${AY}','❤️','2026-05-03');
    INSERT INTO descoin_ledger (user_id, amount, reason, created_at) VALUES
      ('${AY}',50,'message_activity','2026-05-01'), ('${AY}',100000,'admin_grant','2026-05-01'), ('${AY}',30,'shop_refund','2026-05-01'), ('${AY}',-20,'shop_purchase','2026-05-01');
  `);

  // candidates: Ayşe only (Zeynep 5 days, admin and banned left out)
  const cands = q(`SELECT user_id FROM year_recap_candidates('2026-01-01','2026-12-14',NULL,50,10)`);
  assert.equal(cands, AY);

  const facts = JSON.parse(q(`SELECT year_recap_facts('${AY}','2025-12-31T21:00:00Z','2026-12-14T21:00:00Z')::text`));
  assert.equal(facts.activeDays, 14);
  assert.equal(facts.msg.total, 2); // call summary, poke and December left out
  assert.equal(facts.msg.first.at, "2026-01-01T00:03");
  assert.equal(facts.msg.first.peer, ME);
  assert.equal(facts.voice.seconds, 3600 + 1800 + 7200);
  assert.deepEqual(facts.peers.map((p) => p.id), [ME]); // Zeynep is not a friend
  assert.deepEqual(facts.reactions[0], { e: "😂", n: 2 });
  assert.equal(facts.coins, 50);
  assert.equal(facts.servers.joined, 1);
  assert.equal(facts.servers.top.seconds, 7200);
  assert.ok(!JSON.stringify(facts).includes("selam"));
  assert.ok(!JSON.stringify(facts).includes("merhaba"));

  q(`INSERT INTO user_year_recap (user_id, year, status, data) VALUES ('${AY}',2026,'ready','{"voice":{"minutes":210},"msg":{"total":2}}'),('${ZE}',2026,'ready','{"voice":{"minutes":10},"msg":{"total":0}}')`);
  q(`SELECT year_recap_rank(2026)`);
  const ranks = JSON.parse(q(`SELECT data->'ranks' FROM user_year_recap WHERE user_id='${AY}'`));
  assert.equal(ranks.of, 2);
  assert.ok(ranks.voicePct <= 50);

  q(`SELECT year_recap_note_story('${AY}',2026,NULL,'2026-10-31T10:00:00Z')`);
  q(`SELECT year_recap_note_story('${AY}',2026,NULL,'2026-11-01T10:00:00Z')`);
  q(`SELECT year_recap_note_story('${AY}',2026,31,'2026-10-31T10:00:00Z')`);
  q(`SELECT year_recap_note_story('${AY}',2026,5,'2026-11-01T10:00:00Z')`);
  assert.equal(q(`SELECT stories || ',' || best_views || ',' || to_char(best_at,'YYYY-MM-DD') FROM story_year_counts WHERE user_id='${AY}'`), "2,31,2026-10-31");

  // privileges
  for (const role of ["anon", "authenticated"]) {
    assert.equal(q(`SELECT has_table_privilege('${role}','public.user_year_recap','SELECT')`), "f");
    assert.equal(q(`SELECT has_function_privilege('${role}','public.year_recap_facts(uuid,timestamptz,timestamptz)','EXECUTE')`), "f");
  }
  assert.equal(q(`SELECT has_function_privilege('service_role','public.year_recap_facts(uuid,timestamptz,timestamptz)','EXECUTE')`), "t");
  assert.equal(q(`SELECT relrowsecurity FROM pg_class WHERE relname='user_year_recap'`), "t");

  console.log("yearRecap.db.test.cjs: ok");
} finally {
  psql(BASE_URL, `DROP DATABASE IF EXISTS ${DB};`);
}
