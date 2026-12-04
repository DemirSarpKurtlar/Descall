import { authedRequest } from "./authedHttp";

/** DM serisi (backend routes/dmStreaks.js). */
export const listDmStreaks = () => authedRequest("/api/dm-streaks");
export const restoreDmStreak = (peerId, { pay = false } = {}) =>
  authedRequest(`/api/dm-streaks/${encodeURIComponent(peerId)}/restore`, { method: "POST", body: { pay } });
export const getDmStreakSettings = () => authedRequest("/api/dm-streaks/settings");
export const saveDmStreakSettings = (patch) => authedRequest("/api/dm-streaks/settings", { method: "PUT", body: patch });
export const getDmStreakBest = (userId) => authedRequest(`/api/dm-streaks/best/${encodeURIComponent(userId)}`);
