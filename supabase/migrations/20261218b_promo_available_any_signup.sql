-- Promo kodları: kayıt tarihi engeli kaldırıldı (2026-12-18). Only CREATE OR REPLACE of one
-- function; no table or data change. Safe to run more than once.
--
-- Before: 'all' / 'active_7d' codes were listed in "Kodlarım" only for accounts created BEFORE the
-- code, so someone who signed up while a code was still live never saw it there.
-- Now: every account that can redeem the code this minute sees it. All other rules stay as they
-- were: active, started, not expired, not full, once per account, min_account_age_days, frozen
-- wallet, badge still receivable, 'selected' targets only, 'none' never listed.
-- promo_redeem never had this check, so typing the code already worked; nothing changes there.

CREATE OR REPLACE FUNCTION public.promo_available_for(p_user_id uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path = public, pg_temp
AS $$
  WITH me AS (
    SELECT u.id,
           (u.created_at::timestamp AT TIME ZONE 'UTC') AS created_at,
           (coalesce(u.last_seen, u.created_at)::timestamp AT TIME ZONE 'UTC') AS last_seen,
           coalesce(u.descoin_frozen, false) AS frozen
      FROM public.users u
     WHERE u.id = p_user_id AND coalesce(u.is_banned, false) = false AND u.deleted_at IS NULL
  ),
  live AS (
    SELECT c.*,
           public.promo_reward_json(c) AS reward_json,
           (SELECT count(*) FROM public.promo_popup_targets t WHERE t.code_id = c.id) AS n_targets
      FROM public.promo_codes c, me
     WHERE c.active
       AND c.popup_audience IN ('all', 'active_7d', 'selected')
       AND c.starts_at <= now()
       AND (c.expires_at IS NULL OR c.expires_at > now())
       AND (c.max_uses IS NULL OR c.used_count < c.max_uses)
       AND (
         c.popup_audience = 'all'
         OR (c.popup_audience = 'active_7d' AND me.last_seen > now() - interval '7 days')
         OR (c.popup_audience = 'selected' AND EXISTS (
               SELECT 1 FROM public.promo_popup_targets t WHERE t.code_id = c.id AND t.user_id = me.id))
       )
       AND NOT (c.once_per_user AND EXISTS (
               SELECT 1 FROM public.promo_redemptions r WHERE r.code_id = c.id AND r.user_id = me.id))
       AND (c.min_account_age_days = 0 OR me.created_at <= now() - make_interval(days => c.min_account_age_days))
       AND NOT (c.reward_type IN ('descoin', 'shop_item') AND me.frozen)
       AND (c.reward_type <> 'shop_item' OR EXISTS (SELECT 1 FROM public.shop_items i WHERE i.id::text = c.reward_ref))
       AND (c.reward_type <> 'special_badge' OR public.promo_badge_receivable(me.id, c.reward_ref))
  ),
  rows AS (
    SELECT l.*,
           CASE WHEN l.popup_audience <> 'selected' THEN 'everyone'
                WHEN l.n_targets = 1 THEN 'personal' ELSE 'group' END AS scope,
           EXISTS (SELECT 1 FROM public.promo_available_seen s WHERE s.code_id = l.id AND s.user_id = p_user_id) AS seen
      FROM live l
     ORDER BY (l.popup_audience = 'selected' AND l.n_targets = 1) DESC,
              l.expires_at ASC NULLS LAST, l.created_at DESC
     LIMIT 50
  )
  SELECT jsonb_build_object(
    'items', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id', r.id,
        'code', r.code_norm,
        'scope', r.scope,
        'reward', r.reward_json,
        'message', r.message,
        'expiresAt', r.expires_at,
        'remaining', CASE WHEN r.max_uses IS NULL THEN NULL ELSE r.max_uses - r.used_count END,
        'seen', r.seen
      ) ORDER BY (r.scope = 'personal') DESC, r.expires_at ASC NULLS LAST, r.created_at DESC) FROM rows r), '[]'::jsonb),
    'count', (SELECT count(*) FROM rows),
    'unseen', (SELECT count(*) FROM rows WHERE NOT seen),
    'serverNow', now()
  );
$$;

REVOKE ALL ON FUNCTION public.promo_available_for(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.promo_available_for(uuid) TO service_role;
