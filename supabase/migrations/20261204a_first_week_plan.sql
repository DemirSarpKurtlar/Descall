-- "İlk gün planı ve ekibini kur" (first-week draft A, Dec 2026). Additive only.
-- Code: frontend/backend/lib/onboarding/firstWeek*.js, routes/onboarding.js (/team*, /plan*).
-- Before this migration the plan still shows: the team link, opens, the evening plan and the
-- new steps answer 503 not_ready / stay unpaid, the old steps keep working.

-- 1) The plan's new steps: "team" (a third person in the pair) and "reach" (Windows app or
--    notifications). The retired "interests" / "join" claims stay valid (already paid rows).
ALTER TABLE public.onboarding_rewards DROP CONSTRAINT IF EXISTS onboarding_rewards_step_check;
ALTER TABLE public.onboarding_rewards
  ADD CONSTRAINT onboarding_rewards_step_check
  CHECK (step IN ('interests', 'join', 'first_message', 'voice', 'friend', 'team', 'reach'));

-- 2) "Grup kur": the 3-person group the plan created (shown as "Ekibin" afterwards).
ALTER TABLE public.user_onboarding ADD COLUMN IF NOT EXISTS team_group_id uuid;

-- 3) Team link descall.com/d/<handle>-<code>: one per inviter, bound to their first-week friend.
CREATE TABLE IF NOT EXISTS public.team_invites (
  code              text PRIMARY KEY CHECK (code ~ '^[a-z2-9]{4,8}$'),
  inviter_id        uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  pair_id           uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  opens             integer NOT NULL DEFAULT 0 CHECK (opens >= 0),
  last_open_at      timestamptz,
  signup_started_at timestamptz,
  joined_count      integer NOT NULL DEFAULT 0 CHECK (joined_count >= 0),
  last_join_at      timestamptz
);
CREATE UNIQUE INDEX IF NOT EXISTS team_invites_inviter ON public.team_invites (inviter_id);

-- Anonymous opens: a keyed hash of the visitor (never an IP), one per visitor per day.
CREATE TABLE IF NOT EXISTS public.team_invite_opens (
  code         text NOT NULL REFERENCES public.team_invites(code) ON DELETE CASCADE,
  visitor_hash text NOT NULL,
  day          date NOT NULL,
  PRIMARY KEY (code, visitor_hash, day)
);

-- Who came through a team link (once per account).
CREATE TABLE IF NOT EXISTS public.team_invite_joins (
  invitee_id  uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  code        text NOT NULL,
  inviter_id  uuid REFERENCES public.users(id) ON DELETE SET NULL,
  pair_id     uuid REFERENCES public.users(id) ON DELETE SET NULL,
  pair_linked text NOT NULL DEFAULT 'friend' CHECK (pair_linked IN ('friend', 'request', 'none')),
  joined_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS team_invite_joins_code ON public.team_invite_joins (code, joined_at DESC);

-- 4) "Bu akşam sese girin": one plan per pair (pair_key = smaller id ":" larger id).
CREATE TABLE IF NOT EXISTS public.onboarding_voice_plans (
  pair_key     text PRIMARY KEY,
  user_a       uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  user_b       uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  created_by   uuid REFERENCES public.users(id) ON DELETE SET NULL,
  starts_at    timestamptz NOT NULL,
  hour         smallint NOT NULL CHECK (hour IN (20, 21, 22)),
  remind_a     boolean NOT NULL DEFAULT true,
  remind_b     boolean NOT NULL DEFAULT true,
  reminded_at  timestamptz,
  cancelled_at timestamptz,
  updated_at   timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS onboarding_voice_plans_due ON public.onboarding_voice_plans (starts_at) WHERE reminded_at IS NULL AND cancelled_at IS NULL;

-- Service role only (the backend), like the rest of onboarding.
ALTER TABLE public.team_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_invite_opens ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.team_invite_joins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.onboarding_voice_plans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.team_invites, public.team_invite_opens, public.team_invite_joins, public.onboarding_voice_plans FROM anon, authenticated;
