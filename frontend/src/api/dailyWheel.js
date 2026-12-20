import { authedRequest } from "./authedHttp";

/** Günlük çark (backend routes/dailyWheel.js). */
export const getDailyWheel = ({ fresh = false } = {}) => authedRequest(`/api/daily-wheel${fresh ? "?fresh=1" : ""}`);
export const spinDailyWheel = (seq) => authedRequest("/api/daily-wheel/spin", { method: "POST", body: seq ? { seq } : {} });
export const getDailyWheelTryOptions = () => authedRequest("/api/daily-wheel/try-options");
export const useDailyWheelTry = (spinId, itemId) =>
  authedRequest(`/api/daily-wheel/spins/${encodeURIComponent(spinId)}/try`, { method: "POST", body: { itemId } });
export const saveDailyWheelSettings = (patch) => authedRequest("/api/daily-wheel/settings", { method: "PUT", body: patch });
