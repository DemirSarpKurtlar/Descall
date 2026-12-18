/** "Deneyimini kişiselleştir" API (frontend/backend/routes/interestServers.js). */
import { authedRequest } from "./authedHttp";

const BASE = "/api/onboarding/personalize";

/** { ready, status, auto, answers, questions, available, suggestions } (suggestions: false = skip the live scan). */
export const getPersonalize = ({ suggestions = true } = {}) => authedRequest(suggestions ? BASE : `${BASE}?suggestions=0`);
/** Save the answers (skip = "Şimdilik geç"); answers the new suggestions. */
export const savePersonalize = ({ answers, skip = false, step = "" }) =>
  authedRequest(BASE, { method: "PUT", body: { answers, skip, step } });
/** The flow (or its invite card) is opening by itself: claim it once per account ({ claimed, autoKind, invite, nextAt }). */
export const claimPersonalize = () => authedRequest(`${BASE}/claim`, { method: "POST", body: {} });
/** The invite card's buttons: "start" (Başla) or "later" (Şimdi değil) -> { nextAt }. */
export const personalizeInvite = (action) => authedRequest(`${BASE}/invite`, { method: "POST", body: { action } });
export const joinPersonalize = (serverIds) => authedRequest(`${BASE}/join`, { method: "POST", body: { serverIds } });
export const clearPersonalize = () => authedRequest(BASE, { method: "DELETE" });
