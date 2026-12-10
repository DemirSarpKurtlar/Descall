-- Hesabı yönet (Dec 2026): the owner account can give a person who cannot sign in a
-- temporary password (routes/adminAccountManage.js). The person must choose a new password
-- the first time they sign in with it (backend/lib/forcedPasswordChange.js), and it stops
-- working after 24 hours. Backend-only columns (service role); never sent to clients.
--   must_change_password      the next password sign-in asks for a new password first
--   temp_password_expires_at  after this time the temporary password no longer signs in
-- Before this migration the admin route answers 503 NOT_READY and sign-in works as before.
ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS temp_password_expires_at timestamptz;

COMMENT ON COLUMN public.users.must_change_password IS 'Admin-set temporary password: choose a new password at the next sign-in.';
COMMENT ON COLUMN public.users.temp_password_expires_at IS 'When the admin-set temporary password stops working.';
