"use strict";

/**
 * Voice note length on the server (draft A, Dec 2026). A voice note stores its
 * duration as the message content "__voice__:<seconds>" (no DB column), and the
 * client sends both `duration` and that text. Neither is trusted as-is: before,
 * any text starting with "__voice__:" was stored verbatim ("__voice__:abc",
 * "__voice__:1e9"), so every reader had to cope with junk.
 *
 * The recorder stops at 5:00 (VOICE_MAX_MS in src/lib/voiceRecorderModel.js) and
 * measures the length from the decoded audio, so a canonical value is a whole
 * number of seconds in 1..VOICE_MAX_SECONDS (a little slack for older clients
 * whose timers drifted).
 */

const VOICE_MAX_SECONDS = 360;
const VOICE_RE = /^__voice__:(\d{1,7}(?:\.\d{1,3})?)$/;

/** Seconds written in "__voice__:N", or null when the text is not exactly that. */
function parseVoiceSeconds(text) {
  const m = VOICE_RE.exec(String(text ?? "").trim());
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
}

function clampSeconds(n) {
  return Math.min(VOICE_MAX_SECONDS, Math.max(1, Math.round(n)));
}

/**
 * Canonical length of a voice note in whole seconds: the `duration` field when it
 * is a positive number, else the one in the text, else 1. Always 1..VOICE_MAX_SECONDS.
 */
function voiceNoteSeconds({ duration, text } = {}) {
  const d = Number(duration);
  if (Number.isFinite(d) && d > 0) return clampSeconds(d);
  const fromText = parseVoiceSeconds(text);
  if (fromText != null && fromText > 0) return clampSeconds(fromText);
  return 1;
}

/** Stored content of a voice note: always "__voice__:<1..360>". */
function voiceNoteContent(args = {}) {
  return `__voice__:${voiceNoteSeconds(args)}`;
}

module.exports = { VOICE_MAX_SECONDS, parseVoiceSeconds, voiceNoteSeconds, voiceNoteContent };
