-- Yakın arkadaşlar listesi, owner pick draft A "Instagram gibi" (19 Dec 2026,
-- docs/design/close-friends/draft-a.html). Additive only: one new table and one new column.
-- Code: frontend/backend/lib/closeFriends/* (model, store, service), routes/closeFriends.js
-- mounted at /api/close-friends; lib/stories/* reads stories.audience.
-- Rules: the list belongs to its owner and nobody else ever reads it (the person on it only sees
-- the green story ring). Only accepted friends can be added, at most 50 people. Unfriending or
-- blocking either way removes the pair from both lists. A story with audience 'close' is visible
-- only to the owner and to accepted friends who are on the owner's list (every story read path:
-- feed, user/:id, view, react, reply, stickers, thumb; socket story:new targets and notices).
-- Before this migration: GET /api/close-friends answers ready:false, writes answer 503 not_ready,
-- the story composer offers only "Herkes" and stories are read without the audience column.
-- Both objects are read and written by the backend (service role) only: RLS on, no policies, no
-- anon / authenticated access.
-- Reverse: drop table public.close_friends; alter table public.stories drop column audience;

-- 1) The owner's list. One row per (owner, friend); created_at only orders the list.
CREATE TABLE IF NOT EXISTS public.close_friends (
  owner_id    uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  friend_id   uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, friend_id),
  CHECK (owner_id <> friend_id)
);
-- "Is this viewer on these owners' lists?" (feed, story reads) reads by friend_id.
CREATE INDEX IF NOT EXISTS close_friends_friend ON public.close_friends (friend_id, owner_id);

ALTER TABLE public.close_friends ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.close_friends FROM anon, authenticated;
GRANT ALL ON TABLE public.close_friends TO service_role;

-- 2) Who a story is for: 'all' (every friend who may see the owner's stories, as before) or
--    'close' (only the friends on the owner's close friends list). Existing rows read 'all'.
DO $$
BEGIN
  IF to_regclass('public.stories') IS NOT NULL THEN
    ALTER TABLE public.stories ADD COLUMN IF NOT EXISTS audience text NOT NULL DEFAULT 'all';
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'stories_audience_check') THEN
      ALTER TABLE public.stories ADD CONSTRAINT stories_audience_check CHECK (audience IN ('all', 'close'));
    END IF;
  END IF;
END $$;
