/**
 * Channel mentions `<#channelId>` in server messages (owner report 17 Dec 2026, "böyle olan
 * mesajları düzelt": the pinned welcome of the interest servers showed `<#b12e8c55-...>`).
 *
 * Wire format: Discord's `<#id>` in the plain message text. The interest server seed writes
 * it (backend/scripts/seedInterestServers.cjs linkChannels), localized official content
 * carries it (backend/lib/serverL10n), but the chat renderer only knew `<@&roleId>`, so every
 * path that does not go through server l10n (any server that is not opted in) showed the raw
 * token. Bubbles now draw a "#kanal" pill (MessageContent), previews / search / reply quotes
 * read "#kanal" through messageMarkdown.plainText().
 *
 * Channels are known from the reader's server list: registerServerChannels() keeps
 * id -> { id, name, type, serverId } for the channels the reader can see (the API only lists
 * those, so a hidden or deleted channel stays unknown and reads as "#bilinmeyen-kanal").
 */
import { channelDisplayName } from "./serverL10n.js";

export const CHANNEL_TOKEN_SRC = "<#[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}>";
const CHANNEL_TOKEN_RE = new RegExp(CHANNEL_TOKEN_SRC, "g");
const VOICE_TYPES = new Set(["voice", "stage"]);

const channels = new Map(); // id (lower) -> { id, name, type, serverId }
const servers = new Map(); // id -> server object (for navigation)
const listeners = new Set();
let version = 0;
let unknownLabel = "bilinmeyen-kanal";

/** The app's word for a channel nobody here can see (App sets it from msg5.channels.unknown). */
export function setUnknownChannelLabel(label) {
  if (label && typeof label === "string") unknownLabel = label.replace(/^#/, "");
}

/** Channel id of a `<#id>` token, else null. */
export function channelIdOfToken(token) {
  const m = /^<#([0-9a-fA-F-]{36})>$/.exec(String(token || ""));
  return m ? m[1].toLowerCase() : null;
}

/** Remember the channels of the reader's servers (App keeps it current with the list). */
export function registerServerChannels(list) {
  let changed = false;
  for (const s of Array.isArray(list) ? list : []) {
    if (!s?.id) continue;
    servers.set(String(s.id), s);
    for (const c of Array.isArray(s.channels) ? s.channels : []) {
      if (!c?.id || c.type === "category") continue;
      const key = String(c.id).toLowerCase();
      const name = channelDisplayName(c) || String(c.name || "");
      const prev = channels.get(key);
      if (!prev || prev.name !== name || prev.type !== c.type) {
        channels.set(key, { id: String(c.id), name, type: c.type || "text", serverId: String(s.id) });
        changed = true;
      }
    }
  }
  if (changed) {
    version += 1;
    for (const fn of listeners) {
      try { fn(); } catch { /* ignore */ }
    }
  }
}

export function getMentionChannel(id) {
  return channels.get(String(id || "").toLowerCase()) || null;
}

export function mentionServer(serverId) {
  return servers.get(String(serverId || "")) || null;
}

export function subscribeChannels(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function channelsVersion() {
  return version;
}

export function isVoiceChannelType(type) {
  return VOICE_TYPES.has(type);
}

/** "#kanal" (voice rooms without "#", like the l10n renderer); unknown -> `#${fallback}`. */
export function channelMentionText(channel, fallback = unknownLabel) {
  if (!channel?.name) return `#${fallback}`;
  return VOICE_TYPES.has(channel.type) ? String(channel.name) : `#${channel.name}`;
}

/** `<#id>` -> "#kanal" for plain-text places (previews, search, reply quotes, scheduled list). */
export function channelTokensToText(text, fallback) {
  return String(text ?? "").replace(CHANNEL_TOKEN_RE, (tok) => channelMentionText(getMentionChannel(channelIdOfToken(tok)), fallback));
}

/**
 * Open the mentioned channel: the same path an invite landing uses (App "descall:open-invite-
 * target": selects the server and, for a text channel, the channel). Returns false when the
 * channel is unknown to this reader.
 */
export function openMentionedChannel(id) {
  const ch = getMentionChannel(id);
  const server = ch ? mentionServer(ch.serverId) : null;
  if (!ch || !server || typeof window === "undefined") return false;
  window.dispatchEvent(new CustomEvent("descall:open-invite-target", { detail: { kind: "server", server, channelId: ch.id } }));
  return true;
}
