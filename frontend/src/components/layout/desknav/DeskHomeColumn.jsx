/**
 * Home column of the new desktop navigation (owner pick draft A, docs/design/desktop-nav/draft-a.*;
 * "taslak A ve tamamen aynısı"). Top to bottom: "Sohbet bul veya başlat", the nav rows Başla
 * (first-day plan window only) / Arkadaşlar / Mağaza (+ Duyurular only while unread), the
 * MESAJLAR header with +, then ONE list of DMs and groups (lib/deskConversations.js).
 *
 * Rendered by ServerSidebar when deskNav is on (Tauri desktop first; tablets later), so every
 * affordance works by touch too: a row's menu opens on right click, the keyboard menu key and a
 * 450 ms long press; hover only tints (and only where a pointer can hover). Typing and group calls
 * come from lib/deskLive.js, so a typing burst re-renders one row.
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence } from "framer-motion";
import "../../../styles/desk-nav-home.css";
import { useLocale, useT } from "../../../context/LocaleContext";
import { Avatar } from "../../ui/Avatar";
import GroupIcon from "../../groups/GroupIcon";
import { BellOff, ImageIcon, Megaphone, Mic, Paperclip, Phone, Pin, Plus, Rocket, Search, Store, UserPlus, Users, Volume2, X } from "../../ui/Icon.jsx";
import { useOnboarding } from "../../onboarding/OnboardingContext";
import { DmContextMenu, GroupContextMenu, ConfirmDialog, useGroupActions } from "../ServerSidebar.jsx";
import StoryRing from "../../stories/StoryRing.jsx";
import StoryStrip from "../../stories/StoryStrip.jsx";
import DeskBirthdaySection from "../../birthdays/DeskBirthdaySection.jsx";
import { BirthdayAvatarBadge, BirthdayRowPreview } from "../../birthdays/BirthdayBits.jsx";
import { YearBanner } from "../../yearRecap/YearEntry.jsx";
import { DeskInviteMini, DeskInviteRow } from "../../invites/ladder/DeskInviteNav.jsx";
import { DailyWheelNavRow } from "../../store/wheel/DailyWheelEntries.jsx";
import ReportUserModal from "../../social/ReportUserModal";
import { StreakFlame } from "../../streaks/StreakIcons.jsx";
import useConversationDraft from "../../../hooks/useConversationDraft";
import useNotifyLevel from "../../../hooks/useNotifyLevel";
import { useDmStreak } from "../../../lib/dmStreakStore";
import { rowBadge } from "../../../lib/dmStreakModel";
import { draftPreview } from "../../../lib/messageDrafts";
import { displayText } from "../../../lib/profanity";
import { useGamesVersion } from "../../chat/games/useChatGame";
import { localizeListPreview } from "../../../lib/listPreview";
import { resolveDisplayName } from "../../../lib/userProfile";
import { getPresenceStatus } from "../../../lib/presence";
import { confirmToggleBlock } from "../../../lib/blockedUsers";
import { requestChatPrefetch } from "../../../lib/chatPrefetch";
import { touchLongPressHandlers } from "../../../lib/touchLongPress.js";
import { hapticImpactMedium } from "../../../lib/fluid/haptics";
import { isContextMenuKey } from "../../../lib/menuKeys";
import { contextMenuAnchor } from "../../../lib/contextMenuPlacement";
import { upper } from "../../../i18n/format";
import {
  DESK_FIRST_ROWS,
  DESK_ROW_STEP,
  callCount,
  conversationName,
  convKey,
  deskSearch,
  groupInitialsOf,
  mergeConversations,
  previewParts,
  visibleLimit,
} from "../../../lib/deskConversations.js";
import { attachDeskLive, useDeskGroupCall, useDeskTyping } from "../../../lib/deskLive.js";
import AnniversaryRowChip from "../../anniversary/AnniversaryRowChip.jsx";
import { useHandoffAway } from "../../../lib/callHandoffStore";
import { HandoffRowLine } from "../../calls/handoff/HandoffAwayStrip.jsx";

const SHOP_SEEN_KEY = "descall:dnav:shop-seen";

/** List preview tokens of the app (App.jsx / listPreview.js), looked up through the catalog. */
const PREVIEW_TOKEN = {
  photo: "\u{1F4F7} Photo",
  voice: "\u{1F3A4} Voice message",
  file: "\u{1F4CE} Attachment",
  call: "\u{1F4DE} Call",
};

function readShopSeen() {
  try {
    return localStorage.getItem(SHOP_SEEN_KEY) === "1";
  } catch {
    return true;
  }
}

function badgeText(n) {
  const c = Math.max(0, Number(n) || 0);
  return c > 99 ? "99+" : String(c);
}

/* ---------------------------------------------------------------- rows -- */

function StatusDot({ status }) {
  const s = status === "online" || status === "idle" || status === "dnd" ? status : "offline";
  return <i className={`dnav-st is-${s}`} aria-hidden="true" />;
}

function Flame({ peerId }) {
  const t = useT();
  const view = useDmStreak(peerId);
  const badge = view ? rowBadge(view, Date.now()) : null;
  if (!badge || badge.broken || !badge.count) return null;
  const label = badge.risk ? t("dmsx.cap.riskAria", { n: badge.count }) : t("dmsx.cap.aria", { n: badge.count });
  return (
    <span className={`dnav-flame${badge.risk ? " is-risk" : ""}`} role="img" aria-label={label} title={label}>
      <StreakFlame tier={badge.tier} size={13} />
      {badge.count}
    </span>
  );
}

function Dots() {
  return (
    <span className="dnav-typing" aria-hidden="true">
      <i />
      <i />
      <i />
    </span>
  );
}

/** Second line: call > typing > draft > last message (media kinds with an icon). */
function RowPreview({ kind, item, draftKey, typingKey, inCall, typingNames }) {
  useGamesVersion();
  const t = useT();
  const draft = useConversationDraft(draftKey);
  const typers = useDeskTyping(typingKey);
  // Aramayı devret: this DM's call runs on another device of mine ("iPhone'da aramada · 12:31").
  const away = useHandoffAway(kind === "dm" ? item.id : "\u0000");
  if (away) {
    return (
      <span className="dnav-pv">
        <HandoffRowLine peerId={item.id} />
      </span>
    );
  }
  if (inCall) {
    return (
      <span className="dnav-pv">
        <span className="dnav-incall">
          <Volume2 size={13} aria-hidden="true" />
          {t("dnav.inCall", { n: inCall })}
        </span>
      </span>
    );
  }
  if (typers.size) {
    let text = t("dnav.typing");
    if (kind === "group") {
      const names = typingNames(typers);
      text = names.length === 1 ? t("dnav.typingOne", { name: names[0] }) : t("dnav.typingMany", { n: typers.size });
    }
    return (
      <span className="dnav-pv">
        <Dots />
        <span className="dnav-typing-t">{text}</span>
      </span>
    );
  }
  if (draft) {
    return (
      <span className="dnav-pv">
        <span className="dnav-draft">{t("msg4.draft.label")}</span> {displayText(draftPreview(draft))}
      </span>
    );
  }
  // The app keeps list previews as tokens or their translation; both are recognised, the row
  // then shows its own plain label next to an icon (never the token's emoji).
  const labels = {
    photo: t(PREVIEW_TOKEN.photo),
    voice: t(PREVIEW_TOKEN.voice),
    file: t(PREVIEW_TOKEN.file),
    call: t(PREVIEW_TOKEN.call),
  };
  const raw = item.lastMessage;
  if (!raw) {
    if (kind === "group" && item.removed) return <span className="dnav-pv">{t("gk.previewRemovedMe")}</span>;
    return <span className="dnav-pv">{t("No messages yet")}</span>;
  }
  const p = previewParts(raw, { group: kind === "group", labels });
  if (p.kind === "text") {
    const body = displayText(localizeListPreview(p.body, t));
    return <span className="dnav-pv">{p.sender ? `${p.sender}: ${body}` : body}</span>;
  }
  if (p.kind === "empty") return <span className="dnav-pv">{t("No messages yet")}</span>;
  const Icon = p.kind === "photo" ? ImageIcon : p.kind === "voice" ? Mic : p.kind === "call" ? Phone : Paperclip;
  const label = t(`dnav.kind.${p.kind}`);
  return (
    <span className="dnav-pv">
      {p.sender ? `${p.sender}: ` : null}
      <Icon size={13} className="dnav-pv-ic" aria-hidden="true" />{" "}
      {p.duration ? `${label} · ${p.duration}` : label}
    </span>
  );
}

const ConvRow = memo(function ConvRow({ row, active, status, unread, callPeople, callMembers, api, menuOpen, locale }) {
  const t = useT();
  const { kind, item } = row;
  const isGroup = kind === "group";
  const silenced = useNotifyLevel(isGroup ? "group" : "dm", item.id) === "none";
  const muted = Boolean(item.muted || silenced);
  const name = isGroup ? String(item.name || "") : resolveDisplayName(item);
  const socketCall = useDeskGroupCall(isGroup ? item.id : null);
  const inCall = isGroup ? Math.max(socketCall, callPeople || 0) : callPeople || 0;
  const cc = inCall ? callCount(inCall, isGroup ? callMembers : 2) : null;
  const typingNames = useCallback(
    (ids) => {
      const members = Array.isArray(item.members) ? item.members : [];
      return [...ids].map((id) => {
        const m = members.find((x) => String(x?.id) === String(id));
        return m ? resolveDisplayName(m) : "";
      }).filter(Boolean);
    },
    [item.members]
  );
  const cls = [
    "dnav-row",
    // Muted rows keep "has-unread" (Alt+Shift+arrows, like the old column) but not the bold look.
    unread > 0 ? (muted ? "has-unread" : "is-un has-unread") : "",
    muted ? "is-mut" : "",
    inCall ? "is-call" : "",
    active ? "is-act active" : "",
    menuOpen ? "is-menu" : "",
  ].filter(Boolean).join(" ");
  const label = [
    name,
    isGroup ? t("dnav.group") : null,
    item.pinned ? t("dnav.pinned") : null,
    muted ? t("dnav.muted") : null,
    unread > 0 ? t("dnav.unreadAria", { n: unread }) : null,
  ].filter(Boolean).join(", ");
  return (
    <button
      type="button"
      className={cls}
      data-conv-key={row.key}
      data-kind={kind}
      aria-current={active ? "page" : undefined}
      aria-label={label}
      onClick={() => api.current.open(row)}
      onMouseEnter={() => api.current.prefetch(row)}
      onContextMenu={(e) => api.current.contextMenu(row, e)}
      onKeyDown={(e) => api.current.keyMenu(row, e)}
      {...touchLongPressHandlers((p) => api.current.longPress(row, p))}
    >
      {isGroup ? (
        <span className="dnav-gav">
          <GroupIcon group={item} size={32} radius={10} initials={groupInitialsOf(item.name, (s) => upper(s, locale))} />
          <i className="dnav-gtab" aria-hidden="true">
            <Users size={11} weight="bold" />
          </i>
        </span>
      ) : (
        <span className="dnav-av">
          <StoryRing userId={item.id} size={32}>
            <Avatar key={item.id} name={name} size={32} user={item} />
          </StoryRing>
          <StatusDot status={status} />
          <BirthdayAvatarBadge userId={item.id} />
        </span>
      )}
      <span className="dnav-tx">
        <span className="dnav-nm">
          <span className="dnav-nm-t">{name}</span>
          {!isGroup ? <AnniversaryRowChip userId={item.id} /> : null}
          {item.pinned ? <Pin size={12} className="dnav-flag" data-flag="pin" aria-hidden="true" /> : null}
          {muted ? <BellOff size={12} className="dnav-flag" data-flag="mute" aria-hidden="true" /> : null}
        </span>
        <BirthdayRowPreview userId={!isGroup && !inCall ? item.id : null} className="dnav-pv">
          <RowPreview
            kind={kind}
            item={item}
            draftKey={active ? null : `${kind}:${item.id}`}
            typingKey={isGroup ? `group:${item.id}` : `dm:${item.id}`}
            inCall={inCall}
            typingNames={typingNames}
          />
        </BirthdayRowPreview>
      </span>
      <span className="dnav-meta">
        {cc ? <span className="dnav-cn" role={cc.m ? "img" : undefined} aria-label={cc.m ? t("dnav.callCountAria", { n: cc.n, m: cc.m }) : undefined}>{cc.m ? `${cc.n}/${cc.m}` : cc.n}</span> : null}
        {!isGroup ? <Flame peerId={item.id} /> : null}
        {unread > 0 ? <span className={`dnav-bdg${muted ? " is-muted" : ""}`} aria-hidden="true">{badgeText(unread)}</span> : null}
      </span>
    </button>
  );
}, sameRowProps);

// The lists are rebuilt (new objects) whenever any chat's preview or unread count changes:
// compare a row's data by its fields, not by identity.
function shallowSame(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  const ka = Object.keys(a);
  if (ka.length !== Object.keys(b).length) return false;
  for (const k of ka) if (a[k] !== b[k]) return false;
  return true;
}
function sameRowProps(prev, next) {
  for (const k in next) {
    if (k === "row") {
      if (prev.row.key !== next.row.key || !shallowSame(prev.row.item, next.row.item)) return false;
    } else if (prev[k] !== next[k]) return false;
  }
  return true;
}

function SkeletonRows({ count = 8 }) {
  const t = useT();
  return (
    <div className="dnav-skel" role="status" aria-label={t("dnav.loading")}>
      {Array.from({ length: count }, (_, i) => (
        <div className="dnav-skel-row" key={i} aria-hidden="true">
          <span className="dnav-skel-av" />
          <span className="dnav-skel-tx">
            <span style={{ width: `${48 + ((i * 17) % 36)}%` }} />
            <span style={{ width: `${62 + ((i * 11) % 30)}%` }} />
          </span>
        </div>
      ))}
    </div>
  );
}

/* -------------------------------------------------------------- column -- */

export default function DeskHomeColumn({
  deskHome,
  dms,
  groups,
  friends,
  onlineUsers,
  socket,
  me,
  activeDmUser,
  activeGroup,
  onDmSelect,
  onGroupSelect,
  onFriendSelect,
  onDmPrefAction,
  onGroupLeft,
  onGroupRenamed,
  onGroupMemberAdded,
  onGroupAvatarChanged,
  friendsLoaded = true,
  groupsLoaded = true,
  onNew,
  onAddFriend,
  announcementUnread = 0,
  onOpenAnnouncements,
}) {
  const t = useT();
  const { locale } = useLocale();
  const onboarding = useOnboarding();
  const [query, setQuery] = useState("");
  const [shopSeen, setShopSeen] = useState(readShopSeen);
  const [limit, setLimit] = useState(DESK_FIRST_ROWS);
  const [menu, setMenu] = useState(null); // { key, point, keyboard }
  const [confirmClose, setConfirmClose] = useState(null);
  const [reportTarget, setReportTarget] = useState(null);
  const [actionError, setActionError] = useState("");
  const inputRef = useRef(null);
  const resultsRef = useRef(null);
  const rowsRef = useRef(null);
  const rowEls = useRef(new Map());

  useEffect(() => {
    attachDeskLive(socket, me?.id);
  }, [socket, me?.id]);

  const rows = useMemo(() => mergeConversations(dms, groups), [dms, groups]);
  const activeKey = activeDmUser?.id != null ? convKey("dm", activeDmUser.id) : activeGroup?.id != null ? convKey("group", activeGroup.id) : "";
  const activeIndex = useMemo(() => (activeKey ? rows.findIndex((r) => r.key === activeKey) : -1), [rows, activeKey]);
  const shown = visibleLimit(rows.length, limit, activeIndex);
  const shownRows = shown >= rows.length ? rows : rows.slice(0, shown);
  const results = useMemo(
    () => deskSearch({ conversations: rows, friends, servers: deskHome?.servers, query }),
    [rows, friends, deskHome?.servers, query]
  );
  const searching = query.trim().length > 0;

  const groupActions = useGroupActions({ friends, onGroupLeft, onGroupRenamed, onGroupAvatarChanged, onMemberAdded: onGroupMemberAdded });

  const flashError = useCallback((msg) => {
    setActionError(msg);
    setTimeout(() => setActionError(""), 4000);
  }, []);

  const closeMenu = useCallback(() => setMenu(null), []);

  const runDmAction = async (dm, action) => {
    setMenu(null);
    if (action === "close") return setConfirmClose(dm);
    if (action === "report") return setReportTarget({ id: dm.id, username: dm.username });
    if (action === "block") {
      try {
        await confirmToggleBlock({ userId: dm.id, username: dm.username, displayName: dm.displayName || dm.display_name, t });
      } catch (err) {
        flashError(err?.message || t("Something went wrong."));
      }
      return undefined;
    }
    try {
      await onDmPrefAction?.(dm, action);
    } catch (err) {
      flashError(err?.message || t("Could not update this chat."));
    }
    return undefined;
  };

  const runGroupAction = (group, action) => {
    setMenu(null);
    groupActions.run(group, action);
  };

  const open = useCallback(
    (row) => {
      if (row.kind === "group") onGroupSelect?.(row.item);
      else onDmSelect?.(row.item);
    },
    [onDmSelect, onGroupSelect]
  );

  // Rows are memoized; they call back through this always-current ref.
  const api = useRef(null);
  api.current = {
    open,
    prefetch: (row) => requestChatPrefetch(row.kind, row.id),
    contextMenu: (row, e) => {
      e.preventDefault();
      e.stopPropagation();
      // A keyboard menu key also fires contextmenu right after: keep the keyboard placement.
      if (menu?.key === row.key && menu.keyboard && Date.now() - (menu.at || 0) < 400) return;
      setMenu({ key: row.key, point: { id: row.id, x: e.clientX, y: e.clientY }, keyboard: false, at: Date.now() });
    },
    keyMenu: (row, e) => {
      if (!isContextMenuKey(e)) return;
      e.preventDefault();
      e.stopPropagation();
      setMenu({ key: row.key, point: { id: row.id, ...contextMenuAnchor(e, e.currentTarget) }, keyboard: true, at: Date.now() });
    },
    longPress: (row, p) => {
      hapticImpactMedium();
      setMenu({ key: row.key, point: { id: row.id, x: p.clientX, y: p.clientY }, keyboard: false, at: Date.now() });
    },
  };

  // Long lists: the first rows paint at once, more as the list scrolls near its end.
  const onRowsScroll = (e) => {
    const el = e.currentTarget;
    if (shown >= rows.length) return;
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 240) setLimit((l) => Math.min(rows.length, Math.max(l, shown) + DESK_ROW_STEP));
  };

  // The open row stays in view (Alt+Up / Alt+Down walk this list through ChatSheetsHost).
  useEffect(() => {
    if (!activeKey || searching) return;
    const el = rowsRef.current?.querySelector(`[data-conv-key="${CSS.escape(activeKey)}"]`);
    el?.scrollIntoView?.({ block: "nearest" });
    // Keyboard walk: when the focus was on another row of this list, it follows the open row,
    // so the focus ring and the open chat never point at two different rows.
    const focused = typeof document !== "undefined" ? document.activeElement : null;
    if (el && focused && focused !== el && rowsRef.current?.contains(focused) && focused.matches?.(".dnav-row")) {
      el.focus({ preventScroll: true });
    }
  }, [activeKey, searching]);

  const clearSearch = () => setQuery("");
  const openResult = (r) => {
    if (!r) return;
    if (r.type === "conv") open(r.row);
    else if (r.type === "friend") (onFriendSelect || onDmSelect)?.(r.friend);
    else if (r.type === "server") deskHome?.onSelectServer?.(r.server);
    setQuery("");
    inputRef.current?.blur();
  };
  const focusResult = (i) => {
    const els = resultsRef.current?.querySelectorAll("[data-result]");
    if (!els || !els.length) return;
    els[Math.max(0, Math.min(els.length - 1, i))].focus();
  };
  const onFindKey = (e) => {
    if (e.key === "Escape") {
      if (query) {
        e.preventDefault();
        e.stopPropagation();
        clearSearch();
      } else {
        inputRef.current?.blur();
      }
    } else if (e.key === "Enter") {
      if (results.length) {
        e.preventDefault();
        openResult(results[0]);
      }
    } else if (e.key === "ArrowDown") {
      if (results.length) {
        e.preventDefault();
        focusResult(0);
      }
    }
  };
  const onResultKey = (e, i) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      focusResult(i + 1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      if (i === 0) inputRef.current?.focus();
      else focusResult(i - 1);
    } else if (e.key === "Escape") {
      e.preventDefault();
      clearSearch();
      inputRef.current?.focus();
    }
  };

  // Presence, unread and calls per row.
  const statusOf = (id) => getPresenceStatus(onlineUsers, id);
  const dmCallPeer = deskHome?.dmCallPeerId ? String(deskHome.dmCallPeerId) : "";
  const myGroupCall = deskHome?.myGroupCall || null;
  const bannerGroupCall = deskHome?.bannerGroupCall || null;

  // Başla: only inside the first-day plan's window; hidden by the user = the row brings it back.
  const o = onboarding;
  const showStart = Boolean(o?.inWindow && (o.active || o.hidden));
  const earned = Number(o?.data?.checklist?.earned) || 0;
  const onStart = () => {
    if (o && !o.active && o.hidden) void o.setHidden?.(false);
    deskHome?.onStart?.();
  };
  const onShop = () => {
    if (!shopSeen) {
      try {
        localStorage.setItem(SHOP_SEEN_KEY, "1");
      } catch {
        /* storage blocked: the chip stays this session */
      }
      setShopSeen(true);
    }
    deskHome?.onOpenShop?.();
  };
  const friendsBadge = Number(deskHome?.friendsBadge) || 0;
  const row = deskHome?.row || "";

  const menuRow = menu ? rows.find((r) => r.key === menu.key) : null;
  const menuKey = menuRow ? menuRow.key : "";
  // One anchor object per open menu (the menu re-measures when it changes).
  const menuAnchor = useMemo(
    () => ({ current: menuKey ? rowsRef.current?.querySelector(`[data-conv-key="${CSS.escape(menuKey)}"]`) || null : null }),
    [menuKey]
  );
  const loading = rows.length === 0 && (!friendsLoaded || !groupsLoaded);

  return (
    <div className="dnav" data-testid="dnav-home-col">
      <label className="dnav-find">
        <Search size={16} className="dnav-find-ic" aria-hidden="true" />
        <input
          ref={inputRef}
          type="search"
          className="dnav-find-in"
          data-shortcut="desk-search"
          placeholder={t("dnav.search.placeholder")}
          aria-label={t("dnav.search.placeholder")}
          aria-controls={searching ? "dnav-results" : undefined}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={onFindKey}
          autoComplete="off"
          spellCheck={false}
          enterKeyHint="go"
        />
        {query ? (
          <button type="button" className="dnav-find-x" aria-label={t("dnav.search.clear")} onClick={() => { clearSearch(); inputRef.current?.focus(); }}>
            <X size={14} aria-hidden="true" />
          </button>
        ) : null}
      </label>

      {searching ? (
        <div className="dnav-results" id="dnav-results" ref={resultsRef} role="listbox" aria-label={t("dnav.search.results")}>
          {results.length === 0 ? (
            <p className="dnav-empty-line">{t("dnav.search.empty")}</p>
          ) : (
            results.map((r, i) => {
              const head =
                i === 0 || results[i - 1].type !== r.type ? (
                  <div className="dnav-lsec is-results" key={`h-${r.type}`}>
                    <span className="dnav-sec">{t(r.type === "conv" ? "dnav.search.chats" : r.type === "friend" ? "dnav.search.friends" : "dnav.search.servers")}</span>
                  </div>
                ) : null;
              let body;
              if (r.type === "conv") {
                const isGroup = r.row.kind === "group";
                const it = r.row.item;
                body = (
                  <>
                    {isGroup ? (
                      <span className="dnav-gav">
                        <GroupIcon group={it} size={32} radius={10} initials={groupInitialsOf(it.name, (s) => upper(s, locale))} />
                        <i className="dnav-gtab" aria-hidden="true"><Users size={11} weight="bold" /></i>
                      </span>
                    ) : (
                      <span className="dnav-av">
                        <Avatar name={resolveDisplayName(it)} size={32} user={it} />
                        <StatusDot status={statusOf(it.id)} />
                      </span>
                    )}
                    <span className="dnav-tx">
                      <span className="dnav-nm"><span className="dnav-nm-t">{conversationName(r.row)}</span></span>
                      <span className="dnav-pv">{isGroup ? t("dnav.group") : it.username ? `@${it.username}` : ""}</span>
                    </span>
                  </>
                );
              } else if (r.type === "friend") {
                const f = r.friend;
                body = (
                  <>
                    <span className="dnav-av">
                      <Avatar name={resolveDisplayName(f)} size={32} user={f} />
                      <StatusDot status={statusOf(f.id)} />
                    </span>
                    <span className="dnav-tx">
                      <span className="dnav-nm"><span className="dnav-nm-t">{resolveDisplayName(f)}</span></span>
                      <span className="dnav-pv">{t("dnav.search.startChat")}</span>
                    </span>
                  </>
                );
              } else {
                const s = r.server;
                const sname = s.nameLocalized || s.name || "";
                body = (
                  <>
                    <span className="dnav-srv" aria-hidden="true">
                      {s.icon_url || s.iconUrl ? <img src={s.icon_url || s.iconUrl} alt="" draggable={false} /> : upper(String(sname).slice(0, 2), locale)}
                    </span>
                    <span className="dnav-tx">
                      <span className="dnav-nm"><span className="dnav-nm-t">{sname}</span></span>
                      <span className="dnav-pv">{t("dnav.search.server")}</span>
                    </span>
                  </>
                );
              }
              return [
                head,
                <button
                  type="button"
                  key={r.key}
                  className={`dnav-row is-result${i === 0 ? " is-first" : ""}`}
                  role="option"
                  aria-selected={false}
                  data-result={r.type}
                  onClick={() => openResult(r)}
                  onKeyDown={(e) => onResultKey(e, i)}
                >
                  {body}
                </button>,
              ];
            })
          )}
        </div>
      ) : (
        <>
          <nav className="dnav-nav" aria-label={t("dnav.aria.nav")}>
            {showStart ? (
              <button
                type="button"
                className={`dnav-nv${row === "start" && o.active ? " is-act" : ""}`}
                aria-current={row === "start" && o.active ? "page" : undefined}
                onClick={onStart}
                data-testid="dnav-start"
              >
                <Rocket size={20} aria-hidden="true" />
                <span className="dnav-lb">{t("dnav.nav.start")}</span>
                <span className="dnav-coinv" role="img" aria-label={t("dnav.coinAria", { n: earned })}>
                  <span className="dnav-coin" aria-hidden="true" />
                  {earned}
                </span>
              </button>
            ) : null}
            <button
              type="button"
              className={`dnav-nv${row === "friends" ? " is-act" : ""}`}
              aria-current={row === "friends" ? "page" : undefined}
              onClick={() => deskHome?.onFriends?.()}
              data-testid="dnav-friends"
            >
              <Users size={20} aria-hidden="true" />
              <span className="dnav-lb">{t("dnav.nav.friends")}</span>
              {friendsBadge > 0 ? <span className="dnav-bdg" role="img" aria-label={t("dnav.unreadAria", { n: friendsBadge })}>{badgeText(friendsBadge)}</span> : null}
            </button>
            <button
              type="button"
              className={`dnav-nv${row === "store" ? " is-act" : ""}`}
              aria-current={row === "store" ? "page" : undefined}
              onClick={onShop}
              data-testid="dnav-shop"
            >
              <Store size={20} aria-hidden="true" />
              <span className="dnav-lb">{t("dnav.nav.shop")}</span>
              {!shopSeen ? <span className="dnav-new">{t("dnav.nav.new")}</span> : null}
            </button>
            <DailyWheelNavRow />
            <DeskInviteRow active={row === "invite"} onOpen={() => deskHome?.onOpenInvite?.()} />
            {announcementUnread > 0 ? (
              <button type="button" className="dnav-nv" onClick={() => onOpenAnnouncements?.()} data-testid="dnav-announcements">
                <Megaphone size={20} aria-hidden="true" />
                <span className="dnav-lb">{t("dnav.nav.announcements")}</span>
                <span className="dnav-bdg" role="img" aria-label={t("dnav.unreadAria", { n: announcementUnread })}>{badgeText(announcementUnread)}</span>
              </button>
            ) : null}
          </nav>

          <YearBanner variant="desk" />
          <StoryStrip variant="desk" me={me} />

          <DeskBirthdaySection />

          <div className="dnav-lsec">
            <span className="dnav-sec" id="dnav-sec-messages">{t("dnav.sec.messages")}</span>
            <button type="button" className="dnav-ibtn" onClick={() => onNew?.()} aria-label={t("dnav.sec.new")} title={t("dnav.sec.new")} data-testid="dnav-new">
              <Plus size={16} aria-hidden="true" />
            </button>
          </div>

          {actionError ? <div className="dnav-err" role="alert">{actionError}</div> : null}

          <div className="dnav-rows" ref={rowsRef} onScroll={onRowsScroll} role="group" aria-labelledby="dnav-sec-messages">
            {loading ? (
              <SkeletonRows />
            ) : rows.length === 0 ? (
              <div className="dnav-empty">
                <p className="dnav-empty-line">{t("dnav.empty.title")}</p>
                <button type="button" className="dnav-empty-btn" onClick={() => onAddFriend?.()}>
                  <UserPlus size={16} aria-hidden="true" />
                  {t("dnav.empty.add")}
                </button>
              </div>
            ) : (
              shownRows.map((r) => {
                const it = r.item;
                const unread = Number(it.unreadCount) || 0;
                const isGroup = r.kind === "group";
                let callPeople = 0;
                if (!isGroup && dmCallPeer && String(it.id) === dmCallPeer) callPeople = 2;
                if (isGroup && bannerGroupCall && String(bannerGroupCall.groupId) === String(it.id)) callPeople = Number(bannerGroupCall.count) || 0;
                if (isGroup && myGroupCall && String(myGroupCall.groupId) === String(it.id)) callPeople = Number(myGroupCall.count) || 0;
                return (
                  <ConvRow
                    key={r.key}
                    row={r}
                    active={r.key === activeKey}
                    status={isGroup ? null : statusOf(it.id)}
                    unread={unread}
                    callPeople={callPeople}
                    callMembers={isGroup ? Number(it.memberCount) || (Array.isArray(it.members) ? it.members.length : 0) : 2}
                    api={api}
                    menuOpen={menu?.key === r.key}
                    locale={locale}
                  />
                );
              })
            )}
          </div>

          <DeskInviteMini onOpen={() => deskHome?.onOpenInvite?.()} />
        </>
      )}

      <AnimatePresence>
        {menuRow && menuRow.kind === "dm" ? (
          <DmContextMenu
            key={menuRow.key}
            dm={menuRow.item}
            unread={Number(menuRow.item.unreadCount) || 0}
            onClose={closeMenu}
            onAction={(action) => runDmAction(menuRow.item, action)}
            anchorRef={menuAnchor}
            anchorPoint={menu.point}
            fromKeyboard={Boolean(menu.keyboard)}
          />
        ) : null}
        {menuRow && menuRow.kind === "group" ? (
          <GroupContextMenu
            key={menuRow.key}
            group={menuRow.item}
            onClose={closeMenu}
            onLeave={() => runGroupAction(menuRow.item, "leave")}
            onRename={() => runGroupAction(menuRow.item, "rename")}
            onChangePhoto={() => runGroupAction(menuRow.item, "photo")}
            onRemovePhoto={() => runGroupAction(menuRow.item, "remove-photo")}
            onAddMember={() => runGroupAction(menuRow.item, "add")}
            onInvite={() => runGroupAction(menuRow.item, "invite")}
            onToggleUnread={() => runGroupAction(menuRow.item, "unread")}
            anchorRef={menuAnchor}
            anchorPoint={menu.point}
            fromKeyboard={Boolean(menu.keyboard)}
          />
        ) : null}
      </AnimatePresence>

      {groupActions.element}
      <ReportUserModal
        open={Boolean(reportTarget)}
        onClose={() => setReportTarget(null)}
        targetId={reportTarget?.id}
        targetUsername={reportTarget?.username}
        contextType="dm"
      />
      <AnimatePresence>
        {confirmClose ? (
          <ConfirmDialog
            title={t("Close this chat?")}
            message={t("This chat leaves your list. Messages stay, it comes back if they write you.")}
            confirmLabel={t("Close chat")}
            danger
            onConfirm={async () => {
              const dm = confirmClose;
              setConfirmClose(null);
              try {
                await onDmPrefAction?.(dm, "close");
              } catch (err) {
                flashError(err?.message || t("Could not update this chat."));
              }
            }}
            onCancel={() => setConfirmClose(null)}
          />
        ) : null}
      </AnimatePresence>
    </div>
  );
}
