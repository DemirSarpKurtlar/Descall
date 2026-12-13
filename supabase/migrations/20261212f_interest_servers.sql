-- Official interest servers + "Deneyimini kişiselleştir" (owner pick draft A, Dec 2026,
-- docs/design/interest-servers/). Additive only: two new tables, nothing else changes.
-- Code: frontend/backend/lib/interestServers/*, routes/interestServers.js (mounted at
-- /api/onboarding/personalize), scripts/seedInterestServers.cjs (creates the servers and
-- fills interest_servers; run it after this migration).
-- Before this migration the flow is off: GET answers ready:false, writes 503 not_ready, the
-- app never shows the screens, the Settings row says "not available yet".
-- Both tables are written and read by the backend (service role) only: RLS on, no policies,
-- no anon / authenticated access.
-- Reverse: drop table public.user_interest_answers; drop table public.interest_servers;

-- 1) The catalog: one row per official interest server, found by its stable key (the seed
--    looks the server up by key, never by a hard-coded id).
CREATE TABLE IF NOT EXISTS public.interest_servers (
  key         text PRIMARY KEY CHECK (key ~ '^[a-z][a-z0-9-]{1,31}$'),
  server_id   uuid REFERENCES public.servers(id) ON DELETE SET NULL,
  tags        text[] NOT NULL DEFAULT '{}',
  sort_order  integer NOT NULL DEFAULT 100,
  wave        smallint NOT NULL DEFAULT 1 CHECK (wave BETWEEN 1 AND 9),
  active      boolean NOT NULL DEFAULT true,
  -- Not offered to accounts younger than this, nor to accounts with no known birth date.
  min_age     smallint CHECK (min_age IS NULL OR min_age BETWEEN 13 AND 99),
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS interest_servers_server ON public.interest_servers (server_id) WHERE server_id IS NOT NULL;

-- 2) Per-person answers. Only used to suggest servers to that person: never shown on a
--    profile, to servers, to other people or in the admin panel per person (counts only),
--    never used for ads. Part of the KVKK data export; "Sil" clears answers (status cleared).
--    status: done (saw the suggestions), skipped ("Şimdilik geç": never asked full screen
--    again), cleared (answers deleted from Ayarlar › Gizlilik).
CREATE TABLE IF NOT EXISTS public.user_interest_answers (
  user_id     uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  answers     jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(answers) = 'object' AND pg_column_size(answers) <= 4096),
  status      text NOT NULL DEFAULT 'done' CHECK (status IN ('done', 'skipped', 'cleared')),
  joined_at   timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.interest_servers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_interest_answers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.interest_servers FROM anon, authenticated;
REVOKE ALL ON TABLE public.user_interest_answers FROM anon, authenticated;
GRANT ALL ON TABLE public.interest_servers TO service_role;
GRANT ALL ON TABLE public.user_interest_answers TO service_role;
