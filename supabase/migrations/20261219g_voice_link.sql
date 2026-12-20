-- Doğrudan ses linki (owner pick draft A "Davet kartı", docs/design/voice-link/).
--
-- A voice link is a server invite whose channel_id is a voice / stage channel of the same
-- server (server_invites.channel_id already exists). This only adds "Sessiz başlat": whoever
-- opens the link enters the voice channel with the microphone off.
--   NULL  = a normal server invite (not made from the voice link menu)
--   true  = silent start (the menu default)
--   false = microphone as the person left it
-- Additive only. server_invites keeps RLS on with no anon / authenticated grants
-- (20261010_lock_anon_table_access.sql); only the service role reads and writes it.
-- Before this runs, routes/voiceLinks.js inserts links without the column and every link
-- starts muted.

ALTER TABLE public.server_invites
  ADD COLUMN IF NOT EXISTS voice_muted boolean;

COMMENT ON COLUMN public.server_invites.voice_muted IS
  'Voice link (descall.com/v/<code>): enter the channel with the microphone off. NULL for plain invites.';

ALTER TABLE public.server_invites ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.server_invites FROM anon, authenticated;
