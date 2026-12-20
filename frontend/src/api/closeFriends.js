/**
 * Yakın arkadaşlar listesi (close-friends draft A "Instagram gibi", docs/design/close-friends/),
 * REST side. Backend: routes/closeFriends.js under /api/close-friends (requireAuth). Every answer
 * is about the caller's own list. Before the migration GETs answer `{ ready: false }` and writes
 * 503 `{ code: "not_ready" }`.
 *
 *   getCloseFriends()               GET    /          -> { ready, max, ids, count, friendIds }
 *   getCloseFriendsManage()         GET    /manage    -> { ready, max, list, friends, suggestions }
 *   saveCloseFriends(ids)           PUT    /  { ids } -> { ok, ids, count }
 *   addCloseFriend(userId)          PUT    /:userId   -> { ok, ids, onList }
 *   removeCloseFriend(userId)       DELETE /:userId   -> { ok, ids, onList }
 */
import { authedRequest } from "./authedHttp";

const BASE = "/api/close-friends";
const enc = (v) => encodeURIComponent(String(v ?? ""));

export const getCloseFriends = ({ signal } = {}) => authedRequest(BASE, { signal });
export const getCloseFriendsManage = () => authedRequest(`${BASE}/manage`);
export const saveCloseFriends = (ids) => authedRequest(BASE, { method: "PUT", body: { ids } });
export const addCloseFriend = (userId) => authedRequest(`${BASE}/${enc(userId)}`, { method: "PUT", body: {} });
export const removeCloseFriend = (userId) => authedRequest(`${BASE}/${enc(userId)}`, { method: "DELETE" });
