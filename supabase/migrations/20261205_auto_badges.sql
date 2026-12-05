-- Automatic special badges (Dec 2026, owner request): some catalog badges whose description is
-- a measurable condition ("29 Ekim'de çevrimiçi olanlar", "İlk sesli aramasını yapanlar", ...)
-- are given by the server when the person meets it. The rules live in code
-- (frontend/backend/lib/autoBadges/rules.js); this migration only adds what the database must
-- enforce: a per-rule on/off switch (default OFF), the 'auto' grant source, the reason shown in
-- the "Rozet kazandın" popup, and one batched grant function that never gives a badge twice and
-- never gives back a badge an admin took away.
--
-- Additive and idempotent: a new table, a new column, a widened CHECK (old values stay valid),
-- one new function and two functions replaced with the same contract plus an extra source /
-- JSON key. Nothing is granted by this file: every rule starts disabled. Service role only.

-- 1) The 'auto' source (only widens the allowed values).
ALTER TABLE public.user_special_badges DROP CONSTRAINT IF EXISTS user_special_badges_source_check;
ALTER TABLE public.user_special_badges
  ADD CONSTRAINT user_special_badges_source_check CHECK (source IN ('promo', 'admin', 'auto'));

-- 2) Why an automatic badge arrived: { "key": "badges.auto.ekim29", "vars": { "year": 2026 } }.
ALTER TABLE public.user_special_badges ADD COLUMN IF NOT EXISTS auto_reason jsonb;

-- 3) One switch per rule. A badge with no row (or enabled = false) is never given automatically.
CREATE TABLE IF NOT EXISTS public.auto_badge_rules (
  badge_id      text PRIMARY KEY REFERENCES public.special_badges(id) ON DELETE CASCADE,
  enabled       boolean NOT NULL DEFAULT false,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  updated_by    uuid REFERENCES public.users(id) ON DELETE SET NULL,
  last_run_at   timestamptz,
  last_granted  integer NOT NULL DEFAULT 0 CHECK (last_granted >= 0),
  total_granted integer NOT NULL DEFAULT 0 CHECK (total_granted >= 0)
);
ALTER TABLE public.auto_badge_rules ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.auto_badge_rules FROM anon, authenticated;
GRANT ALL ON public.auto_badge_rules TO service_role;

INSERT INTO public.auto_badge_rules (badge_id, enabled)
SELECT id, false FROM public.special_badges
 WHERE id IN ('ekim29', 'yilbasi26', 'yil1', 'ilkarama', 'hergun', 'dost', 'ilk100', 'saat1000', 'gece')
ON CONFLICT (badge_id) DO NOTHING;

-- 4) special_badge_grant: same body as 20261026_special_badges.sql, 'auto' accepted as a source.
CREATE OR REPLACE FUNCTION public.special_badge_grant(
  p_user_id uuid, p_badge_id text, p_source text, p_actor_id uuid DEFAULT NULL,
  p_note text DEFAULT NULL, p_promo_code_id uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_badge public.special_badges%ROWTYPE;
  v_serial integer;
  v_id uuid;
  v_live integer;
BEGIN
  IF p_source NOT IN ('promo', 'admin', 'auto') THEN
    RETURN jsonb_build_object('ok', false, 'error', 'source');
  END IF;
  SELECT * INTO v_badge FROM public.special_badges WHERE id = p_badge_id FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'badge_not_found'); END IF;
  IF NOT v_badge.active THEN RETURN jsonb_build_object('ok', false, 'error', 'badge_inactive'); END IF;
  IF p_source = 'promo' AND v_badge.grant_mode = 'admin_only' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'admin_only');
  END IF;
  PERFORM 1 FROM public.users WHERE id = p_user_id AND deleted_at IS NULL;
  IF NOT FOUND THEN RETURN jsonb_build_object('ok', false, 'error', 'user_not_found'); END IF;

  PERFORM 1 FROM public.user_special_badges
   WHERE user_id = p_user_id AND badge_id = p_badge_id AND revoked_at IS NULL;
  IF FOUND THEN RETURN jsonb_build_object('ok', true, 'granted', false, 'error', 'owned'); END IF;

  IF v_badge.max_holders IS NOT NULL THEN
    -- A deleted account gives a limited badge back before anyone else is refused.
    UPDATE public.user_special_badges b
       SET revoked_at = now(), revoke_reason = 'account_deleted', equipped = false, revoke_notified_at = now()
      FROM public.users u
     WHERE b.badge_id = p_badge_id AND b.revoked_at IS NULL AND u.id = b.user_id AND u.deleted_at IS NOT NULL;
    SELECT count(*) INTO v_live FROM public.user_special_badges WHERE badge_id = p_badge_id AND revoked_at IS NULL;
    IF v_live >= v_badge.max_holders THEN
      RETURN jsonb_build_object('ok', false, 'error', 'taken');
    END IF;
    -- Limited badges reuse the lowest free number (#001 is always serial 1).
    SELECT min(s) INTO v_serial FROM generate_series(1, v_badge.max_holders) s
     WHERE NOT EXISTS (SELECT 1 FROM public.user_special_badges
                        WHERE badge_id = p_badge_id AND serial = s AND revoked_at IS NULL);
  ELSE
    -- Unlimited badges count up and never reuse a number.
    SELECT coalesce(max(serial), 0) + 1 INTO v_serial FROM public.user_special_badges WHERE badge_id = p_badge_id;
  END IF;

  INSERT INTO public.user_special_badges (user_id, badge_id, serial, source, promo_code_id, granted_by, note)
  VALUES (p_user_id, p_badge_id, v_serial, p_source, p_promo_code_id, p_actor_id, nullif(btrim(coalesce(p_note, '')), ''))
  RETURNING id INTO v_id;
  INSERT INTO public.special_badge_audit (action, badge_id, user_id, actor_id, serial, source, promo_code_id, note)
  VALUES ('grant', p_badge_id, p_user_id, p_actor_id, v_serial, p_source, p_promo_code_id, nullif(btrim(coalesce(p_note, '')), ''));
  RETURN jsonb_build_object('ok', true, 'granted', true, 'serial', v_serial, 'id', v_id);
END;
$$;

-- 5) Batched automatic grant. p_items = [{ "u": "<user uuid>", "r": { "key": ..., "vars": {...} } }, ...]
--    (at most 200 per call). Per person: skipped when the account is deleted or banned, or ANY
--    row exists for (person, badge): a live one ('owned') or one that was taken back ('revoked':
--    an automatic rule never gives it again). The whole call is refused while the rule is off.
--    A full limited badge stops the batch ('taken'). New rows keep notified_at NULL, so the
--    usual deferred delivery (special_badge_pending) shows them.
--    Returns { ok, granted, error?, results: [{ u, granted, serial?, rowId?, error? }] }.
CREATE OR REPLACE FUNCTION public.special_badge_auto_grant(p_badge_id text, p_items jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SET search_path = public, pg_temp
AS $$
DECLARE
  v_item jsonb;
  v_user uuid;
  v_res jsonb;
  v_out jsonb := '[]'::jsonb;
  v_count integer := 0;
  v_granted integer := 0;
BEGIN
  PERFORM 1 FROM public.auto_badge_rules WHERE badge_id = p_badge_id AND enabled;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'error', 'rule_disabled', 'granted', 0, 'results', '[]'::jsonb);
  END IF;
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' THEN
    RETURN jsonb_build_object('ok', false, 'error', 'invalid_input', 'granted', 0, 'results', '[]'::jsonb);
  END IF;

  FOR v_item IN SELECT value FROM jsonb_array_elements(p_items) LOOP
    v_count := v_count + 1;
    EXIT WHEN v_count > 200;
    IF coalesce(v_item->>'u', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
      v_out := v_out || jsonb_build_array(jsonb_build_object('u', v_item->>'u', 'granted', false, 'error', 'invalid_input'));
      CONTINUE;
    END IF;
    v_user := (v_item->>'u')::uuid;

    PERFORM 1 FROM public.users WHERE id = v_user AND deleted_at IS NULL AND NOT coalesce(is_banned, false);
    IF NOT FOUND THEN
      v_out := v_out || jsonb_build_array(jsonb_build_object('u', v_user, 'granted', false, 'error', 'user_not_found'));
      CONTINUE;
    END IF;
    PERFORM 1 FROM public.user_special_badges WHERE user_id = v_user AND badge_id = p_badge_id AND revoked_at IS NOT NULL;
    IF FOUND THEN
      v_out := v_out || jsonb_build_array(jsonb_build_object('u', v_user, 'granted', false, 'error', 'revoked'));
      CONTINUE;
    END IF;

    v_res := public.special_badge_grant(v_user, p_badge_id, 'auto', NULL, NULL, NULL);
    IF coalesce((v_res->>'granted')::boolean, false) THEN
      UPDATE public.user_special_badges
         SET auto_reason = CASE WHEN jsonb_typeof(v_item->'r') = 'object' THEN v_item->'r' ELSE NULL END
       WHERE id = (v_res->>'id')::uuid;
      v_granted := v_granted + 1;
      v_out := v_out || jsonb_build_array(jsonb_build_object('u', v_user, 'granted', true,
                 'serial', (v_res->>'serial')::int, 'rowId', v_res->>'id'));
    ELSE
      v_out := v_out || jsonb_build_array(jsonb_build_object('u', v_user, 'granted', false,
                 'error', coalesce(v_res->>'error', 'unknown')));
      EXIT WHEN v_res->>'error' IN ('taken', 'badge_inactive', 'badge_not_found');
    END IF;
  END LOOP;

  IF v_granted > 0 THEN
    UPDATE public.auto_badge_rules SET total_granted = total_granted + v_granted WHERE badge_id = p_badge_id;
  END IF;
  RETURN jsonb_build_object('ok', true, 'granted', v_granted, 'results', v_out);
END;
$$;

-- 6) Deferred popups: same contract, granted items also carry the automatic reason and the
--    grant time (a badge given while the app was closed opens as a closed card).
CREATE OR REPLACE FUNCTION public.special_badge_pending(p_user_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
    'granted', coalesce((SELECT jsonb_agg(jsonb_build_object('rowId', b.id, 'id', b.badge_id, 'serial', b.serial, 'via', b.source,
                                  'from', CASE WHEN g.id IS NULL THEN NULL ELSE jsonb_build_object('id', g.id, 'username', g.username) END,
                                  'autoReason', b.auto_reason, 'at', b.granted_at)
                                  ORDER BY b.granted_at)
                           FROM public.user_special_badges b LEFT JOIN public.users g ON g.id = b.granted_by
                          WHERE b.user_id = p_user_id AND b.notified_at IS NULL AND b.revoked_at IS NULL), '[]'::jsonb),
    'revoked', coalesce((SELECT jsonb_agg(jsonb_build_object('rowId', b.id, 'id', b.badge_id, 'serial', b.serial, 'reason', b.revoke_reason)
                                  ORDER BY b.revoked_at)
                           FROM public.user_special_badges b
                          WHERE b.user_id = p_user_id AND b.revoked_at IS NOT NULL AND b.revoke_notified_at IS NULL), '[]'::jsonb));
$$;

REVOKE ALL ON FUNCTION public.special_badge_grant(uuid, text, text, uuid, text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.special_badge_auto_grant(text, jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.special_badge_pending(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.special_badge_grant(uuid, text, text, uuid, text, uuid) TO service_role;
GRANT EXECUTE ON FUNCTION public.special_badge_auto_grant(text, jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION public.special_badge_pending(uuid) TO service_role;
