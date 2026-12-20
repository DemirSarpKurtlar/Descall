import { apiBase } from "../lib/nodeRouting";
import { getToken } from "../lib/storage";
import { httpError } from "./httpError";
import { takePageVisit } from "../lib/publicPageAttribution.js";
import { uiLanguageHeaders } from "./uiLanguageHeader.js";
import { createMembersCache } from "../lib/serverMembersCache.js";

async function serversRequest(path, { method = "GET", body } = {}) {
  const token = getToken();
  const res = await fetch(`${apiBase()}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      // Localized servers (draft C) answer in the app's language.
      ...uiLanguageHeaders(),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = httpError(data, res.status);
    err.code = data?.code || null;
    err.body = data;
    throw err;
  }
  return data;
}

/** List servers the current user belongs to. */
export function getMyServers() {
  return serversRequest("/api/servers/my");
}

/** Persist personal server list order (list_position). */
export function reorderMyServers(serverIds) {
  return serversRequest("/api/servers/my/order", {
    method: "PUT",
    body: { serverIds },
  });
}

/** Create a server (max 10 owned). Optional templateId: blank | gaming | friends | … */
export function createServer({ name, iconUrl, description, templateId, starterLocale } = {}) {
  return serversRequest("/api/servers", {
    method: "POST",
    body: {
      name,
      iconUrl,
      description,
      ...(templateId ? { templateId } : {}),
      ...(starterLocale ? { starterLocale } : {}),
    },
  });
}

/** Advanced create-server templates metadata. */
export function getServerTemplates() {
  return serversRequest("/api/servers/templates");
}

export function getServer(serverId) {
  return serversRequest(`/api/servers/${serverId}`);
}

/** Owner delete, confirmName must match server name. */
export function deleteServer(serverId, confirmName, password) {
  return serversRequest(`/api/servers/${serverId}`, {
    method: "DELETE",
    body: { confirmName, password: password || undefined },
  });
}

/**
 * Leave server. If owner, deletes the server (confirmName required).
 */
export function leaveServer(serverId, confirmName, password) {
  return serversRequest(`/api/servers/${serverId}/leave`, {
    method: "POST",
    body: confirmName ? { confirmName, password: password || undefined } : {},
  });
}

/** Owner only: does the transfer dialog need a password? → { passwordRequired } */
export function getOwnershipTransferInfo(serverId) {
  return serversRequest(`/api/servers/${serverId}/ownership/transfer`);
}

/** Owner hands the server to a member (O3). Body: { userId, confirmName, password }. */
export function transferServerOwnership(serverId, { userId, confirmName, password } = {}) {
  return serversRequest(`/api/servers/${serverId}/ownership/transfer`, {
    method: "POST",
    body: { userId, confirmName, password: password || undefined },
  });
}

// Perf (toplu/performans): shared, single-flight member list (lib/serverMembersCache.js).
const membersCache = createMembersCache((serverId) => serversRequest(`/api/servers/${serverId}/members`), {
  // Kept per account token: switching accounts never shows the other account's list.
  scope: () => getToken() || "",
});

/** GET /servers/:id/members; overlapping calls share one request (opts.maxAgeMs reuses a kept list). */
export function getServerMembers(serverId, opts) {
  return membersCache.get(serverId, opts);
}

/** Last member list this session got for the server (or null), without a request. */
export function peekServerMembers(serverId, opts) {
  return membersCache.peek(serverId, opts);
}

/** Forget a kept member list (no argument: all of them). */
export function invalidateServerMembers(serverId) {
  membersCache.invalidate(serverId);
}

/** Create text | voice | category channel (owner only for now). */
export function createChannel(
  serverId,
  { name, type = "text", parentId, topic, position, slowmodeSeconds, nsfw, userLimit, private: isPrivate } = {}
) {
  // userLimit and private used to be dropped here, so "Özel kanal" made a channel every
  // member could see and a voice limit was saved as none (Dec 2026 audit).
  return serversRequest(`/api/servers/${serverId}/channels`, {
    method: "POST",
    body: {
      name,
      type,
      parentId,
      topic,
      position,
      ...(slowmodeSeconds !== undefined ? { slowmodeSeconds } : {}),
      ...(nsfw !== undefined ? { nsfw: Boolean(nsfw) } : {}),
      ...(Number(userLimit) > 0 ? { userLimit: Number(userLimit) } : {}),
      ...(isPrivate ? { private: true } : {}),
    },
  });
}

export function updateChannel(serverId, channelId, patch = {}) {
  return serversRequest(`/api/servers/${serverId}/channels/${channelId}`, {
    method: "PATCH",
    body: patch,
  });
}

export function deleteChannel(serverId, channelId) {
  return serversRequest(`/api/servers/${serverId}/channels/${channelId}`, {
    method: "DELETE",
  });
}

/** { messageCount } for the delete-channel confirmation. */
export function getChannelMessageCount(serverId, channelId) {
  return serversRequest(`/api/servers/${serverId}/channels/${channelId}/message-count`);
}

/** Channel permission overrides (role/member allow/deny). */
export function getChannelOverrides(serverId, channelId) {
  return serversRequest(`/api/servers/${serverId}/channels/${channelId}/overrides`);
}

/** `keysVersion: 2` = a roles v2 editor (it knows the v2 keys; see backend lib/permissionKeys.js). */
export function putChannelOverride(serverId, channelId, { targetType, targetId, permissions, keysVersion }) {
  return serversRequest(`/api/servers/${serverId}/channels/${channelId}/overrides`, {
    method: "PUT",
    body: keysVersion ? { targetType, targetId, permissions, keysVersion } : { targetType, targetId, permissions },
  });
}

export function deleteChannelOverride(serverId, channelId, targetType, targetId) {
  return serversRequest(
    `/api/servers/${serverId}/channels/${channelId}/overrides/${encodeURIComponent(targetType)}/${encodeURIComponent(targetId)}`,
    { method: "DELETE" }
  );
}

/** Text channel message history (membership-gated). */
const channelMessageFlight = new Map();

export function getChannelMessages(serverId, channelId, { before, since, limit = 50 } = {}) {
  const q = new URLSearchParams();
  if (before) q.set("before", before);
  if (since && !before) q.set("since", since);
  if (limit) q.set("limit", String(limit));
  const qs = q.toString();
  const path = `/api/servers/${serverId}/channels/${channelId}/messages${qs ? `?${qs}` : ""}`;
  const existing = channelMessageFlight.get(path);
  if (existing) return existing;
  const pending = serversRequest(path).finally(() => {
    if (channelMessageFlight.get(path) === pending) channelMessageFlight.delete(path);
  });
  channelMessageFlight.set(path, pending);
  return pending;
}

export function getServerRoles(serverId) {
  return serversRequest(`/api/servers/${serverId}/roles`);
}

export function createServerRole(serverId, payload = {}) {
  return serversRequest(`/api/servers/${serverId}/roles`, {
    method: "POST",
    body: payload,
  });
}

export function updateServerRole(serverId, roleId, patch = {}) {
  return serversRequest(`/api/servers/${serverId}/roles/${roleId}`, {
    method: "PATCH",
    body: patch,
  });
}

/** One request for a drag reorder: roleIds top to bottom, @everyone left out. */
export function reorderServerRoles(serverId, roleIds = []) {
  return serversRequest(`/api/servers/${serverId}/roles/positions`, {
    method: "PUT",
    body: { roleIds },
  });
}

export function deleteServerRole(serverId, roleId) {
  return serversRequest(`/api/servers/${serverId}/roles/${roleId}`, {
    method: "DELETE",
  });
}

export function assignMemberRole(serverId, userId, roleId) {
  return serversRequest(`/api/servers/${serverId}/members/${userId}/roles/${roleId}`, {
    method: "PUT",
  });
}

export function removeMemberRole(serverId, userId, roleId) {
  return serversRequest(`/api/servers/${serverId}/members/${userId}/roles/${roleId}`, {
    method: "DELETE",
  });
}

export function updateMemberNickname(serverId, userId, nickname) {
  return serversRequest(`/api/servers/${serverId}/members/${userId}/nickname`, {
    method: "PATCH",
    body: { nickname },
  });
}

export function timeoutServerMember(serverId, userId, { until, durationSeconds, reason } = {}) {
  return serversRequest(`/api/servers/${serverId}/members/${userId}/timeout`, {
    method: "POST",
    body: { until, durationSeconds, reason },
  });
}

export function removeServerMemberTimeout(serverId, userId) {
  return serversRequest(`/api/servers/${serverId}/members/${userId}/timeout`, {
    method: "DELETE",
  });
}

/** Kick a member (KICK_MEMBERS). Cannot kick owner or yourself. */
export function kickServerMember(serverId, userId, reason) {
  return serversRequest(`/api/servers/${serverId}/members/${userId}`, {
    method: "DELETE",
    body: reason ? { reason } : {},
  });
}

/** Ban a member (BAN_MEMBERS). Removes membership and blocks rejoin. */
export function banServerMember(serverId, userId, reason) {
  return serversRequest(`/api/servers/${serverId}/bans/${userId}`, {
    method: "PUT",
    body: reason ? { reason } : {},
  });
}

export function unbanServerMember(serverId, userId) {
  return serversRequest(`/api/servers/${serverId}/bans/${userId}`, {
    method: "DELETE",
  });
}

export function listServerBans(serverId) {
  return serversRequest(`/api/servers/${serverId}/bans`);
}

export function getServerAuditLogs(serverId, { limit = 40 } = {}) {
  const q = new URLSearchParams();
  if (limit) q.set("limit", String(limit));
  const qs = q.toString();
  return serversRequest(`/api/servers/${serverId}/audit-logs${qs ? `?${qs}` : ""}`);
}

/** Create a shareable server invite (CREATE_INSTANT_INVITE). */
export function createServerInvite(serverId, { maxUses, maxAgeSeconds, channelId, temporary } = {}) {
  return serversRequest(`/api/servers/${serverId}/invites`, {
    method: "POST",
    body: { maxUses, maxAgeSeconds, channelId, temporary: Boolean(temporary) },
  });
}

export function listServerInvites(serverId) {
  return serversRequest(`/api/servers/${serverId}/invites`);
}

export function revokeServerInvite(serverId, code) {
  return serversRequest(`/api/servers/${serverId}/invites/${encodeURIComponent(code)}`, {
    method: "DELETE",
  });
}

export function previewServerInvite(code) {
  return serversRequest(`/api/servers/invites/${encodeURIComponent(code)}`);
}

export function joinServerByInvite(code) {
  return serversRequest(`/api/servers/invites/${encodeURIComponent(code)}/join`, {
    method: "POST",
    body: {},
  });
}

export function previewServerVanity(slug) {
  return serversRequest(`/api/servers/vanity/${encodeURIComponent(slug)}`);
}

export function joinServerByVanity(slug) {
  // A join that started on the public server page counts for the owner's results.
  const visit = takePageVisit(slug);
  return serversRequest(`/api/servers/vanity/${encodeURIComponent(slug)}/join`, {
    method: "POST",
    body: visit ? { via: "page", src: visit.src } : {},
  });
}

/** { servers, sort, offset, nextOffset }. sort = members | new | active (server default new). */
export function discoverPublicServers({ q, limit, sort, offset } = {}) {
  const params = new URLSearchParams();
  if (q) params.set("q", q);
  if (limit) params.set("limit", String(limit));
  if (sort) params.set("sort", sort);
  if (offset) params.set("offset", String(offset));
  const qs = params.toString();
  return serversRequest(`/api/servers/discover${qs ? `?${qs}` : ""}`);
}

export function joinPublicServer(serverId) {
  return serversRequest(`/api/servers/discover/${serverId}/join`, {
    method: "POST",
    body: {},
  });
}

export function updateServer(serverId, patch = {}) {
  return serversRequest(`/api/servers/${serverId}`, {
    method: "PATCH",
    body: patch,
  });
}

/** Per-server notification level: all | mentions | muted (Nothing). */
export function updateServerNotificationLevel(serverId, notificationLevel) {
  return serversRequest(`/api/servers/${serverId}/me/settings`, {
    method: "PATCH",
    body: { notificationLevel },
  });
}

/**
 * Account-wide server prefs (synced to every device, 20261218n): any of
 * { mutedUntil: ISO | "forever" | null, suppressEveryone, suppressRoles, notificationLevel,
 * restoreLevel }. An old backend answers 400 INVALID_NOTIFICATION_LEVEL, one without the
 * migration 409 MUTE_SYNC_UNAVAILABLE: callers then keep the mute on this device.
 */
export function updateServerMemberSettings(serverId, patch = {}) {
  return serversRequest(`/api/servers/${serverId}/me/settings`, {
    method: "PATCH",
    body: patch,
  });
}

/** Muted text channel ids for current user. */
export function getMyChannelMutes() {
  return serversRequest("/api/servers/me/channel-mutes");
}

/** Toggle per-channel mute (synced). */
export function setChannelMute(serverId, channelId, muted) {
  return serversRequest(`/api/servers/${serverId}/channels/${channelId}/mute`, {
    method: "PUT",
    body: { muted: Boolean(muted) },
  });
}

/** Unread counts per channel id. */
export function getMyChannelUnread() {
  return serversRequest("/api/servers/me/unread");
}

/** Mark a text channel read. */
export function markChannelRead(serverId, channelId, { lastReadMessageId } = {}) {
  return serversRequest(`/api/servers/${serverId}/channels/${channelId}/read`, {
    method: "POST",
    body: lastReadMessageId ? { lastReadMessageId } : {},
  });
}

/** Personal server folders. */
export function getMyServerFolders() {
  return serversRequest("/api/servers/me/folders");
}

export function createServerFolder(name) {
  return serversRequest("/api/servers/me/folders", {
    method: "POST",
    body: { name },
  });
}

export function updateServerFolder(folderId, patch = {}) {
  return serversRequest(`/api/servers/me/folders/${folderId}`, {
    method: "PATCH",
    body: patch,
  });
}

export function deleteServerFolder(folderId) {
  return serversRequest(`/api/servers/me/folders/${folderId}`, {
    method: "DELETE",
  });
}

export function setServerFolder(serverId, folderId) {
  return serversRequest(`/api/servers/${serverId}/me/folder`, {
    method: "PATCH",
    body: { folderId: folderId ?? null },
  });
}

/**
 * Accept the server rules (rules screening). `version` = the rulesVersion the member read;
 * a newer one answers 409 RULES_CHANGED with the current rules (err.body).
 */
export function acceptServerRules(serverId, version) {
  return serversRequest(`/api/servers/${serverId}/accept-rules`, {
    method: "POST",
    body: version === undefined || version === null ? {} : { version },
  });
}

/** Rules + switch: { ready, rules, rulesText, screening, version, updatedAt, reacceptCount? }. */
export function getServerRules(serverId) {
  return serversRequest(`/api/servers/${serverId}/rules`);
}

/** Save rules / switch (MANAGE_GUILD). body: { rules?, screening?, reaccept? }. */
export function saveServerRules(serverId, body) {
  return serversRequest(`/api/servers/${serverId}/rules`, { method: "PUT", body });
}

/** Who accepted (MANAGE_GUILD or KICK_MEMBERS): { counts, items, nextCursor, ready }. */
export function getRulesAcceptance(serverId, { status = "pending", cursor = 0 } = {}) {
  const q = new URLSearchParams({ status, cursor: String(cursor || 0) });
  return serversRequest(`/api/servers/${serverId}/rules/acceptance?${q}`);
}

/** Server emoji: { ready, emojis, limits } (members; uploader only for managers). */
export function getServerEmojis(serverId) {
  return serversRequest(`/api/servers/${serverId}/emojis`);
}

/** Server stickers: { ready, stickers, limits }. */
export function getServerStickers(serverId) {
  return serversRequest(`/api/servers/${serverId}/stickers`);
}

const expressionPath = (serverId, kind) => `/api/servers/${serverId}/${kind === "sticker" ? "stickers" : "emojis"}`;

/**
 * Upload a server emoji / sticker (multipart: file + name, stickers also description).
 * kind: "emoji" | "sticker". Errors carry `code` (too_large, bad_type, slots_full, ...).
 */
export async function uploadServerExpression(serverId, kind, file, { name, description } = {}) {
  const form = new FormData();
  form.append("file", file);
  if (name) form.append("name", name);
  if (kind === "sticker" && description) form.append("description", description);
  const token = getToken();
  const res = await fetch(`${apiBase()}${expressionPath(serverId, kind)}`, {
    method: "POST",
    headers: { ...uiLanguageHeaders(), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: form,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = httpError(data, res.status);
    err.code = data?.code || null;
    err.body = data;
    throw err;
  }
  return data;
}

/** Rename (and for stickers re-describe): patch { name?, description? }. */
export function updateServerExpression(serverId, kind, id, patch = {}) {
  return serversRequest(`${expressionPath(serverId, kind)}/${id}`, { method: "PATCH", body: patch });
}

export function deleteServerExpression(serverId, kind, id) {
  return serversRequest(`${expressionPath(serverId, kind)}/${id}`, { method: "DELETE" });
}

/* Draft C extras (routes/serverExpressions.js). Archive / favourites / requests read empty
 * (ready: false) and writes answer 503 not_ready before the 20261206i migration. */

/** Restorable deleted items: { ready, items: [{ id, name, url, daysLeft, ... }], days }. */
export function getServerExpressionArchive(serverId, kind) {
  return serversRequest(`${expressionPath(serverId, kind)}/archive`);
}

export function restoreServerExpression(serverId, kind, id) {
  return serversRequest(`${expressionPath(serverId, kind)}/archive/${id}/restore`, { method: "POST", body: {} });
}

/** Drop to create: an image already sent in a channel of this server. */
export function createServerExpressionFromMessage(serverId, kind, { channelId, messageId, name, description, fromRequest = false }) {
  return serversRequest(`${expressionPath(serverId, kind)}/from-message`, {
    method: "POST",
    body: { channelId, messageId, name, ...(description ? { description } : {}), ...(fromRequest ? { fromRequest: true } : {}) },
  });
}

/** #emoji-istekleri: { ready, channel: { id, name } | null, items: [{ messageId, name, imageUrl, votes, author }], canManage }. */
export function getServerEmojiRequests(serverId) {
  return serversRequest(`/api/servers/${serverId}/emojis/requests`);
}

export function dismissServerEmojiRequest(serverId, messageId) {
  return serversRequest(`/api/servers/${serverId}/emojis/requests/${messageId}/dismiss`, { method: "POST", body: {} });
}

/** Picker: emoji / stickers of the account's other servers: { ready, plus, servers: [...] }. */
export function getMyServerExpressions(exceptServerId = null) {
  return serversRequest(`/api/servers/expressions/mine${exceptServerId ? `?except=${encodeURIComponent(exceptServerId)}` : ""}`);
}

/** Pinned emoji / starred stickers: { ready, items: [{ kind, id, serverId }], max }. */
export function getExpressionFavorites() {
  return serversRequest("/api/servers/expressions/favorites");
}

export function setExpressionFavorite(kind, id, on) {
  return serversRequest("/api/servers/expressions/favorites", { method: "PUT", body: { kind, id, on: Boolean(on) } });
}

/* ---- Geçici sesli odalar (routes/serverTempRooms.js) ---- */

/** { ready, enabled, config, openRooms, maxRooms } for one voice channel (MANAGE_CHANNELS). */
export function getTempCreator(serverId, channelId) {
  return serversRequest(`/api/servers/${serverId}/channels/${channelId}/temp-creator`);
}

/** Turn "Oda oluşturucu" on / off and save its settings. Answers { channel, config }. */
export function saveTempCreator(serverId, channelId, { enabled, config } = {}) {
  return serversRequest(`/api/servers/${serverId}/channels/${channelId}/temp-creator`, {
    method: "PUT",
    body: { enabled: Boolean(enabled), ...(config ? { config } : {}) },
  });
}

/** Open (or reuse) the caller's room under a creator channel. Answers { channel, reused }. */
export function openTempRoom(serverId, creatorId) {
  return serversRequest(`/api/servers/${serverId}/temp-rooms`, { method: "POST", body: { creatorId } });
}

/** Owner: { name?, userLimit?, locked?, hidden? }. Answers { channel }. */
export function updateTempRoom(serverId, roomId, patch = {}) {
  return serversRequest(`/api/servers/${serverId}/temp-rooms/${roomId}`, { method: "PATCH", body: patch });
}

export function kickFromTempRoom(serverId, roomId, userId) {
  return serversRequest(`/api/servers/${serverId}/temp-rooms/${roomId}/kick`, { method: "POST", body: { userId } });
}

export function transferTempRoom(serverId, roomId, userId) {
  return serversRequest(`/api/servers/${serverId}/temp-rooms/${roomId}/transfer`, { method: "POST", body: { userId } });
}

export function inviteToTempRoom(serverId, roomId, userId) {
  return serversRequest(`/api/servers/${serverId}/temp-rooms/${roomId}/invite`, { method: "POST", body: { userId } });
}

/** { invitable, refused }: which of userIds an invite would accept (the server's invite rule). */
export function tempRoomInvitable(serverId, roomId, userIds = []) {
  return serversRequest(`/api/servers/${serverId}/temp-rooms/${roomId}/invitable`, { method: "POST", body: { userIds } });
}

export function closeTempRoom(serverId, roomId) {
  return serversRequest(`/api/servers/${serverId}/temp-rooms/${roomId}`, { method: "DELETE" });
}
