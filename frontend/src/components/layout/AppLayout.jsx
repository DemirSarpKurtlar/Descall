import { useState, useCallback, useEffect, useLayoutEffect, useMemo, useRef, Suspense, lazy } from "react";
import { isDesktopShell } from "../../lib/desktopShell.js";
import { publishNowActivity } from "../../lib/stories/nowActivity.js";
import { conversationKey, shouldCloseDrawerForConversation } from "../../lib/mobileDrawer.js";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { Bell, X } from "../ui/Icon.jsx";
import NavigationRail from "./NavigationRail";
import ServerSidebar from "./ServerSidebar";
import ServersSidebar from "../servers/ServersSidebar";
import ChatPanel from "./ChatPanel";
import UserVoicePanel from "./UserVoicePanel";
import { shouldShowUserVoicePanel } from "../../lib/userVoicePanel";
import { isNativeMobileApp } from "../../lib/userVoicePanelEnv";
import { readDeviceLayout } from "../../lib/deviceLayout.js";
import { usePremium } from "../../premium/usePremium.js";
import ErrorBoundary from "../ErrorBoundary";
import { preloadWhenIdle } from "../../lib/preloadIdle";
import { preloadableLazy } from "../../lib/preloadableLazy";
import FeedbackNudgeBanner from "../feedback/FeedbackNudgeBanner";
import QuickFeedbackModal from "../feedback/QuickFeedbackModal";
import { feedbackOpenDetail } from "../../lib/feedbackForm";
import { useActivity } from "../../hooks/useActivity";
import { useMobile } from "../../hooks/useMobile";
import { useMobileKeyboard } from "../../hooks/useMobileKeyboard";
import { useEdgeSwipeBack } from "../../hooks/useEdgeSwipeBack";
import { conversationNavStep, serverNavKind, shouldFadeTab } from "../../lib/navTransition.js";
import { cancelGhostNav, finishGhostNav, playTabFade, prepareGhostNav } from "../../lib/navGhost.js";
import { useGlassUi } from "../../hooks/useGlassUi";
import { buildMainNavItems } from "./navConfig";
import { TabBarGlyph } from "./tabBarIcons";
import { GlassShellContext, GlassTabBar } from "./glass/GlassShell";
import { useTabBarDrag } from "../../hooks/useTabBarDrag";
import { useT } from "../../context/LocaleContext";
import { filterMainNavItems } from "../../lib/publicFeatures";
import CookieConsentBanner from "../../site/CookieConsentBanner";
import LegalContentModal from "../legal/LazyLegalContentModal";
import { HoverCardContext } from "../social/HoverCardContext";
import { DOT_BADGE, useNativeGlassTabBar } from "../../lib/nativeGlassTabBar";
import { nextMountedPanes, overlayOnScreen, tabPaneOf } from "../../lib/tabKeepAlive.js";
import TabKeepAlive from "./TabKeepAlive";
import { badgeLabel, buildNavBadges, pendingFriendBadge } from "../../lib/navBadges";
import { serversTabState } from "../../lib/deskRail.js";
import { mentionsForServer } from "../../lib/serverMentions.js";
import { isChannelEffectivelyMuted } from "../../lib/serverChannelMutes";
import { isServerMuted } from "../servers/hub/serverMute";
import { useServerIndicatorTick } from "../../hooks/useServerIndicatorTick.js";
import { PHONE_LAYOUT_QUERY, bottomTabBarFits, screenShortSide } from "../../lib/bottomTabBar";
import ConnectionPill from "./ConnectionPill";
import "../../styles/desk-nav.css";
import { useDeskNav } from "../../hooks/useDeskNav.js";
import { deskNavColumn, deskNavHomeRow } from "../../lib/deskNav.js";

// preloadableLazy, not lazy(): once the idle preload below has the chunk, these
// render at once. A plain lazy() still suspends on its first render, so the
// sidebar column showed its null fallback (no panel, the dark window behind it)
// until the retry render landed.
const ActivitySidebar = preloadableLazy(() => import("../activity/ActivitySidebar"));
const UserPanel = preloadableLazy(() => import("./UserPanel"));
// Descall+ / Ultra gaming and productivity (loaded only for members, never on iOS / Android).
const PremiumGamingHost = lazy(() => import("../../premium/gaming/PremiumGamingHost.jsx"));

const VIEW_EASE = [0.22, 1, 0.36, 1];

function mainViewId(activeView) {
  // One motion key for every view. A separate key per view remounts the
  // wrapper and lets the underlying server/group empty flash through.
  void activeView;
  return "app";
}

/**
 * Single shared layout, desktop grid, mobile drawer adaptation.
 */
export default function AppLayout({
  children,
  me,
  socket,
  onLogout,
  onProfileUpdated,
  activeDmUser,
  activeGroup,
  groups,
  dms,
  friends,
  onlineUsers,
  onDmSelect,
  onDmPrefAction,
  onGroupSelect,
  onSendMessage,
  onVoiceCall,
  onVideoCall,
  onGroupVoiceCall,
  onGroupVideoCall,
  onStartCall,
  onStartGroupCallFromCalls,
  onAdminClick,
  isAdmin,
  onRefreshGroups,
  onGroupCreated,
  onGroupLeft,
  onGroupRenamed,
  onGroupMemberAdded,
  onGroupMemberRemoved,
  onGroupRoleChanged,
  onRemovedGroupDismiss,
  onGroupAvatarChanged,
  onRefresh,
  friendNotice,
  activeCallBanner,
  onJoinActiveCall,
  onLeaveVoiceRoom,
  isInGroupVoiceRoom = false,
  onDismissActiveBanner,
  friendRequests,
  messageRequests,
  onAcceptFriend,
  onDeclineFriend,
  outgoingRequests,
  onCancelFriendRequest,
  onAcceptMessageRequest,
  onDeclineMessageRequest,
  notifPermission,
  onRequestNotifPermission,
  socketConnected = true,
  typingDmUser,
  typingGroupUsers,
  typingChannelUsers,
  onTypingDmStart,
  onTypingDmStop,
  onTypingGroupStart,
  onTypingGroupStop,
  onTypingChannelStart,
  onTypingChannelStop,
  dmUnread = {},
  groupUnread = {},
  myStatus = "online",
  onStatusChange,
  replyTo = null,
  onClearReply,
  editingMessage = null,
  onCancelEdit,
  onSaveEdit,
  activeView: controlledActiveView,
  onActiveViewChange,
  userPanelOpen: controlledUserPanelOpen,
  onUserPanelOpenChange,
  settingsTab,
  onSettingsTabChange,
  activeTimeout = null,
  friendsLoaded = true,
  groupsLoaded = true,
  servers = [],
  serversLoaded = false,
  historyLoadError = false,
  serversLoadError = false,
  activeServer = null,
  activeChannel = null,
  channelUnread = {},
  ownedServerCount = 0,
  maxOwnedServers = 10,
  onServerSelect,
  onChannelSelect,
  onServerBack,
  onChannelBack,
  onCreateServer,
  onLeaveServer,
  onDeleteServer,
  onCreateChannel,
  onUpdateChannel,
  onDeleteChannel,
  onRolesChanged,
  serverFolders = [],
  onServerFoldersChange,
  onMoveServerToFolder,
  onReorderServers,
  onRefreshServers,
  onJoinServer,
  onServerUpdated,
  serverVoice = null,
  call = null,
  groupCall = null,
}) {
  const t = useT();
  const { isMobile } = useMobile();
  const reduceMotion = useReducedMotion();
  // Liquid Glass navigation shell (Stage 2): iPhone app (html.glass-ui) + mobile
  // layout only. Off → the exact pre-glass tree (desktop / web / Android / iPad).
  const glassUi = useGlassUi();
  const glassShell = Boolean(glassUi && isMobile);
  // New desktop left navigation (draft A, lib/deskNav.js): Tauri desktop only for now.
  const deskNav = useDeskNav(isMobile);
  const animateMainViews = isMobile && !reduceMotion;
  // Touch tablets in the desktop layout (iPad / Android tablet app, iPad Safari)
  // have the same on-screen keyboard: the shell follows the visible height too.
  const [touchTablet] = useState(() => readDeviceLayout().tablet);
  useMobileKeyboard(isMobile || touchTablet);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [localActiveView, setLocalActiveView] = useState("chat");
  const [localUserPanelOpen, setLocalUserPanelOpen] = useState(false);
  const activeView = controlledActiveView ?? localActiveView;
  // The device's form factor never changes at runtime (the window does: isMobile).
  const [nativeTablet] = useState(() => isNativeMobileApp() && readDeviceLayout().tablet);
  const showUserVoicePanel = shouldShowUserVoicePanel({ isMobile, glassShell, native: isNativeMobileApp(), nativeTablet, view: activeView });
  const userPanelOpen = controlledUserPanelOpen ?? localUserPanelOpen;
  const setActiveView = useCallback((view) => {
    if (onActiveViewChange) onActiveViewChange(view);
    else setLocalActiveView(view);
  }, [onActiveViewChange]);
  const setUserPanelOpen = useCallback((open) => {
    if (onUserPanelOpenChange) onUserPanelOpenChange(open);
    else setLocalUserPanelOpen(open);
  }, [onUserPanelOpenChange]);
  const [showAddModal, setShowAddModal] = useState(false);
  const [addTab, setAddTab] = useState("friend");
  const [notifBannerDismissed, setNotifBannerDismissed] = useState(false);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [showFeedbackModal, setShowFeedbackModal] = useState(false);
  const [feedbackInitialType, setFeedbackInitialType] = useState("suggestion");
  const [feedbackOpen, setFeedbackOpen] = useState({ tab: "new", id: null, at: 0 });

  const activity = useActivity({ socket, me, friends });
  useEffect(() => {
    publishNowActivity(activity.currentActivity || null);
  }, [activity.currentActivity]);
  const { plan: premiumPlan } = usePremium();

  // Phone Liquid Glass: at <=768px the "drawer" is the full-screen list page
  // (glass/shell.css), not a side drawer, so its dimming backdrop has nothing
  // to dim. It only ever showed while the list slid away or back: a 55% black
  // + blur layer faded over the conversation on every chat open/back (the
  // B2 black flash), and in WebKit its exit animation could stall, leaving
  // the open chat dark. The classic 340px drawer keeps its backdrop.
  const [drawerIsPage, setDrawerIsPage] = useState(() => {
    try { return Boolean(window.matchMedia?.(PHONE_LAYOUT_QUERY)?.matches); } catch { return false; }
  });
  useEffect(() => {
    let mq = null;
    try { mq = window.matchMedia?.(PHONE_LAYOUT_QUERY) || null; } catch { mq = null; }
    if (!mq) return undefined;
    const sync = () => setDrawerIsPage(Boolean(mq.matches));
    sync();
    mq.addEventListener?.("change", sync);
    return () => mq.removeEventListener?.("change", sync);
  }, []);

  const closeMobileDrawer = useCallback(() => setMobileDrawerOpen(false), []);
  const openMobileDrawer = useCallback(() => setMobileDrawerOpen(true), []);

  useEffect(() => {
    const onOpenFeedback = (event) => {
      const d = feedbackOpenDetail(event?.detail || {});
      setFeedbackInitialType(d.type);
      setFeedbackOpen({ tab: d.tab, id: d.feedbackId, at: Date.now() });
      setShowFeedbackModal(true);
    };
    window.addEventListener("descall:open-feedback", onOpenFeedback);
    return () => window.removeEventListener("descall:open-feedback", onOpenFeedback);
  }, []);

  useEffect(
    () =>
      preloadWhenIdle([ActivitySidebar.preload, UserPanel.preload]),
    []
  );

  const openUserPanel = useCallback(() => {
    setUserPanelOpen(true);
    if (isMobile) setMobileDrawerOpen(false);
  }, [isMobile, setUserPanelOpen]);

  const closeUserPanel = useCallback(() => {
    setUserPanelOpen(false);
    // Activity is a full-page surface, never reopen the chat drawer over it.
    if (
      isMobile &&
      activeView !== "activity" &&
      !activeDmUser &&
      !activeGroup &&
      !(activeView === "servers" && activeChannel)
    ) {
      setMobileDrawerOpen(true);
    }
  }, [isMobile, activeDmUser, activeGroup, activeServer, activeChannel, activeView, setUserPanelOpen]);

  useEffect(() => {
    if (!isMobile) setMobileDrawerOpen(false);
  }, [isMobile]);

  // Mobile: keep the sidebar open for server list + channel list.
  // Only treat an opened channel as "in conversation" (main pane).
  // Activity owns the viewport (rail is inside their page or unused) —
  // forcing the drawer open here left a rail-only shell over it and broke layout.
  useEffect(() => {
    if (!isMobile) return;
    if (activeView === "activity") {
      setMobileDrawerOpen(false);
      return;
    }
    const inServersChannel = activeView === "servers" && !!activeChannel;
    if (!activeDmUser && !activeGroup && !inServersChannel) {
      setMobileDrawerOpen(true);
    }
  }, [isMobile, activeDmUser, activeGroup, activeChannel, activeView]);

  // A chat opened from outside the list (push tap, deep link, reload on
  // /direct/<user>, invite landing) must not stay hidden under the list.
  const conversationOpenKey = conversationKey({ dm: activeDmUser, group: activeGroup, channel: activeChannel });
  const lastConversationKeyRef = useRef("");
  useEffect(() => {
    const prev = lastConversationKeyRef.current;
    lastConversationKeyRef.current = conversationOpenKey;
    if (isMobile && shouldCloseDrawerForConversation(prev, conversationOpenKey)) setMobileDrawerOpen(false);
  }, [isMobile, conversationOpenKey]);

  useEffect(() => {
    if (!isMobile || !mobileDrawerOpen) return;
    // Phone web Liquid Glass: the document is the scroll container so Safari's
    // floating toolbar composites over the aurora. An inline overflow lock
    // clips that region to black. Native and the classic drawer keep the lock.
    const native = document.documentElement.classList.contains("native-app");
    if (glassShell && !native) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [isMobile, mobileDrawerOpen, glassShell]);

  useEffect(() => {
    if (!isMobile || !userPanelOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [isMobile, userPanelOpen]);

  useEffect(() => {
    if (!userPanelOpen) return;
    const onKey = (e) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      // Settings owns its Escape (UserPanel: overlays above it first, unsaved edits ask).
      if (document.querySelector(".user-settings")) return;
      closeUserPanel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [userPanelOpen, closeUserPanel]);

  const handleDmSelect = useCallback((dm) => {
    onDmSelect?.(dm);
    if (isMobile) setMobileDrawerOpen(false);
  }, [onDmSelect, isMobile]);

  const handleGroupSelect = useCallback((group) => {
    onGroupSelect?.(group);
    if (isMobile) setMobileDrawerOpen(false);
  }, [onGroupSelect, isMobile]);

  const handleOpenChatFromCalls = useCallback((user) => {
    if (!user?.id) return;
    setActiveView("chat");
    handleDmSelect(user);
  }, [handleDmSelect]);

  const handleOpenGroupFromCalls = useCallback((group) => {
    if (!group?.id) return;
    setActiveView("groups");
    handleGroupSelect(group);
  }, [handleGroupSelect]);

  const handleStartCall = useCallback((user, type = "voice") => {
    if (!user?.id) return;
    // Header calls are already inside this DM. The Calls tab (and the
    // friends voice button) are not, so open the same conversation first.
    // Otherwise the stage mounts over whichever view is current.
    handleOpenChatFromCalls(user);
    onStartCall?.(user, type);
  }, [handleOpenChatFromCalls, onStartCall]);

  const handleStartGroupCallFromCalls = useCallback((group, type = "voice") => {
    if (!group?.id) return;
    handleOpenGroupFromCalls(group);
    onStartGroupCallFromCalls?.(group, type);
  }, [handleOpenGroupFromCalls, onStartGroupCallFromCalls]);

  const handleViewChange = useCallback((view) => {
    // Parent onActiveViewChange owns the URL. Do NOT call onDmSelect(null) /
    // onGroupSelect(null) / onServerBack here, those navigate to /direct,
    // /groups, or /servers and race the destination path (first click looks
    // like a no-op; second click finally sticks).
    setActiveView(view);
    if (userPanelOpen) closeUserPanel();
    if (isMobile) {
      setMobileDrawerOpen(view !== "activity");
    }
  }, [isMobile, setActiveView, userPanelOpen, closeUserPanel]);

  const handleMobileBack = useCallback(() => {
    // Servers: channel → channel list → server list
    if (activeView === "servers" && activeChannel) {
      onChannelBack?.();
      openMobileDrawer();
      return;
    }
    if (activeView === "servers" && activeServer) {
      onServerBack?.();
      openMobileDrawer();
      return;
    }
    if (activeDmUser) onDmSelect?.(null);
    if (activeGroup) onGroupSelect?.(null);
    openMobileDrawer();
  }, [
    activeView,
    activeDmUser,
    activeGroup,
    activeServer,
    activeChannel,
    onDmSelect,
    onGroupSelect,
    onServerBack,
    onChannelBack,
    openMobileDrawer,
  ]);


  const isElectron = isDesktopShell();
  const inServersChannel = activeView === "servers" && !!activeServer && !!activeChannel;
  const inConversation = !!(activeDmUser || activeGroup || inServersChannel);
  // body.app-in-conversation mirrors .app-root.in-conversation for glass/shell.css. It used
  // to be body:has(.app-root.in-conversation): a :has() on <body> made every hover and scroll
  // in the app restyle thousands of elements (performance-01).
  const bodyInConversation = isMobile && inConversation;
  useEffect(() => {
    document.body.classList.toggle("app-in-conversation", bodyInConversation);
    return () => document.body.classList.remove("app-in-conversation");
  }, [bodyInConversation]);
  const skipToConversation = (e) => {
    e.preventDefault();
    const panel = document.querySelector(".main-panel");
    if (!panel) return;
    // The newest message (the list's roving focus stop), else the composer, else the panel.
    const target = panel.querySelector('.message-bubble[tabindex="0"]') || panel.querySelector("textarea.composer-input");
    if (target) { target.focus(); return; }
    if (!panel.hasAttribute("tabindex")) panel.setAttribute("tabindex", "-1");
    panel.focus();
  };
  // Mobile main navigation: the bottom tab bar and the rail + list drawer only
  // show on root tabs. Inner screens (open DM / group / channel, settings) hide
  // it. Only those screens
  // get the iOS edge swipe-back; it runs the same back handler as their ‹ button.
  // iPad (iPad UA, >768px): tablet layout, the rail navigates; no bottom bar.
  const [screenShort] = useState(() => screenShortSide());
  const tabBarFits = bottomTabBarFits({ phoneLayout: drawerIsPage, screenShort });
  const showMobileTabBar = isMobile && tabBarFits && !inConversation && (!userPanelOpen || glassShell);
  const mobileNavHidden = isMobile && !mobileDrawerOpen && !showMobileTabBar;
  const mainSlotRef = useRef(null);
  const sidebarShellRef = useRef(null);
  const conversationNav = useEdgeSwipeBack({
    // Settings has its own swipe-back (UserPanel); Activity keeps its rail.
    enabled: mobileNavHidden && !userPanelOpen && activeView !== "activity" && inConversation,
    onBack: handleMobileBack,
    surfaceRef: mainSlotRef,
    // The list drawer is the real previous screen of a conversation, it slides
    // in live underneath.
    underlayRef: sidebarShellRef,
    placeholder: false,
    priority: 10,
    // iOS push / pop (‹ and opening a chat) on the phone layout only.
    animate: tabBarFits,
  });
  // ‹ in the chat header (and the Android back key, which clicks it): the same
  // motion as a finished swipe, then handleMobileBack. The open chat stays
  // mounted and untouched until it is off screen.
  const animatedMobileBack = useCallback(() => {
    if (conversationNav.back()) return;
    handleMobileBack();
  }, [conversationNav, handleMobileBack]);
  // Opening a chat from the list pushes it in from the right (lib/navTransition.js).
  const conversationNavRef = useRef(null);
  useLayoutEffect(() => {
    const { state, action } = conversationNavStep(conversationNavRef.current, {
      isMobile,
      phoneLayout: tabBarFits,
      drawerOpen: mobileDrawerOpen,
      inConversation,
      settingsOpen: userPanelOpen,
      view: activeView,
      key: conversationOpenKey,
    });
    conversationNavRef.current = state;
    if (action === "push") conversationNav.push();
    else if (action === "cancel") conversationNav.cancel();
  }, [conversationNav, isMobile, tabBarFits, mobileDrawerOpen, inConversation, userPanelOpen, activeView, conversationOpenKey]);

  // Servers drawer: list → server (channel list) pushes, the server's ‹ pops.
  // ServersSidebar swaps its whole tree, so the outgoing screen is kept as a
  // snapshot for the length of the transition (lib/navGhost.js).
  const phoneNav = isMobile && tabBarFits && drawerIsPage;
  const sidebarPage = useCallback(
    () =>
      sidebarShellRef.current?.querySelector(
        ":scope > .sidebar-secondary, :scope > .activity-sidebar, :scope > [data-tab-page][data-active=\"true\"] > .sidebar-secondary, :scope > [data-tab-page][data-active=\"true\"] > .activity-sidebar"
      ) || null,
    [],
  );
  const handleSelectServer = useCallback((server) => {
    if (phoneNav && mobileDrawerOpen && !activeServer && server?.id && !userPanelOpen) {
      prepareGhostNav({ kind: "push", host: sidebarShellRef.current, outgoing: sidebarPage() });
    }
    onServerSelect?.(server);
  }, [phoneNav, mobileDrawerOpen, activeServer, userPanelOpen, sidebarPage, onServerSelect]);
  const handleServerListBack = useCallback(() => {
    if (phoneNav && mobileDrawerOpen && activeServer && !userPanelOpen) {
      prepareGhostNav({ kind: "pop", host: sidebarShellRef.current, outgoing: sidebarPage() });
    }
    onServerBack?.();
  }, [phoneNav, mobileDrawerOpen, activeServer, userPanelOpen, sidebarPage, onServerBack]);
  const activeServerId = activeServer?.id != null ? String(activeServer.id) : "";
  const serverNavIdRef = useRef(activeServerId);
  useLayoutEffect(() => {
    const prev = serverNavIdRef.current;
    serverNavIdRef.current = activeServerId;
    const kind = serverNavKind(prev, activeServerId);
    if (!kind) return;
    if (!finishGhostNav(kind, sidebarPage())) cancelGhostNav();
  }, [activeServerId, sidebarPage]);

  // Bottom tab switch: the new root page is on screen in the same frame (its
  // list kept mounted, see tabKeepAlive below) and only its opacity eases in
  // on the compositor (lib/navGhost.js playTabFade).
  const tabNavViewRef = useRef(activeView);
  useLayoutEffect(() => {
    const prevView = tabNavViewRef.current;
    tabNavViewRef.current = activeView;
    if (prevView === activeView) return undefined;
    cancelGhostNav();
    if (!shouldFadeTab({ prevView, nextView: activeView, isMobile: phoneNav, phoneLayout: phoneNav, inConversation, settingsOpen: userPanelOpen })) return undefined;
    // A tab is never a slide: the list drawer jumps to its place (its 0.38 s
    // CSS slide is for the classic side drawer). The transition is switched
    // off inline for the next frame instead of forcing a style flush here
    // (reading the computed transform in the commit restyled the whole new
    // page a second time: ~50 ms per switch on a 4x slowed phone).
    const shell = sidebarShellRef.current;
    const prevTransition = shell ? shell.style.transition : "";
    let raf = 0;
    if (shell) {
      shell.style.transition = "none";
      raf = requestAnimationFrame(() => {
        raf = requestAnimationFrame(() => {
          raf = 0;
          shell.style.transition = prevTransition;
        });
      });
    }
    // The page on screen: the list page (drawer) on most tabs, the main view on Activity.
    const page = mobileDrawerOpen ? sidebarPage() : mainSlotRef.current?.querySelector(":scope > .app-main-view") || null;
    if (page) playTabFade(page);
    return () => {
      if (raf && shell) {
        cancelAnimationFrame(raf);
        shell.style.transition = prevTransition;
      }
    };
  }, [activeView, phoneNav, inConversation, userPanelOpen, mobileDrawerOpen, sidebarPage]);
  // Visited tab pages stay mounted (hidden + frozen) on the phone layout, so a
  // switch back is a style flip instead of a rebuild. Decided during render:
  // the pane on screen has to change in the same commit as activeView.
  const activePane = tabPaneOf(activeView);
  const mountedPanesRef = useRef(null);
  // The pane on screen at the previous render. mountedPanes is in first-visit
  // order, so its last entry is not the previous pane once a tab is revisited.
  const lastActivePaneRef = useRef(null);
  const prevPanes = mountedPanesRef.current || [activePane];
  const prevActivePane = lastActivePaneRef.current;
  lastActivePaneRef.current = activePane;
  const paneChanged = prevActivePane != null && prevActivePane !== activePane;
  const mountedPanes = nextMountedPanes(prevPanes, activePane, {
    // A sheet / menu open at the switch may belong to the page going away
    // (portaled to <body>): that page is unmounted as before.
    keep: phoneNav && !(paneChanged && overlayOnScreen()),
  });
  mountedPanesRef.current = mountedPanes;
  // Root tabs have no previous page: an edge drag is fully inert there (no
  // rubber-band, no navigation), same as iOS root views (2.9.151).
  // On a narrow conversation surface the fixed banner sits directly over the
  // DM header, stealing profile/voice-call taps. Offer it once the user leaves
  // the conversation instead.
  const showNotifBanner =
    !isElectron &&
    !notifBannerDismissed &&
    notifPermission === "default" &&
    !(isMobile && inConversation);
  // UI audit #2: the permission card reserves its own row (the shell is pushed
  // down by its measured height) instead of covering the rail logo and the
  // list / conversation titles.
  const [notifBannerEl, setNotifBannerEl] = useState(null);
  const [notifBannerH, setNotifBannerH] = useState(0);
  useEffect(() => {
    if (!notifBannerEl || typeof ResizeObserver === "undefined") {
      setNotifBannerH(0);
      return undefined;
    }
    const measure = () => setNotifBannerH(Math.ceil(notifBannerEl.getBoundingClientRect().height));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(notifBannerEl);
    return () => ro.disconnect();
  }, [notifBannerEl]);

  const handleAddClick = (tab) => {
    const nextTab =
      tab === "friend" || tab === "group" || tab === "quickadd"
        ? tab
        : activeView === "groups"
          ? "group"
          : "friend";
    setAddTab(nextTab);
    setShowAddModal(true);
    // Activity replaces ServerSidebar (where the Add Friend modal lives).
    // Switch to Friends so the modal can mount, otherwise the CTA is a no-op.
    if (activeView === "activity") {
      setActiveView("friends");
      if (isMobile) setMobileDrawerOpen(true);
    }
  };

  // One badge map for the desktop rail, the glass / native tab bars and the classic
  // mobile tab bar (lib/navBadges.js): friends = incoming friend + message requests.
  const pendingFriendCount = pendingFriendBadge({ friendRequests, messageRequests });
  // Sunucular tab (Discord, rules #19): red = mentions of every server, white dot = unread only.
  const indicatorTick = useServerIndicatorTick();
  const serversTab = useMemo(
    () => serversTabState(servers || [], {
      channelUnread,
      isMuted: isServerMuted,
      mentionsOf: mentionsForServer,
      channelMuted: (ch) => isChannelEffectivelyMuted(ch.id, ch.parentId ?? null),
    }),
    // indicatorTick: mention counts and mutes live outside React state.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [servers, channelUnread, indicatorTick]
  );
  const navBadges = useMemo(
    () => buildNavBadges({ dmUnread, groupUnread, channelUnread, pendingFriends: pendingFriendCount, serversTab }),
    [dmUnread, groupUnread, channelUnread, pendingFriendCount, serversTab]
  );

  // Native iOS tab bar: DOT_BADGE asks DescallGlassTabBarView for the small white dot.
  const nativeBadges = useMemo(
    () => (navBadges.serversDot && !navBadges.servers ? { ...navBadges, servers: DOT_BADGE } : navBadges),
    [navBadges]
  );

  const glassTabItems = useMemo(
    () => (glassShell ? filterMainNavItems(buildMainNavItems(t)) : []),
    [glassShell, t]
  );
  const classicTabItems = useMemo(() => {
    if (glassShell) return [];
    const main = filterMainNavItems(
      [
        { id: "chat", label: t("Chat") },
        { id: "servers", label: t("Servers") },
        { id: "friends", label: t("Friends") },
        { id: "calls", label: t("Calls") },
        { id: "activity", label: t("Activity") },
      ]
    );
    return [...main, { id: "you", label: t("You"), settings: true }];
  }, [glassShell, t]);
  const classicActiveIndex = Math.max(0, classicTabItems.findIndex((item) => item.id === activeView));
  const { navRef: classicNavRef, lensRef: classicLensRef } = useTabBarDrag({
    count: classicTabItems.length,
    activeIndex: classicActiveIndex,
    enabled: !glassShell && showMobileTabBar && classicTabItems.length > 1,
    mode: "stride",
    hotClass: "active",
    onCommit: (index) => {
      const item = classicTabItems[index];
      if (!item) return;
      if (item.settings) openUserPanel();
      else if (item.id !== activeView) handleViewChange(item.id);
    },
  });
  // iOS 26 app: Apple's Liquid Glass UITabBar over the WebView. True only
  // while the native bar is confirmed on screen; otherwise the web bar shows.
  const nativeTabBarActive = useNativeGlassTabBar({
    enabled: glassShell && showMobileTabBar,
    items: glassTabItems,
    activeId: userPanelOpen ? null : activeView,
    badges: nativeBadges,
    onSelect: handleViewChange,
  });
  // Desktop hover profile card (design C, 3.7.13): live activity, voice, DM.
  const hoverCardValue = useMemo(
    () => ({
      friendPresence: activity?.friendPresence || null,
      voiceStatesByServer: serverVoice?.voiceStatesByServer || null,
      servers,
      sendDm: socket ? (toUserId, text) => socket.emit("dm:send", { toUserId, text }) : null,
      openDm: handleOpenChatFromCalls,
      meId: me?.id || null,
    }),
    [activity?.friendPresence, serverVoice?.voiceStatesByServer, servers, socket, handleOpenChatFromCalls, me?.id]
  );

  // Draft A desktop navigation: what the server rail and the home column need from the shell.
  const homeUnread = (Number(navBadges.chat) || 0) + (Number(navBadges.groups) || 0);
  const goHome = useCallback(() => handleViewChange("chat"), [handleViewChange]);
  const deskRail = useMemo(
    () => ({
      homeActive: activeView !== "servers" || !activeServer,
      homeBadge: homeUnread,
      onHome: goHome,
      isAdmin: Boolean(isAdmin),
      onAdminClick,
    }),
    [activeView, activeServer, homeUnread, goHome, isAdmin, onAdminClick]
  );
  const deskHomeConversationOpen = Boolean(activeDmUser || activeGroup);
  const deskDmCallPeerId = call?.isInCall && call?.peer?.id != null ? String(call.peer.id) : null;
  const deskGroupCallId = groupCall?.isInCall && groupCall?.activeGroupId != null ? String(groupCall.activeGroupId) : null;
  const deskGroupCallCount = deskGroupCallId ? (Array.isArray(groupCall?.participants) ? groupCall.participants.length : 0) + 1 : 0;
  const deskBannerGroupId = groupCall?.activeCallBanner?.groupId != null ? String(groupCall.activeCallBanner.groupId) : null;
  const deskBannerCount = deskBannerGroupId ? Number(groupCall.activeCallBanner.participantCount) || 0 : 0;
  const deskHome = useMemo(
    () => ({
      row: deskNavHomeRow({ activeView, conversationOpen: deskHomeConversationOpen, startOn: true }),
      onStart: goHome,
      onFriends: () => handleViewChange("friends"),
      onOpenView: handleViewChange,
      friendsBadge: Number(navBadges.friends) || 0,
      onOpenSettings: openUserPanel,
      servers,
      onSelectServer: (server) => onServerSelect?.(server),
      // Mağaza row: the full-page Store in the main area (/store, components/store/DeskStorePage.jsx).
      onOpenShop: () => handleViewChange("store"),
      // Davet et row: the Davet merdiveni page in the main area (/friends/invite).
      onOpenInvite: () => handleViewChange("invite"),
      // Calls I am in: the DM peer (connected) and my group call (people incl. me).
      dmCallPeerId: deskDmCallPeerId,
      myGroupCall: deskGroupCallId ? { groupId: deskGroupCallId, count: deskGroupCallCount } : null,
      // A group call I can join (the app's join banner), for the row's "Seste" line.
      bannerGroupCall: deskBannerGroupId && deskBannerCount ? { groupId: deskBannerGroupId, count: deskBannerCount } : null,
    }),
    [activeView, deskHomeConversationOpen, goHome, handleViewChange, navBadges.friends, openUserPanel, servers, onServerSelect, onSettingsTabChange, deskDmCallPeerId, deskGroupCallId, deskGroupCallCount, deskBannerGroupId, deskBannerCount]
  );

  // Mağaza page (desk nav only): profile updates (balance, equipped items) and the Settings
  // tabs it hands off to (Envanter, Kazan, Hediye et).
  const deskStoreProps = useMemo(
    () => (deskNav ? { onProfileUpdated, onOpenSettingsTab: (tab) => (onSettingsTabChange ? onSettingsTabChange(tab) : openUserPanel()) } : null),
    [deskNav, onProfileUpdated, onSettingsTabChange, openUserPanel]
  );

  const glassShellValue = useMemo(
    () =>
      glassShell
        ? { me, myStatus, onRefresh }
        : null,
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [glassShell, me, myStatus, onRefresh]
  );

  const handleVoiceClick = () => {
    if (activeDmUser && onVoiceCall) onVoiceCall();
    else if (activeGroup && onGroupVoiceCall) onGroupVoiceCall();
  };

  const [consentLegal, setConsentLegal] = useState(null);

  return (
    <GlassShellContext.Provider value={glassShellValue}>
    <HoverCardContext.Provider value={hoverCardValue}>
    <div
      className={`app-root${isMobile ? " is-mobile" : ""}${glassShell ? " g-shell" : ""}${mobileDrawerOpen ? " mobile-drawer-open" : ""}${userPanelOpen ? " mobile-settings-open" : ""}${isMobile && inConversation ? " in-conversation" : ""}${showUserVoicePanel ? " has-uvp" : ""}${deskNav ? " desknav" : ""}${showNotifBanner && notifBannerH ? " has-notif-banner" : ""}`}
      data-view={activeView}
      style={showNotifBanner && notifBannerH ? { "--notif-banner-h": `${notifBannerH}px` } : undefined}
    >
      {inConversation && !isMobile ? (
        // Past the rail and the chat list straight to the open conversation (WCAG 2.4.1).
        <a href="#conversation" className="a11y-skip" onClick={skipToConversation}>
          {t("a11y.chat.skipToConversation")}
        </a>
      ) : null}
      <div className="g-theme-stage" aria-hidden="true">
        <span className="g-theme-wash" />
        <span className="g-theme-drift" />
        <span className="g-theme-specks" />
        <span className="g-theme-sheen" />
      </div>
      <AnimatePresence>
        {showNotifBanner && (
          <motion.div
            initial={{ y: isMobile ? 24 : -24, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: isMobile ? 24 : -24, opacity: 0 }}
            transition={{ type: "spring", damping: 28, stiffness: 380 }}
            className="app-notif-banner"
            ref={setNotifBannerEl}
          >
            <span className="app-notif-banner-icon" aria-hidden="true"><Bell size={16} strokeWidth={2} /></span>
            <span className="app-notif-banner-text">{t("Allow notifications for messages, calls, and mentions")}</span>
            <button
              type="button"
              className="app-notif-banner-btn"
              onClick={async () => {
                await onRequestNotifPermission?.();
                setNotifBannerDismissed(true);
              }}
            >
              {t("Allow")}
            </button>
            <button
              type="button"
              className="app-notif-banner-dismiss"
              onClick={() => setNotifBannerDismissed(true)}
             aria-label={t("Close")}>
              <X size={14} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Phone: offline / reconnecting / back online capsule (lib/connectionPill.js). */}
      {isMobile && me ? <ConnectionPill connected={socketConnected} /> : null}

      {/* Soft feedback reminder, top banner, auto-hides in 10s */}
      {me && !showNotifBanner && <FeedbackNudgeBanner enabled />}
      <QuickFeedbackModal isOpen={showFeedbackModal} initialType={feedbackInitialType} initialTab={feedbackOpen.tab} initialId={feedbackOpen.id} onClose={() => setShowFeedbackModal(false)} />

      {/* Mobile drawer backdrop */}
      <AnimatePresence>
        {isMobile && mobileDrawerOpen && !(glassShell && drawerIsPage) && (
          <motion.button
            type="button"
            className="mobile-drawer-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            aria-label={t("Close menu")}
            onClick={closeMobileDrawer}
          />
        )}
      </AnimatePresence>

      {/* Sidebar shell: left vertical nav rail + list sidebar (desktop + mobile drawer). */}
      <div ref={sidebarShellRef} className={`app-sidebar-shell${mobileDrawerOpen ? " open" : ""}`}>
        <NavigationRail
          activeView={activeView}
          onViewChange={handleViewChange}
          onAdminClick={onAdminClick}
          onUserClick={openUserPanel}
          onAddClick={handleAddClick}
          onVoiceClick={handleVoiceClick}
          me={me}
          isAdmin={isAdmin}
          myStatus={myStatus}
          onStatusChange={onStatusChange}
          onProfileUpdated={onProfileUpdated}
          badges={navBadges}
          glass={glassShell}
          statusOnly={deskNav}
        />

        {(() => {
          // Not loaded yet (first open before the idle preload): keep an empty
          // frosted list panel in the column instead of a hole.
          const pageFor = (pane, desk = null) =>
            pane === "activity" ? (
              <Suspense fallback={<aside className="sidebar-secondary activity-sidebar" aria-busy="true" />}>
                <ErrorBoundary scope="pane">
                  <ActivitySidebar
                    friends={friends}
                    friendPresence={activity.friendPresence}
                    onlineUsers={onlineUsers}
                    onRefresh={onRefresh}
                    isMobile={isMobile}
                    onAddFriend={() => handleAddClick("friend")}
                    onFriendSelect={handleDmSelect}
                    me={me}
                    myStatus={myStatus}
                    history={activity.history}
                    historyLoaded={activity.historyLoaded !== false}
                    currentActivity={activity.currentActivity}
                    privacy={activity.settings?.privacy}
                  />
                </ErrorBoundary>
              </Suspense>
            ) : pane === "servers" ? (
              <ServersSidebar
                servers={servers}
                serversLoaded={serversLoaded}
                loadError={serversLoadError}
                serverFolders={serverFolders}
                onServerFoldersChange={onServerFoldersChange}
                onMoveServerToFolder={onMoveServerToFolder}
                activeServer={activeServer}
                activeChannel={activeChannel}
                channelUnread={channelUnread}
                ownedCount={ownedServerCount}
                maxOwned={maxOwnedServers}
                onSelectServer={handleSelectServer}
                onSelectChannel={onChannelSelect}
                onBackToList={handleServerListBack}
                onCreateServer={onCreateServer}
                onLeaveServer={onLeaveServer}
                onDeleteServer={onDeleteServer}
                onCreateChannel={onCreateChannel}
                onUpdateChannel={onUpdateChannel}
                onDeleteChannel={onDeleteChannel}
                onRolesChanged={onRolesChanged}
                onReorderServers={onReorderServers}
                onRefresh={onRefreshServers}
                onJoinServer={onJoinServer}
                onServerUpdated={onServerUpdated}
                serverVoice={serverVoice}
                onMobileClose={isMobile ? closeMobileDrawer : undefined}
                isMobile={isMobile}
                me={me}
                friends={friends}
                onlineUsers={onlineUsers}
                onStartDm={handleOpenChatFromCalls}
                onStartCall={handleStartCall}
                onSendDm={socket ? (toUserId, text) => socket.emit("dm:send", { toUserId, text }) : undefined}
                deskNav={deskNav}
                deskColumn={Boolean(desk?.deskColumn)}
                deskRail={deskNav ? deskRail : null}
              />
            ) : (
              <ServerSidebar
                collapsed={sidebarCollapsed}
                onToggleCollapse={() => setSidebarCollapsed(!sidebarCollapsed)}
                activeView={activeView}
                activeDmUser={activeDmUser}
                activeGroup={activeGroup}
                groups={groups}
                dms={dms}
                friends={friends}
                onlineUsers={onlineUsers}
                socket={socket}
                me={me}
                onDmSelect={handleDmSelect}
                onDmPrefAction={onDmPrefAction}
                onGroupSelect={handleGroupSelect}
                showAddModal={showAddModal}
                setShowAddModal={setShowAddModal}
                addTab={addTab}
                setAddTab={setAddTab}
                onFriendSelect={handleDmSelect}
                onRefreshGroups={onRefreshGroups}
                onGroupCreated={onGroupCreated}
                onGroupLeft={onGroupLeft}
                onGroupRenamed={onGroupRenamed}
                onGroupMemberAdded={onGroupMemberAdded}
                onGroupAvatarChanged={onGroupAvatarChanged}
                onRefresh={onRefresh}
                friendRequests={friendRequests}
                messageRequests={messageRequests}
                onAcceptFriend={onAcceptFriend}
                onDeclineFriend={onDeclineFriend}
                outgoingRequests={outgoingRequests}
                onCancelFriendRequest={onCancelFriendRequest}
                onAcceptMessageRequest={onAcceptMessageRequest}
                onDeclineMessageRequest={onDeclineMessageRequest}
                onMobileClose={isMobile ? closeMobileDrawer : undefined}
                isMobile={isMobile}
                dmUnread={dmUnread}
                groupUnread={groupUnread}
                friendsLoaded={friendsLoaded}
                groupsLoaded={groupsLoaded}
                onStartCall={handleStartCall}
                onStartGroupCall={handleStartGroupCallFromCalls}
                onOpenChatFromCalls={handleOpenChatFromCalls}
                onOpenGroupFromCalls={handleOpenGroupFromCalls}
                keepSections={phoneNav}
                deskNav={Boolean(deskNav && desk?.deskHome)}
                deskHome={deskNav && desk?.deskHome ? deskHome : null}
              />
            );
          // New desktop navigation (draft A): the server rail (rendered by ServersSidebar,
          // which owns every server modal and menu) is always there; next to it either the
          // open server's channels or the home column with the one conversation list.
          if (deskNav) {
            const column = deskNavColumn({ activeView, activeServer });
            return (
              <>
                {pageFor("servers", { deskColumn: column === "server" })}
                {column === "home" ? pageFor("chat", { deskHome: true }) : null}
              </>
            );
          }
          // Desktop / tablet: the page is a direct grid child of the shell
          // (display: contents), exactly as before. Phone: one kept-alive
          // wrapper per visited page (lib/tabKeepAlive.js).
          if (!phoneNav) return pageFor(activePane);
          return mountedPanes.map((pane) => (
            <TabKeepAlive key={pane} pane={pane} active={pane === activePane}>
              {pageFor(pane)}
            </TabKeepAlive>
          ));
        })()}
        {showUserVoicePanel ? (
          <UserVoicePanel
            me={me}
            myStatus={myStatus}
            currentActivity={activity.currentActivity}
            call={call}
            groupCall={groupCall}
            serverVoice={serverVoice}
            groups={groups}
            servers={servers}
            socket={socket}
            onOpenSettings={openUserPanel}
            onOpenDm={handleOpenChatFromCalls}
            onOpenGroup={handleOpenGroupFromCalls}
            onOpenServer={(server) => {
              setActiveView("servers");
              onServerSelect?.(server);
            }}
          />
        ) : null}
      </div>

      <div ref={mainSlotRef} className="app-main-slot">
        {/* presenceAffectsLayout={false}: with the default (true) framer-motion's
            PresenceChild hands down a new PresenceContext value on every render
            (Math.random() dependency), so each AppLayout render (presence, a
            message in another chat, ...) re-rendered every motion element of the
            open chat, memoized message bubbles included. Nothing here uses
            layout animations against the exiting view. */}
        <AnimatePresence initial={false} presenceAffectsLayout={false}>
          <motion.div
            key={mainViewId(activeView)}
            className="app-main-view"
            initial={animateMainViews ? (glassShell ? { opacity: 0 } : { opacity: 0, y: 20 }) : false}
            animate={glassShell ? { opacity: 1 } : { opacity: 1, y: 0 }}
            exit={
              animateMainViews
                ? glassShell
                  ? { opacity: 0, position: "absolute", top: 0, left: 0, right: 0, height: "100%" }
                  : { opacity: 0, y: 12, position: "absolute", top: 0, left: 0, right: 0, height: "100%" }
                : undefined
            }
            transition={
              animateMainViews
                ? glassShell
                  ? { duration: 0.18, ease: "easeOut" } // iOS tab switch: instant, cross-fade only
                  : { duration: 0.38, ease: VIEW_EASE }
                : { duration: 0 }
            }
          >
            <div className="app-chat-keep">
              <ErrorBoundary scope="pane">
              <ChatPanel
                socketConnected={socketConnected}
                activitySplitView={isMobile && !drawerIsPage}
                historyLoadError={historyLoadError}
                dms={dms}
                onDmPrefAction={onDmPrefAction}
                onGroupAvatarChanged={onGroupAvatarChanged}
                onGroupLeft={onGroupLeft}
                onGroupRenamed={onGroupRenamed}
                onGroupMemberAdded={onGroupMemberAdded}
                onGroupMemberRemoved={onGroupMemberRemoved}
                onGroupRoleChanged={onGroupRoleChanged}
                onRemovedGroupDismiss={onRemovedGroupDismiss}
                activeView={activeView}
                activeDmUser={activeDmUser}
                activeGroup={activeGroup}
                activeServer={activeServer}
                activeChannel={activeChannel}
                socket={socket}
                me={me}
                activeTimeout={activeTimeout}
                sidebarCollapsed={sidebarCollapsed}
                onlineUsers={onlineUsers}
                friendNotice={friendNotice}
                onSendMessage={onSendMessage}
                onVoiceCall={onVoiceCall}
                onVideoCall={onVideoCall}
                onGroupVoiceCall={onGroupVoiceCall}
                onGroupVideoCall={onGroupVideoCall}
                activeCallBanner={activeCallBanner}
                onJoinActiveCall={onJoinActiveCall}
                onLeaveVoiceRoom={onLeaveVoiceRoom}
                isInGroupVoiceRoom={isInGroupVoiceRoom}
                onDismissActiveBanner={onDismissActiveBanner}
                activity={{ ...activity, me }}
                friends={friends}
                typingDmUser={typingDmUser}
                typingGroupUsers={typingGroupUsers}
                typingChannelUsers={typingChannelUsers}
                onTypingDmStart={onTypingDmStart}
                onTypingDmStop={onTypingDmStop}
                onTypingGroupStart={onTypingGroupStart}
                onTypingGroupStop={onTypingGroupStop}
                onTypingChannelStart={onTypingChannelStart}
                onTypingChannelStop={onTypingChannelStop}
                replyTo={replyTo}
                onClearReply={onClearReply}
                editingMessage={editingMessage}
                onCancelEdit={onCancelEdit}
                onSaveEdit={onSaveEdit}
                isMobile={isMobile}
                // Tablet layout keeps rail + list on screen (mockups): no
                // drawer menu / back chevron there.
                onMenuClick={tabBarFits ? openMobileDrawer : undefined}
                onMobileBack={animatedMobileBack}
                showMobileBack={isMobile && inConversation && tabBarFits}
                onAddClick={handleAddClick}
                onViewChange={handleViewChange}
                onStartCall={handleStartCall}
                onStartGroupCall={handleStartGroupCallFromCalls}
                onOpenChatFromCalls={handleOpenChatFromCalls}
                onOpenGroupFromCalls={handleOpenGroupFromCalls}
                onStartDm={handleOpenChatFromCalls}
                onRefresh={onRefresh}
                groups={groups}
                serverVoice={serverVoice}
                deskNav={deskNav}
                deskStore={deskStoreProps}
                friendRequests={friendRequests}
                messageRequests={messageRequests}
                outgoingRequests={outgoingRequests}
                onAcceptFriend={onAcceptFriend}
                onDeclineFriend={onDeclineFriend}
                onCancelFriendRequest={onCancelFriendRequest}
                onAcceptMessageRequest={onAcceptMessageRequest}
                onDeclineMessageRequest={onDeclineMessageRequest}
                friendsLoaded={friendsLoaded}
              >
                {children}
              </ChatPanel>
              </ErrorBoundary>
            </div>
          </motion.div>
        </AnimatePresence>
      </div>

      <AnimatePresence>
        {userPanelOpen && (
          <Suspense fallback={null}>
            <ErrorBoundary scope="pane">
              <UserPanel
                key="user-settings-panel"
                me={me}
                onClose={closeUserPanel}
                onLogout={onLogout}
                onProfileUpdated={onProfileUpdated}
                myStatus={myStatus}
                onStatusChange={onStatusChange}
                initialTab={settingsTab}
                onTabChange={onSettingsTabChange}
                activity={activity}
              />
            </ErrorBoundary>
          </Suspense>
        )}
      </AnimatePresence>

      {glassShell ? (
        showMobileTabBar ? (
          <>
            <div className="g-edge-bot" aria-hidden="true" />
            <GlassTabBar
              items={glassTabItems}
              activeId={userPanelOpen ? null : activeView}
              onSelect={handleViewChange}
              badges={navBadges}
              nativeActive={nativeTabBarActive}
            />
          </>
        ) : null
      ) : null}
      {!glassShell && showMobileTabBar && (
        <nav className="mobile-tab-bar" ref={classicNavRef} aria-label={t("Primary")} style={{ touchAction: "pan-y" }}>
          <span ref={classicLensRef} className="mobile-tab-lens" aria-hidden="true" />
          {classicTabItems.map((item, index) => {
            const on = item.settings ? false : activeView === item.id;
            const badge = item.settings ? "" : badgeLabel(navBadges[item.id]);
            const dot = !badge && item.id === "servers" && navBadges.serversDot;
            return (
              <button
                key={item.id}
                type="button"
                data-tab-index={index}
                className={`mobile-tab${on ? " active" : ""}`}
                aria-current={on ? "page" : undefined}
                aria-label={badge ? `${item.label} ${badge}` : dot ? `${item.label}, ${t("dnr.unread")}` : undefined}
                onClick={() => (item.settings ? openUserPanel() : handleViewChange(item.id))}
              >
                <TabBarGlyph id={item.id} />
                <span>{item.label}</span>
                {badge ? <span className="mobile-tab-badge" aria-hidden="true">{badge}</span> : dot ? <span className="mobile-tab-dot" aria-hidden="true" /> : null}
              </button>
            );
          })}
        </nav>
      )}
      {premiumPlan && !isNativeMobileApp() ? (
        <Suspense fallback={null}>
          <PremiumGamingHost
            me={me}
            socket={socket}
            friends={friends}
            dms={dms}
            groups={groups}
            servers={servers}
            activeServer={activeServer}
            onlineUsers={onlineUsers}
            call={call}
            groupCall={groupCall}
            serverVoice={serverVoice}
            myStatus={myStatus}
            onStatusChange={onStatusChange}
            onOpenDm={handleOpenChatFromCalls}
            onGroupSelect={onGroupSelect}
            activity={activity}
            dmUnread={dmUnread}
            groupUnread={groupUnread}
            friendRequests={friendRequests}
          />
        </Suspense>
      ) : null}
      <CookieConsentBanner variant="app" onOpenPrivacy={() => setConsentLegal("privacy")} />
      <LegalContentModal
        open={Boolean(consentLegal)}
        type={consentLegal || "privacy"}
        onClose={() => setConsentLegal(null)}
      />
    </div>
    </HoverCardContext.Provider>
    </GlassShellContext.Provider>
  );
}
