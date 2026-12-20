/**
 * Descall Yılın, REST side. Backend: routes/yearRecap.js under /api/year (requireAuth).
 * Before the migration GET answers `{ ready: false }` and writes answer 503 `{ code: "not_ready" }`.
 *
 *   getYearRecap()          GET  /            -> { ready, available, recap, slides, ... } (lib/yearRecap/model.js ownerView)
 *   markYearRecap(field)    POST /seen | /dismiss | /shared
 *   getYearAbout(ownerId)   GET  /about/:id   -> { owner, rank, minutes, dm } (404 = nothing to show)
 *   getYearPrefs()          GET  /prefs       -> { ready, hideMe }
 *   saveYearPrefs(patch)    PUT  /prefs { hideMe }
 */
import { authedRequest } from "./authedHttp";

const BASE = "/api/year";
const enc = (v) => encodeURIComponent(String(v ?? ""));

export const getYearRecap = ({ signal } = {}) => authedRequest(`${BASE}`, { signal });
export const markYearRecap = (field) => authedRequest(`${BASE}/${field === "dismissed" ? "dismiss" : field}`, { method: "POST", body: {} });
export const getYearAbout = (ownerId) => authedRequest(`${BASE}/about/${enc(ownerId)}`);
export const getYearPrefs = () => authedRequest(`${BASE}/prefs`);
export const saveYearPrefs = (patch) => authedRequest(`${BASE}/prefs`, { method: "PUT", body: patch });
