"use strict";

/**
 * DM serisi migration (20261204c_dm_streaks.sql) against a real Postgres, on top of the
 * special-badge harness and the shared_streaks table of 20261125a: re-runnable, a day counts
 * only when both wrote on the same Istanbul day, the chain continues / breaks / restarts,
 * milestones are reported once per pair, restores (free quota, payment_required, paid, join with a
 * new chain, expiry), the 21:00 risk claim and the midnight break claim (each once), the ledger
 * reason check only widens, the three badges exist. Skips without SPECIAL_BADGES_TEST_PG_URL.
 */

const fs = require("fs");
const path = require("path");
const pg = require("./specialBadgesPg.cjs");

if (!pg.available()) {
  console.log("dmStreaks.db.test.cjs: skipped (set SPECIAL_BADGES_TEST_PG_URL to a throwaway Postgres)");
  process.exit(0);
}

const MIG = (f) => fs.readFileSync(path.join(__dirname, "../../../supabase/migrations", f), "utf8");
const BASE_TABLE = MIG("20261125a_reengage_people.sql").match(/create table if not exists public\.shared_streaks[\s\S]*?\);\s*create index if not exists shared_streaks_b_idx[^;]*;/i)[0];
const MIGRATION = MIG("20261204c_dm_streaks.sql");

const A = "00000000-0000-4000-8000-0000000000a1";
const B = "00000000-0000-4000-8000-0000000000b2";
const C = "00000000-0000-4000-8000-0000000000c3";

function eq(a, b, msg) {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`FAIL: ${msg}\n  got:  ${JSON.stringify(a)}\n  want: ${JSON.stringify(b)}`);
}
function ok(v, msg) {
  if (!v) throw new Error(`FAIL: ${msg}`);
}

// Restores compare against the real clock (restore_until <= now()), so the chain is dated
// relative to today in Istanbul; fixed dates expired the free-restore window after 7 Dec 2026.
function istanbulToday() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Istanbul", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
function nextMonth(month) {
  const [y, m] = month.split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
}

function addDays(day, n) {
  const t = Date.parse(`${day}T00:00:00Z`) + n * 86400000;
  return new Date(t).toISOString().slice(0, 10);
}

async function run() {
  const db = pg.freshDb("dmstreak");
  const url = db.url;
  try {
    pg.q(url, `INSERT INTO users (id, username) VALUES ('${A}', 'ayse'), ('${B}', 'mert'), ('${C}', 'can')`);
    pg.q(url, BASE_TABLE);
    pg.q(url, `INSERT INTO descoin_ledger (user_id, amount, reason) VALUES ('${A}', 40, 'daily_claim')`);
    pg.q(url, MIGRATION);
    pg.q(url, MIGRATION); // re-runnable

    const def = pg.q(url, "SELECT pg_get_constraintdef(oid) FROM pg_constraint WHERE conname = 'descoin_ledger_reason_check'");
    for (const r of ["dm_streak_milestone", "dm_streak_restore", "daily_claim", "voice_activity"]) ok(def.includes(r), `reason ${r} in ${def}`);
    eq(pg.q(url, "SELECT string_agg(id || ':' || no || ':' || grant_mode, ',' ORDER BY no) FROM special_badges WHERE id LIKE 'seri%'"), "seri100:39:admin_only,seri500:40:admin_only,seri1000:41:admin_only", "streak badges");

    const note = (from, to, day) => pg.rpc(url, "dm_streak_note", { p_from: from, p_to: to, p_day: day });
    const row = () => pg.json(url, `SELECT to_jsonb(s) FROM shared_streaks s WHERE user_a = '${A}' AND user_b = '${B}'`);

    // Day 1: one side alone does not count; both on the same day -> 1.
    const d1 = addDays(istanbulToday(), -4); // "today" below = the real Istanbul day
    let r = await note(A, B, d1);
    eq([r.ok, r.completed, r.count], [true, false, 0], "one side alone");
    r = await note(A, B, d1);
    eq(r.repeat, true, "second message of the same side is a repeat");
    r = await note(B, A, d1);
    eq([r.completed, r.count, r.startedOn], [true, 1, d1], "both wrote: day 1");
    eq((await note(B, A, d1)).repeat, true, "repeat after completion");

    // Days 2..3: continues; day 3 is the first milestone (once).
    r = await note(B, A, addDays(d1, 1));
    r = await note(A, B, addDays(d1, 1));
    eq([r.count, r.milestone], [2, null], "day 2");
    await note(A, B, addDays(d1, 2));
    r = await note(B, A, addDays(d1, 2));
    eq([r.count, r.milestone], [3, 3], "day 3 milestone");
    eq(row().milestones, [3], "milestone stored");

    // Different day boundaries: writing on different days never completes a day.
    await note(A, B, addDays(d1, 3));
    r = await note(B, A, addDays(d1, 4));
    eq([r.completed, r.count], [false, 0], "A on day 4, B on day 5: no day, the chain broke");
    let s = row();
    eq([s.broken_count, s.broken_last_day], [3, addDays(d1, 2)], "break booked for a restore");

    // Restore: free quota 1, second needs payment.
    const today = addDays(d1, 4);
    const month = today.slice(0, 7);
    r = await pg.rpc(url, "dm_streak_restore", { p_user: A, p_peer: B, p_today: today, p_month: month, p_free_limit: 1, p_paid: false });
    eq([r.ok, r.free, r.count, r.lastDay], [true, true, 3, addDays(d1, 3)], "free restore continues the old chain");
    r = await note(A, B, today);
    eq([r.completed, r.count], [true, 4], "A completes today after the restore (B wrote today already)");
    eq(row().started_on, d1, "start date of the restored chain kept");

    // A second break; the free quota of the month is used.
    await note(A, B, addDays(today, 2));
    r = await note(B, A, addDays(today, 2));
    eq([r.count, r.brokenCount], [1, 4], "new chain after the second break");
    r = await pg.rpc(url, "dm_streak_restore", { p_user: A, p_peer: B, p_today: addDays(today, 2), p_month: month, p_free_limit: 1, p_paid: false });
    eq([r.ok, r.error], [false, "payment_required"], "no free restore left");
    r = await pg.rpc(url, "dm_streak_restore", { p_user: A, p_peer: B, p_today: addDays(today, 2), p_month: month, p_free_limit: 1, p_paid: true });
    eq([r.ok, r.free, r.count], [true, false, 5], "paid restore joins the new chain (4 + 1)");
    eq(pg.q(url, `SELECT count(*) || ':' || sum(CASE WHEN paid THEN 1 ELSE 0 END) FROM dm_streak_restores`), "2:1", "restore log");
    r = await pg.rpc(url, "dm_streak_restore", { p_user: B, p_peer: A, p_today: addDays(today, 2), p_month: month, p_free_limit: 1, p_paid: false });
    eq([r.ok, r.error], [false, "not_restorable"], "nothing left to restore");
    // Next month: the quota resets.
    eq(pg.q(url, `SELECT restore_month || ':' || restores_used FROM dm_streak_users WHERE user_id = '${A}'`), `${month}:1`, "quota row");

    // Restore crossing milestones pays each once (7 here, 3 was paid before).
    pg.q(url, `UPDATE shared_streaks SET count = 0, broken_count = 6, broken_last_day = '${addDays(today, 3)}', broken_started_on = '${d1}', restore_until = now() + interval '1 day', last_day = '${addDays(today, 3)}', started_on = '${addDays(today, 5)}' WHERE user_a = '${A}'`);
    pg.q(url, `UPDATE shared_streaks SET count = 2, last_day = '${addDays(today, 6)}' WHERE user_a = '${A}'`);
    r = await pg.rpc(url, "dm_streak_restore", { p_user: B, p_peer: A, p_today: addDays(today, 6), p_month: nextMonth(month), p_free_limit: 3, p_paid: false });
    eq([r.ok, r.count, r.milestones], [true, 8, [7]], "6 + 2 = 8 crosses 7 once");

    // Expired restore window.
    pg.q(url, `UPDATE shared_streaks SET broken_count = 9, restore_until = now() - interval '1 minute' WHERE user_a = '${A}'`);
    r = await pg.rpc(url, "dm_streak_restore", { p_user: A, p_peer: B, p_today: addDays(today, 6), p_month: nextMonth(month), p_free_limit: 3, p_paid: false });
    eq(r.error, "expired", "expired window");

    // Best per person.
    eq(pg.q(url, `SELECT best || ':' || best_with FROM dm_streak_users WHERE user_id = '${B}'`), `8:${A}`, "best + with");

    // Sweeps: risk once a day, breaks once.
    const day = "2026-12-20";
    pg.q(url, `UPDATE shared_streaks SET count = 12, last_day = '${addDays(day, -1)}', a_day = '${day}', b_day = '${addDays(day, -1)}', broken_count = 0, restore_until = NULL, risk_notified_day = NULL WHERE user_a = '${A}'`);
    await note(A, C, addDays(day, -1));
    await note(C, A, addDays(day, -1)); // A-C: count 1, alive, nobody wrote today
    let risk = await pg.rpc(url, "dm_streak_claim_risk", { p_today: day, p_limit: 50 });
    eq(risk.length, 2, "two pairs at risk");
    const ab = risk.find((x) => x.userB === B);
    eq([ab.count, ab.aToday, ab.bToday], [12, true, false], "risk row shows who wrote today");
    eq((await pg.rpc(url, "dm_streak_claim_risk", { p_today: day, p_limit: 50 })).length, 0, "risk claimed once a day");

    let breaks = await pg.rpc(url, "dm_streak_claim_breaks", { p_today: day, p_limit: 50 });
    eq(breaks.length, 0, "alive today (last full day = yesterday): no break");
    breaks = await pg.rpc(url, "dm_streak_claim_breaks", { p_today: addDays(day, 1), p_limit: 50 });
    eq(breaks.length, 2, "midnight after a missed day: both chains broke");
    const bAB = breaks.find((x) => x.userB === B);
    eq(bAB.count, 12, "break carries the old count");
    eq((await pg.rpc(url, "dm_streak_claim_breaks", { p_today: addDays(day, 2), p_limit: 50 })).length, 0, "break claimed once");
    s = row();
    eq([s.count, s.broken_count], [0, 12], "booked break");
    const deadline = pg.q(url, `SELECT (restore_until AT TIME ZONE 'Europe/Istanbul')::text FROM shared_streaks WHERE user_a = '${A}' AND user_b = '${B}'`);
    eq(deadline, `${addDays(addDays(day, -1), 4)} 00:00:00`, "restore window ends 48 h after the break began (Istanbul)");

    console.log("dmStreaks.db.test.cjs: ok");
  } finally {
    db.drop();
  }
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
