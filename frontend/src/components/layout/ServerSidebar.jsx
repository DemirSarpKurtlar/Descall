import { Fragment, Suspense, lazy, memo, useState, useMemo, useEffect, useRef, useLayoutEffect } from "react";
import { rowMenuMotion, rowMenuOrigin } from "../../lib/rowMenuMotion";
import { maskSpoilers } from "../../lib/spoiler.js";
import { createPortal } from "react-dom";
import PopMotion from "../ui/PopMotion.jsx";
import { useStableHandler } from "../../hooks/useStableHandler";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";
import { Hash, Phone, MessageSquare, ChevronDown, Bell, UserPlus, X, User, Users, MoreHorizontal, LogOut, Edit3, Check, UserRoundPlus, Link2, Loader2, UsersRound, Pin, PinOff, BellOff, Mail, MailOpen, CircleSlash, EnvelopeSimple, EnvelopeSimpleOpen, Checks, Flag, ImagePlus, ImageOff } from "../ui/Icon.jsx";
import EmptyState from "../ui/EmptyState";
import { useOnboarding } from "../onboarding/OnboardingContext";
import { OnbListSlot, OnbFriendsSlot } from "../onboarding/slots";
import GroupIcon from "../groups/GroupIcon";
import { MARK_UNREAD_EVENT } from "../../lib/unreadMarks";
import { LEAD_SWIPE_WIDTH } from "../../lib/swipeReveal";
import { useGroupPhotoChanger } from "../groups/useGroupPhotoChanger";
import { groupAvatarUrl } from "../../lib/avatarFile";
import { MagnifyingGlass as Search, Megaphone, Chat as MessageSquarePlus, Plus } from "./phosphorInline.jsx";
import SwipeRevealRow, { swipeActionsWidth } from "./SwipeRevealRow";
import GlassConfirm from "../ui/GlassConfirm";
import { copyText } from "../../lib/copyText";
import CallsView from "../calls/CallsView";
import PullToRefresh from "../ui/PullToRefresh";
import { Avatar } from "../ui/Avatar";
import StatusBadge from "../ui/StatusBadge";
import { getToken } from "../../lib/storage";
import { apiBase } from "../../lib/nodeRouting";
import AnnouncementsSheet, { useAnnouncements } from "../announcements/AnnouncementsSheet.jsx";
import { renameGroup as renameGroupApi, setGroupAvatar } from "../../api/groups";
import { getFriendSuggestions, sendFriendRequest } from "../../api/friends";
import { resolveDisplayName } from "../../lib/userProfile";
import { findOnlineUser, getPresenceStatus, isVisiblyOnline, STATUS_META } from "../../lib/presence";
import GroupInviteModal from "../groups/GroupInviteModal";
import GroupRenameSheet from "../groups/GroupRenameSheet";
import { useToast } from "../../context/ToastContext";
import GroupAddMemberSheet from "../groups/GroupAddMemberSheet";
import NewCreateModal, { GROUP_MAX_PICK } from "../friends/NewCreateModal";
import { uploadFile } from "../../api/media";
import "../groups/GroupMenu.css";
import { openFeedbackModal } from "../../lib/feedbackNudge";
import { useLocale, useT } from "../../context/LocaleContext";
import { displayText } from "../../lib/profanity";
import { useGamesVersion } from "../chat/games/useChatGame";
import { localizeListPreview } from "../../lib/listPreview";
import StreakCapsule from "../streaks/StreakCapsule.jsx";
import useConversationDraft from "../../hooks/useConversationDraft";
import { draftPreview } from "../../lib/messageDrafts";
import useNotifyLevel from "../../hooks/useNotifyLevel";
import { openNotifyOptions } from "../../lib/notifyPrefs";
import { confirmToggleBlock, useBlockedUserIds } from "../../lib/blockedUsers";
import ReportUserModal from "../social/ReportUserModal";
import AdminBadge from "../social/AdminBadge";
import PremiumBadge from "../../premium/PremiumBadge.jsx";
import InviteCard from "../friends/InviteCard";
import { ConversationListSkeleton } from "../ui/Skeleton";
import { useListMotion } from "../../hooks/useListMotion";
import { parseAppDate } from "../../lib/datetime";
import { formatDate, formatTime, upper } from "../../i18n/format";
import { serverMessage } from "../../i18n/serverText.js";
import { serverErrorText } from "../../api/httpError";
import { GlassListHeader, useGlassShell } from "./glass/GlassShell";
import StoryMenuItems, { storyContextItems } from "../stories/StoryMenuItems.jsx";
import GlassActionMenu from "../ui/GlassActionMenu";
import { useStoryRing } from "../../lib/stories/store";
import StoryRing, { StoryNewTag } from "../stories/StoryRing.jsx";
import { BirthdayAvatarBadge, BirthdayRowPreview } from "../birthdays/BirthdayBits.jsx";
import StoryStrip from "../stories/StoryStrip.jsx";
import { YearBanner } from "../yearRecap/YearEntry.jsx";
import { framerSpring, SPRINGS } from "../../lib/fluid/springs";
import { hapticImpactMedium } from "../../lib/fluid/haptics";
import { readVisibleArea } from "../../hooks/useMobileKeyboard";
import { touchLongPressHandlers } from "../../lib/touchLongPress.js";
import useGlassUi from "../../hooks/useGlassUi";
import { requestChatPrefetch } from "../../lib/chatPrefetch";
import { isContextMenuKey, menuArrowKeys, useKeyboardMenuFocus } from "../../lib/menuKeys";
import { contextMenuAnchor, placeContextMenu } from "../../lib/contextMenuPlacement";
import { friendMatcher, foldIncludes, searchHidesAll } from "../../lib/friendFilter";
import WinbackCallCard from "../reengage/WinbackCallCard.jsx";
import { progressiveSlice, useProgressiveLimit } from "../../hooks/useProgressiveLimit.js";
import { listSectionOf, nextMounted } from "../../lib/tabKeepAlive.js";
import TabKeepAlive from "./TabKeepAlive";

// Draft A home column (desktop navigation, Tauri first): its own chunk, never in the old layout.
import { attachDeskLive } from "../../lib/deskLive.js";
import AnniversaryRowChip from "../anniversary/AnniversaryRowChip.jsx";
const DeskHomeColumn = lazy(() => import("./desknav/DeskHomeColumn.jsx"));



export default function ServerSidebar({
  collapsed,
  onToggleCollapse,
  activeView,
  activeDmUser,
  activeGroup,
  groups,
  dms,
  friends,
  onlineUsers,
  socket,
  onDmSelect,
  onGroupSelect,
  onFriendSelect,
  showAddModal: showAddModalProp,
  setShowAddModal: setShowAddModalProp,
  addTab: addTabProp,
  setAddTab: setAddTabProp,
  onRefreshGroups,
  onRefresh,
  onGroupCreated,
  onGroupLeft,
  onGroupRenamed,
  onGroupMemberAdded,
  onGroupAvatarChanged,
  friendRequests,
  messageRequests,
  onAcceptFriend,
  onDeclineFriend,
  outgoingRequests,
  onCancelFriendRequest,
  onAcceptMessageRequest,
  onDeclineMessageRequest,
  onMobileClose,
  isMobile = false,
  dmUnread = {},
  groupUnread = {},
  me = null,
  friendsLoaded = true,
  groupsLoaded = true,
  onStartCall,
  onOpenChatFromCalls,
  onStartGroupCall,
  onOpenGroupFromCalls,
  onDmPrefAction,
  keepSections = false,
  /** New desktop navigation (draft A, lib/deskNav.js): this aside is the home column. */
  deskNav = false,
  /** { row, onStart, onFriends, onOpenView, friendsBadge, onOpenSettings, onOpenShop, servers, onSelectServer, dmCallPeerId, myGroupCall } */
  deskHome = null,
}) {
  const t = useT();
  const { locale } = useLocale();
  const { toast } = useToast();
  const glassShell = useGlassShell();
  // Phone tabs (lib/tabKeepAlive.js): chat / groups / friends / calls keep
  // their list mounted once visited, so a tab switch does not rebuild it.
  const shownSection = listSectionOf(activeView);
  const sectionsRef = useRef(null);
  const sectionsMounted = nextMounted(sectionsRef.current || [], shownSection, { keep: keepSections, max: 4 });
  sectionsRef.current = sectionsMounted;
  const [searchQuery, setSearchQuery] = useState("");
  // Calls history lives in CallsView; it hands us its refetch.
  const callsRefreshRef = useRef(null);
  // Pull-to-refresh / header refresh: real server refetch for this list.
  const refreshList = () => {
    const work = [Promise.resolve(onRefresh?.({ force: true }))];
    if (activeView === "groups") work.push(Promise.resolve(onRefreshGroups?.()));
    if (activeView === "calls" && callsRefreshRef.current) work.push(Promise.resolve(callsRefreshRef.current()));
    return Promise.allSettled(work);
  };
  const [expandedSections, setExpandedSections] = useState({
    dms: true,
    groups: true,
    friends: true,
  });
  const [internalShowAddModal, setInternalShowAddModal] = useState(false);
  const [internalAddTab, setInternalAddTab] = useState("friend");
  const showAddModal = showAddModalProp ?? internalShowAddModal;
  const setShowAddModal = setShowAddModalProp ?? setInternalShowAddModal;
  const addTab = addTabProp ?? internalAddTab;
  const setAddTab = setAddTabProp ?? setInternalAddTab;
  const [friendUsername, setFriendUsername] = useState("");
  const [groupName, setGroupName] = useState("");
  const [addLoading, setAddLoading] = useState(false);
  const [addError, setAddError] = useState("");
  const [addSuccess, setAddSuccess] = useState("");
  const [showAnnouncements, setShowAnnouncements] = useState(false);
  // Duyurular (remake Nov 2026): one store for the badge, the window and the live toast.
  const { unread: announcementUnread } = useAnnouncements();
  const [selectedGroupMembers, setSelectedGroupMembers] = useState([]);
  const [suggestions, setSuggestions] = useState([]);
  const [suggestionsLoading, setSuggestionsLoading] = useState(false);
  const [suggestionsError, setSuggestionsError] = useState("");
  const [sentUsernames, setSentUsernames] = useState(() => new Set());

  // Desktop nav: typing and group calls of every conversation (the app keeps them only for
  // the open chat). Attached here, before the column chunk loads, so the call banners the
  // server sends after groups:rejoin are not missed.
  useEffect(() => {
    if (deskNav && socket) attachDeskLive(socket, me?.id);
  }, [deskNav, socket, me?.id]);

  useEffect(() => {
    if (!socket) return;
    const onFriendError = (payload = {}) => {
      setAddError(serverMessage(payload, "message") || t("Friend action failed."));
      setTimeout(() => setAddError(""), 4000);
    };
    const onFriendSent = ({ to } = {}) => {
      setAddSuccess(to ? t("Request sent to {to}", { to }) : t("Request sent."));
      setTimeout(() => setAddSuccess(""), 3000);
      if (to) setSentUsernames((prev) => new Set(prev).add(to));
    };
    socket.on("friend:error", onFriendError);
    socket.on("friend:request:sent", onFriendSent);
    return () => {
      socket.off("friend:error", onFriendError);
      socket.off("friend:request:sent", onFriendSent);
    };
  }, [socket, t]);

  // "İlk gün planı" (Başla page header pill): open the same add-friend sheet as the + button.
  useEffect(() => {
    const onOpenAdd = () => {
      setAddTab("friend");
      setAddError("");
      setAddSuccess("");
      setShowAddModal(true);
    };
    window.addEventListener("descall:open-add-friend", onOpenAdd);
    return () => window.removeEventListener("descall:open-add-friend", onOpenAdd);
  }, []);

  const fetchSuggestions = async () => {
    setSuggestionsLoading(true);
    setSuggestionsError("");
    try {
      const data = await getFriendSuggestions(14);
      setSuggestions(Array.isArray(data.suggestions) ? data.suggestions : []);
    } catch (err) {
      setSuggestionsError(err.message || t("Failed to load suggestions"));
    } finally {
      setSuggestionsLoading(false);
    }
  };

  useEffect(() => {
    // The start screen always lists suggestions (quick add / add friend open it).
    if (showAddModal && addTab !== "group") {
      fetchSuggestions();
    }
  }, [showAddModal, addTab]);

  const handleQuickAdd = (username) => {
    if (!username || sentUsernames.has(username)) return;
    if (socket?.connected) {
      socket.emit("friend:request", { toUsername: username });
    } else {
      sendFriendRequest(username).catch(() => {
        setSentUsernames((prev) => {
          const next = new Set(prev);
          next.delete(username);
          return next;
        });
      });
    }
    // Optimistic, friend:request:sent / friend:error confirm or roll this back.
    setSentUsernames((prev) => new Set(prev).add(username));
  };

  const handleAddFriend = async () => {
    if (!friendUsername.trim()) return;
    setAddLoading(true);
    setAddError("");
    setAddSuccess("");
    try {
      const username = friendUsername.trim();
      if (socket?.connected) {
        socket.emit("friend:request", { toUsername: username });
      } else {
        await sendFriendRequest(username);
      }
      setFriendUsername("");
      setAddSuccess(t("Request sent to {to}", { to: username }));
      setTimeout(() => setAddSuccess(""), 3000);
    } catch (err) {
      setAddError(err.message || t("Failed to send friend request"));
    } finally {
      setAddLoading(false);
    }
  };

  const handleCreateGroup = async (photoFile = null) => {
    if (!groupName.trim()) return;
    setAddLoading(true);
    setAddError("");
    setAddSuccess("");
    try {
      const token = getToken();
      const url = `${apiBase()}/groups/create`;
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ 
          name: groupName.trim(),
          memberIds: selectedGroupMembers.map(m => m.id)
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const shown = new Error(serverErrorText(data) || t("Failed to create group (status {status})", { status: res.status }));
        shown.userFacing = true;
        throw shown;
      }
      setAddSuccess(t('Group "{name}" created', { name: groupName.trim() }));
      setGroupName("");
      setSelectedGroupMembers([]);
      setTimeout(() => setAddSuccess(""), 3000);
      setShowAddModal(false);
      // Optimistically add the new group immediately, then do a background refresh
      if (data.group) onGroupCreated?.(data.group);
      // Photo picked on the "Grup oluştur" screen: same upload as the group
      // photo changer (media bucket, then POST /groups/:id/avatar).
      const photo = photoFile instanceof Blob ? photoFile : null;
      if (photo && data.group?.id) {
        uploadFile(photo)
          .then((up) => {
            if (!up?.url) throw new Error("upload");
            return setGroupAvatar(data.group.id, up.url).then((r) => onGroupAvatarChanged?.(data.group.id, r?.avatarUrl ?? up.url));
          })
          .catch(() => toast(t("nc.photoFailed"), "error"));
      }
      onRefreshGroups?.();
    } catch (err) {
      // A network failure ("Failed to fetch") is never shown raw (polish messaging-17).
      setAddError(err?.userFacing && err.message ? err.message : t("msg5.group.networkError"));
    } finally {
      setAddLoading(false);
    }
  };

  const toggleGroupMember = (friend) => {
    setSelectedGroupMembers(prev => {
      const exists = prev.find(m => m.id === friend.id);
      if (exists) {
        return prev.filter(m => m.id !== friend.id);
      }
      // The creator counts toward the 15-person cap (backend MAX_GROUP_SIZE).
      if (prev.length >= GROUP_MAX_PICK) return prev;
      return [...prev, friend];
    });
  };

  const filteredDms = useMemo(() => {
    if (!Array.isArray(dms)) return [];
    if (!searchQuery) return dms;
    return dms.filter((dm) => foldIncludes(dm.displayName || dm.username || "", searchQuery));
  }, [dms, searchQuery]);


  const filteredGroups = useMemo(() => {
    if (!Array.isArray(groups)) return [];
    if (!searchQuery) return groups;
    return groups.filter((group) => foldIncludes(group.name || "", searchQuery));
  }, [groups, searchQuery]);

  const toggleSection = (section) => {
    setExpandedSections(prev => ({
      ...prev,
      [section]: !prev[section]
    }));
  };

  // "Başla panosu" (growth 2A): the list column shows the start block for new accounts.
  const onboarding = useOnboarding();
  const startTitle = activeView === "chat" && Boolean(onboarding?.active) && friendsLoaded && !filteredDms.length;

  const sheets = (
    <>
        {/* "Yeni" sheet (3.7.14, draft A): portalled to body inside NewCreateModal. */}
        <NewCreateModal
          open={showAddModal}
          onClose={() => setShowAddModal(false)}
          glassShell={Boolean(glassShell)}
          screen={addTab === "group" ? "group" : "start"}
          onScreen={(next) => setAddTab(next === "group" ? "group" : "quickadd")}
          focusUsername={addTab === "friend"}
          me={me}
          friends={friends}
          onlineUsers={onlineUsers}
          friendUsername={friendUsername}
          setFriendUsername={setFriendUsername}
          onAddFriend={handleAddFriend}
          addLoading={addLoading}
          addError={addError}
          addSuccess={addSuccess}
          onClearMessages={() => { setAddError(""); setAddSuccess(""); }}
          suggestions={suggestions}
          suggestionsLoading={suggestionsLoading}
          suggestionsError={suggestionsError}
          onRefreshSuggestions={fetchSuggestions}
          sentUsernames={sentUsernames}
          onQuickAdd={handleQuickAdd}
          groupName={groupName}
          setGroupName={setGroupName}
          selectedMembers={selectedGroupMembers}
          onToggleMember={toggleGroupMember}
          onCreateGroup={handleCreateGroup}
        />

        {/* Announcements Modal (Duyurular, components/announcements/AnnouncementsSheet.jsx): portals to document.body; glass window on desktop / iPad, sheet on iPhone */}
        <AnnouncementsSheet open={showAnnouncements} onClose={() => setShowAnnouncements(false)} />
    </>
  );

  if (deskNav && deskHome) {
    const openNew = (tab = "friend") => {
      setAddTab(tab);
      setAddError("");
      setAddSuccess("");
      setShowAddModal(true);
    };
    return (
      <aside className="sidebar-secondary dnav-home" aria-label={t("dnav.aria.column")}>
        <Suspense fallback={<div className="dnav dnav-wait" aria-busy="true" />}>
          <DeskHomeColumn
            deskHome={deskHome}
            dms={dms}
            groups={groups}
            friends={friends}
            onlineUsers={onlineUsers}
            socket={socket}
            me={me}
            activeDmUser={activeDmUser}
            activeGroup={activeGroup}
            onDmSelect={onDmSelect}
            onGroupSelect={onGroupSelect}
            onFriendSelect={onFriendSelect}
            onDmPrefAction={onDmPrefAction}
            onGroupLeft={onGroupLeft}
            onGroupRenamed={onGroupRenamed}
            onGroupMemberAdded={onGroupMemberAdded}
            onGroupAvatarChanged={onGroupAvatarChanged}
            friendsLoaded={friendsLoaded}
            groupsLoaded={groupsLoaded}
            onNew={() => openNew("quickadd")}
            onAddFriend={() => openNew("friend")}
            announcementUnread={announcementUnread}
            onOpenAnnouncements={() => setShowAnnouncements(true)}
          />
        </Suspense>
        {sheets}
      </aside>
    );
  }

  if (collapsed) {
    return null; // Collapsed state handled by parent
  }

  return (
    <aside className="sidebar-secondary">
      <div className="sidebar-inner">
        {glassShell ? (
          <GlassListHeader
            title={
              activeView === "dms"
                ? t("Direct Messages")
                : activeView === "groups"
                  ? t("Groups")
                  : activeView === "friends"
                    ? t("Friends")
                    : activeView === "calls"
                      ? t("Calls")
                      : startTitle
                        ? t("onb.title")
                        : t("Chats")
            }
            // One-line subtitle (the chips below sit at a fixed offset): the long
            // desktop hero sentence was cut with an ellipsis in de / es / pt-BR / ru.
            sub={activeView === "calls" ? t("Quick dial and recent calls") : ""}
            searchCollapsible={activeView === "calls"}
            buttons={
              activeView === "calls"
                ? [
                    { id: "search", icon: Search, label: t("Search") },
                  ]
                : [
                    { id: "search", icon: Search, label: t("Search") },
                    { id: "announcements", icon: Megaphone, label: t("Announcements"), badge: announcementUnread > 0 ? announcementUnread : undefined, onClick: () => setShowAnnouncements(!showAnnouncements) },
                    { id: "feedback", icon: MessageSquarePlus, label: t("Send Feedback"), onClick: () => openFeedbackModal({ type: "suggestion", source: "server_sidebar" }) },
                  ]
            }
            plus={
              activeView === "calls"
                ? null
                : {
                    label: t("Add"),
                    onClick: () => {
                      setShowAddModal(true);
                      setAddTab(activeView === "groups" ? "group" : "friend");
                      setAddError("");
                      setAddSuccess("");
                    },
                  }
            }
            search={{ value: searchQuery, onChange: (e) => setSearchQuery(e.target.value), placeholder: t("Search") }}
          />
        ) : (
          <>
        {/* Header */}
          <div className="sidebar-header">
            <h2 className="sidebar-title">
              {activeView === "chat" && (startTitle ? t("onb.title") : t("Chats"))}
              {activeView === "dms" && t("Direct Messages")}
              {activeView === "groups" && t("Groups")}
              {activeView === "friends" && t("Friends")}
              {activeView === "calls" && t("Calls")}
            </h2>
            <div className="sidebar-actions">
              <button
                className="icon-btn"
                title={t("Search")} aria-label={t("Search")}
                onClick={(e) => {
                  // This sidebar's own field: a kept (hidden) tab pane has one too.
                  const searchInput = e.currentTarget.closest('.sidebar-secondary')?.querySelector('.search-input');
                  searchInput?.focus();
                }}
              >
                <Search size={18} />
              </button>
              <button
                className="icon-btn"
                title={t("Announcements")} aria-label={announcementUnread ? t("annc.u.buttonUnread", { n: announcementUnread }) : t("Announcements")}
                onClick={() => setShowAnnouncements(!showAnnouncements)}
                style={{ position: "relative" }}
              >
                <Megaphone size={18} />
                {announcementUnread ? <span className="ann-badge" aria-hidden="true">{announcementUnread > 9 ? "9+" : announcementUnread}</span> : null}
              </button>
              <button
                className="icon-btn"
                title={t("Send Feedback")} aria-label={t("Send Feedback")}
                onClick={() => openFeedbackModal({ type: "suggestion", source: "server_sidebar" })}
              >
                <MessageSquarePlus size={18} />
              </button>
              <button
                className="icon-btn"
                title={t("Add")} aria-label={t("Add")}
                onClick={() => {
                  setShowAddModal(true);
                  setAddTab(activeView === "groups" ? "group" : "friend");
                  setAddError("");
                  setAddSuccess("");
                }}
              >
                <Plus size={18} />
              </button>
            </div>
          </div>

          {/* Search */}
          <div className="sidebar-search">
            <Search size={16} className="search-icon" />
            <input
              type="text"
              placeholder={t("Search")}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="search-input"
            />
          </div>

          </>
        )}

        {/* Content */}
        <div className="sidebar-content">
          <PullToRefresh enabled={isMobile} onRefresh={refreshList}>
          {sectionsMounted.map((section) => {
            const shown = section === shownSection;
            // A hidden section keeps the view it was last shown for.
            const sectionView = shown ? activeView : section;
            let content = null;
            if (section === "chat") {
              content = (
                <>
                {sectionView === "chat" && !isMobile ? <YearBanner variant="desk" /> : null}
                {sectionView === "chat" ? <StoryStrip variant={isMobile ? "phone" : "desk"} me={me} /> : null}
                {sectionView === "chat" && isMobile ? <YearBanner variant="phone" /> : null}
                {(sectionView === "chat" || sectionView === "dms") && <OnbListSlot isMobile={isMobile} homeActive={!activeDmUser && !activeGroup} onHome={() => onDmSelect?.(null)} />}
                {/* Growth 3B "Arkadaştan çağrı": nothing unless a friend has been away a week. */}
                {sectionView === "chat" && <WinbackCallCard compact={!isMobile} />}
                {(sectionView === "chat" || sectionView === "dms") && !(onboarding?.active && friendsLoaded && !filteredDms.length) && (
                  <DMList
                    dms={filteredDms}
                    activeDmUser={activeDmUser}
                    onlineUsers={onlineUsers}
                    expanded={expandedSections.dms}
                    onToggle={() => toggleSection("dms")}
                    onDmSelect={onDmSelect}
                    isMobile={isMobile}
                    unreadById={dmUnread}
                    loading={!friendsLoaded}
                    onAddFriend={() => { setAddTab("friend"); setShowAddModal(true); }}
                    onPrefAction={onDmPrefAction}
                    noMatch={searchHidesAll(searchQuery, dms, filteredDms)}
                  />
                )}
                </>
              );
            } else if (section === "groups") {
              content = (
                <>
                {(
                  <GroupList
                    groups={filteredGroups}
                    friends={friends}
                    activeGroup={activeGroup}
                    expanded={expandedSections.groups}
                    onToggle={() => toggleSection("groups")}
                    onGroupSelect={onGroupSelect}
                    onGroupLeft={onGroupLeft}
                    onGroupRenamed={onGroupRenamed}
                    onGroupMemberAdded={onGroupMemberAdded}
                    onGroupAvatarChanged={onGroupAvatarChanged}
                    isMobile={isMobile}
                    unreadById={groupUnread}
                    loading={!groupsLoaded}
                    onCreateGroup={() => { setAddTab("group"); setShowAddModal(true); }}
                    noMatch={searchHidesAll(searchQuery, groups, filteredGroups)}
                  />
                )}
                </>
              );
            } else if (section === "friends") {
              content = (
                <>
                {<OnbFriendsSlot isMobile={isMobile} />}
                {(
                  <FriendsList
                    friends={friends}
                    onlineUsers={onlineUsers}
                    expanded={expandedSections.friends}
                    onToggle={() => toggleSection("friends")}
                    onFriendSelect={onFriendSelect}
                    onStartCall={onStartCall}
                    searchQuery={searchQuery}
                    friendRequests={friendRequests}
                    messageRequests={messageRequests}
                    onAcceptFriend={onAcceptFriend}
                    onDeclineFriend={onDeclineFriend}
                    outgoingRequests={outgoingRequests}
                    onCancelFriendRequest={onCancelFriendRequest}
                    onAcceptMessageRequest={onAcceptMessageRequest}
                    onDeclineMessageRequest={onDeclineMessageRequest}
                    isMobile={isMobile}
                    loading={!friendsLoaded}
                    me={me}
                    onShareInvite={async () => {
                      try {
                        const { buildFriendInviteUrl, toPublicShareUrl } = await import("../../lib/referral");
                        const { Funnel } = await import("../../site/analytics");
                        const url = toPublicShareUrl(buildFriendInviteUrl(me?.username));
                        if (!(await copyText(url))) throw new Error("copy failed");
                        Funnel.inviteGenerated({ method: "empty_state", username: me?.username });
                        setAddSuccess(t("Invite link copied"));
                        setTimeout(() => setAddSuccess(""), 3000);
                      } catch {
                        setAddError(t("Could not copy invite link"));
                        setTimeout(() => setAddError(""), 3000);
                      }
                    }}
                    onQuickAdd={() => { setAddTab("quickadd"); setShowAddModal(true); }}
                  />
                )}
                </>
              );
            } else if (section === "calls") {
              content = (
                <>
                {/* Canonical Calls UI lives in ChatPanel, sidebar only offers contacts. */}
                {glassShell ? (
                  <CallsView
                    me={me}
                    friends={friends}
                    groups={groups}
                    onlineUsers={onlineUsers}
                    socket={socket}
                    query={searchQuery}
                    onQueryChange={setSearchQuery}
                    onStartCall={onStartCall}
                    onStartGroupCall={onStartGroupCall}
                    onOpenChat={onOpenChatFromCalls}
                    onOpenGroup={onOpenGroupFromCalls}
                    refreshRef={callsRefreshRef}
                  />
                ) : (
                  <FriendsList
                    friends={friends}
                    onlineUsers={onlineUsers}
                    expanded={expandedSections.friends}
                    onToggle={() => toggleSection("friends")}
                    onFriendSelect={(user) => {
                      onOpenChatFromCalls?.(user);
                      onMobileClose?.();
                    }}
                    friendRequests={friendRequests}
                    messageRequests={messageRequests}
                    onAcceptFriend={onAcceptFriend}
                    onDeclineFriend={onDeclineFriend}
                    outgoingRequests={outgoingRequests}
                    onCancelFriendRequest={onCancelFriendRequest}
                    onAcceptMessageRequest={onAcceptMessageRequest}
                    onDeclineMessageRequest={onDeclineMessageRequest}
                    isMobile={isMobile}
                    me={me}
                    loading={!friendsLoaded}
                    showInvite={false}
                    onQuickAdd={() => { setAddTab("quickadd"); setShowAddModal(true); }}
                  />
                )}
                </>
              );
            }
            if (!keepSections) return <Fragment key={section}>{content}</Fragment>;
            return (
              <TabKeepAlive key={section} pane={section} active={shown}>
                {content}
              </TabKeepAlive>
            );
          })}
          </PullToRefresh>
        </div>

        {sheets}
      </div>
    </aside>
  );
}

function SidebarSectionContent({ expanded, children }) {
  // presenceAffectsLayout={false}: the default gives every row below a new
  // PresenceContext value per render, which re-rendered all memoized DM / group
  // rows (300 rows) on every App render; the section body has no siblings to
  // lay out around.
  return (
    <AnimatePresence initial={false} presenceAffectsLayout={false}>
      {expanded && (
        <motion.div
          key="section-body"
          className="section-content"
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: "auto", opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
          style={{ overflow: "hidden" }}
        >
          <motion.div
            initial={{ y: -6 }}
            animate={{ y: 0 }}
            exit={{ y: -4 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          >
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function SectionChevron({ expanded }) {
  return (
    <motion.span
      className="section-chevron"
      animate={{ rotate: expanded ? 0 : -90 }}
      transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
      style={{ display: "inline-flex", transformOrigin: "50% 50%" }}
      aria-hidden="true"
    >
      <ChevronDown size={16} />
    </motion.span>
  );
}

function formatConversationTime(iso, t, locale) {
  if (!iso) return "";
  try {
    const d = parseAppDate(iso);
    if (!d) return "";
    const now = new Date();
    const sameDay = d.toDateString() === now.toDateString();
    if (sameDay) return formatTime(d, locale);
    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    if (d.toDateString() === yesterday.toDateString()) return t("Yesterday");
    const weekAgo = new Date(now);
    weekAgo.setDate(now.getDate() - 6);
    if (d >= weekAgo) {
      return formatDate(d, locale, { weekday: "short" });
    }
    return formatDate(d, locale, { month: "short", day: "numeric" });
  } catch {
    return "";
  }
}

function formatUnreadCount(n) {
  const count = Number(n) || 0;
  if (count <= 0) return null;
  if (count > 99) return "99+";
  return String(count);
}

function UnreadBadge({ count }) {
  const t = useT();
  const label = formatUnreadCount(count);
  return (
    <AnimatePresence mode="popLayout">
      {label && (
        <motion.span
          key={label}
          className="conv-unread-badge"
          initial={{ opacity: 0, scale: 0.7 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.7 }}
          transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
          role="img"
          aria-label={t("a11y.servers.unread", { count: label })}
        >
          {label}
        </motion.span>
      )}
    </AnimatePresence>
  );
}

const LIST_LAYOUT_TRANSITION = {
  layout: { duration: 0.3, ease: [0.16, 1, 0.3, 1] },
  opacity: { duration: 0.2 },
};

// The menu key also fires contextmenu right after our keydown opened the menu: that echo
// keeps the keyboard-opened menu where it is. Any other right-click clears the keyboard mark.
function keyMenuEcho(ref, id) {
  const hit = ref.current.id === id && Date.now() - ref.current.at < 800;
  if (!hit) ref.current = { id: null, at: 0 };
  return hit;
}

function ConvMoreButton({ buttonRef, open, label, onToggle }) {
  return (
    <button
      ref={buttonRef}
      type="button"
      className={`conv-more-btn${open ? " is-open" : ""}`}
      // One Tab stop per row (the row itself); the menu key / Shift+F10 on the row opens this menu.
      tabIndex={-1}
      aria-label={label}
      aria-haspopup="menu"
      aria-expanded={open}
      onClick={(e) => {
        e.stopPropagation();
        onToggle?.();
      }}
    >
      <MoreHorizontal size={14} />
    </button>
  );
}

function DMList({ dms, activeDmUser, onlineUsers, expanded, onToggle, onDmSelect, isMobile, unreadById = {}, loading = false, onAddFriend, onPrefAction, noMatch = false }) {
  const t = useT();
  const { locale } = useLocale();
  const safeDms = Array.isArray(dms) ? dms : [];
  // 300 chats mount in steps, the first rows with the tap (hooks/useProgressiveLimit.js).
  const rowLimit = useProgressiveLimit(safeDms.length);
  const shownDms = progressiveSlice(safeDms, rowLimit);
  // Rows fade in one after another the first time the list shows, a chat
  // that moves to the top glides there, a closed one fades out (motion phase 3).
  const convListRef = useRef(null);
  const dmMotionKeys = useMemo(() => shownDms.map((dm) => dm.id), [shownDms]);
  useListMotion(convListRef, dmMotionKeys);
  const [openMenuId, setOpenMenuId] = useState(null);
  // { id, x, y } while the menu was opened by right-clicking the row.
  const [menuPoint, setMenuPoint] = useState(null);
  const [confirmClose, setConfirmClose] = useState(null);
  const [actionError, setActionError] = useState("");
  const [swipeOpenId, setSwipeOpenId] = useState(null);
  const [reportTarget, setReportTarget] = useState(null); // { id, username }
  const menuRef = useRef(null);
  const dotBtnRefs = useRef({});

  // The menu (portaled) closes itself on outside pointerdown / Esc. A row-level
  // mousedown listener used to close it before taps on its items registered.
  const closeMenu = () => {
    setOpenMenuId(null);
    setMenuPoint(null);
  };

  const runAction = async (dm, action) => {
    setSwipeOpenId(null);
    closeMenu();
    if (action === "close") {
      setConfirmClose(dm);
      return;
    }
    if (action === "report") {
      setReportTarget({ id: dm.id, username: dm.username });
      return;
    }
    if (action === "block") {
      try {
        await confirmToggleBlock({ userId: dm.id, username: dm.username, displayName: dm.displayName || dm.display_name, t });
      } catch (err) {
        setActionError(err?.message || t("Something went wrong."));
        setTimeout(() => setActionError(""), 4000);
      }
      return;
    }
    try {
      await onPrefAction?.(dm, action);
    } catch (err) {
      setActionError(err?.message || t("Could not update this chat."));
      setTimeout(() => setActionError(""), 4000);
    }
  };

  // Rows are memoized so opening a chat, settings, or any App-level state
  // change does not re-render every DM row (that work sat between the tap and
  // the page transition). Rows call back through this always-current ref.
  const rowApiRef = useRef(null);
  const kbdMenuRef = useRef({ id: null, at: 0 });
  rowApiRef.current = {
    select: (dm) => onDmSelect?.(dm),
    runAction,
    closeMenu,
    dotBtnRefs,
    prefetch: (id) => requestChatPrefetch("dm", id),
    contextMenu: (dm, e) => {
      if (isMobile) return;
      e.preventDefault();
      e.stopPropagation();
      if (keyMenuEcho(kbdMenuRef, dm.id)) return;
      // Native feel: the menu opens right under the cursor.
      setMenuPoint({ id: dm.id, x: e.clientX, y: e.clientY });
      setOpenMenuId(dm.id);
    },
    swipeOpenChange: (dm, open) => {
      setSwipeOpenId(open ? dm.id : null);
      if (open) closeMenu();
    },
    closeOthers: (dm) => {
      if (swipeOpenId && swipeOpenId !== dm.id) setSwipeOpenId(null);
    },
    toggleMenu: (dm) => {
      kbdMenuRef.current = { id: null, at: 0 };
      setMenuPoint(null);
      setOpenMenuId(openMenuId === dm.id ? null : dm.id);
    },
    keyMenu: (dm, e) => {
      if (isMobile || !isContextMenuKey(e)) return;
      e.preventDefault();
      e.stopPropagation();
      kbdMenuRef.current = { id: dm.id, at: Date.now() };
      // Keyboard: under the focused row (no pointer to open at).
      setMenuPoint({ id: dm.id, ...contextMenuAnchor(e, e.currentTarget) });
      setOpenMenuId(dm.id);
    },
    keyboardMenu: (dm) => kbdMenuRef.current.id === dm.id,
    // Touch tablet, desktop layout: holding the row opens its menu at the finger.
    longPress: (dm, point) => {
      if (isMobile) return;
      hapticImpactMedium();
      kbdMenuRef.current = { id: null, at: 0 };
      setMenuPoint({ id: dm.id, x: point.clientX, y: point.clientY });
      setOpenMenuId(dm.id);
    },
  };
  const rowApi = rowApiRef;

  const confirmCloseChat = async () => {
    const dm = confirmClose;
    setConfirmClose(null);
    if (!dm) return;
    try {
      await onPrefAction?.(dm, "close");
    } catch (err) {
      setActionError(err?.message || t("Could not update this chat."));
      setTimeout(() => setActionError(""), 4000);
    }
  };

  return (
    <>
      {actionError && (
        <div style={{
          margin: "4px 8px", padding: "8px 12px", borderRadius: 8,
          background: "var(--danger-soft)", color: "var(--danger)", fontSize: 12,
        }}>
          {actionError}
        </div>
      )}

      <div className="sidebar-section">
        <button
          type="button"
          className="section-header"
          onClick={onToggle}
          aria-expanded={expanded}
        >
          <span className="section-title">{t("CHATS")}</span>
          <SectionChevron expanded={expanded} />
        </button>

        <SidebarSectionContent expanded={expanded}>
          {loading && safeDms.length === 0 ? (
            <ConversationListSkeleton count={7} label={t("Loading conversations")} />
          ) : noMatch ? (
            <p className="friends-search-empty">{t("No results")}</p>
          ) : safeDms.length === 0 ? (
            <EmptyState
              compact
              icon={MessageSquare}
              title={t("No conversations yet")}
              body={t("Add a friend to start chatting, messages, voice, and screen share in one place.")}
              primary={onAddFriend ? { label: t("Add friend"), action: onAddFriend } : undefined}
            />
          ) : (
            <div className="conv-list" ref={convListRef}>
              {shownDms.map((dm) => {
                const unread = dm.unreadCount || unreadById[dm.id] || 0;
                return (
                  <DmListRow
                    key={dm.id}
                    dm={dm}
                    isActive={activeDmUser?.id === dm.id}
                    unread={unread}
                    presence={findOnlineUser(onlineUsers, dm.id)?.status || null}
                    isOnline={isVisiblyOnline(onlineUsers, dm.id)}
                    isMobile={isMobile}
                    swipeOpen={isMobile && swipeOpenId === dm.id}
                    menuOpen={openMenuId === dm.id}
                    menuPoint={menuPoint?.id === dm.id ? menuPoint : null}
                    menuRef={openMenuId === dm.id ? menuRef : null}
                    locale={locale}
                    rowApi={rowApi}
                  />
                );
              })}
            </div>
          )}
        </SidebarSectionContent>
      </div>

      <ReportUserModal
        open={Boolean(reportTarget)}
        onClose={() => setReportTarget(null)}
        targetId={reportTarget?.id}
        targetUsername={reportTarget?.username}
        contextType="dm"
      />
      <AnimatePresence>
        {confirmClose && (
          <ConfirmDialog
            title={t("Close this chat?")}
            message={t("This chat leaves your list. Messages stay, it comes back if they write you.")}
            confirmLabel={t("Close chat")}
            danger
            onConfirm={confirmCloseChat}
            onCancel={() => setConfirmClose(null)}
          />
        )}
      </AnimatePresence>
    </>
  );
}

const DM_SWIPE_WIDTH = 248;
// Four glass actions per row (DM: pin/mute/unread/close; group: invite/add/more/leave).
const GLASS_SWIPE_WIDTH = swipeActionsWidth(4);

// One DM row. Memoized: it re-renders only when its own data changes, and its
// handlers go through the list's always-current rowApi ref.
const DmListRow = memo(function DmListRow({ dm, isActive, unread, presence, isOnline, isMobile, swipeOpen, menuOpen, menuPoint, menuRef, locale, rowApi }) {
  const t = useT();
  const timeLabel = useMemo(() => formatConversationTime(dm.lastActivity, t, locale), [dm.lastActivity, t, locale]);
  const api = () => rowApi.current;
  // Phone list: holding a row of someone with a story opens the story menu (draft B screen 6,
  // iPhone long press). Rows without a story keep the swipe actions only, as before.
  const storyState = useStoryRing(dm.id);
  const phoneStoryMenu = isMobile && (storyState === "unseen" || storyState === "close" || storyState === "seen");
  const [lpOpen, setLpOpen] = useState(false);
  const lpAnchor = useRef(null);
  const press = isMobile
    ? (phoneStoryMenu ? touchLongPressHandlers(() => { hapticImpactMedium(); setLpOpen(true); }) : null)
    : touchLongPressHandlers((p) => api().longPress(dm, p));
  const blockedIds = useBlockedUserIds();
  // Draft order: Hikâyeyi aç, Profili aç, Hikâyelerini sessize al, Sohbeti sabitle, (Sessize al), Engelle.
  const lpSections = lpOpen
    ? (() => {
        const [openIt, ...storyRest] = storyContextItems(dm, t, { separator: false }).map((it) => ({ ...it, badge: it.hint }));
        const profile = {
          id: "profile",
          label: t("sto.menu.profile"),
          icon: User,
          onSelect: () => window.dispatchEvent(new CustomEvent("descall:open-profile", { detail: { userId: dm.id, user: dm } })),
        };
        const blocked = blockedIds.has(String(dm.id));
        return [
          [openIt, profile, ...storyRest].filter(Boolean),
          [
            { id: "pin", label: dm.pinned ? t("Unpin chat") : t("sto.menu.pin"), icon: dm.pinned ? PinOff : Pin, onSelect: () => api().runAction(dm, "pin") },
            { id: "mute", label: t(dm.muted ? "Unmute chat" : "Mute chat"), icon: dm.muted ? Bell : BellOff, onSelect: () => api().runAction(dm, "mute") },
          ],
          [{ id: "block", label: blocked ? t("Unblock") : t("Block"), icon: CircleSlash, danger: !blocked, onSelect: () => api().runAction(dm, "block") }],
        ];
      })()
    : [];
  return (
    <motion.div
      /* layout animations projected DM avatars across the chat header */
      layout={false}
      ref={menuRef}
      data-lm-key={dm.id}
      className={`conv-group-wrap${isMobile ? " is-swipeable" : " is-desktop"}${swipeOpen ? " swipe-open" : ""}${menuOpen ? " menu-open" : ""}${isActive ? " is-active-row" : ""}`}
      transition={LIST_LAYOUT_TRANSITION}
      style={{ position: "relative" }}
      onMouseEnter={() => api().prefetch(dm.id)}
      onContextMenu={(e) => api().contextMenu(dm, e)}
      onKeyDown={(e) => api().keyMenu(dm, e)}
      {...press}
    >
      {isMobile ? (
        <>
        <span ref={lpAnchor} className="sto-lp-anchor" aria-hidden="true" />
        <GlassActionMenu
          open={lpOpen && phoneStoryMenu}
          anchorRef={lpAnchor}
          onClose={() => setLpOpen(false)}
          sections={lpSections}
          ariaLabel={resolveDisplayName(dm)}
          testId="sto-lp-menu"
          variant="ios"
          align="left"
        />
        <SwipeableDmRow
          dm={dm}
          isActive={isActive}
          unread={unread}
          timeLabel={timeLabel}
          presence={presence}
          isOnline={isOnline}
          swipeOpen={swipeOpen}
          onOpen={() => api().select(dm)}
          onAction={(action) => api().runAction(dm, action)}
          onSwipeOpenChange={(open) => api().swipeOpenChange(dm, open)}
          onCloseOthers={() => api().closeOthers(dm)}
        />
        </>
      ) : (
        <>
          <DmRowFront
            dm={dm}
            isActive={isActive}
            unread={unread}
            timeLabel={timeLabel}
            presence={presence}
            isOnline={isOnline}
            isMobile={false}
            swipeOpen={false}
            onOpen={() => api().select(dm)}
          />
          <ConvMoreButton
            buttonRef={(el) => { rowApi.current.dotBtnRefs.current[dm.id] = el; }}
            open={menuOpen}
            label={t("More")}
            onToggle={() => api().toggleMenu(dm)}
          />
          <AnimatePresence>
            {menuOpen && (
              <DmContextMenu
                dm={dm}
                unread={unread}
                onClose={() => api().closeMenu()}
                onAction={(action) => api().runAction(dm, action)}
                anchorRef={{ current: rowApi.current.dotBtnRefs.current[dm.id] }}
                anchorPoint={menuPoint}
                fromKeyboard={api().keyboardMenu(dm)}
              />
            )}
          </AnimatePresence>
        </>
      )}
    </motion.div>
  );
}, sameDmRowProps);

// The DM list is rebuilt (new objects) whenever any chat's cache, preview, or
// unread count changes, so compare the row's dm by its fields, not identity.
function shallowSame(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  for (const k of ka) if (a[k] !== b[k]) return false;
  return true;
}
function sameDmRowProps(prev, next) {
  for (const k in next) {
    if (k === "dm") { if (!shallowSame(prev.dm, next.dm)) return false; }
    else if (prev[k] !== next[k]) return false;
  }
  return true;
}

/** "Taslak: …" in the conversation list (messaging phase 4, lib/messageDrafts). */
function DraftPreview({ text }) {
  const t = useT();
  return (
    <>
      <span className="conv-draft-label">{t("msg4.draft.label")}</span> {displayText(draftPreview(text))}
    </>
  );
}

function DmRowContent({ dm, unread, timeLabel, presence: rawPresence = null, isOnline, isActive = false }) {
  useGamesVersion();
  const t = useT();
  const glass = useGlassUi();
  const presence = rawPresence || (isOnline ? "online" : "offline");
  const preview = displayText(localizeListPreview(dm.lastMessage, t)) || t("No messages yet");
  const typing = glass && /yazıyor|typing/i.test(String(preview));
  const draft = useConversationDraft(isActive || !dm.id ? null : `dm:${dm.id}`);
  const silenced = useNotifyLevel("dm", dm.id) === "none";
  return (
    <>
      <div className="dm-avatar">
        <StoryRing userId={dm.id} size={glass ? 56 : 40}>
          <Avatar
            key={dm.id || dm.username}
            name={resolveDisplayName(dm)}
            size={40}
            user={dm}
          />
        </StoryRing>
        <StatusBadge status={presence} />
        {glass && (presence === "offline" || presence === "invisible") ? (
          <span className="status-badge g-st-off" aria-hidden />
        ) : null}
        <BirthdayAvatarBadge userId={dm.id} />
      </div>
      <div className="dm-info conv-row-body">
        <div className="conv-row-top">
          <span className={`dm-name ${unread > 0 ? "unread" : ""}`}>{resolveDisplayName(dm)}</span>
          <AnniversaryRowChip userId={dm.id} />
          <span className="conv-row-meta">
            {timeLabel ? (
              <span className={`conv-time ${unread > 0 ? "unread" : ""}`}>{timeLabel}</span>
            ) : null}
            <span className="conv-row-flags" aria-hidden>
              {dm.pinned ? <Pin size={11} /> : null}
              {dm.muted || silenced ? <BellOff size={11} /> : null}
            </span>
          </span>
        </div>
        <div className="conv-row-bottom">
          <BirthdayRowPreview userId={typing ? null : dm.id} className="dm-preview">
            <span className={`dm-preview ${unread > 0 ? "unread" : ""}${typing ? " is-typing" : ""}${draft && !typing ? " has-draft" : ""}`}>
              {draft && !typing ? <DraftPreview text={draft} /> : preview}
            </span>
          </BirthdayRowPreview>
          {dm.id ? <StreakCapsule peerId={dm.id} variant="dm" size={glass ? "lg" : "md"} /> : null}
          <UnreadBadge count={unread} />
        </div>
      </div>
    </>
  );
}

/** Leading swipe action of a chat row (draft A): "Okunmadı", or "Okundu" on an unread row. */
function MarkUnreadSwipeAction({ unread }) {
  const t = useT();
  const read = Number(unread) > 0;
  return (
    <button type="button" className="mku-swipe-btn" data-testid="mku-swipe" tabIndex={-1}>
      {read ? <EnvelopeSimpleOpen size={24} weight="fill" /> : <EnvelopeSimple size={24} weight="fill" />}
      <span>{read ? t("mku.swipeRead") : t("mku.swipeUnread")}</span>
    </button>
  );
}

function SwipeableDmRow({
  dm,
  isActive,
  unread,
  timeLabel,
  presence,
  isOnline,
  swipeOpen,
  onOpen,
  onAction,
  onSwipeOpenChange,
  onCloseOthers,
}) {
  const t = useT();
  const glass = useGlassUi();
  return (
    <SwipeRevealRow
      open={swipeOpen}
      width={glass ? GLASS_SWIPE_WIDTH : DM_SWIPE_WIDTH}
      onOpenChange={onSwipeOpenChange}
      onCloseOthers={onCloseOthers}
      lead={<MarkUnreadSwipeAction unread={unread} />}
      leadWidth={LEAD_SWIPE_WIDTH}
      onLead={() => onAction?.("unread")}
      front={
        <button
          type="button"
          className={`dm-item conv-row group-row-front ${isActive ? "active" : ""} ${unread > 0 ? "has-unread" : ""}${glass && dm.muted ? " is-muted" : ""}`}
          onClick={() => {
            if (swipeOpen) {
              onSwipeOpenChange?.(false);
              return;
            }
            onOpen?.();
          }}
        >
          <DmRowContent
            dm={dm}
            unread={isActive && !dm.unreadMarked ? 0 : unread}
            timeLabel={timeLabel}
            presence={presence}
            isOnline={isOnline}
            isActive={isActive}
          />
        </button>
      }
      actions={
        <>
          <button type="button" className="group-swipe-btn pin" onClick={() => onAction?.("pin")}>
            {dm.pinned ? <PinOff size={15} /> : <Pin size={15} />}
            <span>{dm.pinned ? t("Unpin chat") : t("Pin")}</span>
          </button>
          <button type="button" className="group-swipe-btn mute" onClick={() => onAction?.("mute")}>
            {dm.muted ? <Bell size={15} /> : <BellOff size={15} />}
            <span>{dm.muted ? t("Unmute chat") : t("Mute chat")}</span>
          </button>
          <button type="button" className="group-swipe-btn unread" onClick={() => onAction?.("unread")}>
            {unread > 0 ? <MailOpen size={15} /> : <Mail size={15} />}
            <span>{unread > 0 ? t("Mark read") : t("Unread")}</span>
          </button>
          <button type="button" className="group-swipe-btn close" onClick={() => onAction?.("close")}>
            <X size={15} />
            <span>{t("Close")}</span>
          </button>
        </>
      }
    />
  );
}

function DmRowFront({
  dm,
  isActive,
  unread,
  timeLabel,
  presence,
  isOnline,
  isMobile,
  swipeOpen,
  onOpen,
  onSwipeOpenChange,
}) {
  return (
    <motion.button
      layout={false}
      type="button"
      className={`dm-item conv-row group-row-front ${isActive ? "active" : ""} ${unread > 0 ? "has-unread" : ""}`}
      onClick={() => {
        if (isMobile && swipeOpen) {
          onSwipeOpenChange?.(false);
          return;
        }
        onOpen?.();
      }}
      whileHover={undefined}
      transition={LIST_LAYOUT_TRANSITION}
      style={{ width: "100%" }}
    >
      <DmRowContent
        dm={dm}
        unread={isActive && !dm.unreadMarked ? 0 : unread}
        timeLabel={timeLabel}
        presence={presence}
        isOnline={isOnline}
        isActive={isActive}
      />
    </motion.button>
  );
}

/**
 * Right-click / long-press / keyboard placement for the DM and group row menus
 * (lib/contextMenuPlacement.js): top-left at the point, flipped and clamped at the window
 * edges, scrolling when taller than the window. `rect` (keyboard: the focused row) and
 * `top` (a trigger button's top edge) make a flipped menu sit above the element.
 */
function placeRowMenuAt(point, w, h, margin) {
  const rect = point.rect || (point.top != null ? { left: point.x, bottom: point.y, top: point.top - 6 } : null);
  // Bottom edge = what is visible: a long-press with the keyboard up (iPhone app keeps a
  // full-height layout, only Swift's overlap says where the keys are) must not put the
  // menu behind the keys.
  const area = readVisibleArea();
  return placeContextMenu({ x: point.x, y: point.y, anchorRect: rect, width: w, height: h, viewportWidth: window.innerWidth, viewportHeight: Math.min(window.innerHeight, area.bottom || window.innerHeight), margin });
}

export function DmContextMenu({ dm, unread, onClose, onAction, anchorRef, anchorPoint = null, fromKeyboard = false }) {
  const t = useT();
  const blockedIds = useBlockedUserIds();
  const reduceMotion = useReducedMotion();
  const menuRef = useRef(null);
  useKeyboardMenuFocus(menuRef, fromKeyboard);
  const [position, setPosition] = useState({ top: 0, left: 0, origin: "top right", visibility: "hidden" });

  useLayoutEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    // offsetWidth/Height ignore the opening scale, so the first measure is exact.
    const w = menu.offsetWidth;
    const h = menu.offsetHeight;
    const pad = 8;

    // Right-click → open at the pointer, flipping at the viewport edges.
    if (anchorPoint) {
      const p = placeRowMenuAt(anchorPoint, w, Math.max(h, menu.scrollHeight || 0), pad);
      setPosition({ top: p.top, left: p.left, maxHeight: p.maxHeight, origin: rowMenuOrigin(anchorPoint.x, anchorPoint.y, p.left, p.top, w, Math.min(h, p.maxHeight)), visibility: "visible" });
      return;
    }

    const anchor = anchorRef?.current;
    if (!anchor) return;
    const rect = anchor.getBoundingClientRect();
    let top = rect.bottom + 6;
    let below = true;
    let left = rect.right - w;
    if (left < pad) left = pad;
    if (top + h > window.innerHeight - pad) { top = rect.top - h - 6; below = false; }
    setPosition({ top, left, origin: below ? "top right" : "bottom right", visibility: "visible" });
  }, [anchorRef, anchorPoint]);

  useEffect(() => {
    const handleOutside = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target) && !anchorRef?.current?.contains(e.target)) {
        onClose();
      }
    };
    const handleEscape = (e) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("mousedown", handleOutside);
    document.addEventListener("keydown", handleEscape);
    return () => {
      document.removeEventListener("mousedown", handleOutside);
      document.removeEventListener("keydown", handleEscape);
    };
  }, [onClose, anchorRef]);

  const itemStyle = {
    width: "100%", display: "flex", alignItems: "center", gap: 10,
    padding: "10px 14px", background: "none", border: "none",
    cursor: "pointer", fontSize: 13, color: "var(--text-1)",
    borderRadius: 9, transition: "background 0.1s",
  };

  return createPortal(
    <PopMotion
      ref={menuRef}
      role="menu"
      className="gd-row-menu"
      onKeyDown={menuArrowKeys}
      {...rowMenuMotion(reduceMotion)}
      style={{
        position: "fixed",
        top: position.top,
        left: position.left,
        maxHeight: position.maxHeight,
        visibility: position.visibility,
        transformOrigin: position.origin,
        zIndex: 10000,
        // Surface, rim, radius and row highlight come from styles/menu-theme.css
        // (the shared themed menu material), never a fixed grey here.
        padding: 4,
        minWidth: 180,
        overflowX: "hidden",
        overflowY: "auto",
      }}
      onClick={(e) => e.stopPropagation()}
    >
      {/* In-app stories: "Hikâyeyi aç" + "Hikâyelerini sessize al" only while this friend has a story. */}
      <StoryMenuItems user={dm} onClose={onClose} itemStyle={itemStyle} />
      {/* Draft A "Çizgi taşınır": first row of the chat group, Okunmadı / Okundu olarak işaretle. */}
      <button
        type="button"
        data-testid="dm-menu-unread"
        onClick={() => { onAction?.("unread"); onClose(); }}
        style={itemStyle}
      >
        {unread > 0 ? <Checks size={14} style={{ color: "var(--text-muted)" }} /> : <EnvelopeSimple size={14} style={{ color: "var(--text-muted)" }} />}
        {unread > 0 ? t("mku.read") : t("mku.unread")}
      </button>
      <button
        type="button"
        onClick={() => { onAction?.("mute"); onClose(); }}
        style={itemStyle}
      >
        {dm.muted ? <Bell size={14} style={{ color: "var(--text-muted)" }} /> : <BellOff size={14} style={{ color: "var(--text-muted)" }} />}
        {dm.muted ? t("Unmute chat") : t("Mute chat")}
      </button>
      <button
        type="button"
        onClick={() => { onAction?.("pin"); onClose(); }}
        style={itemStyle}
      >
        {dm.pinned ? <PinOff size={14} style={{ color: "var(--primary)" }} /> : <Pin size={14} style={{ color: "var(--primary)" }} />}
        {dm.pinned ? t("Unpin chat") : t("Pin")}
      </button>
      <button
        type="button"
        data-testid="dm-menu-notify"
        onClick={() => { openNotifyOptions({ convType: "dm", convId: dm.id, name: resolveDisplayName(dm) }); onClose(); }}
        style={itemStyle}
      >
        <Bell size={14} style={{ color: "var(--text-muted)" }} />
        {t("msg4.notify.menu")}
      </button>
      <div style={{ height: 1, background: "var(--border-2)", margin: "4px 6px" }} />
      <button
        type="button"
        onClick={() => { onAction?.("block"); onClose(); }}
        style={itemStyle}
      >
        <CircleSlash size={14} style={{ color: "var(--text-muted)" }} />
        {blockedIds.has(String(dm.id)) ? t("Unblock") : t("Block")}
      </button>
      <button
        type="button"
        onClick={() => { onAction?.("report"); onClose(); }}
        style={itemStyle}
      >
        <Flag size={14} style={{ color: "var(--text-muted)" }} />
        {t("report.action")}
      </button>
      <button
        type="button"
        className="is-danger"
        onClick={() => { onAction?.("close"); onClose(); }}
        style={{ ...itemStyle, color: "var(--danger)" }}
      >
        <X size={14} />
        {t("Close chat")}
      </button>
    </PopMotion>,
    document.body
  );
}

export function GroupContextMenu({ group, onClose, onLeave, onRename, onAddMember, onInvite, anchorRef, anchorPoint = null, onChangePhoto, onRemovePhoto, fromKeyboard = false, onToggleUnread = null }) {
  const t = useT();
  const reduceMotion = useReducedMotion();
  const menuRef = useRef(null);
  useKeyboardMenuFocus(menuRef, fromKeyboard);
  const [position, setPosition] = useState({ top: 0, left: 0, origin: "top right", visibility: "hidden" });

  useLayoutEffect(() => {
    const anchor = anchorRef?.current;
    const menu = menuRef.current;
    if (!menu) return undefined;
    // offsetWidth/Height ignore the presentation scale, so the first measure is exact.
    const w = menu.offsetWidth;
    const h = menu.offsetHeight;
    const pad = 8;

    // Pointer / long-press / "Daha fazla" → anchored at that point, like a native context menu.
    if (anchorPoint) {
      const p = placeRowMenuAt(anchorPoint, w, Math.max(h, menu.scrollHeight || 0), pad);
      setPosition({ top: p.top, left: p.left, maxHeight: p.maxHeight, origin: rowMenuOrigin(anchorPoint.x, anchorPoint.y, p.left, p.top, w, Math.min(h, p.maxHeight)), visibility: "visible" });
      return undefined;
    }

    if (!anchor) return undefined;

    const updatePosition = () => {
      const anchorRect = anchor.getBoundingClientRect();
      const gap = 6;
      let top = anchorRect.bottom + gap;
      let below = true;
      if (top + h > window.innerHeight - pad) {
        top = anchorRect.top - h - gap;
        below = false;
      }
      top = Math.max(pad, Math.min(top, window.innerHeight - h - pad));
      let left = anchorRect.right - w;
      left = Math.max(pad, Math.min(left, window.innerWidth - w - pad));
      setPosition({ top, left, origin: below ? "top right" : "bottom right", visibility: "visible" });
    };

    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [anchorRef, anchorPoint]);

  useEffect(() => {
    const handleOutside = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target) && !anchorRef?.current?.contains(e.target)) {
        onClose();
      }
    };
    const handleKey = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
      const items = [...(menuRef.current?.querySelectorAll('[role="menuitem"]') || [])];
      if (!items.length) return;
      e.preventDefault();
      const i = items.indexOf(document.activeElement);
      const next = e.key === "ArrowDown" ? (i + 1) % items.length : (i <= 0 ? items.length - 1 : i - 1);
      items[next]?.focus();
    };
    document.addEventListener("pointerdown", handleOutside, true);
    document.addEventListener("keydown", handleKey, true);
    return () => {
      document.removeEventListener("pointerdown", handleOutside, true);
      document.removeEventListener("keydown", handleKey, true);
    };
  }, [onClose, anchorRef]);

  // A long-press opens the menu under a finger that is still down; the lift
  // must not count as a tap on whichever item appeared there.
  const openedAt = useRef(typeof performance !== "undefined" ? performance.now() : 0);
  const pressedInside = useRef(false);

  const item = (label, Icon, onSelect, { danger = false, testId } = {}) => (
    <button
      type="button"
      role="menuitem"
      className={`grp-menu-item${danger ? " is-danger" : ""}`}
      data-testid={testId}
      onPointerDown={() => { pressedInside.current = true; }}
      onClick={(e) => {
        e.stopPropagation();
        const fresh = performance.now() - openedAt.current < 450;
        if (fresh && !pressedInside.current && e.detail !== 0) return;
        onSelect?.();
        onClose();
      }}
    >
      <span>{label}</span>
      <Icon size={18} strokeWidth={2} />
    </button>
  );

  return createPortal(
    <>
      <motion.div
        className="grp-menu-catcher"
        aria-hidden="true"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.18 }}
        onClick={(e) => e.stopPropagation()}
        onContextMenu={(e) => { e.preventDefault(); onClose(); }}
      />
      <PopMotion
        ref={menuRef}
        role="menu"
        aria-label={group?.name}
        className="grp-menu"
        onKeyDown={menuArrowKeys}
        data-testid="group-menu"
        {...rowMenuMotion(reduceMotion)}
        style={{
          top: position.top,
          left: position.left,
          maxHeight: position.maxHeight,
          overflowY: position.maxHeight ? "auto" : undefined,
          visibility: position.visibility,
          transformOrigin: position.origin,
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {onToggleUnread ? (
          <div className="grp-menu-section">
            {(Number(group?.unreadCount) || 0) > 0
              ? item(t("mku.read"), Checks, onToggleUnread, { testId: "group-menu-unread" })
              : item(t("mku.unread"), EnvelopeSimple, onToggleUnread, { testId: "group-menu-unread" })}
          </div>
        ) : null}
        <div className="grp-menu-section">
          {item(t("Invite People"), Link2, onInvite, { testId: "group-menu-invite" })}
          {item(t("Add Member"), UserRoundPlus, onAddMember, { testId: "group-menu-add" })}
        </div>
        <div className="grp-menu-section">
          {item(t("Rename Group"), Edit3, onRename, { testId: "group-menu-rename" })}
          {item(t("Change Group Photo"), ImagePlus, onChangePhoto, { testId: "group-menu-photo" })}
          {groupAvatarUrl(group) ? item(t("Remove Group Photo"), ImageOff, onRemovePhoto, { testId: "group-menu-remove-photo" }) : null}
        </div>
        <div className="grp-menu-section">
          {item(t("msg4.notify.menu"), Bell, () => openNotifyOptions({ convType: "group", convId: group?.id, name: group?.name }), { testId: "group-menu-notify" })}
        </div>
        <div className="grp-menu-section">
          {item(t("Leave Group"), LogOut, onLeave, { danger: true, testId: "group-menu-leave" })}
        </div>
      </PopMotion>
    </>,
    document.body
  );
}

export function ConfirmDialog({ title, message, confirmLabel = "Confirm", danger = false, onConfirm, onCancel }) {
  const t = useT();
  return (
    <GlassConfirm
      title={title}
      message={message}
      confirmLabel={confirmLabel}
      cancelLabel={t("Cancel")}
      danger={danger}
      onConfirm={onConfirm}
      onCancel={onCancel}
    />
  );
}

/**
 * Group actions shared by the sidebar row menu, the mobile swipe actions and
 * the in-chat group info sheet: invite, add member, rename, photo, leave.
 * Render `element` once; call `run(group, action)`.
 */
export function useGroupActions({ friends, onGroupLeft, onGroupRenamed, onGroupAvatarChanged, onMemberAdded } = {}) {
  const t = useT();
  const { toast } = useToast();
  const [confirmLeave, setConfirmLeave] = useState(null);   // group object
  const [renameGroupTarget, setRenameGroupTarget] = useState(null); // group object
  const [addMemberGroup, setAddMemberGroup] = useState(null); // group object
  const [inviteGroup, setInviteGroup] = useState(null); // group object
  const groupPhoto = useGroupPhotoChanger({ onUpdated: onGroupAvatarChanged });

  const handleLeave = async (group) => {
    try {
      const res = await fetch(`${apiBase()}/groups/${group.id}/leave`, {
        method: "POST",
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Failed to leave group");
      onGroupLeft?.(group.id);
    } catch (err) {
      toast(t(err?.message || "Failed to leave group"), "error");
    } finally {
      setConfirmLeave(null);
    }
  };

  // Rejects with { code } so the sheet can stay open and explain why.
  const handleRename = async (group, newName) => {
    const body = await renameGroupApi(group.id, newName);
    const name = body?.name || newName;
    onGroupRenamed?.(group.id, name);
    // Keep the open sheet's header in sync if the parent list hasn't re-rendered yet.
    setRenameGroupTarget((cur) => (cur?.id === group.id ? { ...cur, name } : cur));
    toast(t("Group renamed"), "success");
  };

  const run = (group, action) => {
    if (!group) return;
    if (action === "invite") setInviteGroup(group);
    else if (action === "add") setAddMemberGroup(group);
    else if (action === "rename") setRenameGroupTarget(group);
    else if (action === "photo") groupPhoto.pick(group);
    else if (action === "remove-photo") groupPhoto.remove(group);
    else if (action === "leave") setConfirmLeave(group);
    // "Okunmadı olarak işaretle" (draft A): App.jsx marks / reads the whole group chat.
    else if (action === "unread") {
      window.dispatchEvent(new CustomEvent(MARK_UNREAD_EVENT, {
        detail: { kind: "group", id: group.id, read: (Number(group.unreadCount) || 0) > 0 },
      }));
    }
  };

  const element = (
    <>
      {groupPhoto.element}

      <AnimatePresence>
        {confirmLeave && (
          <ConfirmDialog
            title={t("Leave Group")}
            message={t('Are you sure you want to leave "{name}"? You won\'t be able to see its messages anymore.', { name: confirmLeave.name })}
            confirmLabel={t("Leave")}
            danger
            onConfirm={() => handleLeave(confirmLeave)}
            onCancel={() => setConfirmLeave(null)}
          />
        )}
      </AnimatePresence>

      <GroupRenameSheet
        group={renameGroupTarget}
        open={Boolean(renameGroupTarget)}
        onClose={() => setRenameGroupTarget(null)}
        onSubmit={(name) => handleRename(renameGroupTarget, name)}
      />

      <GroupAddMemberSheet
        group={addMemberGroup}
        open={Boolean(addMemberGroup)}
        friends={friends}
        onClose={() => setAddMemberGroup(null)}
        onMemberAdded={(friend, body) => {
          const groupId = addMemberGroup?.id;
          if (!groupId) return;
          // Server group (fresh members[] + count) when the response has it,
          // otherwise the friend row; the socket echo is idempotent.
          onMemberAdded?.(groupId, { user: body?.user || friend, group: body?.group || null });
          setAddMemberGroup((cur) => (cur?.id === groupId && body?.group?.members ? { ...cur, ...body.group } : cur));
        }}
      />

      <GroupInviteModal
        group={inviteGroup}
        open={Boolean(inviteGroup)}
        onClose={() => setInviteGroup(null)}
      />
    </>
  );

  return { run, element, actionError: "", groupPhoto };
}

function GroupList({ groups, friends, activeGroup, expanded, onToggle, onGroupSelect, onGroupLeft, onGroupRenamed, onGroupMemberAdded, onGroupAvatarChanged, isMobile, unreadById = {}, loading = false, onCreateGroup, noMatch = false }) {
  const t = useT();
  const { locale } = useLocale();
  const safeGroups = Array.isArray(groups) ? groups : [];
  const groupLimit = useProgressiveLimit(safeGroups.length);
  const shownGroups = progressiveSlice(safeGroups, groupLimit);
  // Same list motion as the chats (motion phase 3).
  const groupRowsRef = useRef(null);
  const groupMotionKeys = useMemo(() => shownGroups.map((g) => g.id), [shownGroups]);
  useListMotion(groupRowsRef, groupMotionKeys);
  const [openMenuId, setOpenMenuId] = useState(null);
  // { id, x, y } while the menu was opened by right-clicking the row.
  const [menuPoint, setMenuPoint] = useState(null);
  const [swipeOpenId, setSwipeOpenId] = useState(null);
  const menuRef = useRef(null);
  const dotBtnRefs = useRef({});
  const kbdMenuRef = useRef({ id: null, at: 0 });
  // Same handlers drive the row menu, the swipe actions and the group info sheet.
  const groupActions = useGroupActions({ friends, onGroupLeft, onGroupRenamed, onGroupAvatarChanged, onMemberAdded: onGroupMemberAdded });

  // The portaled menu closes itself on outside pointerdown / Esc. A row-level
  // mousedown listener used to close it before taps on its items registered.
  const closeMenu = () => {
    setOpenMenuId(null);
    setMenuPoint(null);
  };

  const openAction = (group, action, point) => {
    if (action === "more") {
      // Overflow: the full group menu (rename, photo, remove photo…) under the button.
      setMenuPoint(point ? { id: group.id, x: point.x, y: point.y, top: point.top } : null);
      setOpenMenuId(group.id);
      return;
    }
    setSwipeOpenId(null);
    closeMenu();
    groupActions.run(group, action);
  };

  return (
    <>
      <div className="sidebar-section">
        <button
          type="button"
          className="section-header"
          onClick={onToggle}
          aria-expanded={expanded}
        >
          <span className="section-title">{t("GROUPS")}</span>
          <SectionChevron expanded={expanded} />
        </button>

        <SidebarSectionContent expanded={expanded}>
              {loading && safeGroups.length === 0 ? (
                <ConversationListSkeleton count={6} label={t("Loading groups")} />
              ) : noMatch ? (
                <p className="friends-search-empty">{t("No results")}</p>
              ) : safeGroups.length === 0 ? (
                <EmptyState
                  compact
                  icon={Users}
                  title={t("No groups yet")}
                  body={t("Create a group for friends, chat, call, and share your screen together.")}
                  primary={onCreateGroup ? { label: t("Create group"), action: onCreateGroup } : undefined}
                />
              ) : (
                <div className="group-rows" ref={groupRowsRef}>
                {shownGroups.map((group) => {
                  const isActive = activeGroup?.id === group.id;
                  const unread = group.unreadCount || unreadById[group.id] || 0;
                  const timeLabel = formatConversationTime(group.lastActivity, t, locale);
                  // Spoiler parts never show in the list (draft A); the server already masks stored ones.
                  const preview = (group.lastMessage ? maskSpoilers(group.lastMessage, t("spo.mask")) : "") || (group.removed ? t("gk.previewRemovedMe") : t("No messages yet"));
                  const swipeOpen = isMobile && swipeOpenId === group.id;

                  return (
                    <motion.div
                      key={group.id}
                      data-lm-key={group.id}
                      layout={false}
                      ref={openMenuId === group.id ? menuRef : null}
                      className={`conv-group-wrap${isMobile ? " is-swipeable" : " is-desktop"}${swipeOpen ? " swipe-open" : ""}${openMenuId === group.id ? " menu-open" : ""}${isActive ? " is-active-row" : ""}`}
                      transition={LIST_LAYOUT_TRANSITION}
                      style={{ position: "relative" }}
                      onMouseEnter={() => requestChatPrefetch("group", group.id)}
                      onContextMenu={(e) => {
                        if (isMobile) return;
                        e.preventDefault();
                        e.stopPropagation(); if (keyMenuEcho(kbdMenuRef, group.id)) return;
                        // Native feel: opens under the cursor.
                        setMenuPoint({ id: group.id, x: e.clientX, y: e.clientY });
                        setOpenMenuId(group.id);
                      }}
                      onKeyDown={(e) => {
                        if (isMobile || !isContextMenuKey(e)) return;
                        e.preventDefault();
                        e.stopPropagation();
                        kbdMenuRef.current = { id: group.id, at: Date.now() };
                        setMenuPoint({ id: group.id, ...contextMenuAnchor(e, e.currentTarget) });
                        setOpenMenuId(group.id);
                      }}
                      {...(isMobile
                        ? null
                        : touchLongPressHandlers((p) => {
                            // Touch tablet, desktop layout: hold the row to open its menu at the finger.
                            hapticImpactMedium();
                            kbdMenuRef.current = { id: null, at: 0 };
                            setMenuPoint({ id: group.id, x: p.clientX, y: p.clientY });
                            setOpenMenuId(group.id);
                          }))}
                    >
                      {isMobile ? (
                        <SwipeableGroupRow
                          group={group}
                          isActive={isActive}
                          unread={unread}
                          timeLabel={timeLabel}
                          preview={preview}
                          swipeOpen={swipeOpen}
                          onOpen={() => onGroupSelect?.(group)}
                          onAction={(action, point) => openAction(group, action, point)}
                          onSwipeOpenChange={(open) => {
                            setSwipeOpenId(open ? group.id : null);
                            if (open) closeMenu();
                          }}
                          onCloseOthers={() => {
                            if (swipeOpenId && swipeOpenId !== group.id) setSwipeOpenId(null);
                          }}
                        />
                      ) : (
                        <>
                          <GroupRowFront
                            group={group}
                            isActive={isActive}
                            unread={unread}
                            timeLabel={timeLabel}
                            preview={preview}
                            isMobile={false}
                            swipeOpen={false}
                            onOpen={() => onGroupSelect?.(group)}
                            onSwipeOpenChange={() => {}}
                            onCloseOthers={() => {}}
                          />
                          <ConvMoreButton
                            buttonRef={(el) => { dotBtnRefs.current[group.id] = el; }}
                            open={openMenuId === group.id}
                            label={t("More")}
                            onToggle={() => {
                              kbdMenuRef.current = { id: null, at: 0 };
                              setMenuPoint(null);
                              setOpenMenuId(openMenuId === group.id ? null : group.id);
                            }}
                          />
                        </>
                      )}
                      {/* One menu for every entry point: ⋯, right-click, long-press, swipe "Daha fazla". */}
                      <AnimatePresence>
                        {openMenuId === group.id && (
                          <GroupContextMenu
                            group={group}
                            onClose={closeMenu}
                            onLeave={() => openAction(group, "leave")}
                            onRename={() => openAction(group, "rename")}
                            onChangePhoto={() => openAction(group, "photo")}
                            onRemovePhoto={() => openAction(group, "remove-photo")}
                            onAddMember={() => openAction(group, "add")}
                            onInvite={() => openAction(group, "invite")}
                            onToggleUnread={() => openAction(group, "unread")}
                            anchorRef={{ current: isMobile ? null : dotBtnRefs.current[group.id] }}
                            anchorPoint={menuPoint?.id === group.id ? menuPoint : null}
                            fromKeyboard={kbdMenuRef.current.id === group.id}
                          />
                        )}
                      </AnimatePresence>
                    </motion.div>
                  );
                })}
                </div>
              )}
        </SidebarSectionContent>
      </div>

      {groupActions.element}
    </>
  );
}

const GROUP_SWIPE_WIDTH = 248;

function glassGroupInitials(name, locale) {
  const parts = String(name || "").trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return upper(parts[0][0] + parts[1][0], locale);
  return upper(parts[0]?.[0] || "", locale);
}

function GroupRowContent({ group, unread, timeLabel, preview, isActive = false }) {
  useGamesVersion();
  const { t, locale } = useLocale();
  const draft = useConversationDraft(isActive || !group.id ? null : `group:${group.id}`);
  const silenced = useNotifyLevel("group", group.id) === "none";
  const glass = useGlassUi();
  const members = glass && Array.isArray(group.members) ? group.members.slice(0, 4) : [];
  const memberCount = group.memberCount || group.members?.length || 0;
  return (
    <>
      <div className={`group-icon${groupAvatarUrl(group) ? " has-group-photo" : ""}`} style={{ width: 36, height: 36, borderRadius: 10, background: "var(--primary-soft)", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--primary)", fontWeight: 700, fontSize: 14, flexShrink: 0, overflow: "hidden" }}>
        <GroupIcon
          group={group}
          size={36}
          radius={10}
          initials={glass ? glassGroupInitials(group.name, locale) : group.name?.charAt(0)?.toUpperCase()}
        />
      </div>
      <div className="group-info conv-row-body">
        <div className="conv-row-top">
          <span className={`group-name ${unread > 0 ? "unread" : ""}`}>{group.name}</span>
          <span className="conv-row-meta">
            {timeLabel ? (
              <span className={`conv-time ${unread > 0 ? "unread" : ""}`}>{timeLabel}</span>
            ) : null}
            <span className="conv-row-flags" aria-hidden>
              {group.pinned ? <Pin size={11} /> : null}
              {group.muted || silenced ? <BellOff size={11} /> : null}
            </span>
          </span>
        </div>
        <div className="conv-row-bottom">
          <span className={`group-members dm-preview ${unread > 0 ? "unread" : ""}${draft ? " has-draft" : ""}`}>{draft ? <DraftPreview text={draft} /> : displayText(localizeListPreview(preview, t))}</span>
          <UnreadBadge count={unread} />
        </div>
        {glass && memberCount > 0 ? (
          <div className="g-member-stack">
            {members.map((m) => (
              <Avatar key={m.id || m.username} name={resolveDisplayName(m)} size={20} user={m} />
            ))}
            <span className="g-member-count">{t("{count} members", { count: memberCount })}</span>
          </div>
        ) : null}
      </div>
    </>
  );
}

/** Mobile swipe-to-reveal: front + actions as flex siblings (same row height). */
function SwipeableGroupRow({
  group,
  isActive,
  unread,
  timeLabel,
  preview,
  swipeOpen,
  onOpen,
  onAction,
  onSwipeOpenChange,
  onCloseOthers,
}) {
  const t = useT();
  const glass = useGlassUi();
  // Long-press (touch) opens the same glass group menu at the finger, like an iOS context menu.
  const lp = useRef({ timer: 0, x: 0, y: 0, fired: false });
  useEffect(() => () => clearTimeout(lp.current.timer), []);
  const cancelLongPress = () => clearTimeout(lp.current.timer);
  return (
    <SwipeRevealRow
      open={swipeOpen}
      width={glass ? GLASS_SWIPE_WIDTH : GROUP_SWIPE_WIDTH}
      onFullSwipe={() => onAction?.("leave")}
      lead={<MarkUnreadSwipeAction unread={unread} />}
      leadWidth={LEAD_SWIPE_WIDTH}
      onLead={() => onAction?.("unread")}
      onOpenChange={onSwipeOpenChange}
      onCloseOthers={onCloseOthers}
      front={
        <button
          type="button"
          className={`group-item conv-row group-row-front ${isActive ? "active" : ""} ${unread > 0 ? "has-unread" : ""}`}
          onPointerDown={(e) => {
            if (e.pointerType === "mouse" || swipeOpen) return;
            const st = lp.current;
            st.fired = false;
            st.x = e.clientX;
            st.y = e.clientY;
            clearTimeout(st.timer);
            st.timer = setTimeout(() => {
              st.fired = true;
              hapticImpactMedium();
              onAction?.("more", { x: st.x, y: st.y });
            }, 480);
          }}
          onPointerMove={(e) => {
            if (Math.hypot(e.clientX - lp.current.x, e.clientY - lp.current.y) > 8) cancelLongPress();
          }}
          onPointerUp={cancelLongPress}
          onPointerCancel={cancelLongPress}
          onContextMenu={(e) => e.preventDefault()}
          onClick={() => {
            if (lp.current.fired) {
              lp.current.fired = false;
              return;
            }
            if (swipeOpen) {
              onSwipeOpenChange?.(false);
              return;
            }
            onOpen?.();
          }}
        >
          <GroupRowContent group={group} unread={isActive && !group.unreadMarked ? 0 : unread} timeLabel={timeLabel} preview={preview} isActive={isActive} />
        </button>
      }
      actions={
        <>
          <button type="button" className="group-swipe-btn invite" onClick={() => onAction?.("invite")}>
            <Link2 size={15} />
            <span>{t("Invite")}</span>
          </button>
          <button type="button" className="group-swipe-btn add" onClick={() => onAction?.("add")}>
            <UserRoundPlus size={15} />
            <span>{t("Add")}</span>
          </button>
          <button
            type="button"
            className="group-swipe-btn more"
            aria-haspopup="menu"
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              onAction?.("more", { x: r.left + r.width / 2, y: r.bottom + 6, top: r.top });
            }}
          >
            <MoreHorizontal size={15} />
            <span>{t("More")}</span>
          </button>
          <button type="button" className="group-swipe-btn leave" onClick={() => onAction?.("leave")}>
            <LogOut size={15} />
            <span>{t("Leave")}</span>
          </button>
        </>
      }
    />
  );
}

function GroupRowFront({
  group,
  isActive,
  unread,
  timeLabel,
  preview,
  isMobile,
  swipeOpen,
  onOpen,
  onSwipeOpenChange,
}) {
  return (
    <motion.button
      layout={false}
      type="button"
      className={`group-item conv-row group-row-front ${isActive ? "active" : ""} ${unread > 0 ? "has-unread" : ""}`}
      onClick={() => {
        if (isMobile && swipeOpen) {
          onSwipeOpenChange?.(false);
          return;
        }
        onOpen?.();
      }}
      whileHover={undefined}
      transition={LIST_LAYOUT_TRANSITION}
      style={{ width: "100%" }}
    >
      <GroupRowContent
        group={group}
        unread={isActive && !group.unreadMarked ? 0 : unread}
        timeLabel={timeLabel}
        preview={preview}
        isActive={isActive}
      />
    </motion.button>
  );
}

/**
 * One friend row of the glass phone Arkadaşlar list (online or offline). Memoized:
 * FriendsList re-renders on every presence batch and every tab switch to it,
 * an unchanged row (same friend object, status and subtitle) is skipped.
 */
const GlassFriendRow = memo(function GlassFriendRow({ friend, online = false, status, sub, onSelect, onCall }) {
  const t = useT();
  return (
    <div className="g-friend-row" data-lm-key={`${online ? "on" : "off"}:${friend.id}`}>
      <button type="button" className="g-friend-main" onClick={() => onSelect?.(friend)}>
        <div className="friend-avatar">
          <StoryRing userId={friend.id} size={52}>
            <Avatar name={resolveDisplayName(friend)} size={52} user={friend} />
          </StoryRing>
          <StatusBadge status={status} />
        </div>
        <div className="g-friend-meta">
          <span className="friend-name">
            <span className="friend-name-text">{resolveDisplayName(friend)}</span>
            <AdminBadge user={friend} variant="inline" />
            <PremiumBadge user={friend} variant="inline" />
            <StreakCapsule peerId={friend.id} variant="friend" size="md" />
          </span>
          <span className={online ? "g-friend-sub" : "g-friend-sub is-dim"}>{sub}<StoryNewTag userId={friend.id} count /></span>
        </div>
      </button>
      {online ? (
        <>
          <button type="button" className="g-ib brand" title={t("Send Message")} aria-label={t("Send Message")} onClick={() => onSelect?.(friend)}>
            <MessageSquare size={18} />
          </button>
          <button type="button" className="g-ib" title={t("Voice Call")} aria-label={t("Voice Call")} onClick={() => onCall?.(friend, "voice")}>
            <Phone size={18} />
          </button>
        </>
      ) : null}
    </div>
  );
});

function FriendsList({ friends, onlineUsers, expanded, onToggle, onFriendSelect, onStartCall, searchQuery = "", friendRequests, outgoingRequests, onCancelFriendRequest, messageRequests, onAcceptFriend, onDeclineFriend, onAcceptMessageRequest, onDeclineMessageRequest, isMobile, onQuickAdd, me, onShareInvite, loading = false, showInvite = true }) {
  const t = useT();
  const glassShell = useGlassShell();
  const safeFriends = Array.isArray(friends) ? friends : [];
  const safeOnlineUsers = Array.isArray(onlineUsers) ? onlineUsers : [];
  const pendingRequests = Array.isArray(friendRequests) ? friendRequests : [];
  const pendingMessages = Array.isArray(messageRequests) ? messageRequests : [];
  const sentRequests = Array.isArray(outgoingRequests) ? outgoingRequests : [];

  const onlineFriends = safeFriends.filter((f) => isVisiblyOnline(safeOnlineUsers, f.id));
  const offlineFriends = safeFriends.filter((f) => !isVisiblyOnline(safeOnlineUsers, f.id));

  // The "Ara" field filters every layout, Turkish-aware (polish world-social-18).
  const searching = Boolean(String(searchQuery || "").trim());
  const matches = friendMatcher(searchQuery);
  const pendingShown = pendingRequests.filter(matches);
  const messageShown = pendingMessages.filter(matches);
  const sentShown = sentRequests.filter(matches);
  const onlineShown = onlineFriends.filter(matches);
  const offlineShown = offlineFriends.filter(matches);
  const noResults = searching
    && (safeFriends.length + pendingRequests.length + pendingMessages.length + sentRequests.length) > 0
    && onlineShown.length + offlineShown.length + pendingShown.length + messageShown.length + sentShown.length === 0;
  // 300 friends mount in steps, online first (hooks/useProgressiveLimit.js). Counts stay the full ones.
  const friendLimit = useProgressiveLimit(onlineShown.length + offlineShown.length);
  const onlineRows = progressiveSlice(onlineShown, friendLimit);
  const offlineRows = progressiveSlice(offlineShown, friendLimit === Infinity ? Infinity : Math.max(0, friendLimit - onlineShown.length));
  // Friend rows: first-show stagger, a request that is answered fades out, a
  // friend going online / offline fades out of one section and into the
  // other while the rows around slide (motion phase 3).
  const friendsRowsRef = useRef(null);
  // Fixed identity, so the memoized glass rows bail out when the list re-renders
  // (a tab switch to Arkadaşlar re-rendered all 300 rows and their avatars).
  const selectFriend = useStableHandler(onFriendSelect);
  const callFriend = useStableHandler(onStartCall);
  const friendMotionKeys = useMemo(() => [
    ...pendingShown.map((r) => `p:${r.id}`),
    ...messageShown.map((r) => `m:${r.id}`),
    ...sentShown.map((r) => `s:${r.id}`),
    ...onlineRows.map((f) => `on:${f.id}`),
    ...offlineRows.map((f) => `off:${f.id}`),
  ], [pendingShown, messageShown, sentShown, onlineRows, offlineRows]);
  useListMotion(friendsRowsRef, friendMotionKeys, { nested: ".g-friend-row, .friend-item" });

  if (glassShell) {
    const friendSub = (friend) => {
      const custom = friend.customStatus || friend.custom_status;
      if (custom) return custom;
      const status = getPresenceStatus(safeOnlineUsers, friend.id);
      return t(STATUS_META[status]?.label || "Offline");
    };
    return (
      <div className="sidebar-section g-friends">
        <div className="section-content" ref={friendsRowsRef}>
          {me?.username ? <InviteCard username={me.username} compact /> : null}
          {pendingShown.length > 0 && (
            <div className="friend-category">
              <div className="g-sect is-pending"><span>{t("Pending, {count}", { count: pendingShown.length })}</span></div>
              {pendingShown.map((req) => (
                <div key={req.id} className="g-friend-row" data-lm-key={`p:${req.id}`}>
                  <div className="friend-avatar">
                    <Avatar name={resolveDisplayName(req)} size={52} user={req} />
                  </div>
                  <div className="g-friend-meta">
                    <span className="friend-name">{resolveDisplayName(req)}</span>
                    <span className="g-friend-sub is-dim">@{req.username}</span>
                  </div>
                  <button type="button" className="g-ib ok" title={t("Accept")} aria-label={t("Accept Friend")} onClick={() => onAcceptFriend?.(req.id)}>
                    <Check size={18} />
                  </button>
                  <button type="button" className="g-ib no" title={t("Decline")} aria-label={t("Decline")} onClick={() => onDeclineFriend?.(req.id)}>
                    <X size={18} />
                  </button>
                </div>
              ))}
            </div>
          )}
          {messageShown.length > 0 && (
            <div className="friend-category">
              <div className="g-sect is-pending"><span>{t("Message requests, {count}", { count: messageShown.length })}</span></div>
              {messageShown.map((req) => (
                <div key={req.id} className="g-friend-row" data-lm-key={`m:${req.id}`}>
                  <div className="friend-avatar">
                    <Avatar name={resolveDisplayName(req)} size={52} user={req} />
                  </div>
                  <div className="g-friend-meta">
                    <span className="friend-name">{resolveDisplayName(req)}</span>
                    <span className="g-friend-sub is-dim">{req.preview || t("Message request")}</span>
                  </div>
                  <button type="button" className="g-ib ok" title={t("Accept")} aria-label={t("Accept message request")} onClick={() => onAcceptMessageRequest?.(req.id)}>
                    <Check size={18} />
                  </button>
                  <button type="button" className="g-ib no" title={t("Decline")} aria-label={t("Decline message request")} onClick={() => onDeclineMessageRequest?.(req.id)}>
                    <X size={18} />
                  </button>
                </div>
              ))}
            </div>
          )}
          {sentShown.length > 0 && (
            <div className="friend-category">
              {/* Requests I sent, with "Geri çek" (polish world-social-10). */}
              <div className="g-sect"><span>{t("Sent, {count}", { count: sentShown.length })}</span></div>
              {sentShown.map((req) => (
                <div key={req.id} className="g-friend-row" data-lm-key={`s:${req.id}`}>
                  <div className="friend-avatar">
                    <Avatar name={resolveDisplayName(req)} size={52} user={req} />
                  </div>
                  <div className="g-friend-meta">
                    <span className="friend-name"><span className="friend-name-text">{resolveDisplayName(req)}</span></span>
                    <span className="g-friend-sub is-dim">@{req.username}</span>
                  </div>
                  <button type="button" className="g-ib no" title={t("Cancel request")} aria-label={t("Cancel request")} onClick={() => onCancelFriendRequest?.(req.id)}>
                    <X size={18} />
                  </button>
                </div>
              ))}
            </div>
          )}
          {onlineShown.length > 0 && (
            <div className="friend-category">
              <div className="g-sect"><span>{t("Online, {count}", { count: onlineShown.length })}</span></div>
              {onlineRows.map((friend) => (
                <GlassFriendRow
                  key={friend.id}
                  friend={friend}
                  online
                  status={findOnlineUser(safeOnlineUsers, friend.id)?.status || "online"}
                  sub={friendSub(friend)}
                  onSelect={selectFriend}
                  onCall={callFriend}
                />
              ))}
            </div>
          )}
          {offlineShown.length > 0 && (
            <div className="friend-category">
              <div className="g-sect"><span>{t("Offline, {count}", { count: offlineShown.length })}</span></div>
              {offlineRows.map((friend) => (
                <GlassFriendRow key={friend.id} friend={friend} status="offline" sub={friendSub(friend)} onSelect={selectFriend} />
              ))}
            </div>
          )}
          {loading && safeFriends.length === 0 && pendingRequests.length === 0 && pendingMessages.length === 0 ? (
            <ConversationListSkeleton count={6} label={t("Loading conversations")} />
          ) : safeFriends.length === 0 && pendingRequests.length === 0 && pendingMessages.length === 0 ? (
            <div className="sidebar-empty-friends">
              <strong>{t("No friends yet")}</strong>
              <span>{t("Share your invite link, friends join free and connect with you instantly.")}</span>
              <div className="sidebar-empty-friends-actions">
                <button type="button" className="mkt-btn mkt-btn-soft" onClick={onQuickAdd}>
                  {t("Add friend")}
                </button>
              </div>
            </div>
          ) : onlineShown.length === 0 && offlineShown.length === 0 && pendingShown.length === 0 && messageShown.length === 0 && sentShown.length === 0 ? (
            <p className="g-friends-empty">{t("No results")}</p>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="sidebar-section">
      <button
        type="button"
        className="section-header"
        onClick={onToggle}
        aria-expanded={expanded}
        style={{ position: "relative" }}
      >
        <span className="section-title" style={{ flex: 1, textAlign: "left" }}>{t("FRIENDS")}</span>
        {(pendingRequests.length + pendingMessages.length) > 0 && (
          <span style={{
            background: "var(--danger)", color: "#fff", fontSize: 10, fontWeight: 700,
            borderRadius: 10, padding: "1px 6px", minWidth: 16, textAlign: "center", lineHeight: "16px",
            marginRight: 6,
          }}>
            {pendingRequests.length + pendingMessages.length}
          </span>
        )}
        {onQuickAdd && (
          // A pointer shortcut only: a control inside the header button would be a nested
          // interactive element for screen readers; "Add friend" is in the header and the
          // empty state for keyboard and screen reader users.
          <span
            aria-hidden="true"
            title={t("Quick Add")}
            onClick={(e) => { e.preventDefault(); e.stopPropagation(); onQuickAdd(); }}
            className="friends-quick-add-btn"
          >
            <UserPlus size={13} />
          </span>
        )}
        <SectionChevron expanded={expanded} />
      </button>

      <SidebarSectionContent expanded={expanded}>
          <div className="friends-rows" ref={friendsRowsRef}>
            {showInvite && me?.username && (
              <div style={{ padding: "8px 10px 4px" }}>
                <InviteCard username={me.username} compact />
              </div>
            )}
            {pendingShown.length > 0 && (
              <div className="friend-category">
                <span className="category-label" style={{ color: "var(--warning)" }}>
                  {t("Pending, {count}", { count: pendingShown.length })}
                </span>
                {pendingShown.map((req) => (
                  <div
                    key={req.id}
                    style={{
                      display: "flex", alignItems: "center", gap: 8,
                      padding: "6px 8px", borderRadius: 8,
                      background: "var(--surface-2)", marginBottom: 4,
                    }}
                  >
                    <div className="friend-avatar" style={{ flexShrink: 0 }}>
                      <Avatar name={resolveDisplayName(req)} size={32} user={req} />
                    </div>
                    <span className="friend-name" style={{ flex: 1, fontSize: 13 }} title={req.username ? `@${req.username}` : undefined}>
                      <span className="friend-name-text">{resolveDisplayName(req)}</span>
                    </span>
                    <button
                      type="button"
                      title={t("Accept")}
                      aria-label={t("Accept Friend")}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onAcceptFriend?.(req.id);
                      }}
                      style={{
                        width: 32, height: 32, borderRadius: 8, border: "none",
                        background: "var(--success-soft)", color: "var(--success)",
                        cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center",
                        flexShrink: 0, transition: "background 0.15s",
                        touchAction: "manipulation",
                      }}
                      onMouseEnter={(e) => e.currentTarget.style.background = "var(--success)"}
                      onMouseLeave={(e) => e.currentTarget.style.background = "var(--success-soft)"}
                    >
                      <UserPlus size={14} />
                    </button>
                    <button
                      type="button"
                      title={t("Decline")}
                      aria-label={t("Decline")}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onDeclineFriend?.(req.id);
                      }}
                      style={{
                        width: 32, height: 32, borderRadius: 8, border: "none",
                        background: "var(--danger-soft)", color: "var(--danger)",
                        cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center",
                        flexShrink: 0, transition: "background 0.15s",
                        touchAction: "manipulation",
                      }}
                      onMouseEnter={(e) => e.currentTarget.style.background = "var(--danger)"}
                      onMouseLeave={(e) => e.currentTarget.style.background = "var(--danger-soft)"}
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
            {messageShown.length > 0 && (
              <div className="friend-category">
                <span className="category-label" style={{ color: "var(--warning)" }}>
                  {t("Message requests, {count}", { count: messageShown.length })}
                </span>
                {messageShown.map((req) => (
                  <div
                    key={req.id}
                    style={{
                      display: "flex", alignItems: "center", gap: 8,
                      padding: "6px 8px", borderRadius: 8,
                      background: "var(--surface-2)", marginBottom: 4,
                    }}
                  >
                    <div className="friend-avatar" style={{ flexShrink: 0 }}>
                      <Avatar name={resolveDisplayName(req)} size={32} user={req} />
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <span className="friend-name" style={{ fontSize: 13 }} title={req.username ? `@${req.username}` : undefined}>
                        <span className="friend-name-text">{resolveDisplayName(req)}</span>
                      </span>
                      {req.preview ? (
                        <span style={{ display: "block", fontSize: 11, opacity: 0.72, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {req.preview}
                        </span>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      title={t("Accept")}
                      aria-label={t("Accept message request")}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onAcceptMessageRequest?.(req.id);
                      }}
                      style={{
                        width: 32, height: 32, borderRadius: 8, border: "none",
                        background: "var(--success-soft)", color: "var(--success)",
                        cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center",
                        flexShrink: 0,
                        touchAction: "manipulation",
                      }}
                    >
                      <Check size={14} />
                    </button>
                    <button
                      type="button"
                      title={t("Decline")}
                      aria-label={t("Decline message request")}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onDeclineMessageRequest?.(req.id);
                      }}
                      style={{
                        width: 32, height: 32, borderRadius: 8, border: "none",
                        background: "var(--danger-soft)", color: "var(--danger)",
                        cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center",
                        flexShrink: 0,
                        touchAction: "manipulation",
                      }}
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {sentShown.length > 0 && (
              <div className="friend-category friend-sent">
                {/* Requests I sent, with "Geri çek" (polish world-social-10). */}
                <span className="category-label">{t("Sent, {count}", { count: sentShown.length })}</span>
                {sentShown.map((req) => (
                  <div key={req.id} className="friend-sent-row">
                    <div className="friend-avatar" style={{ flexShrink: 0 }}>
                      <Avatar name={resolveDisplayName(req)} size={32} user={req} />
                    </div>
                    <div className="friend-meta">
                      <span className="friend-name" title={req.username ? `@${req.username}` : undefined}>
                        <span className="friend-name-text">{resolveDisplayName(req)}</span>
                      </span>
                      <span className="friend-custom-status">{t("Request sent.")}</span>
                    </div>
                    <button
                      type="button"
                      className="friend-sent-cancel"
                      title={t("Cancel request")}
                      aria-label={t("Cancel request")}
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        onCancelFriendRequest?.(req.id);
                      }}
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            {onlineShown.length > 0 && (
              <div className="friend-category">
                <span className="category-label">{t("Online, {count}", { count: onlineShown.length })}</span>
                {onlineRows.map((friend) => (
                  <motion.button
                    key={friend.id}
                    data-lm-key={`on:${friend.id}`}
                    className="friend-item"
                    onClick={() => onFriendSelect?.(friend)}
                    whileHover={undefined}
                    transition={{ type: "spring", stiffness: 300, damping: 20 }}
                  >
                    <div className="friend-avatar">
                      <StoryRing userId={friend.id} size={32}>
                        <Avatar
                          name={resolveDisplayName(friend)}
                          size={32}
                          user={friend}
                        />
                      </StoryRing>
                      <StatusBadge
                        status={findOnlineUser(safeOnlineUsers, friend.id)?.status || "online"}
                      />
                    </div>
                    <div className="friend-meta">
                      <span className="friend-name">
                        <span className="friend-name-text">{resolveDisplayName(friend)}</span>
                        <AdminBadge user={friend} variant="inline" />
                        <PremiumBadge user={friend} variant="inline" />
                        <StreakCapsule peerId={friend.id} variant="friend" size={glassShell ? "md" : "sm"} />
                      </span>
                      {(friend.customStatus || friend.custom_status) && (
                        <span className="friend-custom-status">
                          {friend.customStatus || friend.custom_status}
                        </span>
                      )}
                    </div>
                  </motion.button>
                ))}
              </div>
            )}

            {offlineShown.length > 0 && (
              <div className="friend-category">
                <span className="category-label">{t("Offline, {count}", { count: offlineShown.length })}</span>
                {offlineRows.map((friend) => (
                  <motion.button
                    key={friend.id}
                    data-lm-key={`off:${friend.id}`}
                    className="friend-item offline"
                    onClick={() => onFriendSelect?.(friend)}
                    whileHover={undefined}
                    transition={{ type: "spring", stiffness: 300, damping: 20 }}
                  >
                    <div className="friend-avatar">
                      <StoryRing userId={friend.id} size={32}>
                        <Avatar
                          name={resolveDisplayName(friend)}
                          size={32}
                          user={friend}
                        />
                      </StoryRing>
                      <StatusBadge status="offline" />
                    </div>
                    <div className="friend-meta">
                      <span className="friend-name">
                        <span className="friend-name-text">{resolveDisplayName(friend)}</span>
                        <AdminBadge user={friend} variant="inline" />
                        <PremiumBadge user={friend} variant="inline" />
                        <StreakCapsule peerId={friend.id} variant="friend" size={glassShell ? "md" : "sm"} />
                      </span>
                      {(friend.customStatus || friend.custom_status) && (
                        <span className="friend-custom-status">
                          {friend.customStatus || friend.custom_status}
                        </span>
                      )}
                    </div>
                  </motion.button>
                ))}
              </div>
            )}
            {loading && safeFriends.length === 0 && pendingRequests.length === 0 && pendingMessages.length === 0 ? (
              <ConversationListSkeleton count={6} label={t("Loading conversations")} />
            ) : safeFriends.length === 0 && pendingRequests.length === 0 && pendingMessages.length === 0 ? (
              <EmptyState
                compact
                icon={UserPlus}
                title={t("No friends yet")}
                body={t("Share your invite link, friends join free and connect with you instantly.")}
                primary={{ label: t("Add friend"), action: onQuickAdd }}
              />
            ) : noResults ? (
              <p className="friends-search-empty">{t("No results")}</p>
            ) : null}
          </div>
      </SidebarSectionContent>
    </div>
  );
}
