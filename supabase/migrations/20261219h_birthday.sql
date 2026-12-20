-- Doğum günü, owner pick draft B "Kutlama kartı" (19 Dec 2026, docs/design/birthday/).
-- Additive only: three new tables, nothing else changes. The date itself stays where sign-up
-- puts it (public.users.birth_date, lib/ageGate.js).
-- Code: frontend/backend/lib/birthdays/* (model, store, service, notify), routes/birthdays.js
-- mounted at /api/birthdays.
-- Rules: only accepted friends ever see a birthday, and only when its owner chose "Arkadaşlar"
-- (default "Kimse" until the first-open question is answered); the year only with show_year;
-- never in public profile payloads. "Today" is the person's day in Europe/Istanbul; a 29 February
-- birthday is on 28 February in other years. One notice per friend birthday per day (09:00
-- Istanbul, opsJobs birthdayNotify, claimed in birthday_notices).
-- Before this migration: GET /api/birthdays answers ready:false (the apps show nothing), writes
-- answer 503 not_ready.
-- Every table is read and written by the backend (service role) only: RLS on, no policies,
-- no anon / authenticated access.
-- Reverse: drop table public.birthday_notices; drop table public.birthday_wishes;
--          drop table public.birthday_settings;

-- 1) Who sees my birthday. visibility 'none' until the person answers the first-open sheet
--    (asked_at set by that answer); muted_ids = friends whose birthday reminders I turned off.
CREATE TABLE IF NOT EXISTS public.birthday_settings (
  user_id     uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  visibility  text NOT NULL DEFAULT 'none' CHECK (visibility IN ('friends', 'none')),
  show_year   boolean NOT NULL DEFAULT false,
  asked_at    timestamptz,
  muted_ids   uuid[] NOT NULL DEFAULT '{}'::uuid[] CHECK (cardinality(muted_ids) <= 500),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS birthday_settings_visible ON public.birthday_settings (user_id) WHERE visibility = 'friends';

-- 2) Incoming celebrations of one birthday (owner_id, day = the Istanbul date it was celebrated).
--    kind card = the Kutlama kartı DM (message_id), message = a typed wish DM, gift = a Market 2.0
--    gift (gift_id, item_id). One card and one message per friend per day; one row per gift.
CREATE TABLE IF NOT EXISTS public.birthday_wishes (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id      uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  from_user_id  uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  day           date NOT NULL,
  kind          text NOT NULL CHECK (kind IN ('card', 'message', 'gift')),
  message_id    text CHECK (message_id IS NULL OR length(message_id) <= 64),
  gift_id       text CHECK (gift_id IS NULL OR length(gift_id) <= 64),
  item_id       text CHECK (item_id IS NULL OR length(item_id) <= 120),
  note          text CHECK (note IS NULL OR length(note) <= 200),
  created_at    timestamptz NOT NULL DEFAULT now(),
  CHECK (owner_id <> from_user_id)
);
CREATE UNIQUE INDEX IF NOT EXISTS birthday_wishes_once ON public.birthday_wishes (owner_id, from_user_id, day, kind) WHERE kind IN ('card', 'message');
CREATE UNIQUE INDEX IF NOT EXISTS birthday_wishes_gift ON public.birthday_wishes (gift_id) WHERE gift_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS birthday_wishes_owner_day ON public.birthday_wishes (owner_id, day);
CREATE INDEX IF NOT EXISTS birthday_wishes_from ON public.birthday_wishes (from_user_id);

-- 3) Morning notices: one row per (birthday person, friend, day) claims the notice once.
CREATE TABLE IF NOT EXISTS public.birthday_notices (
  owner_id   uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  friend_id  uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  day        date NOT NULL,
  sent_at    timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, friend_id, day)
);
CREATE INDEX IF NOT EXISTS birthday_notices_day ON public.birthday_notices (day);

ALTER TABLE public.birthday_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.birthday_wishes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.birthday_notices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.birthday_settings FROM anon, authenticated;
REVOKE ALL ON TABLE public.birthday_wishes FROM anon, authenticated;
REVOKE ALL ON TABLE public.birthday_notices FROM anon, authenticated;
GRANT ALL ON TABLE public.birthday_settings TO service_role;
GRANT ALL ON TABLE public.birthday_wishes TO service_role;
GRANT ALL ON TABLE public.birthday_notices TO service_role;
