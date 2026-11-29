-- "Bug Avcısı" for past bug reports (owner decision 29 Nov 2026 about the open question of
-- 20261125d_bug_hunter.sql's past candidates: "ver", give it).
--
-- Who: every person whose bug report was confirmed or resolved, by the same rules as the
-- read-only candidates list (frontend/backend/lib/bugHunter/candidates.js):
--   - a bug or security item (category 'bug' / 'security', or kind 'bug') from an account that
--     still exists, and
--   - resolved now, or resolved before it was closed (a system line in the thread), or a team
--     reply links to the fix (GitHub pull / commit, "PR #12", "commit abc1234", "3.8.1'de
--     düzeldi"), and
--   - never confirmed-then-undone ("not a real bug": a feedback_bug_reports row of any kind
--     takes the item out; a live first credit counts on its own line below).
--   People whose #11 was taken back before (an admin's take-back, a confirmation undo) are left
--   alone: the backfill never overrides a deliberate revoke.
-- What: the EXISTING special badge #11 "bughunter" (no catalog change), source 'admin' with no
-- actor and note 'bughunt:backfill', one special_badge_audit 'grant' row each. notified_at stays
-- NULL, so the sender sees the usual "badge arrived" popup on their next connect (the same
-- deferred path as the admin badge tools). No DesCoin and no severity: an admin's
-- "Gerçek bug olarak doğrula" still adds those. Someone with no counted bug gets one in
-- bug_hunter_levels.legacy_count (history that never pays), so the badge shows level I.
-- From now on the app does the same when an admin marks a bug report resolved
-- (lib/bugHunter/service.js awardOnResolved).
--
-- Additive and idempotent: INSERT ... ON CONFLICT DO NOTHING (the live (user, badge) index
-- makes a second run a no-op), levels only ever raised from zero. The badge row is locked like
-- special_badge_grant() does, so serial numbers cannot collide with a grant running at the
-- same time. Production (29 Nov 2026): 7 people, none holding #11 yet.

DO $$
DECLARE
  v_badge public.special_badges%ROWTYPE;
  v_base integer;
  v_uid uuid;
BEGIN
  IF to_regclass('public.user_feedback') IS NULL OR to_regclass('public.user_special_badges') IS NULL
     OR to_regclass('public.bug_hunter_levels') IS NULL OR to_regclass('public.feedback_bug_reports') IS NULL THEN
    RETURN;
  END IF;
  SELECT * INTO v_badge FROM public.special_badges WHERE id = 'bughunter' FOR UPDATE;
  IF NOT FOUND OR NOT v_badge.active THEN
    RETURN;
  END IF;

  -- user_feedback.user_id is text in production (uuid in older copies) and `kind` came later,
  -- so the row is read through to_jsonb.
  DROP TABLE IF EXISTS pg_temp.bh_backfill_people;
  CREATE TEMP TABLE bh_backfill_people ON COMMIT DROP AS
  WITH fb AS (
    SELECT f.id, to_jsonb(f) AS j FROM public.user_feedback f
  ), items AS (
    SELECT fb.j ->> 'user_id' AS uid, (fb.j ->> 'created_at')::timestamptz AS at
      FROM fb
     WHERE (fb.j ->> 'category' IN ('bug', 'security') OR fb.j ->> 'kind' = 'bug')
       AND coalesce(fb.j ->> 'user_id', '') <> ''
       AND NOT EXISTS (SELECT 1 FROM public.feedback_bug_reports b WHERE b.feedback_id = fb.id)
       AND (
         fb.j ->> 'status' = 'resolved'
         OR EXISTS (
           SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(fb.j -> 'admin_replies') = 'array' THEN fb.j -> 'admin_replies' ELSE '[]'::jsonb END) r
            WHERE r ->> 'type' = 'system'
              AND (r ->> 'status' = 'resolved' OR coalesce(r ->> 'text', '') ~ '(durumu Çözüldü yaptı|status to Resolved)'))
         OR EXISTS (
           SELECT 1 FROM jsonb_array_elements(CASE WHEN jsonb_typeof(fb.j -> 'admin_replies') = 'array' THEN fb.j -> 'admin_replies' ELSE '[]'::jsonb END) r
            WHERE coalesce(r ->> 'type', '') <> 'system' AND coalesce(r ->> 'isAdmin', 'true') <> 'false'
              AND coalesce(r ->> 'text', '') ~* '(github\.com/[^[:space:]/]+/[^[:space:]/]+/(pull|commit)/[0-9a-f]+|\yPR\s?#\d+|\ycommit\s+[0-9a-f]{7,40}\y|\y(v|s[üu]r[üu]m\s?)?\d+\.\d+\.\d+\y.{0,24}(d[üu]zel|fix|gideril))')
       )
    UNION ALL
    -- A live first credit should already hold #11; heals a grant step that failed.
    SELECT b.user_id::text, b.confirmed_at FROM public.feedback_bug_reports b
     WHERE b.undone_at IS NULL AND b.credit = 'first'
  )
  SELECT u.id AS user_id, min(i.at) AS since
    FROM items i
    JOIN public.users u ON u.id::text = i.uid AND u.deleted_at IS NULL
   WHERE NOT EXISTS (SELECT 1 FROM public.user_special_badges s
                      WHERE s.user_id = u.id AND s.badge_id = 'bughunter' AND s.revoked_at IS NOT NULL)
   GROUP BY u.id;

  IF v_badge.max_holders IS NULL THEN
    -- Unlimited badge: numbers count up and are never reused (as special_badge_grant does).
    SELECT coalesce(max(serial), 0) INTO v_base FROM public.user_special_badges WHERE badge_id = 'bughunter';
    WITH ins AS (
      INSERT INTO public.user_special_badges (user_id, badge_id, serial, source, granted_by, note)
      SELECT p.user_id, 'bughunter', v_base + row_number() OVER (ORDER BY p.since NULLS LAST, p.user_id), 'admin', NULL, 'bughunt:backfill'
        FROM bh_backfill_people p
       WHERE NOT EXISTS (SELECT 1 FROM public.user_special_badges s
                          WHERE s.user_id = p.user_id AND s.badge_id = 'bughunter' AND s.revoked_at IS NULL)
      ON CONFLICT DO NOTHING
      RETURNING user_id, serial
    )
    INSERT INTO public.special_badge_audit (action, badge_id, user_id, actor_id, serial, source, note)
    SELECT 'grant', 'bughunter', ins.user_id, NULL, ins.serial, 'admin', 'bughunt:backfill' FROM ins;
  ELSE
    -- A limited badge (not the case today): one grant at a time through the function.
    FOR v_uid IN SELECT user_id FROM bh_backfill_people ORDER BY since NULLS LAST, user_id LOOP
      PERFORM public.special_badge_grant(v_uid, 'bughunter', 'admin', NULL, 'bughunt:backfill', NULL);
    END LOOP;
  END IF;

  -- Level I for whoever has no counted bug yet; never lowers or doubles anything.
  INSERT INTO public.bug_hunter_levels (user_id, level, legacy_count, legacy_since, since, badge_granted_at)
  SELECT p.user_id, 1, 1, p.since, p.since,
         -- Only a badge this feature gave (not a promo / hand grant) counts as "granted here".
         (SELECT s.granted_at FROM public.user_special_badges s
           WHERE s.user_id = p.user_id AND s.badge_id = 'bughunter' AND s.revoked_at IS NULL AND s.note LIKE 'bughunt%' LIMIT 1)
    FROM bh_backfill_people p
   WHERE EXISTS (SELECT 1 FROM public.user_special_badges s
                  WHERE s.user_id = p.user_id AND s.badge_id = 'bughunter' AND s.revoked_at IS NULL)
  ON CONFLICT DO NOTHING;
  UPDATE public.bug_hunter_levels l
     SET legacy_count = 1, level = greatest(l.level, 1),
         legacy_since = coalesce(l.legacy_since, p.since), updated_at = now()
    FROM bh_backfill_people p
   WHERE l.user_id = p.user_id AND l.first_count = 0 AND l.legacy_count = 0
     AND EXISTS (SELECT 1 FROM public.user_special_badges s
                  WHERE s.user_id = p.user_id AND s.badge_id = 'bughunter' AND s.revoked_at IS NULL);
END $$;
