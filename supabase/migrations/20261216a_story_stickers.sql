-- Story editor, owner pick draft A "Sağ ray" (15 Dec 2026, docs/design/story-editor/BUILD_SPEC_A.md).
-- Additive: one new table and a wider size check on stories.body; nothing else changes.
-- Code: frontend/backend/lib/stories/layers.js (rules), store.js (responsesOf / upsertResponse),
-- index.js (respond / stickerResults), routes/stories.js (POST|GET /api/stories/:id/stickers...).
-- Before this migration: stories keep working; a story body over 8 KB (long drawings, many
-- layers) answers 413 too_complex, the interactive stickers show without totals and their
-- answers answer 503 not_ready (lib/stories/store.js pauses only the sticker part).
-- Every table is read and written by the backend (service role) only: RLS on, no policies,
-- no anon / authenticated access.
-- Reverse: drop table public.story_sticker_responses;
--          alter table public.stories drop constraint stories_body_check;
--          alter table public.stories add constraint stories_body_check
--            check (jsonb_typeof(body) = 'object' and pg_column_size(body) <= 8192);

-- 1) stories.body now carries the editor layers (text, stickers, one drawing; at most 20) and the
--    photo / video edits. The server caps the normalised JSON at 48 KB; the column check follows
--    with room to spare (64 KB).
ALTER TABLE public.stories DROP CONSTRAINT IF EXISTS stories_body_check;
ALTER TABLE public.stories ADD CONSTRAINT stories_body_check
  CHECK (jsonb_typeof(body) = 'object' AND pg_column_size(body) <= 65536);

-- 2) Answers to interactive stickers: one row per person and sticker (an answer can be changed).
--    sticker_id = the layer id inside stories.body.layers. kind: poll (choice 0 / 1), slider
--    (value 0..100), question (text 1..200), voice (the invite's Katıl). Only friends who can see
--    the story answer (checked by the service); the row goes with the story (cascade) or the person.
CREATE TABLE IF NOT EXISTS public.story_sticker_responses (
  story_id    uuid NOT NULL REFERENCES public.stories(id) ON DELETE CASCADE,
  sticker_id  text NOT NULL CHECK (sticker_id ~ '^[a-z0-9]{1,16}$'),
  user_id     uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('poll', 'slider', 'question', 'voice')),
  choice      smallint CHECK (choice IS NULL OR choice IN (0, 1)),
  value       smallint CHECK (value IS NULL OR value BETWEEN 0 AND 100),
  text        text CHECK (text IS NULL OR char_length(text) BETWEEN 1 AND 200),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (story_id, sticker_id, user_id),
  CHECK (
    (kind = 'poll' AND choice IS NOT NULL AND value IS NULL AND text IS NULL) OR
    (kind = 'slider' AND value IS NOT NULL AND choice IS NULL AND text IS NULL) OR
    (kind = 'question' AND text IS NOT NULL AND choice IS NULL AND value IS NULL) OR
    (kind = 'voice' AND choice IS NULL AND value IS NULL AND text IS NULL)
  )
);
CREATE INDEX IF NOT EXISTS story_sticker_responses_user ON public.story_sticker_responses (user_id);

ALTER TABLE public.story_sticker_responses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.story_sticker_responses FROM anon, authenticated;
GRANT ALL ON TABLE public.story_sticker_responses TO service_role;
