"use strict";

/**
 * Which messages earn DesCoin (message_activity), before the ledger caps in
 * descoin.js. Per-process and in memory: a heuristic, not part of the durable
 * ledger. The rules are shown to users in Ayarlar > Cüzdan ve kazanç
 * (coinpop.settings.rule*), so keep them in step:
 *   - the same text again within 60 s earns nothing ("repeat");
 *   - at most one earning message every 15 s ("pace");
 *   - a message needs at least 2 letters or digits; a lone character, emoji
 *     or Descall sticker token earns nothing ("short").
 */

const DEDUPE_WINDOW_MS = 60_000;
const PACE_MS = 15_000;
const MIN_WORD_CHARS = 2;

const lastMessageTextByUser = new Map(); // userId -> { text, at }
const lastPaidAtByUser = new Map(); // userId -> ms

function wordChars(text) {
  const plain = String(text || "")
    .replace(/:ds-[a-z0-9-]+:/gi, " ")
    .replace(/<[@#][&!]?[A-Za-z0-9_-]+>/g, " ");
  const m = plain.match(/[\p{L}\p{N}]/gu);
  return m ? m.length : 0;
}

/** { ok, reason } — reason is "empty" | "repeat" | "short" | "pace" when not ok. */
function messageEarnVerdict(userId, text, now = Date.now()) {
  const prev = lastMessageTextByUser.get(userId);
  lastMessageTextByUser.set(userId, { text, at: now });
  if (!text || !String(text).trim()) return { ok: false, reason: "empty" };
  if (prev && prev.text === text && now - prev.at < DEDUPE_WINDOW_MS) return { ok: false, reason: "repeat" };
  if (wordChars(text) < MIN_WORD_CHARS) return { ok: false, reason: "short" };
  const lastPaid = lastPaidAtByUser.get(userId) || 0;
  if (now - lastPaid < PACE_MS) return { ok: false, reason: "pace" };
  lastPaidAtByUser.set(userId, now);
  if (lastPaidAtByUser.size > 50_000) {
    const cutoff = now - PACE_MS;
    for (const [k, at] of lastPaidAtByUser) if (at < cutoff) lastPaidAtByUser.delete(k);
  }
  if (lastMessageTextByUser.size > 50_000) {
    const cutoff = now - DEDUPE_WINDOW_MS;
    for (const [k, v] of lastMessageTextByUser) if (v.at < cutoff) lastMessageTextByUser.delete(k);
  }
  return { ok: true, reason: null };
}

function shouldCreditMessage(userId, text) {
  return messageEarnVerdict(userId, text).ok;
}

function _reset() {
  lastMessageTextByUser.clear();
  lastPaidAtByUser.clear();
}

module.exports = {
  shouldCreditMessage,
  messageEarnVerdict,
  wordChars,
  DEDUPE_WINDOW_MS,
  PACE_MS,
  MIN_WORD_CHARS,
  _reset,
};
