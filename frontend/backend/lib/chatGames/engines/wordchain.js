"use strict";

/**
 * Kelime zinciri (word chain), 2 to 8 players, points only.
 *
 * Players take turns in join order; players[0] (who started) goes first and may play any word.
 * Every next word starts with the last letter of the previous one ("Son harfle başla"). A word
 * that was already played or is not in the game language's dictionary eliminates its player
 * (draft A: "tekrar eden ya da sözlükte olmayan kelime turu kaybettirir"), so does a turn that
 * runs out (TURN_MS, 30 s) and "Pes et". A word with the wrong first letter is refused and the
 * turn goes on (the card stops it before it is sent). The last player standing wins; after
 * MAX_WORDS words the players still in share a draw.
 *
 * The dictionary comes in through ctx.dict(lang) -> { has(word), startsWith(letter) } so the
 * engine stays pure (lib/chatGames/dictionary.js on the server, a Set in tests).
 *
 * State: { kind, lang, players, alive[], turn (id), words[{ w, by }], need, turnMs, deadlineAt,
 *          out[{ id, reason, word }], end }
 */

const C = require("./common");

const KIND = "words";
const TURN_MS = 30000;
const MAX_WORDS = 60;
const MIN_LEN = 2;
const MAX_LEN = 24;

const LETTERS = Object.freeze({
  tr: "abcçdefgğhıijklmnoöprsştuüvyzqwx",
  en: "abcdefghijklmnopqrstuvwxyz",
  de: "abcdefghijklmnopqrstuvwxyzäöüß",
  es: "abcdefghijklmnopqrstuvwxyzñáéíóúü",
  fr: "abcdefghijklmnopqrstuvwxyzàâæçéèêëîïôœùûüÿ",
  pt: "abcdefghijklmnopqrstuvwxyzáâãàçéêíóôõú",
  ru: "абвгдеёжзийклмнопрстуфхцчшщъыьэюя",
});

const LANGS = Object.freeze(Object.keys(LETTERS));

function langOf(lang) {
  const l = String(lang || "").toLowerCase();
  if (LETTERS[l]) return l;
  const base = l.slice(0, 2);
  return LETTERS[base] ? base : "en";
}

function lower(text, lang) {
  const tag = lang === "tr" ? "tr-TR" : lang;
  try {
    return String(text).toLocaleLowerCase(tag);
  } catch {
    return String(text).toLowerCase();
  }
}

/** Trimmed, lowercased word in the game language, or null when it has other characters. */
function normalizeWord(text, lang) {
  const l = langOf(lang);
  const w = lower(String(text || "").trim().normalize("NFC"), l);
  if (w.length < MIN_LEN || w.length > MAX_LEN) return null;
  const letters = LETTERS[l];
  for (const ch of w) if (!letters.includes(ch)) return null;
  return w;
}

/** The letter compared at the seams: diacritics folded except where the language spells them as letters. */
function foldLetter(ch, lang) {
  if (lang === "tr" || lang === "ru") return ch === "ё" ? "е" : ch;
  if (lang === "es" && ch === "ñ") return ch;
  if (lang === "de" && ch === "ß") return "s";
  const base = ch.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  if (ch === "æ") return "a";
  if (ch === "œ") return "o";
  return base || ch;
}

const SKIP_END = Object.freeze({ tr: ["ğ"], ru: ["ь", "ъ", "ы"] });

/** The letter the next word has to start with. */
function chainLetter(word, lang, dict = null) {
  const l = langOf(lang);
  const chars = [...word];
  const skip = SKIP_END[l] || [];
  for (let i = chars.length - 1; i >= 0 && i >= chars.length - 3; i -= 1) {
    const ch = foldLetter(chars[i], l);
    if (skip.includes(ch)) continue;
    if (dict && typeof dict.startsWith === "function" && !dict.startsWith(ch)) continue;
    return ch;
  }
  return foldLetter(chars[chars.length - 1], l);
}

function startsRight(word, need, lang) {
  if (!need) return true;
  return foldLetter([...word][0], langOf(lang)) === need;
}

function start(players, ctx = {}, opts = {}) {
  if (!Array.isArray(players) || players.length < 2 || players.length > 8) throw new RangeError("word chain needs 2 to 8 players");
  const now = C.nowOf(ctx);
  const turnMs = C.isInt(opts.turnMs) ? Math.min(120000, Math.max(5000, opts.turnMs)) : TURN_MS;
  const ids = players.map(C.id);
  return {
    kind: KIND,
    lang: langOf(opts.lang),
    players: ids,
    alive: ids.slice(),
    turn: ids[0],
    words: [],
    need: null,
    turnMs,
    deadlineAt: now + turnMs,
    out: [],
    end: null,
  };
}

function nextAlive(s, fromId) {
  const order = s.players.filter((p) => s.alive.includes(p) || p === fromId);
  const i = order.indexOf(fromId);
  for (let k = 1; k <= order.length; k += 1) {
    const cand = order[(i + k) % order.length];
    if (cand !== fromId && s.alive.includes(cand)) return cand;
  }
  return null;
}

/** Removes `pid` and moves the turn on (or ends the game). */
function eliminate(s, pid, reason, word, now) {
  const next = s.turn === pid ? nextAlive(s, pid) : s.turn;
  s.alive = s.alive.filter((p) => p !== pid);
  s.out.push({ id: pid, reason, word: word || null });
  if (s.alive.length <= 1) {
    s.end = { winner: s.alive[0] || null, draw: false, reason: "last", alive: s.alive.slice() };
    s.deadlineAt = null;
    s.turn = null;
    return s;
  }
  if (s.turn === pid) {
    s.turn = next;
    s.deadlineAt = now + s.turnMs;
  }
  return s;
}

/** action: { type: "word", word } | { type: "forfeit" } */
function act(state, playerId, action = {}, ctx = {}) {
  if (state.end) return C.fail(state, "GAME_OVER");
  const pid = C.id(playerId);
  if (!state.players.includes(pid)) return C.fail(state, "NOT_A_PLAYER");
  if (!state.alive.includes(pid)) return C.fail(state, "ELIMINATED");
  const now = C.nowOf(ctx);
  if (action.type === "forfeit") {
    const s = eliminate(C.clone(state), pid, "forfeit", null, now);
    return C.ok(s, [{ type: "out", id: pid, reason: "forfeit" }]);
  }
  if (action.type !== "word") return C.fail(state, "BAD_ACTION");
  if (state.turn !== pid) return C.fail(state, "NOT_YOUR_TURN");
  if (state.deadlineAt != null && now >= state.deadlineAt) return C.fail(state, "TOO_LATE");
  const word = normalizeWord(action.word, state.lang);
  if (!word) return C.fail(state, "BAD_WORD");
  if (!startsRight(word, state.need, state.lang)) return C.fail(state, "WRONG_LETTER");
  const dict = typeof ctx.dict === "function" ? ctx.dict(state.lang) : null;
  const s = C.clone(state);
  if (s.words.some((x) => x.w === word)) {
    eliminate(s, pid, "repeat", word, now);
    return C.ok(s, [{ type: "out", id: pid, reason: "repeat", word }]);
  }
  if (!dict || !dict.has(word)) {
    eliminate(s, pid, "unknown", word, now);
    return C.ok(s, [{ type: "out", id: pid, reason: "unknown", word }]);
  }
  s.words.push({ w: word, by: pid });
  s.need = chainLetter(word, s.lang, dict);
  if (s.words.length >= MAX_WORDS) {
    s.end = { winner: null, draw: true, reason: "full", alive: s.alive.slice() };
    s.deadlineAt = null;
    s.turn = null;
    return C.ok(s, [{ type: "word", word, by: pid }, { type: "end", reason: "full" }]);
  }
  s.turn = nextAlive(s, pid);
  s.deadlineAt = now + s.turnMs;
  return C.ok(s, [{ type: "word", word, by: pid }]);
}

function tick(state, ctx = {}) {
  if (state.end || state.deadlineAt == null) return C.ok(state, []);
  const now = C.nowOf(ctx);
  if (now < state.deadlineAt) return C.ok(state, []);
  const pid = state.turn;
  const s = eliminate(C.clone(state), pid, "timeout", null, now);
  return C.ok(s, [{ type: "out", id: pid, reason: "timeout" }]);
}

function deadline(state) {
  return state.end ? null : state.deadlineAt;
}

function view(state) {
  return {
    kind: KIND,
    lang: state.lang,
    players: state.players.slice(),
    alive: state.alive.slice(),
    turn: state.end ? null : state.turn,
    words: state.words.map((x) => ({ w: x.w, by: x.by })),
    need: state.need,
    moveCount: state.words.length,
    turnMs: state.turnMs,
    deadlineAt: deadline(state),
    out: state.out.map((x) => ({ id: x.id, reason: x.reason, word: x.word })),
    end: state.end ? C.clone(state.end) : null,
  };
}

function outcome(state) {
  if (!state.end) return null;
  if (state.end.draw) return { winners: state.end.alive.slice(), draw: true, reason: state.end.reason };
  return { winners: state.end.winner ? [state.end.winner] : [], draw: false, reason: state.end.reason };
}

module.exports = {
  KIND, TURN_MS, MAX_WORDS, LETTERS, LANGS, MIN_PLAYERS: 2, MAX_PLAYERS: 8,
  langOf, normalizeWord, foldLetter, chainLetter, startsRight,
  start, act, tick, deadline, view, outcome,
};
