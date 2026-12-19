/**
 * Spoiler tags, owner pick draft A "Buzlu cam" (docs/design/spoiler/draft-a.html): pure
 * rules for the app. The parser itself lives in lib/messageMarkdown.js (token `spoiler`);
 * this module keeps what sits around it:
 *
 *   spoilerRanges / maskSpoilers   same rules as backend/lib/spoiler.js (parity selftest)
 *   reveal store                   which parts this device opened, this session only, never
 *                                  sent anywhere ("yalnız sende açılır")
 *   wrapSpoiler                    composer: wrap the selection in ||…|| or drop "||  ||"
 *   media flags                    `mediaSpoiler` / SPOILER_ file names
 */

export const SPOILER_PREFIX = "SPOILER_";
const FILL = "\u0001";
const INLINE_SRC = "(`[^`]+`)|(\\*\\*[^*]+\\*\\*)|(\\|\\|([\\s\\S]+?)\\|\\|)|(\\*([^*\\s](?:[^*\\n]*[^*\\s])?)\\*)|(~~([^~\\n]+?)~~)";

function hideEscapes(text) {
  return String(text).replace(/\\([\\*_`~|])/g, () => FILL + FILL);
}

const WORD_CHAR = /[\p{L}\p{N}_]/u;

function italicEdges(text, start, end) {
  const before = start > 0 ? text[start - 1] : "";
  const after = end < text.length ? text[end] : "";
  return !(before && WORD_CHAR.test(before)) && !(after && WORD_CHAR.test(after));
}

function scanInline(chunk, offset, depth, out) {
  const re = new RegExp(INLINE_SRC, "g");
  let m;
  while ((m = re.exec(chunk)) !== null) {
    if (m[2] && depth > 0) {
      re.lastIndex = m.index + 2;
      continue;
    }
    if (m[5] && !italicEdges(chunk, m.index, m.index + m[0].length)) {
      re.lastIndex = m.index + 1;
      continue;
    }
    if (m[3]) {
      if (!m[4].replace(/\u0001/g, "x").trim()) {
        re.lastIndex = m.index + 2;
        continue;
      }
      const start = offset + m.index;
      out.push({ start, end: start + m[0].length, innerStart: start + 2, innerEnd: start + m[0].length - 2 });
      continue;
    }
    if (m[2]) scanInline(m[0].slice(2, -2), offset + m.index + 2, depth + 1, out);
    else if (m[5]) scanInline(m[6], offset + m.index + 1, depth + 1, out);
    else if (m[7]) scanInline(m[8], offset + m.index + 2, depth + 1, out);
  }
  return out;
}

/** Every spoiler part of `text`: [{ start, end, innerStart, innerEnd }] in its own offsets. */
export function spoilerRanges(text) {
  const raw = String(text == null ? "" : text);
  if (!raw.includes("||")) return [];
  const masked = hideEscapes(raw);
  const out = [];
  const blockRe = /```[\s\S]*?```/g;
  let last = 0;
  let b;
  while ((b = blockRe.exec(masked)) !== null) {
    if (b[0].length < 6) continue;
    if (b.index > last) scanInline(masked.slice(last, b.index), last, 0, out);
    last = b.index + b[0].length;
  }
  if (last < masked.length) scanInline(masked.slice(last), last, 0, out);
  return out;
}

export function hasSpoiler(text) {
  return spoilerRanges(text).length > 0;
}

/** `text` with every spoiler part replaced by `label` (list previews, notices, live region). */
export function maskSpoilers(text, label = "[spoiler]") {
  const raw = String(text == null ? "" : text);
  const ranges = spoilerRanges(raw);
  if (!ranges.length) return raw;
  let out = "";
  let at = 0;
  for (const r of ranges) {
    out += raw.slice(at, r.start) + label;
    at = r.end;
  }
  return out + raw.slice(at);
}

/** Text without its spoiler parts (link previews and invite cards never read hidden links). */
export function withoutSpoilers(text) {
  return maskSpoilers(text, " ");
}

/* ------------------------------------------------------------------ reveal store */

const revealed = new Set();
const listeners = new Set();
let version = 0;

/** Key of part `index` of message `scope` (no scope: never remembered, the element keeps it). */
export function spoilerKey(scope, index) {
  return scope ? `${scope}#${index}` : "";
}

export function isRevealed(key) {
  return Boolean(key) && revealed.has(key);
}

function bump() {
  version += 1;
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      /* a listener never breaks the others */
    }
  }
}

export function revealSpoiler(key) {
  if (!key || revealed.has(key)) return;
  revealed.add(key);
  bump();
}

/** Hides every opened part of message `scope` again (right click › Spoiler'ı gizle). */
export function hideSpoilers(scope) {
  if (!scope) return false;
  const prefix = `${scope}#`;
  let changed = false;
  for (const k of [...revealed]) {
    if (k.startsWith(prefix)) {
      revealed.delete(k);
      changed = true;
    }
  }
  if (changed) bump();
  return changed;
}

/** Whether message `scope` has at least one part open on this device. */
export function hasRevealed(scope) {
  if (!scope) return false;
  const prefix = `${scope}#`;
  for (const k of revealed) if (k.startsWith(prefix)) return true;
  return false;
}

export function subscribeSpoilers(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function spoilersVersion() {
  return version;
}

export function __resetSpoilers() {
  revealed.clear();
  version = 0;
}

/* ------------------------------------------------------------------ composer */

/**
 * Wraps value[start, end) in ||…||. Nothing selected: an empty "||  ||" pair at the caret
 * with the caret in the middle. A selection that already is one spoiler part is unwrapped.
 * Returns { value, start, end } (the new selection).
 */
export function wrapSpoiler(value, start, end) {
  const v = String(value ?? "");
  let a = Math.max(0, Math.min(Number(start) || 0, v.length));
  let b = Math.max(a, Math.min(Number(end ?? a) || 0, v.length));
  if (a === b) {
    const next = `${v.slice(0, a)}||  ||${v.slice(b)}`;
    return { value: next, start: a + 3, end: a + 3 };
  }
  // Selection exactly inside pipes, or including them: toggle off.
  if (v.slice(a - 2, a) === "||" && v.slice(b, b + 2) === "||") {
    return { value: `${v.slice(0, a - 2)}${v.slice(a, b)}${v.slice(b + 2)}`, start: a - 2, end: b - 2 };
  }
  const sel = v.slice(a, b);
  if (sel.length > 4 && sel.startsWith("||") && sel.endsWith("||")) {
    const inner = sel.slice(2, -2);
    return { value: `${v.slice(0, a)}${inner}${v.slice(b)}`, start: a, end: a + inner.length };
  }
  // Keep surrounding spaces outside the pipes ("||word|| " not "||word ||").
  while (a < b && /\s/.test(v[a])) a += 1;
  while (b > a && /\s/.test(v[b - 1])) b -= 1;
  const inner = v.slice(a, b);
  return { value: `${v.slice(0, a)}||${inner}||${v.slice(b)}`, start: a + 2, end: a + 2 + inner.length };
}

/** Wraps value[start, end) in `mark` (bold "**", code "`"); toggles off an existing wrap. */
export function wrapMark(value, start, end, mark) {
  const v = String(value ?? "");
  const n = mark.length;
  const a = Math.max(0, Math.min(Number(start) || 0, v.length));
  const b = Math.max(a, Math.min(Number(end ?? a) || 0, v.length));
  if (a === b) return { value: `${v.slice(0, a)}${mark}${mark}${v.slice(b)}`, start: a + n, end: a + n };
  if (v.slice(a - n, a) === mark && v.slice(b, b + n) === mark) {
    return { value: `${v.slice(0, a - n)}${v.slice(a, b)}${v.slice(b + n)}`, start: a - n, end: b - n };
  }
  return { value: `${v.slice(0, a)}${mark}${v.slice(a, b)}${mark}${v.slice(b)}`, start: a + n, end: b + n };
}

/* ------------------------------------------------------------------ media */

export function isSpoilerName(name) {
  return typeof name === "string" && name.slice(0, SPOILER_PREFIX.length).toUpperCase() === SPOILER_PREFIX;
}

export function spoilerName(name) {
  const n = String(name || "").trim() || "file";
  return isSpoilerName(n) ? n : `${SPOILER_PREFIX}${n}`.slice(0, 255);
}

export function canSpoilerMedia(mediaType) {
  const t = String(mediaType || "").toLowerCase();
  return t === "image" || t === "gif" || t === "video";
}

/** A message whose picture / video is sent as a spoiler. */
export function isMediaSpoiler(message) {
  if (!message || typeof message !== "object") return false;
  if (!(message.mediaUrl || message.media_url)) return false;
  if (!canSpoilerMedia(message.mediaType || message.media_type)) return false;
  if (message.mediaSpoiler === true || message.media_spoiler === true) return true;
  return isSpoilerName(message.originalName ?? message.original_name);
}

/* ------------------------------------------------------------------ marked plain text */

const MARK_OPEN = "\uE012";
const MARK_CLOSE = "\uE013";

/**
 * Plain text carrying plainText()'s spoiler marks cut to `max` visible characters. A cut
 * inside a part closes it (its words stay hidden) and adds "…".
 */
export function clipMarked(text, max) {
  const s = String(text ?? "");
  let visible = 0;
  let inside = false;
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (ch === MARK_OPEN) inside = true;
    else if (ch === MARK_CLOSE) inside = false;
    else {
      visible += 1;
      if (visible > max) return `${s.slice(0, i)}${inside ? MARK_CLOSE : ""}…`;
    }
  }
  return s;
}

/** Marked plain text without the marks (hidden words dropped): what a reader may see. */
export function markedToMasked(text, label = "[spoiler]") {
  return String(text ?? "").replace(/\uE012[\s\S]*?(?:\uE013|$)/g, label);
}
