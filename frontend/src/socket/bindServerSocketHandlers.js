import { getServer } from "../api/servers";
import { textI18n } from "../i18n/serverText.js";
import { t as tRuntime } from "../i18n/runtime.js";
import { serverPath } from "../lib/appRoutes";
import { getUser } from "../lib/storage";
import { trGenitive } from "../lib/trSuffix";
import { normalizeUser } from "../lib/userProfile";
import { isChannelEffectivelyMuted, setChannelMuted } from "../lib/serverChannelMutes";
import { setAccountMute } from "../components/servers/hub/serverMute";
import { plainMessageEffects } from "../lib/deskRail.js";
import { parseAppDate } from "../lib/datetime";
import { parseVoiceMeta } from "../lib/voiceMessage";
import notificationService from "../lib/notificationService";
import { notificationNames } from "../lib/serverL10n.js";
import { isBlockedByMe } from "../lib/blockedUsers";
import { hapticError, hapticReceive, hapticWarning } from "../lib/fluid/haptics";
import { resolveMessageDeleted, resolveMessageDeleteFailedForScope } from "../lib/messageDeleteFeedback";
import { resolveMessageEdited, resolveMessageEditFailed } from "../lib/messageEditFeedback";
import { mergeIncomingChatMessage, shouldAcceptLiveMessage } from "../lib/liveMessageMerge";
import { RULES_ACCEPTED_EVENT, RULES_REQUIRED_EVENT, acceptedPatch, mergeRulesUpdate } from "../lib/rulesScreening";
import { invalidateChannelPerms, forgetChannelPerms, isTextLikeChannel } from "../lib/channelPermissions";
import { noteServerMention, clearChannelMentions } from "../lib/serverMentions.js";

const SERVER_EVENTS = [
  "server:channel:message:ack",
  "server:channel:message",
  "server:channel:notify",
  "server:channel:read",
  "server:channel:mute",
  "server:member:settings",
  "server:channel:message:deleted",
  "server:channel:message:error",
  "server:channel:message:edited",
  "server:channel:message:pinned",
  "server:channel:message:unpinned",
  "server:announcement",
  "server:member:removed",
  "server:channel:created",
  "server:channel:updated",
  "server:channel:deleted",
  "server:channels:resync",
  "server:channel:hidden",
  "server:role:created",
  "server:role:updated",
  "server:role:deleted",
  "server:member:joined",
  "server:member:updated",
  "server:member:roles-changed",
  "server:deleted",
  "server:updated",
  "server:member:timeout",
  "server:rules:accepted",
  "server:rules:member",
  "server:ownership:received",
];

function sortMessagesChronologically(messages) {
  return [...messages].sort((a, b) => {
    const aTime = parseAppDate(a?.timestamp || a?.created_at)?.getTime() || 0;
    const bTime = parseAppDate(b?.timestamp || b?.created_at)?.getTime() || 0;
    return aTime - bTime;
  });
}

function makePatchPinState() {
  return (messageId, pinnedAt, pinnedBy) => {
    const patchList = (list) => {
      if (!Array.isArray(list)) return list;
      let changed = false;
      const next = list.map((m) => {
        if (m.id !== messageId) return m;
        changed = true;
        return { ...m, pinnedAt: pinnedAt || null, pinnedBy: pinnedBy || null };
      });
      return changed ? next : list;
    };
    return patchList;
  };
}

/**
 * Binds all `server:*` socket handlers (channel messages, roles, members,
 * channel CRUD, announcements) used while viewing a server.
 *
 * @param {import("socket.io-client").Socket} socket
 * @param {object} ctx
 * @param {Function} ctx.setChannelMessagesById
 * @param {Function} ctx.setFriendNotice
 * @param {Function} ctx.setMyServers
 * @param {Function} ctx.setActiveServer
 * @param {Function} ctx.setActiveChannel
 * @param {{current: string}} ctx.activeViewRef
 * @param {{current: object|null}} ctx.activeServerRef
 * @param {{current: object|null}} ctx.activeChannelRef
 * @param {{current: string|null}} ctx.myIdRef
 * @param {{current: Function|null}} ctx.bumpChannelUnreadRef
 * @param {{current: object|null}} ctx.serverVoiceRef
 * @param {Function} ctx.toast
 * @param {Function} ctx.t
 * @param {Function} ctx.navigate
 * @param {Function} ctx.getServerNotificationLevel
 * @param {Function} ctx.playUiSound
 * @returns {Function} unbind - removes all listeners registered by this call.
 */
export function bindServerSocketHandlers(socket, ctx) {
  const {
    setChannelMessagesById,
    setFriendNotice,
    setMyServers,
    setActiveServer,
    setActiveChannel,
    activeViewRef,
    activeServerRef,
    activeChannelRef,
    myIdRef,
    bumpChannelUnreadRef,
    serverVoiceRef,
    toast,
    t,
    navigate,
    getServerNotificationLevel,
    playUiSound,
  } = ctx;

  const patchPinState = makePatchPinState();

  // Message ids that already played the "message" sound (room echo and the
  // per-user notify can both arrive for the same message).
  const soundedIds = new Set();
  const markSounded = (id) => {
    if (!id) return true;
    const key = String(id);
    if (soundedIds.has(key)) return false;
    soundedIds.add(key);
    setTimeout(() => soundedIds.delete(key), 15000);
    return true;
  };

  const upsertServerChannel = (serverId, channel) => {
    if (!serverId || !channel?.id) return;
    const merge = (channels = []) => {
      const idx = channels.findIndex((c) => String(c.id) === String(channel.id));
      if (idx === -1) return [...channels, channel];
      const next = channels.slice();
      next[idx] = { ...next[idx], ...channel };
      return next;
    };
    setMyServers((prev) =>
      prev.map((s) =>
        String(s.id) === String(serverId) ? { ...s, channels: merge(s.channels || []) } : s
      )
    );
    setActiveServer((prev) => {
      if (!prev || String(prev.id) !== String(serverId)) return prev;
      return { ...prev, channels: merge(prev.channels || []) };
    });
    setActiveChannel((prev) =>
      prev && String(prev.id) === String(channel.id) ? { ...prev, ...channel } : prev
    );
  };

  const upsertServerRole = (serverId, role) => {
    if (!serverId || !role?.id) return;
    const merge = (roles = []) => {
      const idx = roles.findIndex((r) => String(r.id) === String(role.id));
      if (idx === -1) return [...roles, role];
      const next = roles.slice();
      next[idx] = { ...next[idx], ...role };
      return next;
    };
    setMyServers((prev) =>
      prev.map((s) =>
        String(s.id) === String(serverId) ? { ...s, roles: merge(s.roles || []) } : s
      )
    );
    setActiveServer((prev) => {
      if (!prev || String(prev.id) !== String(serverId)) return prev;
      return { ...prev, roles: merge(prev.roles || []) };
    });
  };

  const hideChannel = (serverId, channelId) => {
    if (!serverId || !channelId) return;
    const drop = (channels = []) =>
      channels.filter((c) => String(c.id) !== String(channelId));
    setMyServers((prev) =>
      prev.map((s) =>
        String(s.id) === String(serverId) ? { ...s, channels: drop(s.channels || []) } : s
      )
    );
    setActiveServer((prev) => {
      if (!prev || String(prev.id) !== String(serverId)) return prev;
      return { ...prev, channels: drop(prev.channels || []) };
    });
    const viewingDeleted =
      activeChannelRef.current && String(activeChannelRef.current.id) === String(channelId);
    setActiveChannel((prev) =>
      prev && String(prev.id) === String(channelId) ? null : prev
    );
    setChannelMessagesById((prev) => {
      if (!prev[channelId]) return prev;
      const next = { ...prev };
      delete next[channelId];
      return next;
    });
    try {
      socket.emit("server:channel:leave", channelId);
    } catch (err) {
      console.warn("[servers] channel leave failed:", err?.message || err);
    }
    if (viewingDeleted && navigate) {
      const server = activeServerRef.current;
      if (server && String(server.id) === String(serverId)) {
        navigate(serverPath(server), { replace: true });
      }
    }
    const voice = serverVoiceRef.current;
    if (voice?.activeChannelId && String(voice.activeChannelId) === String(channelId)) {
      voice.leave?.();
    }
  };

  const serverBundleEpoch = new Map();

  const refreshServerBundle = (serverId) => {
    if (!serverId) return;
    const token = (serverBundleEpoch.get(serverId) || 0) + 1;
    serverBundleEpoch.set(serverId, token);
    getServer(serverId)
      .then((data) => {
        if (serverBundleEpoch.get(serverId) !== token) return;
        if (!data?.server) return;
        const nextIds = new Set((data.server.channels || []).map((c) => String(c.id)));
        const prevChannels =
          activeServerRef.current && String(activeServerRef.current.id) === String(serverId)
            ? activeServerRef.current.channels || []
            : [];
        for (const ch of prevChannels) {
          if (ch?.id && !nextIds.has(String(ch.id))) {
            try {
              socket.emit("server:channel:leave", ch.id);
            } catch (err) {
              console.warn("[servers] channel leave failed:", err?.message || err);
            }
            const voice = serverVoiceRef.current;
            if (voice?.activeChannelId && String(voice.activeChannelId) === String(ch.id)) {
              voice.leave?.();
            }
          }
        }
        setActiveServer((prev) =>
          prev && String(prev.id) === String(serverId) ? { ...prev, ...data.server } : prev
        );
        // Channels that became visible (role grant, overwrite change) join their live
        // room now, not only after a server switch / reconnect (server audit SK-8).
        if (activeServerRef.current && String(activeServerRef.current.id) === String(serverId)) {
          try {
            socket.emit(
              "server:channels:rejoin",
              (data.server.channels || []).filter((c) => isTextLikeChannel(c) && c.id).map((c) => c.id)
            );
          } catch (err) {
            console.warn("[servers] channel rejoin failed:", err?.message || err);
          }
        }
        invalidateChannelPerms(socket, serverId);
        setMyServers((prev) =>
          prev.map((s) =>
            String(s.id) === String(serverId) ? { ...s, ...data.server } : s
          )
        );
        const selectedId = activeChannelRef.current?.id;
        if (
          selectedId &&
          !nextIds.has(String(selectedId)) &&
          navigate &&
          String(activeServerRef.current?.id || "") === String(serverId)
        ) {
          navigate(serverPath({ id: serverId }), { replace: true });
        }
        setActiveChannel((prev) => {
          if (!prev) return prev;
          const stillThere = (data.server.channels || []).some(
            (c) => String(c.id) === String(prev.id)
          );
          return stillThere ? prev : null;
        });
        setChannelMessagesById((prev) => {
          let changed = false;
          const next = { ...prev };
          for (const ch of prevChannels) {
            if (ch?.id && !nextIds.has(String(ch.id)) && next[ch.id]) {
              delete next[ch.id];
              changed = true;
            }
          }
          return changed ? next : prev;
        });
      })
      .catch((err) => {
        if (serverBundleEpoch.get(serverId) !== token) return;
        console.error("[servers] refresh bundle failed:", err);
      });
  };

  /**
   * The same account read a channel on another device (backend lib/channelReadState.js):
   * clear the white dot (App.jsx "descall:server-mark-read") and the red count here too.
   */
  const handleChannelRead = ({ channelId } = {}) => {
    if (!channelId) return;
    clearChannelMentions(channelId);
    try {
      window.dispatchEvent(new CustomEvent("descall:server-mark-read", { detail: { channelIds: [String(channelId)] } }));
    } catch {
      /* no window */
    }
  };

  /** Channel / category mute changed on another device of this member (or this one). */
  const handleChannelMute = ({ channelId, muted } = {}) => {
    if (!channelId) return;
    setChannelMuted(channelId, Boolean(muted));
  };

  /**
   * Notification level, account mute and mention filters changed on one of this member's
   * devices (PATCH /servers/:id/me/settings): every device follows at once.
   */
  const handleMemberSettings = (payload = {}) => {
    const { serverId } = payload;
    if (!serverId) return;
    const patch = {};
    if (typeof payload.notificationLevel === "string") patch.notificationLevel = payload.notificationLevel;
    if ("mutedUntil" in payload) {
      patch.mutedUntil = payload.mutedUntil ?? null;
      setAccountMute(serverId, payload.mutedUntil);
    }
    if ("suppressEveryone" in payload) patch.suppressEveryone = Boolean(payload.suppressEveryone);
    if ("suppressRoles" in payload) patch.suppressRoles = Boolean(payload.suppressRoles);
    if (!Object.keys(patch).length) return;
    const merge = (s) => (s && String(s.id) === String(serverId) ? { ...s, ...patch } : s);
    setMyServers((prev) => prev.map(merge));
    setActiveServer((prev) => merge(prev));
  };

  const handleChannelMessageAck = ({ channelId, tempId, suppress } = {}) => {
    if (!channelId || !tempId || !suppress) return;
    setChannelMessagesById((prev) => {
      const cur = prev[channelId] ?? [];
      return { ...prev, [channelId]: cur.filter((m) => m.id !== tempId) };
    });
  };

  const handleChannelMessage = ({ serverId, channelId, message, tempId } = {}) => {
    if (!channelId || !message) return;
    const open = activeServerRef.current;
    if (serverId && open && String(open.id) !== String(serverId)) return;
    if (serverId && open && String(open.id) === String(serverId)) {
      const visible = (open.channels || []).some((c) => String(c.id) === String(channelId));
      if (!visible) return;
    }
    const sender = normalizeUser(message.sender || {
      id: message.sender_id,
      username: message.sender?.username || "Unknown",
      display_name: message.sender?.display_name || message.sender?.displayName,
      avatar_url: message.sender?.avatar_url,
      updated_at: message.sender?.updated_at,
    });
    const voice = parseVoiceMeta(message.content, message.media_type);
    const hasEmbed = Boolean(message.embed && typeof message.embed === "object");
    const isAppBot =
      Boolean(message.isAppMessage || message.isBot || sender?.isBot) ||
      sender?.id === "descall-apps";
    const normalized = {
      id: message.id,
      from: isAppBot ? { ...sender, isBot: true } : sender,
      username: sender?.username || "Unknown",
      displayName: sender?.displayName || null,
      avatarUrl: sender?.avatarUrl,
      // Prefer rich embed UI, keep content only as fallback when no embed.
      text: voice.isVoice ? "" : hasEmbed ? "" : (message.content || ""),
      i18n: textI18n(message.i18n),
      timestamp: parseAppDate(message.created_at)?.toISOString() || new Date().toISOString(),
      mediaUrl: message.media_url,
      mediaSpoiler: message.media_spoiler === true || message.mediaSpoiler === true || undefined,
      mediaType: voice.isVoice ? "voice" : message.media_type,
      duration: voice.duration ?? message.duration ?? null,
      replyTo: message.replyTo || message.reply_to || null,
      editedAt: message.edited_at || message.editedAt || null,
      pinnedAt: message.pinned_at || message.pinnedAt || null,
      pinnedBy: message.pinned_by || message.pinnedBy || null,
      reactions: Array.isArray(message.reactions) ? message.reactions : [],
      embed: hasEmbed ? message.embed : null,
      appType: typeof message.type === "string" ? message.type : null,
      isAppMessage: isAppBot,
      poll: message.poll || null,
      // Invoker-only app replies: not stored, "Kanala paylaş" can post them.
      ephemeral: Boolean(message.ephemeral),
      shareable: Boolean(message.shareable),
    };
    setChannelMessagesById((prev) => {
      if (!shouldAcceptLiveMessage(normalized)) return prev;
      const cur = prev[channelId] ?? [];
      // Channel path historically stripped both tempId and real id then re-appended
      // so the sorted list stays clean; keep that when replacing an optimistic row.
      if (tempId && cur.some((m) => m.id === tempId)) {
        const withoutTemp = cur.filter((m) => m.id !== tempId && m.id !== normalized.id);
        return {
          ...prev,
          [channelId]: sortMessagesChronologically([...withoutTemp, normalized]),
        };
      }
      const merged = mergeIncomingChatMessage(cur, normalized, tempId);
      if (merged === cur) return prev;
      return { ...prev, [channelId]: sortMessagesChronologically(merged) };
    });
    const isFromMe = normalized.from?.id === myIdRef.current;
    const isActive = activeChannelRef.current?.id === channelId;
    const notifLevel = getServerNotificationLevel(serverId || message.server_id);
    // Discord: every level gets the unread (white dot; a muted server hides it when drawn);
    // only "all" plays the sound. mentions → mention handler; muted → no sound.
    if (!isFromMe && !isActive && !isChannelEffectivelyMuted(channelId)) {
      bumpChannelUnreadRef.current?.(channelId, normalized.id);
      // "Sessiz gönder" (share sheet): unread, no sound.
      if (notifLevel === "all" && !message?.silent && markSounded(normalized.id)) playUiSound("message");
    } else if (!isFromMe && isActive && activeViewRef.current === "servers" && !message?.silent && !isChannelEffectivelyMuted(channelId)) {
      // Open channel on screen: one soft tick (iPhone / Android app, throttled, hidden page skipped).
      hapticReceive();
    }
  };

  /**
   * Per-user fan-out for every new message in a server text channel the user
   * can see. Arrives even when that server isn't open (DMs view, another
   * server, Electron hidden in the tray), so it drives the desktop
   * notification plus unread + sound for channels we're not joined to.
   */
  const handleChannelNotify = (payload = {}) => {
    const { serverId, channelId, messageId } = payload;
    if (!serverId || !channelId) return;
    const meId = myIdRef.current || getUser()?.id;
    if (payload.senderId && meId && String(payload.senderId) === String(meId)) return;
    // People I blocked: no unread bump, sound or notification.
    if (payload.senderId && isBlockedByMe(payload.senderId)) return;
    const level = getServerNotificationLevel(serverId);
    // A direct @mention is shown by the mention:received handler instead.
    const myName = String(getUser()?.username || "").toLowerCase();
    if (myName && Array.isArray(payload.mentions) && payload.mentions.includes(myName)) return;
    const isActiveChannel =
      activeViewRef.current === "servers" && activeChannelRef.current?.id === channelId;
    // Messaging phase 5: pinged through a role / @everyone / @here (decided by the server).
    // Desktop rail (draft A) counts it as a mention of this channel.
    // Discord: a muted channel / category / server keeps its mentions ("Hiçbiri" drops them).
    if (payload.mentioned) {
      if (!isActiveChannel && level !== "muted") noteServerMention({ serverId, channelId, messageId });
      return;
    }
    // White dot on every level (Discord); sound and desktop card only on the effective level
    // "all" (a muted server acts like "mentions"); a muted channel / category: nothing.
    const fx = plainMessageEffects({ level, channelMuted: isChannelEffectivelyMuted(channelId), active: isActiveChannel, silent: Boolean(payload.silent) });
    if (fx.unread) bumpChannelUnreadRef.current?.(channelId, messageId || null);
    if (fx.sound && markSounded(messageId)) playUiSound("message");
    // Silent send: no desktop notification either.
    if (!fx.card) return;
    // notificationService skips it while the window is focused and visible.
    // Localized servers (draft C): the reader's language names from their server list.
    const shownNames = notificationNames(null, payload);
    notificationService
      .serverMessage({
        serverId,
        channelId,
        serverName: shownNames.serverName || null,
        channelName: shownNames.channelName || null,
        from: payload.from || payload.fromUsername || null,
        text: payload.text || "",
        kind: payload.kind || "text",
        avatarUrl: payload.avatarUrl || null,
      })
      .catch(() => {});
  };

  const handleChannelMessageDeleted = ({ channelId, messageId } = {}) => {
    if (!channelId || !messageId) return;
    setChannelMessagesById((prev) => {
      const cur = prev[channelId];
      if (!cur?.length) return prev;
      const next = cur.filter((m) => m.id !== messageId);
      if (next.length === cur.length) return prev;
      return { ...prev, [channelId]: next };
    });
    resolveMessageDeleted(messageId);
  };

  const handleChannelMessageError = ({ channelId, tempId, message, code, retryAfterSeconds, messageId } = {}) => {
    if (channelId && tempId) {
      setChannelMessagesById((prev) => {
        const cur = prev[channelId] ?? [];
        if (!cur.some((m) => m.id === tempId)) return prev;
        return {
          ...prev,
          [channelId]: cur.map((m) =>
            m.id === tempId ? { ...m, sending: false, failed: true } : m
          ),
        };
      });
    }
    const editFailed = messageId ? resolveMessageEditFailed(messageId) : false;
    if (tempId) {
      if (code === "SLOWMODE" || code === "RULES_REQUIRED") hapticWarning();
      else hapticError();
    } else if (!editFailed && channelId) {
      resolveMessageDeleteFailedForScope(`server:${channelId}`);
    }
    const showOnActiveChannel =
      !channelId || String(activeChannelRef.current?.id || "") === String(channelId);
    if (!showOnActiveChannel) return;
    if (code === "SLOWMODE") {
      const wait = Math.max(1, Math.ceil(Number(retryAfterSeconds) || 1));
      toast(tRuntime("core.server.slowmode", { wait }), "warning");
      window.dispatchEvent(
        new CustomEvent("descall:slowmode", {
          detail: { channelId, retryAfterSeconds: wait },
        })
      );
    } else if (code === "MENTION_RATE_LIMITED") {
      // Messaging phase 5: one @everyone / @here per minute per channel.
      const wait = Math.max(1, Math.ceil(Number(retryAfterSeconds) || 1));
      toast(tRuntime("msg5.roles.everyoneCooldown", { wait }), "warning");
    } else if (code === "RULES_REQUIRED") {
      // Rules screening (draft A): the rules card opens; the lock bar already says why.
      window.dispatchEvent(new CustomEvent(RULES_REQUIRED_EVENT, { detail: { channelId: channelId || null } }));
    } else if (message) {
      toast(message, "error");
    }
  };

  const handleChannelMessageEdited = ({ channelId, messageId, newText, editedAt } = {}) => {
    if (!channelId || !messageId) return;
    setChannelMessagesById((prev) => {
      const cur = prev[channelId];
      if (!cur?.length) return prev;
      let changed = false;
      const next = cur.map((m) => {
        if (m.id !== messageId) return m;
        changed = true;
        return { ...m, text: newText, editedAt: editedAt || new Date().toISOString() };
      });
      return changed ? { ...prev, [channelId]: next } : prev;
    });
    resolveMessageEdited(messageId);
  };

  const handleChannelMessagePinned = ({ channelId, messageId, pinnedAt, pinnedBy } = {}) => {
    if (!channelId || !messageId) return;
    const patchList = patchPinState(messageId, pinnedAt, pinnedBy);
    setChannelMessagesById((prev) => {
      const cur = prev[channelId];
      if (!cur) return prev;
      const next = patchList(cur);
      return next === cur ? prev : { ...prev, [channelId]: next };
    });
  };

  const handleChannelMessageUnpinned = ({ channelId, messageId } = {}) => {
    if (!channelId || !messageId) return;
    const patchList = patchPinState(messageId, null, null);
    setChannelMessagesById((prev) => {
      const cur = prev[channelId];
      if (!cur) return prev;
      const next = patchList(cur);
      return next === cur ? prev : { ...prev, [channelId]: next };
    });
  };

  const handleAnnouncement = ({ text } = {}) => {
    setFriendNotice(t("Server: {text}", { text: text || "" }));
    setTimeout(() => setFriendNotice(""), 8000);
  };

  const handleMemberRemoved = ({ serverId, userId, action, reason, serverName } = {}) => {
    if (!serverId || !userId) return;
    const meId = myIdRef.current || getUser()?.id;
    const isMe = meId && String(userId) === String(meId);

    if (isMe) {
      forgetChannelPerms(serverId);
      setMyServers((prev) => prev.filter((s) => String(s.id) !== String(serverId)));
      setActiveServer((prev) => {
        if (prev && String(prev.id) === String(serverId)) {
          setActiveChannel(null);
          return null;
        }
        return prev;
      });
      const voice = serverVoiceRef.current;
      if (voice?.activeServerId && String(voice.activeServerId) === String(serverId)) {
        voice.leave?.();
      }
      try {
        if (typeof window !== "undefined" && window.location?.pathname?.startsWith("/servers")) {
          navigate("/servers");
        }
      } catch {
        /* ignore */
      }
      if (action === "leave") return; // left from another tab / device: no kick toast
      const name = serverName || t("the server");
      const base =
        action === "ban"
          ? t("You were banned from {name}", { name })
          : t("You were kicked from {name}", { name });
      toast(reason ? `${base}, ${reason}` : base, "error");
      return;
    }

    // Other members: drop from active server memberCount if viewing it
    setActiveServer((prev) => {
      if (!prev || String(prev.id) !== String(serverId)) return prev;
      const nextCount = Math.max(1, (prev.memberCount || 1) - 1);
      return { ...prev, memberCount: nextCount };
    });
    setMyServers((prev) =>
      prev.map((s) =>
        String(s.id) === String(serverId)
          ? { ...s, memberCount: Math.max(1, (s.memberCount || 1) - 1) }
          : s
      )
    );
    // Notify open members panel via custom event
    try {
      window.dispatchEvent(
        new CustomEvent("descall:server-member-removed", {
          detail: { serverId, userId, action },
        })
      );
    } catch {
      /* ignore */
    }
  };

  const handleChannelCreated = ({ serverId, channel } = {}) => {
    if (!serverId || !channel?.id) return;
    // Only arrives for members with VIEW_CHANNEL (server filters recipients).
    upsertServerChannel(serverId, channel);
    if (
      isTextLikeChannel(channel) &&
      activeViewRef.current === "servers" &&
      activeServerRef.current &&
      String(activeServerRef.current.id) === String(serverId)
    ) {
      socket.emit("server:channel:join", channel.id);
    }
  };

  const handleChannelUpdated = ({ serverId, channel } = {}) => {
    if (!serverId || !channel?.id) return;
    upsertServerChannel(serverId, channel);
    // Type (announcement) or category sync may change what I can do there.
    handleChannelUpdatedPerms({ serverId });
  };

  const handleChannelDeleted = ({ serverId, channelId } = {}) => {
    if (!serverId || !channelId) return;
    const drop = (channels = []) =>
      channels.filter((c) => String(c.id) !== String(channelId));
    setMyServers((prev) =>
      prev.map((s) =>
        String(s.id) === String(serverId) ? { ...s, channels: drop(s.channels || []) } : s
      )
    );
    setActiveServer((prev) => {
      if (!prev || String(prev.id) !== String(serverId)) return prev;
      return { ...prev, channels: drop(prev.channels || []) };
    });
    const viewingDeleted =
      activeChannelRef.current && String(activeChannelRef.current.id) === String(channelId);
    setActiveChannel((prev) =>
      prev && String(prev.id) === String(channelId) ? null : prev
    );
    setChannelMessagesById((prev) => {
      if (!prev[channelId]) return prev;
      const next = { ...prev };
      delete next[channelId];
      return next;
    });
    socket.emit("server:channel:leave", channelId);
    if (viewingDeleted && navigate) {
      const server = activeServerRef.current;
      if (server && String(server.id) === String(serverId)) {
        navigate(serverPath(server), { replace: true });
      }
    }
  };

  const handleChannelsResync = ({ serverId } = {}) => {
    if (!serverId) return;
    refreshServerBundle(serverId);
  };

  const handleChannelHidden = ({ serverId, channelId } = {}) => {
    hideChannel(serverId, channelId);
  };

  const handleRoleCreated = ({ serverId, role } = {}) => {
    upsertServerRole(serverId, role);
  };

  const handleChannelUpdatedPerms = ({ serverId } = {}) => {
    if (serverId) invalidateChannelPerms(socket, serverId);
  };

  const handleRoleUpdated = ({ serverId, role } = {}) => {
    upsertServerRole(serverId, role);
    refreshServerBundle(serverId);
  };

  const handleRoleDeleted = ({ serverId, roleId } = {}) => {
    if (!serverId || !roleId) return;
    const drop = (roles = []) => roles.filter((r) => String(r.id) !== String(roleId));
    setMyServers((prev) =>
      prev.map((s) =>
        String(s.id) === String(serverId) ? { ...s, roles: drop(s.roles || []) } : s
      )
    );
    setActiveServer((prev) => {
      if (!prev || String(prev.id) !== String(serverId)) return prev;
      return { ...prev, roles: drop(prev.roles || []) };
    });
    try {
      window.dispatchEvent(
        new CustomEvent("descall:server-role-deleted", {
          detail: { serverId, roleId },
        })
      );
    } catch {
      /* ignore */
    }
    refreshServerBundle(serverId);
  };

  const handleMemberJoined = ({ serverId, member, memberCount } = {}) => {
    if (!serverId) return;
    if (typeof memberCount === "number") {
      setActiveServer((prev) =>
        prev && String(prev.id) === String(serverId)
          ? { ...prev, memberCount }
          : prev
      );
      setMyServers((prev) =>
        prev.map((s) =>
          String(s.id) === String(serverId) ? { ...s, memberCount } : s
        )
      );
    }
    try {
      window.dispatchEvent(
        new CustomEvent("descall:server-member-joined", {
          detail: { serverId, member, memberCount },
        })
      );
    } catch {
      /* ignore */
    }
  };

  // A timeout given or lifted (server audit M10): the target learns it live, not on the
  // next send, and their own server copy shows it.
  const handleMemberTimeout = ({ serverId, userId, until } = {}) => {
    const meId = myIdRef.current || getUser()?.id;
    if (!serverId || !meId || String(userId) !== String(meId)) return;
    invalidateChannelPerms(socket, serverId); // composer / moderation controls follow the timeout
    const patch = (s) => (s && String(s.id) === String(serverId) ? { ...s, timeoutUntil: until || null } : s);
    setMyServers((prev) => prev.map(patch));
    setActiveServer((prev) => patch(prev));
    const server =
      (activeServerRef.current && String(activeServerRef.current.id) === String(serverId) && activeServerRef.current) || null;
    const name = server?.name || t("the server");
    if (until) toast(t("You were timed out in {name}", { name }), "warning");
    else toast(t("Your timeout in {name} was lifted", { name }), "info");
  };

  const handleMemberUpdated = ({ serverId, member } = {}) => {
    if (!serverId || !member?.userId) return;
    // My own timeout / roles changed: the channel bits change with it.
    const meIdNow = myIdRef.current || getUser()?.id;
    if (meIdNow && String(member.userId) === String(meIdNow)) invalidateChannelPerms(socket, serverId);
    try {
      window.dispatchEvent(
        new CustomEvent("descall:server-member-updated", {
          detail: { serverId, member },
        })
      );
    } catch {
      /* ignore */
    }
  };

  const handleMemberRolesChanged = ({ serverId, userId, roleId, action } = {}) => {
    if (!serverId || !userId) return;
    try {
      window.dispatchEvent(
        new CustomEvent("descall:server-member-roles-changed", {
          detail: { serverId, userId, roleId, action },
        })
      );
    } catch {
      /* ignore */
    }
    const meId = myIdRef.current || getUser()?.id;
    if (meId && String(userId) === String(meId)) {
      refreshServerBundle(serverId);
    }
  };

  // Server deleted by its owner: drop it locally (members used to keep a dead server).
  const handleServerDeleted = ({ serverId, serverName } = {}) => {
    if (!serverId) return;
    forgetChannelPerms(serverId);
    let wasListed = false;
    setMyServers((prev) => {
      wasListed = prev.some((s) => String(s.id) === String(serverId));
      return prev.filter((s) => String(s.id) !== String(serverId));
    });
    setActiveServer((prev) => {
      if (prev && String(prev.id) === String(serverId)) {
        setActiveChannel(null);
        return null;
      }
      return prev;
    });
    const voice = serverVoiceRef.current;
    if (voice?.activeServerId && String(voice.activeServerId) === String(serverId)) {
      voice.leave?.();
    }
    try {
      const path = typeof window !== "undefined" ? window.location?.pathname || "" : "";
      if (path.startsWith("/servers") && path.includes(String(serverId))) navigate("/servers");
    } catch {
      /* ignore */
    }
    if (wasListed) toast(t("{name} was deleted", { name: serverName || t("the server") }), "info");
  };

  // Server settings changed (name, icon, banner, ...): merge the public fields.
  const handleServerUpdated = ({ serverId, server, sensitiveChange, ownerChanged, rulesReaccept } = {}) => {
    if (!serverId || !server || typeof server !== "object") return;
    // Per-member fields never come from the room payload.
    const { isOwner: _o, myPermissions: _p, rulesPending: _rp, rulesAcceptedAt: _ra, rulesAcceptedVersion: _rv, ...pub } = server;
    // O3: ownership moved; isOwner is per viewer, so derive it here (the crown,
    // danger zone and leave sheet follow at once; roles-changed refreshes perms).
    const meId = ownerChanged ? myIdRef.current || getUser()?.id : null;
    const ownerPatch = ownerChanged && meId ? { isOwner: String(ownerChanged.toUserId) === String(meId) } : {};
    const merge = (s) => {
      if (!s || String(s.id) !== String(serverId)) return s;
      const next = { ...s, ...pub, ...ownerPatch, id: s.id };
      // "Everyone accepts again": every member who is not exempt waits again.
      return rulesReaccept ? mergeRulesUpdate(next, pub, { reaccept: true }) : next;
    };
    setMyServers((prev) => prev.map(merge));
    setActiveServer((prev) => merge(prev));
    if (sensitiveChange) {
      toast(t("An admin changed visibility / invite settings of {name}", { name: pub.name || t("the server") }), "info");
    }
  };

  // O3: this user just became the owner of a server ("<Sunucu>'nun sahibi artık sensin").
  const handleOwnershipReceived = ({ serverId, serverName } = {}) => {
    if (!serverId) return;
    const name = serverName || t("o3.theServer");
    const meId = myIdRef.current || getUser()?.id;
    const patch = (s) => (s && String(s.id) === String(serverId) ? { ...s, isOwner: true, ownerId: meId || s.ownerId } : s);
    setMyServers((prev) => prev.map(patch));
    setActiveServer((prev) => patch(prev));
    const text = t("o3.received", { name, nameGen: trGenitive(name) });
    toast(text, "success");
    // Window in the background (web / Electron): a system notification too.
    void notificationService
      .show({
        title: t("o3.receivedTitle"),
        body: text,
        tag: `server-owner-${serverId}`,
        data: { type: "server-owner", serverId, serverName: serverName || null },
      })
      ?.catch?.(() => {});
    try {
      playUiSound?.("notification");
    } catch {
      /* ignore */
    }
  };

  // Rules screening: this account accepted on another tab / device (unlock here too).
  const handleRulesAccepted = ({ serverId, acceptedAt, version } = {}) => {
    if (!serverId) return;
    const patch = (s) => (s && String(s.id) === String(serverId) ? acceptedPatch(s, { rulesAcceptedAt: acceptedAt, rulesAcceptedVersion: version }) : s);
    setMyServers((prev) => prev.map(patch));
    setActiveServer((prev) => patch(prev));
    try {
      window.dispatchEvent(new CustomEvent(RULES_ACCEPTED_EVENT, { detail: { serverId: String(serverId), remote: true } }));
    } catch {
      /* ignore */
    }
  };
  // Someone accepted (sent only to members who may see the acceptance list).
  const handleRulesMember = (payload = {}) => {
    if (!payload?.serverId) return;
    try {
      window.dispatchEvent(new CustomEvent("descall:server-rules-member", { detail: payload }));
    } catch {
      /* ignore */
    }
  };

  const handlers = {
    "server:rules:accepted": handleRulesAccepted,
    "server:rules:member": handleRulesMember,
    "server:ownership:received": handleOwnershipReceived,
    "server:channel:message:ack": handleChannelMessageAck,
    "server:channel:message": handleChannelMessage,
    "server:channel:notify": handleChannelNotify,
    "server:channel:read": handleChannelRead,
    "server:channel:mute": handleChannelMute,
    "server:member:settings": handleMemberSettings,
    "server:channel:message:deleted": handleChannelMessageDeleted,
    "server:channel:message:error": handleChannelMessageError,
    "server:channel:message:edited": handleChannelMessageEdited,
    "server:channel:message:pinned": handleChannelMessagePinned,
    "server:channel:message:unpinned": handleChannelMessageUnpinned,
    "server:announcement": handleAnnouncement,
    "server:member:removed": handleMemberRemoved,
    "server:channel:created": handleChannelCreated,
    "server:channel:updated": handleChannelUpdated,
    "server:channel:deleted": handleChannelDeleted,
    "server:channels:resync": handleChannelsResync,
    "server:channel:hidden": handleChannelHidden,
    "server:role:created": handleRoleCreated,
    "server:role:updated": handleRoleUpdated,
    "server:role:deleted": handleRoleDeleted,
    "server:member:joined": handleMemberJoined,
    "server:member:updated": handleMemberUpdated,
    "server:member:timeout": handleMemberTimeout,
    "server:member:roles-changed": handleMemberRolesChanged,
    "server:deleted": handleServerDeleted,
    "server:updated": handleServerUpdated,
  };

  for (const event of SERVER_EVENTS) {
    socket.on(event, handlers[event]);
  }

  return () => {
    for (const event of SERVER_EVENTS) {
      socket.off(event, handlers[event]);
    }
  };
}
