import { authedRequest } from "./authedHttp";
import { adminFetch } from "./adminHttp";

/** Special badges (2026-10-26). Never sold: users only read and wear; admins grant and take back. */
export const getSpecialBadgeCatalog = () => authedRequest("/api/special-badges/catalog");
export const getUserSpecialBadges = (userId) =>
  authedRequest(`/api/special-badges/users/${encodeURIComponent(userId || "me")}`);
/** Automatic rules that are on (the celebration's locked "Sıradaki" card). */
export const getEnabledAutoBadges = () => authedRequest("/api/special-badges/auto");
/** Vault progress of the switched-on counter badges: { progress: { id: { have, need } } }. */
export const getSpecialBadgeProgress = () => authedRequest("/api/special-badges/me/progress");
/** In-app secret (Gizli Geçit): the Konami code or 7 taps on the Descall logo. Always { ok: true }. */
export const sendSpecialBadgeSecret = (code) =>
  authedRequest("/api/special-badges/me/secret", { method: "POST", body: { code: String(code || "") } });
export const setEquippedSpecialBadge = (badgeId) =>
  authedRequest("/api/special-badges/me/equipped", { method: "PUT", body: { badgeId: badgeId || null } });

export const adminSpecialBadgesOverview = () => adminFetch("/special-badges");
export const adminSpecialBadgeHolders = (badgeId) => adminFetch(`/special-badges/${encodeURIComponent(badgeId)}/holders`);
export const adminSpecialBadgeAudit = ({ limit = 30, badgeId } = {}) =>
  adminFetch(`/special-badges/audit?limit=${limit}${badgeId ? `&badgeId=${encodeURIComponent(badgeId)}` : ""}`);
export const adminGrantSpecialBadge = (badgeId, { userId, note } = {}) =>
  adminFetch(`/special-badges/${encodeURIComponent(badgeId)}/grant`, { method: "POST", body: JSON.stringify({ userId, note: note || "" }) });
export const adminRevokeSpecialBadge = (badgeId, { userId, reason } = {}) =>
  adminFetch(`/special-badges/${encodeURIComponent(badgeId)}/revoke`, { method: "POST", body: JSON.stringify({ userId, reason: reason || "" }) });
export const adminSearchPeople = (q) => adminFetch(`/people/search?q=${encodeURIComponent(q)}`);

/** Automatic badge rules (lib/autoBadges): switches, dry-run counts, run now. */
export const adminAutoBadgeRules = ({ counts = false, fresh = false } = {}) =>
  adminFetch(`/special-badges/auto${counts ? `?counts=1${fresh ? "&fresh=1" : ""}` : ""}`);
export const adminSetAutoBadgeRule = (badgeId, enabled) =>
  adminFetch(`/special-badges/auto/${encodeURIComponent(badgeId)}`, { method: "PUT", body: JSON.stringify({ enabled: Boolean(enabled) }) });
export const adminRunAutoBadgeRule = (badgeId) =>
  adminFetch(`/special-badges/auto/${encodeURIComponent(badgeId)}/run`, { method: "POST", body: JSON.stringify({}) });
