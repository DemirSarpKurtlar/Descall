-- In-app stories, owner pick draft B "Tam ekran" (15 Dec 2026, docs/design/in-app-stories/).
-- Additive only: four new tables, nothing else changes.
-- Code: frontend/backend/lib/stories/* (model, store, service, media, notify, sweep),
-- routes/stories.js mounted at /api/stories.
-- Rules: only accepted friends (and the owner) see a story, blocks either way hide it,
-- "Hikâyemi gizle" (hide_from) hides it from chosen friends; a story lives 24 hours, then the
-- sweeper (opsJobs storiesSweep) removes its media objects and the row. A story deleted by its
-- owner loses its media at once and stays as a tombstone (deleted_at, no media) until its
-- expiry, so the 40-a-day create limit still counts it.
-- Before this migration: GET /api/stories/* answers ready:false (the apps show nothing), writes
-- answer 503 not_ready.
-- Every table is read and written by the backend (service role) only: RLS on, no policies,
-- no anon / authenticated access.
-- Reverse: drop table public.story_views; drop table public.story_mutes;
--          drop table public.story_settings; drop table public.stories;

-- 1) Stories. media_path / thumb_path are objects in the private media-private bucket
--    (stories/<userId>/<storyId>.<ext>); body is the normalised per-kind content (server checked).
CREATE TABLE IF NOT EXISTS public.stories (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id      uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  kind         text NOT NULL CHECK (kind IN ('photo', 'video', 'text', 'streak', 'badge', 'now')),
  media_path   text CHECK (media_path IS NULL OR (media_path ~ '^stories/[A-Za-z0-9-]{1,64}/[A-Za-z0-9._-]{1,200}$')),
  thumb_path   text CHECK (thumb_path IS NULL OR (thumb_path ~ '^stories/[A-Za-z0-9-]{1,64}/[A-Za-z0-9._-]{1,200}$')),
  media_type   text CHECK (media_type IS NULL OR length(media_type) <= 64),
  width        integer CHECK (width IS NULL OR width BETWEEN 1 AND 10000),
  height       integer CHECK (height IS NULL OR height BETWEEN 1 AND 10000),
  duration_ms  integer CHECK (duration_ms IS NULL OR duration_ms BETWEEN 0 AND 120000),
  body         jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(body) = 'object' AND pg_column_size(body) <= 8192),
  created_at   timestamptz NOT NULL DEFAULT now(),
  expires_at   timestamptz NOT NULL,
  deleted_at   timestamptz,
  CHECK (expires_at > created_at AND expires_at <= created_at + interval '25 hours')
);
CREATE INDEX IF NOT EXISTS stories_user_expires ON public.stories (user_id, expires_at);
CREATE INDEX IF NOT EXISTS stories_expires ON public.stories (expires_at);

-- 2) Views (one row per viewer and story). reaction: a quick reaction key (Phosphor icon name,
--    lower case); replied: the viewer answered with a DM.
CREATE TABLE IF NOT EXISTS public.story_views (
  story_id   uuid NOT NULL REFERENCES public.stories(id) ON DELETE CASCADE,
  viewer_id  uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  viewed_at  timestamptz NOT NULL DEFAULT now(),
  reaction   text CHECK (reaction IS NULL OR reaction IN ('heart', 'fire', 'handsclapping', 'smileywink', 'sparkle', 'thumbsup')),
  replied    boolean NOT NULL DEFAULT false,
  PRIMARY KEY (story_id, viewer_id)
);
CREATE INDEX IF NOT EXISTS story_views_viewer ON public.story_views (viewer_id);

-- 3) "Hikâyelerini sessize al": the muted person's ring and strip balloon move to the end, no
--    notices. Nothing is hidden from the muted person.
CREATE TABLE IF NOT EXISTS public.story_mutes (
  user_id     uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  muted_id    uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, muted_id),
  CHECK (user_id <> muted_id)
);
CREATE INDEX IF NOT EXISTS story_mutes_muted ON public.story_mutes (muted_id);

-- 4) Per-person settings (Ayarlar > Gizlilik > Hikâyeler). The audience itself is fixed:
--    accepted friends only.
CREATE TABLE IF NOT EXISTS public.story_settings (
  user_id         uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  hide_from       uuid[] NOT NULL DEFAULT '{}' CHECK (coalesce(array_length(hide_from, 1), 0) <= 200),
  replies         text NOT NULL DEFAULT 'friends' CHECK (replies IN ('friends', 'off')),
  notify_replies  boolean NOT NULL DEFAULT true,
  notify_new      boolean NOT NULL DEFAULT false,
  updated_at      timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.stories ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.story_views ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.story_mutes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.story_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.stories FROM anon, authenticated;
REVOKE ALL ON TABLE public.story_views FROM anon, authenticated;
REVOKE ALL ON TABLE public.story_mutes FROM anon, authenticated;
REVOKE ALL ON TABLE public.story_settings FROM anon, authenticated;
GRANT ALL ON TABLE public.stories TO service_role;
GRANT ALL ON TABLE public.story_views TO service_role;
GRANT ALL ON TABLE public.story_mutes TO service_role;
GRANT ALL ON TABLE public.story_settings TO service_role;

-- 5) Medya guvenligi (20261212b_media_safety.sql): story uploads are scanned with purpose
--    'story'. Widen the purpose list when that table exists (applied before or after this file:
--    lib/mediaSafety/store.js falls back to 'message' while the old list is in place).
DO $$
BEGIN
  IF to_regclass('public.media_scans') IS NOT NULL THEN
    ALTER TABLE public.media_scans DROP CONSTRAINT IF EXISTS media_scans_purpose_check;
    ALTER TABLE public.media_scans ADD CONSTRAINT media_scans_purpose_check
      CHECK (purpose IN ('message', 'public', 'feedback', 'avatar', 'banner', 'server_emoji', 'server_sticker', 'support', 'story'));
  END IF;
END $$;
