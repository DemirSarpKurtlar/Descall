/**
 * Hooks for chat game cards: the game of a card message (store + batched load) and one
 * shared 1 s clock for every open card (no interval per card, none while nothing is open).
 */
import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { parseToken } from "../../../lib/chatGames/model.js";
import {
  ensureById,
  ensureByMessage,
  gamesReady,
  getGame,
  getGameByMessage,
  gamesVersion,
  subscribeGamesVersion,
  loadReady,
  subscribeGame,
  subscribeReady,
} from "../../../lib/chatGames/store.js";

/** The game drawn by a card message (its text is `__game__:<kind>:<id>`). */
export function useChatGame(message) {
  const tok = parseToken(message?.text);
  const gameId = tok?.gameId || null;
  const messageId = message?.id ? String(message.id) : null;
  const key = gameId ? `g:${gameId}` : messageId ? `m:${messageId}` : "";
  const subscribe = useCallback((fn) => (key ? subscribeGame(key, fn) : () => {}), [key]);
  const read = useCallback(() => (gameId ? getGame(gameId) : messageId ? getGameByMessage(messageId) : null), [gameId, messageId]);
  const game = useSyncExternalStore(subscribe, read, read);
  useEffect(() => {
    if (game) return;
    if (gameId) ensureById(gameId);
    else if (messageId) ensureByMessage(messageId);
  }, [game, gameId, messageId]);
  return { game, kind: game?.kind || tok?.kind || null, gameId: game?.id || gameId };
}

/** Is the feature live (migration applied)? null while unknown. */
export function useChatGamesReady() {
  const ready = useSyncExternalStore(subscribeReady, gamesReady, gamesReady);
  useEffect(() => {
    loadReady();
  }, []);
  return ready;
}

const tickSubs = new Set();
let tickTimer = 0;

function tickStart() {
  if (tickTimer || typeof window === "undefined") return;
  tickTimer = window.setInterval(() => {
    const now = Date.now();
    for (const fn of [...tickSubs]) fn(now);
  }, 1000);
}

function tickStop() {
  if (!tickTimer || tickSubs.size) return;
  window.clearInterval(tickTimer);
  tickTimer = 0;
}

/** Date.now() refreshed every second while `active` (an open game on screen). */
export function useNow(active) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!active) return undefined;
    setNow(Date.now());
    tickSubs.add(setNow);
    tickStart();
    return () => {
      tickSubs.delete(setNow);
      tickStop();
    };
  }, [active]);
  return now;
}

/** Re-renders a chat list row when any game changes (its "XOX · sıra sende" line). */
export function useGamesVersion() {
  return useSyncExternalStore(subscribeGamesVersion, gamesVersion, gamesVersion);
}
