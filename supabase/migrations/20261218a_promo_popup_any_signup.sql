-- Promo kodları: popup'ta kayıt tarihi engeli kaldırıldı (2026-12-18). Only CREATE OR REPLACE of
-- one function; no table or data change. Safe to run more than once.
--
-- Before: 'all' / 'active_7d' popups never reached accounts created after the code.
-- Now: they reach every account that can redeem the code now. New: the popup also waits until the
-- account meets min_account_age_days, so it never offers a code that promo_redeem would refuse
-- with 'age'. Snooze/seen rules, 'selected' and 'none' are unchanged.

CREATE OR REPLACE FUNCTION public.promo_popup_for(p_user_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  SELECT jsonb_build_object(
           'id', c.id, 'code', c.code_norm, 'message', c.message,
           'reward', public.promo_reward_json(c), 'expiresAt', c.expires_at)
    FROM public.promo_codes c
    JOIN public.users u ON u.id = p_user_id
    LEFT JOIN public.promo_popup_seen s ON s.code_id = c.id AND s.user_id = p_user_id
   WHERE c.active
     AND c.popup_audience <> 'none'
     AND c.starts_at <= now()
     AND (c.expires_at IS NULL OR c.expires_at > now())
     AND (c.max_uses IS NULL OR c.used_count < c.max_uses)
     AND coalesce(u.is_banned, false) = false AND u.deleted_at IS NULL
     AND (c.reward_type <> 'special_badge' OR public.promo_badges_available())
     AND NOT EXISTS (SELECT 1 FROM public.promo_redemptions r WHERE r.code_id = c.id AND r.user_id = p_user_id)
     -- the account must be old enough to redeem it, or the popup would offer a code that fails
     AND (c.min_account_age_days = 0
          OR (u.created_at::timestamp AT TIME ZONE 'UTC') <= now() - make_interval(days => c.min_account_age_days))
     AND (
       c.popup_audience = 'all'
       OR (c.popup_audience = 'active_7d'
           AND (coalesce(u.last_seen, u.created_at)::timestamp AT TIME ZONE 'UTC') > now() - interval '7 days')
       OR (c.popup_audience = 'selected' AND EXISTS (
             SELECT 1 FROM public.promo_popup_targets t WHERE t.code_id = c.id AND t.user_id = p_user_id))
     )
     AND (s.code_id IS NULL OR (s.snoozed_until IS NOT NULL AND s.snoozed_until <= now() AND s.shown_count < 2))
   ORDER BY c.created_at DESC
   LIMIT 1;
$$;

REVOKE ALL ON FUNCTION public.promo_popup_for(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.promo_popup_for(uuid) TO service_role;
