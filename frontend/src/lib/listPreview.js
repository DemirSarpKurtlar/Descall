import { localizeMemberEventPreview } from "./groupMemberEvents.js";
import { plainText } from "./messageMarkdown.js";
import { stickerPreviewText } from "./descallStickers.js";
import { gamePreviewText } from "./chatGames/store.js";
import { unmarkPlainToken } from "./chatGames/model.js";

/** English system previews the API stores on DM and group rows. */
const LIST_PREVIEW_KEYS = ["📞 Call", "📷 Photo", "🎤 Voice message", "📎 Attachment"];

/** Translated label for a message that only carries media ("Fotoğraf", not "image"). */
export function mediaTypeLabel(mediaType, t = (key) => key) {
  const type = String(mediaType || "").toLowerCase();
  if (type === "image" || type === "photo") return t("📷 Photo");
  if (type === "voice" || type === "audio") return t("🎤 Voice message");
  return t("📎 Attachment");
}

/**
 * DM serisi "Dürt" (poke) previews: the server stores a direction token (backend
 * lib/dmMessages.js POKE_PREVIEW); only the whole preview is a token, never a word in a message.
 */
export const POKE_PREVIEW = Object.freeze({ in: "Poked you", out: "You poked", any: "Poke" });
const POKE_KEYS = { "Poked you": "dmsx.preview.pokeIn", "You poked": "dmsx.preview.pokeOut", "Poke": "dmsx.preview.poke" };

/** The list token for a poke message seen by `meId` (null when it is not a poke). */
export function pokePreviewToken(msg, meId = null) {
  if (!msg || (msg.mediaType !== "poke" && msg.media_type !== "poke")) return null;
  const f = msg.from;
  const from = String((f && typeof f === "object" ? f.id : f) || msg.fromUserId || msg.from_user_id || "");
  if (!meId || !from) return POKE_PREVIEW.any;
  return from === String(meId) ? POKE_PREVIEW.out : POKE_PREVIEW.in;
}

/**
 * In-app stories: a reaction DM has no text (`reply_to.story.reaction`), so the list reads
 * "Reacted to your story" / "You reacted to a story" instead of an empty line.
 */
export const STORY_REACT_PREVIEW = Object.freeze({ in: "Reacted to your story", out: "You reacted to a story" });
const STORY_KEYS = { "Reacted to your story": "sto.preview.reactIn", "You reacted to a story": "sto.preview.reactOut" };

/** The list token for a story reaction DM seen by `meId` (null for anything else). */
export function storyReactPreviewToken(msg, meId = null) {
  if (!msg || String(msg.text || "").trim()) return null;
  let r = msg.replyTo || msg.reply_to || null;
  if (typeof r === "string") {
    try {
      r = JSON.parse(r);
    } catch {
      return null;
    }
  }
  const story = r && typeof r === "object" ? r.story : null;
  if (!story || typeof story !== "object" || !story.reaction) return null;
  if (meId != null && story.ownerId != null) {
    return String(story.ownerId) === String(meId) ? STORY_REACT_PREVIEW.in : STORY_REACT_PREVIEW.out;
  }
  const f = msg.from;
  const from = String((f && typeof f === "object" ? f.id : f) || msg.fromUserId || msg.from_user_id || "");
  return meId != null && from === String(meId) ? STORY_REACT_PREVIEW.out : STORY_REACT_PREVIEW.in;
}

/** Doğum günü: a "Kutlama kartı" DM (backend lib/dmMessages.js BIRTHDAY_CARD_PREVIEW). */
export const BIRTHDAY_CARD_PREVIEW = "Birthday card";

function localizePreviewBody(body, t) {
  if (LIST_PREVIEW_KEYS.includes(body)) return t(body);
  if (body === BIRTHDAY_CARD_PREVIEW) return t("bday.preview.card");
  // A typed "__game__:xox:<id>" (marked by plainPreview, server and app) is plain text.
  const plain = unmarkPlainToken(body);
  if (plain != null) return stripPreviewMarkdown(plain, t);
  // A chat game card ("__game__:xox:<id>"): the live line, "XOX · sıra sende" (lib/chatGames).
  const game = gamePreviewText(body, t);
  if (game) return game;
  if (Object.prototype.hasOwnProperty.call(POKE_KEYS, body)) return t(POKE_KEYS[body]);
  if (Object.prototype.hasOwnProperty.call(STORY_KEYS, body)) return t(STORY_KEYS[body]);
  // Descall stickers / logo emoji (messaging phase 4) read as words, not tokens.
  return stripPreviewMarkdown(stickerPreviewText(body, t), t);
}

/**
 * A one-line preview shows the words, not the formatting (UI audit #96):
 * "**Önemli:** yarın `22:00`" -> "Önemli: yarın 22:00". Uses the same parser
 * as the message renderer (lib/messageMarkdown.js), so the preview strips
 * exactly the syntax a sent message would format, then folds lines.
 */
export function stripPreviewMarkdown(text, t = null) {
  const s = String(text ?? "");
  if (!s) return s;
  // Spoiler parts (draft A) read "[spoiler]": the server already sends the token for
  // stored previews (backend lib/spoiler.js), live ones are masked here.
  const mask = typeof t === "function" ? t("spo.mask") : "[spoiler]";
  const out = plainText(s, { mask }).replace(/\s*\n+\s*/g, " ").trim();
  return mask === "[spoiler]" ? out : out.split("[spoiler]").join(mask);
}

/**
 * Conversation-list subtitles. The server always sends the English token
 * ("📞 Call", "📎 Attachment"). Opening the chat used to replace that with
 * the translated string, so the same list mixed "Call" and "Arama".
 * Translate only those tokens, including "name: 📞 Call". Real messages stay.
 */
export function localizeListPreview(preview, t = (key) => key) {
  const raw = String(preview ?? "");
  if (!raw) return "";
  const memberEvent = localizeMemberEventPreview(raw, t);
  if (memberEvent) return memberEvent;
  const splitAt = raw.indexOf(": ");
  if (splitAt > 0 && splitAt <= 64) {
    const name = raw.slice(0, splitAt);
    const body = raw.slice(splitAt + 2);
    const localized = localizePreviewBody(body, t);
    if (localized !== body) return `${name}: ${localized}`;
  }
  return localizePreviewBody(raw, t);
}
