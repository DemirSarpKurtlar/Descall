import { localizeMemberEventPreview } from "./groupMemberEvents.js";
import { plainText } from "./messageMarkdown.js";
import { stickerPreviewText } from "./descallStickers.js";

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

function localizePreviewBody(body, t) {
  if (LIST_PREVIEW_KEYS.includes(body)) return t(body);
  if (Object.prototype.hasOwnProperty.call(POKE_KEYS, body)) return t(POKE_KEYS[body]);
  // Descall stickers / logo emoji (messaging phase 4) read as words, not tokens.
  return stripPreviewMarkdown(stickerPreviewText(body, t));
}

/**
 * A one-line preview shows the words, not the formatting (UI audit #96):
 * "**Önemli:** yarın `22:00`" -> "Önemli: yarın 22:00". Uses the same parser
 * as the message renderer (lib/messageMarkdown.js), so the preview strips
 * exactly the syntax a sent message would format, then folds lines.
 */
export function stripPreviewMarkdown(text) {
  const s = String(text ?? "");
  if (!s) return s;
  return plainText(s).replace(/\s*\n+\s*/g, " ").trim();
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
