/**
 * Geçici sesli odalar host (mounted once in App): opens the caller's room when a creator is
 * picked (REST, then the normal voice join so mesh and LiveKit behave as in any voice channel),
 * shows the owner's "Oda ayarları" popover / sheet, and turns the room socket events into the
 * draft's cards: "<oda> kapandı", "Oda artık senin" (Ayarlar), "... seni odaya çağırıyor"
 * (Katıl), "Odadan çıkarıldın".
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useT } from "../../../context/LocaleContext";
import { useToast } from "../../../context/ToastContext";
import { useMobile } from "../../../hooks/useMobile";
import { openTempRoom } from "../../../api/servers";
import { Crown, Hourglass, UserX } from "../../ui/Icon.jsx";
import { TVR_EVENTS, errorKeyFor, isTempCreator, isTempRoom, joinWhenConnected, sameId } from "../../../lib/tempVoiceRooms.js";
import TempRoomPanel from "./TempRoomPanel.jsx";
import "../../../styles/temp-voice-rooms.css";

const RECENT_MS = 10 * 60_000;

export default function TempRoomHost({ socket, serverVoice, servers = [], me, onRoomReady }) {
  const t = useT();
  const { toast } = useToast();
  const { isMobile } = useMobile();
  const [panel, setPanel] = useState(null);
  const opening = useRef(false);
  const voiceRef = useRef(serverVoice);
  voiceRef.current = serverVoice;
  const serversRef = useRef(servers);
  serversRef.current = servers;
  const readyRef = useRef(onRoomReady);
  readyRef.current = onRoomReady;
  // Rooms this device sat in lately: only they get the "closed" card.
  const recent = useRef(new Map());

  useEffect(() => {
    const id = serverVoice?.activeChannelId;
    if (id) recent.current.set(String(id).toLowerCase(), Date.now());
  }, [serverVoice?.activeChannelId]);
  // A seat of mine in a room's roster (this or another tab / device) counts too.
  const statesByServer = serverVoice?.voiceStatesByServer;
  useEffect(() => {
    const myId = me?.id;
    if (!myId || !statesByServer) return;
    for (const states of Object.values(statesByServer)) {
      for (const [channelId, st] of Object.entries(states || {})) {
        const seated = (st?.members || []).some((m) => sameId(m?.id ?? m?.userId, myId));
        if (seated) recent.current.set(String(channelId).toLowerCase(), Date.now());
      }
    }
  }, [statesByServer, me?.id]);

  const findChannel = useCallback((serverId, channelId) => {
    const s = (serversRef.current || []).find((x) => sameId(x.id, serverId));
    return { server: s || null, channel: (s?.channels || []).find((c) => sameId(c.id, channelId)) || null };
  }, []);

  const socketRef = useRef(socket);
  socketRef.current = socket;
  const openForRef = useRef(null);
  const cancelJoin = useRef(null);
  useEffect(() => () => cancelJoin.current?.(), []);

  const joinRoom = useCallback(async (serverId, room) => {
    readyRef.current?.(serverId, room);
    const sv0 = voiceRef.current;
    if (sv0?.activeChannelId && sameId(sv0.activeChannelId, room.id)) return;
    cancelJoin.current?.();
    // A socket drop right after the room opened: wait for the reconnect inside the room's
    // 30 s wait and join then; otherwise say so with "Tekrar dene" (it closed in silence).
    cancelJoin.current = joinWhenConnected(socketRef.current, async () => {
      const sv = voiceRef.current;
      if (sv?.activeChannelId && sameId(sv.activeChannelId, room.id)) return true;
      try {
        return await sv?.join?.(serverId, room);
      } catch {
        return true; /* the voice view shows the join error */
      }
    }, {
      onGiveUp: () => {
        const creatorId = room?.temp?.parentId;
        const { channel: creator } = creatorId ? findChannel(serverId, creatorId) : { channel: null };
        toast(t("tvr.toast.joinLost"), "error", {
          subtitle: t("tvr.toast.joinLostSub"),
          icon: Hourglass,
          className: "tvr-toast",
          actionLabel: t("tvr.toast.retry"),
          // Open again (the room is reused while it waits, a new one otherwise).
          onOpen: () => (creator ? void openForRef.current?.(serverId, creator) : void joinRoom(serverId, room)),
          testId: "tvr-join-lost-toast",
          duration: 10000,
        });
      },
    });
  }, [findChannel, t, toast]);

  const openFor = useCallback(async (serverId, creator) => {
    if (opening.current || !serverId || !creator?.id) return;
    opening.current = true;
    try {
      const res = await openTempRoom(serverId, creator.id);
      if (res?.channel) await joinRoom(serverId, res.channel);
    } catch (e) {
      toast(t(errorKeyFor(e?.code)), "error");
    } finally {
      opening.current = false;
    }
  }, [joinRoom, t, toast]);
  openForRef.current = openFor;

  useEffect(() => {
    const onOpen = (e) => {
      const d = e?.detail || {};
      void openFor(d.serverId, d.creator);
    };
    const onSettings = (e) => {
      const d = e?.detail || {};
      if (!d.serverId || !d.roomId) return;
      setPanel((p) => (p && sameId(p.roomId, d.roomId) ? null : { serverId: d.serverId, roomId: d.roomId, rect: d.rect || null }));
    };
    window.addEventListener(TVR_EVENTS.open, onOpen);
    window.addEventListener(TVR_EVENTS.settings, onSettings);
    return () => {
      window.removeEventListener(TVR_EVENTS.open, onOpen);
      window.removeEventListener(TVR_EVENTS.settings, onSettings);
    };
  }, [openFor]);

  useEffect(() => {
    if (!socket) return undefined;
    const onOwner = ({ serverId, channelId, previousOwnerName, reason } = {}) => {
      if (!serverId || !channelId) return;
      const who = previousOwnerName || "";
      toast(t("tvr.toast.yours"), "info", {
        subtitle: reason === "owner_left" ? t("tvr.toast.yoursLeft", { name: who }) : t("tvr.toast.yoursGiven", { name: who }),
        icon: Crown,
        className: "tvr-toast is-owner",
        actionLabel: t("tvr.toast.openSettings"),
        onOpen: () => setPanel({ serverId, roomId: channelId, rect: null }),
        testId: "tvr-owner-toast",
        duration: 7000,
      });
    };
    const onInvited = ({ serverId, channelId, name, byName } = {}) => {
      if (!serverId || !channelId) return;
      toast(t("tvr.toast.invited", { name: byName || "" }), "info", {
        subtitle: name || "",
        icon: Hourglass,
        className: "tvr-toast",
        actionLabel: t("tvr.toast.join"),
        onOpen: () => {
          const { channel } = findChannel(serverId, channelId);
          void joinRoom(serverId, channel || { id: channelId, name: name || "", type: "voice" });
        },
        duration: 10000,
      });
    };
    const onDeleted = ({ channelId, temp } = {}) => {
      if (!channelId || !temp?.closed) return;
      const key = String(channelId).toLowerCase();
      setPanel((p) => (p && sameId(p.roomId, channelId) ? null : p));
      const at = recent.current.get(key);
      if (!at || Date.now() - at > RECENT_MS) return;
      recent.current.delete(key);
      toast(t("tvr.toast.closed", { name: temp.name || "" }), "info", {
        subtitle: temp.reason === "closed" ? t("tvr.toast.closedByOwner") : t("tvr.toast.closedSub"),
        icon: Hourglass,
        className: "tvr-toast is-closed",
        testId: "tvr-closed-toast",
      });
    };
    const onForced = ({ channelId, reason } = {}) => {
      if (reason !== "temp_kick") return;
      setPanel(null);
      toast(t("tvr.toast.kickedOut"), "warning", { icon: UserX, className: "tvr-toast" });
      recent.current.delete(String(channelId || "").toLowerCase());
    };
    socket.on("server:temp-room:owner", onOwner);
    socket.on("server:temp-room:invited", onInvited);
    socket.on("server:channel:deleted", onDeleted);
    socket.on("server:voice:force-disconnected", onForced);
    return () => {
      socket.off("server:temp-room:owner", onOwner);
      socket.off("server:temp-room:invited", onInvited);
      socket.off("server:channel:deleted", onDeleted);
      socket.off("server:voice:force-disconnected", onForced);
    };
  }, [socket, t, toast, findChannel, joinRoom]);

  if (!panel) return null;
  const { server, channel: room } = findChannel(panel.serverId, panel.roomId);
  if (!server || !room || !isTempRoom(room)) return null;
  const creator = (server.channels || []).find((c) => isTempCreator(c) && sameId(c.id, room.temp.parentId)) || null;
  const members = serverVoice?.voiceStatesByServer?.[server.id]?.[room.id]?.members || [];
  return (
    <TempRoomPanel
      key={room.id}
      server={server}
      room={room}
      creator={creator}
      members={members}
      meId={me?.id}
      phone={isMobile}
      anchorRect={panel.rect}
      onClose={() => setPanel(null)}
    />
  );
}
