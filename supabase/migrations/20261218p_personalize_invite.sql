-- "Deneyimini kişiselleştir" invite card for older accounts (owner pick draft D, 18 Dec 2026,
-- descall-report/toplu-surum/03-karsilama-ve-deneyim). Additive only: two nullable / defaulted
-- columns on user_interest_answers (20261212f_interest_servers.sql), nothing else changes.
--   invite_count    how many times the small invite card was shown by itself (0, 1, 2)
--   invite_next_at  when the card may come back once more ("Şimdi değil" on the first
--                   showing = 7 days later); NULL = never again
-- Code: frontend/backend/lib/interestServers/store.js (claimAutoOpen, inviteAction),
-- routes/interestServers.js (POST /claim, POST /invite).
-- Before this migration the backend still works: the invite card shows once and
-- "Şimdi değil" means never again (the columns are read and written with a fallback).
-- Reverse: alter table public.user_interest_answers drop column invite_next_at, drop column invite_count;

ALTER TABLE public.user_interest_answers
  ADD COLUMN IF NOT EXISTS invite_count smallint NOT NULL DEFAULT 0 CHECK (invite_count BETWEEN 0 AND 9),
  ADD COLUMN IF NOT EXISTS invite_next_at timestamptz;
