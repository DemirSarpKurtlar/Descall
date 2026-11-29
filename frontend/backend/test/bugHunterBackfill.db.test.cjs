"use strict";

/**
 * Bug Avcısı backfill (20261129b_bug_hunter_backfill.sql) against a real Postgres, on top of the
 * special-badge harness and 20261125d_bug_hunter.sql:
 *  - who gets #11: resolved bug / security reports, reports resolved before they were closed,
 *    team replies that link to the fix, live first credits whose grant step failed
 *  - who does not: other categories, open reports without a signal, confirmed-then-undone
 *    reports, deleted accounts, people whose #11 was taken back before
 *  - holders keep their own row (promo), serial numbers continue after the highest one, one
 *    special_badge_audit 'grant' per new holder, the popup stays pending (notified_at NULL)
 *  - levels: level I from legacy history for the new holders, never lowered or doubled
 *  - idempotent: a second run changes nothing; a later grant still gets a free number
 * user_feedback is built in its production shape (user_id text, kind column).
 * Skips without SPECIAL_BADGES_TEST_PG_URL / PROMO_TEST_PG_URL.
 */

const fs = require("fs");
const path = require("path");
const pg = require("./specialBadgesPg.cjs");

if (!pg.available()) {
  console.log("bugHunterBackfill.db.test.cjs: skipped (set SPECIAL_BADGES_TEST_PG_URL to a throwaway Postgres)");
  process.exit(0);
}

const MIG = (f) => fs.readFileSync(path.join(__dirname, "../../../supabase/migrations", f), "utf8");
const BUG_HUNTER = MIG("20261125d_bug_hunter.sql");
const BACKFILL = MIG("20261129b_bug_hunter_backfill.sql");

const FEEDBACK = `CREATE TABLE IF NOT EXISTS public.user_feedback (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id text, username text, category text, kind text,
  status text DEFAULT 'new', subject text, message text, admin_replies jsonb DEFAULT '[]'::jsonb,
  created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now());`;

function eq(a, b, msg) {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`FAIL: ${msg}\n  got:  ${JSON.stringify(a)}\n  want: ${JSON.stringify(b)}`);
}

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const P = {
  ayse: id(10), // resolved bug
  mert: id(11), // in progress, resolved earlier (system line)
  deniz: id(12), // open, the team linked the fix
  ece: id(13), // resolved idea: not a bug
  can: id(14), // resolved bug, confirmation undone: not a real bug
  promolu: id(15), // already holds #11 from a promo code
  geri: id(16), // #11 taken back by an admin before
  silik: id(17), // deleted account
  bekle: id(18), // open bug, no signal
  guv: id(19), // resolved security report
  onay: id(20), // live first credit, but the badge grant step failed
  yeni: id(21), // granted by hand after the backfill
};

function run() {
  const db = pg.freshDb("bhbackfill");
  try {
    const url = db.url;
    const q = (sql) => pg.q(url, sql);
    q(FEEDBACK);
    q(`INSERT INTO users (id, username, deleted_at) VALUES ${Object.entries(P).map(([name, uid]) => `('${uid}', '${name}', ${name === "silik" ? "now()" : "NULL"})`).join(", ")}`);
    q(BUG_HUNTER);

    // Earlier holders: promolu (serial 1, promo), geri (serial 2, taken back).
    q(`SELECT public.special_badge_grant('${P.promolu}', 'bughunter', 'promo', NULL, NULL, NULL)`);
    q(`SELECT public.special_badge_grant('${P.geri}', 'bughunter', 'admin', NULL, NULL, NULL)`);
    q(`SELECT public.special_badge_revoke('${P.geri}', 'bughunter', NULL, 'yanlışlıkla')`);
    q(`UPDATE user_special_badges SET notified_at = now() WHERE user_id = '${P.promolu}'`);

    const fb = (uid, extra) => {
      const cols = { user_id: uid, username: "x", category: "bug", status: "resolved", message: "ses kesiliyor", admin_replies: [], ...extra };
      return q(`INSERT INTO user_feedback (user_id, username, category, kind, status, message, admin_replies, created_at)
        VALUES ('${cols.user_id}', '${cols.username}', ${cols.category ? `'${cols.category}'` : "NULL"}, ${cols.kind ? `'${cols.kind}'` : "NULL"}, '${cols.status}', '${cols.message}',
        '${JSON.stringify(cols.admin_replies).replace(/'/g, "''")}'::jsonb, ${cols.created_at ? `'${cols.created_at}'` : "now()"}) RETURNING id`).split("\n")[0];
    };
    fb(P.ayse, { created_at: "2026-10-01T10:00:00Z" });
    fb(P.ayse, { created_at: "2026-09-01T10:00:00Z" }); // two reports, one badge
    fb(P.mert, { status: "closed", admin_replies: [{ type: "system", status: "resolved", text: "admin durumu Çözüldü yaptı" }] });
    fb(P.deniz, { status: "in_progress", admin_replies: [{ isAdmin: true, text: "PR #412 ile düzelttik, teşekkürler" }] });
    fb(P.ece, { category: "idea" });
    const undone = fb(P.can, {});
    q(`INSERT INTO feedback_bug_reports (feedback_id, user_id, severity, credit, undone_at, undo_reason) VALUES ('${undone}', '${P.can}', 'low', 'first', now(), 'bug değil')`);
    fb(P.promolu, {});
    fb(P.geri, {});
    fb(P.silik, {});
    fb(P.bekle, { status: "new", admin_replies: [{ isAdmin: false, text: "PR #1 fixed?" }] }); // the sender's own words do not count
    fb(P.guv, { category: "security" });
    const conf = fb(P.onay, { category: null, kind: "bug", status: "in_progress" });
    q(`INSERT INTO feedback_bug_reports (feedback_id, user_id, severity, credit) VALUES ('${conf}', '${P.onay}', 'high', 'first')`);
    q(`INSERT INTO bug_hunter_levels (user_id, level, first_count, high_count, since) VALUES ('${P.onay}', 1, 1, 1, now())`);

    const holders = () => q("SELECT string_agg(u.username || '#' || b.serial || ':' || b.source || ':' || coalesce(b.note, '-') || ':' || (b.notified_at IS NULL), ',' ORDER BY b.serial) FROM user_special_badges b JOIN users u ON u.id = b.user_id WHERE b.badge_id = 'bughunter' AND b.revoked_at IS NULL");
    const levels = () => q("SELECT string_agg(u.username || ':' || l.level || ':' || l.first_count || ':' || l.legacy_count || ':' || (l.badge_granted_at IS NOT NULL), ',' ORDER BY u.username) FROM bug_hunter_levels l JOIN users u ON u.id = l.user_id");
    const audits = () => q("SELECT count(*) FROM special_badge_audit WHERE badge_id = 'bughunter' AND action = 'grant' AND note = 'bughunt:backfill'");

    q(BACKFILL);
    // Serials continue after the highest number (2, the taken-back one), oldest report first.
    eq(holders(), [
      "promolu#1:promo:-:false",
      "ayse#3:admin:bughunt:backfill:true",
      "mert#4:admin:bughunt:backfill:true",
      "deniz#5:admin:bughunt:backfill:true",
      "guv#6:admin:bughunt:backfill:true",
      "onay#7:admin:bughunt:backfill:true",
    ].join(","), "the right people get #11, the popup stays pending, the promo holder keeps theirs");
    eq(audits(), "5", "one audit row per new holder");
    eq(levels(), [
      "ayse:1:0:1:true",
      "deniz:1:0:1:true",
      "guv:1:0:1:true",
      "mert:1:0:1:true",
      "onay:1:1:0:false",
      "promolu:1:0:1:false",
    ].join(","), "level I from history; a confirmed bug keeps its count; a promo badge is not marked as given here");
    eq(q(`SELECT legacy_since::date FROM bug_hunter_levels WHERE user_id = '${P.ayse}'`), "2026-09-01", "history starts at the oldest report");
    eq(q("SELECT count(*) FROM descoin_ledger WHERE reason LIKE 'bug_bounty%'"), "0", "no DesCoin");
    const pending = pg.json(url, `SELECT public.special_badge_pending('${P.ayse}')`);
    eq(pending.granted.map((g) => `${g.id}#${g.serial}`), ["bughunter#3"], "the sender sees the badge popup on the next connect");

    // Idempotent.
    const before = [holders(), levels(), audits(), q("SELECT count(*) FROM user_special_badges")];
    q(BACKFILL);
    q(BACKFILL);
    eq([holders(), levels(), audits(), q("SELECT count(*) FROM user_special_badges")], before, "re-running changes nothing");

    // A later grant gets the next free number.
    const g = pg.json(url, `SELECT public.special_badge_grant('${P.yeni}', 'bughunter', 'admin', NULL, NULL, NULL)`);
    eq([g.granted, g.serial], [true, 8], "the next grant continues the numbering");
    q(BACKFILL);
    eq(q(`SELECT count(*) FROM bug_hunter_levels WHERE user_id = '${P.yeni}'`), "0", "a holder without a bug report is not given history");
  } finally {
    db.drop();
  }
  console.log("bugHunterBackfill.db.test.cjs: ok");
}

try {
  run();
} catch (err) {
  console.error(err);
  process.exit(1);
}
