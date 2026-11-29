-- Passkeys could never be saved (bug report 28 Nov 2026, iPhone TestFlight 4.2.2:
-- Ayarlar > Guvenlik > Passkey ekle > Passkey olustur ended in "Bir seyler ters gitti").
--
-- 20261124p_passkeys.sql checked credential_id with ~ '^[A-Za-z0-9_-]{16,1400}$'. Postgres
-- regular expressions allow at most 255 repetitions (RE_DUP_MAX), so the expression only
-- fails when it is evaluated: CREATE TABLE succeeded, and every INSERT into
-- passkey_credentials since then has failed with "invalid regular expression: invalid
-- repetition count(s)" (SQLSTATE 2201B). The passkey was made on the device, the challenge
-- was used up, and the backend answered 500, on every platform.
--
-- Same rule as before, written so Postgres can run it: base64url characters only, 16 to
-- 1400 characters long. The table has no rows (none could be inserted), so the new check
-- holds for every existing row. Safe to re-run.
-- Reverse: not needed (the old check rejects every row).

ALTER TABLE public.passkey_credentials DROP CONSTRAINT IF EXISTS passkey_credentials_credential_id_check;
ALTER TABLE public.passkey_credentials
  ADD CONSTRAINT passkey_credentials_credential_id_check
  CHECK (credential_id ~ '^[A-Za-z0-9_-]+$' AND char_length(credential_id) BETWEEN 16 AND 1400);
