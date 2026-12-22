import { useRef, useEffect, useLayoutEffect, useState, useMemo, useCallback, createContext, useContext, useSyncExternalStore, startTransition, lazy, Suspense, Fragment, memo } from "react";
import { mediaTypeLabel } from "../../lib/listPreview.js";
import { isPokeMessage } from "../../lib/dmStreakModel";
import PokeBubble from "../streaks/PokeBubble.jsx";
import BirthdayCardBubble from "../birthdays/BirthdayCardBubble.jsx";
import { useBirthdayToday } from "../../lib/birthdays/store.js";
import { cardAnchor, dayKey as birthdayDay, insertAfterIndex } from "../../lib/birthdays/model.js";
import { copyText as writeClipboardText } from "../../lib/copyText.js";
import { localizedField, textI18n } from "../../i18n/serverText.js";
import { usePrivateMediaUrl, openFreshMediaUrl, needsRefresh as needsPrivateMediaRefresh } from "../../lib/privateMediaUrls.js";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useMotionValue, useTransform } from "framer-motion";
import { FileText, Download, Smile, Plus, Reply, X, Pin, PinOff, Pencil, Trash2, Flag, Copy, MoreHorizontal, ChevronDown, ChevronUp, Translate, EyeOff } from "../ui/Icon.jsx";
import { isRetryable, requestFailedAction } from "../../lib/failedMessage";
import { headerSpaceOf, separatorAbove, jumpTarget, pillTopIn, unreadStartIndex, JUMP_UNREAD_EVENT } from "../../lib/unreadJump";
import { canForward, isForwardedMeta, openForwardSheet } from "../../lib/forwardMessage";
import { separatorIndex } from "../../lib/unreadMarks";
import { MarkUnreadContext, useMarkUnread, MarkUnreadPill, MarkUnreadHint, MarkUnreadIcon } from "./markUnread/MarkUnread.jsx";
import ForwardGlyph from "./ForwardGlyph.jsx";
import { previewUrlOf } from "../../lib/linkPreview";
import { isLookText } from "../../lib/shop2Look.js";
import { stickerOf } from "../../lib/descallStickers";
import { parseBadgeShare } from "../../lib/badgeShare.js";
import { resolveStickerAnywhere, serverStickerOf, serverExpressionsVersion, subscribeServerExpressions } from "../../lib/serverEmojis";
import { ensureServerExpressionBase } from "../../lib/serverExpressionBase";
import { CHAT_IMAGE_MIME, chatImageDragData } from "../../lib/serverExpressionsPanel";
import { useServerExpressions } from "../../hooks/useServerExpressions";
import { dmSeen, groupSeenBy, namesSummary } from "../../lib/readReceipts";
import { useGroupReads, useReceiptsSetting } from "../../hooks/useReadReceipts";

// Link preview cards load on first use (messaging phase 4).
const LinkPreviewCard = lazy(() => import("./LinkPreviewCard.jsx"));
// Market 2.0 "Arkadaşlarına göster": a look link renders the look card instead of a link preview.
const Shop2LookCard = lazy(() => import("../shop2/LookCard.jsx"));
const BadgeShareMessage = lazy(() => import("../badges/BadgeShareMessage.jsx"));
const BirthdayDmCard = lazy(() => import("../birthdays/BirthdayDmCard.jsx"));

const bdayStorage = {
  get: (k) => {
    try {
      return window.localStorage.getItem(k);
    } catch {
      return null;
    }
  },
  set: (k, v) => {
    try {
      window.localStorage.setItem(k, v);
    } catch {
      /* private mode */
    }
  },
};

/** Puts the in-DM birthday card into the rendered rows right after index `after`. */
function withBirthdayCard(rows, after, node) {
  if (after == null || !node) return rows;
  const out = rows.slice();
  out.splice(Math.max(0, after + 1), 0, node);
  return out;
}
import { Avatar } from "../ui/Avatar";
import CallSummaryBubble from "./CallSummaryBubble";
import { resolveCallSummary } from "../../lib/callSummary";
import VoiceMessagePlayer from "./VoiceMessagePlayer";
import VoiceOutbox from "./VoiceOutbox.jsx";
import { draftKeyFor } from "../../lib/messageDrafts";
import ActiveCallBanner from "../ActiveCallBanner";
import UserProfileModal from "../social/UserProfileModal";
import ReportUserModal from "../social/ReportUserModal";
import { focusComposerForReply } from "../../lib/composerFocus";
import { useMessageListTiming } from "../../lib/perf/useRumTiming.js";
import GameMessageBubble from "./GameMessageBubble";
import MessageReactions from "./MessageReactions";
import EmojiPickerSheet from "./EmojiPickerSheet";
import { ServerEmojiSections } from "./expressions/ExpressionPicker.jsx";
import MessageContent from "./MessageContent";
import { SpoilerScope, SpoilerPlain, SpoilerMediaCover } from "./spoiler/Spoiler.jsx";
import { clipMarked, hasRevealed, hideSpoilers, isMediaSpoiler, isRevealed, revealSpoiler, spoilerKey, spoilersVersion, subscribeSpoilers, withoutSpoilers } from "../../lib/spoiler";
import { plainText } from "../../lib/messageMarkdown";
import { decodeRoleMentions, encodeRoleMentions } from "../../lib/roleMentions";
import { displayText } from "../../lib/profanity";
import { casinoHiddenOnThisDevice, isCasinoChatMessage } from "../../lib/casinoCommands";
import { useBlockedUserIds } from "../../lib/blockedUsers";
import { InviteLinkEmbedList } from "./InviteLinkEmbed";
import SlashCommandEmbed from "./SlashCommandEmbed";
import PollCard from "../polls/PollCard";
import LegacyPollCard, { isLegacyPollText } from "../polls/LegacyPollCard";
import AppCard from "../polls/AppCard";
import VotersSheet from "../polls/VotersSheet";
import PollCreateSheet from "../polls/PollCreateSheet";
import { useCompact } from "../polls/dsxShared";
import { bindPollSocket, editPollNow } from "../../lib/pollStore";
import ChatGameCard, { preloadChatGameCard } from "./games/LazyChatGameCard";
import { idlePreload } from "../../lib/idlePreload.js";
import { bindChatGameSocket } from "../../lib/chatGames/store";
import { isGameMessage } from "../../lib/chatGames/model";
import { BarChart3, AlertCircle, RefreshCw, HandWaving, Phone, User, UserPlus } from "../ui/Icon.jsx";
import EmptyState from "../ui/EmptyState";
import ConversationStart, { ChannelTile } from "./ConversationStart";
import GroupIcon from "../groups/GroupIcon";
import { channelTopicText } from "../../i18n/serverTemplateTopics.js";
import { OfficialMessageBody, TopicWithToggle } from "../servers/l10n/ServerL10nBits.jsx";
import { useMessageTranslation, TranslatedMessageBody, TranslateToolbarButton, translateMenuLabels, showInMenu } from "./translate/MessageTranslate.jsx";
import { channelDisplayName, serverDisplayName, withServerDisplayVars } from "../../lib/serverL10n.js";
import MessageMediaLightbox from "./MessageMediaLightbox";
import { MessageMediaImage, MessageMediaVideo } from "./MessageMedia";
import { readMediaDims } from "../../lib/mediaBox";
import { MessageSkeleton } from "../ui/Skeleton";
import { getPresenceStatus } from "../../lib/presence";
import UserHoverCard from "../social/UserHoverCard";
import { HOVER_CLOSE_GRACE_MS } from "../../lib/hoverProfile";
import AdminBadge from "../social/AdminBadge";
import { CountryBadge, NameEffectText, profileAuraClass } from "../ui/Cosmetics";
import { mergeUserProfiles, pickAvatarUrl, resolveDisplayName } from "../../lib/userProfile";
import { enrichSender, senderAvatarUrl, senderName } from "../../lib/mediaViewerHeader";
import { useT } from "../../context/LocaleContext";
import { messageHoverToolbar, HOVER_TOOLBAR_GRACE_MS, installHoverTrail } from "../../lib/singleActiveHover";
import { placeHoverToolbar } from "../../lib/hoverToolbarPlacement";
import { ceilingOver } from "../../lib/reactionPickerPlacement.js";
import { isContextMenuKey, menuArrowKeys } from "../../lib/menuKeys";
import { contextMenuAnchor } from "../../lib/contextMenuPlacement";
import useContextMenuPlacement from "../../hooks/useContextMenuPlacement";
import { getLocale } from "../../i18n/runtime";
import { formatNumber } from "../../i18n/format";
import { GroupMemberEventRow } from "../groups/GroupMemberRemoval";
import { memberEventFromMessage } from "../../lib/groupMemberEvents";
import { formatMessageClock, formatMessageDate, intlLocaleTag, parseAppDate } from "../../lib/datetime";
import useGlassUi from "../../hooks/useGlassUi";
import GlassConfirm from "../ui/GlassConfirm";
import { trackMessageDelete } from "../../lib/messageDeleteFeedback";
import { readVisibleArea, watchVisibleArea } from "../../hooks/useMobileKeyboard";
import { bottomClearance } from "../../lib/visibleViewport.js";
import { hapticImpactMedium, hapticLight, hapticSelection, primeHaptics } from "../../lib/haptics";
import { attachReplySwipe } from "../../lib/messageReplySwipe";

// Android Chromium drops a horizontal-first pan on the pan-y bubble by itself;
// elsewhere (WebKit) the list is frozen while a reply drag runs
// (lib/messageReplySwipe.js freezeScroll). The listeners are passive everywhere.
const REPLY_SWIPE_FREEZE = !(typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent || ""));
import { useOffscreenRows } from "../../hooks/useOffscreenRows";
import { attachStickToBottom, JUMP_BUTTON_PX } from "../../lib/stickToBottom";
import { floatingJumpHost, jumpPillLabel } from "../../lib/jumpPill";
import { useListMotion } from "../../hooks/useListMotion";
import { LIST_EASE_ARRAY, MOVE_MS, motionReduced, riseMessage, risePlan } from "../../lib/listMotion";
import { applyPending, getPendingSnapshot, subscribePending, toggleReaction } from "../../lib/reactionsOptimistic";
import { TOUCH_DBLCLICK_GUARD_MS, createDoubleTapDetector, hasTextSelection, isIgnoredTapTarget, pointIsOverText } from "../../lib/doubleTap";
import { useToast } from "../../context/ToastContext";
import { shouldFlipMenuUp } from "../../lib/menuFlip.js";
import { cancelSwipeBackIfPending, swipeBackEdgeBand, whenNavMotionIdle } from "../../hooks/useEdgeSwipeBack";
import {
  MESSAGE_MENU_LONG_PRESS_MS,
  attachMenuPress,
  createMediaPressGate,
  messageMenuOpensOnTap,
  pressToActivate,
  swallowOpeningPress,
  visualMediaPreview,
  buildLiftedBubble,
  liftLayout,
  menuHeight,
  reactBarWidth,
} from "../../lib/glassMessageMenu";
import { SPRINGS, framerSpring, REDUCED_MOTION_FADE, cssSpring } from "../../lib/fluid/springs";
import { motionBlur } from "../../lib/motionBlur.js";
import StoryReplyCard from "../stories/StoryReplyCard.jsx";
import { storyReplyOf } from "../../lib/stories/model";
import { parseAnnivToken } from "../../lib/friendAnniversary";
import { AnniversarySent } from "../anniversary/AnniversaryParts.jsx";
import { hidesText as storyHidesText } from "../../lib/stories/dmCard";

/** Parts of a message's own toolbar; a press inside them does not close it. */
// Long-press sink starts this long after touch-down (scroll intent cancels it first).
const PRESS_HIGHLIGHT_DELAY_MS = 120;
const MESSAGE_TOOLBAR_SURFACES = ".message-hover-bar, .reaction-picker, .mhb-more, .message-inline-picker";

// Reaction picker (approved 2026-10-19, maintenance-and-menus 2-tepki-secici-*):
// six quick reactions, a separator, then "+" for every emoji.
const QUICK_EMOJIS = ["👍", "❤️", "😂", "😮", "😢", "🔥"];
const QUICK_EMOJI_NAMES = { "👍": "Thumbs up", "❤️": "Heart", "😂": "Laughing", "😮": "Surprised", "😢": "Sad", "🔥": "Fire" };
const PICKER_EMOJIS = ["👍", "❤️", "😂", "😮", "😢", "🎉", "🔥", "👏", "🤔", "👎"];


/**
 * Desktop right-click menu for a message: the hover bar's "⋯" actions plus reply and quick
 * reactions, opened at the pointer and kept inside the window (owner, Nov 2026: every
 * right-click menu opens where the mouse was pressed). Closes on outside press, Escape,
 * scroll and window blur.
 */
const stop = (e) => e.stopPropagation();
function MessageContextMenu({ anchor, label, onClose, children }) {
  const ref = useRef(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useContextMenuPlacement(ref, anchor, { setOrigin: true });
  useEffect(() => {
    const close = () => closeRef.current?.();
    const onDown = (e) => {
      if (ref.current?.contains(e.target)) return;
      close();
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        close();
      }
    };
    const onScroll = (e) => {
      if (ref.current?.contains(e.target)) return;
      close();
    };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("scroll", onScroll, true);
    window.addEventListener("blur", close);
    const raf = requestAnimationFrame(() => ref.current?.querySelector('.mhb-mi[role="menuitem"]')?.focus({ preventScroll: true }));
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("blur", close);
      cancelAnimationFrame(raf);
    };
  }, []);
  if (typeof document === "undefined") return null;
  return createPortal(
    <motion.div
      ref={ref}
      className="g-toolbar-menu mhb-more mhb-ctx"
      role="menu"
      aria-label={label}
      // A portal still bubbles React events to the message: keep its tap / double-click /
      // key handlers out of the menu.
      onKeyDown={(e) => {
        menuArrowKeys(e);
        e.stopPropagation();
      }}
      onPointerDown={stop}
      onMouseDown={stop}
      onClick={stop}
      onDoubleClick={stop}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ type: "spring", stiffness: 520, damping: 34, mass: 0.8 }}
    >
      {children}
    </motion.div>,
    document.body
  );
}

function dmConversationId(a, b) {
  if (!a || !b) return null;
  return [a, b].sort().join("::");
}

/** Fill / preserve avatar fields from friends / presence / me so letters don't stick. */
function enrichAvatarUser(user, ctx = {}) {
  return enrichSender(user, ctx);
}

function hoverAnchorFromRect(rect) {
  if (!rect) return null;
  return {
    x: rect.right + 8,
    y: Math.max(8, rect.top - 8),
    // If the card would overflow right, flip to the left of the avatar.
    flipX: rect.left - 8,
  };
}

function dayKeyOf(iso) {
  const d = parseAppDate(iso);
  if (!d) return "";
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function formatDayLabel(iso, t) {
  const date = parseAppDate(iso);
  if (!date) return "";
  try {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const that = new Date(date.getFullYear(), date.getMonth(), date.getDate());
    const diffDays = Math.round((today - that) / 86400000);
    if (diffDays === 0) return t("Today");
    if (diffDays === 1) return t("Yesterday");
    return formatMessageDate(date, intlLocaleTag(getLocale()), { weekday: "short", month: "short", day: "numeric" });
  } catch {
    return "";
  }
}


function getMessagesScroller(fromEl) {
  if (!fromEl) return null;
  return fromEl.closest?.(".messages-container") || fromEl.parentElement;
}

/**
 * Discord-style message list with day / unread separators.
 */
const MediaGalleryContext = createContext([]);
/** The list's pin controller ref, for bubbles that jump programmatically. */
const PinControlContext = createContext(null);

/** Sender profile lookup for media bubbles (same merge as the row avatar). */
const SenderLookupContext = createContext((user) => user);

function galleryItemsFrom(messages, senderFor = (u) => u) {
  const out = [];
  for (const m of Array.isArray(messages) ? messages : []) {
    const prev = visualMediaPreview(m);
    if (!prev || prev.isGif) continue;
    const from = senderFor(m.from || {}) || m.from || {};
    out.push({
      id: String(m.id ?? m.tempId ?? out.length),
      raw: m.mediaUrl || m.media_url,
      name: m.originalName || m.original_name || "",
      sender: senderName(from, m.username || ""),
      avatar: senderAvatarUrl(from),
      at: m.timestamp || m.created_at || m.createdAt || null,
    });
  }
  return out;
}

function MessageList({
  messages,
  currentUser,
  onJoinActiveCall,
  onDismissActiveBanner,
  me,
  friends,
  onlineUsers,
  onStartDm,
  onStartCall,
  socket,
  activeGroup,
  activeDmUser = null,
  activeChannel = null,
  activeServer = null,
  canManageMessages = false,
  loading = false,
  loadError = false,
  onRetryLoad,
  unreadCount = 0,
  // "Okunmadı olarak işaretle" (draft A): the line sits above this message; while
  // `unreadMarked` the brand pill offers "Okundu işaretle" (onMarkRead).
  unreadFromId = null,
  unreadMarked = false,
  unreadSince = null,
  onMarkRead = null,
  onMarkUnread = null,
  onReply,
  searchQuery = "",
  editingMessageId = null,
  onStartEdit,
  conversationStart = null,
  anniversaryCard = null,
}) {
  const t = useT();
  const glassUi = useGlassUi();
  const messagesEndRef = useRef(null);
  const listRef = useRef(null);
  useOffscreenRows(listRef, messages?.length || 0);
  const senderFor = useCallback(
    (user) => enrichAvatarUser(user, { me, friends, onlineUsers, currentUser }),
    [me, friends, onlineUsers, currentUser]
  );
  const galleryItems = useMemo(() => galleryItemsFrom(messages, senderFor), [messages, senderFor]);
  const prevLastIdRef = useRef(null);
  const [profileTarget, setProfileTarget] = useState(null);
  // Messages from people I blocked are collapsed until tapped ("Show").
  const blockedIds = useBlockedUserIds();
  const [revealedBlocked, setRevealedBlocked] = useState(() => new Set());
  const [reportTarget, setReportTarget] = useState(null);
  const [hoverUser, setHoverUser] = useState(null);
  const [hoverPos, setHoverPos] = useState(null);
  // Hover intent (3.7.13): the card stays open while the pointer travels to it
  // or is on it, so its message box and buttons can be used.
  const hoverCloseTimer = useRef(null);
  const cancelHoverClose = useCallback(() => {
    if (hoverCloseTimer.current) clearTimeout(hoverCloseTimer.current);
    hoverCloseTimer.current = null;
  }, []);
  const closeHoverNow = useCallback(() => {
    cancelHoverClose();
    setHoverUser(null);
    setHoverPos(null);
  }, [cancelHoverClose]);
  const scheduleHoverClose = useCallback(() => {
    cancelHoverClose();
    hoverCloseTimer.current = setTimeout(() => {
      hoverCloseTimer.current = null;
      setHoverUser(null);
      setHoverPos(null);
    }, HOVER_CLOSE_GRACE_MS);
  }, [cancelHoverClose]);
  useEffect(() => cancelHoverClose, [cancelHoverClose]);
  // Per-sender profile (friends / presence / me merged), cached per sender object: a
  // roster or presence change only yields a new object for the senders it touched,
  // so the memoized headers of everyone else skip their render.
  const senderCacheRef = useRef(new WeakMap());
  const avatarUserFor = (user) => {
    if (!user || typeof user !== "object" || user.id == null) {
      return enrichAvatarUser(user, { me, friends, onlineUsers, currentUser });
    }
    const key = String(user.id);
    const same = (x) => x && String(x.id) === key;
    const friend = Array.isArray(friends) ? friends.find(same) || null : null;
    const online = Array.isArray(onlineUsers) ? onlineUsers.find(same) || null : null;
    const mine = same(me) ? me : same(currentUser) ? currentUser : null;
    const hit = senderCacheRef.current.get(user);
    if (hit && hit.friend === friend && hit.online === online && hit.mine === mine) return hit.value;
    const value = enrichAvatarUser(user, { me, friends, onlineUsers, currentUser });
    senderCacheRef.current.set(user, { friend, online, mine, value });
    return value;
  };
  // Latest values for the header handlers below (stable identities for memoized headers).
  const hoverLiveRef = useRef(null);
  hoverLiveRef.current = { glassUi, hoverUser, hoverPos, friends, onlineUsers };
  const openProfileFor = useCallback((avatarUser) => {
    closeHoverNow();
    if (avatarUser?.id) setProfileTarget(avatarUser);
  }, [closeHoverNow]);
  const showHoverCardFor = useCallback((avatarUser, el, event) => {
    // Latest render's values (this handler keeps one identity across renders).
    const { glassUi, hoverUser, hoverPos, friends, onlineUsers } = hoverLiveRef.current;
    // iOS turns a tap into mouseenter and leaves the card up. Glass
    // already presents the profile sheet, so the hover card must not open.
    if (glassUi) return;
    if (event?.pointerType === "touch") return;
    if (!avatarUser?.id || !el) return;
    cancelHoverClose();
    if (hoverUser?.id && String(hoverUser.id) === String(avatarUser.id) && hoverPos) return;
    const rect = el.getBoundingClientRect();
    const friend = (friends || []).find((f) => f.id === avatarUser.id);
    const online = (onlineUsers || []).find((u) => u.id === avatarUser.id);
    setHoverUser(
      mergeUserProfiles(avatarUser, friend, online, {
        status: getPresenceStatus(onlineUsers, avatarUser.id),
      })
    );
    setHoverPos(hoverAnchorFromRect(rect));
  }, [cancelHoverClose]);
  // Clicking (or Enter on) an @mention in a message opens that person's profile, the same
  // sheet a click on a sender's avatar opens. Resolved from people this chat already knows.
  const openMention = useCallback((username) => {
    const want = String(username || "").toLowerCase();
    if (!want) return;
    const pools = [
      (messages || []).map((m) => m?.sender || m?.from || m?.user).filter(Boolean),
      activeGroup?.members || [],
      activeDmUser ? [activeDmUser] : [],
      friends || [],
      onlineUsers || [],
      [me, currentUser].filter(Boolean),
    ];
    for (const list of pools) {
      const hit = list.find((u) => String(u?.username || "").toLowerCase() === want);
      if (hit) {
        const id = hit.id || hit.userId;
        if (!id) continue;
        closeHoverNow();
        setProfileTarget(enrichAvatarUser({ ...hit, id }, { me, friends, onlineUsers, currentUser }));
        return;
      }
    }
  }, [messages, activeGroup?.members, activeDmUser, friends, onlineUsers, me, currentUser, closeHoverNow]);
  const onMentionActivate = useCallback((e) => {
    if (e.type === "keydown" && e.key !== "Enter" && e.key !== " ") return;
    const el = e.target?.closest?.("[data-mention]");
    if (!el) return;
    e.preventDefault();
    e.stopPropagation();
    openMention(el.getAttribute("data-mention"));
  }, [openMention]);
  // 2.12.0 polls: one voters sheet / edit sheet for the whole list.
  const [votersPoll, setVotersPoll] = useState(null);
  const [editPoll, setEditPoll] = useState(null);
  const compactCards = useCompact(720);
  useEffect(() => {
    if (socket) bindPollSocket(socket);
  }, [socket]);
  useEffect(() => {
    bindChatGameSocket(socket, me || currentUser);
  }, [socket, me, currentUser]);
  // The game card is a lazy chunk: fetch it at idle time once this chat has a game in it.
  const hasGameCard = useMemo(() => Array.isArray(messages) && messages.some((m) => isGameMessage(m)), [messages]);
  useEffect(() => (hasGameCard ? idlePreload(preloadChatGameCard) : undefined), [hasGameCard]);
  const appActions = useMemo(
    () => ({
      startDm: (u) => u?.id && onStartDm?.(u),
      openProfile: (u) => u?.id && setProfileTarget(u),
      openSettings: () => (me?.id || currentUser?.id) && setProfileTarget(me || currentUser),
      runCommand: activeChannel?.id && socket
        ? (text) => socket.emit("server:channel:message", {
            serverId: activeServer?.id || activeChannel?.serverId,
            channelId: activeChannel.id,
            content: text,
            tempId: `cmd-${Date.now()}`,
          })
        : null,
    }),
    [onStartDm, activeChannel?.id, activeChannel?.serverId, activeServer?.id, socket, me, currentUser]
  );

  const conversationType = activeChannel?.id
    ? "server"
    : activeGroup
      ? "group"
      : "dm";
  const conversationId = activeChannel?.id
    || activeGroup?.id
    || dmConversationId(currentUser?.id || me?.id, activeDmUser?.id);
  const serverId = activeServer?.id || activeChannel?.serverId || null;
  // Server emoji / stickers (docs/design/server-emoji/): loaded once per server, live over the socket.
  useServerExpressions(conversationType === "server" ? serverId : null, socket);
  // Draft C: the localized server block (stable until the list is refetched) and its name.
  const serverL10nBlock = conversationType === "server" && activeServer?.l10n?.enabled ? activeServer.l10n : null;
  const serverNameOriginal = serverL10nBlock ? activeServer?.name || "" : "";
  const serverNameShown = serverL10nBlock ? serverDisplayName(activeServer) : "";

  // Performans: "İlk mesaj listesi" (open -> first painted list) and the route of every
  // sample taken while this conversation shows (lib/perf/useRumTiming.js).
  useMessageListTiming(conversationId, conversationType, loading);

  const trimmedSearch = searchQuery.trim();
  const isSearching = trimmedSearch.length > 0;
  const [serverSearchResults, setServerSearchResults] = useState(null);

  useEffect(() => {
    if (conversationType !== "server" || !socket || !activeChannel?.id) {
      setServerSearchResults(null);
      return undefined;
    }
    if (trimmedSearch.length < 2) {
      setServerSearchResults(null);
      return undefined;
    }

    const onResults = ({ channelId, messages: results } = {}) => {
      if (channelId === activeChannel.id) {
        setServerSearchResults(Array.isArray(results) ? results : []);
      }
    };

    socket.on("server:channel:message:search", onResults);
    const timer = setTimeout(() => {
      socket.emit("server:channel:message:search", {
        channelId: activeChannel.id,
        q: trimmedSearch,
        limit: 50,
      });
    }, 250);

    return () => {
      clearTimeout(timer);
      socket.off("server:channel:message:search", onResults);
    };
  }, [conversationType, socket, activeChannel?.id, trimmedSearch]);

  const myId = currentUser?.id || me?.id;

  const resolveScroller = useCallback(() => {
    return getMessagesScroller(listRef.current) || getMessagesScroller(messagesEndRef.current);
  }, []);

  useLayoutEffect(() => {
    prevLastIdRef.current = null;
  }, [conversationId]);
  // Bubbles mounted in this window after a chat opens skip their enter
  // animation (see MessageBubble). Set during render so the first commit sees it.
  const quietRef = useRef({ conversationId: undefined });
  const quietUntilRef = useRef(0);
  // Newest message time the list has committed: only a row newer than that is
  // a live arrival and may animate in; older rows (a page of history loaded
  // while scrolling back) are drawn in place.
  const newestTsRef = useRef(-Infinity);
  if (quietRef.current.conversationId !== conversationId) {
    quietRef.current = { conversationId };
    newestTsRef.current = -Infinity;
    // Only when the chat opens with messages already cached; a cold open
    // keeps the fade-in for the list that arrives from the network.
    quietUntilRef.current = Array.isArray(messages) && messages.length ? nowMs() + OPEN_QUIET_MS : 0;
    // Tail first: a chat that opens with a long cached history renders the
    // newest screenful in the tap's commit (so the page transition starts
    // right away) and the older rows once the transition is over.
    quietRef.current.tail = Array.isArray(messages) && messages.length > openTailCount() && (unreadCount <= 0 || messages.length - unreadStartIndex(messages, unreadCount, myId) < openTailCount()) ? openTailCount() : 0;
  }
  const [fullFor, setFullFor] = useState(null);
  const tailLimit = quietRef.current.tail && fullFor !== conversationId && !isSearching ? quietRef.current.tail : 0;
  useEffect(() => {
    if (!tailLimit) return undefined;
    // The older rows mount once the push that brought the chat in has landed:
    // their commit (DOM, style, layout of ~50 rows) is a long task that froze
    // the slide when it fired in the middle of it.
    let cancelIdle = null;
    const id = setTimeout(() => {
      cancelIdle = whenNavMotionIdle(() => startTransition(() => setFullFor(conversationId)));
    }, OPEN_TAIL_MS);
    return () => {
      clearTimeout(id);
      cancelIdle?.();
    };
  }, [tailLimit, conversationId]);

  // Pinned-to-bottom controller (lib/stickToBottom.js): follows the scroller's
  // own size (iOS keyboard / visual viewport / composer) as well as the
  // content, so the newest messages stay visible while typing. Someone who
  // scrolled up to read history is never pulled down.
  const pinRef = useRef(null);
  const pinEnabledRef = useRef(true);
  pinEnabledRef.current = !isSearching && !loading;
  // What the last controller knew, so a re-attach (loading flip, scroller
  // swap) keeps a reader where they were instead of starting pinned.
  const pinMemoRef = useRef({ conversationId: null, pinned: true });
  const wasSearchingRef = useRef(false);
  // #04 jump-to-bottom button state (PR-7).
  const [jump, setJump] = useState({ show: false, unseen: 0 });
  // Draft A "Yumuşak kaybolma" (Dec 2026): on the desktop glass floating
  // composer the list fades out before the composer (a mask on the scroller,
  // styles/glass-desktop/floatingHeader.css), which would hide the round
  // button too, so the button becomes a pill on the composer container.
  const [jumpHost, setJumpHost] = useState(null);
  // Layout effect, declared before the messages one, so the controller exists
  // when the first messages are laid out (no flash at the top).
  useLayoutEffect(() => {
    const scroller = resolveScroller();
    if (!scroller) return undefined;
    const memo = pinMemoRef.current;
    const pin = attachStickToBottom(scroller, {
      content: listRef.current,
      enabled: () => pinEnabledRef.current,
      initialPinned: memo.conversationId === conversationId ? memo.pinned : true,
      onChange: ({ pinned, distance, unseen }) => {
        const host = floatingJumpHost(scroller);
        setJumpHost((prev) => (prev === host ? prev : host));
        const show = !pinned && (distance > JUMP_BUTTON_PX || unseen > 0);
        setJump((prev) => (prev.show === show && prev.unseen === unseen ? prev : { show, unseen }));
      },
    });
    pinRef.current = pin;
    setJumpHost(floatingJumpHost(scroller));
    return () => {
      pinMemoRef.current = { conversationId, pinned: pin ? pin.pinned : true };
      pin?.destroy();
      if (pinRef.current === pin) pinRef.current = null;
    };
  }, [conversationId, loading, resolveScroller]);
  useEffect(() => { setJump({ show: false, unseen: 0 }); }, [conversationId]);

  // "Görüldü" (messaging phase 4, lib/readReceipts): under my newest message.
  const receiptsOn = useReceiptsSetting();
  const groupIdForReads = conversationType === "group" && activeGroup?.id && !activeGroup?.removed ? activeGroup.id : null;
  const lastMessageId = Array.isArray(messages) && messages.length ? messages[messages.length - 1]?.id ?? null : null;
  const groupReads = useGroupReads({ socket, groupId: groupIdForReads, lastMessageId, enabled: receiptsOn });
  const seen = useMemo(() => {
    if (!receiptsOn || isSearching || !myId) return null;
    if (conversationType === "dm") {
      const s = dmSeen(messages, myId);
      return s ? { kind: "dm", id: s.id, at: s.at } : null;
    }
    if (groupIdForReads) {
      const g = groupSeenBy({ messages, myId, reads: groupReads, members: activeGroup?.members || [] });
      return g ? { kind: "group", ...g } : null;
    }
    return null;
  }, [receiptsOn, isSearching, myId, conversationType, messages, groupIdForReads, groupReads, activeGroup?.members]);

  // Jump to the first unread (messaging phase 4, lib/unreadJump): a pill at
  // the top while the "Yeni mesajlar" separator is above the visible area.
  const unreadSepRef = useRef(null);
  const unreadDoneRef = useRef(null); // conversationId whose separator was seen / jumped to
  const [unreadPill, setUnreadPill] = useState(false);
  const [unreadDock, setUnreadDock] = useState({ host: null, top: 8 });
  const unreadActive = (unreadCount > 0 || unreadMarked) && !isSearching && !loading;
  const markCtx = useMemo(() => (onMarkUnread ? { mark: onMarkUnread } : null), [onMarkUnread]);
  useEffect(() => {
    if (!unreadActive) { setUnreadPill(false); return undefined; }
    const scroller = resolveScroller();
    if (!scroller) return undefined;
    let raf = 0;
    const check = () => {
      raf = 0;
      const sep = unreadSepRef.current;
      // A marked chat keeps its pill (draft A) until "Okundu işaretle" or the chat is left.
      if (unreadMarked) {
        const host = scroller.closest(".main-panel");
        if (host) {
          const top = pillTopIn(host);
          setUnreadDock((prev) => (prev.host === host && prev.top === top ? prev : { host, top }));
        }
        setUnreadPill(true);
        return;
      }
      if (!sep || unreadDoneRef.current === conversationId) { setUnreadPill(false); return; }
      const above = separatorAbove({
        sepBottom: sep.getBoundingClientRect().bottom,
        scrollerTop: scroller.getBoundingClientRect().top,
        headerSpace: headerSpaceOf(scroller),
      });
      // The pill lives on the chat panel (above the phone header's scroll-edge fade), under the header.
      const host = scroller.closest(".main-panel");
      if (host) {
        const top = pillTopIn(host);
        setUnreadDock((prev) => (prev.host === host && prev.top === top ? prev : { host, top }));
      }
      if (!above) unreadDoneRef.current = conversationId;
      setUnreadPill(above);
    };
    const onScroll = () => { if (!raf) raf = requestAnimationFrame(check); };
    scroller.addEventListener("scroll", onScroll, { passive: true });
    // After the open pin and the tail render.
    const timers = [80, 400, 900].map((ms) => window.setTimeout(check, ms));
    return () => {
      scroller.removeEventListener("scroll", onScroll);
      timers.forEach((id) => window.clearTimeout(id));
      if (raf) cancelAnimationFrame(raf);
    };
  }, [unreadActive, unreadMarked, conversationId, resolveScroller]);
  const jumpToFirstUnread = useCallback(() => {
    const sep = unreadSepRef.current;
    const scroller = resolveScroller();
    if (!sep || !scroller) return false;
    pinRef.current?.suspendPin?.(1600);
    const top = jumpTarget({
      scrollTop: scroller.scrollTop,
      sepTop: sep.getBoundingClientRect().top,
      scrollerTop: scroller.getBoundingClientRect().top,
      headerSpace: headerSpaceOf(scroller),
    });
    if (typeof scroller.scrollTo === "function") scroller.scrollTo({ top, behavior: prefersReducedMotionNow() ? "auto" : "smooth" });
    else scroller.scrollTop = top;
    unreadDoneRef.current = conversationId;
    if (!unreadMarked) setUnreadPill(false);
    return true;
  }, [conversationId, resolveScroller, unreadMarked]);
  useEffect(() => {
    const onJump = () => { if (jumpToFirstUnread()) hapticLight(); };
    window.addEventListener(JUMP_UNREAD_EVENT, onJump);
    return () => window.removeEventListener(JUMP_UNREAD_EVENT, onJump);
  }, [jumpToFirstUnread]);

  useLayoutEffect(() => {
    if (loading) return;
    const msgs = Array.isArray(messages) ? messages : [];
    const prevNewest = newestTsRef.current;
    newestTsRef.current = newestTsOf(msgs, prevNewest);
    if (isSearching) return;
    const pin = pinRef.current;
    if (!pin) return;

    const last = msgs[msgs.length - 1];
    const lastId = last?.id ?? null;
    const prevLastId = prevLastIdRef.current;
    prevLastIdRef.current = lastId;

    const lastIsOwn = Boolean(last) && (
      last.from?.id === myId
      || last.sender_id === myId
      || last.userId === myId
      || String(last.id || "").startsWith("temp-")
    );

    const appended = lastId !== prevLastId;
    const searchEnded = wasSearchingRef.current;
    wasSearchingRef.current = false;
    // A message I just sent (not the server copy of it, not the new last row
    // after a delete) rises from the composer: measure how far the re-pin
    // scrolls and slide the list by it (lib/listMotion risePlan).
    const rising = lastIsOwn && appended && prevLastId != null && !last.clientKey
      && (String(lastId).startsWith("temp-") || messageTs(last) > prevNewest) && !motionReduced();
    const scroller = rising ? resolveScroller() : null;
    const before = scroller ? scroller.scrollTop : 0;
    // In-place updates (reaction, edit, delivered) keep the same last id and
    // must never scroll (PR-7). Leaving search returns to the newest message.
    pin.onMessages({
      own: lastIsOwn && appended,
      initial: prevLastId == null || searchEnded,
      appended: appended && prevLastId != null,
    });
    if (scroller && listRef.current) {
      try {
        const wrap = listRef.current.querySelector(`[data-message-id="${cssEscapeId(lastId)}"]`)?.closest(".message-swipe-wrap") || null;
        const plan = risePlan({ scrolled: scroller.scrollTop - before, bubbleHeight: wrap ? wrap.getBoundingClientRect().height : 0 });
        riseMessage(listRef.current, wrap, plan);
      } catch { /* motion never breaks the list */ }
    }
  }, [messages, loading, isSearching, myId]);
  useEffect(() => { if (isSearching) wasSearchingRef.current = true; }, [isSearching]);

  const searchedMessages = useMemo(() => {
    const msgs = Array.isArray(messages) ? messages : [];
    if (!isSearching) return tailLimit && msgs.length > tailLimit ? msgs.slice(-tailLimit) : msgs;

    if (conversationType === "server" && trimmedSearch.length >= 2 && serverSearchResults?.length) {
      return serverSearchResults;
    }

    const needle = trimmedSearch.toLowerCase();
    return msgs.filter((m) => typeof m?.text === "string" && m.text.toLowerCase().includes(needle));
  }, [messages, isSearching, trimmedSearch, conversationType, serverSearchResults, tailLimit]);

  // A deleted message fades out where it was while the rows around it slide
  // into the gap (hooks/useListMotion; transform / opacity only). New
  // messages keep their own entrance (MessageBubble, riseMessage above).
  const motionKeys = useMemo(() => searchedMessages.map((m) => m?.id), [searchedMessages]);
  const syncPin = useCallback(() => pinRef.current?.sync?.(), []);
  useListMotion(listRef, motionKeys, {
    enabled: !isSearching && !loading,
    stagger: false,
    enter: false,
    nested: ".message-swipe-wrap",
    resetKey: conversationId,
    when: onlyRemovals,
    beforeMeasure: syncPin,
  });

  const groupedMessages = useMemo(() => {
    const msgs = searchedMessages;
    if (!msgs.length) return [];

    const grouped = [];
    let currentGroup = null;
    // My own replies after their first unread message are not unread: walk over them.
    // A mark (draft A) puts the line above its message when that one is loaded.
    const unreadStart = isSearching ? -1 : unreadFromId ? separatorIndex(msgs, unreadFromId, unreadStartIndex(msgs, unreadCount, myId)) : unreadStartIndex(msgs, unreadCount, myId);
    const todayKey = dayKeyOf(new Date().toISOString());

    const flush = () => {
      if (currentGroup) {
        grouped.push(currentGroup);
        currentGroup = null;
      }
    };

    msgs.forEach((msg, index) => {
      const dayKey = dayKeyOf(msg?.timestamp);
      const prevDay = index > 0 ? dayKeyOf(msgs[index - 1]?.timestamp) : null;
      if (dayKey && dayKey !== prevDay) {
        flush();
        grouped.push({
          isDaySep: true,
          isToday: dayKey === todayKey,
          label: formatDayLabel(msg.timestamp, t),
          id: `day-${dayKey}-${index}`,
        });
      }

      if (index === unreadStart) {
        flush();
        grouped.push({ isUnreadSep: true, marked: Boolean(unreadFromId), id: `unread-${index}` });
      }

      // Call summary and active call bubbles break grouping, render standalone
      // Also recover legacy rows that were stored/rendered as raw JSON text.
      // DM rows are tagged type "call_summary" with the numbers in the JSON
      // text, always merge it in (see lib/callSummary.js).
      const summaryMsg = resolveCallSummary(msg) || msg;

      if (summaryMsg.type === "call_summary") {
        flush();
        grouped.push({ isSummary: true, summary: summaryMsg, id: summaryMsg.id });
        return;
      }
      // Member removed / left: centered system row, never grouped.
      if (msg.type === "member_removed" || msg.type === "member_left") {
        flush();
        grouped.push({ isMemberEvent: true, eventMsg: msg, id: msg.id });
        return;
      }
      // Arkadaşlık yıl dönümü: a Kutla token is its own "kutladı" row (1:1 DMs only).
      const anniv = activeDmUser && !msg.mediaUrl && !msg.media_url ? parseAnnivToken(msg.text) : null;
      if (anniv) {
        flush();
        grouped.push({ isAnniv: true, annivMsg: msg, token: anniv, id: msg.id });
        return;
      }
      if (msg.type === "active_call") {
        flush();
        grouped.push({ isActiveBanner: true, banner: msg, id: msg.id });
        return;
      }
      // Native iOS: casino boards, slash results, and result embeds are not shown.
      if (casinoHiddenOnThisDevice() && isCasinoChatMessage(msg)) {
        flush();
        return;
      }
      // Game messages render standalone (no grouping)
      if (msg.isGameMessage || msg.type?.startsWith("game_")) {
        flush();
        grouped.push({ isGame: true, gameMsg: msg, id: msg.id });
        return;
      }

      const prevMsg = msgs[index - 1];
      const crossedDay = Boolean(dayKey && prevDay && dayKey !== prevDay);
      const crossedUnread = index === unreadStart;
      const isSameSender = prevMsg?.from?.id === msg.from?.id && prevMsg?.type !== "call_summary";
      const timeDiff = prevMsg
        ? (parseAppDate(msg.timestamp)?.getTime() || 0) - (parseAppDate(prevMsg.timestamp)?.getTime() || 0)
        : Infinity;
      const isCompact =
        isSameSender && timeDiff < 5 * 60 * 1000 && !crossedDay && !crossedUnread;

      if (isCompact && currentGroup) {
        currentGroup.messages.push(msg);
      } else {
        flush();
        currentGroup = { user: msg.from, messages: [msg], isCompact: false };
      }
    });

    flush();
    return grouped;
  }, [searchedMessages, unreadCount, unreadFromId, isSearching, t, myId, activeDmUser]);

  // Roving focus over the bubbles (DOM only, so no bubble re-renders): one bubble is in
  // the Tab order, the newest unless focus is already in the list. Runs only when the
  // rendered bubbles can change (not on every typing / hover / presence render, where it
  // walked every bubble of a long chat).
  useEffect(() => {
    const list = listRef.current;
    if (!list) return;
    const current = list.querySelector('.message-bubble[tabindex="0"]');
    if (current && list.contains(document.activeElement)) return;
    const bubbles = list.querySelectorAll(".message-bubble[tabindex]");
    if (!bubbles.length) return;
    const newest = bubbles[bubbles.length - 1];
    if (current === newest) return;
    if (current) current.tabIndex = -1;
    newest.tabIndex = 0;
  }, [groupedMessages, revealedBlocked, loading]);
  const onBubbleArrows = useCallback((e) => {
    const bubble = e.target;
    if (!bubble?.classList?.contains("message-bubble") || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (!["ArrowUp", "ArrowDown", "Home", "End"].includes(e.key)) return;
    const all = [...(listRef.current?.querySelectorAll(".message-bubble[tabindex]") || [])];
    const i = all.indexOf(bubble);
    if (i < 0) return;
    e.preventDefault();
    const j = e.key === "ArrowUp" ? i - 1 : e.key === "ArrowDown" ? i + 1 : e.key === "Home" ? 0 : all.length - 1;
    const next = all[Math.max(0, Math.min(all.length - 1, j))];
    if (!next || next === bubble) return;
    bubble.tabIndex = -1;
    next.tabIndex = 0;
    next.focus();
  }, []);

  // New incoming messages are read out politely ("Ayse: text"); never my own, never the
  // history that loads when a chat opens or scrolls back. Written to the DOM, no re-render.
  const liveRef = useRef(null);
  const newsRef = useRef({ conversationId: null, lastId: null });
  useEffect(() => {
    const msgs = Array.isArray(messages) ? messages : [];
    const last = msgs[msgs.length - 1];
    const lastId = last?.id ?? null;
    const prev = newsRef.current;
    newsRef.current = { conversationId, lastId };
    if (loading || isSearching || prev.conversationId !== conversationId) return;
    if (prev.lastId == null || lastId == null || lastId === prev.lastId) return;
    if (!msgs.some((m) => m?.id === prev.lastId) || ownMessage(last, myId)) return;
    const el = liveRef.current;
    if (!el) return;
    // Only people's messages (no call summaries, member events or game boards).
    const kind = String(last.type || "");
    if (!last.from?.id || last.isGameMessage || /^(call_summary|member_removed|member_left|active_call|game_)/.test(kind)) return;
    const who = resolveDisplayName(senderFor(last.from)) || last.from?.username || "";
    let body = isPokeMessage(last) ? t("dms.poke.preview") : typeof last.text === "string" && last.text.trim()
      ? displayText(plainText(last.text, { mask: t("spo.label") })).replace(/\s+/g, " ").trim()
      : mediaTypeLabel(last.mediaType || last.media_type, t) || "";
    if (body.length > NEWS_MAX) body = `${body.slice(0, NEWS_MAX - 1)}\u2026`;
    const line = t("a11y.chat.newMessage", { name: who, text: body });
    // Cleared first so the same text twice in a row is still announced.
    el.textContent = "";
    requestAnimationFrame(() => { if (liveRef.current === el) el.textContent = line; });
  }, [messages, conversationId, loading, isSearching, myId, senderFor, t]);

  // Doğum günü (draft B): the friend's birthday card, once a day in this chat, after the messages
  // that were there when the chat was first opened that day.
  const bdayPeerId = conversationType === "dm" && activeDmUser?.id ? String(activeDmUser.id) : null;
  const bdayToday = useBirthdayToday(bdayPeerId);
  const bdayAnchor = useMemo(
    () => (bdayToday && bdayPeerId && typeof window !== "undefined" ? cardAnchor(bdayPeerId, birthdayDay(), Date.now(), bdayStorage) : null),
    [bdayToday, bdayPeerId]
  );
  const bdayAfter = useMemo(() => {
    if (bdayAnchor == null) return null;
    const times = groupedMessages.map((g) => {
      const m = g.messages?.[0] || g.eventMsg || g.gameMsg || null;
      const ts = m?.timestamp || m?.created_at || null;
      return ts ? Date.parse(ts) : NaN;
    });
    return insertAfterIndex(times, bdayAnchor);
  }, [bdayAnchor, groupedMessages]);
  const bdayPhone = typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(max-width: 768px)").matches;
  const bdayCard = bdayAfter != null && !isSearching ? (
    <Suspense key="bday-card" fallback={null}>
      <BirthdayDmCard ownerId={bdayPeerId} phone={bdayPhone} />
    </Suspense>
  ) : null;

  if (loading && loadError) {
    return (
      <div className="message-list is-load-error" ref={listRef} role="alert">
        <EmptyState
          className="is-compact"
          illustration="none"
          icon={AlertCircle}
          title={t("uah.dm.errorTitle")}
          body={t("uah.dm.errorBody")}
          primary={onRetryLoad ? { label: t("Try again"), icon: RefreshCw, action: onRetryLoad } : undefined}
        />
      </div>
    );
  }

  if (loading) {
    return (
      <div className="message-list is-loading-skeleton" ref={listRef} aria-busy="true">
        <MessageSkeleton count={8} />
      </div>
    );
  }

  // Voice notes of this chat that are still uploading or failed (draft A): under
  // the last message, also on an empty chat's start block.
  const voiceOutboxKey = isSearching ? null : draftKeyFor({
    dmUserId: activeDmUser?.id,
    groupId: activeGroup?.id,
    channelId: activeChannel?.id,
  });
  const voiceOutbox = voiceOutboxKey ? <VoiceOutbox convKey={voiceOutboxKey} /> : null;

  // UI audit #144 / 2026-11 owner request: an empty text channel, DM or group opens
  // on its start block (ConversationStart), centred in the free space of the list.
  if (activeChannel?.id && !isSearching && groupedMessages.length === 0) {
    const channelName = channelDisplayName(activeChannel);
    const startFallback = channelTopicText(activeChannel, t) || t("This is the start of the #{channel} channel.", { channel: channelName });
    return (
      <div className="message-list is-conv-start" ref={listRef}>
        <ConversationStart
          variant="channel"
          media={<ChannelTile />}
          title={t("Welcome to #{channel}", { channel: channelName })}
          body={<TopicWithToggle channel={activeChannel} sourceLocale={activeServer?.l10n?.sourceLocale} fallback={startFallback} />}
        />
        {voiceOutbox}
      </div>
    );
  }

  if (!activeChannel?.id && (activeDmUser || activeGroup) && !isSearching && groupedMessages.length === 0) {
    const start = conversationStart || {};
    const sayHi = start.onSayHi
      ? { id: "hello", label: t("Say hi"), icon: HandWaving, onClick: start.onSayHi, primary: true }
      : null;
    const call = start.onCall ? { id: "call", label: t("Voice call"), icon: Phone, onClick: start.onCall } : null;
    if (activeDmUser) {
      const peer = senderFor(activeDmUser) || activeDmUser;
      const name = resolveDisplayName(peer) || peer.username || "";
      return (
        <div className="message-list is-conv-start" ref={listRef}>
          <ConversationStart
            variant="dm"
            media={<Avatar user={peer} name={name} size={96} loading="eager" />}
            title={name}
            handle={peer.username ? `@${peer.username}` : null}
            body={t("This is the beginning of your conversation with {name}.", { name })}
            actions={[
              sayHi,
              call,
              start.onProfile ? { id: "profile", label: t("View profile"), icon: User, onClick: start.onProfile } : null,
            ]}
          />
          {bdayCard}
          {voiceOutbox}
        </div>
      );
    }
    const groupName = activeGroup.name || "";
    const memberCount = Number(activeGroup.memberCount) || activeGroup.members?.length || activeGroup.memberIds?.length || 0;
    return (
      <div className="message-list is-conv-start" ref={listRef}>
        <ConversationStart
          variant="group"
          media={<GroupIcon group={activeGroup} size={96} radius={48} />}
          title={groupName}
          handle={memberCount ? t("{count} members", { count: memberCount }) : null}
          body={t("This is the beginning of the {name} group.", { name: groupName })}
          actions={[
            sayHi,
            start.onAddPeople ? { id: "add", label: t("Add people"), icon: UserPlus, onClick: start.onAddPeople } : null,
            call,
          ]}
        />
        {voiceOutbox}
      </div>
    );
  }

  if (isSearching && groupedMessages.length === 0) {
    return (
      <div className="message-list" ref={listRef}>
        <div className="message-search-empty">
          <span>{t('No messages match "{query}"', { query: trimmedSearch })}</span>
        </div>
      </div>
    );
  }

  return (
    <MediaGalleryContext.Provider value={galleryItems}>
    <SenderLookupContext.Provider value={senderFor}>
    <PinControlContext.Provider value={pinRef}>
    <div className="message-list" ref={listRef} onClickCapture={onMentionActivate} onKeyDownCapture={onMentionActivate} onKeyDown={onBubbleArrows}>
      <div className="a11y-sr" ref={liveRef} aria-live="polite" aria-atomic="true" />
      {isSearching && (
        <div className="message-search-result-count">
          {t("chatx.matchingMessages", { count: groupedMessages.reduce((n, g) => n + (g.messages?.length || (g.isSummary || g.isGame || g.isActiveBanner ? 1 : 0)), 0) })}
        </div>
      )}
      <MarkUnreadContext.Provider value={markCtx}>
      {withBirthdayCard(groupedMessages.map((group, groupIndex) => {
        if (group.isDaySep) {
          const sep = (
            <div key={group.id || `day-${groupIndex}`} className="message-day-sep">
              <span>{group.label}</span>
            </div>
          );
          if (!(group.isToday && anniversaryCard && !isSearching)) return sep;
          return (
            <Fragment key={group.id || `day-${groupIndex}`}>
              {sep}
              {anniversaryCard}
            </Fragment>
          );
        }
        if (group.isAnniv) {
          const m = group.annivMsg;
          return (
            <AnniversarySent
              key={group.id || `anniv-${groupIndex}`}
              token={group.token}
              sender={senderFor(m.from)}
              me={senderFor(currentUser || me)}
              peer={senderFor(activeDmUser)}
              timestamp={m.timestamp}
            />
          );
        }
        if (group.isUnreadSep) {
          return (
            <div key={group.id || `unread-${groupIndex}`} ref={unreadSepRef} className={`message-unread-sep${group.marked ? " is-marked" : ""}`} data-testid={group.marked ? "mku-line" : undefined}>
              <span>{t("New messages")}</span>
            </div>
          );
        }
        if (group.isSummary) {
          return <CallSummaryBubble key={group.id || `summary-${groupIndex}`} summary={group.summary} />;
        }
        if (group.isMemberEvent) {
          return (
            <GroupMemberEventRow
              key={group.id || `member-event-${groupIndex}`}
              event={memberEventFromMessage(group.eventMsg, { meId: myId, members: activeGroup?.members })}
              timestamp={group.eventMsg.timestamp}
            />
          );
        }
        if (group.isActiveBanner) {
          return (
            <ActiveCallBanner
              key={group.id || `active-call-${groupIndex}`}
              banner={group.banner}
              onJoin={onJoinActiveCall}
              onDismiss={onDismissActiveBanner}
            />
          );
        }
        if (group.isGame) {
          return (
            <GameMessageBubble
              key={group.id || `game-${groupIndex}`}
              message={group.gameMsg}
              isOwn={group.gameMsg.from?.id === currentUser?.id}
              currentUserId={currentUser?.id}
              socket={socket}
              onGameAction={() => {}}
            />
          );
        }

        const groupKey = group.messages?.[0]?.id || group.id || `msg-group-${groupIndex}`;
        if (
          group.user?.id &&
          group.user.id !== currentUser?.id &&
          blockedIds.has(String(group.user.id)) &&
          !revealedBlocked.has(groupKey)
        ) {
          const n = group.messages?.length || 1;
          return (
            <div key={`blocked-${groupKey}`} className="msg-blocked-collapsed" role="note">
              <span>
                {t("chatx.blockedMessages", { count: n })}
              </span>
              <button
                type="button"
                onClick={() =>
                  setRevealedBlocked((prev) => {
                    const next = new Set(prev);
                    next.add(groupKey);
                    return next;
                  })
                }
              >
                {t("Show")}
              </button>
            </div>
          );
        }

        const isOwn = group.user?.id === currentUser?.id;
        const avatarUser = avatarUserFor(group.user);

        return (
          <div
            key={group.messages?.[0]?.id || group.id || `msg-group-${groupIndex}`}
            className={`message-group is-left ${isOwn ? "is-mine" : ""}`}
          >
            {!group.isCompact && (
              <MessageGroupHeader
                avatarUser={avatarUser}
                timestamp={group.messages[0]?.timestamp}
                glassUi={glassUi}
                onOpenProfile={openProfileFor}
                onShowHover={showHoverCardFor}
                scheduleHoverClose={scheduleHoverClose}
              />
            )}

            <div className="message-content-wrapper">
              {group.messages.map((msg) => {
                const ts = parseAppDate(msg.timestamp || msg.created_at)?.getTime?.() || 0;
                const isFresh =
                  String(msg.id || "").startsWith("temp-") ||
                  (ts > 0 && Date.now() - ts < 2800);
                // Newer than anything the list had: a live arrival, not a page
                // of history loaded while scrolling back.
                const isLive = ts > newestTsRef.current;
                return (
                <Fragment key={msg.id}>
                <MessageBubble
                  message={msg}
                  isOwn={isOwn}
                  isCompact={group.isCompact}
                  isFresh={isFresh}
                  isLive={isLive}
                  quietUntil={quietUntilRef.current}
                  currentUserId={currentUser?.id || me?.id}
                  socket={socket}
                  conversationType={conversationType}
                  conversationId={conversationId}
                  serverId={serverId}
                  serverL10n={serverL10nBlock}
                  serverNameOriginal={serverNameOriginal}
                  serverNameShown={serverNameShown}
                  canManageMessages={canManageMessages}
                  onReply={onReply}
                  onStartEdit={onStartEdit}
                  editingMessageId={editingMessageId}
                  onReport={setReportTarget}
                  highlight={trimmedSearch}
                  onOpenPollVoters={setVotersPoll}
                  onEditPoll={setEditPoll}
                  appActions={appActions}
                  compactCards={compactCards}
                  chatBubbleKey={
                    isOwn
                      ? me?.equippedChatBubble?.effect_key || avatarUser?.equippedChatBubble?.effect_key || null
                      : avatarUser?.equippedChatBubble?.effect_key || null
                  }
                  /* The burst plays when MY reaction lands, on any message (not only my own,
                     and never the author's burst): it is the reactor's cosmetic. */
                  reactionBurstKey={me?.equippedReactionBurst?.effect_key || currentUser?.equippedReactionBurst?.effect_key || null}
                  pokePeer={conversationType === "dm" && isPokeMessage(msg) ? activeDmUser : null}
                />
                {seen && seen.id === msg.id ? <SeenLine seen={seen} t={t} /> : null}
                </Fragment>
              );
              })}
            </div>
          </div>
        );
      }), bdayAfter, bdayCard)}
      {anniversaryCard && !isSearching && !groupedMessages.some((g) => g.isDaySep && g.isToday) ? anniversaryCard : null}
      </MarkUnreadContext.Provider>
      {voiceOutbox}
      <div ref={messagesEndRef} className="message-list-end" />

      {/* Jump to the first unread (messaging phase 4): on the chat panel, just under the header. */}
      {unreadDock.host && unreadActive ? createPortal(
      <div className="msg-unread-dock" style={{ top: unreadDock.top }}>
        <AnimatePresence>
          {unreadPill && unreadMarked ? (
            <motion.div
              key="mku-pill"
              initial={prefersReducedMotionNow() ? { opacity: 0 } : { opacity: 0, y: -8, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={prefersReducedMotionNow() ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.96 }}
              transition={prefersReducedMotionNow() ? REDUCED_MOTION_FADE : framerSpring(SPRINGS.default)}
              style={{ position: "absolute", top: 0, display: "flex", justifyContent: "center" }}
            >
              <MarkUnreadPill
                count={Math.max(1, unreadCount)}
                since={unreadSince}
                t={t}
                onJump={() => { hapticLight(); jumpToFirstUnread(); }}
                onRead={() => { hapticLight(); onMarkRead?.(); }}
              />
            </motion.div>
          ) : unreadPill ? (
            <motion.div
              key="unread-pill"
              className="msg-unread-pill g-glass g-heavy"
              role="status"
              initial={prefersReducedMotionNow() ? { opacity: 0 } : { opacity: 0, y: -8, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={prefersReducedMotionNow() ? { opacity: 0 } : { opacity: 0, y: -6, scale: 0.96 }}
              transition={prefersReducedMotionNow() ? REDUCED_MOTION_FADE : framerSpring(SPRINGS.default)}
            >
              <button type="button" className="msg-unread-jump" onClick={() => { hapticLight(); jumpToFirstUnread(); }}>
                <ChevronUp size={16} aria-hidden="true" />
                <span className="msg-unread-count">{t("msg4.unread.pill", { count: unreadCount })}</span>
                <span className="msg-unread-go">{t("msg4.unread.jump")}</span>
              </button>
              <button
                type="button"
                className="msg-unread-close"
                aria-label={t("msg4.unread.dismiss")}
                title={t("msg4.unread.dismiss")}
                onClick={() => { unreadDoneRef.current = conversationId; setUnreadPill(false); }}
              >
                <X size={14} aria-hidden="true" />
              </button>
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>,
      unreadDock.host) : null}
      {/* Draft A: desktop glass floating composer -> pill centred above the composer. */}
      {jumpHost && jumpHost.isConnected ? createPortal(
        <AnimatePresence>
          {jump.show && !isSearching ? (
            <motion.button
              key="jump-pill"
              type="button"
              className="msg-jump-pill"
              data-testid="msg-jump-pill"
              aria-label={jump.unseen > 0 ? t("chatx.newMessagesJump", { count: jump.unseen }) : t("Scroll to bottom")}
              initial={prefersReducedMotionNow() ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={prefersReducedMotionNow() ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.94 }}
              transition={prefersReducedMotionNow() ? REDUCED_MOTION_FADE : framerSpring(SPRINGS.default)}
              whileTap={{ scale: 0.96 }}
              onClick={() => {
                hapticLight();
                pinRef.current?.jumpToBottom?.();
              }}
            >
              <ChevronDown size={16} aria-hidden="true" />
              <span className="msg-jump-pill-label">
                {(() => { const l = jumpPillLabel(jump.unseen); return t(l.key, l.vars); })()}
              </span>
            </motion.button>
          ) : null}
        </AnimatePresence>,
        jumpHost,
      ) : (
      <>
      {/* #04 jump to the newest message (PR-7): sticky at the scroller's
          bottom edge, so it rides with the composer and the keyboard. */}
      <div className="msg-jump-dock">
        <AnimatePresence>
          {jump.show && !isSearching ? (
            <motion.button
              key="jump"
              type="button"
              className="msg-jump-btn g-glass g-heavy"
              aria-label={jump.unseen > 0 ? t("chatx.newMessagesJump", { count: jump.unseen }) : t("Scroll to bottom")}
              initial={prefersReducedMotionNow() ? { opacity: 0 } : { opacity: 0, scale: 0.85, y: 10, ...motionBlur(6) }}
              animate={{ opacity: 1, scale: 1, y: 0, ...motionBlur(0) }}
              exit={prefersReducedMotionNow() ? { opacity: 0 } : { opacity: 0, scale: 0.85, y: 10, ...motionBlur(6) }}
              transition={prefersReducedMotionNow() ? REDUCED_MOTION_FADE : framerSpring(SPRINGS.default)}
              whileTap={{ scale: 0.96 }}
              onClick={() => {
                hapticLight();
                pinRef.current?.jumpToBottom?.();
              }}
            >
              <ChevronDown size={22} />
              {jump.unseen > 0 ? (
                <span className="msg-jump-count">{jump.unseen > 99 ? "99+" : jump.unseen}</span>
              ) : null}
            </motion.button>
          ) : null}
        </AnimatePresence>
      </div>
      </>
      )}

      {hoverUser && hoverPos && (
        <UserHoverCard
          user={hoverUser}
          anchor={hoverPos}
          onPointerEnter={cancelHoverClose}
          onPointerLeave={scheduleHoverClose}
          onClose={closeHoverNow}
          onOpenProfile={(u) => {
            closeHoverNow();
            if (u?.id) setProfileTarget(u);
          }}
        />
      )}

      <AnimatePresence>
        {votersPoll ? (
          <VotersSheet key="voters" poll={votersPoll} currentUserId={currentUser?.id || me?.id} onClose={() => setVotersPoll(null)} />
        ) : null}
        {editPoll ? (
          <PollCreateSheet
            key="edit"
            compact={compactCards}
            initial={editPoll}
            onClose={() => setEditPoll(null)}
            onSubmit={async (poll) => {
              const res = await editPollNow(editPoll, poll);
              if (res?.ok) setEditPoll(null);
              return res;
            }}
          />
        ) : null}
      </AnimatePresence>

      <UserProfileModal
        open={!!profileTarget}
        onClose={() => setProfileTarget(null)}
        plusServer={serverId ? { id: serverId, name: activeServer?.name || "" } : null}
        userId={profileTarget?.id}
        username={profileTarget?.username}
        displayName={profileTarget ? resolveDisplayName(profileTarget) : undefined}
        avatarUrl={pickAvatarUrl(profileTarget)}
        createdAt={profileTarget?.createdAt || profileTarget?.created_at || null}
        me={me}
        friends={friends}
        onlineUsers={onlineUsers}
        onStartDm={onStartDm}
        onStartCall={onStartCall}
      />
      <ReportUserModal
        open={!!reportTarget}
        onClose={() => setReportTarget(null)}
        targetId={reportTarget?.id}
        targetUsername={reportTarget?.username}
        targetDisplayName={reportTarget ? resolveDisplayName(senderFor(reportTarget) || reportTarget) : undefined}
        targetUser={reportTarget ? senderFor(reportTarget) || reportTarget : null}
        snippet={reportTarget?.snippet}
        contextType={reportTarget?.contextType || conversationType}
        contextId={reportTarget?.contextId}
        occurredAt={reportTarget?.occurredAt}
      />
    </div>
    </PinControlContext.Provider>
    </SenderLookupContext.Provider>
    </MediaGalleryContext.Provider>
  );
}

function MessageBubbleView({
  message,
  isOwn,
  isCompact,
  isFresh = false,
  isLive = true,
  quietUntil = 0,
  currentUserId,
  socket,
  conversationType,
  conversationId,
  serverId = null,
  serverL10n = null,
  serverNameOriginal = "",
  serverNameShown = "",
  canManageMessages = false,
  onReply,
  onStartEdit,
  editingMessageId = null,
  onReport,
  onOpenPollVoters,
  onEditPoll,
  appActions,
  compactCards = false,
  highlight = "",
  chatBubbleKey = null,
  reactionBurstKey = null,
  pokePeer = null,
}) {
  countBubbleRender();
  const t = useT();
  const { toast } = useToast();
  const glass = useGlassUi();
  // History that is already there when a chat opens is drawn in place: 50
  // bubble enter animations ran on the main thread while the page slid in.
  // Messages that arrive later (or were just sent) still animate in, once:
  // the server copy of a row you sent (clientKey, lib/liveMessageMerge)
  // takes the optimistic bubble's place without a second entrance.
  // History loaded while scrolling back (not live) is drawn in place too.
  const [animateIn] = useState(() => !message?.clientKey && (isFresh || (isLive && nowMs() > quietUntil)));
  // A mouse-only device (desktop/Electron) has no swipe-to-reply: framer's drag
  // would set user-select:none on the bubble and a double click on the text
  // could never select the word (A2). Touch devices keep the swipe.
  const mouseOnly = useMemo(() => {
    if (typeof window === "undefined" || !window.matchMedia) return false;
    return window.matchMedia("(pointer: fine)").matches && !window.matchMedia("(any-pointer: coarse)").matches;
  }, []);
  const bubbleRef = useRef(null);
  // Message translation in place (draft A): toolbar, menus and the bubble body below.
  const tr = useMessageTranslation({ message, isOwn, conversationType, conversationId, serverId, currentUserId, bubbleRef });
  const pressDetach = useRef(null);
  const pressGate = useRef(null);
  if (!pressGate.current) pressGate.current = createMediaPressGate();
  const suppressMediaClickUntil = useRef(0);
  const [menuOpen, setMenuOpen] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  // Desktop: "+" in the reaction pill opens the full grid; "⋯" opens the rest of the actions.
  const [fullPicker, setFullPicker] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  // The "⋯" menu renders in document.body (overlay rule): its node and placement.
  const moreRef = useRef(null);
  const moreFocusRef = useRef(false);
  const [morePos, setMorePos] = useState(null);
  const [ctxMenu, setCtxMenu] = useState(null); // desktop right-click: { x, y, rect }
  const [rxHover, setRxHover] = useState(-1);
  useEffect(() => {
    if (!menuOpen) { setFullPicker(false); setMoreOpen(false); setRxHover(-1); }
  }, [menuOpen]);
  useEffect(() => {
    if (!pickerOpen) { setFullPicker(false); setRxHover(-1); }
  }, [pickerOpen]);
  // iOS long-press "More reactions": full emoji sheet replaces the overlay.
  const [emojiSheetOpen, setEmojiSheetOpen] = useState(false);
  const [swiping, setSwiping] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editDraft, setEditDraft] = useState(() => decodeRoleMentions(message.text || "").text);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const hideTimer = useRef(null);
  const mediaTypeNorm = String(message.mediaType || "").toLowerCase();
  const rawMediaUrl = message.mediaUrl || message.media_url || "";
  const { url: mediaUrl, onMediaError } = usePrivateMediaUrl(rawMediaUrl);
  const mediaPreview = visualMediaPreview(message);
  const isVisualMedia = Boolean(mediaPreview);
  const isGif = Boolean(mediaPreview?.isGif);
  // Spoiler picture / video (draft A): blurred with the SPOILER chip until opened on this device.
  useSyncExternalStore(subscribeSpoilers, spoilersVersion, spoilersVersion);
  const mediaSpoilerKey = message?.id ? spoilerKey(String(message.id), "media") : "";
  const [mediaSpoilerLocal, setMediaSpoilerLocal] = useState(false);
  const mediaSpoilerHidden = isMediaSpoiler(message) && !(mediaSpoilerKey ? isRevealed(mediaSpoilerKey) : mediaSpoilerLocal);
  const openMediaSpoiler = () => {
    if (mediaSpoilerKey) revealSpoiler(mediaSpoilerKey);
    else setMediaSpoilerLocal(true);
  };
  // A Descall sticker (messaging phase 4): the whole text is one sticker token, drawn large without a bubble.
  const sticker = !message.mediaUrl && !message.media_url ? stickerOf(message.text) : null;
  // A server sticker `<sticker:name:id>`: drawn only in a channel of its own server; an unknown or
  // deleted one falls through to text (MessageContent shows `:name:`).
  const emojiServerId = conversationType === "server" ? serverId : null;
  useSyncExternalStore(subscribeServerExpressions, serverExpressionsVersion, serverExpressionsVersion);
  // Descall+ senders may post stickers of their other servers (also in DMs and groups).
  if (!sticker && !message.mediaUrl && !message.media_url && String(message.text || "").startsWith("<sticker:")) ensureServerExpressionBase();
  const serverStickerHit = !sticker && !message.mediaUrl && !message.media_url ? serverStickerOf(message.text, emojiServerId, resolveStickerAnywhere) : null;
  const serverSticker = serverStickerHit?.sticker || null;
  // A shared badge card (Rozet kazandın › Sohbete gönder): drawn only when the sender owns that badge.
  const badgeShare = !sticker && !serverSticker && !message.mediaUrl && !message.media_url ? parseBadgeShare(message.text) : null;
  const mediaOnly = (isVisualMedia && !String(message.text || "").trim()) || Boolean(sticker) || Boolean(serverSticker);
  // A file with no caption: the bubble itself is the file card (no card inside a card).
  const fileOnly = Boolean(rawMediaUrl) && (mediaTypeNorm === "document" || mediaTypeNorm === "file") && !String(message.text || "").trim();
  const isPollV2 = mediaTypeNorm === "poll_v2";
  // Chat mini games (draft A "Sohbet kartı"): the card is the whole row, never a bubble.
  const isGameCard = isGameMessage(message);
  // DM serisi "Dürt": a text-less DM row drawn as the poke card (never an empty bubble).
  const isPoke = mediaTypeNorm === "poke";
  // Doğum günü: a "Kutlama kartı" DM (server made, media_type birthday_card) is its own card.
  const isBirthdayCard = mediaTypeNorm === "birthday_card";
  // Frameless media (Dec 2026, owner rule): photos, GIFs, videos, voice notes, poke cards and
  // stickers never sit in a bubble frame; only text does. A photo / video with a caption = the
  // media frameless, then the caption in its own text bubble under it (`.message-caption`).
  const isVideoMedia = Boolean(rawMediaUrl) && mediaTypeNorm === "video";
  const isVoiceMedia = Boolean(rawMediaUrl) && (mediaTypeNorm === "audio" || mediaTypeNorm === "voice");
  const mediaCaption = (isVisualMedia || isVideoMedia) && Boolean(String(message.text || "").trim());
  // A story reaction DM (in-app stories) has no text: its card is the whole row, never an empty bubble.
  // A mention / voice-join card (draft A "Mini hikâye") carries a readable text only for older
  // apps: the card replaces it here too (lib/stories/dmCard.js hidesText).
  const storyMarkOf = storyReplyOf(message.replyTo || message.reply_to);
  const storyCardText = Boolean(storyMarkOf) && storyHidesText(storyMarkOf);
  const storyReactOnly = (!String(message.text || "").trim() && Boolean(storyMarkOf?.reaction)) || storyCardText;
  // A story reply with text from someone wearing a catalog bubble (19 Dec 2026, owner screenshot:
  // the Eclipse skin turned the whole card into a big black box): the card shows a story picture,
  // and cosmetic bubbles never frame media, so the card sits frameless and only the text wears the
  // skin in its own caption bubble (same as a photo with a caption). Default bubbles keep the
  // card inside the bubble (draft A).
  const storyCaption = Boolean(storyMarkOf) && Boolean(chatBubbleKey) && !storyCardText && Boolean(String(message.text || "").trim()) && !rawMediaUrl;
  const frameless = storyReactOnly || storyCaption || isGameCard || isPoke || isBirthdayCard || Boolean(sticker) || Boolean(serverSticker) || isVisualMedia || isVideoMedia || isVoiceMedia;
  // Seen ticks of a photo / video ride on the media (pill) or in its caption bubble.
  const metaOnMedia = isVisualMedia || isVideoMedia;
  const isPollEnd = mediaTypeNorm === "poll_end";
  const isLegacyPoll = mediaTypeNorm === "poll" || isLegacyPollText(message.text);
  const appCard = message.embed && typeof message.embed === "object" && message.embed.card ? message.embed : null;
  const hasCard = isPollV2 || isGameCard || Boolean(appCard) || isLegacyPoll;
  const hasSlashEmbed = Boolean(message.embed && typeof message.embed === "object") || hasCard;
  const x = useMotionValue(0);
  // Entrance scale grows from the bubble's bottom-left corner (rows are left aligned).
  const bubbleStyle = useMemo(() => ({ x, transformOrigin: "0% 100%" }), [x]);
  // Set after the first paint: a reaction row that appears later pops in,
  // the one a message loads with is drawn in place.
  const bubbleMountedRef = useRef(false);
  useEffect(() => { bubbleMountedRef.current = true; }, []);
  const editedAtMount = useRef(message?.editedAt || null);
  const replyHintOpacity = useTransform(
    x,
    [0, 20, 56],
    [0, 0.4, 1]
  );
  const serverReactions = Array.isArray(message.reactions) ? message.reactions : [];
  // Optimistic overlay: my in-flight taps show in the same frame (PR-6).
  const pendingAll = useSyncExternalStore(subscribePending, getPendingSnapshot, getPendingSnapshot);
  const pendingMine = message?.id ? pendingAll[message.id] || null : null;
  const reactions = useMemo(
    () => applyPending(serverReactions, pendingMine, currentUserId, message?.id ?? null),
    [serverReactions, pendingMine, currentUserId, message?.id],
  );
  // A forward carries { forwarded: true } in reply_to (messaging phase 4): a label, never a quote.
  const rawReply = message.replyTo || message.reply_to || null;
  const forwarded = isForwardedMeta(rawReply);
  // A story reply carries { story: { id, ownerId, kind } } (in-app stories): its own card.
  const storyReply = forwarded ? null : storyReplyOf(rawReply);
  const reply = forwarded || storyReply || isBirthdayCard ? null : rawReply;
  const forwardable = canForward(message);
  // Link preview (messaging phase 4): first http(s) link, fetched by our server.
  // A look link (Market 2.0) shows the look card instead, so it gets no link preview.
  const lookShare = typeof message.text === "string" && isLookText(message.text);
  const previewUrl = useMemo(() => (typeof message.text === "string" && !lookShare ? previewUrlOf(message.text) : null), [message.text, lookShare]);
  const forwardMessage = useCallback(() => openForwardSheet(message), [message]);
  // "Okunmadı olarak işaretle" (draft A): null where the list does not offer it.
  const markUnread = useMarkUnread(message);
  const isPinned = Boolean(message.pinnedAt);
  const hideCasino = casinoHiddenOnThisDevice() && isCasinoChatMessage(message);

  const togglePin = useCallback(() => {
    if (!message?.id || String(message.id).startsWith("temp-")) return;
    hapticImpactMedium();
    if (conversationType === "server") {
      if (!canManageMessages) return;
      socket?.emit(isPinned ? "server:channel:message:unpin" : "server:channel:message:pin", {
        serverId,
        channelId: conversationId,
        messageId: message.id,
      });
    } else if (conversationType === "group") {
      socket?.emit(isPinned ? "group:message:unpin" : "group:message:pin", {
        messageId: message.id,
        groupId: conversationId,
      });
    } else if (conversationId) {
      const [a, b] = String(conversationId).split("::");
      const toUserId = a === currentUserId ? b : a;
      socket?.emit(isPinned ? "dm:message:unpin" : "dm:message:pin", { messageId: message.id, toUserId });
    }
  }, [
    message?.id,
    isPinned,
    conversationType,
    conversationId,
    currentUserId,
    socket,
    serverId,
    canManageMessages,
  ]);

  const saveEdit = useCallback(() => {
    // Role mentions are edited as "@Rol adı" and saved back as tokens (messaging phase 5).
    const next = encodeRoleMentions(editDraft.trim(), decodeRoleMentions(message.text || "").picked);
    if (!next || !message?.id || String(message.id).startsWith("temp-")) {
      setEditing(false);
      return;
    }
    if (next === (message.text || "")) {
      setEditing(false);
      return;
    }
    if (conversationType === "server") {
      socket?.emit("server:channel:message:edit", {
        serverId,
        channelId: conversationId,
        messageId: message.id,
        newText: next,
      });
    } else if (conversationType === "group") {
      socket?.emit("group:message:edit", {
        messageId: message.id,
        newText: next,
        groupId: conversationId,
      });
    } else if (conversationId) {
      const [a, b] = String(conversationId).split("::");
      const toUserId = a === currentUserId ? b : a;
      socket?.emit("dm:message:edit", { messageId: message.id, newText: next, toUserId });
    }
    setEditing(false);
  }, [
    editDraft,
    message?.id,
    message?.text,
    conversationType,
    conversationId,
    currentUserId,
    socket,
    serverId,
  ]);

  const emitDelete = useCallback(() => {
    if (!message?.id || String(message.id).startsWith("temp-")) return;
    let scope = "";
    if (conversationType === "server") {
      scope = `server:${conversationId}`;
      socket?.emit("server:channel:message:delete", {
        serverId,
        channelId: conversationId,
        messageId: message.id,
      });
    } else if (conversationType === "group") {
      scope = `group:${conversationId}`;
      socket?.emit("group:message:delete", {
        messageId: message.id,
        groupId: conversationId,
      });
    } else if (conversationId) {
      const [a, b] = String(conversationId).split("::");
      const toUserId = a === currentUserId ? b : a;
      scope = `dm:${toUserId}`;
      socket?.emit("dm:message:delete", { messageId: message.id, toUserId });
    }
    trackMessageDelete(message.id, scope);
    setMenuOpen(false);
  }, [message?.id, conversationType, conversationId, currentUserId, socket, serverId]);

  const deleteMessage = useCallback(() => {
    if (!message?.id || String(message.id).startsWith("temp-")) return;
    setMenuOpen(false);
    setPickerOpen(false);
    setConfirmDelete(true);
  }, [message?.id]);

  const canDelete = isOwn || (conversationType === "server" && canManageMessages);
  // Polls, poll-end lines and app cards are not text-editable (the poll has its own editor).
  const canEdit = isOwn && !isBirthdayCard && !isGameCard && !isPollV2 && !isPollEnd && !appCard && mediaTypeNorm !== "app_card" && Boolean(String(message.text || "").trim());
  const isEditTarget = Boolean(glass && editingMessageId && editingMessageId === message.id);

  const beginEdit = useCallback(() => {
    if (glass) {
      let toUserId = null;
      if (conversationType !== "server" && conversationType !== "group" && conversationId) {
        const [a, b] = String(conversationId).split("::");
        toUserId = a === currentUserId ? b : a;
      }
      onStartEdit?.({
        id: message.id,
        text: message.text || "",
        conversationType,
        conversationId,
        serverId,
        toUserId,
      });
    } else {
      setEditDraft(decodeRoleMentions(message.text || "").text);
      setEditing(true);
    }
    setMenuOpen(false);
    setPickerOpen(false);
  }, [
    glass,
    conversationType,
    conversationId,
    currentUserId,
    onStartEdit,
    message.id,
    message.text,
    serverId,
  ]);

  const pinControl = useContext(PinControlContext);
  useEffect(() => {
    if (!isEditTarget) return;
    // A programmatic jump: the pin must not pull us back down (PR-7).
    pinControl?.current?.suspendPin?.(1500);
    bubbleRef.current?.scrollIntoView({ block: "center", inline: "nearest" });
  }, [isEditTarget, pinControl]);
  const canPin =
    conversationType === "server" ? canManageMessages : Boolean(conversationId);

  const resetSwipe = useCallback(() => {
    setSwiping(false);
    x.stop();
    x.set(0);
  }, [x]);

  const clearHide = () => {
    if (hideTimer.current) {
      clearTimeout(hideTimer.current);
      hideTimer.current = null;
    }
  };

  const openLightbox = useCallback(() => {
    pressDetach.current?.();
    pressGate.current.noteLightbox(true);
    setLightboxOpen(true);
  }, []);

  const closeLightbox = useCallback(() => {
    pressDetach.current?.();
    pressGate.current.noteLightbox(false);
    setLightboxOpen(false);
  }, []);

  const beginMenuPress = useCallback((event, { pressed = false, fromMedia = false } = {}) => {
    if (editing) return;
    // Classic UI (glass off) on a touch phone also opens the menu on long-press;
    // a mouse keeps the hover bar.
    if (!glass && !(event.pointerType === "touch" || event.pointerType === "pen")) return;
    if (event.button != null && event.button !== 0) return;
    const el = event.currentTarget;
    if (!el) return;
    // Warm the native haptics bridge now so the lift tick lands on the
    // same frame as the menu (onFire), not one bridge round-trip later.
    primeHaptics();
    pressDetach.current?.();
    let detach = () => {};
    // The sink highlight waits like a native scroll view's delayed content
    // touches: a finger that lands on a bubble only to scroll the chat (the
    // usual case) cancels before this fires, so the bubble never dims, scales
    // and repaints at the start of the scroll.
    let pressTimer = 0;
    const session = attachMenuPress({
      gate: pressGate.current,
      event,
      el,
      delay: MESSAGE_MENU_LONG_PRESS_MS,
      onTeardown: () => {
        if (pressTimer) { clearTimeout(pressTimer); pressTimer = 0; }
        if (pressed) el.removeAttribute("data-pressed");
        if (pressDetach.current === detach) pressDetach.current = null;
      },
      onFire: () => {
        hapticImpactMedium();
        swallowOpeningPress();
        // The opening gesture's click is swallowed on window capture, so the
        // button handler may never see it. Ignore taps only briefly.
        if (fromMedia) suppressMediaClickUntil.current = Date.now() + 800;
        setMenuOpen(true);
        setPickerOpen(false);
      },
    });
    if (!session) return;
    detach = session.detach;
    pressDetach.current = detach;
    if (pressed) {
      pressTimer = setTimeout(() => {
        pressTimer = 0;
        if (pressDetach.current === detach) el.setAttribute("data-pressed", "");
      }, PRESS_HIGHLIGHT_DELAY_MS);
    }
  }, [glass, editing]);

  useEffect(() => {
    if (!menuOpen) suppressMediaClickUntil.current = 0;
  }, [menuOpen]);

  // Single shared hover toolbar: opening this one closes any other instantly.
  const hoverKey = useRef(null);
  if (!hoverKey.current) hoverKey.current = {};
  const closeFromOwner = useCallback(() => {
    setMenuOpen(false);
    setPickerOpen(false);
  }, []);

  // Touch browsers fire a compat mouseenter right before the click of the same
  // tap; without this the click would toggle the just-opened bar shut again.
  const menuOpenedAt = useRef(0);
  const menuOpenRef = useRef(menuOpen);
  menuOpenRef.current = menuOpen;
  const barRect = useCallback(() => bubbleRef.current?.querySelector(":scope > .message-hover-bar")?.getBoundingClientRect() || null, []);
  const grantMenu = useCallback(() => {
    if (!menuOpenRef.current) menuOpenedAt.current = Date.now();
    setMenuOpen(true);
  }, []);
  const openMenu = () => {
    clearHide();
    // While the pointer is on its way to another message's open pill, this
    // request waits (grantMenu runs once it stops aiming there).
    if (!messageHoverToolbar.activate(hoverKey.current, closeFromOwner, { getRect: barRect, onGrant: grantMenu })) return;
    grantMenu();
  };

  const scheduleClose = () => {
    clearHide();
    messageHoverToolbar.scheduleRelease(hoverKey.current, HOVER_TOOLBAR_GRACE_MS);
  };

  useEffect(() => {
    const key = hoverKey.current;
    if (menuOpen) messageHoverToolbar.activate(key, closeFromOwner, { getRect: barRect });
    else messageHoverToolbar.forget(key);
  }, [menuOpen, closeFromOwner, barRect]);

  useEffect(() => {
    messageHoverToolbar.setLocked(hoverKey.current, pickerOpen || moreOpen);
  }, [pickerOpen, moreOpen, menuOpen]);

  useEffect(() => {
    installHoverTrail();
    return () => messageHoverToolbar.forget(hoverKey.current);
  }, []);

  // Desktop hover toolbar placement (lib/hoverToolbarPlacement.js): the pill is
  // anchored directly above the hovered bubble (left-aligned, ~6px gap) inside the visible chat column, never on the
  // header (avatar, name, badges, time) and never clipped; above the row when
  // short of space, quick reactions folded into the emoji button as a last resort.
  const [barCompact, setBarCompact] = useState(false);
  const placeBar = useCallback(() => {
    const el = bubbleRef.current;
    const bar = el?.querySelector(":scope > .message-hover-bar");
    if (!el || !bar) return;
    const row = el.closest(".message-group") || el.parentElement;
    const list = el.closest(".message-list");
    if (!row || !list) return;
    const rect = (n) => n.getBoundingClientRect();
    // The visible column is the list's scroll container (the list itself can be
    // taller than the viewport and start far above it).
    let scroller = list;
    for (let n = list; n && n !== document.body; n = n.parentElement) {
      if (/(auto|scroll)/.test(getComputedStyle(n).overflowY) && n.scrollHeight > n.clientHeight) { scroller = n; break; }
    }
    const l = rect(scroller);
    const lw = scroller.clientWidth || l.width;
    // Visible part of the list (it can extend under the title bar / window edge).
    const clip = {
      left: Math.max(l.left, 0),
      right: Math.min(l.left + lw, window.innerWidth),
      top: Math.max(l.top, 0),
      bottom: Math.min(l.bottom, window.innerHeight),
    };
    const qr = bar.querySelector(".msg-quick-react");
    const compactNow = bar.classList.contains("is-compact");
    if (!compactNow && qr) bar.dataset.qrw = String(qr.offsetWidth + 8);
    const qrW = Number(bar.dataset.qrw || 0);
    const fullWidth = compactNow ? bar.offsetWidth + qrW : bar.offsetWidth;
    const compactW = fullWidth - qrW;
    // Row header (avatar, name, badges, time) plus the floating conversation
    // header pills that overlay the top of the list.
    const obstacles = [
      ...row.querySelectorAll(":scope > .message-header .message-avatar, :scope > .message-header .message-meta > *"),
      ...document.querySelectorAll(".chat-top-chrome .header-left, .chat-top-chrome .header-right"),
    ].map(rect).filter((r) => r.width > 0 && r.height > 0);
    // Other messages near this one (bubbles, cards, other rows' headers): the
    // pill never lands on them (3.1), it moves beside the bubble instead.
    const b = rect(el);
    const barH = bar.offsetHeight || 44;
    // Only the rows next to this one can sit under the pill; measuring every bubble in a
    // long chat on each hover made opening the bar stutter.
    const near = [row];
    for (let n = row.previousElementSibling, i = 0; n && i < 3; n = n.previousElementSibling, i += 1) near.push(n);
    for (let n = row.nextElementSibling, i = 0; n && i < 3; n = n.nextElementSibling, i += 1) near.push(n);
    const others = [];
    for (const r of near) {
      for (const n of r.querySelectorAll(".message-bubble")) if (n !== el && !el.contains(n) && !n.contains(el)) others.push(n);
      if (r !== row) others.push(...r.querySelectorAll(":scope > .message-header"));
    }
    const content = others
      .map(rect)
      .filter((r) => r.width > 0 && r.height > 0 && r.bottom > b.top - barH - 24 && r.top < b.bottom + 24);
    // Anchored to the hovered bubble: above it, or beside it when that would cover another message.
    const p = placeHoverToolbar({
      bubble: b, clip, obstacles, content,
      fullW: fullWidth, compactW, barH,
    });
    el.style.setProperty("--mhb-shift", `${Math.round(p.right - b.right)}px`);
    el.style.setProperty("--mhb-top", `${Math.round(p.top - b.top)}px`);
    bar.dataset.place = p.where;
    setBarCompact(p.compact);
  }, []);
  useLayoutEffect(() => {
    const el = bubbleRef.current;
    if (!el || glass) return undefined;
    if (!menuOpen) {
      el.style.removeProperty("--mhb-shift");
      el.style.removeProperty("--mhb-top");
      setBarCompact(false);
      return undefined;
    }
    placeBar();
    window.addEventListener("resize", placeBar);
    return () => window.removeEventListener("resize", placeBar);
  }, [menuOpen, glass, placeBar]);

  // Full reaction picker: open below the bar, flip above when it would be
  // clipped by the bottom of the message list.
  const [pickerFlip, setPickerFlip] = useState(false);
  useLayoutEffect(() => {
    if (!pickerOpen) { setPickerFlip(false); return; }
    const el = bubbleRef.current;
    const bar = el?.querySelector(".message-hover-bar");
    const list = el?.closest(".message-list");
    if (!bar || !list) return;
    const b = bar.getBoundingClientRect();
    const l = list.getBoundingClientRect();
    // The list runs under the floating conversation header (and the desktop title bar), so
    // its own top is not the ceiling: on the top message (an image message above all) the
    // pill used to open up under the header pills.
    const covers = [...document.querySelectorAll(".chat-top-chrome .header-left, .chat-top-chrome .header-right, .titlebar")]
      .map((n) => n.getBoundingClientRect())
      .filter((r) => r.width > 0 && r.height > 0 && r.top < b.top);
    if (!fullPicker) {
      // Reaction pill sits above the bar; below it only when the top would clip.
      const ceiling = ceilingOver(covers, b.right - 340, b.right, Math.max(l.top, 0));
      setPickerFlip(b.top - 64 < ceiling);
      return;
    }
    const need = 160;
    const ceiling = ceilingOver(covers, b.right - 240, b.right, l.top);
    setPickerFlip(b.bottom + need > l.bottom && b.top - need >= ceiling - 4);
  }, [pickerOpen, fullPicker]);

  // A locked toolbar (reaction pill, full picker or "⋯" menu open) ignores hover-out, so a
  // press anywhere outside it closes it. Capture phase: inner handlers that stop
  // propagation (the bar, the composer) cannot keep it open.
  useEffect(() => {
    if (glass || !(pickerOpen || moreOpen)) return undefined;
    const onDown = (e) => {
      const el = bubbleRef.current;
      const target = e.target;
      if (el && target instanceof Element && el.contains(target) && target.closest(MESSAGE_TOOLBAR_SURFACES)) return;
      if (target instanceof Node && moreRef.current?.contains(target)) return;
      setPickerOpen(false);
      setMoreOpen(false);
      setMenuOpen(false);
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [glass, pickerOpen, moreOpen]);

  // "⋯" menu: opens below the bar; above it when the bottom of the visible list (or the
  // floating composer over it) would cover the last items, e.g. on the newest message.
  const [moreFlip, setMoreFlip] = useState(false);
  useLayoutEffect(() => {
    if (!moreOpen) { setMoreFlip(false); setMorePos(null); return; }
    const el = bubbleRef.current;
    const bar = el?.querySelector(".message-hover-bar");
    const menu = moreRef.current;
    const list = el?.closest(".message-list");
    if (!bar || !menu || !list) return;
    const b = bar.getBoundingClientRect();
    const flip = shouldFlipMenuUp({
      bar: b,
      list: list.getBoundingClientRect(),
      menuHeight: menu.offsetHeight,
      composerTops: Array.from(document.querySelectorAll(".message-composer"), (n) => n.getBoundingClientRect().top),
      viewportHeight: window.innerHeight,
    });
    setMoreFlip(flip);
    // Right edge under the bar's right edge, 6 px below it (above it when flipped), inside the window.
    const w = menu.offsetWidth;
    const h = menu.offsetHeight;
    const left = Math.max(8, Math.min(b.right - w, window.innerWidth - w - 8));
    const top = Math.max(8, Math.min(flip ? b.top - 6 - h : b.bottom + 6, window.innerHeight - h - 8));
    setMorePos({ left, top, transformOrigin: flip ? "100% 100%" : "100% 0%" });
  }, [moreOpen]);

  useEffect(() => {
    pressGate.current.noteLightbox(lightboxOpen);
    if (lightboxOpen) pressDetach.current?.();
  }, [lightboxOpen]);

  useEffect(() => () => {
    clearHide();
    pressDetach.current?.();
  }, []);

  const triggerReply = useCallback(() => {
    onReply?.({
      id: message.id,
      text: message.text || "",
      mediaType: message.mediaType,
      from: message.from || {
        id: message.sender_id || message.from?.id,
        username: message.from?.username || message.username,
      },
    });
    setMenuOpen(false);
    setPickerOpen(false);
    resetSwipe();
    // A2 §4.5: "Yanıtla" is the one action that opens the keyboard. Focus
    // inside this tap/swipe so iOS honours it (an effect would be too late).
    focusComposerForReply();
  }, [message, onReply, resetSwipe]);

  const copyText = useCallback(() => {
    const text = plainText(String(message.text || ""), { spoiler: "keep" });
    if (!text) return;
    // Started inside the tap (user gesture); never rejects (lib/copyText.js).
    writeClipboardText(text).then((ok) => {
      if (!ok) toast(t("Could not copy to clipboard"), "error", { duration: 2600 });
    });
    setMenuOpen(false);
    setPickerOpen(false);
  }, [message.text, toast, t]);

  const replyLive = useRef({ triggerReply, resetSwipe, isOwn, editing });
  replyLive.current = { triggerReply, resetSwipe, isOwn, editing };
  useEffect(() => {
    if (!glass || mediaOnly) return undefined;
    const el = bubbleRef.current;
    if (!el) return undefined;
    return attachReplySwipe(el, {
      getDirection: () => "right",
      getEdgeWidth: () => swipeBackEdgeBand(),
      freezeScroll: REPLY_SWIPE_FREEZE,
      shouldIgnore: (target) => {
        if (replyLive.current.editing) return true;
        const node = target?.nodeType === 1 ? target : target?.parentElement;
        return Boolean(node?.closest?.("a, button, input, textarea, video, .message-reactions"));
      },
      onClaim: () => {
        cancelSwipeBackIfPending();
        primeHaptics();
        setSwiping(true);
      },
      onMove: (dx) => {
        x.set(dx);
      },
      onHaptic: () => hapticLight(),
      onReply: () => replyLive.current.triggerReply(),
      onCancel: () => replyLive.current.resetSwipe(),
    });
  }, [glass, mediaOnly, x]);

  const serverReactionsRef = useRef(serverReactions);
  serverReactionsRef.current = serverReactions;
  // Optimistic toggle: the chip lands now; a rejected ack / 5 s timeout rolls
  // it back and says so (Master Update A2 §4.2).
  const emitReact = useCallback((emoji, { keepMenu = false } = {}) => {
    if (!message?.id || !conversationType || !conversationId || !emoji) return null;
    const op = toggleReaction({
      socket,
      messageId: message.id,
      conversationType,
      conversationId,
      emoji,
      userId: currentUserId,
      baseReactions: serverReactionsRef.current,
      onFail: (failedOp) => {
        toast(t(failedOp === "remove" ? "Couldn't remove reaction" : "Couldn't send reaction"), "error", { duration: 2600 });
      },
    });
    setPickerOpen(false);
    // The glass long-press menu runs its own fly-back close (beginClose).
    if (!keepMenu) setMenuOpen(false);
    return op;
  }, [message?.id, conversationType, conversationId, currentUserId, socket, toast, t]);

  // ── Double tap / double click → ❤️ toggle ────────────────────────────────
  const [heartPop, setHeartPop] = useState(null);
  const tapDetector = useRef(null);
  if (!tapDetector.current) tapDetector.current = createDoubleTapDetector();
  const lastTouchHeartAt = useRef(0);
  const lastTouchDownAt = useRef(0);
  // Pointer type of the last press on this bubble: a dblclick after a touch / pen press was
  // synthesised from that tap, however late it arrives (a busy iPad delivered it 2.5 s later).
  const lastPressType = useRef("");
  const heartToggle = useCallback((clientX, clientY) => {
    if (editing) return;
    const op = emitReact("❤️");
    if (!op) return;
    hapticLight();
    if (op === "add") {
      const box = bubbleRef.current?.getBoundingClientRect?.();
      const x = box && Number.isFinite(clientX) ? clientX - box.left : (box ? box.width / 2 : 0);
      const y = box && Number.isFinite(clientY) ? clientY - box.top : (box ? box.height / 2 : 0);
      setHeartPop({ id: Date.now(), x, y });
    }
  }, [emitReact, editing]);
  useEffect(() => {
    if (!heartPop) return undefined;
    const id = heartPop.id;
    const timer = setTimeout(() => setHeartPop((h) => (h?.id === id ? null : h)), 700);
    return () => clearTimeout(timer);
  }, [heartPop]);
  const onBubblePointerDownTap = useCallback((e) => {
    lastPressType.current = e.pointerType || "";
    if (e.pointerType === "mouse") return;
    lastTouchDownAt.current = Date.now();
    if (isIgnoredTapTarget(e.target)) { tapDetector.current.cancel(); return; }
    tapDetector.current.down(e.clientX, e.clientY, e.timeStamp || performance.now());
  }, []);
  const onBubblePointerMoveTap = useCallback((e) => {
    if (e.pointerType === "mouse") return;
    tapDetector.current.move(e.clientX, e.clientY);
  }, []);
  const onBubblePointerUpTap = useCallback((e) => {
    if (e.pointerType === "mouse") return;
    if (isIgnoredTapTarget(e.target)) return;
    if (tapDetector.current.up(e.clientX, e.clientY, e.timeStamp || performance.now())) {
      lastTouchHeartAt.current = Date.now();
      // The first tap may have toggled the tap-menu (hover:none); keep it shut.
      setMenuOpen(false);
      setPickerOpen(false);
      heartToggle(e.clientX, e.clientY);
    }
  }, [heartToggle]);
  const overTextAt = useCallback((x, y) => {
    const root = bubbleRef.current?.querySelector?.(".message-text") || null;
    return root ? pointIsOverText(root, x, y) : false;
  }, []);
  const onBubbleMouseDownTap = useCallback((e) => {
    // Second press of a double-click on padding: stop the browser from
    // selecting a nearby word. On text we leave selection alone.
    if (e.detail >= 2 && !isIgnoredTapTarget(e.target) && !overTextAt(e.clientX, e.clientY)) {
      e.preventDefault();
    }
  }, [overTextAt]);
  const onBubbleDoubleClick = useCallback((e) => {
    // A touch double tap is handled by the pointer path; the browser then synthesises a
    // dblclick from the same taps (Chromium, WebView2, iPad WebKit). Skip it whatever the
    // delay: on a busy device it can arrive well after the toggle and undo it.
    if (e.sourceCapabilities?.firesTouchEvents) return;
    if (Date.now() - lastTouchHeartAt.current < 600) return; // touch already handled it
    if (Date.now() - lastTouchDownAt.current < TOUCH_DBLCLICK_GUARD_MS) return;
    if (lastPressType.current && lastPressType.current !== "mouse") return; // touch / pen tap, not a mouse
    if (isIgnoredTapTarget(e.target)) return;
    if (overTextAt(e.clientX, e.clientY) || hasTextSelection()) return; // word selection wins
    heartToggle(e.clientX, e.clientY);
  }, [heartToggle, overTextAt]);

  // Keyboard path (WCAG 2.1.1). The list moves focus between bubbles (Arrow Up/Down);
  // a focused bubble shows its toolbar, Shift+F10 / the menu key opens "More",
  // Enter replies and E edits my own message. Keys act only on the bubble itself, so
  // typing in the composer or in an inline field never triggers them.
  const focusOpenedRef = useRef(false);
  const focusMoreRef = useRef(false);
  const kbdMenuAt = useRef(0);
  const openFromKeyboard = (withMore) => {
    focusOpenedRef.current = true;
    clearHide();
    messageHoverToolbar.activate(hoverKey.current, closeFromOwner, { getRect: barRect });
    grantMenu();
    if (withMore) {
      setPickerOpen(false);
      focusMoreRef.current = true;
      setMoreOpen(true);
    }
  };
  const onBubbleFocus = (e) => {
    if (glass || editing || e.target !== e.currentTarget) return;
    if (e.currentTarget.contains(e.relatedTarget)) return;
    let keyboard = false;
    try { keyboard = e.currentTarget.matches(":focus-visible"); } catch { keyboard = false; }
    if (keyboard) openFromKeyboard(false);
  };
  const onBubbleBlur = (e) => {
    if (!focusOpenedRef.current || e.currentTarget.contains(e.relatedTarget)) return;
    focusOpenedRef.current = false;
    setMenuOpen(false);
    setPickerOpen(false);
  };
  const onBubbleKeyDown = (e) => {
    if (editing) return;
    // React bubbles keys from portals (the image viewer, a profile card) through this bubble.
    // With the hover bar up (the pointer was on the message when its image was clicked), the
    // Escape below swallowed the viewer's Escape: the viewer never closed from the keyboard.
    if (!e.currentTarget.contains(e.target)) return;
    if (e.key === "Escape" && (menuOpen || pickerOpen || moreOpen) && !glass) {
      e.preventDefault();
      e.stopPropagation();
      if (pickerOpen || moreOpen) { setPickerOpen(false); setMoreOpen(false); }
      else { focusOpenedRef.current = false; setMenuOpen(false); }
      bubbleRef.current?.focus({ preventScroll: true });
      return;
    }
    if (e.target !== e.currentTarget || e.altKey || e.ctrlKey || e.metaKey) return;
    if (isContextMenuKey(e)) {
      e.preventDefault();
      kbdMenuAt.current = Date.now();
      if (glass) { setMenuOpen(true); setPickerOpen(false); }
      else openFromKeyboard(true);
      return;
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      triggerReply();
      return;
    }
    if ((e.key === "e" || e.key === "E") && !e.shiftKey && canEdit) {
      e.preventDefault();
      beginEdit();
    }
  };
  // The menu key also fires a contextmenu event: no native menu on top of ours.
  const onBubbleContextMenu = (e) => {
    if (Date.now() - kbdMenuAt.current < 800) {
      e.preventDefault();
      return;
    }
    // Android raises contextmenu at its own long-press (400 ms) while our 450 ms
    // menu press is still armed. Left alone, Chromium may show its own menu or
    // cancel the touch, which aborted the press and the menu never opened.
    if (glass && pressDetach.current && e.nativeEvent?.pointerType !== "mouse") e.preventDefault();
    if (glass || editing || e.defaultPrevented) return;
    // Desktop right-click: the message's actions at the pointer (lib/contextMenuPlacement.js).
    // Links, video, fields and a text selection keep the native menu (open / copy).
    const n = e.nativeEvent;
    if (n?.pointerType === "touch" || n?.pointerType === "pen") return;
    if (e.target.closest?.("a, video, audio, input, textarea, [contenteditable='true'], .message-hover-bar")) return;
    const sel = typeof window !== "undefined" ? window.getSelection?.() : null;
    if (sel && !sel.isCollapsed && String(sel).trim() && bubbleRef.current?.contains(sel.anchorNode)) return;
    e.preventDefault();
    e.stopPropagation();
    setPickerOpen(false);
    setMoreOpen(false);
    setCtxMenu(contextMenuAnchor(e, bubbleRef.current));
  };
  // "⋯" menu items, shared by the hover bar's "⋯" menu and the desktop right-click menu.
  // `done` closes whichever menu ran the item.
  const renderActionItems = (done, { reply = false } = {}) => (
    <>
      {reply ? (
        <button type="button" role="menuitem" className="mhb-mi" onClick={() => { done(); triggerReply(); }}>
          <Reply size={16} />{t("Reply")}
        </button>
      ) : null}
      {forwardable ? (
        <button type="button" role="menuitem" className="mhb-mi" data-testid="menu-forward" onClick={() => { done(); setMenuOpen(false); forwardMessage(); }}>
          <ForwardGlyph size={16} />{t("msg4.forward.action")}
        </button>
      ) : null}
      {message.text ? (
        <button type="button" role="menuitem" className="mhb-mi" onClick={() => { done(); copyText(); }}>
          <Copy size={16} />{t("Copy")}
        </button>
      ) : null}
      {message?.id && hasRevealed(String(message.id)) ? (
        <button type="button" role="menuitem" className="mhb-mi" data-testid="menu-hide-spoiler" onClick={() => { done(); hideSpoilers(String(message.id)); }}>
          <EyeOff size={16} />{t("spo.hide")}
        </button>
      ) : null}
      {markUnread ? (
        <button type="button" role="menuitem" className="mhb-mi mku-mi" data-testid="menu-mark-unread" onClick={() => { done(); setMenuOpen(false); markUnread(); }}>
          <MarkUnreadIcon size={16} />{t("mku.unread")}
          <MarkUnreadHint t={t} />
        </button>
      ) : null}
      {canPin && (
        <button type="button" role="menuitem" className="mhb-mi" onClick={() => { done(); togglePin(); }}>
          {isPinned ? <PinOff size={16} /> : <Pin size={16} />}
          {isPinned ? t("Unpin") : t("Pin")}
        </button>
      )}
      {canEdit && (
        <button type="button" role="menuitem" className="mhb-mi" onClick={() => { done(); beginEdit(); }}>
          <Pencil size={16} />{t("Edit")}
        </button>
      )}
      {!isOwn || canDelete ? <div className="mku-sep" role="separator" /> : null}
      {!isOwn && (
        <button
          type="button"
          role="menuitem"
          className="mhb-mi danger"
          onClick={() => {
            const author = message.from || {};
            const id = author.id || message.sender_id || message.userId || message.user_id;
            done();
            if (!id || id === currentUserId) return;
            onReport?.({
              id,
              username: author.username || message.username,
              snippet: String(message.text || "").slice(0, 400),
              contextType: conversationType,
              contextId: message.id,
              occurredAt: message.timestamp || message.created_at || message.createdAt,
            });
            setMenuOpen(false);
          }}
        >
          <Flag size={16} />{t("report.action")}
        </button>
      )}
      {canDelete && (
        <button type="button" role="menuitem" className="mhb-mi danger" onClick={() => { done(); deleteMessage(); }}>
          <Trash2 size={16} />{t("Delete")}
        </button>
      )}
    </>
  );


  useEffect(() => {
    const el = bubbleRef.current;
    if (!el) return undefined;
    if (moreOpen) {
      moreFocusRef.current = false;
      if (!focusMoreRef.current) return undefined;
      focusMoreRef.current = false;
      const id = requestAnimationFrame(() => moreRef.current?.querySelector('[role="menuitem"]')?.focus());
      return () => cancelAnimationFrame(id);
    }
    // An item ran (or Escape): focus returns to the bubble, not to <body>.
    const lost = !document.activeElement || document.activeElement === document.body;
    if (moreFocusRef.current && lost) el.focus({ preventScroll: true });
    moreFocusRef.current = false;
    return undefined;
  }, [moreOpen]);
  const wasEditing = useRef(false);
  useEffect(() => {
    const el = bubbleRef.current;
    if (wasEditing.current && !editing && el?.hasAttribute("tabindex")) {
      const a = document.activeElement;
      if (!a || a === document.body) el.focus({ preventScroll: true });
    }
    wasEditing.current = editing;
  }, [editing]);

  if (hideCasino) return null;

  // Sent / delivered ticks under (desktop: beside) my own message.
  const showStatus = isOwn && !isCompact && !message.failed && !message.requestPending;
  // "(edited)" rides on the last line of the text; hovering it shows when.
  const editedMark = message.editedAt ? (
    <span className={`msg-edited${editedAtMount.current ? "" : " is-new"}`} title={formatFullTimestamp(message.editedAt) || undefined}>
      ({t("edited")})
    </span>
  ) : null;

  // The message text (also the caption of a frameless photo / video).
  const textBody = message.text ? (
    <>
      {/* Draft C: official messages of a localized server in the reader's language (marker + "Show original"). */}
      {serverL10n ? (
        <OfficialMessageBody
          message={message}
          serverL10n={serverL10n}
          highlight={highlight}
          fallback={
            <TranslatedMessageBody
              tr={tr}
              highlight={highlight}
              emojiServerId={emojiServerId}
              fallback={<MessageContent text={localizedField(withServerDisplayVars(message, serverNameOriginal, serverNameShown), "text")} highlight={highlight} emojiServerId={emojiServerId} />}
            />
          }
        />
      ) : (
        badgeShare ? (
          <Suspense fallback={<MessageContent text={message.text} highlight={highlight} trailing={editedMark} emojiServerId={emojiServerId} />}>
            <BadgeShareMessage
              text={message.text}
              authorId={message.from?.id || message.sender_id || message.userId || message.user_id || null}
              fallback={<MessageContent text={message.text} highlight={highlight} trailing={editedMark} emojiServerId={emojiServerId} />}
            />
          </Suspense>
        ) : (
          <TranslatedMessageBody
            tr={tr}
            highlight={highlight}
            trailing={editedMark}
            emojiServerId={emojiServerId}
            fallback={<MessageContent text={localizedField(message, "text")} highlight={highlight} trailing={editedMark} emojiServerId={emojiServerId} />}
          />
        )
      )}
      {serverL10n ? editedMark : null}
      <InviteLinkEmbedList text={withoutSpoilers(message.text)} />
      {lookShare ? (
        <Suspense fallback={null}>
          <Shop2LookCard text={message.text} />
        </Suspense>
      ) : null}
      {previewUrl ? (
        <Suspense fallback={null}>
          <LinkPreviewCard url={previewUrl} />
        </Suspense>
      ) : null}
    </>
  ) : null;
  const statusTicks = showStatus ? (
    <span
      className="message-status"
      title={message.sending ? t("Sending…") : message.deliveredAt ? t("Delivered") : t("Sent")}
      style={{ opacity: message.sending ? 0.4 : 1 }}
    >
      {message.deliveredAt ? "✓✓" : "✓"}
    </span>
  ) : null;
  // Ticks on a photo / video without a caption: a small pill on the media itself.
  const mediaMetaPill = statusTicks && metaOnMedia && !mediaCaption ? (
    <span className="message-media-meta" data-testid="msg-media-meta">{statusTicks}</span>
  ) : null;

  return (
    <SpoilerScope.Provider value={message?.id ? String(message.id) : ""}>
    <div className={`message-swipe-wrap is-left${swiping ? " is-swiping" : ""}`}>
      {swiping && (
        <motion.div
          className="message-swipe-hint"
          style={{ opacity: replyHintOpacity }}
          aria-hidden="true"
        >
          <Reply size={16} />
        </motion.div>
      )}

      <motion.div
        ref={bubbleRef}
        // Mine: the list rises it from the composer (riseMessage in the list),
        // here it only fades up from a slightly smaller size. Someone else's:
        // a short slide up from its own side. Reduced motion: opacity only.
        initial={animateIn ? (isOwn && isFresh ? {
          opacity: 0,
          scale: 0.94,
        } : {
          opacity: 0,
          y: 10,
          scale: 0.97,
        }) : false}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={isOwn && isFresh ? {
          opacity: { duration: 0.16, ease: "easeOut" },
          scale: { duration: MOVE_MS / 1000, ease: LIST_EASE_ARRAY },
          y: { duration: MOVE_MS / 1000, ease: LIST_EASE_ARRAY },
        } : {
          duration: 0.24,
          ease: LIST_EASE_ARRAY,
        }}
        style={bubbleStyle}
        drag={glass || mediaOnly || mouseOnly ? false : "x"}
        dragDirectionLock
        dragSnapToOrigin
        dragConstraints={{ left: 0, right: 72 }}
        dragElastic={glass ? 0 : 0.18}
        onDragStart={() => { if (!glass) setSwiping(true); }}
        onDragEnd={(_, info) => {
          if (glass) return;
          const dx = info.offset.x;
          const shouldReply = dx >= 48;
          // Always snap hint away, cancel / incomplete swipe must not leave the icon stuck
          resetSwipe();
          if (shouldReply) triggerReply();
        }}
        data-no-swipe-back=""
        // Roving focus: every bubble is -1, MessageList gives one of them 0 (DOM only).
        tabIndex={glass || !bubbleKeyboardFocus() ? undefined : -1}
        onFocus={onBubbleFocus}
        onBlur={onBubbleBlur}
        onKeyDown={onBubbleKeyDown}
        onContextMenu={onBubbleContextMenu}
        data-message-id={message?.id || undefined}
        data-editing={isEditTarget ? "1" : undefined}
        className={`message-bubble is-left ${isOwn ? "own" : ""} ${isCompact ? "compact" : ""} ${menuOpen ? "menu-open" : ""} ${isEditTarget ? "is-editing" : ""} ${mediaOnly ? "has-media-only" : ""} ${fileOnly ? "has-file-only" : ""} ${sticker ? "has-sticker" : ""} ${serverSticker ? "has-sticker has-server-sticker" : ""} ${isPoke ? "has-poke" : ""} ${isBirthdayCard ? "has-bday-card" : ""} ${isVisualMedia ? "has-media" : ""} ${frameless ? "is-frameless" : ""} ${mediaCaption ? "has-caption" : ""} ${isVideoMedia ? "has-video" : ""} ${isVoiceMedia ? "has-voice" : ""} ${hasSlashEmbed ? "has-slash-embed" : ""} ${hasCard ? "has-card" : ""} ${isPollEnd ? "has-poll-end" : ""} ${reactions.length > 0 ? "has-reactions" : ""} ${isOwn && message.failed ? "is-failed" : ""} ${showStatus ? "has-status" : ""} ${chatBubbleKey ? `cosmetic-chat-bubble bubble-${chatBubbleKey}` : ""}`}
        onMouseEnter={glass ? undefined : openMenu}
        onMouseLeave={glass ? undefined : scheduleClose}
        onPointerDown={(e) => {
          onBubblePointerDownTap(e);
          if (e.target.closest("a, button, video, img, .message-media, .message-reactions, .slash-embed")) return;
          beginMenuPress(e, { pressed: true });
        }}
        onPointerMove={onBubblePointerMoveTap}
        onPointerUp={onBubblePointerUpTap}
        onPointerCancel={() => tapDetector.current.cancel()}
        onMouseDown={onBubbleMouseDownTap}
        onDoubleClick={onBubbleDoubleClick}
        onClick={(e) => {
          // Alt + click: "Okunmadı olarak işaretle" from this message (draft A, Discord-like).
          if (e.altKey && markUnread && !glass && !editing && !e.target.closest?.("a, input, textarea, .message-hover-bar")) {
            e.preventDefault();
            e.stopPropagation();
            markUnread();
            return;
          }
          // Touch / click toggle for devices without hover. Glass uses long-press.
          if (e.target.closest("a, button, video, img, .message-media, .message-hover-bar, .message-reactions, .slash-embed")) return;
          if (!messageMenuOpensOnTap(glass) ) return;
          if (window.matchMedia("(hover: none)").matches) {
            if (Date.now() - menuOpenedAt.current < 450) { setMenuOpen(true); return; }
            setMenuOpen((v) => !v);
            setPickerOpen(false);
          }
        }}
      >
        {forwarded && (
          <div className="message-forwarded" data-testid="message-forwarded">
            <ForwardGlyph size={13} strokeWidth={2.2} />
            <span>{t("msg4.forward.label")}</span>
          </div>
        )}
        {storyReply ? <StoryReplyQuote story={storyReply} currentUserId={currentUserId} senderIsMe={isOwn} sentAt={message.createdAt || message.created_at || message.timestamp} toId={isOwn ? message.to?.id || message.toUserId || message.to_user_id || "" : ""} /> : null}
        {reply && (
          <button
            type="button"
            className="message-reply-quote"
            onClick={(e) => {
              e.stopPropagation();
              onReply?.(reply.id ? { ...reply, id: reply.id } : reply);
            }}
            title={t("Replying to")}
          >
            <span className="message-reply-author">
              <ReplyAuthorName reply={reply} fallback={t("Message")} />
            </span>
            <span className="message-reply-text">
              {reply.text
                ? <SpoilerPlain scope={reply.id ? String(reply.id) : ""} parts={displayText(clipMarked(plainText(String(localizedField({ text: reply.text, i18n: textI18n(reply.i18n) }, "text")), { spoiler: "marks" }), 120))} />
                : reply.mediaType
                ? mediaTypeLabel(reply.mediaType, t)
                : t("Original message")}
            </span>
          </button>
        )}

        {isPinned && (
          <div className="message-pinned-badge" title={t("Pinned")}>
            <Pin size={11} strokeWidth={2.5} />
            <span>{t("Pinned")}</span>
          </div>
        )}

        {editing && !glass ? (
          <div className="msg-edit-box" onClick={(e) => e.stopPropagation()}>
            <input
              className="msg-edit-input"
              value={editDraft}
              onChange={(e) => setEditDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") saveEdit();
                if (e.key === "Escape") {
                  setEditDraft(decodeRoleMentions(message.text || "").text);
                  setEditing(false);
                }
              }}
              autoFocus
            />
            <div className="msg-edit-actions">
              <button type="button" className="btn btn-primary btn-sm" onClick={saveEdit}>
                {t("Save")}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => {
                  setEditDraft(decodeRoleMentions(message.text || "").text);
                  setEditing(false);
                }}
              >
                {t("Cancel")}
              </button>
            </div>
          </div>
        ) : isGameCard ? (
          <ChatGameCard message={message} compact={glass} scope={conversationType} />
        ) : isPoke ? (
          <PokeBubble message={message} isOwn={isOwn} peer={pokePeer} socket={socket} fresh={isFresh} />
        ) : isBirthdayCard ? (
          <BirthdayCardBubble message={message} isOwn={isOwn} />
        ) : isPollV2 ? (
          <PollCard
            message={message}
            scope={conversationType}
            compact={compactCards}
            onOpenVoters={onOpenPollVoters}
            onEdit={onEditPoll}
          />
        ) : isPollEnd ? (
          <div className="dsx-poll-end" role="status">
            <BarChart3 className="dsx-ico" />
            <span>{String(message.text || "").replace(/^📊\s*/u, "")}</span>
          </div>
        ) : appCard ? (
          <AppCard
            message={message}
            embed={appCard}
            socket={socket}
            serverId={serverId}
            channelId={conversationType === "server" ? conversationId : null}
            compact={compactCards}
            actions={appActions || {}}
          />
        ) : message.embed ? (
          <SlashCommandEmbed embed={message.embed} type={message.appType || message.type} />
        ) : isLegacyPoll && message.text ? (
          <LegacyPollCard text={message.text} />
        ) : sticker ? (
          <MessageMediaImage kind="sticker" fixed className="msg-sticker" imgClassName="msg-sticker-img" src={sticker.src} alt={t(sticker.label)} title={t(sticker.label)} loading="eager" data-testid="msg-sticker" />
        ) : serverSticker ? (
          <MessageMediaImage kind="sticker" fixed className="msg-sticker msg-server-sticker" imgClassName="msg-sticker-img" src={serverSticker.url} alt={`:${serverSticker.name}:`} title={serverSticker.description || `:${serverSticker.name}:`} loading="lazy" data-testid="msg-server-sticker" data-sticker-id={serverSticker.id} />
        ) : (
          message.text && !mediaCaption && !storyCardText && !storyCaption ? textBody : null
        )}

        {mediaUrl && (
          <div className={`message-media${isVisualMedia ? " is-visual" : ""}${mediaSpoilerHidden ? " is-spoiler" : ""}`}>
            {isVisualMedia ? (
              <button
                type="button"
                className="message-media-trigger"
                // Drop to create (server emoji draft C): drag a channel image onto the Sunucu ifadeleri panel.
                draggable={conversationType === "server" && Boolean(serverId) && Boolean(message.id) && !message.pending ? true : undefined}
                onDragStart={conversationType === "server" && serverId ? (e) => {
                  try {
                    e.dataTransfer.setData(CHAT_IMAGE_MIME, chatImageDragData({ serverId: String(serverId), channelId: String(conversationId), messageId: String(message.id), url: mediaUrl || "", name: message.originalName || "" }));
                    e.dataTransfer.effectAllowed = "copy";
                  } catch { /* ignore */ }
                } : undefined}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  beginMenuPress(e, { fromMedia: true });
                }}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  if (Date.now() < suppressMediaClickUntil.current) {
                    suppressMediaClickUntil.current = 0;
                    return;
                  }
                  if (!pressGate.current.accepts()) return;
                  // First tap opens a spoiler picture, the second opens the viewer.
                  if (mediaSpoilerHidden) {
                    openMediaSpoiler();
                    return;
                  }
                  openLightbox();
                }}
                aria-label={mediaSpoilerHidden ? t("spo.mediaAria") : isGif ? t("Open GIF") : t("Open image")}
              >
                <MessageMediaImage
                  src={mediaUrl}
                  cacheKey={rawMediaUrl}
                  kind={isGif ? "gif" : "image"}
                  dims={readMediaDims(message)}
                  alt={
                    isGif
                      ? "GIF"
                      : message.originalName || t("Image")
                  }
                  imgClassName="message-image"
                  onError={onMediaError}
                >
                  {isGif && !mediaSpoilerHidden && (
                    <span className="message-media-badge" aria-hidden="true">GIF</span>
                  )}
                  {mediaSpoilerHidden ? <SpoilerMediaCover compact={glass} /> : null}
                  {mediaMetaPill}
                </MessageMediaImage>
              </button>
            ) : mediaTypeNorm === "video" ? (
              <MessageMediaVideo
                src={mediaUrl}
                cacheKey={rawMediaUrl}
                dims={readMediaDims(message)}
                videoClassName="message-video"
                onError={onMediaError}
                onClick={(e) => e.stopPropagation()}
              >
                {mediaSpoilerHidden ? (
                  <button
                    type="button"
                    className="message-spoiler-video-hit"
                    aria-label={t("spo.mediaAria")}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      openMediaSpoiler();
                    }}
                  >
                    <SpoilerMediaCover compact={glass} />
                  </button>
                ) : null}
                {mediaMetaPill}
              </MessageMediaVideo>
            ) : mediaTypeNorm === "audio" || mediaTypeNorm === "voice" ? (
              <VoiceMessagePlayer
                audioUrl={mediaUrl}
                duration={message.duration || message.durationSeconds || 0}
                isOwn={isOwn}
              />
            ) : (mediaTypeNorm === "document" || mediaTypeNorm === "file") ? (
              <a
                href={/^https?:\/\//i.test(String(mediaUrl || "")) ? mediaUrl : undefined}
                target="_blank"
                rel="noopener noreferrer"
                download={message.originalName || true}
                className="message-file-chip"
                onClick={(e) => {
                  // Only http(s) links open (server audit MSG-3: a stored javascript: URL ran on click).
                  if (!/^https?:\/\//i.test(String(mediaUrl || ""))) {
                    e.preventDefault();
                    return;
                  }
                  if (!needsPrivateMediaRefresh(mediaUrl)) return;
                  e.preventDefault();
                  openFreshMediaUrl(rawMediaUrl);
                }}
              >
                <div className="message-file-ico">
                  <FileText size={18} />
                </div>
                <div className="message-file-meta">
                  <div className="message-file-name">{message.originalName || t("File")}</div>
                  {message.size && (
                    <div className="message-file-size">
                      {message.size < 1024 * 1024
                        ? formatNumber(Math.round(message.size / 1024), getLocale(), { style: "unit", unit: "kilobyte", unitDisplay: "short" })
                        : formatNumber(message.size / (1024 * 1024), getLocale(), { style: "unit", unit: "megabyte", unitDisplay: "short", minimumFractionDigits: 1, maximumFractionDigits: 1 })}
                    </div>
                  )}
                </div>
                <Download size={16} />
              </a>
            ) : null}
          </div>
        )}

        {mediaCaption || storyCaption ? (
          <div className={`message-caption${chatBubbleKey ? ` cosmetic-chat-bubble bubble-${chatBubbleKey}` : ""}`} data-testid="msg-caption">
            {textBody}
            {statusTicks ? <div className="message-footer">{statusTicks}</div> : null}
          </div>
        ) : null}

        {isVisualMedia && (
          <BubbleMediaLightbox
            open={lightboxOpen}
            src={mediaUrl}
            alt={isGif ? "GIF" : message.originalName || t("Image")}
            onClose={closeLightbox}
            isGif={isGif}
            message={message}
          />
        )}

        <AnimatePresence>
          {heartPop && (
            <motion.span
              key={heartPop.id}
              className="msg-heart-pop"
              aria-hidden="true"
              style={{ left: heartPop.x, top: heartPop.y }}
              initial={prefersReducedMotionNow() ? { opacity: 0, scale: 1 } : { opacity: 0, scale: 0.3 }}
              animate={prefersReducedMotionNow()
                ? { opacity: [0, 1, 0], scale: 1 }
                : { opacity: [0, 1, 1, 0], scale: [0.3, 1.18, 1, 0.92], y: [0, 0, -6, -18] }}
              transition={{ duration: 0.62, times: prefersReducedMotionNow() ? [0, 0.3, 1] : [0, 0.32, 0.7, 1], ease: [0.16, 1, 0.3, 1] }}
            >
              ❤️
            </motion.span>
          )}
        </AnimatePresence>

        <AnimatePresence initial={false}>
        {reactions.length > 0 && (
          <MessageReactions
            key="reactions"
            animateMount={bubbleMountedRef.current}
            messageId={message.id}
            conversationType={conversationType}
            conversationId={conversationId}
            reactions={reactions}
            onToggle={emitReact}
            currentUserId={currentUserId}
            socket={socket}
            burstKey={reactionBurstKey}
            emojiServerId={emojiServerId}
          />
        )}
        </AnimatePresence>

        {isOwn && message.requestPending ? (
          <div className="message-request-note" data-testid="msg-request-pending" role="status">
            <span className="message-request-label">{t("msg5.request.pendingLabel")}</span>
            <span>{t("msg5.request.pendingInfo", { name: message.requestName || t("Someone") })}</span>
          </div>
        ) : isOwn && message.failed ? (
          // Refused by the server (polish messaging-20): never looks "sent".
          <div className="message-failed" data-testid="msg-failed" role="status">
            <AlertCircle size={14} aria-hidden="true" />
            <span className="message-failed-label">{t("msg5.failed.label")}</span>
            {isRetryable(message, conversationType) ? (
              <button
                type="button"
                className="message-failed-btn"
                data-testid="msg-failed-retry"
                onClick={(e) => { e.stopPropagation(); requestFailedAction("retry", message, { conversationType, conversationId }); }}
              >
                <RefreshCw size={12} aria-hidden="true" />
                {t("msg5.failed.retry")}
              </button>
            ) : null}
            <button
              type="button"
              className="message-failed-btn is-danger"
              data-testid="msg-failed-discard"
              onClick={(e) => { e.stopPropagation(); requestFailedAction("discard", message, { conversationType, conversationId }); }}
            >
              <Trash2 size={12} aria-hidden="true" />
              {t("msg5.failed.discard")}
            </button>
          </div>
        ) : statusTicks && !metaOnMedia && !storyCaption ? (
          <div className="message-footer">{statusTicks}</div>
        ) : null}

        <AnimatePresence>
          {menuOpen && !editing && !glass && (
            <motion.div
              className={`message-hover-bar other${barCompact ? " is-compact" : ""}`}
              initial={{ opacity: 0, scale: 0.97 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, transition: { duration: 0.08, ease: "easeOut" } }}
              transition={{ duration: 0.12, ease: [0.2, 0.9, 0.3, 1] }}
              onMouseEnter={openMenu}
              onMouseLeave={scheduleClose}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <button
                type="button"
                className={`hover-bar-btn${pickerOpen ? " active" : ""}`}
                title={t("React")} aria-label={t("React")} aria-expanded={pickerOpen}
                onClick={(ev) => {
                  ev.stopPropagation();
                  setMoreOpen(false);
                  setPickerOpen((v) => !v);
                }}
              >
                <Smile size={16} />
              </button>
              <button
                type="button"
                className="hover-bar-btn"
                title={t("Reply")} aria-label={t("Reply")}
                onClick={(ev) => {
                  ev.stopPropagation();
                  triggerReply();
                }}
              >
                <Reply size={16} />
              </button>
              <TranslateToolbarButton tr={tr} />
              {(canPin || canEdit || canDelete || !isOwn) && (
                <button
                  type="button"
                  className={`hover-bar-btn${moreOpen ? " active" : ""}`}
                  title={t("More")} aria-label={t("More")} aria-haspopup="menu" aria-expanded={moreOpen}
                  onClick={(ev) => {
                    ev.stopPropagation();
                    setPickerOpen(false);
                    if (ev.detail === 0 && !moreOpen) focusMoreRef.current = true;
                    setMoreOpen((v) => !v);
                  }}
                >
                  <MoreHorizontal size={16} />
                </button>
              )}

              <AnimatePresence>
                {pickerOpen && !fullPicker && (
                  <motion.div
                    key="rx-pill"
                    className={`reaction-picker mrx-pill${pickerFlip ? " flip-down" : ""}`}
                    role="toolbar"
                    aria-label={t("React")}
                    initial={{ opacity: 0, scale: 0.9, y: pickerFlip ? -6 : 6 }}
                    animate={{ opacity: 1, scale: 1, y: 0 }}
                    exit={{ opacity: 0, scale: 0.96, transition: { duration: 0.08 } }}
                    transition={{ type: "spring", stiffness: 520, damping: 34, mass: 0.8 }}
                    onClick={(e) => e.stopPropagation()}
                    onMouseLeave={() => setRxHover(-1)}
                  >
                    {QUICK_EMOJIS.map((e, i) => (
                      <button
                        key={e}
                        type="button"
                        className={`mrx-e${rxHover === i ? " is-hover" : ""}`}
                        aria-label={`${t(QUICK_EMOJI_NAMES[e] || "React")} ${e}`}
                        onMouseEnter={() => setRxHover(i)}
                        onFocus={() => setRxHover(i)}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          emitReact(e);
                          setPickerOpen(false);
                        }}
                      >
                        <span className="mrx-glyph">{e}</span>
                        {rxHover === i ? (
                          <span className="mrx-tip" role="tooltip">{t(QUICK_EMOJI_NAMES[e] || "React")} · {e}</span>
                        ) : null}
                      </button>
                    ))}
                    <span className="mrx-sep" aria-hidden="true" />
                    <button
                      type="button"
                      className="mrx-more"
                      title={t("More reactions")} aria-label={t("More reactions")}
                      onMouseEnter={() => setRxHover(-1)}
                      onClick={(ev) => {
                        ev.stopPropagation();
                        setFullPicker(true);
                      }}
                    >
                      <Plus size={19} />
                    </button>
                  </motion.div>
                )}
                {pickerOpen && fullPicker && (
                  <motion.div
                    key="rx-full"
                    className={`message-inline-picker${pickerFlip ? " flip-up" : ""}`}
                    initial={{ opacity: 0, y: 6 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 4 }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="message-inline-picker-head">
                      <span>{t("React")}</span>
                      <button type="button" onClick={() => setPickerOpen(false)} aria-label={t("Close")}>
                        <X size={12} />
                      </button>
                    </div>
                    <ServerEmojiSections serverId={emojiServerId} onPick={(it) => { emitReact(it.token); setPickerOpen(false); }} />
                    <div className="message-inline-picker-grid">
                      {PICKER_EMOJIS.map((e) => (
                        <button key={e} type="button" onClick={() => { emitReact(e); setPickerOpen(false); }}>
                          {e}
                        </button>
                      ))}
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
              {moreOpen && typeof document !== "undefined" ? createPortal(
                <motion.div
                  key="mhb-more"
                  ref={moreRef}
                  className={`g-toolbar-menu is-ported mhb-more${moreFlip ? " flip-up" : ""}`}
                  role="menu"
                  aria-label={t("More")}
                  style={morePos || { visibility: "hidden" }}
                  onKeyDown={menuArrowKeys}
                  onFocus={() => { moreFocusRef.current = true; }}
                  initial={{ opacity: 0, scale: 0.95, y: moreFlip ? 4 : -4 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  transition={{ type: "spring", stiffness: 520, damping: 34, mass: 0.8 }}
                  onPointerDown={stop}
                  onMouseDown={stop}
                  onClick={stop}
                  onDoubleClick={stop}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                  }}
                >
                  {renderActionItems(() => setMoreOpen(false), { reply: true })}
                </motion.div>,
                document.body
              ) : null}
            </motion.div>
          )}
        </AnimatePresence>
        {ctxMenu && !glass && !editing ? (
          <MessageContextMenu anchor={ctxMenu} label={t("More")} onClose={() => setCtxMenu(null)}>
            <div className="mhb-ctx-react" role="group" aria-label={t("React")}>
              {QUICK_EMOJIS.map((e) => (
                <button
                  key={e}
                  type="button"
                  role="menuitem"
                  className="mhb-ctx-emoji"
                  aria-label={`${t(QUICK_EMOJI_NAMES[e] || "React")} ${e}`}
                  title={t(QUICK_EMOJI_NAMES[e] || "React")}
                  onClick={() => { setCtxMenu(null); emitReact(e); }}
                >
                  {e}
                </button>
              ))}
            </div>
            <button type="button" role="menuitem" className="mhb-mi" onClick={() => { setCtxMenu(null); triggerReply(); }}>
              <Reply size={16} />{t("Reply")}
            </button>
            {showInMenu(tr) ? (() => {
              const m = translateMenuLabels(tr, t);
              return (
                <button type="button" role="menuitem" className="mhb-mi mtr-mi" data-testid="menu-translate" onClick={() => { setCtxMenu(null); tr.act(); }}>
                  <Translate size={16} />{m.label}
                  {m.sub ? <span className="mtr-mi-sub">{m.sub}</span> : null}
                </button>
              );
            })() : null}
            {renderActionItems(() => setCtxMenu(null))}
          </MessageContextMenu>
        ) : null}
        {emojiSheetOpen && (
          <EmojiPickerSheet
            t={t}
            serverId={emojiServerId}
            serverExpressions
            onPick={emitReact}
            onClose={() => setEmojiSheetOpen(false)}
          />
        )}
        {glass && menuOpen && !editing && (
          <GlassMessageMenu
            bubbleRef={bubbleRef}
            // 2.12.0: every bubble sits on the left, so the menu anchors left too.
            isOwn={false}
            onClose={() => { setMenuOpen(false); setPickerOpen(false); }}
            quick={QUICK_EMOJIS}
            onReact={(e) => emitReact(e, { keepMenu: true })}
            onMore={() => { setMenuOpen(false); setPickerOpen(false); setEmojiSheetOpen(true); }}
            onReply={triggerReply}
            translate={showInMenu(tr) ? { ...translateMenuLabels(tr, t), onPress: tr.act } : null}
            onCopy={message.text ? copyText : null}
            onHideSpoiler={message?.id && hasRevealed(String(message.id)) ? () => hideSpoilers(String(message.id)) : null}
            onForward={forwardable ? forwardMessage : null}
            onMarkUnread={markUnread}
            canPin={canPin}
            isPinned={isPinned}
            onPin={togglePin}
            canEdit={canEdit}
            onEdit={beginEdit}
            canDelete={canDelete}
            onDelete={deleteMessage}
            canReport={!isOwn}
            onReport={() => {
              const author = message.from || {};
              const id = author.id || message.sender_id || message.userId || message.user_id;
              if (!id || id === currentUserId) return;
              onReport?.({
                id,
                username: author.username || message.username,
                snippet: String(message.text || "").slice(0, 400),
                contextType: conversationType,
                contextId: message.id,
                occurredAt: message.timestamp || message.created_at || message.createdAt,
              });
              setMenuOpen(false);
            }}
            t={t}
          />
        )}
        <AnimatePresence>
          {confirmDelete && (
            <GlassConfirm
              key="confirm-delete"
              title={t("Delete message")}
              message={t("This message will be deleted for everyone. This cannot be undone.")}
              confirmLabel={t("Delete")}
              cancelLabel={t("Cancel")}
              danger
              onConfirm={() => {
                setConfirmDelete(false);
                emitDelete();
              }}
              onCancel={() => setConfirmDelete(false)}
            />
          )}
        </AnimatePresence>
      </motion.div>
    </div>
    </SpoilerScope.Provider>
  );
}

export default memo(MessageList);

/**
 * Sender row above a message group (avatar, name, badges, time). Memoized: it re-renders
 * when this sender's merged profile changes, not on every list render.
 */
const MessageGroupHeader = memo(function MessageGroupHeader({ avatarUser, timestamp, glassUi, onOpenProfile, onShowHover, scheduleHoverClose }) {
  const t = useT();
  const openProfile = () => onOpenProfile(avatarUser);
  const showHoverCard = (el, event) => onShowHover(avatarUser, el, event);
  const hideHoverCard = () => scheduleHoverClose();
  return (
    <div className="message-header">
      <div
        className="message-avatar"
        onClick={openProfile}
        style={{ cursor: avatarUser?.id ? "pointer" : "default" }}
        onMouseEnter={glassUi ? undefined : (e) => showHoverCard(e.currentTarget, e)}
        onMouseLeave={hideHoverCard}
      >
        <Avatar
          key={avatarUser?.id || avatarUser?.username || "msg-avatar"}
          name={resolveDisplayName(avatarUser)}
          size={40}
          user={avatarUser}
          imageUrl={pickAvatarUrl(avatarUser)}
          animate="hover"
        />
        {/* No presence dot on message avatars (as in Messages): the
            list could disagree with the live panel status. */}
      </div>
      <div className="message-meta">
        <span
          className="message-author"
          onClick={openProfile}
          style={{ cursor: avatarUser?.id ? "pointer" : "default" }}
          onMouseEnter={glassUi ? undefined : (e) => {
            if (!avatarUser?.id) return;
            e.currentTarget.style.textDecoration = "underline";
            showHoverCard(e.currentTarget, e);
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.textDecoration = "";
            hideHoverCard();
          }}
        >
          <NameEffectText user={avatarUser}>{resolveDisplayName(avatarUser)}</NameEffectText>
          {(avatarUser?.isBot || avatarUser?.id === "descall-apps") ? (
            <span className="msg-bot-badge" title="Descall Apps">{t("chatx.appBadge")}</span>
          ) : null}
          <CountryBadge user={avatarUser} compact />
          <AdminBadge user={avatarUser} variant="inline" />
        </span>
        <time className="message-timestamp" dateTime={parseAppDate(timestamp)?.toISOString()} title={formatFullTimestamp(timestamp) || undefined}>
          {formatTimestamp(timestamp, t)}
        </time>
      </div>
    </div>
  );
});

// Props read only when a bubble mounts (enter animation): a later change must not
// re-render the bubble. Everything else is compared by identity, so App and the list
// pass stable callbacks (useCallback / setState) and keep message objects immutable.
const BUBBLE_MOUNT_ONLY_PROPS = new Set(["isFresh", "isLive", "quietUntil"]);
function sameBubbleProps(prev, next) {
  for (const k in next) {
    if (BUBBLE_MOUNT_ONLY_PROPS.has(k)) continue;
    if (!Object.is(prev[k], next[k])) return false;
  }
  for (const k in prev) {
    if (!(k in next)) return false;
  }
  return true;
}
/** A bubble re-renders only when its own props change (not on typing / presence / read events). */
const MessageBubble = memo(MessageBubbleView, sameBubbleProps);

/**
 * Render counter for the messaging e2e: off unless the page sets
 * window.__descallBubbleRenders = { n: 0 } (one property read per render otherwise).
 */
function countBubbleRender() {
  if (typeof window === "undefined") return;
  const rc = window.__descallBubbleRenders;
  if (rc) rc.n += 1;
}

/**
 * Reply quote author, named like the row header (polish messaging-16). Reads the sender
 * lookup here, not in the bubble: that context changes on presence and profile updates,
 * and reading it in the bubble would re-render every bubble on each of them.
 */
/** Story reply card (in-app stories): the owner named like the row header. */
function StoryReplyQuote({ story, currentUserId, senderIsMe = false, sentAt, toId = "" }) {
  const senderLookup = useContext(SenderLookupContext);
  const mine = Boolean(story.ownerId) && String(story.ownerId) === String(currentUserId ?? "");
  const owner = story.ownerId ? senderLookup?.({ id: story.ownerId }) : null;
  const ownerName = (!mine && owner && owner.username ? resolveDisplayName(owner) : "") || story.ownerName || "";
  // My own mention card names the friend it went to (the DM peer), like the row header would.
  const peer = toId && story.event === "mention" ? senderLookup?.({ id: toId }) : null;
  const peerName = peer && peer.username ? resolveDisplayName(peer) : "";
  return <StoryReplyCard story={story} ownerName={ownerName} owner={owner || { id: story.ownerId }} mine={mine} senderIsMe={senderIsMe} sentAt={sentAt} peerId={toId} peerName={peerName} />;
}

function ReplyAuthorName({ reply, fallback }) {
  const senderLookup = useContext(SenderLookupContext);
  return (reply.from && resolveDisplayName(senderLookup?.(reply.from) || reply.from)) || reply.from?.username || reply.username || fallback;
}

/**
 * The bubble's media viewer. Reads the list-wide gallery and sender lookup here, so a
 * change to those (new message, profile data) re-renders this viewer, not the bubble.
 */
function BubbleMediaLightbox({ open, src, alt, onClose, isGif, message }) {
  const galleryItems = useContext(MediaGalleryContext);
  const senderFor = useContext(SenderLookupContext);
  return (
    <MessageMediaLightbox
      open={open}
      src={src}
      alt={alt}
      onClose={onClose}
      items={isGif ? null : galleryItems}
      startId={String(message.id ?? message.tempId ?? "")}
      sender={senderName(senderFor(message.from) || message.from, message.username || "")}
      avatar={senderAvatarUrl(senderFor(message.from) || message.from)}
      at={message.timestamp || message.created_at || null}
    />
  );
}

/** "Görüldü" / "Görüldü: Ayşe, Mert +2" / "Herkes gördü" under my newest message. */
function SeenLine({ seen, t }) {
  let label = t("msg4.seen.label");
  let title;
  if (seen.kind === "dm") {
    const d = parseAppDate(seen.at);
    if (d) title = t("msg4.seen.at", { time: formatMessageClock(d, intlLocaleTag(getLocale())) });
  } else if (seen.everyone) {
    label = t("msg4.seen.everyone");
    title = seen.names.join(", ");
  } else {
    const { shown, more } = namesSummary(seen.names);
    label = more ? t("msg4.seen.byMore", { names: shown, count: more }) : t("msg4.seen.by", { names: shown });
    title = seen.names.join(", ");
  }
  return (
    <div className="msg-seen" data-testid="msg-seen" title={title}>
      {label}
    </div>
  );
}

// Bubbles take keyboard focus where there is a fine pointer (desktop, Electron, iPad with a
// trackpad); touch-only phones keep tap behaviour unchanged (a focusable bubble would steal
// focus from the composer and close the keyboard).
let bubbleFocusCache = null;
function bubbleKeyboardFocus() {
  if (bubbleFocusCache == null) {
    try {
      bubbleFocusCache = typeof window !== "undefined" && Boolean(window.matchMedia?.("(any-pointer: fine)").matches);
    } catch {
      bubbleFocusCache = false;
    }
  }
  return bubbleFocusCache;
}

const NEWS_MAX = 140;
function ownMessage(m, myId) {
  return Boolean(m) && (m.from?.id === myId || m.sender_id === myId || m.userId === myId || String(m.id || "").startsWith("temp-"));
}

// Long-press lift as CSS easings (compositor transitions, lib/fluid/springs.js).
const CSS_LINEAR_OK = (() => {
  try {
    return typeof CSS !== "undefined" && CSS.supports("transition-timing-function", "linear(0, 1)");
  } catch {
    return false;
  }
})();
function cssEase(preset) {
  const s = cssSpring(preset);
  return { duration: s.duration, easing: CSS_LINEAR_OK ? s.easing : s.fallback };
}
const LIFT_SPRING = cssEase(SPRINGS.default);
const POP_SPRING = cssEase(SPRINGS.materialize);
const REDUCED_POP = { duration: 200, easing: "ease-out" };

function prefersReducedMotionNow() {
  try {
    return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  } catch {
    return false;
  }
}

/**
 * iOS-style long-press menu (glass phone layout). The lifted preview is a
 * clone of the real rendered bubble (`buildLiftedBubble`): same skin, markdown,
 * newlines, media and size, floating with no box behind it. Reaction bar and
 * menu are separate heavy frosted surfaces (frost.css), positioned by
 * `liftLayout` so nothing is clipped. The real bubble stays hidden
 * (`.menu-open`) until the copy has flown back.
 */
function GlassMessageMenu({
  bubbleRef, isOwn, onClose, quick, onReact, onMore,
  onReply, translate = null, onCopy, onHideSpoiler = null, onForward, onMarkUnread = null, canPin, isPinned, onPin, canEdit, onEdit, canDelete, onDelete, canReport, onReport, t,
}) {
  const [closing, setClosing] = useState(false);
  // #06 lens: the emoji under the finger grows inside a clear glass lens;
  // sliding along the bar moves it, releasing on another emoji picks that one.
  const [lensIdx, setLensIdx] = useState(-1);
  const scrub = useRef({ active: false, start: -1, lens: -1, picked: false });
  const chipIndexAt = (x, y) => {
    const el = typeof document !== "undefined" ? document.elementFromPoint(x, y) : null;
    const chip = el?.closest?.(".g-react-bar .emoji-chip");
    const i = chip ? Number(chip.getAttribute("data-i")) : -1;
    return Number.isFinite(i) ? i : -1;
  };
  const act = (fn) => pressToActivate(fn);
  const [lift, setLift] = useState(null);
  // Where the real bubble is now relative to where it was pressed (dx, dy) and
  // the visible area above the keyboard. Re-measured when the keyboard or the
  // viewport changes under the menu, so the copy, bar and menu follow.
  const [geo, setGeo] = useState(null);
  // Second frame after mount: the start styles are on screen, transitions run.
  const [shown, setShown] = useState(false);
  const slotRef = useRef(null);
  const reduced = useMemo(() => prefersReducedMotionNow(), []);

  useLayoutEffect(() => {
    const el = bubbleRef.current;
    if (!el) return;
    const built = buildLiftedBubble(el);
    if (!built) return;
    const r = el.getBoundingClientRect();
    // getBoundingClientRect includes the press shrink (`scale`); use the
    // layout size and keep the visual centre.
    const w = built.width || r.width;
    const h = built.height || r.height;
    setLift({
      built,
      rect: { left: r.left + (r.width - w) / 2, top: r.top + (r.height - h) / 2, width: w, height: h },
      // Start the copy at the press shrink the finger left on the original.
      pressScale: w > 0 ? Math.min(1, Math.max(0.9, r.width / w)) : 1,
    });
    setGeo({ dx: 0, dy: 0, area: readVisibleArea() });
  }, [bubbleRef]);

  useLayoutEffect(() => {
    const slot = slotRef.current;
    const root = lift?.built?.root;
    if (!slot || !root) return undefined;
    slot.appendChild(root);
    return () => {
      if (root.parentNode === slot) slot.removeChild(root);
    };
  }, [lift]);

  useEffect(() => {
    if (!lift) return undefined;
    let a = 0;
    let b = 0;
    a = requestAnimationFrame(() => {
      b = requestAnimationFrame(() => setShown(true));
    });
    return () => {
      cancelAnimationFrame(a);
      cancelAnimationFrame(b);
    };
  }, [lift]);

  // Keyboard / viewport changed under the menu (a field lost focus, Reply
  // brought the keys up, a rotation): follow the real bubble and re-place the
  // bar and menu in what is visible now. The list re-pins to its bottom a
  // frame or two later, so measure again shortly after.
  useEffect(() => {
    if (!lift) return undefined;
    const timers = new Set();
    const measure = () => {
      const el = bubbleRef.current;
      const area = readVisibleArea();
      let dx = 0;
      let dy = 0;
      if (el?.isConnected) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.height > 0) {
          dx = r.left + r.width / 2 - (lift.rect.left + lift.rect.width / 2);
          dy = r.top + r.height / 2 - (lift.rect.top + lift.rect.height / 2);
        }
      }
      setGeo((prev) => {
        if (
          prev &&
          Math.abs(prev.dx - dx) < 0.5 &&
          Math.abs(prev.dy - dy) < 0.5 &&
          prev.area.top === area.top &&
          prev.area.bottom === area.bottom
        ) return prev;
        return { dx, dy, area };
      });
    };
    const onChange = () => {
      measure();
      for (const ms of [120, 320]) {
        const id = setTimeout(() => {
          timers.delete(id);
          measure();
        }, ms);
        timers.add(id);
      }
    };
    const stop = watchVisibleArea(onChange);
    return () => {
      stop();
      timers.forEach(clearTimeout);
    };
  }, [lift, bubbleRef]);

  const closeRef = useRef({ started: false, done: false, timer: null });
  const finishClose = useCallback(() => {
    const c = closeRef.current;
    if (c.done) return;
    c.done = true;
    clearTimeout(c.timer);
    onClose?.();
  }, [onClose]);
  const beginClose = useCallback(() => {
    const c = closeRef.current;
    if (c.started) return;
    c.started = true;
    setClosing(true);
    // Fly-back normally ends on the copy's transitionend; the timer is the floor.
    c.timer = setTimeout(finishClose, reduced ? 220 : LIFT_SPRING.duration + 80);
  }, [finishClose, reduced]);
  useEffect(() => () => clearTimeout(closeRef.current.timer), []);
  // Swipe / drag on the scrim closes too (a scroll gesture on the dimmed chat).
  const scrimPress = useRef(false);

  if (!lift || !geo || typeof document === "undefined") return null;
  const menuRows = 1 + (translate ? 1 : 0) + (onCopy ? 1 : 0) + (onHideSpoiler ? 1 : 0) + (onForward ? 1 : 0) + (onMarkUnread ? 1.4 : 0) + (canPin ? 1 : 0) + (canEdit ? 1 : 0) + (canDelete ? 1 : 0) + (canReport ? 1 : 0);
  // Visible area: above the keyboard (Swift's overlap in the app, the visual
  // viewport in a browser; lib/visibleViewport.js), never the full window.
  const { area, dx, dy } = geo;
  const rect = { left: lift.rect.left + dx, top: lift.rect.top + dy, width: lift.rect.width, height: lift.rect.height };
  const layout = liftLayout({
    rect,
    vw: window.innerWidth,
    vh: area.height,
    viewTop: area.top,
    safeBottom: bottomClearance(area),
    isOwn,
    barW: reactBarWidth(quick.length),
    menuH: menuHeight({ rows: menuRows, separators: canDelete || canReport ? 1 : 0 }),
  });
  // Lift in place (2.13.1): scale only, plus the follow offset, so the copy
  // stays exactly over the hidden original. Reduced motion: no scale at all.
  // Transform / opacity CSS transitions only: they run on the compositor.
  const open = shown && !closing;
  const liftScale = reduced ? 1 : open ? layout.liftScale : shown ? 1 : lift.pressScale;
  // No room around the bubble where it is (keyboard up): the copy slides by
  // layout.dy while it lifts and comes back to the real bubble on close.
  const shift = open ? layout.dy : 0;
  const pop = reduced ? REDUCED_POP : POP_SPRING;
  const stopFocusSteal = (e) => {
    // Tapping the scrim, a row or an emoji must not blur the composer: the
    // keyboard stays where it was (iOS dropped it, the list jumped, then the
    // copy flew back to a spot the bubble had left).
    e.preventDefault();
  };
  const surface = (fromX, fromY) => ({
    opacity: open ? 1 : 0,
    transform: reduced || open ? "none" : `scale(${closing ? 0.96 : 0.9})`,
    transformOrigin: `${fromX} ${fromY}`,
    transition: `opacity ${closing ? 160 : pop.duration}ms ${closing ? "ease-out" : pop.easing}, transform ${closing ? 160 : pop.duration}ms ${closing ? "ease-out" : pop.easing}`,
  });
  return createPortal(
    <>
      <button
        type="button"
        className="g-scrim g-msg-scrim"
        aria-label={t("Close")}
        style={{ opacity: open ? 1 : 0, transition: `opacity ${reduced ? 200 : closing ? 220 : 260}ms ease-out`, touchAction: "none" }}
        onMouseDown={stopFocusSteal}
        onPointerDown={(e) => {
          if (e.button != null && e.button !== 0) return;
          scrimPress.current = true;
        }}
        // A tap or a swipe on the dimmed chat closes (pointerup / a pan that
        // took the pointer). The press that opened the menu never reaches it.
        onPointerUp={() => {
          if (!scrimPress.current) return;
          scrimPress.current = false;
          beginClose();
        }}
        onPointerCancel={() => {
          if (!scrimPress.current) return;
          scrimPress.current = false;
          beginClose();
        }}
        onClick={(e) => {
          // Keyboard / VoiceOver activation has no pointer; a pointer click
          // already closed on pointerup.
          if (e.detail === 0) beginClose();
          else {
            e.preventDefault();
            e.stopPropagation();
          }
        }}
      />
      <div className="g-msg-pop" onMouseDown={stopFocusSteal}>
        <div
          className="g-lift"
          style={{
            top: lift.rect.top,
            left: lift.rect.left,
            width: lift.rect.width,
            height: lift.rect.height,
            transformOrigin: layout.origin,
            transform: `translate3d(${Math.round(dx * 10) / 10}px, ${Math.round((dy + shift) * 10) / 10}px, 0) scale(${liftScale})`,
            transition: reduced ? "none" : `transform ${LIFT_SPRING.duration}ms ${LIFT_SPRING.easing}`,
          }}
          data-placement={layout.placement}
          onTransitionEnd={(e) => {
            if (closing && e.target === e.currentTarget && e.propertyName === "transform") finishClose();
          }}
        >
          <div
            className="g-lift-shadow"
            style={{ borderRadius: lift.built.radius, opacity: open ? 1 : 0, transition: `opacity ${reduced ? 200 : pop.duration}ms ease-out` }}
            aria-hidden="true"
          />
          <div ref={slotRef} className="g-lift-slot" />
        </div>
        <div
          className="g-react-bar g-glass g-heavy g-lift-surface"
          role="toolbar"
          onPointerDown={(ev) => {
            const i = chipIndexAt(ev.clientX, ev.clientY);
            scrub.current = { active: i >= 0, start: i, lens: i, picked: false };
            setLensIdx(i);
          }}
          onPointerMove={(ev) => {
            if (!scrub.current.active) return;
            const i = chipIndexAt(ev.clientX, ev.clientY);
            if (i === scrub.current.lens) return;
            scrub.current.lens = i;
            if (i >= 0) hapticSelection();
            setLensIdx(i);
          }}
          onPointerUp={(ev) => {
            const s = scrub.current;
            if (!s.active) return;
            s.active = false;
            const i = chipIndexAt(ev.clientX, ev.clientY);
            setLensIdx(-1);
            if (i >= 0) {
              // Released on an emoji (the one pressed, or another one slid
              // onto): pick it here. The lens re-render replaced the chip's
              // pressToActivate handlers, so its click must not also run.
              s.picked = true;
              beginClose();
              onReact(quick[i]);
            }
          }}
          onPointerCancel={() => { scrub.current.active = false; setLensIdx(-1); }}
          style={{
            top: layout.barTop,
            left: layout.barLeft,
            maxWidth: layout.barW,
            ...surface(isOwn ? "100%" : "0%", layout.barFromBelow ? "100%" : "0%"),
          }}
        >
          {quick.map((e, i) => (
            <button
              key={e}
              type="button"
              data-i={i}
              className={`emoji-chip${lensIdx === i ? " is-lens" : ""}`}
              aria-label={`${t(QUICK_EMOJI_NAMES[e] || "React")} ${e}`}
              {...act(() => {
                if (scrub.current.picked) { scrub.current.picked = false; return; }
                beginClose();
                onReact(e);
              })}
            >{e}</button>
          ))}
          <span className="g-react-sep" aria-hidden="true" />
          <button type="button" className="hover-bar-btn g-react-more" aria-label={t("More reactions")} {...act(onMore)}>
            <Plus size={20} />
          </button>
        </div>
        <div
          className="g-msg-stack"
          style={{ top: layout.menuTop, left: layout.menuLeft, width: layout.menuW }}
        >
          <div
            className="g-menu g-glass g-heavy g-lift-surface"
            role="menu"
            style={surface(isOwn ? "100%" : "0%", layout.menuFromAbove ? "0%" : "100%")}
          >
            <button type="button" className="g-mi" {...act(onReply)}><Reply size={19} />{t("Reply")}</button>
            {translate && (
              <button type="button" className="g-mi" data-testid="menu-translate" {...act(() => { beginClose(); translate.onPress(); })}>
                <Translate size={19} />
                <span className="mtr-gmi-text">
                  {translate.label}
                  {translate.sub ? <span className="mtr-gmi-sub">{translate.sub}</span> : null}
                </span>
              </button>
            )}
            {onCopy && (
              <button type="button" className="g-mi" {...act(onCopy)}><Copy size={19} />{t("Copy")}</button>
            )}
            {onHideSpoiler && (
              <button type="button" className="g-mi" {...act(() => { beginClose(); onHideSpoiler(); })}><EyeOff size={19} />{t("spo.hide")}</button>
            )}
            {onForward && (
              <button type="button" className="g-mi" data-testid="menu-forward" {...act(() => { beginClose(); onForward(); })}><ForwardGlyph size={19} />{t("msg4.forward.action")}</button>
            )}
            {onMarkUnread && (
              <button type="button" className="g-mi mku-gmi" data-testid="menu-mark-unread" {...act(() => { beginClose(); onMarkUnread(); })}>
                <MarkUnreadIcon size={19} />
                <span className="mku-gmi-text">
                  {t("mku.unread")}
                  <span className="mku-gmi-sub">{t("mku.unreadSub")}</span>
                </span>
              </button>
            )}
            {canPin && (
              <button type="button" className="g-mi" {...act(onPin)}>
                {isPinned ? <PinOff size={19} /> : <Pin size={19} />}
                {isPinned ? t("Unpin") : t("Pin")}
              </button>
            )}
            {canEdit && (
              <button type="button" className="g-mi" {...act(onEdit)}><Pencil size={19} />{t("Edit")}</button>
            )}
            {(canDelete || canReport) && <div className="g-msep" />}
            {canDelete && (
              <button type="button" className="g-mi danger" {...act(onDelete)}><Trash2 size={19} />{t("Delete")}</button>
            )}
            {canReport && (
              <button type="button" className="g-mi danger" {...act(onReport)}><Flag size={19} />{t("report.action")}</button>
            )}
          </div>
        </div>
      </div>
    </>,
    document.body
  );
}

// How long after a chat opens its existing messages count as history.
const OPEN_QUIET_MS = 700;
// The older rows of a long chat mount after the open transition (0.38s).
const OPEN_TAIL_MS = 450;
// Enough rows to overfill the visible list (a one-line bubble is ~34px).
function openTailCount() {
  const h = typeof window !== "undefined" ? window.innerHeight || 800 : 800;
  return Math.min(60, Math.max(16, Math.ceil(h / 30)));
}
function nowMs() {
  return typeof performance !== "undefined" && performance.now ? performance.now() : Date.now();
}

function onlyRemovals(diff) {
  return diff.removed.length > 0 && diff.added.length === 0;
}
function messageTs(m) {
  return parseAppDate(m?.timestamp || m?.created_at)?.getTime?.() || 0;
}
/** Newest message time in `msgs` (never below `floor`). */
function newestTsOf(msgs, floor = -Infinity) {
  let max = floor;
  for (let i = msgs.length - 1, n = 0; i >= 0 && n < 50; i -= 1, n += 1) {
    const ts = messageTs(msgs[i]);
    if (ts > max) max = ts;
  }
  return max;
}
function cssEscapeId(v) {
  const s = String(v ?? "");
  if (typeof CSS !== "undefined" && typeof CSS.escape === "function") return CSS.escape(s);
  return s.replace(/["\\]/g, "\\$&");
}

// Group header time: the clock today; "Yesterday 23:45" / "28 Nov 23:45" before
// that, so an older message still says when it was sent (the day row above
// gives only the day).
function formatTimestamp(iso, t) {
  const date = parseAppDate(iso);
  if (!date) return "";
  try {
    const now = new Date();
    const loc = intlLocaleTag(getLocale());
    const clock = formatMessageClock(date, loc);
    if (date.toDateString() === now.toDateString()) return clock;
    const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    if (t && date.toDateString() === yesterday.toDateString()) return `${t("Yesterday")} ${clock}`;
    const sameYear = date.getFullYear() === now.getFullYear();
    return `${formatMessageDate(date, loc, sameYear ? { month: "short", day: "numeric" } : { year: "numeric", month: "short", day: "numeric" })} ${clock}`;
  } catch {
    return "";
  }
}

/** Full date and time for a tooltip ("Friday, 28 November 2026 23:45"). */
function formatFullTimestamp(iso) {
  const date = parseAppDate(iso);
  if (!date) return "";
  try {
    return formatMessageDate(date, intlLocaleTag(getLocale()), { dateStyle: "full", timeStyle: "short" });
  } catch {
    return "";
  }
}
