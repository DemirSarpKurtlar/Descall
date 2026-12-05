/**
 * Operasyon REST calls (section "ops"; contracts in backend/routes/adminOps.js and
 * backend/routes/adminDesktopMigration.js). Every change needs a reason (audit) and a fresh
 * 2FA step-up: adminFetch asks for the code through AdminStepUpHost and retries once.
 */
import { adminFetch } from "../../../api/adminHttp";

const enc = encodeURIComponent;
const send = (path, method, body) => adminFetch(path, { method, body: JSON.stringify(body || {}) });

export const opsApi = {
  report: () => adminFetch("/ops"),
  migration: () => adminFetch("/desktop-migration"),
  saveMigration: (patch, reason) => send("/desktop-migration", "PATCH", { patch, reason }),
  killSwitch: (on, reason) => send("/desktop-migration/kill", "POST", { on: Boolean(on), reason }),
  allowlist: (user, op, reason) => send("/desktop-migration/allowlist", "POST", { user, op, reason }),
  preview: (user, build) => adminFetch(`/desktop-migration/preview?user=${enc(user)}${build ? `&build=${enc(build)}` : ""}`),
};
