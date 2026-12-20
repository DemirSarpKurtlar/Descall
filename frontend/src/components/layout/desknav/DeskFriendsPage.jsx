/**
 * Arkadaşlar page of the new desktop navigation (owner pick draft A,
 * docs/design/desktop-nav/draft-a.*). The column has one "Arkadaşlar" row; the friends
 * list, requests, Etkinlik and Aramalar open here in the main area as three tabs.
 *
 * Top bar = the draft's main header (.m-top 60 px): a pill with the users icon, the
 * segmented control Arkadaşlar / Etkinlik / Aramalar (calls onViewChange), then
 * "Arkadaş ekle" and a search button that filters the friends tab.
 * Arkadaşlar tab: incoming friend and message requests (accept / decline), sent requests
 * (cancel), friends (online first, status dot, custom status, message + voice call always
 * visible; right click, long press or the menu key open the row menu), the invite link
 * card and quick add. Etkinlik / Aramalar = the existing ActivityView / CallsView, passed
 * in by ChatPanel. Every handler is the one AppLayout already hands the sidebar.
 * Styles: styles/desk-nav-main.css (dnav-). Rules: lib/deskFriendsPage.js.
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Activity, Check, Copy, MessageSquare, Phone, Search, UserPlus, Users, Video, X } from "../../ui/Icon.jsx";
import { Avatar } from "../../ui/Avatar";
import ContextMenu from "../../ui/ContextMenu.jsx";
import AdminBadge from "../../social/AdminBadge";
import PremiumBadge from "../../../premium/PremiumBadge.jsx";
import StreakCapsule from "../../streaks/StreakCapsule.jsx";
import InviteCard from "../../friends/InviteCard";
import { ConversationListSkeleton } from "../../ui/Skeleton";
import { useT } from "../../../context/LocaleContext";
import { useToast } from "../../../context/ToastContext";
import { resolveDisplayName } from "../../../lib/userProfile";
import { getPresenceStatus } from "../../../lib/presence";
import { friendMatcher } from "../../../lib/friendFilter";
import { copyText } from "../../../lib/copyText";
import { isContextMenuKey } from "../../../lib/menuKeys";
import { touchLongPressHandlers } from "../../../lib/touchLongPress.js";
import { progressiveSlice, useProgressiveLimit } from "../../../hooks/useProgressiveLimit.js";
import { useStableHandler } from "../../../hooks/useStableHandler";
import {
  DESK_FRIENDS_TABS,
  deskFriendsBadge,
  deskFriendsTab,
  deskFriendsTabKey,
  friendDotStatus,
  friendSubtitle,
} from "../../../lib/deskFriendsPage.js";
import StoryRing, { StoryNewTag } from "../../stories/StoryRing.jsx";
import { storyContextItems } from "../../stories/StoryMenuItems.jsx";
import { CloseFriendsButton } from "../../closeFriends/CloseFriendBits.jsx";
import { useCloseFriends } from "../../../lib/closeFriends/store";
import "../../../styles/desk-nav-main.css";

const TAB_ICON = { friends: Users, activity: Activity, calls: Phone };
const TAB_LABEL = { friends: "dnavm.tabFriends", activity: "dnavm.tabActivity", calls: "dnavm.tabCalls" };

function PersonAvatar({ person, status = null, size = 36, ring = false }) {
  const avatar = <Avatar name={resolveDisplayName(person)} size={size} user={person} />;
  return (
    <span className="dnav-av" style={{ width: size, height: size }}>
      {ring ? <StoryRing userId={person?.id} size={size}>{avatar}</StoryRing> : avatar}
      {status ? <i className={`dnav-dot status-${status}`} aria-hidden="true" /> : null}
    </span>
  );
}

/** One friend: avatar + dot, name + badges, subtitle, message / call (always visible). */
const FriendRow = memo(function FriendRow({ friend, status, sub, onMessage, onCall, onMenu }) {
  const t = useT();
  const rowRef = useRef(null);
  const name = resolveDisplayName(friend);
  const online = status !== "offline";
  const press = useMemo(
    () => touchLongPressHandlers(({ clientX, clientY }) => onMenu?.(friend, { x: clientX, y: clientY, rect: null, keyboard: false })),
    [friend, onMenu]
  );
  return (
    <div
      ref={rowRef}
      className={`dnav-row${online ? "" : " is-offline"}`}
      data-friend-id={friend.id}
      onContextMenu={(e) => {
        e.preventDefault();
        onMenu?.(friend, { x: e.clientX, y: e.clientY, rect: null, keyboard: false });
      }}
      {...press}
    >
      <button
        type="button"
        className="dnav-row-main"
        onClick={() => onMessage?.(friend)}
        onKeyDown={(e) => {
          if (!isContextMenuKey(e)) return;
          e.preventDefault();
          const r = rowRef.current?.getBoundingClientRect();
          if (r) onMenu?.(friend, { x: r.left + 12, y: r.bottom, rect: { left: r.left + 12, top: r.top, bottom: r.bottom }, keyboard: true });
        }}
        aria-label={`${name}, ${sub}`}
      >
        <PersonAvatar person={friend} status={status} ring />
        <span className="dnav-row-tx">
          <span className="dnav-row-nm">
            <span className="dnav-row-name">{name}</span>
            <AdminBadge user={friend} variant="inline" />
            <PremiumBadge user={friend} variant="inline" />
            <StreakCapsule peerId={friend.id} variant="friend" size="sm" />
          </span>
          <span className="dnav-row-sub">{sub}<StoryNewTag userId={friend.id} count /></span>
        </span>
      </button>
      <span className="dnav-row-act">
        <button type="button" className="dnav-ibtn" onClick={() => onMessage?.(friend)} aria-label={`${t("Send Message")}: ${name}`} title={t("Send Message")}>
          <MessageSquare size={17} />
        </button>
        <button type="button" className="dnav-ibtn" onClick={() => onCall?.(friend, "voice")} aria-label={`${t("Voice Call")}: ${name}`} title={t("Voice Call")}>
          <Phone size={17} />
        </button>
      </span>
    </div>
  );
});

function RequestRow({ person, sub, kind, onAccept, onDecline, onCancel }) {
  const t = useT();
  const name = resolveDisplayName(person);
  return (
    <div className="dnav-row is-request" data-request-kind={kind} data-request-id={person.id}>
      <div className="dnav-row-main is-static">
        <PersonAvatar person={person} />
        <span className="dnav-row-tx">
          <span className="dnav-row-nm"><span className="dnav-row-name">{name}</span></span>
          <span className="dnav-row-sub">{sub}</span>
        </span>
      </div>
      <span className="dnav-row-act">
        {onCancel ? (
          <button type="button" className="dnav-btn gho sm" onClick={() => onCancel(person.id)} aria-label={`${t("Cancel request")}: ${name}`}>
            <X size={14} aria-hidden />
            {t("dnavm.cancel")}
          </button>
        ) : (
          <>
            <button type="button" className="dnav-btn pri sm" onClick={() => onAccept?.(person.id)} aria-label={`${t("Accept")}: ${name}`}>
              <Check size={14} aria-hidden />
              {t("Accept")}
            </button>
            <button type="button" className="dnav-btn gho sm" onClick={() => onDecline?.(person.id)} aria-label={`${t("Decline")}: ${name}`}>
              {t("Decline")}
            </button>
          </>
        )}
      </span>
    </div>
  );
}

function FriendsTab({
  me,
  friends,
  onlineUsers,
  query,
  friendRequests,
  messageRequests,
  outgoingRequests,
  onAcceptFriend,
  onDeclineFriend,
  onCancelFriendRequest,
  onAcceptMessageRequest,
  onDeclineMessageRequest,
  onMessage,
  onCall,
  onAddClick,
  loading,
}) {
  const t = useT();
  const { toast } = useToast();
  const [menu, setMenu] = useState(null); // { friend, anchor }
  const safeFriends = Array.isArray(friends) ? friends : [];
  const incoming = Array.isArray(friendRequests) ? friendRequests : [];
  const msgReqs = Array.isArray(messageRequests) ? messageRequests : [];
  const sent = Array.isArray(outgoingRequests) ? outgoingRequests : [];
  const matches = friendMatcher(query);
  const searching = Boolean(String(query || "").trim());

  const withStatus = safeFriends.map((f) => ({ f, s: friendDotStatus(getPresenceStatus(onlineUsers, f.id)) }));
  const online = withStatus.filter((x) => x.s !== "offline" && matches(x.f));
  const offline = withStatus.filter((x) => x.s === "offline" && matches(x.f));
  const incomingShown = incoming.filter(matches);
  const msgShown = msgReqs.filter(matches);
  const sentShown = sent.filter(matches);
  // 300 friends mount in steps, online first (hooks/useProgressiveLimit.js).
  const limit = useProgressiveLimit(online.length + offline.length);
  const onlineRows = progressiveSlice(online, limit);
  const offlineRows = progressiveSlice(offline, limit === Infinity ? Infinity : Math.max(0, limit - online.length));

  const message = useStableHandler(onMessage);
  const call = useStableHandler(onCall);
  const openMenu = useCallback((friend, anchor) => setMenu({ friend, anchor }), []);
  const closeMenu = useCallback(() => setMenu(null), []);

  const menuItems = useMemo(() => {
    const f = menu?.friend;
    if (!f) return [];
    return [
      ...storyContextItems(f, t),
      { id: "message", label: t("Send Message"), icon: MessageSquare, onSelect: () => message(f) },
      { id: "voice", label: t("Voice Call"), icon: Phone, onSelect: () => call(f, "voice") },
      { id: "video", label: t("Video Call"), icon: Video, onSelect: () => call(f, "video") },
      "-",
      {
        id: "copy",
        label: t("dnavm.copyUsername"),
        icon: Copy,
        disabled: !f.username,
        onSelect: async () => {
          const ok = await copyText(`@${f.username}`);
          toast(ok ? t("dnavm.copied") : t("Could not copy to clipboard"), ok ? "success" : "error");
        },
      },
    ];
  }, [menu, t, message, call, toast]);

  const total = safeFriends.length + incoming.length + msgReqs.length + sent.length;
  const nothingFound = searching && total > 0 && !online.length && !offline.length && !incomingShown.length && !msgShown.length && !sentShown.length;
  const requestCount = incomingShown.length + msgShown.length;

  return (
    <div className="dnav-cols">
      <div className="dnav-col">
        {requestCount > 0 ? (
          <section className="dnav-card" aria-labelledby="dnav-req-h" data-testid="dnav-requests">
            <div className="dnav-card-h">
              <h2 id="dnav-req-h" className="dnav-sec">{t("dnavm.requests", { count: requestCount })}</h2>
            </div>
            <div className="dnav-rows">
              {incomingShown.map((req) => (
                <RequestRow key={`p:${req.id}`} kind="friend" person={req} sub={req.username ? t("dnavm.wantsToBeFriends", { user: `@${req.username}` }) : t("dnavm.friendRequest")} onAccept={onAcceptFriend} onDecline={onDeclineFriend} />
              ))}
              {msgShown.map((req) => (
                <RequestRow key={`m:${req.id}`} kind="message" person={req} sub={req.preview || t("Message request")} onAccept={onAcceptMessageRequest} onDecline={onDeclineMessageRequest} />
              ))}
            </div>
          </section>
        ) : null}
        {sentShown.length > 0 ? (
          <section className="dnav-card" aria-labelledby="dnav-sent-h" data-testid="dnav-sent">
            <div className="dnav-card-h">
              <h2 id="dnav-sent-h" className="dnav-sec">{t("dnavm.sent", { count: sentShown.length })}</h2>
            </div>
            <div className="dnav-rows">
              {sentShown.map((req) => (
                <RequestRow key={`s:${req.id}`} kind="sent" person={req} sub={t("Request sent.")} onCancel={onCancelFriendRequest} />
              ))}
            </div>
          </section>
        ) : null}

        {loading && safeFriends.length === 0 && incoming.length === 0 && msgReqs.length === 0 ? (
          <section className="dnav-card">
            <ConversationListSkeleton count={6} label={t("Loading conversations")} />
          </section>
        ) : safeFriends.length === 0 ? (
          <section className="dnav-card dnav-empty" data-testid="dnav-empty">
            <span className="dnav-empty-ic" aria-hidden="true"><UserPlus size={22} /></span>
            <div className="dnav-empty-tx">
              <b>{t("No friends yet")}</b>
              <small>{t("Share your invite link, friends join free and connect with you instantly.")}</small>
            </div>
            <button type="button" className="dnav-btn pri" onClick={() => onAddClick?.("friend")}>
              <UserPlus size={15} aria-hidden />
              {t("Add friend")}
            </button>
          </section>
        ) : (
          <section className="dnav-card dnav-friends" aria-label={t("dnavm.tabFriends")} data-testid="dnav-friends">
            {onlineRows.length > 0 ? (
              <>
                <div className="dnav-card-h">
                  <h2 className="dnav-sec">{t("dnavm.online", { count: online.length })}</h2>
                </div>
                <div className="dnav-rows">
                  {onlineRows.map(({ f, s }) => (
                    <FriendRow key={f.id} friend={f} status={s} sub={friendSubtitle(f, s, t)} onMessage={message} onCall={call} onMenu={openMenu} />
                  ))}
                </div>
              </>
            ) : null}
            {offlineRows.length > 0 ? (
              <>
                <div className={`dnav-card-h${onlineRows.length ? " is-next" : ""}`}>
                  <h2 className="dnav-sec">{t("dnavm.offline", { count: offline.length })}</h2>
                </div>
                <div className="dnav-rows">
                  {offlineRows.map(({ f, s }) => (
                    <FriendRow key={f.id} friend={f} status={s} sub={friendSubtitle(f, s, t)} onMessage={message} onCall={call} onMenu={openMenu} />
                  ))}
                </div>
              </>
            ) : null}
            {nothingFound || (searching && !onlineRows.length && !offlineRows.length) ? (
              <p className="dnav-none">{t("No results")}</p>
            ) : null}
          </section>
        )}
      </div>

      <aside className="dnav-col dnav-side">
        {me?.username ? (
          <section className="dnav-card dnav-invite" aria-label={t("Invite friends")}>
            <InviteCard username={me.username} />
          </section>
        ) : null}
        <section className="dnav-card dnav-quick">
          <div className="dnav-quick-h">
            <span className="dnav-quick-ic" aria-hidden="true"><UserPlus size={18} /></span>
            <div className="dnav-quick-tx">
              <b>{t("dnavm.quickTitle")}</b>
              <small>{t("dnavm.quickBody")}</small>
            </div>
          </div>
          <div className="dnav-quick-act">
            <button type="button" className="dnav-btn gho" onClick={() => onAddClick?.("quickadd")}>
              {t("dnavm.quickSuggestions")}
            </button>
            <button type="button" className="dnav-btn gho" onClick={() => onAddClick?.("friend")}>
              {t("dnavm.quickByName")}
            </button>
          </div>
        </section>
      </aside>

      {menu ? (
        <ContextMenu
          anchor={menu.anchor}
          items={menuItems}
          ariaLabel={resolveDisplayName(menu.friend)}
          className="dnav-menu"
          header={
            <div className="dnav-menu-h">
              <PersonAvatar person={menu.friend} size={28} />
              <span>
                <b>{resolveDisplayName(menu.friend)}</b>
                {menu.friend.username ? <small>@{menu.friend.username}</small> : null}
              </span>
            </div>
          }
          onClose={closeMenu}
        />
      ) : null}
    </div>
  );
}

export default function DeskFriendsPage({
  activeView,
  onViewChange,
  onAddClick,
  activityView = null,
  callsView = null,
  ...friendsProps
}) {
  const t = useT();
  const tab = deskFriendsTab(activeView);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const searchRef = useRef(null);
  const tabRefs = useRef({});
  const badge = deskFriendsBadge(friendsProps);
  const closeFriendsState = useCloseFriends();

  useEffect(() => {
    if (searchOpen) searchRef.current?.focus();
  }, [searchOpen]);

  const closeSearch = () => {
    setSearchOpen(false);
    setQuery("");
  };
  const toggleSearch = () => {
    if (tab !== "friends") {
      onViewChange?.("friends");
      setSearchOpen(true);
      return;
    }
    if (searchOpen) closeSearch();
    else setSearchOpen(true);
  };

  const onTabKey = (e) => {
    const next = deskFriendsTabKey(tab, e.key);
    if (!next) return;
    e.preventDefault();
    onViewChange?.(next);
    tabRefs.current[next]?.focus();
  };

  const closeReady = closeFriendsState.ready;
  return (
    <section className="dnav-page" data-tab={tab} data-testid="dnav-friends-page">
      <header className="dnav-top">
        <span className="dnav-pill">
          <Users size={17} aria-hidden />
          <h1>{t("dnavm.tabFriends")}</h1>
        </span>
        <div className="dnav-seg" role="tablist" aria-label={t("dnavm.tabsLabel")} onKeyDown={onTabKey}>
          {DESK_FRIENDS_TABS.map((id) => {
            const Icon = TAB_ICON[id];
            const on = id === tab;
            return (
              <button
                key={id}
                ref={(el) => { tabRefs.current[id] = el; }}
                type="button"
                role="tab"
                id={`dnav-tab-${id}`}
                aria-selected={on}
                aria-controls="dnav-panel"
                tabIndex={on ? 0 : -1}
                className={`dnav-seg-btn${on ? " is-on" : ""}`}
                onClick={() => onViewChange?.(id)}
              >
                <Icon size={15} aria-hidden />
                <span>{t(TAB_LABEL[id])}</span>
                {id === "friends" && badge > 0 ? <span className="dnav-bdg">{badge > 99 ? "99+" : badge}</span> : null}
              </button>
            );
          })}
        </div>
        <span className="dnav-grow" />
        {searchOpen && tab === "friends" ? (
          <label className="dnav-find">
            <Search size={15} aria-hidden />
            <input
              ref={searchRef}
              type="search"
              value={query}
              placeholder={t("dnavm.searchFriends")}
              aria-label={t("dnavm.searchFriends")}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  closeSearch();
                }
              }}
            />
          </label>
        ) : null}
        {/* Yakın arkadaşlar (draft A screen 3): the list window, once the list is usable. */}
        {closeReady ? <CloseFriendsButton className="dnav-clf" /> : null}
        <button type="button" className="dnav-btn gho" onClick={() => onAddClick?.("friend")} data-testid="dnav-add-friend">
          <UserPlus size={15} aria-hidden />
          {t("Add friend")}
        </button>
        <button
          type="button"
          className={`dnav-ibtn${searchOpen && tab === "friends" ? " is-on" : ""}`}
          onClick={toggleSearch}
          aria-label={t("dnavm.searchFriends")}
          aria-pressed={searchOpen && tab === "friends"}
          title={t("dnavm.searchFriends")}
        >
          <Search size={17} />
        </button>
      </header>
      <div className={`dnav-body is-${tab}`} id="dnav-panel" role="tabpanel" aria-labelledby={`dnav-tab-${tab}`}>
        {tab === "friends" ? (
          <div className="dnav-scroll">
            <FriendsTab {...friendsProps} query={query} onAddClick={onAddClick} />
          </div>
        ) : tab === "activity" ? (
          activityView
        ) : (
          callsView
        )}
      </div>
    </section>
  );
}
