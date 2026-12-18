-- Story stickers polish (owner pick 18 Dec 2026: draft A "Cam" look + draft C voice-invite
-- behaviour, /mnt/project-files/descall-report/toplu-surum/04-hikaye-sistemi/).
-- Additive: one new table, nothing else changes.
-- Code: frontend/backend/lib/stories/reminders.js (store + leader sweeper),
--       frontend/backend/lib/stories/voiceInvite.js (when, who, the notices),
--       frontend/backend/lib/stories/index.js (respond / unrespond / stickerResults).
--
-- A reminder a viewer asked for: the voice invite they joined ("21:00'de hatırlatacağız", sent at
-- the start time as "Şimdi canlı · Sese gir") and a countdown's "Hatırlat" (sent when it ends).
-- No foreign key to stories on purpose: a countdown may end up to 30 days after its story
-- expired (and was swept); the row keeps the title and the owner so the notice can still go.
-- A sent row is removed by the sweeper two days later; leaving the invite / turning the
-- reminder off deletes the row at once; the person or the owner going removes it (cascade).
--
-- Before this migration: voice invites can still be joined and left (story_sticker_responses),
-- the viewer simply shows no "we will remind you" line and countdowns show no Hatırlat button
-- (GET /api/stories/:id/stickers answers features.remind = false). Nothing else waits on it.
-- Every table is read and written by the backend (service role) only: RLS on, no policies,
-- no anon / authenticated access.
-- Reverse: drop table public.story_reminders;

CREATE TABLE IF NOT EXISTS public.story_reminders (
  story_id    uuid NOT NULL,
  sticker_id  text NOT NULL CHECK (sticker_id ~ '^[a-z0-9]{1,16}$'),
  user_id     uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  owner_id    uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('voice', 'countdown')),
  title       text CHECK (title IS NULL OR char_length(title) <= 80),
  remind_at   timestamptz NOT NULL,
  sent_at     timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (story_id, sticker_id, user_id)
);
-- The sweeper asks "what is due" and "when is the next one": only unsent rows matter.
CREATE INDEX IF NOT EXISTS story_reminders_due ON public.story_reminders (remind_at) WHERE sent_at IS NULL;
CREATE INDEX IF NOT EXISTS story_reminders_user ON public.story_reminders (user_id);

ALTER TABLE public.story_reminders ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.story_reminders FROM anon, authenticated;
GRANT ALL ON TABLE public.story_reminders TO service_role;
