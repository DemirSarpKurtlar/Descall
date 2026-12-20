/**
 * Chat games (Sohbet içi mini oyunlar, draft A "Sohbet kartı"), pure client rules. The server
 * (backend/lib/chatGames) decides everything; this module only reads its game view:
 * card token, slash command parsing (same aliases as the backend, parity in the selftest),
 * whose turn, the winning line to light up, the timer, the chat list line.
 * Points only: no credits, DesCoin, stakes or prizes.
 */
import COMMANDS from "../../../backend/content/chatGames/commands.json" with { type: "json" };


export const KINDS = Object.freeze(["xox", "c4", "words", "quiz"]);
export const TOKEN_RE = /^__game__:(xox|c4|words|quiz):([0-9a-f-]{8,64})$/i;
export const MEDIA_TYPE = "chat_game";

/** Players and length per kind ("2 kişi · 1 dk"); same numbers as backend META. */
export const META = Object.freeze({
  xox: { min: 2, max: 2, minutes: 1, tile: "b", icon: "grid" },
  c4: { min: 2, max: 2, minutes: 3, tile: "c", icon: "circle" },
  words: { min: 2, max: 8, minutes: 5, tile: "w", icon: "text" },
  quiz: { min: 2, max: 20, minutes: 2, tile: "q", icon: "question" },
});

/** Same words as backend/lib/chatGames/model.js (one file: backend/content/chatGames/commands.json). */
export const ALIASES = Object.freeze(Object.fromEntries(Object.entries(COMMANDS.aliases).map(([k, v]) => [k, Object.freeze(v.slice())])));
export const COMMAND_WORDS = Object.freeze(COMMANDS.commandWords.slice());

/**
 * The command word and kind words the menu shows come from the catalog (cgm.cmd.*: "oyun",
 * "dörtbağla", ...); every one of them must be one of ALIASES (selftest).
 */
export function commandsFor(t) {
  return { cmd: t("cgm.cmd.word"), xox: t("cgm.cmd.xox"), c4: t("cgm.cmd.c4"), words: t("cgm.cmd.words"), quiz: t("cgm.cmd.quiz") };
}

function fold(s) {
  return String(s || "").toLocaleLowerCase("tr-TR").normalize("NFC");
}

/** "/oyun xox @ayse" -> { kind, mention } | { kind: null } | null (not a game command). Same as the backend. */
export function parseCommand(text) {
  const m = String(text || "").trim().match(/^\/(\S+)(?:\s+(\S+))?(?:\s+@?(\S+))?\s*$/u);
  if (!m) return null;
  if (!COMMAND_WORDS.includes(fold(m[1]))) return null;
  if (!m[2]) return { kind: null, mention: null };
  const word = fold(m[2]);
  const kind = KINDS.find((k) => ALIASES[k].includes(word) || k === word) || null;
  if (!kind) return { kind: null, unknown: word, mention: null };
  return { kind, mention: m[3] ? String(m[3]).replace(/^@/, "") : null };
}

/**
 * The game menu for what is typed so far: null when the text is not (the start of) a game
 * command, else { kinds: matching kinds in menu order, exact: kind | null, mention }.
 * "/oy" already shows the menu (prefix of a command word), "/oyun dö" narrows it.
 */
export function slashQuery(text) {
  const raw = String(text || "");
  if (!raw.startsWith("/") || raw.includes("\n")) return null;
  const parts = raw.slice(1).split(/\s+/);
  const head = fold(parts[0]);
  if (!head) return null;
  const typedCmd = parts.length > 1;
  if (typedCmd ? !COMMAND_WORDS.includes(head) : !COMMAND_WORDS.some((w) => w.startsWith(head))) return null;
  const word = fold(parts[1] || "");
  const exact = word ? KINDS.find((k) => ALIASES[k].includes(word) || k === word) || null : null;
  const kinds = word && !exact ? KINDS.filter((k) => ALIASES[k].some((a) => a.startsWith(word))) : exact ? [exact] : KINDS.slice();
  const mention = parts[2] ? String(parts[2]).replace(/^@/, "") : null;
  return { kinds, exact, mention };
}

export function previewToken(kind, id) {
  return `__game__:${kind}:${id}`;
}

export function parseToken(text) {
  const m = String(text || "").trim().match(TOKEN_RE);
  return m ? { kind: m[1].toLowerCase(), gameId: m[2] } : null;
}

/**
 * A card row is one the server made (media type "chat_game"). The token alone is not enough:
 * anyone can type "__game__:xox:<id>" into a chat, and drawing that as a card would show a game
 * of another chat (playable by whoever can see it there) or a card that never loads.
 */
export function isGameMessage(message) {
  const mt = String(message?.mediaType || message?.media_type || "").toLowerCase();
  return mt === MEDIA_TYPE;
}

/**
 * The list / notification text of a message (same rule as backend lib/chatGames/model.js
 * plainPreview). Only a card row (media type "chat_game") may read as a game line; a typed
 * "__game__:xox:<id>" gets PLAIN_TOKEN_MARK (U+2060 word joiner, invisible) in front, so it
 * never parses as a token and the list shows the raw text.
 */
export const PLAIN_TOKEN_MARK = "\u2060";
export function plainPreview(text, mediaType) {
  const s = String(text ?? "");
  if (String(mediaType || "").toLowerCase() === MEDIA_TYPE) return s;
  return parseToken(s) ? PLAIN_TOKEN_MARK + s : s;
}

/** The raw text of a marked plain token (plainPreview), or null for anything else. */
export function unmarkPlainToken(text) {
  const s = String(text ?? "");
  return s.startsWith(PLAIN_TOKEN_MARK) && parseToken(s.slice(PLAIN_TOKEN_MARK.length)) ? s.slice(PLAIN_TOKEN_MARK.length) : null;
}

const LIVE_PHASES = new Set(["invite", "lobby", "active"]);

/**
 * The gold "win" glow runs only when this card itself saw the game go from an open phase to
 * "ended" while it was on screen. `prev` is what the card saw last ({ id, phase } or null);
 * a card loaded from history (null, or a different id) never glows.
 */
export function endGlowStep(prev, game, onScreen) {
  if (!game) return { seen: prev || null, glow: false };
  const seen = { id: game.id, phase: game.phase };
  const glow = Boolean(
    game.phase === "ended" && onScreen && prev && prev.id === game.id && LIVE_PHASES.has(prev.phase)
  );
  return { seen, glow };
}

/** Key of a game's pair (sorted player ids), so each pair keeps its own "last end seen". */
export function pairKeyOf(game) {
  return [...(game?.players || [])].map(String).sort().join("|");
}

/**
 * Tracks the newest end seen per pair: `note(game)` is true when this is a later end than the
 * last one seen for the same players (the score of that pair should be fetched again).
 */
export function createEndTracker() {
  const last = new Map();
  return {
    note(game) {
      if (!game || game.phase !== "ended") return false;
      const key = pairKeyOf(game);
      if (!key) return false;
      const at = Number(game.endedAt) || 0;
      if (at <= (last.get(key) || 0)) return false;
      last.set(key, at);
      return true;
    },
    reset() {
      last.clear();
    },
  };
}

const XOX_LINES = [
  [0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6],
];

/** Cells of the winning XOX line (or []). */
export function xoxWinLine(board = []) {
  for (const line of XOX_LINES) {
    const [a, b, c] = line;
    if (board[a] && board[a] === board[b] && board[a] === board[c]) return line;
  }
  return [];
}

/** Cells of every Dört Bağla line of 4+ (board index = row * cols + col, row 0 = top). */
export function c4WinCells(board = [], cols = 7, rows = 6) {
  const out = new Set();
  const at = (r, c) => (r >= 0 && r < rows && c >= 0 && c < cols ? board[r * cols + c] : null);
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const v = at(r, c);
      if (!v) continue;
      for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
        const cells = [];
        for (let k = 0; k < 4; k += 1) {
          if (at(r + dr * k, c + dc * k) !== v) break;
          cells.push((r + dr * k) * cols + (c + dc * k));
        }
        if (cells.length === 4) cells.forEach((x) => out.add(x));
      }
    }
  }
  return [...out];
}

/** Lowest free row of a column (the cell a disc would land in), or -1. */
export function c4DropCell(board = [], col, cols = 7, rows = 6) {
  for (let r = rows - 1; r >= 0; r -= 1) if (!board[r * cols + col]) return r * cols + col;
  return -1;
}

/** The mark of a player: "o" (orange, the starter) or "x" (blue). */
export function markOf(game, userId) {
  const g = game?.game;
  if (!g || !Array.isArray(g.players)) return null;
  const i = g.players.indexOf(String(userId));
  return i >= 0 && Array.isArray(g.marks) ? g.marks[i] : null;
}

export function isPlayer(game, userId) {
  return Array.isArray(game?.players) && game.players.includes(String(userId));
}

export function turnOf(game) {
  if (game?.phase !== "active") return null;
  return game?.game?.turn || null;
}

export function isMyTurn(game, meId) {
  const g = game?.game;
  if (game?.phase !== "active" || !g) return false;
  if (game.kind === "quiz") return isPlayer(game, meId) && !(g.left || []).includes(String(meId)) && g.phase === "q" && g.mine == null;
  return String(g.turn || "") === String(meId);
}

/** Seconds left on the running clock (turn, question, invite or lobby), or null. */
export function secondsLeft(game, now = Date.now()) {
  const at = Number(game?.deadlineAt);
  if (!Number.isFinite(at)) return null;
  return Math.max(0, Math.ceil((at - now) / 1000));
}

/** 0..1 of the current turn / question still left (the timer bar). */
export function timerFraction(game, now = Date.now()) {
  const g = game?.game;
  const at = Number(game?.deadlineAt);
  const total = Number(g?.turnMs) || 0;
  if (!Number.isFinite(at) || !total) return 0;
  return Math.max(0, Math.min(1, (at - now) / total));
}

/** "1:42" */
export function clock(seconds) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** "3. el": the round of a 2-player game (two moves a round, the current one counts). */
export function roundOf(game) {
  const n = Number(game?.game?.moveCount) || 0;
  return Math.floor(n / 2) + 1;
}

export function moveCountOf(game) {
  return Number(game?.game?.moveCount) || 0;
}

/** Result from the viewer's side: "won" | "lost" | "draw" | "other" (someone else won) | outcome | null. */
export function resultFor(game, meId) {
  const r = game?.result;
  if (!r) return null;
  if (r.outcome === "draw") return "draw";
  if (r.outcome !== "win") return r.outcome;
  const winners = (r.winners || []).map(String);
  if (winners.includes(String(meId))) return "won";
  return isPlayer(game, meId) ? "lost" : "other";
}

/** The pair's wins of this kind from the viewer's side: { me, them, draws } (null without a pair score). */
export function pairWins(game, meId, otherId) {
  const s = game?.score;
  if (!s || !s.wins) return null;
  return { me: Number(s.wins[String(meId)]) || 0, them: Number(s.wins[String(otherId)]) || 0, draws: Number(s.draws) || 0 };
}

/** The other player of a 2-player game. */
export function opponentOf(game, meId) {
  const ps = game?.players || [];
  if (ps.length === 2) return ps.find((p) => p !== String(meId)) || null;
  if (game?.phase === "invite" && Array.isArray(game.invited) && game.invited.length === 1) {
    return String(meId) === game.creatorId ? game.invited[0] : game.creatorId;
  }
  return null;
}

export function nameOf(game, userId, fallback = "") {
  const p = game?.people?.[String(userId)];
  return (p && (p.displayName || p.username)) || fallback;
}

/**
 * The chat list line ("XOX · sıra sende", "Dört Bağla daveti", "Kelime zinciri · Can oynuyor")
 * as { key, vars } under cgm.preview.*; null when the game is not known yet.
 */
export function previewOf(game, meId) {
  if (!game) return null;
  const kind = game.kind;
  if (game.phase === "invite" || game.phase === "lobby") return { key: "cgm.preview.invite", vars: { kind } };
  if (game.phase === "active") {
    if (isMyTurn(game, meId)) return { key: "cgm.preview.yourTurn", vars: { kind } };
    const turn = turnOf(game);
    if (turn) return { key: "cgm.preview.playing", vars: { kind, name: nameOf(game, turn) } };
    return { key: "cgm.preview.live", vars: { kind } };
  }
  const res = resultFor(game, meId);
  if (res === "won") return { key: "cgm.preview.won", vars: { kind } };
  if (res === "lost" || res === "other") return { key: "cgm.preview.wonBy", vars: { kind, name: nameOf(game, (game.result?.winners || [])[0]) } };
  if (res === "draw") return { key: "cgm.preview.draw", vars: { kind } };
  return { key: "cgm.preview.ended", vars: { kind } };
}

/** Quiz scoreboard rows, best first: [{ id, score, rank }]. */
export function quizBoard(game) {
  const scores = game?.game?.scores || {};
  return (game?.players || [])
    .map((id) => ({ id, score: Number(scores[id]) || 0 }))
    .sort((a, b) => b.score - a.score)
    .map((r, i) => ({ ...r, rank: i + 1 }));
}

/** Score card bars: [{ kind, me, them, draws, total }] in menu order. */
export function scoreBars(board) {
  return KINDS.map((k) => {
    const b = board?.byKind?.[k] || { me: 0, them: 0, draws: 0, games: 0 };
    return { kind: k, me: b.me || 0, them: b.them || 0, draws: b.draws || 0, total: (b.me || 0) + (b.them || 0) + (b.draws || 0) };
  });
}
