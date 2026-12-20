import { authedRequest } from "./authedHttp";

/** Arkadaşlık yıl dönümü (backend routes/friendAnniversary.js). */
export const getAnniversaryToday = () => authedRequest("/api/friend-anniversary/today");
export const getFriendAnniversary = (peerId, { fresh = false } = {}) =>
  authedRequest(`/api/friend-anniversary/${encodeURIComponent(peerId)}${fresh ? "?fresh=1" : ""}`);
export const getAnniversarySettings = () => authedRequest("/api/friend-anniversary/settings");
export const saveAnniversarySettings = (patch) => authedRequest("/api/friend-anniversary/settings", { method: "PUT", body: patch });
