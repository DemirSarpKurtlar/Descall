-- Yönetici Paneli › Analitik (Dec 2026 admin gap analysis item 7).
-- GET /admin/analytics paged through 30 days of analytics_visitor_days on every open
-- (~36 PostgREST pages in production). This read-only helper returns the same totals in
-- one call: { total, ads, byDay: { "YYYY-MM-DD": n }, byCountry: { "<country>": n } }.
-- Additive: one function, nothing stored, no table changed. The backend falls back to the
-- old paged read until this is applied (lib/adminAnalytics.js).
-- The day filter uses the existing analytics_visitor_days_day_idx.

create or replace function public.admin_visitor_summary(p_since date)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  with v as (
    select
      d.day,
      coalesce(nullif(d.country, ''), 'unknown') as country,
      (coalesce(d.has_gclid, false) or coalesce(d.first_touch_source, '') = 'google_ads') as ads
    from public.analytics_visitor_days d
    where d.day >= p_since
  )
  select jsonb_build_object(
    'total', (select count(*) from v),
    'ads', (select count(*) from v where v.ads),
    'byDay', coalesce((select jsonb_object_agg(x.day::text, x.n) from (select day, count(*) as n from v group by day) x), '{}'::jsonb),
    'byCountry', coalesce((select jsonb_object_agg(y.country, y.n) from (select country, count(*) as n from v group by country) y), '{}'::jsonb)
  );
$$;

revoke all on function public.admin_visitor_summary(date) from public, anon, authenticated;
grant execute on function public.admin_visitor_summary(date) to service_role;
