-- Sohbet içi mini oyunlar, owner pick draft A "Sohbet kartı" (Dec 2026, docs/design/chat-games/).
-- Additive only: two new tables, nothing else changes.
-- Code: frontend/backend/lib/chatGames/* (engines, model, store, access, messages, notify,
-- service, sweeper), routes/chatGames.js mounted at /api/chat-games.
-- One game = one row = one card message (media_type 'chat_game', content '__game__:<kind>:<id>')
-- in a DM, a group or a server text channel. The row holds the authoritative state (jsonb) and
-- a version used for compare-and-set writes, so every backend node can run a move.
-- Points only (winner +3, draw +1): no credits, no DesCoin, no stakes, no prizes. Nothing here
-- touches the casino tables or the DesCoin ledger.
-- Before this migration: GET /api/chat-games/status answers ready:false (the apps hide the game
-- entries), writes answer 503 not_ready.
-- Every table is read and written by the backend (service role) only: RLS on, no policies,
-- no anon / authenticated access.
-- Reverse: drop table public.chat_game_scores; drop table public.chat_games;

-- 1) Games. scope dm: dm_user_lo < dm_user_hi; group: group_id; server: server_id + channel_id.
--    conv_key = 'dm:<lo>:<hi>' | 'group:<id>' | 'channel:<id>' (one open game per chat).
--    pair_lo / pair_hi = the two players of a finished 2-player game (pair score history).
CREATE TABLE IF NOT EXISTS public.chat_games (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind         text NOT NULL CHECK (kind IN ('xox', 'c4', 'words', 'quiz')),
  scope        text NOT NULL CHECK (scope IN ('dm', 'group', 'server')),
  server_id    uuid,
  channel_id   uuid,
  group_id     uuid,
  dm_user_lo   uuid,
  dm_user_hi   uuid,
  conv_key     text NOT NULL CHECK (length(conv_key) <= 120),
  message_id   text CHECK (message_id IS NULL OR length(message_id) <= 64),
  creator_id   uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  status       text NOT NULL CHECK (status IN ('invite', 'lobby', 'active', 'ended')),
  state        jsonb NOT NULL CHECK (jsonb_typeof(state) = 'object' AND pg_column_size(state) <= 65536),
  version      integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  deadline_at  timestamptz,
  pair_lo      uuid,
  pair_hi      uuid,
  rematch_of   uuid,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  ended_at     timestamptz,
  CHECK (
    (scope = 'dm' AND dm_user_lo IS NOT NULL AND dm_user_hi IS NOT NULL AND dm_user_lo < dm_user_hi)
    OR (scope = 'group' AND group_id IS NOT NULL)
    OR (scope = 'server' AND server_id IS NOT NULL AND channel_id IS NOT NULL)
  )
);
CREATE UNIQUE INDEX IF NOT EXISTS chat_games_one_open_per_chat
  ON public.chat_games (conv_key) WHERE status <> 'ended';
CREATE INDEX IF NOT EXISTS chat_games_message ON public.chat_games (message_id);
CREATE INDEX IF NOT EXISTS chat_games_deadline ON public.chat_games (deadline_at) WHERE status <> 'ended';
CREATE INDEX IF NOT EXISTS chat_games_pair ON public.chat_games (pair_lo, pair_hi, ended_at DESC) WHERE pair_lo IS NOT NULL;
CREATE INDEX IF NOT EXISTS chat_games_server ON public.chat_games (server_id) WHERE server_id IS NOT NULL;

-- 2) Pair score per game kind (the "Seri: Sen 4 – 3 Mert" line, the trophy chip in the DM
--    header and the score card). user_lo < user_hi.
CREATE TABLE IF NOT EXISTS public.chat_game_scores (
  user_lo     uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  user_hi     uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  kind        text NOT NULL CHECK (kind IN ('xox', 'c4', 'words', 'quiz')),
  lo_wins     integer NOT NULL DEFAULT 0 CHECK (lo_wins >= 0),
  hi_wins     integer NOT NULL DEFAULT 0 CHECK (hi_wins >= 0),
  draws       integer NOT NULL DEFAULT 0 CHECK (draws >= 0),
  lo_points   integer NOT NULL DEFAULT 0 CHECK (lo_points >= 0),
  hi_points   integer NOT NULL DEFAULT 0 CHECK (hi_points >= 0),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_lo, user_hi, kind),
  CHECK (user_lo < user_hi)
);

ALTER TABLE public.chat_games ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_game_scores ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.chat_games FROM anon, authenticated;
REVOKE ALL ON TABLE public.chat_game_scores FROM anon, authenticated;
GRANT ALL ON TABLE public.chat_games TO service_role;
GRANT ALL ON TABLE public.chat_game_scores TO service_role;
