/**
 * What the server list context menus do (lib/serverContextMenu.js items), shared by the
 * desktop right-click menu (ServersSidebar) and the iPhone / iPad long-press menu
 * (hub/HubHost). Each action works on the server it is given, open or not.
 * `ctx` = { t, toast, onServerUpdated?, me? }.
 */
import { copyText } from "../../lib/copyText";
import { promptAction } from "../../lib/glassConfirm";
import { markChannelRead, updateMemberNickname } from "../../api/servers";
import { unreadChannelsOf, SERVER_MUTE_OPTIONS } from "../../lib/serverContextMenu";
import { applyServerLevel, applyServerMute, applyServerSuppress } from "./hub/pagesGeneral";
import { getServerMute } from "./hub/serverMute";

const failToast = (ctx, err) => ctx.toast?.(err?.message || ctx.t("srvmenu.failed"), "error");

/** Mark every unread text / announcement channel of `servers` as read. */
export async function markServersRead(servers, channelUnread, ctx) {
  const jobs = [];
  const ids = [];
  for (const sv of servers || []) {
    for (const id of unreadChannelsOf(sv, channelUnread)) {
      ids.push(id);
      jobs.push(markChannelRead(sv.id, id).catch(() => null));
    }
  }
  if (!ids.length) return 0;
  // App drops the badges at once; the API calls persist it.
  window.dispatchEvent(new CustomEvent("descall:server-mark-read", { detail: { channelIds: ids } }));
  await Promise.all(jobs);
  ctx.toast?.(ctx.t("srvmenu.markedRead"), "success");
  return ids.length;
}

/** Timed mute (`optionId` from SERVER_MUTE_OPTIONS): hides the badges, keeps @mentions. */
export async function muteServer(server, optionId, ctx, { quiet = false } = {}) {
  const opt = SERVER_MUTE_OPTIONS.find((o) => o.id === optionId);
  if (!server?.id || !opt) return;
  try {
    await applyServerMute(server, opt.ms, { onServerUpdated: ctx.onServerUpdated });
    if (!quiet) ctx.toast?.(ctx.t("srvmenu.mutedDone"), "success");
  } catch (err) {
    failToast(ctx, err);
  }
}

export async function unmuteServer(server, ctx, { quiet = false } = {}) {
  if (!server?.id) return;
  try {
    await applyServerMute(server, null, { onServerUpdated: ctx.onServerUpdated, unmute: true });
    if (!quiet) ctx.toast?.(ctx.t("srvmenu.unmutedDone"), "success");
  } catch (err) {
    failToast(ctx, err);
  }
}

/**
 * Notification level for one server. Discord: an account mute stays (level and mute are
 * separate); a device-only mute from an old backend ends, like the hub page.
 */
export async function setServerNotificationLevel(server, level, ctx) {
  if (!server?.id || !["all", "mentions", "muted"].includes(level)) return;
  const mute = getServerMute(server.id);
  if (level === (server.notificationLevel || "all") && !(mute && !mute.account)) return;
  try {
    await applyServerLevel(server, level, { onServerUpdated: ctx.onServerUpdated });
    ctx.toast?.(ctx.t("srvmenu.levelSaved"), "success");
  } catch (err) {
    failToast(ctx, err);
  }
}

/** "@everyone ve @here'ı bastır" / "Rol bahsetmelerini bastır" toggles (`key` = suppressEveryone | suppressRoles). */
export async function toggleServerSuppress(server, key, ctx) {
  if (!server?.id) return;
  try {
    await applyServerSuppress(server, key, !server[key], { onServerUpdated: ctx.onServerUpdated });
    ctx.toast?.(ctx.t("srvmenu.levelSaved"), "success");
  } catch (err) {
    failToast(ctx, err);
  }
}

/** "Sunucu profilim": your own nickname in `server` (empty = username). */
export async function editServerNickname(server, ctx) {
  const meId = ctx.me?.id;
  if (!server?.id || meId == null) return;
  const current = String(server.nickname || "");
  const value = await promptAction({
    title: ctx.t("srvmenu.nickTitle"),
    message: ctx.t("srvmenu.nickMessage"),
    confirmLabel: ctx.t("srvmenu.save"),
    cancelLabel: ctx.t("srvmenu.cancel"),
    defaultValue: current,
    placeholder: ctx.me?.displayName || ctx.me?.username || "",
  });
  if (value == null) return;
  const nickname = value.trim().replace(/\s+/g, " ").slice(0, 32) || null;
  if ((nickname || "") === current) return;
  try {
    await updateMemberNickname(server.id, meId, nickname);
    ctx.onServerUpdated?.({ ...server, nickname });
    ctx.toast?.(ctx.t(nickname ? "srvmenu.nickSaved" : "srvmenu.nickCleared"), "success");
  } catch (err) {
    failToast(ctx, err);
  }
}

export async function copyServerId(server, ctx) {
  if (server?.id == null) return;
  const ok = await copyText(String(server.id));
  ctx.toast?.(ctx.t(ok ? "srvmenu.idCopied" : "srvmenu.copyFailed"), ok ? "success" : "error");
}
