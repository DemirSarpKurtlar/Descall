-- İşlem kaydı hash chain (Dec 2026, owner request "tamamen geliştir işlem kaydı sistemini").
-- Additive only. Every new admin_audit row carries
--   prev_hash = row_hash of the row this backend process wrote before it (null = chain start)
--   row_hash  = sha256(prev_hash || '\n' || canonical row JSON), hex
-- computed by frontend/backend/lib/adminAuditStore.js (canonicalRow / chainHash). The
-- table is already append-only (admin_audit_no_update trigger), so a changed or removed
-- row shows up in the console's "Zincir doğrulama" as a hash mismatch or a missing link.
-- Several backend nodes (Render + the PC node) each keep their own tip, so the chain can
-- fork; verification only asks that every prev_hash is the row_hash of a stored row.
-- Rows written before this migration keep null hashes and count as "unchained".
-- Before it is applied the backend writes without the two columns and the console
-- reports the chain as not ready.

ALTER TABLE public.admin_audit ADD COLUMN IF NOT EXISTS prev_hash text;
ALTER TABLE public.admin_audit ADD COLUMN IF NOT EXISTS row_hash text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'admin_audit_row_hash_hex'
  ) THEN
    ALTER TABLE public.admin_audit
      ADD CONSTRAINT admin_audit_row_hash_hex
      CHECK (row_hash IS NULL OR row_hash ~ '^[0-9a-f]{64}$') NOT VALID;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'admin_audit_prev_hash_hex'
  ) THEN
    ALTER TABLE public.admin_audit
      ADD CONSTRAINT admin_audit_prev_hash_hex
      CHECK (prev_hash IS NULL OR prev_hash ~ '^[0-9a-f]{64}$') NOT VALID;
  END IF;
END $$;

-- Link lookups during verification (prev_hash -> row_hash) and the tip read on boot.
CREATE INDEX IF NOT EXISTS admin_audit_row_hash_idx ON public.admin_audit (row_hash) WHERE row_hash IS NOT NULL;
