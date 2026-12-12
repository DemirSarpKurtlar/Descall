/**
 * Message translation, client side (owner pick draft A "Yerinde çeviri",
 * docs/design/message-translate/). Pure rules + a tiny session store; no React here
 * (components/chat/translate/ reads it through useSyncExternalStore).
 *
 *   offerButton   the toolbar "Çevir": a known language that is not the reader's and not
 *                 on the "Bu dilleri çevirme" list, on someone else's text message
 *   offerMenu     right-click / long-press "Çevir": every translatable text message
 *   wantsAuto     the optional "translate other languages" switch (off by default)
 *   store         per message: loading -> done | same | error | limited; "Orijinali göster"
 *                 kept for the session; a translation of an older text reads as "stale"
 *
 * The server does the work (POST /api/translate/message); only ids go out from here.
 */
import { baseLang, detectLang } from "./langDetect.js";

export const PREFS_KEY = "descall:translate";
export const PREFS_EVENT = "descall:translate-prefs";
export const DEFAULT_PREFS = Object.freeze({ showButton: true, auto: false, skip: [] });
const SKIPPABLE = ["en", "tr", "de", "es", "fr", "pt", "ru", "it", "nl", "pl", "ar", "ja", "ko", "zh", "uk", "az"];
export const SKIP_CHOICES = Object.freeze(SKIPPABLE);

/* ---------------- prefs (this device) ---------------- */

export function sanitizePrefs(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const skip = Array.isArray(src.skip) ? [...new Set(src.skip.map(baseLang).filter((l) => l && SKIPPABLE.includes(l)))].slice(0, 12) : [];
  return {
    showButton: src.showButton !== false,
    auto: src.auto === true,
    skip,
  };
}

function storageOf() {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

export function readPrefs(storage = storageOf()) {
  try {
    return sanitizePrefs(JSON.parse(storage?.getItem(PREFS_KEY) || "null"));
  } catch {
    return sanitizePrefs(null);
  }
}

export function writePrefs(patch, storage = storageOf()) {
  const next = sanitizePrefs({ ...readPrefs(storage), ...(patch || {}) });
  try {
    storage?.setItem(PREFS_KEY, JSON.stringify(next));
  } catch {
    /* private mode */
  }
  try {
    window.dispatchEvent(new CustomEvent(PREFS_EVENT, { detail: next }));
  } catch {
    /* no window (tests) */
  }
  return next;
}

/* ---------------- which messages ---------------- */

/** Text a person wrote in this message, or "" (voice notes, cards, polls, stickers). */
export function translatableText(message) {
  if (!message || message.pending || message.sending || !message.id) return "";
  const raw = String(message.text ?? message.content ?? "");
  if (!raw.trim() || raw.startsWith("__voice__:")) return "";
  const mt = String(message.mediaType || message.media_type || "");
  if (["voice", "audio", "poke", "poll", "poll_end", "call"].includes(mt)) return "";
  if (message.embed || message.poll || message.appCard || message.isSystem || message.system) return "";
  const t = raw.trim();
  if (t.startsWith("{")) {
    try {
      JSON.parse(t);
      return "";
    } catch {
      /* text */
    }
  }
  if (/^<sticker:[^<>]+>$/.test(t) || /^:ds-(?:sticker|badge)-[\w-]+:$/.test(t)) return "";
  const words = t
    .replace(/```[\s\S]*?```|`[^`\n]*`|<[^<>\s]{1,140}>|https?:\/\/\S+|:[\w+-]{2,40}:|@[\w.]{2,32}/g, " ")
    .replace(/[\p{P}\p{S}\p{N}\s]/gu, "");
  return words.length >= 2 ? raw : "";
}

/** Base language of the message: the server's `lang` when it sent one, else a local guess. */
export function messageLang(message) {
  if (message && typeof message.lang === "string") return baseLang(message.lang);
  if (message && message.lang === null) return null;
  const text = translatableText(message);
  return text ? detectLang(text) : null;
}

export function sameLanguage(a, b) {
  const x = baseLang(a);
  const y = baseLang(b);
  return Boolean(x && y && x === y);
}

/** Toolbar button: only for a known language that is not the reader's or skipped. */
export function offerButton({ message, isOwn, readerLocale, prefs = DEFAULT_PREFS, enabled }) {
  if (!enabled || isOwn || !prefs.showButton) return { show: false, lang: null };
  if (!translatableText(message)) return { show: false, lang: null };
  const lang = messageLang(message);
  if (!lang || sameLanguage(lang, readerLocale) || prefs.skip.includes(lang)) return { show: false, lang };
  return { show: true, lang };
}

/** Context / long-press menu: every translatable text of someone else (detection can be wrong). */
export function offerMenu({ message, isOwn, enabled }) {
  return Boolean(enabled && !isOwn && translatableText(message));
}

/** Automatic translation (Settings switch, off by default). */
export function wantsAuto({ message, isOwn, readerLocale, prefs = DEFAULT_PREFS, enabled }) {
  if (!prefs.auto) return false;
  return offerButton({ message, isOwn, readerLocale, prefs: { ...prefs, showButton: true }, enabled }).show;
}

/** Request body for a message of this conversation (ids only). */
export function requestBody({ conversationType, conversationId, serverId, myId, messageId }) {
  const id = String(messageId || "");
  if (!id) return null;
  if (conversationType === "dm") {
    const parts = String(conversationId || "").split("::");
    const peerId = parts.find((p) => p && p !== String(myId || "")) || null;
    return peerId ? { kind: "dm", peerId, messageId: id } : null;
  }
  if (conversationType === "group") return conversationId ? { kind: "group", groupId: String(conversationId), messageId: id } : null;
  if (conversationType === "server") return conversationId && serverId ? { kind: "server", serverId: String(serverId), channelId: String(conversationId), messageId: id } : null;
  return null;
}

/* ---------------- labels ---------------- */

/** "RU", "PT" for the marker pill. */
export function markerCode(lang) {
  const b = baseLang(lang);
  return b ? b.toUpperCase() : "";
}

/** Turkish case words for the line under the bubble ("Rusçadan çevrildi", "Türkçeye çevir"). */
export { trAblativeWord, trDativeWord } from "./trSuffix.js";

/* ---------------- session store ---------------- */

const S = { entries: new Map(), version: 0, listeners: new Set(), limitedUntil: 0, inflight: new Set() };

function bump() {
  S.version += 1;
  for (const fn of S.listeners) {
    try {
      fn();
    } catch {
      /* listener */
    }
  }
}

export const entryKey = (kind, id) => `${kind}:${id}`;
export const storeVersion = () => S.version;
export function subscribe(fn) {
  S.listeners.add(fn);
  return () => S.listeners.delete(fn);
}
export const getEntry = (key) => S.entries.get(key) || null;
export function setEntry(key, value) {
  if (value == null) S.entries.delete(key);
  else S.entries.set(key, value);
  if (S.entries.size > 2000) S.entries.delete(S.entries.keys().next().value);
  bump();
}

/** "Orijinali göster" / "Çeviriyi göster", remembered for the session. */
export function toggleOriginal(key) {
  const e = S.entries.get(key);
  if (!e || e.state !== "done") return;
  setEntry(key, { ...e, showingOriginal: !e.showingOriginal });
}

/** Seconds until the per-user limit lets the next translation through (0 = now). */
export function limitedSecondsLeft(now = Date.now()) {
  return Math.max(0, Math.ceil((S.limitedUntil - now) / 1000));
}

/**
 * What the bubble shows for this entry and the message's current text:
 *   idle | loading | translated | original | error | limited | same | stale
 */
export function viewOf(entry, text, now = Date.now()) {
  if (!entry) return { mode: "idle" };
  if (entry.state === "loading") return { mode: "loading" };
  if (entry.forText !== text) return entry.state === "done" ? { mode: "stale" } : { mode: "idle" };
  if (entry.state === "same") return { mode: "same" };
  if (entry.state === "limited") {
    const left = Math.max(0, Math.ceil((entry.until - now) / 1000));
    return left > 0 ? { mode: "limited", seconds: left } : { mode: "error", code: "TRANSLATE_RATE_LIMITED" };
  }
  if (entry.state === "error") return { mode: "error", code: entry.code || "TRANSLATE_FAILED" };
  if (entry.state === "done") {
    return {
      mode: entry.showingOriginal ? "original" : "translated",
      text: entry.text,
      source: entry.source,
      truncated: Boolean(entry.truncated),
    };
  }
  return { mode: "idle" };
}

/**
 * Ask the server for one message. `fetcher(body)` resolves { text, source, truncated, same }
 * or rejects with { code, retryAfter }. Concurrent calls for one key run once.
 */
export async function requestTranslation({ key, text, body, fetcher, now = () => Date.now() }) {
  if (!key || !body || typeof fetcher !== "function") return null;
  if (S.inflight.has(key)) return null;
  S.inflight.add(key);
  setEntry(key, { state: "loading", forText: text });
  try {
    const out = await fetcher(body);
    if (out?.same || !out?.text) {
      setEntry(key, { state: "same", forText: text, source: out?.source || null });
    } else {
      setEntry(key, { state: "done", forText: text, text: out.text, source: out.source || null, truncated: Boolean(out.truncated), showingOriginal: false });
    }
    return out;
  } catch (err) {
    const code = String(err?.code || "TRANSLATE_FAILED");
    if (code === "TRANSLATE_RATE_LIMITED") {
      const until = now() + Math.max(1, Number(err?.retryAfter) || 20) * 1000;
      S.limitedUntil = Math.max(S.limitedUntil, until);
      setEntry(key, { state: "limited", forText: text, until });
    } else {
      setEntry(key, { state: "error", forText: text, code });
    }
    return null;
  } finally {
    S.inflight.delete(key);
  }
}

/**
 * Automatic translation queue (Settings switch): visible messages only, two at a time,
 * nothing while the per-user limit is running.
 */
export function createAutoQueue({ run, concurrency = 2, now = () => Date.now() } = {}) {
  const waiting = [];
  const queued = new Set();
  let active = 0;
  const pump = () => {
    while (active < concurrency && waiting.length && S.limitedUntil <= now()) {
      const job = waiting.shift();
      active += 1;
      Promise.resolve()
        .then(() => run(job))
        .catch(() => {})
        .finally(() => {
          active -= 1;
          queued.delete(job.key);
          pump();
        });
    }
  };
  return {
    push(job) {
      if (!job?.key || queued.has(job.key) || S.entries.has(job.key)) return false;
      queued.add(job.key);
      waiting.push(job);
      pump();
      return true;
    },
    drop(key) {
      const i = waiting.findIndex((j) => j.key === key);
      if (i < 0) return;
      waiting.splice(i, 1);
      queued.delete(key);
    },
    size: () => waiting.length + active,
  };
}

/* ---------------- availability (GET /api/translate/status) ---------------- */

const AV = { enabled: null, at: 0, loading: null, listeners: new Set() };
const AV_TTL = 10 * 60_000;

export const translateAvailable = () => AV.enabled === true;
export function subscribeAvailable(fn) {
  AV.listeners.add(fn);
  return () => AV.listeners.delete(fn);
}
export function setAvailable(v) {
  const next = Boolean(v);
  AV.at = Date.now();
  if (AV.enabled === next) return;
  AV.enabled = next;
  for (const fn of AV.listeners) {
    try {
      fn();
    } catch {
      /* listener */
    }
  }
}
/** Load the status once per 10 minutes (shared by every bubble). */
export function ensureAvailable(load, now = Date.now()) {
  if (AV.loading || (AV.enabled !== null && now - AV.at < AV_TTL)) return AV.loading;
  AV.loading = Promise.resolve()
    .then(load)
    .then((s) => setAvailable(Boolean(s?.enabled)))
    .catch(() => {
      if (AV.enabled === null) setAvailable(false);
    })
    .finally(() => {
      AV.loading = null;
    });
  return AV.loading;
}

export function __resetForTests() {
  S.entries.clear();
  S.inflight.clear();
  S.limitedUntil = 0;
  S.version = 0;
  AV.enabled = null;
  AV.at = 0;
  AV.loading = null;
}
