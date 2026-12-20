import { Suspense, lazy, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import useModalFocus from "../../hooks/useModalFocus";
import { hapticImpactMedium } from "../../lib/fluid/haptics";
import { confirmAction, promptAction } from "../../lib/glassConfirm";
import GlassConfirm from "../ui/GlassConfirm";
import { copyText } from "../../lib/copyText";
import { MARK_UNREAD_EVENT, markKey as unreadMarkKey } from "../../lib/unreadMarks";
import { useUnreadMark } from "../../lib/unreadMarksStore";
import { serverPath } from "../../lib/appRoutes";
import { PUBLIC_SITE_ORIGIN } from "../../lib/referral";
import { showToast } from "../../lib/toastBus";
import { createPortal } from "react-dom";
import { motion, AnimatePresence, MotionConfig } from "framer-motion";
import BumpBadge from "../ui/BumpBadge.jsx";
import { Plus, Hash, Volume2, Folder, ChevronDown, ChevronRight, ChevronLeft, MoreHorizontal, LogOut, Trash2, RefreshCw, Server, X, Pencil, Settings2, Shield, LogIn, MicOff, BellOff, Bell, BellRing, Lock, Radio, Settings, Check, Gamepad2, Crosshair, Users, Megaphone, GraduationCap, Sparkles, Layers, Camera, Upload, ImagePlus, FolderPlus, GripVertical, HeadphoneOff, Info, Compass, Search, Video, EnvelopeSimple, Checks, Link2 } from "../ui/Icon.jsx";
import { GlassListHeader, GlassToolbarMenu, useGlassShell } from "../layout/glass/GlassShell";
import ServerEventsEntry, { ServerEventChannelTag } from "./events/ServerEventsEntry.jsx";

import { useT } from "../../context/LocaleContext";
import { useToast } from "../../context/ToastContext";
import { resolveDisplayName } from "../../lib/userProfile";
import { userTextLang } from "../../lib/userTextLang";
import { channelDisplayName, serverDisplayName, serverNameLocale } from "../../lib/serverL10n.js";
import { foldTr } from "../../lib/friendFilter.js";
import { L10nMarker } from "./l10n/ServerL10nBits.jsx";
import useEscapeClose from "../../hooks/useEscapeClose";
import VoiceMemberContextMenu from "./VoiceMemberContextMenu";
import { Avatar } from "../ui/Avatar";
import ImageCropModal from "../ui/LazyImageCropModal";
import useSpeaking from "../../hooks/useSpeaking";
import { participantVolumePercent } from "../../lib/voiceProfile";
import { NetRowBars } from "../connectionBar/ConnectionBar.jsx";
import useHeldSpeaking from "../../hooks/useHeldSpeaking";
import { isChannelEffectivelyMuted, isChannelMuted, setChannelMutedAsync, subscribeChannelMutes } from "../../lib/serverChannelMutes";
import { serverHasPermission, serverPermissionsLoaded } from "../../lib/serverPermissions";
import { useChannelPerms, channelHasPermission, channelPermsKnown } from "../../lib/channelPermissions";
import {
  createServerFolder,
  deleteServerFolder,
  setServerFolder,
  updateServerFolder,
  getOwnershipTransferInfo,
  getServerMembers,
} from "../../api/servers";
import { uploadFile } from "../../api/media";
import { readFileAsDataUrl } from "../../lib/cropImage";
import { BLANK_TEMPLATE, SERVER_TEMPLATES, getTemplateCard } from "../../lib/serverTemplatesCatalog";
import EmptyState from "../ui/EmptyState";
import ServerInviteModal from "./ServerInviteModal";
import { VoiceChannelMenuItems, VoiceChannelSheet, preloadVoiceChannelMenu, useVoiceMenuLoaded } from "./voiceLink/VoiceChannelMenuLazy.jsx";
import { idlePreload } from "../../lib/idlePreload.js";
import "../../styles/voice-link-badge.css";
import { useVoiceLinkNewcomer } from "./voiceLink/voiceLinkRoom.js";
import JoinServerModal from "./JoinServerModal";
import DirectorySuggestCard from "./DirectorySuggestCard";
import ChannelPermissionsModal from "./ChannelPermissionsModal";
import ChannelDeletePane from "./tempRooms/ChannelDeletePane.jsx";
import RulesCard, { VoiceLockHint } from "./rules/RulesCard.jsx";
import { RULES_READ_EVENT, openServerRulesFor, requestRulesCard, rulesLockedFor } from "../../lib/rulesScreening";
import { OwnerLeaveSheet, OwnershipTransferModal } from "./OwnershipTransfer";
import { ChannelListSkeleton, ServerListSkeleton } from "../ui/Skeleton";
import { useListMotion } from "../../hooks/useListMotion";
import { ServerIcon } from "./ServerIcon";
import { serverColor } from "../../lib/serverInitials.js";
import { S3Toggle } from "../settings/SettingsV3";
import GlassActionMenu from "../ui/GlassActionMenu";
import PullToRefresh from "../ui/PullToRefresh";
import HubHost from "./hub/HubHost";
import { useHubMode } from "./hub/useHubMode";
import { contextMenuAnchor, contextMenuPoint, placeContextMenu } from "../../lib/contextMenuPlacement";
import { getServerMute, isServerMuted, subscribeServerMutes } from "./hub/serverMute";
import { CategoryContextMenu, FolderContextMenu, ServerHeaderMenu, ServerRowContextMenu } from "./ServerContextMenus";
import ServerSettingsDesk from "./settings/ServerSettingsDesk";
import { resolveSettingsPage } from "../../lib/serverSettingsNav.js";
import { openCreateServerEvent, serverEventsOn } from "../../lib/serverEventsEntry.js";

// Scheduled server events (draft A): lib/serverEventsEntry.js SERVER_EVENTS_ENABLED, and
// localStorage "descall:server-events" = "0" as an extra off switch on this device.
const SERVER_EVENTS_UI = serverEventsOn();
import { hasPendingOpen, requestOpenPanel } from "../../lib/serverExpressionsPanel";
import { isTextLikeChannel } from "../../lib/channelPermissions";
import { copyServerId, editServerNickname, markServersRead, muteServer, setServerNotificationLevel, toggleServerSuppress, unmuteServer } from "./serverMenuActions";
import { unreadChannelsOf } from "../../lib/serverContextMenu";
import { VOICE_LIST_COLLAPSED, visibleVoiceMembers } from "../../lib/voiceMemberList";
import { getChannelOverrides as getChannelOverridesForMove } from "../../api/servers";
import { moveNeedsSyncChoice } from "../../lib/channelOverridesView";
import { confirmMatches } from "../../lib/confirmFold";
import { EMPTY_MS, FADE_MS, TVR_EVENTS, arrangeTempRooms, closingState, foldsFull, isTempCreator, isTempRoom, requestTempRoomOpen, roomState, sameId as tvrSameId } from "../../lib/tempVoiceRooms.js";
import { CreatorTile, OwnerCrown, RoomCount } from "./tempRooms/TempRoomBits.jsx";
// New desktop navigation (draft A, docs/design/desktop-nav/): server rail + server column.
import DeskServerRail from "../layout/desknav/DeskServerRail.jsx";
import {
  badgeText,
  buildRailItems,
  channelRowState,
  folderTileState,
  onlineMemberCount,
  railDropPlan,
  readOpenFolders,
  serverTileState,
  toggleFolder as toggleRailFolder,
  writeOpenFolders,
} from "../../lib/deskRail.js";
import {
  mentionsForChannel,
  mentionsForServer,
  serverMentionsVersion,
  subscribeServerMentions,
  syncServerMentions,
} from "../../lib/serverMentions.js";
import "../../styles/desk-nav-server.css";
import "../../styles/temp-voice-rooms.css";
const TempCreatorSettings = lazy(() => import("./tempRooms/TempCreatorSettings.jsx"));
const BoostGoalBar = lazy(() => import("../../plus2/PlusBits.jsx").then((m) => ({ default: m.BoostGoalBar })));
const ServerLevelChip = lazy(() => import("../../plus2/PlusBits.jsx").then((m) => ({ default: m.ServerLevelChip })));

// Public server directory inside the app (item 8), loaded when first opened.
const DirectoryDiscoverModal = lazy(() => import("./DirectoryDiscoverModal"));
// "Google'da göster" desk (public server page, UI-BRIEF draft A): own chunk, opened on demand.
const PublicPageDesk = lazy(() => import("./publicPage/PublicPageDesk"));
// Rules screening settings (draft A "Kapıda kabul"): own chunk, opened from the server menu.

/** Desk column "N çevrimiçi": members of a server, loaded once per server for 5 minutes. */
const DESK_MEMBERS_TTL = 5 * 60 * 1000;
const deskMembersCache = new Map();

function railStorage() {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** Settings nav of the desk window (draft A): only the sections this member can open. */
function publicPageNav(t, server) {
  const can = (perm) => Boolean(server?.isOwner) || serverHasPermission(server, perm);
  const groups = [
    {
      title: t("pubpage.nav.server"),
      items: [
        can("MANAGE_GUILD") && { key: "overview", tile: "gray", icon: "sliders", label: t("pubpage.nav.overview") },
        { key: "community", tile: "green", icon: "globe", label: t("pubpage.nav.community") },
        can("MANAGE_GUILD") && { key: "rules", tile: "teal", icon: "book", label: t("pubpage.nav.rules") },
      ].filter(Boolean),
    },
    {
      title: t("pubpage.nav.people"),
      items: [
        can("MANAGE_ROLES") && { key: "roles", tile: "purple", icon: "shield", label: t("pubpage.nav.roles") },
        can("CREATE_INSTANT_INVITE") && { key: "invites", tile: "brand", icon: "link", label: t("pubpage.nav.invites") },
      ].filter(Boolean),
    },
    {
      title: t("pubpage.nav.moderation"),
      items: [
        can("BAN_MEMBERS") && { key: "bans", tile: "red", icon: "x", label: t("pubpage.nav.bans") },
        can("VIEW_AUDIT_LOG") && { key: "audit", tile: "orange", icon: "clock", label: t("pubpage.nav.audit") },
      ].filter(Boolean),
    },
  ];
  return groups.filter((g) => g.items.length);
}

const TEMPLATE_ICONS = {
  Gamepad2,
  Crosshair,
  Users,
  Megaphone,
  GraduationCap,
  Radio,
  Sparkles: Plus,
  Server,
};

/**
 * Servers list + in-server channel shell (Steps 2–3).
 * Channel messaging / voice connect land in later steps.
 */
export default function ServersSidebar({
  servers = [],
  serversLoaded = false,
  loadError = false,
  serverFolders = [],
  onServerFoldersChange,
  onMoveServerToFolder,
  activeServer = null,
  activeChannel = null,
  channelUnread = {},
  ownedCount = 0,
  maxOwned = 10,
  onSelectServer,
  onSelectChannel,
  onBackToList,
  onCreateServer,
  onLeaveServer,
  onDeleteServer,
  onCreateChannel,
  onUpdateChannel,
  onDeleteChannel,
  onRolesChanged,
  onJoinServer,
  onServerUpdated,
  onReorderServers,
  serverVoice = null,
  onMobileClose,
  isMobile = false,
  onRefresh,
  me = null,
  friends = [],
  onlineUsers = [],
  onStartDm,
  onStartCall,
  onSendDm,
  // New desktop navigation (draft A): the rail always, the open server's column when deskColumn.
  deskNav = false,
  deskColumn = false,
  deskRail = null,
}) {
  const t = useT();
  const glassShell = useGlassShell();
  const [glassAddMenuOpen, setGlassAddMenuOpen] = useState(false);
  const { toast } = useToast();
  const [showCreate, setShowCreate] = useState(false);
  const [showJoin, setShowJoin] = useState(false);
  const [showDiscover, setShowDiscover] = useState(false);
  const [showInvite, setShowInvite] = useState(false);
  const [showCommunity, setShowCommunity] = useState(false);
  const [showPublicPage, setShowPublicPage] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showModeration, setShowModeration] = useState(null); // 'bans' | 'audit' | null
  const [menuOpen, setMenuOpen] = useState(false);
  const [serverMenuPoint, setServerMenuPoint] = useState(null); // right-click on the header: { x, y, anchorRect }
  const serverMenuBtnRef = useRef(null);
  // Server menu v2 (draft A): the header menu hangs under the header; the Server Settings
  // desk (desktop) shows one page id from lib/serverSettingsNav.js.
  const serverHeaderRef = useRef(null);
  const [serverMenuRect, setServerMenuRect] = useState(null);
  const serverMenuClosedAt = useRef(0);
  const [deskPage, setDeskPage] = useState(null);
  // UI audit #43: on the phone the header keeps back + name + meta; the
  // create / reorder / server tools live in one "more" menu.
  const [phoneToolsOpen, setPhoneToolsOpen] = useState(false);
  const [dragChannelId, setDragChannelId] = useState(null);
  const [dragOverChannelId, setDragOverChannelId] = useState(null);
  const [dragServerId, setDragServerId] = useState(null);
  const [dragOverServerId, setDragOverServerId] = useState(null);
  const [confirm, setConfirm] = useState(null); // { mode: 'leave'|'delete'|'leave-delete', server }
  // O3 (2.12.2): { server, leaveAfter } while the ownership transfer dialog is open.
  const [transfer, setTransfer] = useState(null);
  const [channelModal, setChannelModal] = useState(null); // { mode, channel?, defaultType?, parentId? }
  const [showRoles, setShowRoles] = useState(false);
  const [channelMenuId, setChannelMenuId] = useState(null);
  const [collapsedCats, setCollapsedCats] = useState({});
  const [collapsedFolders, setCollapsedFolders] = useState({});
  const [mutedChannelTick, setMutedChannelTick] = useState(0);
  const [serverListReorderMode, setServerListReorderMode] = useState(false);
  const [channelReorderMode, setChannelReorderMode] = useState(false);
  // Pointer-anchored right-click menus (native-feeling context menus).
  const [serverMenu, setServerMenu] = useState(null); // { server, x, y }
  const [catMenu, setCatMenu] = useState(null);       // { node, x, y }
  const [folderMenu, setFolderMenu] = useState(null); // { folder, x, y }
  const [rulesPrompt, setRulesPrompt] = useState(false);
  // Read-only rules card: true = the open server, or the id of the server whose menu asked.
  // Managers edit the rules in Server Settings › Kurallar.
  const [rulesRead, setRulesRead] = useState(false);
  // "Şimdi değil" on the rules screen hides it for this server until the next visit.
  const [rulesDismissedFor, setRulesDismissedFor] = useState(null);
  // A5 (3.0.0): iPhone / iPad use the new server hub, sheets and long-press menus; desktop keeps the modals.
  const hubMode = useHubMode(isMobile);
  // Server menu v2: desktop and iPad show the header dropdown; the iPhone opens the server sheet (hub root).
  const headerMenuHere = hubMode !== "phone";
  const [, setServerMuteTick] = useState(0); // re-render when a server mute changes
  useEffect(() => subscribeServerMutes(() => setServerMuteTick((n) => n + 1)), []);
  // Channel / category mutes change on another device too (socket server:channel:mute).
  useEffect(() => subscribeChannelMutes(() => setMutedChannelTick((n) => n + 1)), []);
  const longPressRef = useRef(null);
  // Hub (iPhone / iPad glass) always; any other touch screen (Android, touch laptops,
  // iPad without glass) for finger / pen presses, since a press-and-hold there fires no
  // reliable contextmenu (it returned {} before: no menu on those phones).
  const longPress = (fire) => {
    if (serverListReorderMode) return {};
    const cancel = () => {
      const lp = longPressRef.current;
      if (lp && !lp.fired) { clearTimeout(lp.timer); longPressRef.current = null; }
    };
    return {
      onPointerDown: (e) => {
        if (e.button > 0) return;
        if (!hubMode && e.pointerType !== "touch" && e.pointerType !== "pen") return;
        // Innermost long-press target wins (a voice member inside a channel row).
        if (e.nativeEvent?.svhLongPress) return;
        if (e.nativeEvent) e.nativeEvent.svhLongPress = true;
        const el = e.currentTarget;
        clearTimeout(longPressRef.current?.timer);
        const lp = { x: e.clientX, y: e.clientY, fired: false };
        lp.timer = setTimeout(() => { lp.fired = true; lp.firedAt = Date.now(); hapticImpactMedium(); fire(el); }, 450);
        longPressRef.current = lp;
      },
      onPointerMove: (e) => {
        const lp = longPressRef.current;
        if (lp && !lp.fired && Math.hypot(e.clientX - lp.x, e.clientY - lp.y) > 8) cancel();
      },
      onPointerUp: cancel,
      onPointerCancel: cancel,
      onClickCapture: (e) => {
        if (longPressRef.current?.fired) { e.preventDefault(); e.stopPropagation(); longPressRef.current = null; }
      },
    };
  };
  // A5 #14: touch long-press on a voice member opens the voice member menu (iOS fires no contextmenu).
  const voicePress = hubMode
    ? (m, channelId) => longPress((el) => {
      const r = el?.getBoundingClientRect?.();
      setVoiceMenu({
        user: m, channelId, isSelf: me?.id != null && String(m.id) === String(me.id),
        x: r ? r.left + Math.min(r.width / 2, 120) : 0, y: r ? r.bottom : 0,
      });
    })
    : null;
  // Rail tiles: a long press opens a menu with a full-window dim under the finger, so the
  // click the browser sends on release lands on that dim and closed the menu again. Swallow
  // that one release click (first click within 400 ms of lifting the finger).
  const swallowReleaseClick = () => {
    if (typeof document === "undefined") return;
    let upAt = 0;
    let timer = null;
    const done = () => {
      clearTimeout(timer);
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("pointerup", onUp, true);
    };
    function onUp() { upAt = Date.now(); clearTimeout(timer); timer = setTimeout(done, 400); }
    function onClick(e) {
      done();
      if (!upAt || Date.now() - upAt < 400) { e.preventDefault(); e.stopPropagation(); }
    }
    document.addEventListener("click", onClick, true);
    document.addEventListener("pointerup", onUp, true);
    timer = setTimeout(done, 5000);
  };
  const justLongPressed = () => {
    const lp = longPressRef.current;
    return Boolean(lp?.fired && Date.now() - (lp.firedAt || 0) < 1500);
  };
  const rectOf = (el) => {
    const r = el?.getBoundingClientRect?.();
    return r ? { x: r.left, y: r.top, width: r.width, height: r.height } : null;
  };
  // iPhone / iPad: the server row menu anchors to the row (mockup 24); a long-press already opened it.
  /** Pointer (or, from the keyboard, the focused row) for a right-click menu. */
  const menuPointOf = (e) => {
    const a = contextMenuAnchor(e);
    return { x: a.x, y: a.y, anchorRect: a.rect };
  };
  const openServerMenuTouch = (e, server) => {
    if (longPressRef.current?.fired) return;
    const el = e.currentTarget.querySelector(".server-list-item") || e.currentTarget;
    setServerMenu({ server, x: e.clientX, y: e.clientY, rect: rectOf(el) });
  };

  const canCreate = ownedCount < maxOwned;
  const permissionsReady = serverPermissionsLoaded(activeServer) || Boolean(activeServer?.isOwner);
  // Channel list waits for myPermissions so VIEW_CHANNEL filtering can land before paint.
  const channelListReady = serverPermissionsLoaded(activeServer);
  const canManageGuild = permissionsReady && serverHasPermission(activeServer, "MANAGE_GUILD");
  // Discover's "List my server" opens Community & Discovery for the open server; the
  // directory listing itself is owner/admin only (ServerDirectorySettings).
  const canListActiveServer =
    Boolean(activeServer?.id) && canManageGuild && Boolean(activeServer?.isOwner || serverHasPermission(activeServer, "ADMINISTRATOR"));
  // Rules screening (draft A): only members who joined while the switch was on, never
  // the owner / ADMINISTRATOR / MANAGE_GUILD (lib/rulesScreening.js mirrors the server gate).
  const needsRulesAccept = rulesLockedFor(activeServer);
  const rulesLocked = needsRulesAccept;
  const canManageChannels = permissionsReady && serverHasPermission(activeServer, "MANAGE_CHANNELS");

  const reorderServerDrop = async (targetServer) => {
    if (!dragServerId || !targetServer?.id || !Array.isArray(servers)) return;
    if (dragServerId === targetServer.id) {
      setDragServerId(null);
      setDragOverServerId(null);
      return;
    }
    const dragged = servers.find((s) => s.id === dragServerId);
    if (!dragged) {
      setDragServerId(null);
      setDragOverServerId(null);
      return;
    }
    const without = servers.filter((s) => s.id !== dragged.id);
    const targetIdx = without.findIndex((s) => s.id === targetServer.id);
    if (targetIdx < 0) {
      setDragServerId(null);
      setDragOverServerId(null);
      return;
    }
    without.splice(targetIdx, 0, dragged);
    const next = without.map((s, index) => ({ ...s, listPosition: index }));
    setDragServerId(null);
    setDragOverServerId(null);
    try {
      await onReorderServers?.(next);
    } catch (err) {
      toast(err?.message || t("Failed to reorder servers."), "error");
    }
  };

  const reorderChannelDrop = async (targetChannel) => {
    if (!canManageChannels || !dragChannelId || !targetChannel?.id) return;
    if (dragChannelId === targetChannel.id) {
      setDragChannelId(null);
      setDragOverChannelId(null);
      return;
    }
    const channels = activeServer?.channels || [];
    const dragged = channels.find((c) => c.id === dragChannelId);
    if (!dragged || dragged.type === "category") {
      setDragChannelId(null);
      setDragOverChannelId(null);
      return;
    }
    const parentId = dragged.parentId || null;
    if ((targetChannel.parentId || null) !== parentId) {
      toast(t("Move channels within the same category."), "warning");
      setDragChannelId(null);
      setDragOverChannelId(null);
      return;
    }
    const siblings = channels
      .filter((c) => c.type !== "category" && (c.parentId || null) === parentId)
      .sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
    const without = siblings.filter((c) => c.id !== dragged.id);
    const targetIdx = without.findIndex((c) => c.id === targetChannel.id);
    if (targetIdx < 0) {
      setDragChannelId(null);
      setDragOverChannelId(null);
      return;
    }
    without.splice(targetIdx, 0, dragged);
    setDragChannelId(null);
    setDragOverChannelId(null);
    try {
      await Promise.all(
        without.map((ch, index) =>
          ch.position === index ? Promise.resolve() : onUpdateChannel?.(ch.id, { position: index })
        )
      );
    } catch (err) {
      toast(err?.message || t("Failed to reorder channels."), "error");
    }
  };


  const canManageRoles = permissionsReady && serverHasPermission(activeServer, "MANAGE_ROLES");
  const canCreateInvite = permissionsReady && serverHasPermission(activeServer, "CREATE_INSTANT_INVITE");
  const canMoveMembers = permissionsReady && serverHasPermission(activeServer, "MOVE_MEMBERS");
  const canMuteMembers = permissionsReady && serverHasPermission(activeServer, "MUTE_MEMBERS");
  const canDeafenMembers = permissionsReady && serverHasPermission(activeServer, "DEAFEN_MEMBERS");
  // Voice member menu: the bits of the channel the member sits in (overwrites; audit DF-4).
  const sidebarChanPerms = useChannelPerms(null, activeServer?.id);
  const voiceMenuCan = (key, fallback) =>
    voiceMenu?.channelId && channelPermsKnown(sidebarChanPerms, voiceMenu.channelId)
      ? channelHasPermission(activeServer, voiceMenu.channelId, key, sidebarChanPerms)
      : fallback;
  const [channelAccess, setChannelAccess] = useState(null); // channel
  const [tempSettingsFor, setTempSettingsFor] = useState(null); // voice channel: "Geçici odalar" settings
  useEffect(() => {
    // TVR_EVENTS.creatorSettings { serverId, channelId }: other surfaces (channel settings, tests) open the same window.
    const onOpen = (e) => {
      const d = e?.detail || {};
      if (!activeServer || String(d.serverId) !== String(activeServer.id)) return;
      const ch = (activeServer.channels || []).find((c) => String(c.id) === String(d.channelId));
      if (ch && ch.type === "voice" && !isTempRoom(ch)) setTempSettingsFor(ch);
    };
    window.addEventListener(TVR_EVENTS.creatorSettings, onOpen);
    return () => window.removeEventListener(TVR_EVENTS.creatorSettings, onOpen);
  }, [activeServer]);
  const [voiceMenu, setVoiceMenu] = useState(null); // { user, channelId, x, y }
  const voiceStates = serverVoice?.voiceStatesByServer?.[activeServer?.id] || {};
  const voiceNow = Object.values(voiceStates).reduce(
    (n, st) => n + (Array.isArray(st?.members) ? st.members.length : 0),
    0
  );
  const participantStreams = serverVoice?.remoteStreams || null;
  const localVoiceStream = serverVoice?.localStream || null;
  const myVoiceUserId = serverVoice?.myUserId || null;
  // Phone / old-nav server list rows use the rail's rules (lib/deskRail.js).
  // A channel under a muted category counts as muted (lib/serverChannelMutes.js).
  const channelMutedOf = (ch) => isChannelEffectivelyMuted(ch?.id, ch?.parentId ?? null);
  const phoneTile = (server) => serverTileState(server, { channelUnread, isMuted: isServerMuted, mentionsOf: mentionsForServer, channelMuted: channelMutedOf });
  const categories = useMemo(
    () => (activeServer?.channels || []).filter((c) => c.type === "category").sort((a, b) => a.position - b.position),
    [activeServer?.channels]
  );
  const channelTree = useMemo(() => buildChannelTree(activeServer?.channels || []), [activeServer?.channels]);

  // Discord parity: while force-moved into a private voice channel you cannot
  // normally VIEW, show a temporary row. It vanishes again on leave.
  const ghostVoiceChannel = useMemo(() => {
    const channelId = serverVoice?.activeChannelId;
    const serverId = serverVoice?.activeServerId;
    if (!channelId || !serverId || !activeServer?.id) return null;
    if (String(serverId) !== String(activeServer.id)) return null;
    const visible = (activeServer.channels || []).some((c) => String(c.id) === String(channelId));
    if (visible) return null;
    return {
      id: channelId,
      name: serverVoice.channelName || t("Voice"),
      type: serverVoice.channelType || "voice",
      _ghostForced: true,
    };
  }, [
    activeServer?.channels,
    activeServer?.id,
    serverVoice?.activeChannelId,
    serverVoice?.activeServerId,
    serverVoice?.channelName,
    serverVoice?.channelType,
    t,
  ]);

  // UI audit #32: the iPhone server list has the same large title + search
  // as Sohbetler / Arkadaşlar; the query filters the list by name.
  const [serverQuery, setServerQuery] = useState("");
  const groupedServers = useMemo(() => {
    const folderMap = new Map(
      (serverFolders || []).map((f) => [String(f.id), { ...f, servers: [] }])
    );
    const unfiled = [];
    const q = foldTr(serverQuery.trim());
    for (const server of servers || []) {
      // Localized servers (draft C) are found by the original and the shown name.
      if (q && !foldTr(`${server?.name || ""} ${serverDisplayName(server)}`).includes(q)) continue;
      const fid = server.folderId ? String(server.folderId) : null;
      if (fid && folderMap.has(fid)) {
        folderMap.get(fid).servers.push(server);
      } else {
        unfiled.push(server);
      }
    }
    return {
      folders: [...folderMap.values()].sort((a, b) => (a.position ?? 0) - (b.position ?? 0)),
      unfiled,
    };
  }, [servers, serverFolders, serverQuery]);

  // Server rows: first-show stagger, a dragged server glides to its new place,
  // a joined / left server fades in / out (motion phase 3).
  const serverRowsRef = useRef(null);
  const serverMotionKeys = useMemo(() => [
    ...groupedServers.folders.flatMap((f) => (collapsedFolders[f.id] ? [] : f.servers.map((sv) => sv.id))),
    ...groupedServers.unfiled.map((sv) => sv.id),
  ], [groupedServers, collapsedFolders]);
  useListMotion(serverRowsRef, serverMotionKeys, { nested: ".server-list-row-wrap" });

  /* ── New desktop navigation (draft A): mentions, rail folders, rail drag, online count ── */
  // Re-render when a mention lands or clears (lib/serverMentions.js is a small store).
  useSyncExternalStore(subscribeServerMentions, serverMentionsVersion, serverMentionsVersion);
  const prevUnreadRef = useRef(null);
  useEffect(() => {
    // The open channel is read; a channel whose unread count went back to 0 was read elsewhere.
    syncServerMentions({ activeChannelId: activeChannel?.id ?? null, channelUnread, prevUnread: prevUnreadRef.current });
    prevUnreadRef.current = channelUnread;
  }, [activeChannel?.id, channelUnread]);
  const [railOpenFolders, setRailOpenFolders] = useState(() => readOpenFolders(railStorage()));
  const toggleRailFolderOpen = (folder) => {
    if (folder?.id == null) return;
    const next = toggleRailFolder(railOpenFolders, folder.id);
    setRailOpenFolders(next);
    writeOpenFolders(railStorage(), next);
  };
  const [railDragOver, setRailDragOver] = useState(null);
  const railItems = useMemo(() => (deskNav ? buildRailItems(servers, serverFolders) : []), [deskNav, servers, serverFolders]);
  const [deskMembers, setDeskMembers] = useState(null); // { serverId, members }
  const deskServerId = deskNav && deskColumn && activeServer?.id != null ? String(activeServer.id) : null;
  useEffect(() => {
    if (!deskServerId) return undefined;
    const hit = deskMembersCache.get(deskServerId);
    if (hit && Date.now() - hit.at < DESK_MEMBERS_TTL) {
      setDeskMembers({ serverId: deskServerId, members: hit.members });
      return undefined;
    }
    let alive = true;
    getServerMembers(deskServerId)
      .then((r) => {
        if (!Array.isArray(r?.members)) return;
        deskMembersCache.set(deskServerId, { at: Date.now(), members: r.members });
        if (alive) setDeskMembers({ serverId: deskServerId, members: r.members });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [deskServerId]);

  const serverListDraggable = !isMobile || serverListReorderMode;
  const channelListDraggable = canManageChannels && (!isMobile || channelReorderMode);
  const dragReorderTitle = t("Hold and drag to reorder");

  useEffect(() => {
    setMenuOpen(false);
    setChannelMenuId(null);
    setCollapsedCats({});
    setRulesPrompt(false);
    setRulesRead(false);
    setServerMenu(null);
    setCatMenu(null);
    setFolderMenu(null);
  }, [activeServer?.id]);

  // 2.12.0: Descall Apps cards ("Denetim kaydı", "Davet bağlantısı") open these sheets.
  useEffect(() => {
    const onOpen = (event) => {
      const kind = event?.detail?.kind;
      if (kind === "audit" || kind === "bans") setShowModeration(kind);
      else if (kind === "invite") setShowInvite(true);
      else if (kind === "public-page") setShowPublicPage(true);
    };
    window.addEventListener("descall:server-open", onOpen);
    return () => window.removeEventListener("descall:server-open", onOpen);
  }, []);

  // Desktop: every older way into server settings (menu, Apps cards, the public page desk,
  // a server that is not open yet) still sets its flag; here it becomes a desk page.
  useEffect(() => {
    if (hubMode || !activeServer) return;
    const kind = showSettings ? "settings" : showRoles ? "roles" : showCommunity ? "community" : showModeration || null;
    if (!kind) return;
    setShowSettings(false);
    setShowRoles(false);
    setShowCommunity(false);
    setShowModeration(null);
    const target = resolveSettingsPage(activeServer, kind, "desktop");
    if (target) setDeskPage(target);
  }, [hubMode, activeServer, showSettings, showRoles, showCommunity, showModeration]);

  useEffect(() => {
    setDeskPage(null);
  }, [activeServer?.id]);

  useEffect(() => {
    const onRulesRequired = () => {
      setRulesDismissedFor(null);
      setRulesPrompt(true);
    };
    const onRulesRead = (e) => setRulesRead(e?.detail?.serverId ?? true);
    window.addEventListener("descall:server-rules-required", onRulesRequired);
    window.addEventListener(RULES_READ_EVENT, onRulesRead);
    return () => {
      window.removeEventListener("descall:server-rules-required", onRulesRequired);
      window.removeEventListener(RULES_READ_EVENT, onRulesRead);
    };
  }, []);

  /** Header menu (server menu v2): the name and the arrow toggle it; the menu hangs under the header. */
  const closeServerMenu = () => {
    serverMenuClosedAt.current = Date.now();
    setMenuOpen(false);
    setServerMenuPoint(null);
  };
  const toggleServerMenu = () => {
    if (menuOpen) {
      closeServerMenu();
      return;
    }
    // The press that closed the menu (outside pointerdown) must not open it again.
    if (headerMenuHere && Date.now() - serverMenuClosedAt.current < 350) return;
    const r = serverHeaderRef.current?.getBoundingClientRect?.();
    setServerMenuRect(r ? { left: r.left, top: r.top, bottom: r.bottom, width: r.width } : null);
    setServerMenuPoint(null);
    setMenuOpen(true);
  };

  const handleToggleChannelMute = async (channelId, want) => {
    if (!channelId || !activeServer?.id) return;
    const next = typeof want === "boolean" ? want : !isChannelMuted(channelId);
    setChannelMenuId(null);
    try {
      await setChannelMutedAsync(channelId, activeServer.id, next);
      setMutedChannelTick((n) => n + 1);
    } catch (err) {
      toast(err?.message || t("Something went wrong."), "error");
    }
  };

  const handleCreateFolder = async () => {
    const name = await promptAction({
      title: t("Folder name"),
      confirmLabel: t("Create"),
      cancelLabel: t("Cancel"),
      placeholder: t("Folder name"),
    });
    if (!name?.trim()) return;
    try {
      const { folder } = await createServerFolder(name.trim());
      if (folder) {
        onServerFoldersChange?.([...(serverFolders || []), folder]);
        toast(t("Folder created"), "success");
      }
    } catch (err) {
      toast(err?.message || t("Something went wrong."), "error");
    }
  };

  const handleMoveServerToFolder = async (server, folderId) => {
    if (!server?.id) return;
    setServerMenu(null);
    try {
      if (onMoveServerToFolder) {
        await onMoveServerToFolder(server.id, folderId);
      } else {
        await setServerFolder(server.id, folderId);
      }
      toast(folderId ? t("Server moved to folder") : t("Server removed from folder"), "success");
    } catch (err) {
      toast(err?.message || t("Something went wrong."), "error");
    }
  };

  const handleDeleteFolder = async (folder) => {
    if (!folder?.id) return;
    setFolderMenu(null);
    const ok = await confirmAction({
      message: t("Delete folder \"{name}\"? Servers will stay unfiled.", { name: folder.name }),
      confirmLabel: t("Delete"),
      cancelLabel: t("Cancel"),
    });
    if (!ok) return;
    try {
      await deleteServerFolder(folder.id);
      onServerFoldersChange?.((serverFolders || []).filter((f) => f.id !== folder.id));
      toast(t("Folder deleted"), "success");
    } catch (err) {
      toast(err?.message || t("Something went wrong."), "error");
    }
  };

  const renderServerRow = (server) => (
    <li
      key={server.id}
      data-lm-key={server.id}
      className={`server-list-row-wrap${dragServerId === server.id ? " is-dragging" : ""}${
        dragOverServerId === server.id ? " is-drag-over" : ""
      }`}
      draggable={serverListDraggable}
      title={serverListDraggable ? dragReorderTitle : undefined}
      onDragStart={(e) => {
        if (!serverListDraggable) return;
        hapticImpactMedium();
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", server.id);
        setDragServerId(server.id);
      }}
      onDragOver={(e) => {
        if (!serverListDraggable) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        if (dragOverServerId !== server.id) setDragOverServerId(server.id);
      }}
      onDrop={(e) => {
        if (!serverListDraggable) return;
        e.preventDefault();
        reorderServerDrop(server);
      }}
      onDragEnd={() => {
        setDragServerId(null);
        setDragOverServerId(null);
      }}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setFolderMenu(null);
        if (hubMode) return openServerMenuTouch(e, server);
        if (justLongPressed()) return;
        setServerMenu({ server, ...menuPointOf(e) });
      }}
      {...longPress((el) => {
        setFolderMenu(null);
        setServerMenu({ server, rect: rectOf(el.querySelector(".server-list-item") || el) });
      })}
    >
      {(() => {
        // Discord (draft A): white pill + bold name = unread, red = mentions only (a muted
        // server keeps them), muted = dim name + bell-slash.
        const tile = phoneTile(server);
        return (
          <button
            type="button"
            className={`server-list-item${tile.unread ? " has-unread" : ""}${tile.muted ? " is-muted" : ""}`}
            onClick={() => {
              if (dragServerId) return;
              onSelectServer?.(server);
            }}
          >
            <ServerAvatar server={server} />
            <div className="server-list-copy">
              <span className="server-list-name">{serverDisplayName(server)}</span>
              <span className="server-list-sub">
                {t("{count} members", { count: server.memberCount || 1 })}
                {server.isOwner ? ` · ${t("Owner")}` : ""}
              </span>
              <span className="a11y-sr">
                {tile.muted ? `, ${t("Muted")}` : ""}
                {tile.mentions > 0 ? `, ${t("dnr.mentions", { n: tile.mentions })}` : tile.unread ? `, ${t("dnr.unread")}` : ""}
              </span>
            </div>
            <span className="server-list-badge-slot">
              {tile.muted ? <BellOff size={16} className="server-list-mute-ic" aria-hidden="true" /> : null}
              <MentionBadge count={tile.mentions} />
            </span>
          </button>
        );
      })()}
    </li>
  );

  /* ── Right-click menus (Dec 2026, Discord-style; lib/serverContextMenu.js) ── */
  const menuCtx = { t, toast, me, onServerUpdated };
  const serverOf = (id) => (servers || []).find((s) => String(s.id) === String(id)) || (activeServer && String(activeServer.id) === String(id) ? activeServer : null);
  const rulesReadServer = rulesRead === true ? activeServer : rulesRead ? serverOf(rulesRead) : null;

  // Invite / settings / create channel of a server that is not open: open it first,
  // then the dialog (those dialogs belong to the open server).
  const [pendingServerAction, setPendingServerAction] = useState(null); // { serverId, kind, at }
  const openServerDialog = (kind) => {
    if (kind === "invite") setShowInvite(true);
    else if (kind === "settings") setShowSettings(true);
    else if (kind === "createChannel") setChannelModal({ mode: "create", defaultType: "text" });
    else if (kind === "createCategory") setChannelModal({ mode: "create", defaultType: "category" });
    // "Kurallar": managers on desktop get Server Settings › Kurallar, everyone else the card.
    else if (kind === "rules") {
      if (!hubMode && canManageGuild && !rulesLockedFor(activeServer)) setDeskPage(resolveSettingsPage(activeServer, "rules", "desktop"));
      else openServerRulesFor(activeServer);
    }
  };
  const runServerDialog = (kind, server) => {
    if (!server?.id) return;
    if (activeServer?.id != null && String(activeServer.id) === String(server.id)) {
      openServerDialog(kind);
      return;
    }
    setPendingServerAction({ serverId: server.id, kind, at: Date.now() });
    onSelectServer?.(server);
  };
  useEffect(() => {
    const p = pendingServerAction;
    if (!p || activeServer?.id == null || String(activeServer.id) !== String(p.serverId)) return;
    setPendingServerAction(null);
    // A switch that took longer than this was not the menu's (or failed): drop it.
    if (Date.now() - p.at > 15000) return;
    openServerDialog(p.kind);
  }, [activeServer?.id, pendingServerAction]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleNewFolderFor = async (server) => {
    const name = await promptAction({
      title: t("srvmenu.folderName"),
      confirmLabel: t("srvmenu.create"),
      cancelLabel: t("srvmenu.cancel"),
      placeholder: t("srvmenu.folderName"),
    });
    if (!name?.trim()) return;
    try {
      const { folder } = await createServerFolder(name.trim());
      if (!folder) throw new Error(t("srvmenu.failed"));
      onServerFoldersChange?.([...(serverFolders || []), folder]);
      await handleMoveServerToFolder(server, folder.id);
    } catch (err) {
      toast(err?.message || t("srvmenu.failed"), "error");
    }
  };

  const serverRowMenuActions = {
    markRead: (server) => markServersRead([serverOf(server.id) || server], channelUnread, menuCtx),
    mute: (server, optionId) => muteServer(serverOf(server.id) || server, optionId, menuCtx),
    unmute: (server) => unmuteServer(serverOf(server.id) || server, menuCtx),
    level: (server, level) => setServerNotificationLevel(serverOf(server.id) || server, level, menuCtx),
    suppress: (server, key) => toggleServerSuppress(serverOf(server.id) || server, key, menuCtx),
    invite: (server) => runServerDialog("invite", server),
    settings: (server) => runServerDialog("settings", server),
    createChannel: (server) => runServerDialog("createChannel", server),
    createCategory: (server) => runServerDialog("createCategory", server),
    createEvent: (server) => openCreateServerEvent(server.id),
    rules: (server) => runServerDialog("rules", server),
    nickname: (server) => editServerNickname(serverOf(server.id) || server, menuCtx),
    moveToFolder: (server, folderId) => handleMoveServerToFolder(server, folderId),
    newFolder: (server) => handleNewFolderFor(server),
    copyId: (server) => copyServerId(server, menuCtx),
    leave: (server) => setConfirm({ mode: "leave", server }),
    delete: (server) => setConfirm({ mode: "delete", server }),
  };

  /** Right-click (or touch long-press) on a server row in the list. */
  const renderServerRowMenu = () => {
    if (!serverMenu?.server) return null;
    const server = serverOf(serverMenu.server.id) || serverMenu.server;
    return (
      <ServerRowContextMenu
        key={`srv-${server.id}-${serverMenu.x ?? "r"}-${serverMenu.y ?? ""}`}
        menu={{ ...serverMenu, server }}
        title={serverDisplayName(server)}
        avatar={<ServerIcon server={server} className="ctxm-head-icon" fallbackClassName="ctxm-head-icon-fallback" aria-hidden="true" />}
        folders={serverFolders}
        unread={unreadChannelsOf(server, channelUnread).reduce((n, id) => n + (Number(channelUnread[id]) || 0), 0)}
        onClose={() => setServerMenu(null)}
        on={serverRowMenuActions}
      />
    );
  };

  const folderServers = (folder) => (servers || []).filter((s) => s.folderId != null && String(s.folderId) === String(folder.id));
  const folderMenuActions = {
    toggle: (folder) =>
      deskNav
        ? toggleRailFolderOpen(folder)
        : setCollapsedFolders((prev) => ({ ...prev, [folder.id]: !prev[folder.id] })),
    markAllRead: (folder) => markServersRead(folderServers(folder), channelUnread, menuCtx),
    muteAll: async (folder) => {
      for (const s of folderServers(folder)) if (!getServerMute(s.id)) await muteServer(s, "forever", menuCtx, { quiet: true });
      toast(t("srvmenu.mutedDone"), "success");
    },
    unmuteAll: async (folder) => {
      for (const s of folderServers(folder)) if (getServerMute(s.id)) await unmuteServer(s, menuCtx, { quiet: true });
      toast(t("srvmenu.unmutedDone"), "success");
    },
    rename: async (folder) => {
      const name = await promptAction({
        title: t("srvmenu.renameFolder"),
        confirmLabel: t("srvmenu.save"),
        cancelLabel: t("srvmenu.cancel"),
        placeholder: folder.name,
        defaultValue: folder.name,
      });
      const next = name?.trim();
      if (!next || next === folder.name) return;
      try {
        const r = await updateServerFolder(folder.id, { name: next });
        const updated = r?.folder || { ...folder, name: next };
        onServerFoldersChange?.((serverFolders || []).map((f) => (String(f.id) === String(folder.id) ? { ...f, ...updated } : f)));
        toast(t("srvmenu.renamed"), "success");
      } catch (err) {
        toast(err?.message || t("srvmenu.failed"), "error");
      }
    },
    deleteFolder: (folder) => handleDeleteFolder(folder),
  };

  /** Right-click (or touch long-press) on a folder header. */
  const renderFolderMenu = () => {
    if (!folderMenu?.folder) return null;
    const folder = folderMenu.folder;
    const list = folderServers(folder);
    return (
      <FolderContextMenu
        key={`fold-${folder.id}-${folderMenu.x ?? "r"}-${folderMenu.y ?? ""}`}
        menu={folderMenu}
        collapsed={deskNav ? !railOpenFolders.has(String(folder.id)) : Boolean(collapsedFolders[folder.id])}
        count={list.length}
        anyUnread={list.some((s) => unreadChannelsOf(s, channelUnread).length > 0)}
        allMuted={list.length > 0 && list.every((s) => getServerMute(s.id))}
        onClose={() => setFolderMenu(null)}
        on={folderMenuActions}
      />
    );
  };

  const categoryMenuActions = {
    markRead: (node) => markServersRead([{ id: activeServer?.id, channels: node.children || [] }], channelUnread, menuCtx),
    toggle: (node) => setCollapsedCats((prev) => ({ ...prev, [node.id]: !prev[node.id] })),
    // Discord: a muted category hides its channels' white dots; mentions still count.
    muteCategory: (node) => handleToggleChannelMute(node.id, true),
    unmuteCategory: (node) => handleToggleChannelMute(node.id, false),
    createChannel: (node) => setChannelModal({ mode: "create", defaultType: "text", parentId: node.id }),
    access: (node) => setChannelAccess(node),
    edit: (node) => setChannelModal({ mode: "edit", channel: node }),
    deleteCategory: (node) => setChannelModal({ mode: "delete", channel: node }),
  };

  /** Right-click (or touch long-press) on a category row of the open server. */
  const renderCategoryMenu = () => {
    if (!catMenu?.node || !activeServer?.id) return null;
    const node = channelTree.find((n) => String(n.id) === String(catMenu.node.id)) || catMenu.node;
    return (
      <CategoryContextMenu
        key={`cat-${node.id}-${catMenu.x ?? "r"}-${catMenu.y ?? ""}`}
        menu={{ ...catMenu, node }}
        title={channelDisplayName(node)}
        caps={{ manageChannels: canManageChannels, manageRoles: canManageRoles }}
        collapsed={Boolean(collapsedCats[node.id])}
        unread={unreadChannelsOf({ channels: node.children || [] }, channelUnread).length}
        muted={isChannelMuted(node.id)}
        onClose={() => setCatMenu(null)}
        on={categoryMenuActions}
      />
    );
  };

  /**
   * Leave/delete confirmation, reachable from the in-server header menu and
   * from a right-click on a server row in the list view.
   */
  const renderLeaveDeleteConfirm = () => (
    <>
      <AnimatePresence>
        {confirm && confirm.mode === "leave" && confirm.server.isOwner ? (
          // O3: an owner leaving chooses: transfer first, or delete and leave.
          <OwnerLeaveSheet
            key="owner-leave"
            server={confirm.server}
            onCancel={() => setConfirm(null)}
            onTransferFirst={() => {
              const server = confirm.server;
              setConfirm(null);
              setTransfer({ server, leaveAfter: true });
            }}
            onDeleteAndLeave={() => setConfirm({ mode: "leave-delete", server: confirm.server })}
          />
        ) : confirm && (confirm.mode === "delete" || confirm.mode === "leave-delete" || confirm.server.isOwner) ? (
          <ConfirmNameDialog
            key="confirm-name"
            mode={confirm.mode === "leave-delete" ? "leave" : "delete"}
            serverName={confirm.server.name}
            onCancel={() => setConfirm(null)}
            serverId={confirm.server.id}
            onConfirm={async (confirmName, password) => {
              const server = confirm.server;
              const mode = confirm.mode === "leave-delete" ? "leave" : "delete";
              await runLeaveOrDelete(mode, server, confirmName, password);
              setConfirm(null);
              if (transfer?.server?.id === server.id) setTransfer(null);
              setShowSettings(false);
              setDeskPage(null);
            }}
          />
        ) : confirm ? (
          <ConfirmLeaveDialog
            key="confirm-leave"
            serverName={serverDisplayName(confirm.server)}
            onCancel={() => setConfirm(null)}
            onConfirm={async () => {
              // Close only once the server agreed: a failed leave stays in the dialog with
              // its error (it closed first and failed silently; Dec 2026 audit).
              const server = confirm.server;
              await onLeaveServer?.(server.id);
              setConfirm(null);
            }}
          />
        ) : null}
      </AnimatePresence>
      <AnimatePresence>
        {transfer ? (
          <OwnershipTransferModal
            key={`transfer-${transfer.server.id}`}
            server={transfer.server}
            leaveAfter={transfer.leaveAfter}
            onClose={() => setTransfer(null)}
            onTransferred={(info) => afterTransfer({ ...info, server: transfer.server })}
          />
        ) : null}
      </AnimatePresence>
    </>
  );

  /** After an ownership transfer (the dialog or the Server Settings page "Sahipliği devret"). */
  const afterTransfer = async ({ result, target, leaveAfter, server }) => {
    const newOwnerId = result?.ownerId || target?.userId;
    setTransfer(null);
    setShowSettings(false);
    setDeskPage(null);
    onServerUpdated?.({
      ...server,
      ...(result?.server || {}),
      ownerId: newOwnerId,
      isOwner: false,
    });
    if (leaveAfter) {
      try {
        await onLeaveServer?.(server.id);
      } catch (err) {
        toast(err?.message || t("Something went wrong."), "error");
      }
    }
  };

  const runLeaveOrDelete = async (mode, server, confirmName, password) => {
    if (mode === "delete") await onDeleteServer?.(server.id, confirmName, password);
    else await onLeaveServer?.(server.id, confirmName, password);
  };

  /** Action pages of the Server Settings desk: the same code their old menu rows ran. */
  const runDeskAction = (kind, _page, target) => {
    const server = target || activeServer;
    if (!server) return;
    if (kind === "expressions") {
      const sid = server.id;
      setDeskPage(null);
      requestOpenPanel(sid);
      // Nobody took it (a voice channel open): open the first text channel; its chat takes it.
      window.setTimeout(() => {
        if (!hasPendingOpen(sid)) return;
        const first = (server.channels || []).find((c) => isTextLikeChannel(c));
        if (first) onSelectChannel?.(first);
      }, 60);
    } else if (kind === "publicPage") {
      // The public page desk is its own window; its left menu brings Server Settings back.
      setDeskPage(null);
      setShowPublicPage(true);
    } else if (kind === "transfer") {
      setTransfer({ server, leaveAfter: false });
    } else if (kind === "delete") {
      setConfirm({ mode: "delete", server });
    }
  };

  const hubCallbacks = {
    onServerUpdated, onSelectServer, onSelectChannel, onCreateChannel, onUpdateChannel, onDeleteChannel, onRolesChanged,
    onLeaveServer, onDeleteServer, onCreateServer, onJoinServer, onServerFoldersChange,
    onMoveServerToFolder,
    onChannelMuteChanged: () => setMutedChannelTick((n) => n + 1),
    onStartDm, onStartCall, onSendDm,
  };
  const renderHubHost = () => (
    <HubHost
      mode={hubMode}
      servers={servers}
      activeServer={activeServer}
      serverFolders={serverFolders}
      channelUnread={channelUnread}
      onlineUsers={onlineUsers}
      me={me}
      friends={friends}
      ownedCount={ownedCount}
      maxOwned={maxOwned}
      serverVoice={serverVoice}
      voiceCount={voiceNow}
      b={{
        menuOpen, setMenuOpen, showSettings, setShowSettings, showRoles, setShowRoles, showInvite, setShowInvite,
        showCommunity, setShowCommunity, showModeration, setShowModeration, channelModal, setChannelModal,
        channelAccess, setChannelAccess, transfer, setTransfer, confirm, setConfirm, showCreate, setShowCreate,
        showJoin, setShowJoin, rulesPrompt, setRulesPrompt, needsRulesAccept, voiceMenu, setVoiceMenu,
        serverMenu, setServerMenu, folderMenu, setFolderMenu, canMoveMembers, canMuteMembers, canDeafenMembers,
      }}
      cb={hubCallbacks}
    />
  );

  const renderGlassServerChrome = ({ list = false } = {}) => (
    <>
      <GlassListHeader
        title={t("Servers")}
        inlineTitle={!list}
        search={list ? { value: serverQuery, onChange: (e) => setServerQuery(e.target.value), placeholder: t("Search servers") } : null}
        buttons={
          serverListReorderMode
            ? [{ id: "reorder-done", icon: Check, label: t("Done"), active: true, onClick: () => setServerListReorderMode(false) }]
            : []
        }
        plus={{
          label: t("Add"),
          menu: true,
          expanded: glassAddMenuOpen,
          onClick: () => setGlassAddMenuOpen((v) => !v),
        }}
      />
      <GlassToolbarMenu
        open={glassAddMenuOpen}
        onClose={() => setGlassAddMenuOpen(false)}
        items={[
          {
            id: "create",
            icon: Plus,
            label: canCreate ? t("Create server") : t("Own limit reached ({max})", { max: maxOwned }),
            disabled: !canCreate,
            onClick: () => canCreate && setShowCreate(true),
          },
          { id: "join", icon: LogIn, label: t("Join Server"), onClick: () => setShowJoin(true) },
          { id: "discover", icon: Compass, label: t("dir.discover.entry"), onClick: () => setShowDiscover(true) },
          { id: "folder", icon: FolderPlus, label: t("New folder"), onClick: handleCreateFolder },
          { id: "sep", sep: true },
          {
            id: "reorder",
            icon: GripVertical,
            label: t("Reorder servers"),
            active: serverListReorderMode,
            onClick: () => setServerListReorderMode((v) => !v),
          },
        ]}
      />
    </>
  );

  /** Channel list of the open server (old column and the desk column, draft A). */
  // desk = the new desktop navigation's column (draft A): same rows, own classes (desk-nav-server.css).
  const renderChannelListBody = (desk = false) => (
    <>
      {/* Descall+ 2.0: the owner's boost goal, a thin bar above the channels (live). */}
      {activeServer?.id ? <Suspense fallback={null}><BoostGoalBar serverId={activeServer.id} /></Suspense> : null}
      {/* Server events (draft A): fixed "Etkinlikler" row + the live event card. */}
      {SERVER_EVENTS_UI && activeServer?.id && channelListReady ? (
        <ServerEventsEntry serverId={activeServer.id} voiceStates={voiceStates} phone={Boolean(glassShell && isMobile)} desk={desk} />
      ) : null}
      {activeServer && !channelListReady ? (
        <ChannelListSkeleton count={8} label={t("Loading channels…")} />
      ) : null}
      {channelListReady ? channelTree.map((node) => {
        if (node.type === "category") {
          const closed = Boolean(collapsedCats[node.id]);
          const catMuted = isChannelMuted(node.id);
          return (
            <div key={node.id} className={`${desk ? "dnav-cat" : "server-channel-cat"}${catMuted ? " is-muted" : ""}`}>
              <div
                className={desk ? "dnav-sec-row" : "server-channel-cat-row"}
                onContextMenu={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (justLongPressed()) return;
                  setChannelMenuId(null);
                  setCatMenu({ node, ...menuPointOf(e) });
                }}
                {...(hubMode ? {} : longPress((el) => {
                  setChannelMenuId(null);
                  setCatMenu({ node, rect: rectOf(el) });
                }))}
              >
                <button
                  type="button"
                  className={desk ? "dnav-sec" : "server-channel-cat-btn"}
                  aria-expanded={!closed}
                  onClick={() =>
                    setCollapsedCats((prev) => ({ ...prev, [node.id]: !prev[node.id] }))
                  }
                >
                  {closed ? <ChevronRight size={12} /> : <ChevronDown size={12} />}
                  <span lang={userTextLang(channelDisplayName(node))}>{channelDisplayName(node)}</span>
                  {catMuted ? <span className="a11y-sr">{`, ${t("snf.categoryMutedA11y")}`}</span> : null}
                </button>
                {canManageChannels || canManageRoles ? (
                  <div className={desk ? "dnav-sec-actions" : "server-channel-cat-actions"}>
                    {canManageChannels && (
                      <button
                        type="button"
                        className={desk ? "dnav-mini-btn" : "icon-btn server-channel-mini-btn"}
                        title={t("Create channel")} aria-label={t("Create channel")}
                        onClick={() =>
                          setChannelModal({ mode: "create", defaultType: "text", parentId: node.id })
                        }
                      >
                        <Plus size={14} />
                      </button>
                    )}
                    {canManageRoles && (
                      <button
                        type="button"
                        className={desk ? "dnav-mini-btn" : "icon-btn server-channel-mini-btn"}
                        title={t("Channel access")} aria-label={t("Channel access")}
                        onClick={() => setChannelAccess(node)}
                      >
                        <Lock size={14} />
                      </button>
                    )}
                    {canManageChannels && (
                      <>
                        <button
                          type="button"
                          className={desk ? "dnav-mini-btn" : "icon-btn server-channel-mini-btn"}
                          title={t("Edit category")} aria-label={t("Edit category")}
                          onClick={() => setChannelModal({ mode: "edit", channel: node })}
                        >
                          <Settings2 size={14} />
                        </button>
                        <button
                          type="button"
                          className={desk ? "dnav-mini-btn" : "icon-btn server-channel-mini-btn"}
                          title={t("Delete category")} aria-label={t("Delete category")}
                          onClick={() => setChannelModal({ mode: "delete", channel: node })}
                        >
                          <Trash2 size={14} />
                        </button>
                      </>
                    )}
                  </div>
                ) : null}
                {/* Muted category (Discord): bell-slash at the row's end, past the tools. */}
                {catMuted ? <BellOff size={13} className={desk ? "dnav-sec-mut" : "server-channel-cat-mut"} aria-hidden="true" /> : null}
              </div>
              {!closed &&
                node.children.map((ch) => (
                  <ChannelRow
                    key={ch.id}
                    channel={ch}
                    active={activeChannel?.id === ch.id}
                    desk={desk}
                    mentions={ch.type === "text" || ch.type === "announcement" ? mentionsForChannel(ch.id) : 0}
                    canManage={canManageChannels}
                    menuOpen={channelMenuId === ch.id}
                    voiceState={voiceStates[ch.id]}
                    joinedHere={serverVoice?.activeChannelId === ch.id}
                    participantStreams={participantStreams}
                    localStream={localVoiceStream}
                    myUserId={myVoiceUserId}
                    muted={ch.type === "text" || ch.type === "announcement" ? isChannelEffectivelyMuted(ch.id, node.id) : false}
                    // Discord: a channel muted only through its category is quiet, without its own bell.
                    mutedByCategory={(ch.type === "text" || ch.type === "announcement") && !isChannelMuted(ch.id) && isChannelMuted(node.id)}
                    unread={ch.type === "text" || ch.type === "announcement" ? channelUnread[ch.id] || 0 : 0}
                    serverId={activeServer?.id || null}
                    muteTick={mutedChannelTick}
                    canManageRoles={canManageRoles}
                    serverId={activeServer?.id || null}
                    serverName={activeServer ? serverDisplayName(activeServer) : ""}
                    canInvite={canCreateInvite}
                    onInvite={() => setShowInvite(true)}
                    voiceMuted={(ch.type === "voice" || ch.type === "stage") && isChannelMuted(ch.id)}
                    phoneSheet={hubMode === "phone"}
                    voiceChannels={(activeServer?.channels || []).filter((c) => c.type === "voice" || c.type === "stage")}
                    serverVoice={serverVoice}
                    draggable={channelListDraggable}
                    dragHandleOnly={Boolean(isMobile && channelReorderMode)}
                    dragReorderTitle={dragReorderTitle}
                    dragging={dragChannelId === ch.id}
                    dragOver={dragOverChannelId === ch.id}
                    onDragStartChannel={() => setDragChannelId(ch.id)}
                    onDragOverChannel={() => setDragOverChannelId(ch.id)}
                    onDragEndChannel={() => {
                      setDragChannelId(null);
                      setDragOverChannelId(null);
                    }}
                    onDropChannel={() => reorderChannelDrop(ch)}
                    onToggleMute={() => handleToggleChannelMute(ch.id)}
                    onOpenAccess={() => {
                      setChannelMenuId(null);
                      setChannelAccess(ch);
                    }}
                    onOpenMenu={() => setChannelMenuId((id) => (id === ch.id ? null : ch.id))}
                    onOpenMenuAt={() => {
                      setCatMenu(null);
                      setChannelMenuId(ch.id);
                    }}
                    onCloseMenu={() => setChannelMenuId(null)}
                    onSelect={() => {
                      onSelectChannel?.(ch);
                      if (isMobile) onMobileClose?.();
                    }}
                    onEdit={() => {
                      setChannelMenuId(null);
                      setChannelModal({ mode: "edit", channel: ch });
                    }}
                    onTempSettings={canManageChannels ? () => {
                      setChannelMenuId(null);
                      setTempSettingsFor(ch);
                    } : null}
                    onDelete={() => {
                      setChannelMenuId(null);
                      setChannelModal({ mode: "delete", channel: ch });
                    }}
                    voicePress={voicePress}
            rowPress={hubMode ? longPress : null}
            rulesLocked={rulesLocked}
            onVoiceUserMenu={(user, channelId, event, isSelf) => {
                      event?.preventDefault?.();
                      event?.stopPropagation?.();
                      setVoiceMenu({
                        user,
                        channelId,
                        isSelf: Boolean(isSelf),
                        ...contextMenuPoint(event),
                      });
                    }}
                  />
                ))}
            </div>
          );
        }
        return (
          <ChannelRow
            key={node.id}
            channel={node}
            active={activeChannel?.id === node.id}
            desk={desk}
            mentions={node.type === "text" || node.type === "announcement" ? mentionsForChannel(node.id) : 0}
            canManage={canManageChannels}
            menuOpen={channelMenuId === node.id}
            draggable={channelListDraggable}
            dragHandleOnly={Boolean(isMobile && channelReorderMode)}
            dragReorderTitle={dragReorderTitle}
            dragging={dragChannelId === node.id}
            dragOver={dragOverChannelId === node.id}
            onDragStartChannel={() => setDragChannelId(node.id)}
            onDragOverChannel={() => setDragOverChannelId(node.id)}
            onDragEndChannel={() => {
              setDragChannelId(null);
              setDragOverChannelId(null);
            }}
            onDropChannel={() => reorderChannelDrop(node)}
            voiceState={voiceStates[node.id]}
            joinedHere={serverVoice?.activeChannelId === node.id}
            participantStreams={participantStreams}
            localStream={localVoiceStream}
            myUserId={myVoiceUserId}
            muted={node.type === "text" || node.type === "announcement" ? isChannelMuted(node.id) : false}
            unread={node.type === "text" || node.type === "announcement" ? channelUnread[node.id] || 0 : 0}
            serverId={activeServer?.id || null}
            muteTick={mutedChannelTick}
            canManageRoles={canManageRoles}
            serverId={activeServer?.id || null}
            serverName={activeServer ? serverDisplayName(activeServer) : ""}
            canInvite={canCreateInvite}
            onInvite={() => setShowInvite(true)}
            voiceMuted={(node.type === "voice" || node.type === "stage") && isChannelMuted(node.id)}
            phoneSheet={hubMode === "phone"}
            voiceChannels={(activeServer?.channels || []).filter((c) => c.type === "voice" || c.type === "stage")}
            serverVoice={serverVoice}
            onToggleMute={() => handleToggleChannelMute(node.id)}
            onOpenAccess={() => {
              setChannelMenuId(null);
              setChannelAccess(node);
            }}
            onOpenMenu={() => setChannelMenuId((id) => (id === node.id ? null : node.id))}
            onOpenMenuAt={() => {
              setCatMenu(null);
              setChannelMenuId(node.id);
            }}
            onCloseMenu={() => setChannelMenuId(null)}
            onSelect={() => {
              onSelectChannel?.(node);
              if (isMobile) onMobileClose?.();
            }}
            onEdit={() => {
              setChannelMenuId(null);
              setChannelModal({ mode: "edit", channel: node });
            }}
            onTempSettings={canManageChannels ? () => {
              setChannelMenuId(null);
              setTempSettingsFor(node);
            } : null}
            onDelete={() => {
              setChannelMenuId(null);
              setChannelModal({ mode: "delete", channel: node });
            }}
            voicePress={voicePress}
            rowPress={hubMode ? longPress : null}
            rulesLocked={rulesLocked}
            onVoiceUserMenu={(user, channelId, event, isSelf) => {
              event?.preventDefault?.();
              event?.stopPropagation?.();
              setVoiceMenu({
                user,
                channelId,
                isSelf: Boolean(isSelf),
                ...contextMenuPoint(event),
              });
            }}
          />
        );
      }) : null}
      {channelListReady && ghostVoiceChannel ? (
        <div className="server-channel-ghost-wrap" key={`ghost-${ghostVoiceChannel.id}`}>
          <p className="server-channel-ghost-label">{t("Connected (private channel)")}</p>
          <ChannelRow
            channel={ghostVoiceChannel}
            desk={desk}
            active={false}
            canManage={false}
            menuOpen={false}
            voiceState={voiceStates[ghostVoiceChannel.id]}
            joinedHere
            participantStreams={participantStreams}
            localStream={localVoiceStream}
            myUserId={myVoiceUserId}
            muted={false}
            unread={0}
            muteTick={mutedChannelTick}
            canManageRoles={false}
            voiceChannels={(activeServer?.channels || []).filter(
              (c) => c.type === "voice" || c.type === "stage"
            )}
            serverVoice={serverVoice}
            draggable={false}
            onSelect={() => {}}
            voicePress={voicePress}
            rowPress={hubMode ? longPress : null}
            rulesLocked={rulesLocked}
            onVoiceUserMenu={(user, channelId, event, isSelf) => {
              event?.preventDefault?.();
              event?.stopPropagation?.();
              setVoiceMenu({
                user,
                channelId,
                isSelf: Boolean(isSelf),
                ...contextMenuPoint(event),
              });
            }}
          />
        </div>
      ) : null}
      {channelListReady && channelTree.length === 0 && !ghostVoiceChannel && (
        <p className={desk ? "dnav-hint" : "server-empty-hint"}>{t("No channels yet.")}</p>
      )}
      {channelListReady && !activeChannel && !serverVoice?.activeChannelId ? (
        <p className={desk ? "dnav-hint is-step" : "server-step-hint"}>
          <span className="server-step-hint-ic" aria-hidden="true"><Info size={14} weight="bold" /></span>
          <span>{t("Open a text channel to chat, or join a voice channel to hang out.")}</span>
        </p>
      ) : null}
    </>
  );

  /** "Geçici odalar" settings (desktop window / phone page), also in the iPhone hub. */
  const renderTempSettings = () => (
    <>
      {tempSettingsFor && activeServer ? (
        <Suspense fallback={null}>
          <TempCreatorSettings
            server={activeServer}
            channel={(activeServer.channels || []).find((c) => String(c.id) === String(tempSettingsFor.id)) || tempSettingsFor}
            phone={Boolean(isMobile)}
            onClose={() => setTempSettingsFor(null)}
            renderPane={(tab, pane) => {
              // One window: a tab swaps this pane, the window stays (lib/channelSettingsTabs.js).
              const ch = pane.channel;
              if (tab === "overview") {
                return (
                  <ChannelFormModal
                    embedded
                    mode="edit"
                    channel={ch}
                    categories={categories}
                    serverId={activeServer?.id || null}
                    onClose={pane.close}
                    onSubmit={async (payload) => {
                      await onUpdateChannel?.(ch.id, payload);
                      pane.close();
                    }}
                  />
                );
              }
              if (tab === "perms") {
                return <ChannelPermissionsModal embedded server={activeServer} channel={ch} guardRef={pane.guardRef} onClose={pane.close} />;
              }
              if (tab === "delete") {
                return (
                  <ChannelDeletePane
                    channel={ch}
                    onCancel={pane.back}
                    onClose={pane.close}
                    onConfirm={async () => {
                      await onDeleteChannel?.(ch.id);
                      pane.close();
                    }}
                  />
                );
              }
              return null;
            }}
          />
        </Suspense>
      ) : null}
    </>
  );

  /** Modals, menus and cards of the open server (desktop / iPad modal flavour). */
  const renderOpenServerOverlays = () => (
    <>
      <AnimatePresence>
        {channelModal?.mode === "create" && (
          <ChannelFormModal
            mode="create"
            defaultType={channelModal.defaultType || "text"}
            parentId={channelModal.parentId || null}
            categories={categories}
            onClose={() => setChannelModal(null)}
            onSubmit={async (payload) => {
              await onCreateChannel?.(payload);
              setChannelModal(null);
            }}
          />
        )}
        {channelModal?.mode === "edit" && channelModal.channel && (
          <ChannelFormModal
            mode="edit"
            channel={channelModal.channel}
            categories={categories}
            serverId={activeServer?.id || null}
            onClose={() => setChannelModal(null)}
            onSubmit={async (payload) => {
              await onUpdateChannel?.(channelModal.channel.id, payload);
              setChannelModal(null);
            }}
          />
        )}
        {channelModal?.mode === "delete" && channelModal.channel && (
          <ConfirmDeleteChannelDialog
            channel={channelModal.channel}
            onCancel={() => setChannelModal(null)}
            onConfirm={async () => {
              await onDeleteChannel?.(channelModal.channel.id);
              setChannelModal(null);
            }}
          />
        )}
        {showInvite && (
          <ServerInviteModal
            server={activeServer}
            onClose={() => setShowInvite(false)}
            onServerUpdated={(updated) => onServerUpdated?.(updated)}
          />
        )}
        {showPublicPage && activeServer && (
          <Suspense fallback={null}>
            <PublicPageDesk
              server={activeServer}
              mode="window"
              onClose={() => setShowPublicPage(false)}
              navItems={publicPageNav(t, activeServer)}
              onNavigate={(key) => {
                setShowPublicPage(false);
                if (key === "overview") setShowSettings(true);
                else if (key === "roles") setShowRoles(true);
                else if (key === "invites") setShowInvite(true);
                else if (key === "bans" || key === "audit") setShowModeration(key);
                else if (key === "rules") setDeskPage(resolveSettingsPage(activeServer, "rules", "desktop"));
                else if (key === "community") setShowCommunity(true);
              }}
            />
          </Suspense>
        )}
        {deskPage && activeServer ? (
          <ServerSettingsDesk
            key={`desk-${activeServer.id}`}
            server={activeServer}
            page={deskPage}
            onPage={setDeskPage}
            stacked={Boolean(transfer || confirm)}
            onClose={() => setDeskPage(null)}
            onServerUpdated={(updated) => onServerUpdated?.(updated)}
            onRolesChanged={(roles) => onRolesChanged?.(roles)}
            onAction={runDeskAction}
            onTransferred={afterTransfer}
            onDeleteServer={async (server, confirmName, password) => {
              await runLeaveOrDelete("delete", server, confirmName, password);
              setShowSettings(false);
              setDeskPage(null);
            }}
          />
        ) : null}
        {needsRulesAccept && (rulesPrompt || rulesDismissedFor !== activeServer?.id) && (
          <RulesCard
            key={`rsc-${activeServer?.id}`}
            server={activeServer}
            view="gate"
            onClose={() => {
              // "Şimdilik sadece oku": read on, the composer shows the lock bar.
              setRulesPrompt(false);
              setRulesDismissedFor(activeServer?.id || null);
            }}
            onAccepted={(updated) => {
              setRulesPrompt(false);
              onServerUpdated?.(updated);
            }}
            onRulesChanged={(fields) => onServerUpdated?.({ ...activeServer, ...fields })}
          />
        )}
        {channelAccess && (
          <ChannelPermissionsModal
            server={activeServer}
            channel={channelAccess}
            onClose={() => setChannelAccess(null)}
          />
        )}
      </AnimatePresence>

      {voiceMenu && (
        <VoiceMemberContextMenu
          menu={voiceMenu}
          canMove={voiceMenuCan("MOVE_MEMBERS", canMoveMembers)}
          canMute={voiceMenuCan("MUTE_MEMBERS", canMuteMembers)}
          canDeafen={voiceMenuCan("DEAFEN_MEMBERS", canDeafenMembers)}
          voiceChannels={(activeServer?.channels || []).filter((c) => c.type === "voice" || c.type === "stage")}
          serverId={activeServer?.id}
          serverVoice={serverVoice}
          voiceVolume={participantVolumePercent(
            serverVoice?.participantVolumes?.[String(voiceMenu.user?.id)],
            voiceMenu.user?.id
          )}
          onVoiceVolume={(value) => serverVoice?.setParticipantVolume?.(voiceMenu.user?.id, value / 100)}
          onToggleVoiceMute={() => serverVoice?.toggleParticipantMute?.(voiceMenu.user?.id)}
          showScreenVolume={Boolean(voiceMenu.user?.isScreenSharing || voiceMenu.user?.screenStream)}
          screenVolume={serverVoice?.screenVolumes?.[String(voiceMenu.user?.id)] ?? 100}
          onScreenVolume={(value) => serverVoice?.setScreenShareVolume?.(voiceMenu.user?.id, value)}
          onViewProfile={() => {
            const user = voiceMenu.user;
            if (!user?.id) return;
            window.dispatchEvent(new CustomEvent("descall:open-profile", { detail: { user } }));
            setVoiceMenu(null);
          }}
          onCopyId={() => {
            const id = voiceMenu.user?.id;
            if (id == null) return;
            copyText(String(id)).then((ok) => (ok ? toast(t("Copied"), "success") : toast(t("Could not copy to clipboard"), "error")));
            setVoiceMenu(null);
          }}
          onClose={() => setVoiceMenu(null)}
        />
      )}
      {/* Rules for reading (server menu "Kurallar", iPhone hub row): every member, any time. */}
      {rulesReadServer && !rulesLockedFor(rulesReadServer) && (
        <RulesCard server={rulesReadServer} mode={hubMode === "phone" ? "sheet" : "card"} view="read" onClose={() => setRulesRead(false)} />
      )}
    </>
  );

  /** Create / join / discover (the server list's "+" and the rail's "+" / Keşfet). */
  const renderListModals = () => (
    <AnimatePresence>
      {!hubMode && showCreate && (
        <CreateServerModal
          canCreate={canCreate}
          maxOwned={maxOwned}
          onClose={() => setShowCreate(false)}
          onCreate={async (payload) => {
            await onCreateServer?.(payload);
            setShowCreate(false);
          }}
        />
      )}
      {!hubMode && showJoin && (
        <JoinServerModal
          onClose={() => setShowJoin(false)}
          onJoined={(server) => {
            onJoinServer?.(server);
            setShowJoin(false);
          }}
        />
      )}
      {showDiscover && (
        <Suspense key="discover" fallback={null}>
          <DirectoryDiscoverModal
            myServers={servers}
            onListServer={
              canListActiveServer
                ? () => {
                    setShowDiscover(false);
                    setShowCommunity(true);
                  }
                : undefined
            }
            onClose={() => setShowDiscover(false)}
            onJoined={(server) => {
              onJoinServer?.(server);
              setShowDiscover(false);
            }}
          />
        </Suspense>
      )}
    </AnimatePresence>
  );

  /* ── New desktop navigation (draft A): the server rail and the open server's column ── */
  const railTileOpts = { channelUnread, isMuted: isServerMuted, mentionsOf: mentionsForServer, channelMuted: channelMutedOf };
  const railDrop = async (target) => {
    const draggedId = dragServerId;
    setDragServerId(null);
    setRailDragOver(null);
    if (!draggedId) return;
    const plan = railDropPlan(servers, draggedId, target);
    try {
      if (plan.folderId !== undefined) {
        if (onMoveServerToFolder) await onMoveServerToFolder(draggedId, plan.folderId);
        else await setServerFolder(draggedId, plan.folderId);
      }
      if (plan.order) await onReorderServers?.(plan.order);
    } catch (err) {
      toast(err?.message || t("Failed to reorder servers."), "error");
    }
  };
  const renderDeskRail = () => (
    <DeskServerRail
      t={t}
      rail={deskRail || {}}
      items={railItems}
      activeServerId={activeServer?.id ?? null}
      stateOf={(server) => serverTileState(server, railTileOpts)}
      folderStateOf={(list) => folderTileState(list, railTileOpts)}
      openFolders={railOpenFolders}
      onToggleFolder={toggleRailFolderOpen}
      onSelectServer={(server) => onSelectServer?.(server)}
      onServerContextMenu={(e, server) => {
        e.preventDefault();
        e.stopPropagation();
        setFolderMenu(null);
        if (hubMode) {
          if (longPressRef.current?.fired) return;
          setServerMenu({ server, x: e.clientX, y: e.clientY, rect: rectOf(e.currentTarget.querySelector(".dnav-tile") || e.currentTarget) });
          return;
        }
        if (justLongPressed()) return;
        setServerMenu({ server, ...menuPointOf(e) });
      }}
      serverPress={(server) =>
        longPress((el) => {
          swallowReleaseClick();
          setFolderMenu(null);
          setServerMenu({ server, rect: rectOf(el.querySelector(".dnav-tile") || el) });
        })
      }
      onFolderContextMenu={(e, folder) => {
        e.preventDefault();
        e.stopPropagation();
        setServerMenu(null);
        if (longPressRef.current?.fired && (hubMode || justLongPressed())) return;
        setFolderMenu({ folder, ...menuPointOf(e), rect: hubMode ? rectOf(e.currentTarget) : null });
      }}
      folderPress={(folder) =>
        longPress((el) => {
          swallowReleaseClick();
          setServerMenu(null);
          setFolderMenu({ folder, rect: rectOf(el.querySelector(".dnav-tile") || el) });
        })
      }
      draggable={!isMobile && !hubMode}
      dragKey={dragServerId ? `s:${dragServerId}` : null}
      dragOverKey={railDragOver}
      onDragStartServer={(server) => {
        hapticImpactMedium();
        setDragServerId(server.id);
      }}
      onDragOverKey={setRailDragOver}
      onDropOn={railDrop}
      onDragEnd={() => {
        setDragServerId(null);
        setRailDragOver(null);
      }}
      canCreate={canCreate}
      maxOwned={maxOwned}
      onCreate={() => {
        if (canCreate) setShowCreate(true);
        else toast(t("Own limit reached ({max})", { max: maxOwned }), "warning");
      }}
      onJoin={() => setShowJoin(true)}
      onNewFolder={handleCreateFolder}
      onDiscover={() => setShowDiscover(true)}
    />
  );

  const renderDeskColumn = () => {
    const server = activeServer;
    const name = serverDisplayName(server);
    const members = deskMembers && deskMembers.serverId === String(server.id) ? deskMembers.members : null;
    const online = onlineMemberCount(members, onlineUsers, me?.id);
    const tint = serverColor(server, server?.name || "");
    return (
      <aside className="sidebar-secondary servers-sidebar dnav-server" data-testid="dnav-server" aria-label={name}>
        <div className="sidebar-inner dnav-sv">
          <div className="dnav-banner" aria-hidden="true" style={{ "--dnav-tint": tint }}>
            {server.bannerUrl ? (
              <img className="dnav-banner-img" src={server.bannerUrl} alt="" draggable={false} decoding="async" />
            ) : server.iconUrl ? (
              <img className="dnav-banner-img is-icon" src={server.iconUrl} alt="" draggable={false} decoding="async" />
            ) : (
              <span className="dnav-banner-art" />
            )}
          </div>
          <div
            ref={serverHeaderRef}
            className={`dnav-sv-head${menuOpen ? " is-menu-open" : ""}`}
            onContextMenu={(e) => {
              e.preventDefault();
              setServerMenuPoint(menuPointOf(e));
              setServerMenuRect(null);
              setMenuOpen(true);
            }}
          >
            <div
              className="dnav-sv-title"
              role="button"
              tabIndex={0}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label={menuOpen ? t("smv2.menuClose") : t("smv2.menuOpen")}
              data-testid="smv2-title"
              onClick={() => toggleServerMenu()}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown") {
                  e.preventDefault();
                  toggleServerMenu();
                }
              }}
            >
              <h2 className="dnav-sv-name" lang={userTextLang(name)}>{name}</h2>
              {serverNameLocale(server) ? (
                <L10nMarker locale={serverNameLocale(server)} sourceLocale={server.l10n?.sourceLocale} className="sl10n-server-chip" />
              ) : null}
            </div>
            <button
              type="button"
              ref={serverMenuBtnRef}
              className="dnav-ibtn"
              title={t("Server menu")}
              aria-label={menuOpen ? t("smv2.menuClose") : t("Server menu")}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              data-testid="smv2-toggle"
              onClick={toggleServerMenu}
            >
              {menuOpen ? <X size={18} /> : <ChevronDown size={18} />}
            </button>
          </div>
          <div className="dnav-sv-chips">
            {online != null ? (
              <span className="dnav-sv-chip" data-testid="dnav-online">
                <i aria-hidden="true" />
                {t("dnr.online", { n: online })}
              </span>
            ) : null}
            {voiceNow > 0 ? (
              <span className="dnav-sv-chip" data-testid="dnav-invoice">
                <Volume2 size={13} aria-hidden="true" />
                {t("dnr.inVoice", { n: voiceNow })}
              </span>
            ) : null}
            {/* Descall+ 2.0: the level chip, only when the server has a level; a tap opens its boost page. */}
            <Suspense fallback={null}>
              <ServerLevelChip serverId={server.id} />
            </Suspense>
          </div>
          {menuOpen ? (
            <ServerHeaderMenu
              platform={hubMode ? "hub" : "desktop"}
              key={`hdr-${server.id}-${serverMenuPoint ? `${serverMenuPoint.x},${serverMenuPoint.y}` : "h"}`}
              server={server}
              anchorRect={serverMenuRect}
              point={serverMenuPoint}
              folders={serverFolders}
              unread={unreadChannelsOf(server, channelUnread).reduce((n, id) => n + (Number(channelUnread[id]) || 0), 0)}
              onClose={closeServerMenu}
              on={serverRowMenuActions}
            />
          ) : null}
          <div className="sidebar-content server-channels-scroll dnav-chl" data-testid="dnav-channels">
            {renderChannelListBody(true)}
          </div>
        </div>
      </aside>
    );
  };

  if (deskNav) {
    return (
      <MotionConfig reducedMotion="user">
        {renderDeskRail()}
        {deskColumn && activeServer ? renderDeskColumn() : null}
        {hubMode ? null : renderServerRowMenu()}
        {hubMode ? null : renderFolderMenu()}
        {hubMode ? null : renderLeaveDeleteConfirm()}
        {activeServer ? renderCategoryMenu() : null}
        {hubMode ? renderHubHost() : activeServer ? renderOpenServerOverlays() : null}
        {renderTempSettings()}
        {renderListModals()}
      </MotionConfig>
    );
  }

  if (activeServer) {
    const glassServerOpen = Boolean(glassShell && isMobile);
    // reducedMotion "user": menus, sheets and modals of the server UI skip their slide / scale
    // when the system asks for less motion (opacity fades stay).
    return (
      <MotionConfig reducedMotion="user">
      <aside className={`sidebar-secondary servers-sidebar${glassServerOpen ? " g-server-open" : ""}`}>
        <div className="sidebar-inner">
          {glassServerOpen ? renderGlassServerChrome() : null}
          <GlassWrap when={glassServerOpen} className="sidebar-content g-server-split">
            {glassServerOpen ? (
              <nav className="g-server-rail" aria-label={t("Servers")}>
                {servers.map((server) => {
                  // Same rules as the desktop rail (draft A): white pill = unread, red = mentions.
                  const railOn = String(server.id) === String(activeServer.id);
                  const railSt = phoneTile(server);
                  return (
                  <button
                    key={server.id}
                    type="button"
                    className={`g-server-rail-btn${railOn ? " on" : railSt.unread ? " is-dot" : ""}`}
                    aria-label={[serverDisplayName(server), railSt.mentions > 0 ? t("dnr.mentions", { n: railSt.mentions }) : !railOn && railSt.unread ? t("dnr.unread") : ""].filter(Boolean).join(", ")}
                    aria-current={String(server.id) === String(activeServer.id) ? "page" : undefined}
                    onClick={() => onSelectServer?.(server)}
                    onContextMenu={(e) => {
                      if (!hubMode) return;
                      e.preventDefault();
                      e.stopPropagation();
                      setFolderMenu(null);
                      openServerMenuTouch(e, server);
                    }}
                    {...longPress((el) => {
                      setFolderMenu(null);
                      setServerMenu({ server, rect: rectOf(el) });
                    })}
                  >
                    <ServerAvatar server={server} />
                    {railSt.mentions > 0 ? <BumpBadge className="g-server-rail-bdg" value={badgeText(railSt.mentions)} /> : null}
                  </button>
                  );
                })}
                <button
                  type="button"
                  className="g-server-rail-add"
                  aria-label={canCreate ? t("Create server") : t("Own limit reached ({max})", { max: maxOwned })}
                  disabled={!canCreate}
                  onClick={() => canCreate && setShowCreate(true)}
                >
                  <Plus size={20} />
                </button>
              </nav>
            ) : null}
            <GlassWrap when={glassServerOpen} className="g-server-pane g-glass">
          <div
            ref={serverHeaderRef}
            className={`server-shell-header${headerMenuHere && menuOpen ? " is-menu-open" : ""}`}
            onContextMenu={(e) => {
              e.preventDefault();
              setServerMenuPoint(menuPointOf(e));
              setServerMenuRect(null);
              setMenuOpen(true);
            }}
          >
            <button
              type="button"
              className="icon-btn server-back-btn"
              title={t("Back to servers")} aria-label={t("Back to servers")}
              onClick={() => onBackToList?.()}
            >
              <ChevronLeft size={20} />
            </button>
            <div
              className="server-shell-title-wrap smv2-title-wrap"
              role="button"
              tabIndex={0}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label={menuOpen ? t("smv2.menuClose") : t("smv2.menuOpen")}
              data-testid="smv2-title"
              onClick={(e) => {
                if (e.target.closest?.(".plus2-level-chip, button, a")) return;
                toggleServerMenu();
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown") {
                  e.preventDefault();
                  toggleServerMenu();
                }
              }}
            >
              <h2 className="sidebar-title server-shell-title">
                {serverDisplayName(activeServer)}
                {serverNameLocale(activeServer) ? <L10nMarker locale={serverNameLocale(activeServer)} sourceLocale={activeServer.l10n?.sourceLocale} className="sl10n-server-chip" /> : null}
              </h2>
              <span className="server-shell-meta">
                {t("{count} members", { count: activeServer.memberCount || 1 })}
                {activeServer.isOwner ? ` · ${t("Owner")}` : ""}
                {/* Descall+ 2.0: level chip; a tap opens the server's boost page. */}
                <Suspense fallback={null}><ServerLevelChip serverId={activeServer.id} /></Suspense>
              </span>
            </div>
            {hubMode === "phone" ? (
            <div className="sidebar-actions is-phone-tools">
              {channelReorderMode ? (
                <button
                  type="button"
                  className="icon-btn active"
                  title={t("Done")} aria-label={t("Done")}
                  onClick={() => setChannelReorderMode(false)}
                >
                  <Check size={18} />
                </button>
              ) : (
                <button
                  type="button"
                  ref={serverMenuBtnRef}
                  className="icon-btn g-server-menu-btn"
                  title={t("Server menu")} aria-label={t("Server menu")}
                  aria-haspopup="menu"
                  aria-expanded={phoneToolsOpen}
                  onClick={() => setPhoneToolsOpen((v) => !v)}
                >
                  <MoreHorizontal size={18} />
                </button>
              )}
              <GlassActionMenu
                open={phoneToolsOpen}
                anchorRef={serverMenuBtnRef}
                onClose={() => setPhoneToolsOpen(false)}
                ariaLabel={t("Server menu")}
                sections={[
                  canManageChannels
                    ? [
                        { id: "create", label: t("Create channel"), icon: Plus, onSelect: () => { setPhoneToolsOpen(false); setMenuOpen(false); setChannelModal({ mode: "create", defaultType: "text" }); } },
                        { id: "reorder", label: t("Reorder channels"), icon: GripVertical, onSelect: () => { setPhoneToolsOpen(false); setChannelReorderMode(true); } },
                      ]
                    : [],
                  [{ id: "server", label: t("Server menu"), icon: Settings, onSelect: () => { setPhoneToolsOpen(false); setMenuOpen(true); } }],
                ].filter((group) => group.length)}
              />
            </div>
            ) : (
            <div className="sidebar-actions">
              {canManageChannels && isMobile ? (
                <button
                  type="button"
                  className={`icon-btn${channelReorderMode ? " active" : ""}`}
                  title={t("Reorder channels")} aria-label={t("Reorder channels")}
                  aria-pressed={channelReorderMode}
                  onClick={() => setChannelReorderMode((v) => !v)}
                >
                  <GripVertical size={18} />
                </button>
              ) : null}
              <button
                type="button"
                ref={serverMenuBtnRef}
                className="icon-btn g-server-menu-btn"
                title={t("Server menu")} aria-label={menuOpen ? t("smv2.menuClose") : t("Server menu")}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                data-testid="smv2-toggle"
                onClick={toggleServerMenu}
              >
                {glassShell ? <ChevronRight size={18} /> : menuOpen && headerMenuHere ? <X size={18} /> : <ChevronDown size={18} />}
              </button>
            </div>
            )}
          </div>

          {headerMenuHere && menuOpen ? (
            <ServerHeaderMenu
              platform={hubMode ? "hub" : "desktop"}
              key={`hdr-${activeServer.id}-${serverMenuPoint ? `${serverMenuPoint.x},${serverMenuPoint.y}` : "h"}`}
              server={activeServer}
              anchorRect={serverMenuRect}
              point={serverMenuPoint}
              folders={serverFolders}
              unread={unreadChannelsOf(activeServer, channelUnread).reduce((n, id) => n + (Number(channelUnread[id]) || 0), 0)}
              onClose={closeServerMenu}
              on={serverRowMenuActions}
            />
          ) : null}

          <div className="sidebar-content server-channels-scroll">
            {renderChannelListBody(false)}
          </div>
            </GlassWrap>
          </GlassWrap>
        </div>

        {hubMode ? null : renderLeaveDeleteConfirm()}
        {renderCategoryMenu()}

        {hubMode ? renderHubHost() : renderOpenServerOverlays()}
        {renderTempSettings()}

      </aside>
      </MotionConfig>
    );
  }

  return (
    <MotionConfig reducedMotion="user">
    <aside className="sidebar-secondary servers-sidebar">
      <div className="sidebar-inner">
        {glassShell ? (
          renderGlassServerChrome({ list: true })
        ) : (
          <>
          <div className="sidebar-header">
            <h2 className="sidebar-title">{t("Servers")}</h2>
            {/* UI audit #139: with no servers the empty state carries Create / Join itself. */}
            {serversLoaded && servers.length > 0 ? (
            <div className="sidebar-actions">
              <button
                type="button"
                className="icon-btn"
                title={t("dir.discover.entry")} aria-label={t("dir.discover.entry")}
                onClick={() => setShowDiscover(true)}
              >
                <Compass size={18} />
              </button>
              <button
                type="button"
                className="icon-btn"
                title={t("Join Server")} aria-label={t("Join Server")}
                onClick={() => setShowJoin(true)}
              >
                <LogIn size={18} />
              </button>
              <button
                type="button"
                className={`icon-btn${serverListReorderMode ? " active" : ""}`}
                title={isMobile ? t("Reorder servers") : dragReorderTitle} aria-label={isMobile ? t("Reorder servers") : dragReorderTitle}
                aria-pressed={serverListReorderMode}
                onClick={() => setServerListReorderMode((v) => !v)}
              >
                <GripVertical size={18} />
              </button>
              <button
                type="button"
                className="icon-btn"
                title={t("New folder")} aria-label={t("New folder")}
                onClick={handleCreateFolder}
              >
                <FolderPlus size={18} />
              </button>
              <button
                type="button"
                className="icon-btn"
                title={canCreate ? t("Create server") : t("Own limit reached ({max})", { max: maxOwned })} aria-label={canCreate ? t("Create server") : t("Own limit reached ({max})", { max: maxOwned })}
                disabled={!canCreate}
                onClick={() => canCreate && setShowCreate(true)}
              >
                <Plus size={18} />
              </button>
            </div>
            ) : null}
          </div>

          </>
        )}

        {/* UI audit #60/#92/#139: no "0 / 10" or drag hint while loading, after a
            failed load, or with nothing to reorder. */}
        {!serversLoaded || servers.length === 0 ? null : (
        <div className="server-owned-banner">
          {t("Owned {owned} / {max}", { owned: ownedCount, max: maxOwned })}
          {!isMobile ? (
            <span className="server-dnd-hint" title={dragReorderTitle}>
              {dragReorderTitle}
            </span>
          ) : null}
        </div>
        )}

        <div className="sidebar-content">
          <PullToRefresh enabled={isMobile && !serverListReorderMode} onRefresh={() => onRefresh?.()}>
          {!serversLoaded ? (
            <ServerListSkeleton count={6} label={t("Loading servers")} />
          ) : servers.length === 0 && loadError ? (
            <EmptyState
              className="is-compact server-list-state is-error"
              illustration="none"
              icon={Server}
              title={t("uah.servers.errorTitle")}
              body={t("uah.servers.errorBody")}
              primary={{ label: t("Try again"), icon: RefreshCw, action: () => onRefresh?.() }}
            />
          ) : servers.length === 0 ? (
            <>
            <EmptyState
              className="is-compact server-list-state"
              illustration="none"
              icon={Server}
              title={t("No servers yet")}
              body={t("uah.servers.emptyBody")}
              primary={canCreate ? { label: t("Create server"), icon: Plus, action: () => setShowCreate(true) } : undefined}
              secondary={{ label: t("Join Server"), icon: LogIn, action: () => setShowJoin(true) }}
            />
            {/* Item 8: brand-new users with no server get one non-blocking nudge to Discover. */}
            <DirectorySuggestCard onDiscover={() => setShowDiscover(true)} />
            </>
          ) : (
            <div className="server-list-grouped" ref={serverRowsRef}>
              {groupedServers.folders.map((folder) => {
                const closed = Boolean(collapsedFolders[folder.id]);
                return (
                  <section key={folder.id} className="server-folder-section">
                    <div
                      className={`server-folder-head${dragOverServerId === `folder:${folder.id}` ? " is-drag-over" : ""}`}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setServerMenu(null);
                        if (longPressRef.current?.fired && (hubMode || justLongPressed())) return;
                        setFolderMenu({ folder, ...menuPointOf(e), rect: hubMode ? rectOf(e.currentTarget) : null });
                      }}
                      {...longPress((el) => {
                        setServerMenu(null);
                        setFolderMenu({ folder, rect: rectOf(el) });
                      })}
                      onDragOver={(e) => {
                        if (!serverListDraggable) return;
                        e.preventDefault();
                        setDragOverServerId(`folder:${folder.id}`);
                      }}
                      onDrop={(e) => {
                        if (!serverListDraggable || !dragServerId) return;
                        e.preventDefault();
                        const dragged = servers.find((s) => s.id === dragServerId);
                        if (dragged) handleMoveServerToFolder(dragged, folder.id);
                        setDragServerId(null);
                        setDragOverServerId(null);
                      }}
                    >
                      <button
                        type="button"
                        className="server-folder-toggle"
                        onClick={() =>
                          setCollapsedFolders((prev) => ({ ...prev, [folder.id]: !prev[folder.id] }))
                        }
                      >
                        {closed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
                        <Folder size={14} />
                        <span lang={userTextLang(folder.name)}>{folder.name}</span>
                        <span className="server-folder-count">{folder.servers.length}</span>
                      </button>
                      <button
                        type="button"
                        className="icon-btn sm"
                        title={t("Delete folder")} aria-label={t("Delete folder")}
                        onClick={() => handleDeleteFolder(folder)}
                      >
                        <Trash2 size={12} />
                      </button>
                    </div>
                    {!closed ? (
                      <ul className="server-list server-list-in-folder">
                        {folder.servers.map((server) => renderServerRow(server))}
                      </ul>
                    ) : null}
                  </section>
                );
              })}
              {groupedServers.unfiled.length > 0 ? (
                <section className="server-folder-section">
                  {groupedServers.folders.length > 0 ? (
                    <div className="server-folder-head server-folder-head-unfiled">
                      <span>{t("Unfiled")}</span>
                    </div>
                  ) : null}
                  <ul className="server-list">
                    {groupedServers.unfiled.map((server) => renderServerRow(server))}
                  </ul>
                </section>
              ) : null}
            </div>
          )}
          </PullToRefresh>
        </div>
      </div>

      {hubMode ? null : renderServerRowMenu()}
      {hubMode ? null : renderFolderMenu()}
      {hubMode ? null : renderLeaveDeleteConfirm()}

      {hubMode ? renderHubHost() : null}
      {renderListModals()}
    </aside>
    </MotionConfig>
  );
}

function GlassWrap({ when, className, children }) {
  if (!when) return children;
  return <div className={className}>{children}</div>;
}


function ServerAvatar({ server }) {
  return <ServerIcon server={server} />;
}

/** Red mention count (Discord: red = mentions only). Read by the row's own a11y text. */
function MentionBadge({ count }) {
  const n = Number(count) || 0;
  if (n <= 0) return null;
  return <BumpBadge className="server-unread-badge is-mention" value={badgeText(n)} />;
}

function resolveMemberVoiceStream(member, { joinedHere, myUserId, localStream, participantStreams }) {
  if (!joinedHere || !member?.id) return null;
  const mid = String(member.id);
  if (myUserId != null && String(myUserId) === mid) return localStream || null;
  if (participantStreams?.get) {
    if (participantStreams.has(member.id)) return participantStreams.get(member.id);
    if (participantStreams.has(mid)) return participantStreams.get(mid);
    for (const [key, value] of participantStreams.entries()) {
      if (String(key) === mid) return value;
    }
  }
  return member.stream || null;
}

/* Faces shown on a voice channel row before "+N" (draft C). */
const VOICE_STACK_MAX = 4;

function ServerVoiceUserRow({ member, stream = null, size = 24, onContextMenu, pressProps = null, isStage = false, desk = false, inCall = false, isSelf = false, ownerId = null }) {
  const t = useT();
  const [rowEl, setRowEl] = useState(null);
  const name = resolveDisplayName(member) || member?.username || "User";
  const memberMuted = Boolean(member?.muted || member?.serverMuted);
  const memberDeafened = Boolean(member?.serverDeafened || member?.deafened);
  const speakingRaw = useSpeaking(stream, {
    muted: memberMuted,
    observeEl: rowEl,
  });
  // Hold the off-edge so VAD flapping can't blink the ring.
  const heldSpeaking = useHeldSpeaking(speakingRaw && !memberMuted);
  const speaking = memberMuted ? false : heldSpeaking;
  const isPrioritySpeaker = Boolean(speaking && member?.canPrioritySpeaker);
  // Came in through a voice link in the last 10 minutes (this device saw the event).
  const isLinkNewcomer = useVoiceLinkNewcomer(member?.id);
  const newBadge = isLinkNewcomer ? <span className="vlk-new">{t("vlk.roomNew")}</span> : null;
  // Draft A "Kutucuk rozeti": bars at the row end (glass tip with ping / path on hover);
  // they replace the old quality tooltip on the row.
  const netBars = <NetRowBars userId={member?.id} self={isSelf} inCall={inCall} seatNet={member?.net} name={name} />;
  // Temporary room: a gold crown after the owner's name (draft A).
  const roomOwner = ownerId != null && tvrSameId(member?.id, ownerId);
  if (desk) {
    // New desktop navigation (draft A): 28 px row, 22 px face with a steady green ring while
    // speaking, the name, state icons, a red "CANLI" while sharing the screen.
    return (
      <li
        ref={setRowEl}
        className={`dnav-vu${memberMuted ? " is-muted" : ""}${memberDeafened ? " is-deafened" : ""}${speaking ? " is-speaking" : ""}${onContextMenu ? " has-more" : ""}`}
        title={member?.username || name}
        onContextMenu={onContextMenu}
        onClick={(e) => {
          if (e.detail >= 2) onContextMenu?.(e);
        }}
        {...(pressProps || {})}
      >
        <span className="dnav-vu-av">
          <Avatar name={name} size={size} user={member} animate="speaking" isSpeaking={speaking} className="dnav-vu-avatar" />
        </span>
        <span className="dnav-vu-nm">{name}</span>
        {roomOwner ? <OwnerCrown size={13} label={t("tvr.list.owner")} /> : null}
        {newBadge}
        {isStage && member?.stageRole === "speaker" ? <span className="dnav-tag">{t("Speaker")}</span> : null}
        {isStage && member?.requestedToSpeak ? <span className="dnav-tag">{t("Requested")}</span> : null}
        {isPrioritySpeaker ? <span className="dnav-tag" title={t("Priority speaker")}>{t("Priority")}</span> : null}
        {member?.cameraOn ? <Video size={13} className="dnav-vu-ic" aria-label={t("svoice.cameraOn")} /> : null}
        {memberDeafened ? (
          <HeadphoneOff size={13} className="dnav-vu-ic is-off" aria-label={t("Deafened")} />
        ) : memberMuted ? (
          <MicOff size={13} className="dnav-vu-ic is-off" aria-label={t("Muted")} />
        ) : null}
        {member?.isScreenSharing ? (
          <span className="dnav-live" role="img" title={t("svoice.sharingScreen")} aria-label={t("svoice.sharingScreen")}>
            {t("Live")}
          </span>
        ) : null}
        {netBars}
        {onContextMenu ? (
          <button
            type="button"
            className="dnav-vu-more"
            title={t("More options")}
            aria-label={`${t("More options")}: ${name}`}
            onClick={(e) => {
              e.stopPropagation();
              onContextMenu(e);
            }}
          >
            <MoreHorizontal size={14} />
          </button>
        ) : null}
      </li>
    );
  }
  return (
    <li
      ref={setRowEl}
      className={`server-voice-user${memberMuted ? " is-muted" : ""}${memberDeafened ? " is-deafened" : ""}${speaking ? " is-speaking" : ""}${isPrioritySpeaker ? " is-priority-speaker" : ""}`}
      title={member?.username || name}
      onContextMenu={onContextMenu}
      onClick={(e) => {
        if (e.detail >= 2) onContextMenu?.(e);
      }}
      {...(pressProps || {})}
    >
      <div className="server-voice-user-avatar-shell" aria-hidden={!speaking}>
        <div className={`server-voice-speak-ring${speaking ? " is-active" : ""}`} />
        <Avatar
          name={name}
          size={size}
          user={member}
          animate="speaking"
          isSpeaking={speaking}
          className="server-voice-user-avatar"
        />
      </div>
      <span className="server-voice-user-name">{name}</span>
      {roomOwner ? <OwnerCrown size={13} label={t("tvr.list.owner")} /> : null}
      {newBadge}
      {/* Everyone in a plain voice channel is a "speaker" on the server; the label means
          something only on a stage (owner report: "Konuşmacı" next to every voice user). */}
      {isStage && member?.stageRole === "speaker" ? (
        <span className="server-stage-speaker-badge">{t("Speaker")}</span>
      ) : null}
      {isStage && member?.requestedToSpeak ? (
        <span className="server-stage-request-badge">{t("Requested")}</span>
      ) : null}
      {isPrioritySpeaker ? (
        <span className="server-priority-speaker-badge" title={t("Priority speaker")}>
          {t("Priority")}
        </span>
      ) : null}
      {/* Draft C (Dec 2026, owner pick): states are round dots (camera, server or self
          mute / deafen) and a live pill. The speaker is shown by the steady ring on the
          avatar ("Taslak 1"), which replaced the looping three-bar wave. */}
      {member?.cameraOn || memberDeafened || memberMuted || member?.isScreenSharing ? (
        <span className="server-voice-dots">
          {member?.cameraOn ? (
            <span className="server-voice-dot">
              <Video size={11} className="server-voice-user-cam" aria-label={t("svoice.cameraOn")} />
            </span>
          ) : null}
          {memberDeafened ? (
            <span className="server-voice-dot is-off">
              <HeadphoneOff size={11} className="server-voice-user-deafen" aria-label={t("Deafened")} />
            </span>
          ) : null}
          {memberMuted && !memberDeafened ? (
            <span className="server-voice-dot is-off">
              <MicOff size={11} className="server-voice-user-mic" aria-label={t("Muted")} />
            </span>
          ) : null}
          {member?.isScreenSharing ? (
            <span className="server-voice-user-live" role="img" title={t("svoice.sharingScreen")} aria-label={t("svoice.sharingScreen")}>
              {t("Live")}
            </span>
          ) : null}
        </span>
      ) : null}
      {netBars}
      {onContextMenu ? (
        <button
          type="button"
          className="icon-btn server-voice-user-more"
          title={t("More options")} aria-label={`${t("More options")}: ${name}`}
          onClick={(e) => {
            e.stopPropagation();
            onContextMenu(e);
          }}
        >
          <MoreHorizontal size={12} />
        </button>
      ) : null}
    </li>
  );
}

function ChannelRow({
  channel,
  active,
  canManage,
  menuOpen,
  voiceState = null,
  serverVoice = null,
  joinedHere = false,
  participantStreams = null,
  localStream = null,
  myUserId = null,
  muted = false,
  unread = 0,
  muteTick = 0,
  canManageRoles = false,
  draggable = false,
  dragHandleOnly = false,
  dragReorderTitle = "",
  dragging = false,
  dragOver = false,
  onDragStartChannel,
  onDragOverChannel,
  onDragEndChannel,
  onDropChannel,
  onToggleMute,
  onOpenAccess,
  onOpenMenu,
  onOpenMenuAt,
  onCloseMenu,
  onSelect,
  onEdit,
  onDelete,
  onVoiceUserMenu,
  voicePress = null,
  rowPress = null,
  rulesLocked = false,
  desk = false,
  mentions = 0,
  mutedByCategory = false,
  // Doğrudan ses linki (voice-link draft A): voice rows get their own menu.
  serverId = null,
  serverName = "",
  canInvite = false,
  onInvite,
  voiceMuted = false,
  phoneSheet = false,
  onTempSettings = null,
}) {
  const t = useT();
  const menuBtnRef = useRef(null);
  // "Okunmadı olarak işaretle" (draft A): a marked channel stays bold even while open.
  const unreadMark = useUnreadMark(serverId ? unreadMarkKey("channel", channel.id) : null);
  // Rules screening: a voice / stage row is locked until the member accepts; a tap shows
  // a small hint with "Kuralları aç" instead of joining (the server refuses it anyway).
  const [rulesHint, setRulesHint] = useState(false);
  const menuRef = useRef(null);
  const [menuPos, setMenuPos] = useState({ top: 0, left: 0, ready: false });
  // Set when the menu was opened by right-clicking the row itself.
  const [cursorPoint, setCursorPoint] = useState(null);
  const isVoiceLike = channel.type === "voice" || channel.type === "stage";
  // The voice channel menu is a lazy chunk: fetched at idle while a voice row is on screen;
  // a menu opened before it is in re-measures when the items arrive.
  const voiceMenuLoaded = useVoiceMenuLoaded(Boolean(menuOpen && isVoiceLike));
  useEffect(() => (isVoiceLike && !voiceMenuLoaded ? idlePreload(preloadVoiceChannelMenu) : undefined), [isVoiceLike, voiceMenuLoaded]);
  const Icon =
    channel.type === "stage"
      ? Radio
      : channel.type === "voice"
        ? Volume2
        : channel.type === "announcement"
          ? Megaphone
          : Hash;
  const voiceMembers = isVoiceLike ? voiceState?.members || [] : [];
  const [voiceListExpanded, setVoiceListExpanded] = useState(false);
  const voiceList = visibleVoiceMembers(voiceMembers, { expanded: voiceListExpanded, pinId: myUserId });
  // Temporary voice rooms (draft A): "Oda oluştur" rows and the rooms hanging under them.
  const tvrCreator = isTempCreator(channel);
  const tvrRoom = isTempRoom(channel);
  const tvr = tvrRoom ? roomState(channel, voiceMembers) : null;
  const tvrClose = tvrRoom ? closingState(channel, voiceMembers) : "none";
  const tvrFold = tvrRoom && foldsFull(channel, voiceMembers);
  const tvrOwnerId = tvrRoom ? channel.temp.ownerId : null;
  const [, setTvrTick] = useState(0);
  useEffect(() => {
    if (tvrClose !== "empty") return undefined;
    const since = Date.parse(channel.temp?.emptySince || "");
    if (!Number.isFinite(since)) return undefined; // no close time yet: the next update brings it
    const wait = since + (EMPTY_MS[channel.tvrEmptyMode] ?? 0) - FADE_MS - Date.now();
    const id = window.setTimeout(() => setTvrTick((n) => n + 1), Math.max(50, Math.min(wait, 2 ** 31 - 1)));
    return () => window.clearTimeout(id);
  }, [tvrClose, channel.temp?.emptySince, channel.tvrEmptyMode]);
  const tvrClass = tvrRoom
    ? ` tvr-room${channel.tvrNested ? " is-nested" : ""}${channel.tvrLast ? " is-last" : ""}${tvrClose !== "none" ? ` is-tvr-${tvrClose}` : ""}`
    : tvrCreator ? " tvr-creator" : "";
  const tvrName = tvrClose === "closing" ? <s>{channelDisplayName(channel)}</s> : channelDisplayName(channel);
  const tvrEnd = tvrRoom ? (
    tvrClose !== "none" ? (
      <span className="tvr-tag is-mut">{t("tvr.list.emptyChip")}</span>
    ) : (
      <>
        {tvr.locked ? <span className="tvr-lock" title={t("tvr.list.locked")}><Lock size={14} aria-hidden="true" /><span className="a11y-sr">{t("tvr.list.locked")}</span></span> : null}
        {tvr.count > 0 || tvr.limit > 0 ? <RoomCount count={tvr.count} limit={tvr.limit} /> : null}
      </>
    )
  ) : tvrCreator && channel.tvrRooms > 0 ? (
    <span className="tvr-tag is-mut">{t("tvr.list.rooms", { n: channel.tvrRooms })}</span>
  ) : null;
  const tvrFoldRow = tvrFold ? (
    <div className="tvr-fold" role="group" aria-label={t("tvr.list.fullLocked")}>
      <span className="tvr-stack" aria-hidden="true">
        {voiceMembers.slice(0, 4).map((m) => (
          <Avatar key={m.id} name={resolveDisplayName(m) || m?.username || "User"} size={22} user={m} className="tvr-stack-av" />
        ))}
      </span>
      <span className="tvr-dim">{t("tvr.list.fullLocked")}</span>
    </div>
  ) : null;
  const canMute = channel.type === "text" || channel.type === "announcement";
  const canAccess = Boolean(canManageRoles);
  // The kebab button keeps its old rule; voice rows always have a right-click / long-press menu.
  const showKebab = canManage || canAccess || canMute;
  const showMenu = showKebab || (isVoiceLike && Boolean(onOpenMenu || onOpenMenuAt));
  const joinVoiceFromMenu = () => {
    onCloseMenu?.();
    if (rulesLocked) {
      requestRulesCard({ reason: "voice" });
      return;
    }
    // "Oda oluştur": nobody sits there. Open (or reuse) the caller's own room and join that;
    // joining the creator itself was refused by the server (TEMP_CREATOR) after the room opened.
    if (tvrCreator) {
      if (serverId) requestTempRoomOpen(serverId, channel);
      return;
    }
    onSelect?.();
    if (serverId && serverVoice?.join) Promise.resolve(serverVoice.join(serverId, channel)).catch(() => {});
  };
  void muteTick;
  const unreadCount = Number(unread) || 0;
  const rowDraggable = Boolean(draggable) && !dragHandleOnly;
  const startChannelDrag = (e) => {
    if (!draggable) return;
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", channel.id);
    onDragStartChannel?.();
  };

  useEffect(() => {
    if (!menuOpen) {
      setCursorPoint(null);
      setMenuPos((prev) => (prev.ready ? { ...prev, ready: false } : prev));
    }
  }, [menuOpen]);

  useLayoutEffect(() => {
    if (!menuOpen) return;
    const pad = 8;
    const el = menuRef.current;
    const width = el?.offsetWidth || 180;
    const height = el?.offsetHeight || 160;

    // Right-click: open at the pointer like a native context menu, flipping
    // when it would run past the viewport edge.
    if (cursorPoint) {
      const p = placeContextMenu({
        x: cursorPoint.x,
        y: cursorPoint.y,
        anchorRect: cursorPoint.rect || null,
        width,
        height,
        viewportWidth: window.innerWidth,
        viewportHeight: window.innerHeight,
        margin: pad,
      });
      setMenuPos({ top: p.top, left: p.left, maxHeight: p.maxHeight, ready: true });
      return;
    }

    // Kebab button: hang under the button.
    const btn = menuBtnRef.current;
    if (!btn) return;
    const rect = btn.getBoundingClientRect();
    let top = rect.bottom + 4;
    if (top + height > window.innerHeight - pad) top = rect.top - height - 4;
    setMenuPos({
      top: Math.max(pad, top),
      left: Math.max(pad, Math.min(rect.right - width, window.innerWidth - width - pad)),
      ready: true,
    });
  }, [menuOpen, cursorPoint, voiceMenuLoaded]);

  useEffect(() => {
    if (!menuOpen) return undefined;
    const onDoc = (e) => {
      if (menuBtnRef.current?.contains(e.target)) return;
      if (menuRef.current?.contains(e.target)) return;
      if (e.target?.closest?.(".vlk-sub, .vlk-sheet-scrim")) return;
      onCloseMenu?.();
    };
    document.addEventListener("mousedown", onDoc);
    document.addEventListener("touchstart", onDoc, { passive: true });
    return () => {
      document.removeEventListener("mousedown", onDoc);
      document.removeEventListener("touchstart", onDoc, { passive: true });
    };
  }, [menuOpen, onCloseMenu]);
  const voiceSheet = menuOpen && isVoiceLike && phoneSheet;
  const menuPortal = voiceSheet ? (
    <VoiceChannelSheet
      serverId={serverId}
      serverName={serverName}
      channel={channel}
      inVoice={voiceMembers.length}
      muted={voiceMuted}
      canInvite={canInvite}
      onJoin={joinVoiceFromMenu}
      onInvite={() => {
        onCloseMenu?.();
        onInvite?.();
      }}
      onToggleMute={onToggleMute}
      onClose={() => onCloseMenu?.()}
    />
  ) : menuOpen && typeof document !== "undefined"
    ? createPortal(
        <div
          ref={menuRef}
          className="server-channel-menu is-ported"
          style={{
            top: menuPos.top,
            left: menuPos.left,
            maxHeight: menuPos.maxHeight,
            overflowY: menuPos.maxHeight ? "auto" : undefined,
            visibility: menuPos.ready ? "visible" : "hidden",
          }}
          role="menu"
          onContextMenu={(e) => e.preventDefault()}
        >
          {isVoiceLike ? (
            <VoiceChannelMenuItems
              serverId={serverId}
              channel={channel}
              menuRef={menuRef}
              muted={voiceMuted}
              canInvite={canInvite}
              canManage={canManage}
              canAccess={canAccess}
              onJoin={joinVoiceFromMenu}
              // A creator has no chat of its own: selecting it opens a room and joins voice.
              onOpenChat={tvrCreator ? null : () => {
                onCloseMenu?.();
                onSelect?.();
              }}
              onInvite={() => {
                onCloseMenu?.();
                onInvite?.();
              }}
              onToggleMute={onToggleMute}
              onEdit={onEdit}
              onAccess={onOpenAccess}
              onDelete={onDelete}
              onTempSettings={canManage && onTempSettings && channel.type === "voice" && !tvrRoom ? onTempSettings : null}
              onClose={() => onCloseMenu?.()}
            />
          ) : null}
          {!isVoiceLike && canMute && serverId ? (
            <>
              <button
                type="button"
                className="server-dropdown-item"
                data-testid="channel-menu-read"
                onClick={() => {
                  onCloseMenu?.();
                  window.dispatchEvent(new CustomEvent(MARK_UNREAD_EVENT, { detail: { kind: "channel", id: channel.id, serverId, read: true } }));
                }}
              >
                <Checks size={14} />
                {t("mku.read")}
              </button>
              <button
                type="button"
                className="server-dropdown-item"
                data-testid="channel-menu-unread"
                onClick={() => {
                  onCloseMenu?.();
                  window.dispatchEvent(new CustomEvent(MARK_UNREAD_EVENT, { detail: { kind: "channel", id: channel.id, serverId } }));
                }}
              >
                <EnvelopeSimple size={14} />
                {t("mku.unread")}
              </button>
            </>
          ) : null}
          {!isVoiceLike && canMute && (
            <button type="button" className="server-dropdown-item" onClick={onToggleMute}>
              {muted ? <Bell size={14} /> : <BellOff size={14} />}
              {muted ? t("Unmute channel") : t("Mute channel")}
            </button>
          )}
          {!isVoiceLike && canMute && serverId ? (
            <button
              type="button"
              className="server-dropdown-item"
              data-testid="channel-menu-link"
              onClick={() => {
                onCloseMenu?.();
                void copyText(`${PUBLIC_SITE_ORIGIN}${serverPath(serverId, channel.id)}`).then((ok) => showToast(ok ? t("mku.copied") : t("Could not copy to clipboard"), ok ? "success" : "error"));
              }}
            >
              <Link2 size={14} />
              {t("mku.copyLink")}
            </button>
          ) : null}
          {!isVoiceLike && canAccess && (
            <button type="button" className="server-dropdown-item" onClick={onOpenAccess}>
              <Lock size={14} />
              {t("Channel access")}
            </button>
          )}
          {!isVoiceLike && canManage && (
            <>
              <button type="button" className="server-dropdown-item" onClick={onEdit}>
                <Pencil size={14} />
                {t("Edit channel")}
              </button>
              <button type="button" className="server-dropdown-item danger" onClick={onDelete}>
                <Trash2 size={14} />
                {t("Delete channel")}
              </button>
            </>
          )}
        </div>,
        document.body
      )
    : null;
  // The row's own drop / drag / context-menu / long-press wiring, shared by both looks.
  const renderRowShell = (className, children) => (
    <div
      className={className}
      draggable={rowDraggable}
      title={rowDraggable ? dragReorderTitle : undefined}
      {...(rowPress && showMenu
        ? rowPress((el) => {
          // A5: iOS fires no contextmenu on long-press; open the channel menu under the row instead.
          const r = el?.getBoundingClientRect?.();
          if (r) setCursorPoint({ x: r.left + Math.min(r.width / 2, 120), y: r.bottom });
          if (onOpenMenuAt) onOpenMenuAt();
          else if (!menuOpen) onOpenMenu?.();
        })
        : null)}
      onContextMenu={(e) => {
        if (!showMenu) return;
        hapticImpactMedium();
        e.preventDefault();
        e.stopPropagation();
        const at = contextMenuAnchor(e);
        setCursorPoint({ x: at.x, y: at.y, rect: at.rect });
        // Force-open (never toggle): a right-click on an already open row
        // should reposition the menu, not dismiss it.
        if (onOpenMenuAt) onOpenMenuAt();
        else if (!menuOpen) onOpenMenu?.();
      }}
      onDragStart={(e) => {
        if (!rowDraggable) return;
        hapticImpactMedium();
        startChannelDrag(e);
      }}
      onDragOver={(e) => {
        if (!draggable) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        onDragOverChannel?.();
      }}
      onDrop={(e) => {
        if (!draggable) return;
        e.preventDefault();
        onDropChannel?.();
      }}
      onDragEnd={() => onDragEndChannel?.()}
    >
      {children}
    </div>
  );

  if (desk) {
    // New desktop navigation (draft A): 34 px rows, the unread pill at the panel edge, a red
    // mention badge, the member count on voice rows, the members listed under the channel.
    const { unread: showUnread, mentions: mentionCount } = channelRowState({ unread: unreadCount, mentions, active: active && !unreadMark, muted });
    return renderRowShell(
      `dnav-chw${active ? " is-active" : ""}${joinedHere ? " is-joined" : ""}${muted ? " is-muted" : ""}${showUnread ? " is-unread" : ""}${dragging ? " is-dragging" : ""}${dragOver ? " is-drag-over" : ""}${menuOpen ? " is-menu-open" : ""}${tvrClass}`,
      <>
        <button
          type="button"
          className={`dnav-chr${active ? " is-act" : ""}${showUnread ? " is-unread" : ""}${muted ? " is-mut" : ""}${showKebab ? " has-actions" : ""}`}
          title={channelDisplayName(channel)}
          aria-current={active ? "page" : undefined}
          onClick={(e) => {
            if (rulesLocked && isVoiceLike) {
              setRulesHint((v) => !v);
              return;
            }
            onSelect?.(e);
          }}
          data-channel-id={channel.id}
          aria-describedby={rulesLocked && isVoiceLike ? `rsc-lock-${channel.id}` : undefined}
        >
          {tvrCreator ? <CreatorTile /> : <Icon size={18} aria-hidden="true" />}
          <span className="dnav-nm">{tvrRoom ? tvrName : channelDisplayName(channel)}</span>
          <span className="a11y-sr">
            {`, ${t(channel.type === "voice" ? "Voice channel" : channel.type === "stage" ? "Stage channel" : "Text channel")}`}
            {muted ? `, ${t("Muted")}` : ""}
            {mentionCount > 0 ? `, ${t("dnr.mentions", { n: mentionCount })}` : showUnread ? `, ${t("dnr.unread")}` : ""}
            {isVoiceLike && voiceMembers.length > 0 ? `, ${t("a11y.servers.inVoice", { count: voiceMembers.length })}` : ""}
            {tvrCreator ? `, ${t("tvr.list.creatorA11y")}` : tvrRoom ? `, ${t("tvr.list.roomA11y")}` : ""}
          </span>
          {channel.nsfw ? <span className="dnav-tag" title={t("NSFW")}>{t("svh.badgeNsfw")}</span> : null}
          {isVoiceLike ? <ServerEventChannelTag channelId={channel.id} /> : null}
          {muted && !mutedByCategory ? <BellOff size={14} className="dnav-mut-ic" aria-hidden /> : null}
          {mentionCount > 0 ? <BumpBadge className="dnav-cbdg" value={badgeText(mentionCount)} /> : null}
          {tvrRoom || tvrCreator ? <span className="dnav-cnt tvr-end">{tvrEnd}</span> : isVoiceLike && voiceMembers.length > 0 ? <span className="dnav-cnt" aria-hidden="true">{voiceMembers.length}</span> : null}
          {rulesLocked && isVoiceLike ? (
            <span className="rsc-row-lock" id={`rsc-lock-${channel.id}`} title={t("rsc.lock.voiceLabel")}>
              <Lock size={13} aria-hidden="true" />
              <span className="a11y-sr">{t("rsc.lock.voiceLabel")}</span>
            </span>
          ) : null}
        </button>
        {showMenu ? (
          <div className="dnav-chr-actions">
            {showKebab ? <button
              ref={menuBtnRef}
              type="button"
              className="dnav-mini-btn"
              title={t("Channel settings")}
              aria-label={`${t("Channel settings")}: ${channelDisplayName(channel)}`}
              onClick={(e) => {
                e.stopPropagation();
                setCursorPoint(null);
                onOpenMenu?.();
              }}
            >
              <MoreHorizontal size={16} />
            </button> : null}
            {menuPortal}
          </div>
        ) : null}
        {tvrFoldRow}
        {isVoiceLike && voiceMembers.length > 0 && !tvrFold ? (
          <ul className="dnav-vus" aria-label={t("In this channel")}>
            {voiceList.shown.map((m) => (
              <ServerVoiceUserRow
                key={m.id}
                desk
                ownerId={tvrOwnerId}
                member={m}
                size={22}
                isStage={channel.type === "stage"}
                stream={resolveMemberVoiceStream(m, { joinedHere, myUserId, localStream, participantStreams })}
                inCall={joinedHere}
                isSelf={myUserId != null && String(m.id) === String(myUserId)}
                pressProps={voicePress ? voicePress(m, channel.id) : null}
                onContextMenu={(e) =>
                  onVoiceUserMenu?.(m, channel.id, e, myUserId != null && String(m.id) === String(myUserId))
                }
              />
            ))}
            {voiceList.hiddenCount > 0 || (voiceListExpanded && voiceMembers.length > VOICE_LIST_COLLAPSED) ? (
              <li className="dnav-vu-more-row">
                <button
                  type="button"
                  className="dnav-vu-more-toggle"
                  aria-expanded={voiceListExpanded}
                  onClick={(e) => {
                    e.stopPropagation();
                    setVoiceListExpanded((open) => !open);
                  }}
                >
                  {voiceListExpanded ? t("Show less") : `${t("More")} (+${voiceList.hiddenCount})`}
                </button>
              </li>
            ) : null}
          </ul>
        ) : null}
      {rulesLocked && isVoiceLike && rulesHint ? (
        <VoiceLockHint
          onOpen={() => {
            setRulesHint(false);
            requestRulesCard({ reason: "voice" });
          }}
        />
      ) : null}
      </>
    );
  }

  // Discord (draft A) on the phone / old column too: unread = bold name + white pill,
  // red = mentions only (a muted channel keeps them), muted = dim + bell-slash.
  const { unread: rowUnread, mentions: rowMentions } = channelRowState({ unread: unreadCount, mentions, active: active && !unreadMark, muted });
  return renderRowShell(
    `server-channel-row-wrap ${active ? "active" : ""} ${joinedHere ? "is-joined-voice" : ""} ${muted ? "is-muted-channel" : ""} ${rowUnread ? "has-unread" : ""} ${dragging ? "is-dragging" : ""} ${dragOver ? "is-drag-over" : ""}${tvrClass}`,
    <>
      {dragHandleOnly && draggable ? (
        <button
          type="button"
          className="server-channel-drag-handle"
          draggable
          title={dragReorderTitle || t("Hold and drag to reorder")}
          aria-label={t("Hold and drag to reorder")}
          onDragStart={(e) => {
            e.stopPropagation();
            hapticImpactMedium();
            startChannelDrag(e);
          }}
          onClick={(e) => e.preventDefault()}
        >
          <GripVertical size={14} />
        </button>
      ) : null}
      <button
        type="button"
        className={`server-channel-row ${active ? "active" : ""}`}
        title={channelDisplayName(channel)}
        aria-current={active ? "page" : undefined}
        onClick={(e) => {
          if (rulesLocked && isVoiceLike) {
            setRulesHint((v) => !v);
            return;
          }
          onSelect?.(e);
        }}
        data-channel-id={channel.id}
        aria-describedby={rulesLocked && isVoiceLike ? `rsc-lock-${channel.id}` : undefined}
      >
        {tvrCreator ? <CreatorTile size={21} /> : <Icon size={16} aria-hidden="true" />}
        <span className={tvrRoom || tvrCreator ? "tvr-row-nm" : undefined}>{tvrRoom ? tvrName : channelDisplayName(channel)}</span>
        {/* Read after the name: "general, Text channel, Muted" / "lobby, Voice channel, 3 in voice". */}
        <span className="a11y-sr">
          {`, ${t(channel.type === "voice" ? "Voice channel" : channel.type === "stage" ? "Stage channel" : "Text channel")}`}
          {muted ? `, ${t("Muted")}` : ""}
          {rowMentions > 0 ? `, ${t("dnr.mentions", { n: rowMentions })}` : rowUnread ? `, ${t("dnr.unread")}` : ""}
          {isVoiceLike && voiceMembers.length > 0 ? `, ${t("a11y.servers.inVoice", { count: voiceMembers.length })}` : ""}
          {tvrCreator ? `, ${t("tvr.list.creatorA11y")}` : tvrRoom ? `, ${t("tvr.list.roomA11y")}` : ""}
        </span>
        {tvrEnd ? <span className="tvr-end">{tvrEnd}</span> : null}
        {channel.nsfw ? (
          <span className="server-channel-nsfw" title={t("NSFW")} style={{ fontSize: 10, opacity: 0.75 }}>
            {t("svh.badgeNsfw")}
          </span>
        ) : null}
        {channel.type === "announcement" ? (
          <span className="server-channel-nsfw" title={t("Announcement")} style={{ fontSize: 10, opacity: 0.75 }}>
            {t("svh.badgeAnn")}
          </span>
        ) : null}
        {muted && !mutedByCategory ? <BellOff size={12} className="server-channel-mute-icon" aria-hidden /> : null}
        {/* Server events: "CANLI" while an event runs here, its start time when it starts soon. */}
        {isVoiceLike ? <ServerEventChannelTag channelId={channel.id} /> : null}
        {isVoiceLike && voiceMembers.length > 0 && !tvrRoom ? (
          <span className="server-voice-stack" aria-hidden="true">
            {voiceMembers.slice(0, VOICE_STACK_MAX).map((m) => (
              <Avatar
                key={m.id}
                name={resolveDisplayName(m) || m?.username || "User"}
                size={20}
                user={m}
                className="server-voice-stack-avatar"
              />
            ))}
            {voiceMembers.length > VOICE_STACK_MAX ? (
              <span className="server-voice-count">+{voiceMembers.length - VOICE_STACK_MAX}</span>
            ) : null}
          </span>
        ) : null}
        {(channel.type === "text" || channel.type === "announcement") && rowMentions > 0 ? (
          <MentionBadge count={rowMentions} />
        ) : null}
        {rulesLocked && isVoiceLike ? (
          <span className="rsc-row-lock" id={`rsc-lock-${channel.id}`} title={t("rsc.lock.voiceLabel")}>
            <Lock size={13} aria-hidden="true" />
            <span className="a11y-sr">{t("rsc.lock.voiceLabel")}</span>
          </span>
        ) : null}
      </button>
      {showMenu && (
        <div className="server-channel-row-actions">
          {showKebab ? (
            <button
              ref={menuBtnRef}
              type="button"
              className="icon-btn server-channel-mini-btn"
              title={t("Channel settings")} aria-label={t("Channel settings")}
              onClick={(e) => {
                e.stopPropagation();
                setCursorPoint(null);
                onOpenMenu?.();
              }}
            >
              <MoreHorizontal size={14} />
            </button>
          ) : null}
          {menuPortal}
        </div>
      )}
      {tvrFoldRow}
      {isVoiceLike && voiceMembers.length > 0 && !tvrFold && (
        <ul className="server-voice-user-list" aria-label={t("In this channel")}>
          {voiceList.shown.map((m) => {
            const stream = resolveMemberVoiceStream(m, {
              joinedHere,
              myUserId,
              localStream,
              participantStreams,
            });
            return (
              <ServerVoiceUserRow
                key={m.id}
                member={m}
                ownerId={tvrOwnerId}
                isStage={channel.type === "stage"}
                stream={stream}
                inCall={joinedHere}
                isSelf={myUserId != null && String(m.id) === String(myUserId)}
                pressProps={voicePress ? voicePress(m, channel.id) : null}
                onContextMenu={(e) =>
                  onVoiceUserMenu?.(
                    m,
                    channel.id,
                    e,
                    myUserId != null && String(m.id) === String(myUserId)
                  )
                }
              />
            );
          })}
          {voiceList.hiddenCount > 0 || (voiceListExpanded && voiceMembers.length > VOICE_LIST_COLLAPSED) ? (
            <li className="server-voice-user-more-row">
              <button
                type="button"
                className="server-voice-user-more-toggle"
                aria-expanded={voiceListExpanded}
                onClick={(e) => {
                  e.stopPropagation();
                  setVoiceListExpanded((open) => !open);
                }}
              >
                {voiceListExpanded
                  ? t("Show less")
                  : `${t("More")} (+${voiceList.hiddenCount})`}
              </button>
            </li>
          ) : null}
        </ul>
      )}
      {rulesLocked && isVoiceLike && rulesHint ? (
        <VoiceLockHint
          onOpen={() => {
            setRulesHint(false);
            requestRulesCard({ reason: "voice" });
          }}
        />
      ) : null}
    </>
  );
}

function buildChannelTree(channels) {
  const cats = channels.filter((c) => c.type === "category").sort((a, b) => a.position - b.position);
  const rest = channels.filter((c) => c.type !== "category").sort((a, b) => a.position - b.position);
  const used = new Set();
  const tree = [];
  for (const cat of cats) {
    // Temporary rooms hang right under their "Oda oluştur" channel (lib/tempVoiceRooms.js).
    const children = arrangeTempRooms(rest.filter((c) => c.parentId === cat.id));
    children.forEach((c) => used.add(c.id));
    tree.push({ ...cat, children });
  }
  for (const ch of arrangeTempRooms(rest.filter((c) => !used.has(c.id)))) {
    tree.push({ ...ch, children: [] });
  }
  return tree;
}

const SLOWMODE_PRESETS = [0, 5, 10, 30, 60, 300, 3600];

/** "5 sn", "1 dk", "1 sa" (UI audit #34: no English s / m / h units). */
function formatSlowmode(seconds, t) {
  const n = Number(seconds) || 0;
  if (n >= 3600 && n % 3600 === 0) return t("uah.slow.hours", { n: n / 3600 });
  if (n >= 60 && n % 60 === 0) return t("uah.slow.minutes", { n: n / 60 });
  return t("uah.slow.seconds", { n });
}

function ChannelFormModal({ mode, channel, defaultType = "text", parentId = null, categories = [], serverId = null, onClose, onSubmit, embedded = false }) {
  const t = useT();
  const isEdit = mode === "edit";
  const initialType = isEdit ? channel.type : defaultType;
  const [type, setType] = useState(initialType);
  const [name, setName] = useState(isEdit ? channel.name : "");
  const [topic, setTopic] = useState(isEdit ? channel.topic || "" : "");
  const [slowmodeSeconds, setSlowmodeSeconds] = useState(
    isEdit ? Number(channel.slowmodeSeconds) || 0 : 0
  );
  const [nsfw, setNsfw] = useState(isEdit ? Boolean(channel.nsfw) : false);
  // Voice / stage: at most this many people (0 = no limit, server audit V12).
  const [userLimit, setUserLimit] = useState(isEdit ? String(Number(channel.userLimit) || 0) : "0");
  const [selectedParent, setSelectedParent] = useState(
    isEdit ? channel.parentId || "" : parentId || ""
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // Moving a channel with its own rules into a category with rules: sync or keep (P8).
  const [syncAsk, setSyncAsk] = useState(false);

  const typeLocked = isEdit;
  const showParent = type !== "category";
  const showTopic = type === "text" || type === "announcement";
  const showUserLimit = type === "voice" || type === "stage";

  const submit = async (e, lockPermissions) => {
    e?.preventDefault?.();
    const trimmed = name.trim();
    if (!trimmed) {
      setError(t("Channel name is required."));
      return;
    }
    const limitNum = Number(String(userLimit).trim() || "0");
    if (showUserLimit && (!Number.isInteger(limitNum) || limitNum < 0 || limitNum > 99)) {
      setError(t("chperm.userLimitInvalid"));
      return;
    }
    setBusy(true);
    setError("");
    const nextParent = showParent && selectedParent ? selectedParent : null;
    if (
      isEdit &&
      lockPermissions === undefined &&
      serverId &&
      nextParent &&
      (await moveNeedsSyncChoice({ channel, newParentId: nextParent, getOverrides: (id) => getChannelOverridesForMove(serverId, id) }))
    ) {
      setSyncAsk(true);
      setBusy(false);
      return;
    }
    setSyncAsk(false);
    try {
      const payload = {
        name: trimmed,
        type,
        parentId: nextParent,
      };
      if (showTopic) payload.topic = topic.trim() || null;
      if (showTopic) payload.slowmodeSeconds = Math.max(0, Math.min(21600, Math.floor(Number(slowmodeSeconds) || 0)));
      if (showTopic) payload.nsfw = Boolean(nsfw);
      if (showUserLimit) payload.userLimit = limitNum;
      if (isEdit) {
        await onSubmit({
          name: payload.name,
          topic: showTopic ? payload.topic : undefined,
          parentId: showParent ? payload.parentId : undefined,
          slowmodeSeconds: showTopic ? payload.slowmodeSeconds : undefined,
          nsfw: showTopic ? payload.nsfw : undefined,
          userLimit: showUserLimit ? payload.userLimit : undefined,
          ...(lockPermissions !== undefined ? { lockPermissions } : {}),
        });
      } else {
        await onSubmit(payload);
      }
    } catch (err) {
      setError(err?.message || t("Something went wrong."));
      setBusy(false);
      return;
    }
    setBusy(false);
  };

  const title = isEdit
    ? channel.type === "category"
      ? t("Edit category")
      : t("Edit channel")
    : type === "category"
      ? t("Create category")
      : t("Create channel");

  // Embedded (a pane of the channel settings window): the window owns Esc and the focus trap.
  useEscapeClose(onClose, { enabled: !busy && !embedded });
  // A real dialog (Dec 2026 audit): focus moves in, Tab stays inside, a scrim click while
  // saving does nothing.
  const formRef = useRef(null);
  useModalFocus(!embedded, formRef);

  if (typeof document === "undefined") return null;

  const lead = type === "category"
    ? t("Categories group channels in the sidebar.")
    : type === "stage"
      ? t("Stage channels are for one-to-many audio, video, and screenshare.")
      : t("Create text, voice, or stage channels for your server.");

  const fields = (
    <>
        {!typeLocked && (
          <div className="server-type-toggle is-segmented" role="radiogroup" aria-label={t("Channel type")}>
            {[
              { id: "text", label: t("Text"), Icon: Hash },
              { id: "announcement", label: t("Announcement"), Icon: Megaphone },
              { id: "voice", label: t("Voice"), Icon: Volume2 },
              { id: "stage", label: t("Stage"), Icon: Radio },
              { id: "category", label: t("Category"), Icon: Folder },
            ].map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={type === id}
                className={`server-type-btn ${type === id ? "active" : ""}`}
                onClick={() => setType(id)}
              >
                <Icon size={16} aria-hidden="true" />
                <span>{label}</span>
              </button>
            ))}
          </div>
        )}

        <label className="server-field">
          <span>{type === "category" ? t("Category name") : t("Channel name")}</span>
          <input
            value={name}
            onChange={(e) => { setName(e.target.value); if (error) setError(""); }}
            maxLength={100}
            placeholder={
              type === "text" || type === "announcement"
                ? type === "announcement"
                  ? t("uah.channel.announcementsName")
                  : t("uah.channel.generalName")
                : type === "stage"
                  ? t("Town hall")
                  : type === "voice"
                    ? t("General")
                    : t("Text Channels")
            }
            autoFocus={!embedded}
            required
          />
        </label>

        {showParent && (
          <label className="server-field">
            <span>{t("Category (optional)")}</span>
            <select value={selectedParent} onChange={(e) => setSelectedParent(e.target.value)}>
              <option value="">{t("No category")}</option>
              {categories
                .filter((c) => !isEdit || c.id !== channel?.id)
                .map((c) => (
                  <option key={c.id} value={c.id}>
                    {channelDisplayName(c)}
                  </option>
                ))}
            </select>
          </label>
        )}

        {showUserLimit && (
          <label className="server-field">
            <span>{t("chperm.userLimit")}</span>
            <input
              type="number"
              inputMode="numeric"
              min={0}
              max={99}
              step={1}
              value={userLimit}
              onChange={(e) => setUserLimit(e.target.value.replace(/[^0-9]/g, "").slice(0, 2))}
              aria-describedby="chperm-user-limit-hint"
            />
            <small id="chperm-user-limit-hint" className="server-field-hint">{t("chperm.userLimitSub")}</small>
          </label>
        )}

        {showTopic && (
          <>
            <label className="server-field">
              <span>{t("Topic (optional)")}</span>
              <input
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                maxLength={1024}
                placeholder={t("What's this channel about?")}
              />
            </label>

            <div className="server-field" role="group" aria-labelledby="server-slowmode-label">
              <span id="server-slowmode-label">{t("Slowmode")}</span>
              <div className="server-slowmode-presets is-segmented">
                {SLOWMODE_PRESETS
                  .concat(SLOWMODE_PRESETS.includes(Number(slowmodeSeconds) || 0) ? [] : [Number(slowmodeSeconds)])
                  .map((value) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={(Number(slowmodeSeconds) || 0) === value}
                      className={(Number(slowmodeSeconds) || 0) === value ? "active" : ""}
                      onClick={() => setSlowmodeSeconds(value)}
                    >
                      {value === 0 ? t("Off") : formatSlowmode(value, t)}
                    </button>
                  ))}
              </div>
            </div>
            <p className="server-modal-sub server-slowmode-hint">
              {Number(slowmodeSeconds) > 0
                ? t("Members must wait {time} between messages.", { time: formatSlowmode(Number(slowmodeSeconds), t) })
                : t("Off, members can send freely.")}
            </p>
            <div className="server-toggle-row">
              <span id="server-nsfw-label">{t("Age-restricted (NSFW) channel")}</span>
              <S3Toggle
                checked={Boolean(nsfw)}
                onChange={(next) => setNsfw(next)}
                label={t("Age-restricted (NSFW) channel")}
              />
            </div>
          </>
        )}

        {error && <p className="server-modal-error">{error}</p>}
        {syncAsk ? (
          <div className="chperm-move-sync" role="group" aria-label={t("chperm.moveSyncTitle")}>
            <strong>{t("chperm.moveSyncTitle")}</strong>
            <p>
              {t("chperm.moveSyncMsg", {
                channel: channel?.name || "",
                category: categories.find((c) => String(c.id) === String(selectedParent))?.name || t("chperm.category"),
              })}
            </p>
            <div className="server-modal-actions">
              <button type="button" className="server-ghost-btn" onClick={() => submit(null, false)} disabled={busy}>
                {t("chperm.moveSyncKeep")}
              </button>
              <button type="button" className="server-primary-btn" onClick={() => submit(null, true)} disabled={busy}>
                {t("chperm.moveSyncUse", {
                  category: categories.find((c) => String(c.id) === String(selectedParent))?.name || t("chperm.category"),
                })}
              </button>
            </div>
          </div>
        ) : null}
    </>
  );

  const actions = (
    <>
      <button type="button" className="server-ghost-btn" onClick={onClose} disabled={busy}>
        {t("Cancel")}
      </button>
      <button type="submit" className="server-primary-btn" disabled={busy || !name.trim() || syncAsk}>
        {busy ? t("Please wait...") : isEdit ? t("Save") : t("Create")}
      </button>
    </>
  );

  if (embedded) {
    return (
      <form ref={formRef} className="tvr-pane-form" aria-labelledby="server-channel-form-title" onSubmit={submit} data-testid="channel-overview-pane">
        <div className="tvr-whead">
          <div className="tvr-grow">
            <h2 className="tvr-wtitle" id="server-channel-form-title">{title}</h2>
            <p className="tvr-wsub">{lead}</p>
          </div>
          <button type="button" className="tvr-btn is-ghost is-icon is-sm" aria-label={t("Close")} onClick={onClose}><X size={16} /></button>
        </div>
        <div className="tvr-wbody is-single">
          <div className="tvr-col">{fields}</div>
        </div>
        <div className="tvr-wfoot">
          <span className="tvr-foot-note" />
          {actions}
        </div>
      </form>
    );
  }

  return createPortal(
    <motion.div
      className="server-modal-overlay"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={() => { if (!busy) onClose?.(); }}
    >
      <motion.form
        ref={formRef}
        className="server-modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="server-channel-form-title"
        initial={{ scale: 0.94, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.94, opacity: 0 }}
        onClick={(e) => e.stopPropagation()}
        onSubmit={submit}
      >
        <h3 id="server-channel-form-title">{title}</h3>
        <p className="server-modal-lead">{lead}</p>

        {fields}
        <div className="server-modal-actions">
          {actions}
        </div>
      </motion.form>
    </motion.div>,
    document.body
  );
}

function ConfirmDeleteChannelDialog({ channel, onConfirm, onCancel }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const isCategory = channel.type === "category";
  const title = isCategory ? t("Delete category") : t("Delete channel");
  const message = isCategory
    ? t("Delete {name}? Channels inside stay, but leave this category.", { name: channelDisplayName(channel) })
    : t("Delete #{name}? This cannot be undone.", { name: channelDisplayName(channel) });
  const runConfirm = async () => {
    setBusy(true);
    setError("");
    try {
      await onConfirm();
    } catch (err) {
      setError(err?.message || t("Something went wrong."));
      setBusy(false);
    }
  };

  if (typeof document === "undefined") return null;
  return (
    <GlassConfirm
      title={title}
      message={message}
      confirmLabel={busy ? t("Please wait...") : title}
      cancelLabel={t("Cancel")}
      danger
      busy={busy}
      error={error}
      onConfirm={runConfirm}
      onCancel={onCancel}
    />
  );
}

function TemplateIcon({ name, size = 22 }) {
  const Icon = TEMPLATE_ICONS[name] || Server;
  return <Icon size={size} strokeWidth={2.1} aria-hidden />;
}

function CreateServerModal({ onClose, onCreate, canCreate, maxOwned }) {
  const t = useT();
  const dialogRef = useRef(null);
  useModalFocus(true, dialogRef);
  /** path: choose → templates → details */
  const [step, setStep] = useState("choose");
  const [templateId, setTemplateId] = useState(null);
  const [name, setName] = useState("");
  const [iconUrl, setIconUrl] = useState("");
  const [iconPreview, setIconPreview] = useState("");
  const [iconCropSrc, setIconCropSrc] = useState("");
  const [iconUploading, setIconUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEscapeClose(onClose, { enabled: !busy && !iconUploading && !iconCropSrc });
  const iconFileRef = useRef(null);

  const selected = getTemplateCard(templateId);

  const goDetails = (id) => {
    setTemplateId(id);
    setError("");
    setStep("details");
  };

  const onPickIconFile = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    const allowed = ["image/jpeg", "image/png", "image/webp", "image/gif"];
    if (!allowed.includes(file.type)) {
      setError(t("Icon must be JPG, PNG, WebP, or GIF."));
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setError(t("Icon must be 8 MB or smaller."));
      return;
    }
    setError("");
    // Animated GIF icons upload as-is so they keep animating (same as profile photos).
    if (file.type === "image/gif") {
      await onCropIconConfirm(file);
      return;
    }
    try {
      const dataUrl = await readFileAsDataUrl(file);
      setIconCropSrc(dataUrl);
    } catch {
      setError(t("Failed to read image."));
    }
  };

  const onCropIconConfirm = async (file) => {
    setIconUploading(true);
    setError("");
    try {
      const uploaded = await uploadFile(file);
      const url = uploaded?.url;
      if (!url) throw new Error(t("Upload failed"));
      setIconUrl(url);
      setIconPreview(url);
      setIconCropSrc("");
    } catch (err) {
      setError(err?.message || t("Upload failed"));
    } finally {
      setIconUploading(false);
    }
  };

  const clearIcon = () => {
    setIconUrl("");
    setIconPreview("");
  };

  const submit = async (e) => {
    e.preventDefault();
    if (!canCreate) {
      setError(t("You can own at most {max} servers.", { max: maxOwned }));
      return;
    }
    const trimmed = name.trim();
    if (trimmed.length < 2) {
      setError(t("Server name must be at least 2 characters."));
      return;
    }
    if (!templateId) {
      setError(t("Pick a template or start from scratch."));
      return;
    }
    setBusy(true);
    setError("");
    try {
      await onCreate({
        name: trimmed,
        iconUrl: iconUrl.trim() || undefined,
        templateId,
      });
    } catch (err) {
      setError(err?.message || t("Failed to create server."));
      setBusy(false);
      return;
    }
    setBusy(false);
  };

  if (typeof document === "undefined") return null;

  return createPortal(
    <motion.div
      className="server-modal-overlay"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
    >
      <motion.div
        ref={dialogRef}
        className={`server-modal server-create-wizard${step === "templates" ? " is-wide" : ""}`}
        initial={{ scale: 0.94, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.94, opacity: 0 }}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="create-server-title"
      >
        {step === "choose" && (
          <>
            <h3 id="create-server-title">{t("Create a server")}</h3>
            <p className="server-modal-lead">
              {t("Choose a ready-made advanced template, or start from scratch and build everything yourself.")}
            </p>
            <div className="server-create-path-grid">
              <button
                type="button"
                className="server-create-path"
                onClick={() => {
                  setError("");
                  setStep("templates");
                }}
              >
                <span className="server-create-path-icon" style={{ "--tpl-accent": "#38bdf8" }}>
                  <Layers size={22} />
                </span>
                <span className="server-create-path-body">
                  <strong>{t("Use a template")}</strong>
                  <span>
                    {t("Roles, text & voice channels, topics, slowmode, and permission overrides, fully prepared.")}
                  </span>
                </span>
              </button>
              <button
                type="button"
                className="server-create-path"
                onClick={() => goDetails("blank")}
              >
                <span className="server-create-path-icon" style={{ "--tpl-accent": BLANK_TEMPLATE.accent }}>
                  <Plus size={22} />
                </span>
                <span className="server-create-path-body">
                  <strong>{t("Start from scratch")}</strong>
                  <span>{t("Empty server with only @everyone. Add channels and roles yourself.")}</span>
                </span>
              </button>
            </div>
            <div className="server-modal-actions">
              <button type="button" className="server-ghost-btn" onClick={onClose}>
                {t("Cancel")}
              </button>
            </div>
          </>
        )}

        {step === "templates" && (
          <>
            <div className="server-modal-head">
              <div>
                <h3 id="create-server-title">{t("Pick a template")}</h3>
                <p className="server-modal-sub">
                  {t("Each template includes roles, categories, text/voice channels, and staff permissions.")}
                </p>
              </div>
              <button type="button" className="server-icon-btn" onClick={onClose} aria-label={t("Close")}>
                <X size={18} />
              </button>
            </div>
            <div className="server-template-grid">
              {SERVER_TEMPLATES.map((tpl) => (
                <button
                  key={tpl.id}
                  type="button"
                  className="server-template-card"
                  style={{ "--tpl-accent": tpl.accent }}
                  onClick={() => goDetails(tpl.id)}
                >
                  <span className="server-template-card-icon">
                    <TemplateIcon name={tpl.icon} />
                  </span>
                  <span className="server-template-card-title">{t(tpl.name)}</span>
                  <span className="server-template-card-desc">{t(tpl.description)}</span>
                  <span className="server-template-card-meta">
                    <span>
                      <Shield size={12} /> {tpl.roleCount} {t("counts.roles", { n: tpl.roleCount })}
                    </span>
                    <span>
                      <Hash size={12} /> {tpl.channelCount} {t("counts.channels", { n: tpl.channelCount })}
                    </span>
                  </span>
                  <span className="server-template-card-tags">
                    {tpl.highlights.map((h) => (
                      <span key={h}>{t(h)}</span>
                    ))}
                  </span>
                </button>
              ))}
            </div>
            <div className="server-modal-actions server-modal-actions-spread">
              <button type="button" className="server-ghost-btn" onClick={() => setStep("choose")}>
                {t("Back")}
              </button>
              <button type="button" className="server-ghost-btn" onClick={() => goDetails("blank")}>
                {t("Start from scratch")}
              </button>
            </div>
          </>
        )}

        {step === "details" && (
          <form onSubmit={submit}>
            <div className="server-modal-head">
              <div>
                <h3 id="create-server-title">{t("Customize your server")}</h3>
                <p className="server-modal-sub">
                  {selected
                    ? t("Template: {name}", { name: t(selected.name) })
                    : t("Start from scratch")}
                </p>
              </div>
              <button type="button" className="server-icon-btn" onClick={onClose} aria-label={t("Close")}>
                <X size={18} />
              </button>
            </div>
            {selected && selected.id !== "blank" && (
              <div className="server-template-selected" style={{ "--tpl-accent": selected.accent }}>
                <span className="server-template-card-icon">
                  <TemplateIcon name={selected.icon} />
                </span>
                <div>
                  <strong>{t(selected.name)}</strong>
                  <p>
                    {selected.roleCount} {t("counts.roles", { n: selected.roleCount })} · {selected.channelCount} {t("counts.channels", { n: selected.channelCount })} ·{" "}
                    {selected.categoryCount} {t("counts.categories", { n: selected.categoryCount })}
                  </p>
                </div>
              </div>
            )}
            <label className="server-field">
              <span>{t("Server name")}</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={100}
                placeholder={t("My server")}
                autoFocus
                required
              />
            </label>
            <div className="server-field">
              <span>{t("Server icon")}</span>
              <div className="server-icon-picker">
                <button
                  type="button"
                  className="server-icon-picker-preview"
                  onClick={() => !iconUploading && iconFileRef.current?.click()}
                  disabled={busy || iconUploading}
                  aria-label={t("Choose server icon")}
                >
                  {iconPreview || iconUrl ? (
                    <img src={iconPreview || iconUrl} alt="" />
                  ) : (
                    <ImagePlus size={22} />
                  )}
                  <span className="server-icon-picker-overlay">
                    {iconUploading ? <RefreshCw size={16} className="server-spin" /> : <Camera size={16} />}
                  </span>
                </button>
                <div className="server-icon-picker-actions">
                  <button
                    type="button"
                    className="server-primary-btn"
                    onClick={() => iconFileRef.current?.click()}
                    disabled={busy || iconUploading}
                  >
                    <Upload size={14} />
                    {iconUploading ? t("Uploading…") : t("Choose from gallery")}
                  </button>
                  {(iconPreview || iconUrl) && (
                    <button type="button" className="server-ghost-btn" onClick={clearIcon} disabled={busy || iconUploading}>
                      {t("Remove")}
                    </button>
                  )}
                  <span className="server-icon-picker-hint">
                    {t("Pick a photo, then zoom and crop. JPG, PNG, WebP or GIF · Max 8 MB")}
                  </span>
                </div>
                <input
                  ref={iconFileRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  className="server-hidden-file"
                  onChange={onPickIconFile}
                />
              </div>
            </div>
            {error && <p className="server-modal-error">{error}</p>}
            <div className="server-modal-actions server-modal-actions-spread">
              <button
                type="button"
                className="server-ghost-btn"
                onClick={() => setStep(templateId === "blank" ? "choose" : "templates")}
                disabled={busy || iconUploading}
              >
                {t("Back")}
              </button>
              <button
                type="submit"
                className="server-primary-btn"
                disabled={busy || iconUploading || name.trim().length < 2}
              >
                {busy ? t("Please wait...") : t("Create")}
              </button>
            </div>
          </form>
        )}
      </motion.div>
      <AnimatePresence>
        {iconCropSrc ? (
          <ImageCropModal
            key="server-icon-crop"
            imageSrc={iconCropSrc}
            aspect={1}
            cropShape="rect"
            title={t("Adjust server icon")}
            confirmLabel={t("Use photo")}
            outputMimeType="image/png"
            outputFileName="server-icon.png"
            maxOutputSize={512}
            onCancel={() => setIconCropSrc("")}
            onConfirm={onCropIconConfirm}
          />
        ) : null}
      </AnimatePresence>
    </motion.div>,
    document.body
  );
}

function ConfirmLeaveDialog({ serverName, onConfirm, onCancel }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const runConfirm = async () => {
    setBusy(true);
    setError("");
    try {
      await onConfirm();
    } catch (err) {
      setError(err?.message || t("Something went wrong."));
      setBusy(false);
    }
  };
  if (typeof document === "undefined") return null;
  return (
    <GlassConfirm
      title={t("Leave server")}
      message={t("Are you sure you want to leave {name}?", { name: serverName })}
      confirmLabel={busy ? t("Please wait...") : t("Leave server")}
      cancelLabel={t("Cancel")}
      danger
      busy={busy}
      error={error}
      onConfirm={runConfirm}
      onCancel={onCancel}
    />
  );
}

function ConfirmNameDialog({ mode, serverName, serverId, onConfirm, onCancel }) {
  const t = useT();
  const [value, setValue] = useState("");
  const [password, setPassword] = useState("");
  // Deleting a server asks for the account password, like an ownership transfer
  // (accounts signed in with Google / Apple have none).
  const [passwordRequired, setPasswordRequired] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const passwordRef = useRef(null);
  const match = confirmMatches(value, serverName);
  useEffect(() => {
    if (!serverId) return undefined;
    let alive = true;
    getOwnershipTransferInfo(serverId)
      .then((r) => alive && setPasswordRequired(r?.passwordRequired !== false))
      .catch(() => {});
    return () => { alive = false; };
  }, [serverId]);

  // Leaving as owner deletes the server: say so on the title and the button (it read
  // "Leave server" while it deleted the server for everyone; Dec 2026 audit).
  const title = mode === "delete" ? t("Delete server") : t("o3.leaveDelete");
  const message =
    mode === "delete"
      ? t("This will permanently delete {name} for everyone. Type the server name to confirm.", {
          name: serverName,
        })
      : t("Leaving as owner deletes {name} for everyone. Type the server name to confirm.", {
          name: serverName,
        });

  const runConfirm = async () => {
    setBusy(true);
    setError("");
    try {
      await onConfirm(value.trim(), passwordRequired ? password : undefined);
    } catch (err) {
      // Keep what was typed and put the caret back in the password field.
      setError(err?.message || t("Something went wrong."));
      setBusy(false);
      if (passwordRequired) {
        window.setTimeout(() => {
          const el = passwordRef.current;
          if (el) { el.focus(); el.select?.(); }
        }, 0);
      }
    }
  };

  const canSubmit = match && (!passwordRequired || Boolean(password)) && !busy;
  const submitOnEnter = (e) => {
    if (e.key !== "Enter" || e.nativeEvent?.isComposing) return;
    e.preventDefault();
    if (canSubmit) runConfirm();
  };

  if (typeof document === "undefined") return null;
  return (
    <GlassConfirm
      title={title}
      message={message}
      confirmLabel={busy ? t("Please wait...") : title}
      cancelLabel={t("Never mind")}
      danger
      busy={busy}
      error={error}
      confirmDisabled={!match || (passwordRequired && !password)}
      onConfirm={runConfirm}
      onCancel={onCancel}
      className="g-alert-form"
    >
      <label className="g-alert-field">
        <span>{t("Server name")}</span>
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={serverName}
          title={serverName}
          autoFocus
          onKeyDown={submitOnEnter}
        />
      </label>
      {passwordRequired ? (
        <label className="g-alert-field">
          <span>{t("o3.password")}</span>
          <input
            ref={passwordRef}
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="current-password"
            aria-invalid={error ? true : undefined}
            onKeyDown={submitOnEnter}
          />
        </label>
      ) : null}
    </GlassConfirm>
  );
}
