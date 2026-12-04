-- DM serisi + Dürt (Dec 2026, owner rules). Additive only.
-- Code: frontend/backend/lib/dmStreaks/*.js, routes/dmStreaks.js, socket/handlers.js (dm:send poke).
--
-- Every pair of friends who DM each other has one row in public.shared_streaks (the table of the
-- old opt-in "Ortak seri", which had no rows in production). A day counts when both wrote on the
-- same Europe/Istanbul calendar day (messages and pokes). The row is moved only by the
-- functions below (row lock), so two backend nodes never count a day twice or pay a milestone
-- twice. Before this migration the backend answers ready:false and counts nothing.

-- 1) Pair row: new columns.
ALTER TABLE public.shared_streaks
  ADD COLUMN IF NOT EXISTS started_on date,
  ADD COLUMN IF NOT EXISTS milestones integer[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS broken_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS broken_last_day date,
  ADD COLUMN IF NOT EXISTS broken_started_on date,
  ADD COLUMN IF NOT EXISTS restore_until timestamptz,
  ADD COLUMN IF NOT EXISTS restored_total integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS risk_notified_day date,
  ADD COLUMN IF NOT EXISTS break_notified_day date,
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

CREATE INDEX IF NOT EXISTS shared_streaks_live_last_day ON public.shared_streaks (last_day) WHERE count > 0;
CREATE INDEX IF NOT EXISTS shared_streaks_restore_until ON public.shared_streaks (restore_until) WHERE restore_until IS NOT NULL;

-- 2) Per person: longest streak, privacy / notification switches, free restores this month.
CREATE TABLE IF NOT EXISTS public.dm_streak_users (
  user_id        uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  best           integer NOT NULL DEFAULT 0 CHECK (best >= 0),
  best_with      uuid REFERENCES public.users(id) ON DELETE SET NULL,
  show_best      boolean NOT NULL DEFAULT true,
  notify_risk    boolean NOT NULL DEFAULT true,
  notify_break   boolean NOT NULL DEFAULT true,
  restore_month  text CHECK (restore_month IS NULL OR restore_month ~ '^[0-9]{4}-[0-9]{2}$'),
  restores_used  integer NOT NULL DEFAULT 0 CHECK (restores_used >= 0),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

-- 3) Restore log (who restored which pair, free or paid).
CREATE TABLE IF NOT EXISTS public.dm_streak_restores (
  id          bigserial PRIMARY KEY,
  user_a      uuid NOT NULL,
  user_b      uuid NOT NULL,
  user_id     uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  count       integer NOT NULL,
  paid        boolean NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS dm_streak_restores_user ON public.dm_streak_restores (user_id, created_at DESC);

ALTER TABLE public.dm_streak_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.dm_streak_restores ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.dm_streak_users, public.dm_streak_restores FROM anon, authenticated;
REVOKE ALL ON SEQUENCE public.dm_streak_restores_id_seq FROM anon, authenticated;

-- 4) DesCoin ledger reasons: milestone rewards and paid restores. Widen only, the same reading
--    as 20261125d_bug_hunter.sql (ARRAY form, '{...}' literal form, reasons already in the ledger).
DO $$
DECLARE
  def text;
  reasons text[];
  lit text;
BEGIN
  SELECT pg_get_constraintdef(oid) INTO def FROM pg_constraint
   WHERE conname = 'descoin_ledger_reason_check' AND conrelid = 'public.descoin_ledger'::regclass;
  IF def IS NULL THEN
    RETURN;
  END IF;
  lit := (regexp_match(def, '''\{([^}]*)\}'''))[1];
  IF lit IS NOT NULL THEN
    reasons := string_to_array(replace(lit, '"', ''), ',');
  ELSE
    SELECT array_agg(DISTINCT m[1]) INTO reasons FROM regexp_matches(def, '''([a-z_]+)''', 'g') AS m;
  END IF;
  reasons := coalesce(reasons, ARRAY[]::text[]);
  IF reasons @> ARRAY['dm_streak_milestone', 'dm_streak_restore']::text[] THEN
    RETURN;
  END IF;
  SELECT array_agg(DISTINCT r ORDER BY r) INTO reasons FROM (
    SELECT unnest(reasons) AS r
    UNION SELECT unnest(ARRAY[
      'voice_activity', 'screenshare_activity', 'message_activity', 'shop_purchase', 'shop_refund',
      'admin_grant', 'admin_revoke', 'referral_invite', 'referral_welcome', 'referral_milestone',
      'referral_revoke', 'daily_claim', 'streak_bonus', 'promo', 'premium_gift', 'reconcile_adjust',
      'onboarding_reward', 'dm_streak_milestone', 'dm_streak_restore'])
    UNION SELECT DISTINCT reason FROM public.descoin_ledger WHERE reason IS NOT NULL
  ) s WHERE r ~ '^[a-z_]{2,40}$';
  ALTER TABLE public.descoin_ledger DROP CONSTRAINT descoin_ledger_reason_check;
  EXECUTE format(
    'ALTER TABLE public.descoin_ledger ADD CONSTRAINT descoin_ledger_reason_check CHECK (reason = ANY (%L::text[])) NOT VALID',
    reasons
  );
  ALTER TABLE public.descoin_ledger VALIDATE CONSTRAINT descoin_ledger_reason_check;
END $$;

-- 5) Special badges for 100 / 500 / 1000 days (server grant only, never a promo code).
INSERT INTO public.special_badges (id, no, name, tier, description, grant_mode, max_holders) VALUES
  ('seri100', 39, 'Seri 100', 'nadir', 'Bir arkadaşıyla 100 gün aralıksız yazışanlar.', 'admin_only', NULL),
  ('seri500', 40, 'Seri 500', 'epik', 'Bir arkadaşıyla 500 gün aralıksız yazışanlar.', 'admin_only', NULL),
  ('seri1000', 41, 'Seri 1000', 'efsanevi', 'Bir arkadaşıyla 1000 gün aralıksız yazışanlar.', 'admin_only', NULL)
ON CONFLICT (id) DO UPDATE SET
  no = EXCLUDED.no, name = EXCLUDED.name, tier = EXCLUDED.tier, description = EXCLUDED.description,
  grant_mode = EXCLUDED.grant_mode, max_holders = EXCLUDED.max_holders;

-- Shared helpers ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.dm_streak_milestone_list()
RETURNS integer[] LANGUAGE sql IMMUTABLE AS $$
  SELECT ARRAY[3, 7, 14, 30, 50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000]::integer[]
$$;

-- When a broken streak can no longer be restored: 48 hours after the day it broke began
-- (the chain breaks at 00:00 Istanbul two days after the last completed day).
CREATE OR REPLACE FUNCTION public.dm_streak_restore_deadline(p_last_day date)
RETURNS timestamptz LANGUAGE sql IMMUTABLE AS $$
  SELECT ((p_last_day + 2)::timestamp AT TIME ZONE 'Europe/Istanbul') + interval '48 hours'
$$;

CREATE OR REPLACE FUNCTION public.dm_streak_bump_best(p_user uuid, p_count integer, p_with uuid)
RETURNS void LANGUAGE sql SET search_path = public, pg_temp AS $$
  INSERT INTO public.dm_streak_users (user_id, best, best_with, updated_at)
  VALUES (p_user, p_count, p_with, now())
  ON CONFLICT (user_id) DO UPDATE SET
    best_with = CASE WHEN EXCLUDED.best > public.dm_streak_users.best THEN EXCLUDED.best_with ELSE public.dm_streak_users.best_with END,
    best = greatest(public.dm_streak_users.best, EXCLUDED.best),
    updated_at = now()
$$;

-- A message (or a poke) from p_from to p_to on Istanbul day p_day. Returns the pair state and,
-- when this message completed the day, the milestone reached (paid once per pair, ever).
CREATE OR REPLACE FUNCTION public.dm_streak_note(p_from uuid, p_to uuid, p_day date)
RETURNS jsonb LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  v_a uuid;
  v_b uuid;
  v_side text;
  r public.shared_streaks%ROWTYPE;
  v_completed boolean := false;
  v_ms integer := NULL;
BEGIN
  IF p_from IS NULL OR p_to IS NULL OR p_from = p_to OR p_day IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_input');
  END IF;
  v_a := least(p_from, p_to);
  v_b := greatest(p_from, p_to);
  v_side := CASE WHEN p_from = v_a THEN 'a' ELSE 'b' END;

  INSERT INTO public.shared_streaks (user_a, user_b, status, count, best, started_by)
  VALUES (v_a, v_b, 'active', 0, 0, p_from)
  ON CONFLICT (user_a, user_b) DO NOTHING;
  SELECT * INTO r FROM public.shared_streaks WHERE user_a = v_a AND user_b = v_b FOR UPDATE;

  IF (v_side = 'a' AND r.a_day = p_day) OR (v_side = 'b' AND r.b_day = p_day) THEN
    IF r.status <> 'active' THEN
      UPDATE public.shared_streaks SET status = 'active', updated_at = now() WHERE user_a = v_a AND user_b = v_b;
    END IF;
    RETURN jsonb_build_object('ok', true, 'repeat', true, 'userA', v_a, 'userB', v_b, 'count', r.count,
      'lastDay', r.last_day, 'aDay', r.a_day, 'bDay', r.b_day);
  END IF;

  -- The chain broke (no completed day yesterday): remember it for a restore.
  IF r.count > 0 AND r.last_day IS NOT NULL AND r.last_day < p_day - 1 THEN
    IF r.broken_last_day IS DISTINCT FROM r.last_day THEN
      r.broken_count := r.count;
      r.broken_last_day := r.last_day;
      r.broken_started_on := r.started_on;
      r.restore_until := public.dm_streak_restore_deadline(r.last_day);
    END IF;
    r.count := 0;
  END IF;

  IF v_side = 'a' THEN r.a_day := p_day; ELSE r.b_day := p_day; END IF;

  IF r.a_day = p_day AND r.b_day = p_day AND r.last_day IS DISTINCT FROM p_day THEN
    IF r.count > 0 AND r.last_day = p_day - 1 THEN
      r.count := r.count + 1;
    ELSE
      r.count := 1;
      r.started_on := p_day;
    END IF;
    r.last_day := p_day;
    r.best := greatest(r.best, r.count);
    v_completed := true;
    IF r.count = ANY (public.dm_streak_milestone_list()) AND NOT (r.count = ANY (r.milestones)) THEN
      r.milestones := r.milestones || r.count;
      v_ms := r.count;
    END IF;
  END IF;

  UPDATE public.shared_streaks SET
    status = 'active', count = r.count, best = r.best, last_day = r.last_day, a_day = r.a_day, b_day = r.b_day,
    started_on = r.started_on, milestones = r.milestones, broken_count = r.broken_count,
    broken_last_day = r.broken_last_day, broken_started_on = r.broken_started_on,
    restore_until = r.restore_until, updated_at = now()
  WHERE user_a = v_a AND user_b = v_b;

  IF v_completed THEN
    PERFORM public.dm_streak_bump_best(v_a, r.count, v_b);
    PERFORM public.dm_streak_bump_best(v_b, r.count, v_a);
  END IF;

  RETURN jsonb_build_object('ok', true, 'repeat', false, 'completed', v_completed, 'milestone', v_ms,
    'userA', v_a, 'userB', v_b, 'count', r.count, 'best', r.best, 'lastDay', r.last_day,
    'startedOn', r.started_on, 'aDay', r.a_day, 'bDay', r.b_day,
    'brokenCount', r.broken_count, 'restoreUntil', r.restore_until);
END;
$$;

-- Restore a broken streak (either person, within 48 hours). p_paid = the caller already charged
-- the DesCoin price; otherwise a free restore of this month is used, or 'payment_required'.
CREATE OR REPLACE FUNCTION public.dm_streak_restore(p_user uuid, p_peer uuid, p_today date, p_month text, p_free_limit integer, p_paid boolean)
RETURNS jsonb LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  v_a uuid;
  v_b uuid;
  r public.shared_streaks%ROWTYPE;
  u public.dm_streak_users%ROWTYPE;
  v_used integer;
  v_free boolean;
  v_new integer;
  v_new_ms integer[] := '{}';
  m integer;
BEGIN
  IF p_user IS NULL OR p_peer IS NULL OR p_user = p_peer OR p_today IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_input');
  END IF;
  v_a := least(p_user, p_peer);
  v_b := greatest(p_user, p_peer);
  SELECT * INTO r FROM public.shared_streaks WHERE user_a = v_a AND user_b = v_b FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'not_restorable'); END IF;

  -- A break nobody has seen yet (no message, sweeper not run): book it first.
  IF r.count > 0 AND r.last_day IS NOT NULL AND r.last_day < p_today - 1 AND r.broken_last_day IS DISTINCT FROM r.last_day THEN
    r.broken_count := r.count;
    r.broken_last_day := r.last_day;
    r.broken_started_on := r.started_on;
    r.restore_until := public.dm_streak_restore_deadline(r.last_day);
    r.count := 0;
  END IF;

  IF r.broken_count <= 0 OR r.restore_until IS NULL OR r.restore_until <= now() THEN
    RETURN jsonb_build_object('ok', false, 'error', CASE WHEN r.broken_count > 0 THEN 'expired' ELSE 'not_restorable' END);
  END IF;

  INSERT INTO public.dm_streak_users (user_id) VALUES (p_user) ON CONFLICT (user_id) DO NOTHING;
  SELECT * INTO u FROM public.dm_streak_users WHERE user_id = p_user FOR UPDATE;
  v_used := CASE WHEN u.restore_month = p_month THEN u.restores_used ELSE 0 END;
  v_free := NOT p_paid AND v_used < greatest(0, coalesce(p_free_limit, 0));
  IF NOT p_paid AND NOT v_free THEN
    RETURN jsonb_build_object('ok', false, 'error', 'payment_required', 'used', v_used, 'freeLimit', p_free_limit);
  END IF;

  -- A new chain since the break joins the old one; otherwise the old one continues today.
  IF r.count > 0 AND r.started_on IS NOT NULL AND r.started_on > r.broken_last_day THEN
    v_new := r.broken_count + r.count;
  ELSE
    v_new := r.broken_count;
    r.last_day := p_today - 1;
  END IF;
  r.count := v_new;
  r.started_on := coalesce(r.broken_started_on, r.started_on);
  r.best := greatest(r.best, v_new);
  FOREACH m IN ARRAY public.dm_streak_milestone_list() LOOP
    IF m <= v_new AND NOT (m = ANY (r.milestones)) THEN
      r.milestones := r.milestones || m;
      v_new_ms := v_new_ms || m;
    END IF;
  END LOOP;

  UPDATE public.shared_streaks SET
    status = 'active', count = r.count, best = r.best, last_day = r.last_day, started_on = r.started_on,
    milestones = r.milestones, broken_count = 0, broken_last_day = r.broken_last_day,
    broken_started_on = NULL, restore_until = NULL, restored_total = r.restored_total + 1, updated_at = now()
  WHERE user_a = v_a AND user_b = v_b;

  IF v_free THEN
    UPDATE public.dm_streak_users SET restore_month = p_month, restores_used = v_used + 1, updated_at = now() WHERE user_id = p_user;
  END IF;
  INSERT INTO public.dm_streak_restores (user_a, user_b, user_id, count, paid) VALUES (v_a, v_b, p_user, v_new, NOT v_free);
  PERFORM public.dm_streak_bump_best(v_a, v_new, v_b);
  PERFORM public.dm_streak_bump_best(v_b, v_new, v_a);

  RETURN jsonb_build_object('ok', true, 'free', v_free, 'count', v_new, 'milestones', to_jsonb(v_new_ms),
    'userA', v_a, 'userB', v_b, 'lastDay', r.last_day, 'startedOn', r.started_on);
END;
$$;

-- Sweeper (leader node, once a minute): pairs whose streak is alive but today is not done yet,
-- claimed once a day for the 21:00 "bitmek üzere" notice.
CREATE OR REPLACE FUNCTION public.dm_streak_claim_risk(p_today date, p_limit integer DEFAULT 200)
RETURNS jsonb LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE v jsonb;
BEGIN
  WITH due AS (
    SELECT user_a, user_b FROM public.shared_streaks
     WHERE count > 0 AND status = 'active' AND last_day = p_today - 1
       AND risk_notified_day IS DISTINCT FROM p_today
     ORDER BY count DESC
     LIMIT greatest(1, least(coalesce(p_limit, 200), 1000))
     FOR UPDATE SKIP LOCKED
  ), upd AS (
    UPDATE public.shared_streaks s SET risk_notified_day = p_today
      FROM due WHERE s.user_a = due.user_a AND s.user_b = due.user_b
    RETURNING s.user_a, s.user_b, s.count, s.a_day, s.b_day
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object('userA', user_a, 'userB', user_b, 'count', count,
    'aToday', a_day = p_today, 'bToday', b_day = p_today)), '[]'::jsonb) INTO v FROM upd;
  RETURN v;
END;
$$;

-- Sweeper: chains that broke at midnight. Books the break (restore window) and claims the notice.
CREATE OR REPLACE FUNCTION public.dm_streak_claim_breaks(p_today date, p_limit integer DEFAULT 200)
RETURNS jsonb LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE v jsonb;
BEGIN
  WITH due AS (
    SELECT user_a, user_b FROM public.shared_streaks
     WHERE count > 0 AND last_day < p_today - 1
     ORDER BY count DESC
     LIMIT greatest(1, least(coalesce(p_limit, 200), 1000))
     FOR UPDATE SKIP LOCKED
  ), upd AS (
    UPDATE public.shared_streaks s SET
      broken_count = s.count, broken_last_day = s.last_day, broken_started_on = s.started_on,
      restore_until = public.dm_streak_restore_deadline(s.last_day), count = 0,
      break_notified_day = p_today, updated_at = now()
      FROM due WHERE s.user_a = due.user_a AND s.user_b = due.user_b
    RETURNING s.user_a, s.user_b, s.broken_count, s.restore_until, s.status
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object('userA', user_a, 'userB', user_b, 'count', broken_count,
    'restoreUntil', restore_until, 'active', status = 'active')), '[]'::jsonb) INTO v FROM upd;
  RETURN v;
END;
$$;

REVOKE ALL ON FUNCTION public.dm_streak_note(uuid, uuid, date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.dm_streak_restore(uuid, uuid, date, text, integer, boolean) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.dm_streak_claim_risk(date, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.dm_streak_claim_breaks(date, integer) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.dm_streak_bump_best(uuid, integer, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dm_streak_note(uuid, uuid, date) TO service_role;
GRANT EXECUTE ON FUNCTION public.dm_streak_restore(uuid, uuid, date, text, integer, boolean) TO service_role;
GRANT EXECUTE ON FUNCTION public.dm_streak_claim_risk(date, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.dm_streak_claim_breaks(date, integer) TO service_role;
GRANT EXECUTE ON FUNCTION public.dm_streak_bump_best(uuid, integer, uuid) TO service_role;
