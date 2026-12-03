-- Ayarlar › Gizlilik (Settings v4, draft B). Additive only.
--
-- 1. user_activity_settings.privacy may also be 'servers' ("Aktiviteni kimler görsün":
--    Arkadaşlar = friends, Sunucu üyeleri = servers, Kimse = hidden; the legacy 'only-me'
--    stays valid and reads as Kimse). Any older CHECK on the column is replaced.
-- 2. user_activity_settings.hidden_apps: "Asla paylaşılmayacak uygulamalar", detected
--    app / game names that never leave the device (desktop apps hold them back; the
--    server refuses to store or send them too). At most 50 (enforced by the API).
-- 3. users.typing_indicator: "Yazıyor göstergesi" (default on). Off: the server relays
--    none of this user's typing:start events.
-- 4. users.error_reports: "Hata raporlarını gönder" (default on). Off: /api/errors keeps
--    none of this account's reports; the apps stop sending them.
--
-- Rules: frontend/backend/lib/privacyRules.mjs. The backend works before this runs:
-- hidden_apps reads as empty, both switches read as on, saving them answers not_ready and
-- the 'servers' choice is refused (the tab disables those controls).
-- No new table: both tables keep their RLS and grants (service role only).

alter table public.user_activity_settings
  add column if not exists hidden_apps text[] not null default '{}';

do $$
declare c record;
begin
  for c in
    select con.conname
    from pg_constraint con
    join pg_attribute att on att.attrelid = con.conrelid and att.attnum = any (con.conkey)
    where con.conrelid = 'public.user_activity_settings'::regclass
      and con.contype = 'c'
      and att.attname = 'privacy'
  loop
    execute format('alter table public.user_activity_settings drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.user_activity_settings
  add constraint user_activity_settings_privacy_check
  check (privacy is null or privacy in ('friends', 'servers', 'only-me', 'hidden'));

alter table public.user_activity_settings
  drop constraint if exists user_activity_settings_hidden_apps_cap;
alter table public.user_activity_settings
  add constraint user_activity_settings_hidden_apps_cap
  check (coalesce(array_length(hidden_apps, 1), 0) <= 50);

alter table public.users
  add column if not exists typing_indicator boolean not null default true;

alter table public.users
  add column if not exists error_reports boolean not null default true;
