/**
 * Story DM cards, draft A "Mini hikâye" (components/stories/StoryReplyCard.jsx): pure rules.
 * A DM with `reply_to.story` (lib/stories/model.js storyReplyOf) is one of five cards, read from
 * the viewer's side: a reaction (×N when folded), a reply, a mention, a question answer and a
 * voice invite join. The mini copy is the real story drawn small from the message's own snapshot
 * (`snap`), so it works without the story; older rows without `snap` get a stand-in from the
 * label. After expiresAt (or a 404 from /thumb) the card is "Süresi doldu" over the blurred
 * colours (`blur`, else the story's own background).
 */
import { STORY_KINDS } from "./model.js";

export const STORY_TTL_MS = 24 * 3600 * 1000;
/** Mini story widths (px, 9:16): a reaction tile, a reply / answer / voice tile, a mention tile. */
export const MINI_W = Object.freeze({ reaction: 84, reply: 64, mention: 72, answer: 64, voice: 64 });

/** Which card a mark draws. */
export function cardRole(mark) {
  if (!mark) return null;
  if (mark.event === "mention") return "mention";
  if (mark.event === "answer") return "answer";
  if (mark.event === "voice") return "voice";
  return mark.reaction ? "reaction" : "reply";
}

/** When the story ends (ms): expiresAt, else createdAt + 24 h, else NaN. */
export function expiresAtMs(mark) {
  const e = Date.parse(mark?.expiresAt || "");
  if (Number.isFinite(e)) return e;
  const c = Date.parse(mark?.createdAt || "");
  return Number.isFinite(c) ? c + STORY_TTL_MS : NaN;
}

/** Is the story gone? A 404 from /thumb, or past its end. */
export function isExpired(mark, { now = Date.now(), thumb = null } = {}) {
  if (thumb?.gone) return true;
  const e = expiresAtMs(mark);
  return Number.isFinite(e) && now >= e;
}

/** Body for the mini copy: the snapshot, else a stand-in made from the label (older rows). */
export function miniBody(mark) {
  if (mark?.snap && typeof mark.snap === "object") return mark.snap;
  const label = String(mark?.label || "");
  switch (mark?.kind) {
    case "text":
      return { text: label, bg: "aurora", font: "bold" };
    case "streak":
      return { count: Number(label) || 0 };
    case "badge":
      return { name: label };
    case "now":
      return { type: "music", title: label };
    default:
      return label ? { caption: { text: label, x: 0.5, y: 0.72, scale: 1, rotation: -2, style: "label", color: "white" } } : {};
  }
}

/**
 * A story object StoryContent can draw (still): the snapshot body, the live thumbnail as the
 * picture of a photo / video (null once it is gone: the card draws the blur instead).
 */
export function miniStory(mark, { thumbUrl = null } = {}) {
  const kind = STORY_KINDS.includes(mark?.kind) ? mark.kind : "photo";
  const url = typeof thumbUrl === "string" && thumbUrl ? thumbUrl : null;
  return {
    id: String(mark?.id || ""),
    userId: String(mark?.ownerId || ""),
    kind,
    body: miniBody(mark),
    mediaUrl: url,
    thumbUrl: url,
    mediaType: null,
    createdAt: mark?.createdAt || null,
    expiresAt: mark?.expiresAt || null,
  };
}

/** Does the card replace the message text? A text-less reaction, a mention and a voice join do. */
export function hidesText(mark) {
  const role = cardRole(mark);
  return role === "mention" || role === "voice";
}

/**
 * Who the owner's mention card names ("Hikâyende Can'dan bahsettin"): the DM peer as the chat
 * names them, else that person's own mention sticker in the story snapshot, else the story's only
 * mention sticker. "" when nobody can be named (the line then stays "ondan bahsettin").
 */
export function mentionedName(mark, { peerId = "", peerName = "" } = {}) {
  const named = String(peerName || "").trim();
  if (named) return named;
  const layers = (Array.isArray(mark?.snap?.layers) ? mark.snap.layers : []).filter(
    (l) => l && l.type === "sticker" && l.kind === "mention" && String(l.name || "").trim(),
  );
  const id = String(peerId || "").toLowerCase();
  const hit = id ? layers.find((l) => String(l.userId || "").toLowerCase() === id) : null;
  if (hit) return String(hit.name).trim();
  return layers.length === 1 ? String(layers[0].name).trim() : "";
}

/**
 * The line above the card, from the viewer's side. `ownerIsMe` = the viewer owns the story,
 * `senderIsMe` = the viewer sent the message, `named` = the owner's mention card can name the
 * mentioned person (mentionedName).
 */
export function titleKey(mark, { ownerIsMe = false, senderIsMe = false, named = false } = {}) {
  const role = cardRole(mark);
  switch (role) {
    case "reaction":
      return ownerIsMe ? "stodm.title.reactedMine" : "stodm.title.reacted";
    case "reply":
      return ownerIsMe ? "stodm.title.repliedMine" : "stodm.title.replied";
    case "mention":
      // The owner sends the card: the owner reads "you mentioned them", the friend "mentioned you".
      if (senderIsMe || ownerIsMe) return named ? "stodm.title.mentionedOutName" : "stodm.title.mentionedOut";
      return "stodm.title.mentionedIn";
    case "answer":
      return ownerIsMe ? "stodm.title.answeredMine" : "stodm.title.answered";
    case "voice":
      return ownerIsMe ? "stodm.title.joinedMine" : "stodm.title.joined";
    default:
      return "stodm.title.replied";
  }
}

/** Reactions to show on a folded card: latest first, the latest always included. */
export function reactionStack(mark) {
  const list = [mark?.reaction, ...(Array.isArray(mark?.reactions) ? mark.reactions : [])].filter(Boolean);
  return [...new Set(list)].slice(0, 3);
}

/** Is the story's day today, yesterday or older (for the time chip)? */
export function dayOffset(iso, now = Date.now()) {
  const t = Date.parse(iso || "");
  if (!Number.isFinite(t)) return null;
  const a = new Date(t);
  const b = new Date(now);
  const da = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const db = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((db - da) / 864e5);
}

/** The colour behind an expired card: the blur, else the story's own background. */
export function goneBackdrop(mark) {
  if (mark?.blur) return { image: mark.blur };
  const KIND_BG = {
    text: "linear-gradient(160deg, #5B3FD9, #587AF5 55%, #2FB8D9)",
    streak: "linear-gradient(160deg, #ff8a2a, #c2354f)",
    badge: "radial-gradient(60% 50% at 50% 40%, #6b4a12, #1a1206)",
    now: "linear-gradient(160deg, #1fae74, #1d4f8f)",
    photo: "linear-gradient(180deg, #2a2f6b, #9a4f8f 55%, #ff9a6b)",
    video: "linear-gradient(180deg, #0b1030, #2a1430)",
  };
  return { css: KIND_BG[mark?.kind] || KIND_BG.photo };
}
