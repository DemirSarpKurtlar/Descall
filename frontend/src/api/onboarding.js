/** "Başla panosu" API (frontend/backend/routes/onboarding.js). */
import { authedRequest } from "./authedHttp";
import { apiBase } from "../lib/nodeRouting";
import { httpError } from "./httpError";

export const getOnboardingState = () => authedRequest("/api/onboarding/state");
export const saveOnboardingInterests = (interests) =>
  authedRequest("/api/onboarding/interests", { method: "PUT", body: { interests } });
export const getServerPreview = (serverId, channelId) =>
  authedRequest(
    `/api/onboarding/servers/${encodeURIComponent(serverId)}/preview${channelId ? `?channel=${encodeURIComponent(channelId)}` : ""}`
  );
export const trackFirstMessage = ({ serverId, channelId, messageId }) =>
  authedRequest(
    `/api/onboarding/track?serverId=${encodeURIComponent(serverId)}&channelId=${encodeURIComponent(channelId)}&messageId=${encodeURIComponent(messageId)}`
  );
export const sendOnboardingEvent = (event, props = {}) =>
  authedRequest("/api/onboarding/event", { method: "POST", body: { event, props } }).catch(() => null);
export const setOnboardingHidden = (hidden) => authedRequest("/api/onboarding/hide", { method: "POST", body: { hidden } });
export const undoOnboardingJoin = ({ messageId, serverId }) =>
  authedRequest("/api/onboarding/undo", { method: "POST", body: { messageId, serverId } }).catch(() => null);
export const getInviteQr = () => authedRequest("/api/onboarding/invite-qr");

// ---- "İlk gün planı" (first-week draft A) --------------------------------------------

/** Team-link landing calls work logged out (no token). 204 answers return null. */
async function publicOnb(path, { method = "GET", body, signal } = {}) {
  let res;
  try {
    res = await fetch(`${apiBase()}/api/onboarding${path}`, {
      method,
      signal,
      cache: "no-store",
      headers: body !== undefined ? { "Content-Type": "application/json" } : {},
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (err) {
    if (err?.name === "AbortError") throw err;
    const e = new Error("offline");
    e.status = 0;
    e.code = "OFFLINE";
    throw e;
  }
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = httpError(data, res.status);
    if (data?.code) err.code = data.code;
    throw err;
  }
  return data;
}

export const getTeamLanding = (slug, opts) => publicOnb(`/team/landing/${encodeURIComponent(slug)}`, opts);
export const recordTeamOpen = (body) => publicOnb("/team/open", { method: "POST", body });
export const markTeamStarted = (slug) => publicOnb("/team/started", { method: "POST", body: { slug } }).catch(() => null);
export const attachTeam = (code) => authedRequest("/api/onboarding/team/attach", { method: "POST", body: { code } });
export const getTeamQr = () => authedRequest("/api/onboarding/team/qr");
export const setVoicePlan = (body) => authedRequest("/api/onboarding/plan", { method: "PUT", body });
export const rememberTeamGroup = (groupId) => authedRequest("/api/onboarding/team/group", { method: "POST", body: { groupId } });
