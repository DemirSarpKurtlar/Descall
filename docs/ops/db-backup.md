# Database backups

Two layers:

1. **Supabase Pro (inside the project).** Daily backups kept 7 days, WAL archived continuously
   (checked 12 Dec 2026: `pg_stat_archiver` last archive minutes old). Restore from the Supabase
   dashboard: Project → Database → Backups.
2. **Off-site copy (outside the project).** `.github/workflows/db-backup.yml` runs every night at
   03:41 Istanbul (and on demand: Actions → "Database backup (off-site)" → Run workflow). It copies
   every `public` table through the service-role RPCs `backup_list_tables` / `backup_table_chunk`
   (`supabase/migrations/20261212a_backup_export.sql`), gzips, encrypts (AES-256-GCM, key from
   HKDF over `SUPABASE_SERVICE_ROLE_KEY`), checks the file opens and every table's row count
   matches, and keeps it as the artifact `descall-db-<date>` for 30 days. Logs show counts only.

The artifact is useless without the service role key of the project it came from. If the key is
rotated, keep the old one somewhere safe for 30 days: set `BACKUP_SECRET=<old key>` to open
older files.

## Restore from the off-site copy

Download the artifact (zip) from the workflow run and unzip it, then from `frontend/backend`:

```bash
SUPABASE_SERVICE_ROLE_KEY=... node scripts/dbBackup.cjs verify --file=descall-db-2026-12-13.dscbk
```

```bash
SUPABASE_SERVICE_ROLE_KEY=... node scripts/dbBackup.cjs extract --file=descall-db-2026-12-13.dscbk --dir=./restore
```

To put tables back into a project (schema first: apply `supabase/migrations/*` in order on a new
project), upsert per table, parents before children (users first):

```bash
SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SERVICE_ROLE_KEY=... node scripts/dbBackup.cjs restore --file=descall-db-2026-12-13.dscbk --tables=users,servers --yes
```

Without `--yes` it only prints the row counts. Storage objects (images, voice notes) are not in
this copy; they stay in Supabase Storage.

Test: `node backend/lib/dbBackup/dbBackup.selftest.cjs`.
