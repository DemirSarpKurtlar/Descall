-- KVKK talepleri (admin gap analysis, Dec 2026): a log of data subject requests.
--   * automatic rows from the existing code paths (fire-and-forget, never break the
--     user flow): data exports (self, ban screen, admin dossier), account deletion
--     requested / cancelled by signing in / completed by the anonymizer;
--   * manual rows the team records (access / delete / rectify / object / other)
--     with the date received, the 30-day legal deadline (KVKK md. 13, GDPR art. 12),
--     status, assignee, notes and closure.
-- Only the backend reads and writes these tables with the service role: RLS on, no
-- policies, no anon / authenticated grants. Additive and safe to re-run. Until it is
-- applied the admin view shows "not set up yet", writes answer 503 NOT_READY and the
-- automatic recorder stays quiet.

CREATE TABLE IF NOT EXISTS public.privacy_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('access', 'delete', 'rectify', 'object', 'other')),
  source text NOT NULL DEFAULT 'manual'
    CHECK (source IN ('manual', 'self_export', 'admin_export', 'self_delete', 'age_gate')),
  channel text NOT NULL DEFAULT 'in_app' CHECK (channel IN ('in_app', 'email', 'post', 'phone', 'other')),
  user_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  -- Who the request is about as the team knows them (username or a name from a letter).
  -- Replaced with the anonymized username once the account is deleted.
  subject_label text CHECK (subject_label IS NULL OR char_length(subject_label) <= 120),
  contact text CHECK (contact IS NULL OR char_length(contact) <= 200),
  received_at timestamptz NOT NULL DEFAULT now(),
  due_at timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'open'
    CHECK (status IN ('open', 'in_progress', 'waiting', 'completed', 'rejected', 'withdrawn')),
  assignee_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  summary text CHECK (summary IS NULL OR char_length(summary) <= 2000),
  closure_note text CHECK (closure_note IS NULL OR char_length(closure_note) <= 2000),
  closed_at timestamptz,
  closed_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  -- Idempotency key of an automatic row (e.g. "delete:<user>:<requested_at>").
  auto_ref text,
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_by uuid REFERENCES public.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (due_at >= received_at)
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_privacy_requests_auto_ref
  ON public.privacy_requests (auto_ref) WHERE auto_ref IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_privacy_requests_status_due
  ON public.privacy_requests (status, due_at);
CREATE INDEX IF NOT EXISTS idx_privacy_requests_user_received
  ON public.privacy_requests (user_id, received_at DESC);
CREATE INDEX IF NOT EXISTS idx_privacy_requests_kind_received
  ON public.privacy_requests (kind, received_at DESC);
CREATE INDEX IF NOT EXISTS idx_privacy_requests_received
  ON public.privacy_requests (received_at DESC);

CREATE TABLE IF NOT EXISTS public.privacy_request_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.privacy_requests(id) ON DELETE CASCADE,
  kind text NOT NULL DEFAULT 'note' CHECK (kind IN ('note', 'status', 'assign', 'close', 'create', 'auto')),
  author_id uuid REFERENCES public.users(id) ON DELETE SET NULL,
  author_username text,
  body text CHECK (body IS NULL OR char_length(body) <= 2000),
  meta jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_privacy_request_notes_request
  ON public.privacy_request_notes (request_id, created_at);

ALTER TABLE public.privacy_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.privacy_request_notes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.privacy_requests FROM anon, authenticated;
REVOKE ALL ON TABLE public.privacy_request_notes FROM anon, authenticated;
GRANT ALL ON TABLE public.privacy_requests TO service_role;
GRANT ALL ON TABLE public.privacy_request_notes TO service_role;
