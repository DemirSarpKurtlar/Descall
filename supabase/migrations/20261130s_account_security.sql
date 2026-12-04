-- Ayarlar v4 Hesabım + Güvenlik (Nov 2026, owner pick draft A for both tabs).
-- Three service-role-only tables (RLS on, no policies, no anon / authenticated grants):
--
--   account_security       one row per account: sign-in alert choices (new device,
--                          failed passwords, channel e-mail / in-app / both), when the
--                          password last changed, and the freeze ("Hesabı dondur") time.
--   user_known_devices     devices (keyed hash of the app's install id, else a coarse
--                          browser + OS key) that signed in before; a device that is not
--                          here gets the "new device" alert.
--   user_trusted_devices   "Bu cihazı hatırla": the second sign-in step is skipped on this
--                          device until expires_at (30 days). Bound to the keyed hash of the
--                          device id the app sends (X-Descall-Device); raw ids never stored.
--
-- Additive and safe to re-run. Before it is applied the backend reports ready:false
-- (lib/accountSecurity/store.js): no alert switches, no trusted devices, no freeze; the
-- password / e-mail change e-mails keep working as before.

CREATE TABLE IF NOT EXISTS public.account_security (
  user_id uuid PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  alert_new_device boolean NOT NULL DEFAULT true,
  alert_failed boolean NOT NULL DEFAULT true,
  alert_channel text NOT NULL DEFAULT 'both' CHECK (alert_channel IN ('email', 'app', 'both')),
  password_changed_at timestamptz,
  frozen_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_account_security_frozen
  ON public.account_security (frozen_at) WHERE frozen_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.user_known_devices (
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  device_key text NOT NULL CHECK (char_length(device_key) BETWEEN 8 AND 120),
  label text CHECK (label IS NULL OR char_length(label) <= 80),
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  last_seen_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, device_key)
);

CREATE TABLE IF NOT EXISTS public.user_trusted_devices (
  user_id uuid NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  device_hash text NOT NULL CHECK (char_length(device_hash) BETWEEN 8 AND 120),
  label text CHECK (label IS NULL OR char_length(label) <= 80),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  last_used_at timestamptz,
  PRIMARY KEY (user_id, device_hash)
);

CREATE INDEX IF NOT EXISTS idx_user_trusted_devices_expiry
  ON public.user_trusted_devices (expires_at);

ALTER TABLE public.account_security ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_known_devices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_trusted_devices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.account_security FROM anon, authenticated;
REVOKE ALL ON TABLE public.user_known_devices FROM anon, authenticated;
REVOKE ALL ON TABLE public.user_trusted_devices FROM anon, authenticated;
GRANT ALL ON TABLE public.account_security TO service_role;
GRANT ALL ON TABLE public.user_known_devices TO service_role;
GRANT ALL ON TABLE public.user_trusted_devices TO service_role;
