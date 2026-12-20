/**
 * Doğum günü (draft B "Kutlama kartı", docs/design/birthday/), REST side. Backend:
 * routes/birthdays.js under /api/birthdays (requireAuth). Before the migration every GET answers
 * `{ ready: false }` and writes answer 503 `{ code: "not_ready" }`.
 *
 *   getBirthdayFeed()                 GET  /           -> { ready, day, settings, me, friends }
 *   getBirthdaySettings()             GET  /settings   -> { ready, settings, date }
 *   saveBirthdaySettings(patch)       PUT  /settings   { visibility?, showYear? }
 *   muteBirthday(userId, muted)       PUT  /mute/:userId { muted }
 *   getMyBirthday()                   GET  /mine       -> { ready, today, items, celebrated, gifts }
 *   getFriendBirthdayToday(userId)    GET  /:userId/today (404 = not visible / not today)
 *   sendBirthdayCard(userId)          POST /:userId/card (409 already_sent)
 */
import { authedRequest } from "./authedHttp";

const BASE = "/api/birthdays";
const enc = (v) => encodeURIComponent(String(v ?? ""));

export const getBirthdayFeed = ({ signal } = {}) => authedRequest(`${BASE}`, { signal });
export const getBirthdaySettings = () => authedRequest(`${BASE}/settings`);
export const saveBirthdaySettings = (patch) => authedRequest(`${BASE}/settings`, { method: "PUT", body: patch || {} });
export const muteBirthday = (userId, muted) => authedRequest(`${BASE}/mute/${enc(userId)}`, { method: "PUT", body: { muted: Boolean(muted) } });
export const getMyBirthday = () => authedRequest(`${BASE}/mine`);
export const getFriendBirthdayToday = (userId) => authedRequest(`${BASE}/${enc(userId)}/today`);
export const sendBirthdayCard = (userId) => authedRequest(`${BASE}/${enc(userId)}/card`, { method: "POST", body: {} });
