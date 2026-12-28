/**
 * DM / group / channel inceleme (admin): pure rules, tested by reviewMessage.selftest.mjs.
 *
 * reviewContent() says what one reviewed message really is, so a call never shows as raw JSON
 * and a poke, GIF or video is never a bare "File" (owner report, 28 Dec 2026). It reads
 * `mediaType` like the normal chat does instead of the server's coarse `kind`, and works with a
 * server that does not send the newer fields (fileName, voiceSeconds, story, messageType) yet.
 *
 * A reviewer must never lose words: whenever a message is not exactly what a card stands for,
 * its text is shown as it is.
 */
import { resolveCallSummary } from "../../lib/callSummary.js";
import { stickerOf } from "../../lib/descallStickers.js";
import { stickerOfText } from "../../lib/serverEmojis.js";
import { parseToken } from "../../lib/chatGames/model.js";
import { parseMemberEvent } from "../../lib/groupMembers.js";

/* ---------- What the message is ---------- */

const CALL_KEYS = new Set(["type", "callType", "status", "initiatorId", "initiatorUsername", "participantCount", "durationSeconds", "durationMinutes", "connectedAt", "endedAt", "hangout"]);
const isTime = (v) => v == null || (typeof v === "string" && v.length <= 40 && Number.isFinite(Date.parse(v)));
const isCount = (v) => v == null || (typeof v === "number" && Number.isFinite(v));

/**
 * The call card of a stored call summary, or null. Stricter than the chat: anyone can type JSON
 * into a message, so a text with anything besides the summary's own fields stays readable text
 * (otherwise a threat could hide behind a "Voice call" card).
 */
export function reviewCall(text) {
  const raw = String(text || "").trim();
  if (!raw.startsWith("{")) return null;
  let o;
  try {
    o = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!o || o.type !== "call_summary" || !Object.keys(o).every((k) => CALL_KEYS.has(k))) return null;
  const ok =
    ["voice", "video"].includes(o.callType) &&
    ["completed", "missed", "declined", "cancelled"].includes(o.status) &&
    (o.initiatorId == null || /^[\w-]{1,64}$/.test(String(o.initiatorId))) &&
    (o.initiatorUsername == null || (typeof o.initiatorUsername === "string" && o.initiatorUsername.length <= 64)) &&
    (o.hangout == null || typeof o.hangout === "boolean") &&
    [o.participantCount, o.durationSeconds, o.durationMinutes].every(isCount) &&
    [o.connectedAt, o.endedAt].every(isTime);
  return ok ? resolveCallSummary({ text: raw }) : null;
}

/** Only http(s) opens or loads (a stored javascript: URL must never become a link). */
export function safeMediaUrl(url) {
  return /^https?:\/\//i.test(String(url || "")) ? String(url) : "";
}

/** "PDF" from a file name, else from the stored path; "" when there is none. */
export function fileExt(name, url) {
  const pick = (s) => String(s || "").split(/[?#]/)[0].match(/\.([A-Za-z0-9]{1,5})$/)?.[1] || "";
  return (pick(name) || pick(url)).toUpperCase();
}

const MEDIA = { image: "image", photo: "image", gif: "gif", sticker: "image", video: "video", voice: "voice", audio: "voice", file: "file", document: "file" };
const STORY_EVENTS = { mention: "storyMention", answer: "storyAnswer", voice: "storyVoice" };

/**
 * @returns {{type: string, text: string, url?: string, ...}} type = call | image | gif | video |
 *   voice | file | sticker | serverSticker | poke | birthday | poll | game | card | story |
 *   member | system | text | noText | unknown. `gone` = a media message without its file.
 */
export function reviewContent(m) {
  const media = String(m?.mediaType || "").toLowerCase();
  const text = String(m?.text || "");
  const url = safeMediaUrl(m?.mediaUrl);
  const msgType = String(m?.messageType || "").toLowerCase();

  const type = m?.isVoice ? "voice" : MEDIA[media] || (url ? "file" : null);
  if (type) {
    const out = { type, text, url, gone: !url };
    if (type === "voice") return { ...out, text: "", seconds: Number(m?.voiceSeconds) > 0 ? Number(m.voiceSeconds) : 0 };
    if (type === "file") return { ...out, name: m?.fileName || "", ext: fileExt(m?.fileName, url), size: Number(m?.fileSize) || 0 };
    return out;
  }
  if (media === "poke") return { type: "poke", text };
  if (media === "birthday_card") return { type: "birthday", text };
  if (media === "poll_v2" || media === "poll_end" || media === "poll") return { type: "poll", text: text.replace(/^\u{1F4CA}\s*/u, "") };
  if (media === "app_card") return { type: "card", text };
  if (media === "chat_game") {
    const tok = parseToken(text);
    return { type: "game", game: tok?.kind || "", text: tok ? "" : text };
  }
  if (media) return { type: "unknown", mediaType: media, text };

  const call = reviewCall(text);
  if (call) return { type: "call", summary: call, text: "" };

  if (m?.system || (msgType && !["text", "user"].includes(msgType))) {
    const ev = parseMemberEvent(text);
    if (ev?.actorName) return { type: "member", removed: Boolean(ev.targetId || ev.targetName), actor: ev.actorName, target: ev.targetName || "", text: "" };
    return { type: "system", text };
  }
  if (m?.story) return { type: "story", label: STORY_EVENTS[m.story.event] || (m.story.reaction ? "storyReact" : text ? "storyReply" : "storyReactAny"), reaction: m.story.reaction || "", text };

  const sticker = stickerOf(text);
  if (sticker) return { type: "sticker", sticker, text: "" };
  const serverSticker = stickerOfText(text);
  if (serverSticker) return { type: "serverSticker", name: serverSticker.name, text: "" };
  return text.trim() ? { type: "text", text } : { type: "noText", text: "" };
}

/* ---------- List sorts (metadata the list already has) ---------- */

export const DM_SORTS = ["recent", "messages", "oldest"];
export const GROUP_SORTS = ["recent", "messages", "members", "oldest"];

const time = (c) => {
  const n = Date.parse(c?.lastAt || "");
  return Number.isFinite(n) ? n : 0;
};
const SORTERS = {
  recent: (a, b) => time(b) - time(a),
  oldest: (a, b) => time(a) - time(b),
  messages: (a, b) => (b.messageCount || 0) - (a.messageCount || 0) || time(b) - time(a),
  members: (a, b) => (b.memberCount || 0) - (a.memberCount || 0) || time(b) - time(a),
};

export function sortConversations(list, sort) {
  return [...(list || [])].sort(SORTERS[sort] || SORTERS.recent);
}

/* ---------- Ready reasons (the audit row still gets a real, chosen reason) ---------- */

export const REASON_PRESETS = Object.freeze({
  report: ["harassment", "threats", "scam", "nsfw", "doxxing"],
  security: ["takeover", "malware", "botnet", "evasion"],
  legal: ["court", "police", "data"],
});

/** Open reports about these people, most relevant first (both sides in the pair, then the target). */
export function openReportsFor(reports, { userIds = [], groupId = null, max = 2 } = {}) {
  const ids = new Set(userIds.map(String));
  const score = (r) => {
    if (groupId && r.contextType === "group" && String(r.contextId || "") === String(groupId)) return 3;
    if (!ids.has(String(r.targetId || ""))) return 0;
    return ids.has(String(r.reporterId || "")) ? 2 : 1;
  };
  return (reports || [])
    .filter((r) => r && r.id && r.targetUsername && (r.status || "open") === "open")
    .map((r) => ({ r, s: score(r) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || String(b.r.createdAt || "").localeCompare(String(a.r.createdAt || "")))
    .slice(0, max)
    .map((x) => x.r);
}

/** The server detail's report rows ({target, reporter}) in the same shape, open ones only. */
export function serverOpenReports(rows, max = 2) {
  return (rows || [])
    .filter((r) => r?.status === "open" && r.target?.username)
    .slice(0, max)
    .map((r) => ({ id: r.id, reason: r.reason, createdAt: r.createdAt, targetUsername: r.target.username }));
}
