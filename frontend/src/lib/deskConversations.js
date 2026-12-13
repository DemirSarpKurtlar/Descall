/**
 * The one conversation list of the new desktop navigation (owner pick draft A,
 * docs/design/desktop-nav/draft-a.*): DMs and groups merged, pinned first, then the latest
 * activity, plus the search results of "Sohbet bul veya başlat". Pure: no React, no DOM.
 *
 * Both inputs arrive already sorted by the app's own order (lib/listOrder.js
 * compareListItems: pinned, pin time, recency, unread, name). The merge keeps each list's own
 * order and only decides between the head of the DM list and the head of the group list, so a
 * tie never reshuffles rows between renders (stable).
 */
import { foldTr } from "./slashCommands.js";
import { recencyMs, toMs } from "./listOrder.js";

/** First rows rendered at once; more follow when the list is scrolled (no jank on 300 chats). */
export const DESK_FIRST_ROWS = 60;
export const DESK_ROW_STEP = 60;

/** Stable key of a merged row. */
export const convKey = (kind, id) => `${kind}:${id}`;

/** Wrap one DM / group as a merged row. */
function wrap(kind, item) {
  return { kind, id: item.id, key: convKey(kind, item.id), item };
}

/** -1 when `a` goes before `b`, 1 when after, 0 for a tie. Same rule as listOrder.js. */
export function compareConversations(a, b) {
  const pa = a?.item?.pinned ? 1 : 0;
  const pb = b?.item?.pinned ? 1 : 0;
  if (pa !== pb) return pb - pa;
  // Pin time decides only when both rows know it (DM rows carry it only in the app's prefs
  // map, so a DM and a group are compared by their latest activity).
  if (pa && pb && a.item.pinnedAt && b.item.pinnedAt) {
    const d = toMs(b.item.pinnedAt) - toMs(a.item.pinnedAt);
    if (d) return d > 0 ? 1 : -1;
  }
  const r = recencyMs(b.item) - recencyMs(a.item);
  if (r) return r > 0 ? 1 : -1;
  return 0;
}

/**
 * DMs + groups as one list: [{ kind: "dm" | "group", id, key, item }].
 * Ties keep the DM first (the DM list was the first list of the old column).
 */
export function mergeConversations(dms, groups) {
  const a = (Array.isArray(dms) ? dms : []).filter((d) => d && d.id != null).map((d) => wrap("dm", d));
  const b = (Array.isArray(groups) ? groups : []).filter((g) => g && g.id != null).map((g) => wrap("group", g));
  const out = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (compareConversations(a[i], b[j]) <= 0) out.push(a[i++]);
    else out.push(b[j++]);
  }
  while (i < a.length) out.push(a[i++]);
  while (j < b.length) out.push(b[j++]);
  return out;
}

/** The name a row shows (DM: display name, else username; group: name). */
export function conversationName(row) {
  if (!row?.item) return "";
  const it = row.item;
  if (row.kind === "group") return String(it.name || "");
  return String(it.displayName || it.display_name || it.username || "");
}

function folded(q) {
  return foldTr(String(q || "").trim().replace(/^@/, ""));
}

function matches(fields, q) {
  return fields.some((v) => v && foldTr(String(v)).includes(q));
}

/**
 * Search results, Turkish-insensitive (İ/ı/ş...): matching conversations first (same order as
 * the list), then friends who have no conversation in the list (a click starts one), then
 * servers. Each result: { type: "conv" | "friend" | "server", key, ... }.
 */
export function deskSearch({ conversations = [], friends = [], servers = [], query = "" } = {}) {
  const q = folded(query);
  if (!q) return [];
  const out = [];
  const dmIds = new Set();
  for (const row of conversations) {
    if (row.kind === "dm") dmIds.add(String(row.id));
    const it = row.item || {};
    const fields = row.kind === "group" ? [it.name] : [it.displayName, it.display_name, it.username, it.nickname];
    if (matches(fields, q)) out.push({ type: "conv", key: row.key, row });
  }
  for (const f of Array.isArray(friends) ? friends : []) {
    if (!f || f.id == null || dmIds.has(String(f.id))) continue;
    if (matches([f.displayName, f.display_name, f.username, f.nickname], q)) out.push({ type: "friend", key: `friend:${f.id}`, friend: f });
  }
  for (const s of Array.isArray(servers) ? servers : []) {
    if (!s || s.id == null) continue;
    if (matches([s.nameLocalized, s.name], q)) out.push({ type: "server", key: `server:${s.id}`, server: s });
  }
  return out;
}

/** Initials for a group tile without a photo: first letters of the first two words. */
export function groupInitialsOf(name, upper = (s) => s.toUpperCase()) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return upper(parts[0][0] + parts[1][0]);
  return upper(parts[0]?.slice(0, 2) || "");
}

/**
 * What the second line of a row says, without the words (those are translated by the view).
 * text = the list preview as the app keeps it (raw English token, its translation, or the
 * message), labels = the translated tokens { photo, voice, file, call }.
 * Returns { kind: "text" | "photo" | "voice" | "file" | "call", sender, body, duration }.
 * A group preview "Ad: metin" keeps the name apart (sender).
 */
const TOKENS = {
  photo: ["\u{1F4F7} Photo"],
  voice: ["\u{1F3A4} Voice message"],
  file: ["\u{1F4CE} Attachment"],
  call: ["\u{1F4DE} Call"],
};
const VOICE_META_RE = /^__voice__:(\d+(?:\.\d+)?)$/;

export function formatVoiceDuration(seconds) {
  const s = Math.max(0, Math.round(Number(seconds) || 0));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

function kindOfBody(body, labels) {
  const b = String(body || "").trim();
  if (!b) return null;
  const voiceMeta = b.match(VOICE_META_RE);
  if (voiceMeta) return { kind: "voice", duration: formatVoiceDuration(voiceMeta[1]) };
  for (const kind of Object.keys(TOKENS)) {
    const label = labels?.[kind];
    if (TOKENS[kind].includes(b) || (label && b === label)) return { kind };
    // "Sesli mesaj · 0:24": the label with a duration after it.
    if (label && b.startsWith(`${label} · `)) return { kind, duration: b.slice(label.length + 3).trim() };
  }
  return null;
}

export function previewParts(text, { group = false, labels = {} } = {}) {
  const raw = String(text ?? "").trim();
  if (!raw) return { kind: "empty", sender: "", body: "" };
  const whole = kindOfBody(raw, labels);
  if (whole) return { ...whole, sender: "", body: "" };
  if (group) {
    const at = raw.indexOf(": ");
    if (at > 0 && at <= 64) {
      const sender = raw.slice(0, at);
      const body = raw.slice(at + 2);
      const k = kindOfBody(body, labels);
      if (k) return { ...k, sender, body: "" };
      return { kind: "text", sender, body };
    }
  }
  return { kind: "text", sender: "", body: raw };
}

/** "N/M" for a group in a call: people in the call / members of the group (M unknown = null). */
export function callCount(inCall, members) {
  const n = Math.max(0, Number(inCall) || 0);
  const m = Math.max(0, Number(members) || 0);
  if (!n) return null;
  return { n, m: m >= n ? m : null };
}

/**
 * Index of the next row for Alt+Up / Alt+Down (unreadOnly: Alt+Shift). `rows` = merged rows,
 * `activeKey` = the open conversation, isUnread(row) = has unread messages. Plain steps stop at
 * the ends; unread steps skip read rows. -1 when there is nowhere to go.
 */
export function stepIndex(rows, activeKey, dir, { unreadOnly = false, isUnread = () => false } = {}) {
  const n = Array.isArray(rows) ? rows.length : 0;
  if (!n) return -1;
  const at = rows.findIndex((r) => r.key === activeKey);
  const start = at >= 0 ? at : dir > 0 ? -1 : n;
  for (let i = start + dir; i >= 0 && i < n; i += dir) {
    if (!unreadOnly || isUnread(rows[i])) return i;
  }
  return -1;
}

/** Rows to render: the first `limit`, grown so the open row (and a few after it) is in. */
export function visibleLimit(total, limit, activeIndex = -1, margin = 10) {
  const t = Math.max(0, Number(total) || 0);
  let l = Math.max(0, Number(limit) || 0);
  if (activeIndex >= 0 && activeIndex + margin >= l) l = activeIndex + margin + 1;
  return Math.min(t, l);
}
