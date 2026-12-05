-- Yönetici bildirimleri (Dec 2026, lib/adminNotify): per-admin notification preferences and
-- the admin notification inbox behind the panel bell. Only the backend reads and writes them
-- with the service role: RLS on, no policies, no anon / authenticated grants.
-- Additive, safe to re-run. Until it is applied the defaults apply (lib/adminNotify/rules.js
-- KINDS), the Bildirimler card is read-only (PUT /admin/notify/prefs answers 503 NOT_READY)
-- and the inbox lives in server memory only.

-- One row per admin per event kind; kind '*' holds the master switches and the quiet hours.
CREATE TABLE IF NOT EXISTS public.admin_notify_prefs (
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind ~ '^(\*|[A-Za-z0-9]{2,40})$'),
  push boolean,
  in_app boolean,
  -- Minutes after midnight in tz; both null (or equal) = no quiet hours.
  quiet_start smallint CHECK (quiet_start IS NULL OR quiet_start BETWEEN 0 AND 1439),
  quiet_end smallint CHECK (quiet_end IS NULL OR quiet_end BETWEEN 0 AND 1439),
  tz text CHECK (tz IS NULL OR char_length(tz) <= 64),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, kind)
);

ALTER TABLE public.admin_notify_prefs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.admin_notify_prefs FROM anon, authenticated;
GRANT ALL ON TABLE public.admin_notify_prefs TO service_role;

-- What each admin was notified about (codes and counts only: never a username, an e-mail,
-- an IP or message text). Old rows can be pruned; the bell reads the newest 100.
CREATE TABLE IF NOT EXISTS public.admin_notify_inbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind ~ '^[A-Za-z0-9]{2,40}$'),
  severity text NOT NULL DEFAULT 'info' CHECK (severity IN ('info', 'warning', 'critical')),
  vars jsonb NOT NULL DEFAULT '{}'::jsonb,
  more integer NOT NULL DEFAULT 0 CHECK (more >= 0),
  ref text CHECK (ref IS NULL OR char_length(ref) <= 80),
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz
);

CREATE INDEX IF NOT EXISTS idx_admin_notify_inbox_user_created
  ON public.admin_notify_inbox (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_admin_notify_inbox_unread
  ON public.admin_notify_inbox (user_id)
  WHERE read_at IS NULL;

ALTER TABLE public.admin_notify_inbox ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.admin_notify_inbox FROM anon, authenticated;
GRANT ALL ON TABLE public.admin_notify_inbox TO service_role;
