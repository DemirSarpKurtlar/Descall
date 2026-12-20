"use strict";

/**
 * Message translation (owner pick draft A "Yerinde çeviri", docs/design/message-translate/):
 * pure rules. No I/O; tested by model.selftest.cjs.
 *
 *   protect(text)       mentions, roles, channels, server emoji, stickers, :shortcodes:, links,
 *                       code and **bold** markers become numbered placeholders ⟦n⟧, so the
 *                       provider never sees an id or a username and cannot change them
 *   restore(out, toks)  every placeholder exactly once, nothing unknown; else rejected
 *   translatableText    the text of a stored row that may be translated (null otherwise)
 *   contentHash         sha256 of the stored content: a cached translation belongs to it
 *   createWindowLimiter sliding per-key counters (30 / min, 500 / day per user)
 */

const crypto = require("crypto");
const { detectLang, baseLang } = require("./langDetect");
const { spoilerRanges } = require("../spoiler");

const LIMITS = Object.freeze({
  perMinute: 30,
  perDay: 500,
  ipPerMinute: 120,
  maxChars: 4000,
  defaultDailyChars: 2_000_000,
});

/** Live app languages a reader can ask for (frontend/src/i18n/locales.json, live). */
const TARGETS = Object.freeze(["en", "tr", "de", "es", "fr", "pt-BR", "ru"]);
const LANG_NAMES = Object.freeze({ tr: "Turkish", en: "English", de: "German", es: "Spanish", fr: "French", "pt-BR": "Brazilian Portuguese", ru: "Russian" });

const OPEN = "⟦";
const CLOSE = "⟧";
const PH_RE = /⟦(\d{1,3})⟧/g;

// Spoiler markers (draft A): the two "||" of every spoiler part become placeholders too, so the
// translated hidden words stay between them (restore() checks the order).
const SPOILER_MARK = "||";

// Order matters: code first (its contents are never touched), then spoiler markers, tokens,
// links (they stop at a placeholder, so a link never swallows a spoiler marker), names.
const CODE_PROTECT = [/```[\s\S]*?```/g, /`[^`\n]+`/g];
const PROTECT = [
  /<(?:@&?|#|a?:[\w~-]{1,40}:|sticker:)[^<>\s]{1,140}>/g,
  /:ds-[\w-]{1,80}:/g,
  /:[\w+-]{2,40}:/g,
  /\bhttps?:\/\/[^\s<>⟦|]+/gi,
  /\bwww\.[^\s<>⟦|]+/gi,
  /\b[a-z0-9][a-z0-9-]*(?:\.[a-z0-9-]+)*\.(?:com|net|org|io|gg|tv|me|app|dev|co|tr|de|fr|es|ru|br|link|xyz)(?:\/[^\s<>⟦|]*)?/gi,
  /@(?:everyone|here)\b/g,
  /(?<![\w@])@[\w.]{2,32}/g,
  /\*\*/g,
];

/**
 * Text with every protected part replaced by ⟦n⟧. Returns null when the text already
 * contains the placeholder brackets (we could not tell ours from the writer's).
 */
function protect(text) {
  let s = String(text || "");
  if (s.includes(OPEN) || s.includes(CLOSE)) return null;
  const tokens = [];
  const swap = (re) => {
    s = s.replace(re, (m) => {
      // A match that swallowed an earlier placeholder (a link ending in ⟦3⟧) keeps it as is.
      if (m.includes(OPEN)) return m;
      tokens.push(m);
      return `${OPEN}${tokens.length - 1}${CLOSE}`;
    });
  };
  for (const re of CODE_PROTECT) swap(re);
  // Spoiler markers in text order (open, close, open, close...), after code was taken out.
  const ranges = spoilerRanges(s);
  if (ranges.length) {
    let out = "";
    let at = 0;
    for (const r of ranges) {
      tokens.push(SPOILER_MARK);
      const a = `${OPEN}${tokens.length - 1}${CLOSE}`;
      tokens.push(SPOILER_MARK);
      const b = `${OPEN}${tokens.length - 1}${CLOSE}`;
      out += s.slice(at, r.start) + a + s.slice(r.start + 2, r.end - 2) + b;
      at = r.end;
    }
    s = out + s.slice(at);
  }
  for (const re of PROTECT) swap(re);
  return { text: s, tokens };
}

/** Indices of spoiler marker tokens in token order, paired (open, close). */
function spoilerPairs(tokens) {
  const marks = [];
  tokens.forEach((t, i) => {
    if (t === SPOILER_MARK) marks.push(i);
  });
  const pairs = [];
  for (let k = 0; k + 1 < marks.length; k += 2) pairs.push([marks[k], marks[k + 1]]);
  return { pairs, odd: marks.length % 2 === 1 };
}

/** Placeholders back to their originals; { ok:false } when one is missing, doubled or unknown. */
function restore(translated, tokens) {
  const s = String(translated == null ? "" : translated);
  const seen = new Map();
  for (const m of s.matchAll(PH_RE)) {
    const n = Number(m[1]);
    seen.set(n, (seen.get(n) || 0) + 1);
  }
  for (let i = 0; i < tokens.length; i += 1) if (seen.get(i) !== 1) return { ok: false, reason: "placeholder" };
  for (const n of seen.keys()) if (n >= tokens.length) return { ok: false, reason: "placeholder" };
  // Spoilers: every pair still open < close, in the source order, with something inside.
  const { pairs, odd } = spoilerPairs(tokens);
  if (odd) return { ok: false, reason: "spoiler" };
  if (pairs.length) {
    const pos = (i) => s.indexOf(`${OPEN}${i}${CLOSE}`);
    let last = -1;
    for (const [a, b] of pairs) {
      const pa = pos(a);
      const pb = pos(b);
      if (pa <= last || pb <= pa) return { ok: false, reason: "spoiler" };
      if (!s.slice(pa + `${OPEN}${a}${CLOSE}`.length, pb).trim()) return { ok: false, reason: "spoiler" };
      last = pb;
    }
  }
  const out = s.replace(PH_RE, (_, n) => tokens[Number(n)]);
  if (out.includes(OPEN) || out.includes(CLOSE)) return { ok: false, reason: "placeholder" };
  // The restored text must read as the same number of spoiler parts (nothing leaked out).
  if (pairs.length && spoilerRanges(out).length !== pairs.length) return { ok: false, reason: "spoiler" };
  return { ok: true, text: out };
}

/** Cut a protected text at `max` characters on a word boundary, never inside a placeholder. */
function cutProtected(masked, max = LIMITS.maxChars, tokens = null) {
  const s = String(masked || "");
  if (s.length <= max) return { text: s, truncated: false };
  let cut = s.slice(0, max);
  const open = cut.lastIndexOf(OPEN);
  if (open > cut.lastIndexOf(CLOSE)) cut = cut.slice(0, open);
  const space = cut.search(/\s\S*$/);
  if (space > max * 0.6) cut = cut.slice(0, space);
  // Never end inside a spoiler: a cut after its opening marker is moved before it, so the
  // hidden words are left out with "Devamı çevrilmedi", never shown in the clear.
  if (Array.isArray(tokens)) {
    const marks = [...cut.matchAll(PH_RE)].filter((m) => tokens[Number(m[1])] === SPOILER_MARK);
    if (marks.length % 2 === 1) cut = cut.slice(0, marks[marks.length - 1].index);
  }
  return { text: cut.trimEnd(), truncated: true };
}

/** Placeholders a cut text still carries, renumbered from 0 (restore() wants every one). */
function keepUsed(masked, tokens) {
  const used = [];
  const map = new Map();
  const text = String(masked).replace(PH_RE, (_, n) => {
    const i = Number(n);
    if (!map.has(i)) {
      map.set(i, used.length);
      used.push(tokens[i]);
    }
    return `${OPEN}${map.get(i)}${CLOSE}`;
  });
  return { text, tokens: used };
}

function contentHash(content) {
  return crypto.createHash("sha256").update(String(content == null ? "" : content), "utf8").digest("hex");
}

const isUserTextType = (t) => t == null || ["text", "user", "default"].includes(String(t));

/**
 * The text of a stored message that may be translated, or null: voice notes, call cards,
 * polls, media without a caption, system / bot rows, stickers or emoji only, and text with
 * no letters left once mentions, links and code are taken out are never sent.
 */
function translatableText(row) {
  if (!row) return null;
  const raw = String(row.content == null ? "" : row.content);
  if (!raw.trim()) return null;
  if (!isUserTextType(row.message_type)) return null;
  if (raw.startsWith("__voice__:")) return null;
  const mt = String(row.media_type || "");
  if (mt === "voice" || mt === "audio" || mt === "poke" || mt === "poll" || mt === "call") return null;
  if (raw.trim().startsWith("{")) {
    try {
      JSON.parse(raw);
      return null; // call summary / poll / card JSON
    } catch {
      /* plain text that starts with a brace */
    }
  }
  if (/^\s*<sticker:[^<>]+>\s*$/.test(raw) || /^\s*:ds-sticker-[\w-]+:\s*$/.test(raw)) return null;
  const p = protect(raw);
  if (!p) return null;
  const words = p.text.replace(PH_RE, " ").replace(/[\p{P}\p{S}\p{N}\s]/gu, "");
  if (words.length < 2) return null;
  return raw;
}

/** Reader's app language from a body / header value: one of TARGETS or null. */
function normTarget(value) {
  const v = String(value || "").trim();
  if (!v) return null;
  const exact = TARGETS.find((t) => t.toLowerCase() === v.toLowerCase());
  if (exact) return exact;
  const base = baseLang(v);
  if (base === "pt") return "pt-BR";
  return TARGETS.includes(base) ? base : null;
}

/** Same language (pt and pt-BR are one). */
function sameLanguage(a, b) {
  const x = baseLang(a);
  const y = baseLang(b);
  return Boolean(x && y && x === y);
}

/** The system prompt: what the provider must keep. No names, ids or chat facts go out. */
function systemPrompt(target) {
  return [
    "You translate one chat message for a reader of Descall, a chat and voice app.",
    `Translate it into ${LANG_NAMES[target] || target}. Keep the meaning, tone, line breaks, slang level and emojis; do not add notes, quotes or explanations.`,
    `Tokens like ${OPEN}0${CLOSE}, ${OPEN}1${CLOSE} stand for mentions, links, code and formatting: copy every token exactly once and unchanged, never translate, drop, merge or invent one.`,
    `Two marker tokens around words hide them as a spoiler: keep the translated words between those same two tokens, in the same order.`,
    `When the target language attaches a suffix to a token (Turkish case endings), write the suffix right after the token, e.g. ${OPEN}0${CLOSE}'e.`,
    "Keep the product names Descall, Descall+, DesCoin as they are.",
    "If the message is already in the target language, return it unchanged.",
    "Answer with JSON: source_language = ISO 639-1 code of the original language, translation = the translated message.",
  ].join(" ");
}

const OUTPUT_SCHEMA = Object.freeze({
  type: "object",
  properties: { source_language: { type: "string" }, translation: { type: "string" } },
  required: ["source_language", "translation"],
  additionalProperties: false,
});

/**
 * Sliding window counters per key (in memory, this node). `check` does not count,
 * `add` counts one use. retryAfterSec = when the oldest use in the window drops out.
 */
function createWindowLimiter({ windowMs, max, now = () => Date.now() }) {
  const stamps = new Map();
  const live = (key) => {
    const t = now();
    const list = (stamps.get(key) || []).filter((x) => t - x < windowMs);
    if (list.length) stamps.set(key, list);
    else stamps.delete(key);
    return list;
  };
  return {
    check(key) {
      const list = live(String(key));
      if (list.length < max) return { ok: true, left: max - list.length };
      return { ok: false, retryAfterSec: Math.max(1, Math.ceil((list[0] + windowMs - now()) / 1000)) };
    },
    add(key) {
      const k = String(key);
      const list = live(k);
      list.push(now());
      stamps.set(k, list);
      if (stamps.size > 50_000) stamps.delete(stamps.keys().next().value);
    },
    reset() {
      stamps.clear();
    },
  };
}

/** Provider failures: `threshold` in a row opens it for `openMs` (instant "Çevrilemedi"). */
function createProviderBreaker({ threshold = 3, openMs = 60_000, now = () => Date.now() } = {}) {
  let fails = 0;
  let openUntil = 0;
  return {
    isOpen: () => now() < openUntil,
    retryAfterSec: () => Math.max(1, Math.ceil((openUntil - now()) / 1000)),
    ok() {
      fails = 0;
    },
    fail() {
      fails += 1;
      if (fails >= threshold) {
        openUntil = now() + openMs;
        fails = 0;
      }
    },
    reset() {
      fails = 0;
      openUntil = 0;
    },
  };
}

/** UTC day key for the daily character budget. */
function dayKey(ms = Date.now()) {
  return new Date(ms).toISOString().slice(0, 10);
}

module.exports = {
  LIMITS,
  TARGETS,
  LANG_NAMES,
  OPEN,
  CLOSE,
  OUTPUT_SCHEMA,
  protect,
  restore,
  cutProtected,
  keepUsed,
  contentHash,
  translatableText,
  normTarget,
  sameLanguage,
  systemPrompt,
  createWindowLimiter,
  createProviderBreaker,
  dayKey,
  detectLang,
  baseLang,
};
