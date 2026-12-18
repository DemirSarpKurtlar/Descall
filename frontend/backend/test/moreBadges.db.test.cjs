"use strict";

/**
 * The 60 more special badges (20261218t_more_badges.sql) against a real Postgres: 60 catalog
 * rows (#42-#101, all admin_only, Yılın Oyuncusu one holder), 30 rule switches all off, the
 * aggregate functions every rule reads (auto_badge_metric / auto_badge_progress) on small data,
 * the Istanbul-time windows of Sabah Kuşu (06:xx) and Gece Kuşu (exactly 03:33), privileges,
 * and a real automatic grant of a new badge. Skips cleanly without SPECIAL_BADGES_TEST_PG_URL.
 */

const fs = require("fs");
const path = require("path");
const pg = require("./specialBadgesPg.cjs");

if (!pg.available()) {
  console.log("moreBadges.db.test.cjs: skipped (set SPECIAL_BADGES_TEST_PG_URL to a throwaway Postgres)");
  process.exit(0);
}

const DIR = path.dirname(pg.BADGE_MIGRATION);
const AUTO = fs.readFileSync(path.join(DIR, "20261205_auto_badges.sql"), "utf8");
const MORE = fs.readFileSync(path.join(DIR, "20261218t_more_badges.sql"), "utf8");
const R = require("../lib/autoBadges/rules");
const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

function eq(a, b, msg) {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`FAIL: ${msg}\n  got:  ${JSON.stringify(a)}\n  want: ${JSON.stringify(b)}`);
}

// Just the columns the metric functions read (production has more).
const TABLES = `
ALTER TABLE public.users ADD COLUMN IF NOT EXISTS totp_enabled_at timestamptz;
${["avatar_frame", "banner", "background", "theme", "title", "name_effect", "avatar_effect", "chat_bubble", "presence_flare",
  "profile_aura", "sound_pack", "typing_flare", "reaction_burst", "call_overlay", "country", "profile_color", "voice_tile", "join_sound"]
  .map((c) => `ALTER TABLE public.users ADD COLUMN IF NOT EXISTS equipped_${c}_id text;`).join("\n")}
CREATE TABLE IF NOT EXISTS public.dm_messages (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), from_user_id uuid, to_user_id uuid, media_type text, created_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS public.group_messages (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), sender_id uuid, media_type text, message_type text DEFAULT 'text');
CREATE TABLE IF NOT EXISTS public.server_messages (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), sender_id uuid, media_type text, message_type text DEFAULT 'text');
CREATE TABLE IF NOT EXISTS public.reactions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid);
CREATE TABLE IF NOT EXISTS public.polls (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), creator_id uuid);
CREATE TABLE IF NOT EXISTS public.dm_calls (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), caller_id uuid, callee_id uuid, status text, started_at timestamp, ended_at timestamp, duration_seconds integer);
CREATE TABLE IF NOT EXISTS public.group_calls (id uuid PRIMARY KEY, participant_count integer);
CREATE TABLE IF NOT EXISTS public.group_call_participants (call_id uuid, user_id uuid, joined_at timestamp, left_at timestamp);
CREATE TABLE IF NOT EXISTS public.server_voice_sessions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, joined_at timestamptz, left_at timestamptz, duration_seconds integer);
CREATE TABLE IF NOT EXISTS public.screen_share_sessions (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, started_at timestamp, ended_at timestamp);
CREATE TABLE IF NOT EXISTS public.friendships (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, friend_id uuid, status text);
CREATE TABLE IF NOT EXISTS public.groups (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), created_by uuid);
CREATE TABLE IF NOT EXISTS public.servers (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), owner_id uuid);
CREATE TABLE IF NOT EXISTS public.server_members (server_id uuid, user_id uuid);
CREATE TABLE IF NOT EXISTS public.shared_streaks (user_a uuid, user_b uuid, best integer);
CREATE TABLE IF NOT EXISTS public.referral_rewards (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), inviter_id uuid, status text, revoked_at timestamptz);
CREATE TABLE IF NOT EXISTS public.shop2_gifts (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), from_user uuid, delivered_at timestamptz, recalled_at timestamptz);
CREATE TABLE IF NOT EXISTS public.profile_views (profile_id uuid, viewer_key text);
CREATE TABLE IF NOT EXISTS public.stories (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid);
CREATE TABLE IF NOT EXISTS public.story_views (story_id uuid, viewer_id uuid);
CREATE TABLE IF NOT EXISTS public.user_active_days (user_id uuid, day date);
CREATE TABLE IF NOT EXISTS public.daily_tasks (user_id uuid, day date, done_at timestamptz);
CREATE TABLE IF NOT EXISTS public.passkey_credentials (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid, suspended_at timestamptz);
`;

async function run() {
  const db = pg.freshDb("more");
  const { url } = db;
  const q = (sql) => pg.q(url, sql);
  const metric = (m, min = 0, user = null) =>
    q(`SELECT coalesce(string_agg(user_id::text || '=' || value::text, ',' ORDER BY user_id), '') FROM auto_badge_metric('${m}', ${min}, ${user ? `'${user}'` : "NULL"});`);
  try {
    q(AUTO);
    q(TABLES);
    q(MORE);
    q(MORE); // re-runnable

    // ---- catalog + switches -------------------------------------------------------------------
    eq(q("SELECT count(*) FROM special_badges WHERE no BETWEEN 42 AND 101"), "60", "60 new catalog rows");
    eq(q("SELECT min(no) || '-' || max(no) FROM special_badges"), "1-101", "numbers 1-101");
    eq(q("SELECT count(*) FROM special_badges WHERE no >= 42 AND grant_mode <> 'admin_only'"), "0", "no promo code can carry a new badge");
    eq(q("SELECT max_holders FROM special_badges WHERE id = 'yilinoyuncusu'"), "1", "Yılın Oyuncusu: one holder");
    eq(q("SELECT count(*) FILTER (WHERE max_holders IS NOT NULL) FROM special_badges WHERE no >= 42"), "1", "only one limited");
    eq(q("SELECT count(*) || ':' || count(*) FILTER (WHERE enabled) FROM auto_badge_rules"), "39:0", "39 rules, every one off");
    const ruleIds = R.RULES.map((r) => r.id).sort();
    eq(q("SELECT string_agg(badge_id, ',' ORDER BY badge_id) FROM auto_badge_rules").split(","), ruleIds, "every code rule has a switch");
    eq(q("SELECT description FROM special_badges WHERE id IN ('gecekusu', 'gizligecit') GROUP BY description"), "Gizli rozet.", "hidden badges do not spell out the trick in the catalog");
    for (const fn of ["auto_badge_metric(text, numeric, uuid)", "auto_badge_progress(uuid)", "auto_badge_voice_sessions(uuid)"]) {
      eq(q(`SELECT has_function_privilege('authenticated', 'public.${fn}', 'EXECUTE') OR has_function_privilege('anon', 'public.${fn}', 'EXECUTE')`), "f", `${fn}: service role only`);
    }

    // ---- data: person 1 is busy, 2 a little, 3 nothing ---------------------------------------------
    q(`INSERT INTO users (id, username) VALUES ('${U(1)}', 'u1'), ('${U(2)}', 'u2'), ('${U(3)}', 'u3');`);
    q(`INSERT INTO dm_messages (from_user_id, to_user_id, media_type)
         SELECT '${U(1)}'::uuid, '${U(2)}'::uuid, NULL::text FROM generate_series(1, 991)
       UNION ALL SELECT '${U(1)}'::uuid, '${U(2)}'::uuid, 'voice' FROM generate_series(1, 6)
       UNION ALL SELECT '${U(1)}'::uuid, '${U(2)}'::uuid, 'poke' FROM generate_series(1, 50)
       UNION ALL SELECT '${U(1)}'::uuid, '${U(2)}'::uuid, 'poll_end';`);
    q(`INSERT INTO group_messages (sender_id, media_type, message_type) VALUES ('${U(1)}', NULL, 'text'), ('${U(1)}', 'voice', 'text'), ('${U(1)}', NULL, 'call_summary');`);
    q(`INSERT INTO server_messages (sender_id, media_type, message_type) VALUES ('${U(1)}', NULL, 'text'), ('${U(1)}', NULL, 'system'), ('${U(2)}', 'voice', 'text');`);
    eq(metric("messages", 1000), `${U(1)}=1000`, "messages: DM (no pokes / poll ends) + group + server text");
    eq(metric("voice_notes"), `${U(1)}=7,${U(2)}=1`, "voice notes everywhere");
    eq(metric("pokes", 50), `${U(1)}=50`, "pokes");

    // Calls (UTC without zone). 1+2: 5 h DM call 00:00-05:00 UTC = 03:00-08:00 Istanbul (03:33 and 06:xx).
    q(`INSERT INTO dm_calls (caller_id, callee_id, status, started_at, ended_at, duration_seconds) VALUES
        ('${U(1)}', '${U(2)}', 'completed', '2026-12-10 00:00:00', '2026-12-10 05:00:00', 18000),
        ('${U(1)}', '${U(3)}', 'missed', '2026-12-10 00:00:00', NULL, 0),
        ('${U(1)}', '${U(2)}', 'completed', '2026-12-11 10:00:00', '2026-12-11 23:59:00', 50340);`);
    eq(metric("longest_call", 18000), `${U(1)}=43200,${U(2)}=43200`, "longest call, capped at 12 h");
    eq(metric("voice_seconds"), `${U(1)}=61200,${U(2)}=61200`, "voice seconds summed with the 12 h cap");
    eq(metric("voice_morning", 1), `${U(1)}=1,${U(2)}=1`, "06:xx Istanbul");
    eq(metric("voice_0333", 1), `${U(1)}=1,${U(2)}=1`, "03:33 Istanbul");
    // A call 03:00-03:32 Istanbul touches 03:xx but not 03:33.
    q(`INSERT INTO group_calls (id, participant_count) VALUES ('${U(901)}', 5), ('${U(902)}', 1);
       INSERT INTO group_call_participants (call_id, user_id, joined_at, left_at) VALUES
        ('${U(901)}', '${U(3)}', '2026-12-12 00:00:00', '2026-12-12 00:32:59'),
        ('${U(902)}', '${U(3)}', '2026-12-12 00:33:00', '2026-12-12 00:34:00');`);
    eq(metric("voice_0333", 1, U(3)), "", "03:00-03:32 and a solo call are not 03:33");
    eq(metric("big_call", 1), `${U(3)}=1`, "5-person group call");
    q(`INSERT INTO server_voice_sessions (user_id, joined_at, left_at) VALUES ('${U(3)}', '2026-12-13 03:33:30+03', '2026-12-13 03:35:00+03');`);
    eq(metric("voice_0333", 1, U(3)), `${U(3)}=1`, "server voice at 03:33 Istanbul (timestamptz)");

    q(`INSERT INTO screen_share_sessions (user_id, started_at, ended_at) VALUES ('${U(2)}', '2026-12-10 00:00:00', '2026-12-10 11:00:00'), ('${U(2)}', '2026-12-10 12:00:00', NULL);`);
    eq(metric("screen_seconds", 36000), `${U(2)}=39600`, "screen seconds, open rows ignored");

    q(`INSERT INTO friendships (user_id, friend_id, status) SELECT '${U(1)}', gen_random_uuid(), 'accepted' FROM generate_series(1, 20);
       INSERT INTO friendships (user_id, friend_id, status) SELECT gen_random_uuid(), '${U(1)}', 'accepted' FROM generate_series(1, 5);
       INSERT INTO friendships (user_id, friend_id, status) VALUES ('${U(1)}', '${U(2)}', 'pending');`);
    eq(metric("friends", 25, U(1)), `${U(1)}=25`, "friends both directions, pending left out");

    q(`INSERT INTO groups (created_by) SELECT '${U(2)}' FROM generate_series(1, 3);`);
    eq(metric("groups_created", 3), `${U(2)}=3`, "groups");
    q(`INSERT INTO servers (id, owner_id) VALUES ('${U(801)}', '${U(1)}'), ('${U(802)}', '${U(1)}');
       INSERT INTO server_members (server_id, user_id) SELECT '${U(801)}', gen_random_uuid() FROM generate_series(1, 25);
       INSERT INTO server_members (server_id, user_id) VALUES ('${U(802)}', '${U(2)}');`);
    eq(metric("own_server_members", 25), `${U(1)}=25`, "biggest own server");
    eq(metric("servers_joined", 1, U(2)), `${U(2)}=1`, "servers joined");
    q(`INSERT INTO shared_streaks (user_a, user_b, best) VALUES ('${U(1)}', '${U(2)}', 7), ('${U(2)}', '${U(3)}', 3);`);
    eq(metric("best_streak", 7), `${U(1)}=7,${U(2)}=7`, "best streak either side");
    q(`INSERT INTO referral_rewards (inviter_id, status, revoked_at) VALUES ('${U(1)}', 'paid', NULL), ('${U(1)}', 'paid', NULL), ('${U(1)}', 'paid', NULL), ('${U(1)}', 'paid', now()), ('${U(2)}', 'pending', NULL);`);
    eq(metric("paid_invites", 3), `${U(1)}=3`, "paid, not taken back");
    q(`UPDATE users SET equipped_banner_id = 'a', equipped_theme_id = 'b', equipped_title_id = 'c', equipped_country_id = 'd', equipped_join_sound_id = 'e', equipped_voice_tile_id = '' WHERE id = '${U(1)}';`);
    eq(metric("equipped_items", 5), `${U(1)}=5`, "five worn at once, empty strings do not count");
    q(`INSERT INTO shop2_gifts (from_user, delivered_at, recalled_at) VALUES ('${U(2)}', now(), NULL), ('${U(2)}', now(), NULL), ('${U(2)}', now(), NULL), ('${U(2)}', NULL, NULL), ('${U(2)}', now(), now());`);
    eq(metric("gifts_sent", 3), `${U(2)}=3`, "delivered gifts, not recalled");
    q(`INSERT INTO descoin_ledger (user_id, amount, reason) VALUES ('${U(1)}', 9000, 'voice_activity'), ('${U(1)}', 1000, 'daily_claim'), ('${U(1)}', 5000, 'admin_grant'), ('${U(1)}', -500, 'shop_purchase');`);
    eq(metric("descoin_earned", 10000), `${U(1)}=10000`, "earned, admin grants and spending left out");
    q(`INSERT INTO profile_views (profile_id, viewer_key) SELECT '${U(2)}', 'v' || (g % 100) FROM generate_series(1, 300) g;`);
    eq(metric("profile_viewers", 100), `${U(2)}=100`, "distinct viewers");
    q(`INSERT INTO stories (id, user_id) VALUES ('${U(701)}', '${U(3)}');
       INSERT INTO story_views (story_id, viewer_id) SELECT '${U(701)}', gen_random_uuid() FROM generate_series(1, 50);
       INSERT INTO story_views (story_id, viewer_id) VALUES ('${U(701)}', '${U(3)}');`);
    eq(metric("story_reach", 50), `${U(3)}=50`, "own views left out");
    eq(metric("stories", 1), `${U(3)}=1`, "stories");
    q(`INSERT INTO user_active_days (user_id, day) SELECT '${U(2)}', d::date FROM generate_series('2026-11-01'::date, '2026-11-30'::date, '1 day') d;`);
    eq(metric("active_days", 30), `${U(2)}=30`, "active days");
    q(`INSERT INTO daily_tasks (user_id, day, done_at) SELECT '${U(3)}', current_date, now() FROM generate_series(1, 50);
       INSERT INTO daily_tasks (user_id, day, done_at) VALUES ('${U(3)}', current_date, NULL);`);
    eq(metric("daily_tasks", 50), `${U(3)}=50`, "finished tasks only");
    q(`INSERT INTO passkey_credentials (user_id, suspended_at) VALUES ('${U(1)}', now());
       UPDATE users SET totp_enabled_at = now() WHERE id = '${U(2)}';`);
    eq(metric("secured", 1), `${U(2)}=1`, "TOTP counts, a suspended passkey does not");
    q(`INSERT INTO reactions (user_id) SELECT '${U(1)}' FROM generate_series(1, 500); INSERT INTO polls (creator_id) SELECT '${U(2)}' FROM generate_series(1, 5);`);
    eq(metric("reactions", 500), `${U(1)}=500`, "reactions");
    eq(metric("polls", 5), `${U(2)}=5`, "polls");
    eq(metric("no_such_metric"), "", "unknown metric = nothing");

    // ---- progress: every counter for one person ---------------------------------------------------
    const prog = pg.json(url, `SELECT auto_badge_progress('${U(1)}');`);
    eq([prog.messages, prog.friends, prog.equipped_items, prog.voice_seconds, prog.stories], [1000, 25, 5, 61200, 0], "progress values");
    eq(R.progressOf(R.ruleById("mikrofonisindi"), prog), { have: 10, need: 10 }, "hours shown, capped at need");
    eq(R.progressOf(R.ruleById("sosyalkelebek"), prog), { have: 25, need: 25 }, "friends");
    eq(R.progressOf(R.ruleById("mahallemuhtari"), prog), { have: 25, need: 100 }, "18/25 style");
    eq(pg.json(url, "SELECT auto_badge_progress(NULL);"), {}, "no person, nothing");

    // ---- a real automatic grant of a new badge ----------------------------------------------------
    let r = await pg.rpc(url, "special_badge_auto_grant", { p_badge_id: "cenedusuk", p_items: [{ u: U(1), r: { key: "badges.auto.cenedusuk", vars: { count: 1000 } } }] });
    eq([r.ok, r.error], [false, "rule_disabled"], "off until switched on");
    q("UPDATE auto_badge_rules SET enabled = true WHERE badge_id = 'cenedusuk'");
    r = await pg.rpc(url, "special_badge_auto_grant", { p_badge_id: "cenedusuk", p_items: [{ u: U(1), r: { key: "badges.auto.cenedusuk", vars: { count: 1000 } } }] });
    eq([r.ok, r.granted], [true, 1], "granted");
    // Promo codes cannot hand out a new badge; admins can.
    r = await pg.rpc(url, "special_badge_grant", { p_user_id: U(2), p_badge_id: "vip", p_source: "promo" });
    eq([r.ok, r.error], [false, "admin_only"], "promo refused");
    r = await pg.rpc(url, "special_badge_grant", { p_user_id: U(2), p_badge_id: "vip", p_source: "admin" });
    eq([r.ok, r.granted], [true, true], "admin grant");
    r = await pg.rpc(url, "special_badge_grant", { p_user_id: U(1), p_badge_id: "yilinoyuncusu", p_source: "admin" });
    eq(r.granted, true, "Yılın Oyuncusu to one person");
    r = await pg.rpc(url, "special_badge_grant", { p_user_id: U(2), p_badge_id: "yilinoyuncusu", p_source: "admin" });
    eq([r.ok, r.error], [false, "taken"], "a second holder is refused");
    console.log("moreBadges.db.test.cjs: ok");
  } finally {
    db.drop();
  }
}

run().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
