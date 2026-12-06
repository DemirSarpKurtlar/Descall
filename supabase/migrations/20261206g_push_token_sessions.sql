-- Push tokens follow the session that registered them (Dec 2026, owner report: an
-- iPhone kept getting this account's notifications after signing out).
-- The backend stores the JWT session id (users.active_sessions[].id) with every
-- APNs alert / PushKit VoIP / FCM token and web push subscription it saves, and
-- deletes those rows when the session ends: POST /auth/logout, "sign out of other
-- devices", an admin revoke, freeze, password change, or the oldest session being
-- pushed out (backend lib/pushSessionTokens.js). Additive and nullable: rows saved
-- before this (or by older clients) keep working and are removed by token on logout.
-- Before this is applied the backend saves rows without the column (retried every
-- 10 minutes) and logout still deletes the tokens the client sends.
ALTER TABLE public.device_push_tokens
  ADD COLUMN IF NOT EXISTS session_id TEXT;

ALTER TABLE public.web_push_subscriptions
  ADD COLUMN IF NOT EXISTS session_id TEXT;

CREATE INDEX IF NOT EXISTS idx_device_push_tokens_user_session
  ON public.device_push_tokens (user_id, session_id)
  WHERE session_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS web_push_subscriptions_user_session_idx
  ON public.web_push_subscriptions (user_id, session_id)
  WHERE session_id IS NOT NULL;
