"use strict";

/**
 * Spoiler tags (owner pick draft A "Buzlu cam", docs/design/spoiler/): pure rules shared by
 * every server path that turns a message into text someone else reads without the app's
 * bubble (pushes, list previews, the notification thread, the Watch, message requests,
 * search snippets, translation).
 *
 *   ||gizli||      a spoiler part (one or more per message, the whole message may be one)
 *   \|\|           literal pipes (backslash escape, like \* and \`)
 *   `x||y||`       no spoiler inside inline code or ``` code blocks
 *
 * The parser is the same as the app's (frontend/src/lib/messageMarkdown.js): code, bold and
 * spoiler are matched left to right with one regex (bold can swallow pipes, mentions, roles,
 * channels and links never do: links stop at "|"). src/lib/spoiler.selftest.mjs checks both
 * agree on the same cases.
 *
 * Media spoilers: `media_spoiler` on dm_messages / group_messages / server_messages /
 * scheduled_messages (supabase/migrations/20261219c_spoiler.sql), and a file name that starts
 * with SPOILER_ (Discord's rule, also how a DM keeps the flag before the migration).
 */

const MASK = "[spoiler]";
const ESCAPABLE = "\\*_`~|";
const FILL = "\u0001";
const SPOILER_PREFIX = "SPOILER_";

/** Escapes (`\|`) replaced by two filler characters: offsets stay those of the original. */
function hideEscapes(text) {
  return String(text).replace(/\\([\\*_`~|])/g, () => FILL + FILL);
}

const INLINE_SRC = "(`[^`]+`)|(\\*\\*[^*]+\\*\\*)|(\\|\\|([\\s\\S]+?)\\|\\|)|(\\*([^*\\s](?:[^*\\n]*[^*\\s])?)\\*)|(~~([^~\\n]+?)~~)";

/**
 * Spoiler parts of one inline chunk: [{ start, end, innerStart, innerEnd }] relative to the
 * chunk (end exclusive, delimiters included in start..end).
 */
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
      // No nested bold: the inner ** is literal text (as the app renders it).
      re.lastIndex = m.index + 2;
      continue;
    }
    if (m[5] && !italicEdges(chunk, m.index, m.index + m[0].length)) {
      re.lastIndex = m.index + 1;
      continue;
    }
    if (m[3]) {
      const inner = m[4];
      if (!inner.replace(new RegExp(FILL, "g"), "x").trim()) {
        // "||  ||" is plain text; go on after the first pair of pipes.
        re.lastIndex = m.index + 2;
        continue;
      }
      const start = offset + m.index;
      out.push({ start, end: start + m[0].length, innerStart: start + 2, innerEnd: start + m[0].length - 2 });
      continue;
    }
    // Bold / italic / strike children are parsed again (spoilers inside them count).
    if (m[2]) scanInline(m[0].slice(2, -2), offset + m.index + 2, depth + 1, out);
    else if (m[5]) scanInline(m[6], offset + m.index + 1, depth + 1, out);
    else if (m[7]) scanInline(m[8], offset + m.index + 2, depth + 1, out);
    // Inline code: nothing inside it.
  }
  return out;
}

/** Every spoiler part of `text` in its own offsets, in order. */
function spoilerRanges(text) {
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

function hasSpoiler(text) {
  return spoilerRanges(text).length > 0;
}

/** `text` with each spoiler part (pipes included) replaced by `label` ("[spoiler]"). */
function maskSpoilers(text, label = MASK) {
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

/** Masked first, then cut: a cut never leaves half a spoiler (with its words) behind. */
function maskedSlice(text, max) {
  const s = maskSpoilers(text);
  return max > 0 && s.length > max ? s.slice(0, max) : s;
}

/** True when the whole message is spoiler parts (nothing else to read in a preview). */
function onlySpoiler(text) {
  const raw = String(text == null ? "" : text);
  const ranges = spoilerRanges(raw);
  if (!ranges.length) return false;
  return !maskSpoilers(raw, "").trim();
}

/**
 * Window [from, to) moved outward so it never cuts a spoiler part (search snippets): a cut
 * that dropped the opening pipes would show the hidden words as plain text.
 */
function widenToSpoilers(text, from, to) {
  let a = from;
  let b = to;
  for (const r of spoilerRanges(text)) {
    if (a > r.start && a < r.end) a = r.start;
    if (b > r.start && b < r.end) b = r.end;
  }
  return [a, b];
}

/** A media spoiler flag from a socket / route body (`spoiler: true` or `mediaSpoiler: true`). */
function mediaSpoilerFlag(body) {
  if (!body || typeof body !== "object") return false;
  return body.spoiler === true || body.mediaSpoiler === true;
}

/** File names that mark a spoiler by themselves (SPOILER_foto.png). */
function isSpoilerName(name) {
  return typeof name === "string" && name.slice(0, SPOILER_PREFIX.length).toUpperCase() === SPOILER_PREFIX;
}

/** File name with the SPOILER_ prefix (once). */
function spoilerName(name) {
  const n = String(name || "").trim() || "file";
  return isSpoilerName(n) ? n : `${SPOILER_PREFIX}${n}`.slice(0, 255);
}

/** Only pictures and videos can be spoilers (documents and voice notes are not blurred). */
function canSpoilerMedia(mediaType) {
  const t = String(mediaType || "").toLowerCase();
  return t === "image" || t === "gif" || t === "video";
}

/** Whether a stored row / payload is a media spoiler. */
function isMediaSpoiler(row) {
  if (!row || typeof row !== "object") return false;
  if (!(row.media_url || row.mediaUrl || row.media_ref)) return false;
  if (row.media_spoiler === true || row.mediaSpoiler === true) return true;
  return isSpoilerName(row.original_name ?? row.originalName);
}

/** "spoilerImage" / "spoilerVideo" push key for a media spoiler. */
function spoilerMediaKey(mediaType) {
  return String(mediaType || "").toLowerCase() === "video" ? "push.spoilerVideo" : "push.spoilerImage";
}

const RETRY_MS = 10 * 60_000;
const missingUntil = new Map(); // table -> ms

function isMissingSpoilerColumn(err) {
  const msg = String(err?.message || "");
  const code = String(err?.code || "");
  return (code === "42703" || code === "PGRST204" || /does not exist|schema cache/i.test(msg)) && /media_spoiler/.test(msg);
}

/** Whether `table` is believed to have media_spoiler (until a write said otherwise). */
function columnReady(table, now = Date.now()) {
  return (missingUntil.get(table) || 0) <= now;
}

function noteMissing(table, now = Date.now()) {
  missingUntil.set(table, now + RETRY_MS);
}

/** Row with media_spoiler set when the flag is on and the table is believed to have it. */
function withSpoilerColumn(table, row, flag) {
  if (!flag || !row || !columnReady(table)) return row;
  return { ...row, media_spoiler: true };
}

/** Row without media_spoiler (the retry after a "column does not exist" error). */
function withoutSpoilerColumn(row) {
  if (!row || !Object.prototype.hasOwnProperty.call(row, "media_spoiler")) return row;
  const { media_spoiler: _drop, ...rest } = row;
  return rest;
}

/** Select list with ", media_spoiler" while the table is believed to have it. */
function selectCols(table, cols) {
  return columnReady(table) ? `${cols}, media_spoiler` : cols;
}

/**
 * Runs `run(cols)`; when the result fails only because media_spoiler is missing, remembers
 * that for 10 minutes and runs once more without it.
 */
async function selectWithSpoiler(table, cols, run) {
  const res = await run(selectCols(table, cols));
  if (res?.error && isMissingSpoilerColumn(res.error) && columnReady(table)) {
    noteMissing(table);
    return run(cols);
  }
  return res;
}

function __reset() {
  missingUntil.clear();
}

module.exports = {
  MASK,
  ESCAPABLE,
  SPOILER_PREFIX,
  spoilerRanges,
  hasSpoiler,
  maskSpoilers,
  maskedSlice,
  onlySpoiler,
  widenToSpoilers,
  mediaSpoilerFlag,
  isSpoilerName,
  spoilerName,
  canSpoilerMedia,
  isMediaSpoiler,
  spoilerMediaKey,
  isMissingSpoilerColumn,
  columnReady,
  noteMissing,
  withSpoilerColumn,
  withoutSpoilerColumn,
  selectCols,
  selectWithSpoiler,
  __reset,
};
