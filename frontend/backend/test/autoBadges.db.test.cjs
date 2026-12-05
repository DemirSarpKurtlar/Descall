"use strict";

/**
 * Automatic special badges against a real Postgres (20261205_auto_badges.sql on top of the
 * special-badge migration): the switch (default off), idempotent grants, max_holders under a
 * race, a taken-back badge is never given again, deleted / banned accounts, the stored reason
 * in special_badge_pending, the widened source CHECK and the privileges. Skips cleanly without
 * SPECIAL_BADGES_TEST_PG_URL (the "Special badges (Postgres)" CI job sets it).
 */

const fs = require("fs");
const path = require("path");
const pg = require("./specialBadgesPg.cjs");

if (!pg.available()) {
  console.log("autoBadges.db.test.cjs: skipped (set SPECIAL_BADGES_TEST_PG_URL to a throwaway Postgres)");
  process.exit(0);
}

const AUTO_MIGRATION = path.join(path.dirname(pg.BADGE_MIGRATION), "20261205_auto_badges.sql");
const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const R = (id, vars = {}) => ({ key: `badges.auto.${id}`, vars });

function assert(c, msg) {
  if (!c) throw new Error("FAIL: " + msg);
}
function eq(a, b, msg) {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`FAIL: ${msg}\n  got:  ${JSON.stringify(a)}\n  want: ${JSON.stringify(b)}`);
}

async function run() {
  const db = pg.freshDb("auto");
  const { url } = db;
  const q = (sql) => pg.q(url, sql);
  const grant = (badge, items) => pg.rpc(url, "special_badge_auto_grant", { p_badge_id: badge, p_items: items });
  try {
    const mig = fs.readFileSync(AUTO_MIGRATION, "utf8");
    q(mig);
    q(mig); // re-runnable
    eq(q("SELECT count(*) || ':' || count(*) FILTER (WHERE enabled) FROM auto_badge_rules"), "9:0", "nine rules seeded, all off");
    eq(q("SELECT relrowsecurity FROM pg_class WHERE oid = 'public.auto_badge_rules'::regclass"), "t", "RLS on");
    eq(q("SELECT has_table_privilege('anon', 'public.auto_badge_rules', 'SELECT') OR has_table_privilege('authenticated', 'public.auto_badge_rules', 'SELECT')"), "f", "no anon / authenticated access");
    eq(q("SELECT has_function_privilege('authenticated', 'public.special_badge_auto_grant(text, jsonb)', 'EXECUTE')"), "f", "users cannot call the grant function");

    // people: 1-4 fine, 5 banned, 6 deleted
    const users = [1, 2, 3, 4, 5, 6].map((n) => `('${U(n)}', 'u${n}', ${n === 5}, ${n === 6 ? "now()" : "NULL"})`).join(", ");
    q(`INSERT INTO users (id, username, is_banned, deleted_at) VALUES ${users};`);

    // switch off: nothing
    let r = await grant("ekim29", [{ u: U(1), r: R("ekim29", { year: 2026 }) }]);
    eq([r.ok, r.error], [false, "rule_disabled"], "off = rule_disabled");
    eq(q("SELECT count(*) FROM user_special_badges"), "0", "off = no rows");

    q("UPDATE auto_badge_rules SET enabled = true WHERE badge_id IN ('ekim29', 'ilk100')");
    r = await grant("ekim29", [
      { u: U(1), r: R("ekim29", { year: 2026 }) },
      { u: U(2), r: R("ekim29", { year: 2026 }) },
      { u: U(5), r: R("ekim29", { year: 2026 }) },
      { u: U(6), r: R("ekim29", { year: 2026 }) },
      { u: "not-a-uuid", r: R("ekim29") },
    ]);
    assert(r.ok && r.granted === 2, `two granted: ${JSON.stringify(r)}`);
    eq(r.results.map((x) => x.error || "ok"), ["ok", "ok", "user_not_found", "user_not_found", "invalid_input"], "banned / deleted / bad ids refused");
    eq(q("SELECT string_agg(source || ':' || serial || ':' || (auto_reason->>'key') || ':' || (auto_reason->'vars'->>'year'), ',' ORDER BY serial) FROM user_special_badges WHERE badge_id = 'ekim29'"),
      "auto:1:badges.auto.ekim29:2026,auto:2:badges.auto.ekim29:2026", "rows are source auto with the reason");
    eq(q("SELECT total_granted FROM auto_badge_rules WHERE badge_id = 'ekim29'"), "2", "total counted");
    eq(q("SELECT count(*) FROM special_badge_audit WHERE source = 'auto' AND action = 'grant'"), "2", "audited as auto grants");

    // idempotent
    r = await grant("ekim29", [{ u: U(1), r: R("ekim29", { year: 2026 }) }]);
    eq([r.granted, r.results[0].error], [0, "owned"], "second grant refused");
    eq(q("SELECT count(*) FROM user_special_badges WHERE badge_id = 'ekim29' AND user_id = '" + U(1) + "'"), "1", "still one row");

    // the deferred popup carries the reason
    const pend = await pg.rpc(url, "special_badge_pending", { p_user_id: U(1) });
    eq(pend.granted.map((g) => [g.id, g.via, g.autoReason?.key, g.autoReason?.vars?.year]), [["ekim29", "auto", "badges.auto.ekim29", 2026]], "pending has via auto + reason");
    if (!pend.granted.every((g) => Number.isFinite(Date.parse(g.at)))) throw new Error("pending items carry the grant time (at)");

    // taken back: never given again (also through special_badge_grant's normal path being skipped)
    const revoke = await pg.rpc(url, "special_badge_revoke", { p_user_id: U(2), p_badge_id: "ekim29", p_actor_id: null, p_reason: "test" });
    assert(revoke?.ok, `revoke worked: ${JSON.stringify(revoke)}`);
    r = await grant("ekim29", [{ u: U(2), r: R("ekim29", { year: 2026 }) }]);
    eq([r.granted, r.results[0].error], [0, "revoked"], "taken back = never again");
    eq(q(`SELECT count(*) FROM user_special_badges WHERE badge_id = 'ekim29' AND user_id = '${U(2)}' AND revoked_at IS NULL`), "0", "no live row");

    // max_holders: shrink ilk100 to 2 seats, then race four people in two parallel calls
    q("UPDATE special_badges SET max_holders = 2 WHERE id = 'ilk100'");
    const items = (ns) => ns.map((n) => ({ u: U(n), r: R("ilk100", { rank: n }) }));
    const [a, b] = await Promise.all([grant("ilk100", items([1, 2])), grant("ilk100", items([3, 4]))]);
    eq(a.granted + b.granted, 2, `two seats filled across a race: ${JSON.stringify([a, b])}`);
    eq(q("SELECT count(*) FROM user_special_badges WHERE badge_id = 'ilk100' AND revoked_at IS NULL"), "2", "never more than max_holders");
    eq(q("SELECT string_agg(serial::text, ',' ORDER BY serial) FROM user_special_badges WHERE badge_id = 'ilk100'"), "1,2", "serials 1 and 2");
    const loser = [...a.results, ...b.results].filter((x) => !x.granted);
    assert(loser.length >= 1 && loser.every((x) => x.error === "taken"), "full badge answers taken and stops the batch");

    // a rule that is turned off again refuses at once, even with a stale app cache
    q("UPDATE auto_badge_rules SET enabled = false WHERE badge_id = 'ekim29'");
    r = await grant("ekim29", [{ u: U(3), r: R("ekim29", { year: 2026 }) }]);
    eq(r.error, "rule_disabled", "turned off = refused");

    // promo / admin paths unchanged; the CHECK accepts auto and still rejects anything else
    r = await pg.rpc(url, "special_badge_grant", { p_user_id: U(3), p_badge_id: "beta", p_source: "admin" });
    assert(r?.granted === true, "admin grant still works");
    r = await pg.rpc(url, "special_badge_grant", { p_user_id: U(3), p_badge_id: "gece", p_source: "bogus" });
    eq(r?.error, "source", "unknown source refused by the function");
    let checkHeld = false;
    try {
      q(`INSERT INTO user_special_badges (user_id, badge_id, serial, source) VALUES ('${U(4)}', 'gece', 99, 'bogus')`);
    } catch {
      checkHeld = true;
    }
    assert(checkHeld, "the CHECK still rejects unknown sources");

    // batch cap: at most 200 items are looked at per call
    q("UPDATE auto_badge_rules SET enabled = true WHERE badge_id = 'gece'");
    const many = Array.from({ length: 205 }, (_, i) => ({ u: U(1000 + i), r: R("gece") }));
    r = await grant("gece", many);
    eq(r.results.length, 200, "201+ items are cut at 200");

    console.log("autoBadges.db.test.cjs: ok");
  } finally {
    db.drop();
  }
}

run().then(() => process.exit(0)).catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
