"use strict";

/**
 * Who is typing, as sent in `typing:update.fromUser` (typing indicator draft A
 * "Yığın ve balon", Dec 2026): the strip above the composer shows the typer's
 * photo and display name, so the relay carries them next to { id, username }.
 *
 * Built from the socket's already-loaded profile (`socket.user` / `me`, filled
 * once at connect in socket/handlers.js): no database read per keystroke burst.
 * The photo is passed only as a plain https URL (no data:, http:, blob: or
 * javascript:), the name is trimmed and capped. Nothing else leaves: no e-mail,
 * cosmetics or status. The privacy switch "Yazıyor göstergesi" is checked by the
 * caller before anything is sent.
 */

const MAX_NAME = 64;
const MAX_URL = 600;

function safeAvatarUrl(url) {
  if (typeof url !== "string") return null;
  const v = url.trim();
  if (!v || v.length > MAX_URL) return null;
  if (!/^https:\/\/[^\s"'<>\\]+$/i.test(v)) return null;
  try {
    const u = new URL(v);
    if (u.protocol !== "https:" || !u.hostname || u.username || u.password) return null;
  } catch {
    return null;
  }
  return v;
}

function cleanName(value) {
  if (typeof value !== "string") return null;
  // Control and bidi override characters never reach another person's screen.
  const v = value.replace(/[\u0000-\u001f\u007f‪-‮⁦-⁩]/g, "").trim();
  if (!v) return null;
  return Array.from(v).slice(0, MAX_NAME).join("");
}

/**
 * @param {{ id: string, username?: string, displayName?: string, display_name?: string, avatar_url?: string, avatarUrl?: string }} me
 * @returns {{ id: string, username: string, displayName?: string, avatarUrl?: string }}
 */
function typingFromUser(me) {
  const out = { id: me?.id, username: me?.username };
  const name = cleanName(me?.displayName) || cleanName(me?.display_name);
  if (name && name !== me?.username) out.displayName = name;
  const avatar = safeAvatarUrl(me?.avatar_url) || safeAvatarUrl(me?.avatarUrl);
  if (avatar) out.avatarUrl = avatar;
  return out;
}

module.exports = { typingFromUser, safeAvatarUrl, cleanName };
