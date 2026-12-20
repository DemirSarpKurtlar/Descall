/** Window events of chat games: the score sheet (DM header chip, finished card "Skor"). */
export const GAME_SCORE_EVENT = "descall:game-score";

export function openGameScore(peerId) {
  if (typeof window === "undefined" || !peerId) return;
  window.dispatchEvent(new CustomEvent(GAME_SCORE_EVENT, { detail: { peerId: String(peerId) } }));
}
