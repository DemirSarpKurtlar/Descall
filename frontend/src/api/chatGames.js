/**
 * Chat games REST (backend routes/chatGames.js under /api/chat-games, signed in).
 * Before the migration GETs answer { ready: false } and writes 503 { code: "not_ready" }.
 * A refused move answers 409 with the current `game`, which the store keeps (a card that
 * missed an update resyncs), so this module returns { ok, status, code, game } for writes.
 */
import { authedRequest } from "./authedHttp";
import { apiBase, failoverOnNodeDownResponse, failoverOnTransportError } from "../lib/nodeRouting";
import { getToken } from "../lib/storage";

const BASE = "/api/chat-games";
const enc = (v) => encodeURIComponent(String(v ?? ""));

export const getChatGamesStatus = () => authedRequest(`${BASE}/status`);
export const getGamesByMessages = (ids) => authedRequest(`${BASE}/messages?ids=${ids.map(enc).join(",")}`);
export const getGamesByIds = (ids) => authedRequest(`${BASE}/games?ids=${ids.map(enc).join(",")}`);
export const getGameScore = (peerId) => authedRequest(`${BASE}/score/${enc(peerId)}`);

async function post(path, body = {}) {
  const token = getToken();
  let res;
  try {
    res = await fetch(`${apiBase()}${path}`, {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: JSON.stringify(body),
    })
      .catch(failoverOnTransportError)
      .then(failoverOnNodeDownResponse);
  } catch {
    return { ok: false, status: 0, code: "network", game: null };
  }
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, code: data?.code || (res.ok ? null : "failed"), game: data?.game || null, gameId: data?.gameId || null };
}

/** chat: { scope: "dm", peerId } | { scope: "group", groupId } | { scope: "server", serverId, channelId } */
export const startChatGame = (chat, kind, { opponentId = null, opponentUsername = null, lang } = {}) =>
  post(`${BASE}/start`, { ...chat, kind, opponentId, opponentUsername, lang });
export const actChatGame = (gameId, op, payload = {}) => post(`${BASE}/${enc(gameId)}/${op}`, payload);
export const rematchChatGame = (gameId, { lang } = {}) => post(`${BASE}/${enc(gameId)}/rematch`, { lang });
