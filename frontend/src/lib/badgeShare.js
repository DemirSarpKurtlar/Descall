/**
 * Badge card in a chat (Rozet kazandın › Paylaş › Sohbete gönder): the whole message text is the
 * token `:ds-badge-<id>-<serial>:`. Kept tiny because MessageList imports it; the chat card
 * (components/badges/BadgeShareMessage.jsx) only draws the card when the sender really owns
 * that badge with that serial, otherwise the plain text stays.
 */
const ID_RE = /^[a-z0-9]{2,32}$/;
const TOKEN_RE = /^:ds-badge-([a-z0-9]{2,32})-(\d{1,6}):$/;

export function badgeShareToken(id, serial) {
  if (!ID_RE.test(String(id || ""))) return null;
  return `:ds-badge-${id}-${Math.max(0, Math.floor(Number(serial) || 0))}:`;
}

export function parseBadgeShare(text) {
  if (typeof text !== "string") return null;
  const m = TOKEN_RE.exec(text.trim());
  return m ? { id: m[1], serial: Number(m[2]) } : null;
}

/** Chat list / notification preview for a badge card ("Rozet: 29 Ekim"). */
export function badgeSharePreview(text, { t = (k) => k, nameOf = (id) => id } = {}) {
  const share = parseBadgeShare(text);
  if (!share) return text;
  return t("bcel.chat.preview", { name: nameOf(share.id) });
}
