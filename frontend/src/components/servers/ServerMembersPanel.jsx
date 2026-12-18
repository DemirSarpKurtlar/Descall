import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { promptAction } from "../../lib/glassConfirm";
import { copyText } from "../../lib/copyText";
import { runOptimistic, removeMemberOptimistic, patchMemberOptimistic } from "../../lib/optimisticMembers";
import { hapticError, hapticSuccess } from "../../lib/fluid/haptics";
import { createPortal } from "react-dom";
import { Crown, MoreHorizontal, MessageSquare, User, Users, Copy, Shield, UserX, Ban, Search, X, Pencil, Timer, CircleSlash, Flag, Check, ChevronDown } from "../ui/Icon.jsx";
import EmptyState from "../ui/EmptyState";
import { Avatar } from "../ui/Avatar";
import StatusBadge from "../ui/StatusBadge";
import AdminBadge from "../social/AdminBadge";
import PremiumBadge from "../../premium/PremiumBadge.jsx";
import { BoostMark, useBoosterIds } from "../../plus2/PlusBits.jsx";
import { CountryBadge } from "../shop/CountryFlag";
import { getPresenceStatus, STATUS_META, isVisiblyOnline } from "../../lib/presence";
import { resolveDisplayName } from "../../lib/userProfile";
import { useT } from "../../context/LocaleContext";
import { foldTr } from "../../lib/friendFilter.js";
import { useToast } from "../../context/ToastContext";
import {
  getServerMembers,
  peekServerMembers,
  getServerRoles,
  assignMemberRole,
  removeMemberRole,
  kickServerMember,
  banServerMember,
  updateMemberNickname,
  timeoutServerMember,
  removeServerMemberTimeout,
} from "../../api/servers";
import { serverHasPermission, serverPermissionsLoaded, isAssignableServerRole, canActOnServerMember } from "../../lib/serverPermissions";
import { ConversationListSkeleton } from "../ui/Skeleton";
import { useListMotion } from "../../hooks/useListMotion";
import ReportUserModal from "../social/ReportUserModal";
import { confirmToggleBlock, useBlockedUserIds } from "../../lib/blockedUsers";
import { userTextLang } from "../../lib/userTextLang";
import useEscapeClose from "../../hooks/useEscapeClose";
import useContextMenuPlacement from "../../hooks/useContextMenuPlacement";
import { contextMenuAnchor } from "../../lib/contextMenuPlacement";
import { getLocale } from "../../i18n/runtime.js";
import { formatNumber } from "../../i18n/format.js";
import { noteServerMembers } from "../../lib/serverMemberDirectory.js";
import StoryRing from "../stories/StoryRing.jsx";
import StoryMenuItems from "../stories/StoryMenuItems.jsx";

function colorToHex(color) {
  const n = Math.max(0, Math.min(0xffffff, Number(color) || 0));
  if (!n) return null;
  return `#${n.toString(16).padStart(6, "0")}`;
}

function topRoleColor(member, roles) {
  const ids = new Set((member.roleIds || []).map(String));
  const colored = (roles || [])
    .filter((r) => !r.isEveryone && ids.has(String(r.id)) && Number(r.color) > 0)
    .sort((a, b) => (b.position || 0) - (a.position || 0));
  return colored[0] ? colorToHex(colored[0].color) : null;
}

/**
 * Discord-like server member list with search + context menu.
 */
export default function ServerMembersPanel({
  server,
  me,
  friends = [],
  onlineUsers,
  onClose,
  onOpenProfile,
  onStartDm,
}) {
  const t = useT();
  const { toast } = useToast();
  const blockedIds = useBlockedUserIds();
  const [reportTarget, setReportTarget] = useState(null); // { id, username }
  const [members, setMembers] = useState([]);
  const [roles, setRoles] = useState(() => server?.roles || []);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [query, setQuery] = useState("");
  const [menu, setMenu] = useState(null); // { member, anchor: {x, y, rect} }
  const [roleSubmenu, setRoleSubmenu] = useState(false);
  const [timeoutSubmenu, setTimeoutSubmenu] = useState(false);
  const [nickTarget, setNickTarget] = useState(null);
  const [nickDraft, setNickDraft] = useState("");
  const [busy, setBusy] = useState(false);
  useEscapeClose(() => setNickTarget(null), { enabled: Boolean(nickTarget) && !busy });
  const menuRef = useRef(null);

  const permissionsReady = serverPermissionsLoaded(server) || Boolean(server?.isOwner);
  const canManageRoles = permissionsReady && serverHasPermission(server, "MANAGE_ROLES");
  const canKick = permissionsReady && serverHasPermission(server, "KICK_MEMBERS");
  const canBan = permissionsReady && serverHasPermission(server, "BAN_MEMBERS");
  const canTimeout = permissionsReady && serverHasPermission(server, "MODERATE_MEMBERS");
  const canChangeOwnNick = permissionsReady && serverHasPermission(server, "CHANGE_NICKNAME");
  const canManageNicknames = permissionsReady && serverHasPermission(server, "MANAGE_NICKNAMES");
  const assignableRoles = useMemo(
    () => roles.filter((r) => isAssignableServerRole(server, r)),
    [roles, server]
  );
  const friendIds = useMemo(
    () => new Set((friends || []).map((f) => String(f.id))),
    [friends]
  );

  const load = async () => {
    if (!server?.id) return;
    // Perf (toplu/performans): paint the list this session already has at once (no
    // skeleton), then refresh it from the server in the background.
    const kept = peekServerMembers(server.id);
    if (kept?.members) {
      setMembers(kept.members);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setLoadFailed(false);
    try {
      const [membersData, rolesData] = await Promise.all([
        getServerMembers(server.id),
        Array.isArray(server?.roles) && server.roles.length
          ? Promise.resolve({ roles: server.roles })
          : getServerRoles(server.id).catch(() => ({ roles: server?.roles || [] })),
      ]);
      setMembers(membersData?.members || []);
      // Typing strip photos / server nicknames (lib/serverMemberDirectory.js).
      noteServerMembers(server.id, membersData?.members || []);
      setRoles(rolesData?.roles || server?.roles || []);
    } catch {
      // A failed refresh keeps the list already on screen.
      if (!kept?.members) setLoadFailed(true);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setRoles(server?.roles || []);
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [server?.id]);

  useEffect(() => {
    if (!server?.id) return undefined;
    const onRemoved = (e) => {
      const { serverId, userId } = e?.detail || {};
      if (!serverId || !userId) return;
      if (String(serverId) !== String(server.id)) return;
      setMembers((prev) => prev.filter((m) => String(m.userId) !== String(userId)));
      setMenu((prev) =>
        prev && String(prev.member?.userId) === String(userId) ? null : prev
      );
    };
    const onJoined = (e) => {
      const { serverId, member } = e?.detail || {};
      if (!serverId || !member?.userId) return;
      if (String(serverId) !== String(server.id)) return;
      setMembers((prev) => {
        if (prev.some((m) => String(m.userId) === String(member.userId))) return prev;
        return [...prev, member];
      });
    };
    const onUpdated = (e) => {
      const { serverId, member } = e?.detail || {};
      if (!serverId || !member?.userId) return;
      if (String(serverId) !== String(server.id)) return;
      setMembers((prev) =>
        prev.map((m) =>
          String(m.userId) === String(member.userId) ? { ...m, ...member } : m
        )
      );
    };
    const onRolesChanged = (e) => {
      const { serverId, userId, roleId, action } = e?.detail || {};
      if (!serverId || !userId || !roleId) return;
      if (String(serverId) !== String(server.id)) return;
      setMembers((prev) =>
        prev.map((m) => {
          if (String(m.userId) !== String(userId)) return m;
          const roleIds = Array.isArray(m.roleIds) ? m.roleIds.slice() : [];
          const rid = String(roleId);
          const has = roleIds.some((id) => String(id) === rid);
          if (action === "add" && !has) roleIds.push(roleId);
          if (action === "remove" && has) {
            return { ...m, roleIds: roleIds.filter((id) => String(id) !== rid) };
          }
          return { ...m, roleIds };
        })
      );
    };
    window.addEventListener("descall:server-member-removed", onRemoved);
    window.addEventListener("descall:server-member-joined", onJoined);
    window.addEventListener("descall:server-member-updated", onUpdated);
    window.addEventListener("descall:server-member-roles-changed", onRolesChanged);
    return () => {
      window.removeEventListener("descall:server-member-removed", onRemoved);
      window.removeEventListener("descall:server-member-joined", onJoined);
      window.removeEventListener("descall:server-member-updated", onUpdated);
      window.removeEventListener("descall:server-member-roles-changed", onRolesChanged);
    };
  }, [server?.id]);

  useEffect(() => {
    if (Array.isArray(server?.roles)) setRoles(server.roles);
  }, [server?.roles]);

  // Right-click / click opens the menu at the pointer (keyboard: under the row), measured
  // so it flips at the window edges and scrolls inside when taller than the window. It
  // used to hang under the row with a guessed 420 px height, so near the bottom of the
  // list it opened far above the pointer (owner report, Nov 2026).
  useContextMenuPlacement(menuRef, menu?.anchor, { enabled: Boolean(menu), pop: true, deps: [menu?.member?.userId, roleSubmenu, timeoutSubmenu] });
  useLayoutEffect(() => {
    if (!menu || !(roleSubmenu || timeoutSubmenu)) return;
    menuRef.current?.querySelector(".server-member-role-submenu")?.scrollIntoView?.({ block: "nearest" });
  }, [menu, roleSubmenu, timeoutSubmenu]);

  useEffect(() => {
    if (!menu) return undefined;
    const onDoc = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        setMenu(null);
        setRoleSubmenu(false);
        setTimeoutSubmenu(false);
      }
    };
    const onKey = (e) => {
      if (e.key === "Escape") {
        setMenu(null);
        setRoleSubmenu(false);
        setTimeoutSubmenu(false);
      }
    };
    document.addEventListener("mousedown", onDoc);
    window.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDoc);
      window.removeEventListener("keydown", onKey);
    };
  }, [menu]);

  const decorated = useMemo(() => {
    const q = foldTr(query.trim().replace(/^@/, ""));
    return (members || [])
      .map((m) => {
        const user = {
          id: m.userId,
          username: m.username,
          displayName: m.nickname || m.displayName,
          display_name: m.nickname || m.displayName,
          avatarUrl: m.avatarUrl,
          avatar_url: m.avatarUrl,
          premium_plan: m.premium_plan,
          // Cosmetics the member wears (country flag, special badge, Market 2.0 frame + badge).
          equippedCountry: m.equippedCountry || null,
          equippedSpecialBadge: m.equippedSpecialBadge || null,
          equippedAvatarFrame: m.equippedAvatarFrame || null,
          equippedBadge: m.equippedBadge || null,
        };
        const status = getPresenceStatus(onlineUsers, m.userId);
        return {
          ...m,
          user,
          _status: status,
          _online: isVisiblyOnline(onlineUsers, m.userId),
          _name: resolveDisplayName(user),
          _color: topRoleColor(m, roles),
        };
      })
      .filter((m) => {
        if (!q) return true;
        return (
          foldTr(m._name).includes(q) ||
          foldTr(m.username).includes(q)
        );
      });
  }, [members, onlineUsers, query, roles]);

  const hoistRoles = useMemo(
    () =>
      (roles || [])
        .filter((r) => r.hoist && !r.isEveryone)
        .sort((a, b) => (b.position || 0) - (a.position || 0)),
    [roles]
  );

  const memberSections = useMemo(() => {
    const sortMembers = (list) =>
      [...list].sort((a, b) => Number(b.isOwner) - Number(a.isOwner) || a._name.localeCompare(b._name));

    const onlineList = sortMembers(decorated.filter((m) => m._online));
    const offlineList = sortMembers(decorated.filter((m) => !m._online));

    const getHighestHoistRole = (member) => {
      const ids = new Set((member.roleIds || []).map(String));
      return hoistRoles.find((r) => ids.has(String(r.id))) || null;
    };

    const byRole = new Map();
    const noHoist = [];
    for (const m of onlineList) {
      const role = getHighestHoistRole(m);
      if (role) {
        if (!byRole.has(role.id)) byRole.set(role.id, []);
        byRole.get(role.id).push(m);
      } else {
        noHoist.push(m);
      }
    }

    const sections = [];
    const hasHoistGroups = hoistRoles.length > 0 && byRole.size > 0;

    if (!hasHoistGroups) {
      if (onlineList.length) {
        sections.push({
          key: "online",
          label: t("Online, {count}", { count: onlineList.length }),
          members: onlineList,
        });
      }
    } else {
      for (const role of hoistRoles) {
        const membersInRole = byRole.get(role.id);
        if (!membersInRole?.length) continue;
        sections.push({
          key: role.id,
          label: role.name,
          // Hoisted roles carry a count like the "Online, 11" group under them.
          count: membersInRole.length,
          userLabel: true,
          members: membersInRole,
          roleColor: colorToHex(role.color),
        });
      }
      if (noHoist.length) {
        sections.push({
          key: "online-no-hoist",
          label: t("Online, {count}", { count: noHoist.length }),
          members: noHoist,
        });
      }
    }

    return { sections, offline: offlineList };
  }, [decorated, hoistRoles, t]);

  // Descall+ 2.0 (moment 7): a "Takviye edenler" group on top (the owner can turn it off) and the
  // boost mark next to boosters' names. Empty while boosts are off.
  const { ids: boosterIds, showGroup: showBoosters } = useBoosterIds(server?.id);
  const boostSections = useMemo(() => {
    if (!showBoosters || !boosterIds.size) return memberSections;
    const isB = (m) => boosterIds.has(String(m.userId));
    const boosters = [...memberSections.sections.flatMap((sec) => sec.members), ...memberSections.offline].filter(isB);
    if (!boosters.length) return memberSections;
    const sections = memberSections.sections
      .map((sec) => ({ ...sec, members: sec.members.filter((m) => !isB(m)) }))
      .filter((sec) => sec.members.length);
    return {
      sections: [{ key: "plus-boosters", label: t("plus2.members.boosters", { n: boosters.length }), members: boosters, boosters: true }, ...sections],
      offline: memberSections.offline.filter((m) => !isB(m)),
    };
  }, [memberSections, boosterIds, showBoosters, t]);

  // Member rows: first-show stagger; someone who joins, leaves or changes
  // section (online / offline, a new role) fades out of one place and into
  // the other while the rows around slide (motion phase 3).
  const rowsRef = useRef(null);
  const memberMotionKeys = useMemo(() => [
    ...boostSections.sections.flatMap((sec) => sec.members.map((m) => `${sec.key}:${m.userId}`)),
    ...boostSections.offline.map((m) => `offline:${m.userId}`),
  ], [boostSections]);
  useListMotion(rowsRef, memberMotionKeys, { enabled: !loading, nested: ".member-row", resetKey: server?.id });

  const openMenu = (e, member) => {
    e.preventDefault();
    e.stopPropagation();
    setRoleSubmenu(false);
    setTimeoutSubmenu(false);
    // A finger tap keeps the menu under the row (phone sheet); a mouse opens it at the pointer.
    setMenu({ member, anchor: contextMenuAnchor(e, e.currentTarget, { touch: "rect" }) });
  };

  const copyUsername = async (member) => {
    const text = member.username ? `@${member.username}` : member._name;
    if (await copyText(text)) toast(t("Copied"), "success");
    else toast(t("Could not copy to clipboard"), "error");
    setMenu(null);
  };

  const toggleRole = async (member, roleId, hasRole) => {
    if (!server?.id) return;
    setBusy(true);
    try {
      if (hasRole) await removeMemberRole(server.id, member.userId, roleId);
      else await assignMemberRole(server.id, member.userId, roleId);
      setMembers((prev) =>
        prev.map((m) => {
          if (String(m.userId) !== String(member.userId)) return m;
          const roleIds = new Set((m.roleIds || []).map(String));
          if (hasRole) roleIds.delete(String(roleId));
          else roleIds.add(String(roleId));
          const highestPosition = [...roleIds].reduce((top, id) => {
            const role = roles.find((r) => String(r.id) === String(id));
            return Math.max(top, Number(role?.position) || 0);
          }, 0);
          return { ...m, roleIds: [...roleIds], highestPosition };
        })
      );
    } catch (err) {
      toast(err?.message || t("Something went wrong."), "error");
    } finally {
      setBusy(false);
    }
  };

  // 3.7.32: moderation is optimistic; a failure puts the row back and says so.
  const moderationFailed = (err) => {
    hapticError();
    toast(`${t("Couldn't complete, change reverted.")} ${err?.message || ""}`.trim(), "error");
  };

  const canActOn = (member) => canActOnServerMember(server, member, me?.id);

  const openNicknameModal = (member) => {
    setNickTarget(member);
    setNickDraft(member.nickname || "");
    setMenu(null);
    setRoleSubmenu(false);
    setTimeoutSubmenu(false);
  };

  const saveNickname = async (e) => {
    e.preventDefault();
    if (!server?.id || !nickTarget) return;
    setBusy(true);
    try {
      const nickname = nickDraft.trim() || null;
      await updateMemberNickname(server.id, nickTarget.userId, nickname);
      setMembers((prev) =>
        prev.map((m) =>
          String(m.userId) === String(nickTarget.userId)
            ? { ...m, nickname, _name: nickname || m.displayName || m.username || m.userId }
            : m
        )
      );
      toast(nickname ? t("Nickname updated") : t("Nickname cleared"), "success");
      setNickTarget(null);
    } catch (err) {
      toast(err?.message || t("Something went wrong."), "error");
    } finally {
      setBusy(false);
    }
  };

  const timeoutMember = async (member, durationSeconds) => {
    if (!server?.id) return;
    const reason = await promptAction({
      title: t("Reason (optional)"),
      confirmLabel: t("OK"),
      cancelLabel: t("Cancel"),
      placeholder: t("Reason (optional)"),
    });
    if (reason === null) return;
    setMenu(null);
    const until = new Date(Date.now() + durationSeconds * 1000).toISOString();
    const r = await runOptimistic({
      update: setMembers,
      change: (l) => patchMemberOptimistic(l, member.userId, { timeoutUntil: until, timeoutReason: reason.trim() || null }),
      request: () => timeoutServerMember(server.id, member.userId, { durationSeconds, reason: reason.trim() || undefined }),
      onError: moderationFailed,
    });
    if (r.ok) {
      const timeout = r.result?.timeout;
      if (timeout?.until) {
        setMembers((prev) => patchMemberOptimistic(prev, member.userId, { timeoutUntil: timeout.until }).next);
      }
      hapticSuccess();
      toast(t("Member timed out"), "success");
    }
  };

  const timeoutCustom = async (member) => {
    const raw = await promptAction({
      title: t("Timeout duration in seconds (1–2419200)"),
      confirmLabel: t("OK"),
      cancelLabel: t("Cancel"),
      defaultValue: "300",
    });
    if (raw === null) return;
    const seconds = Math.max(1, Math.min(2419200, Math.floor(Number(raw) || 0)));
    if (!seconds) {
      toast(t("Invalid duration"), "error");
      return;
    }
    await timeoutMember(member, seconds);
  };

  const removeTimeout = async (member) => {
    if (!server?.id) return;
    setMenu(null);
    const r = await runOptimistic({
      update: setMembers,
      change: (l) => patchMemberOptimistic(l, member.userId, { timeoutUntil: null, timeoutReason: null }),
      request: () => removeServerMemberTimeout(server.id, member.userId),
      onError: moderationFailed,
    });
    if (r.ok) toast(t("Timeout removed"), "success");
  };

  const kick = async (member) => {
    if (!server?.id) return;
    // Like Ban: a destructive confirm with an optional reason that lands in the audit log.
    const reason = await promptAction({
      message: t("svoice.kickPrompt", { name: member._name }),
      confirmLabel: t("Kick"),
      cancelLabel: t("Cancel"),
      placeholder: t("Reason (optional)"),
      danger: true,
    });
    if (reason === null) return;
    setMenu(null);
    const r = await runOptimistic({
      update: setMembers,
      change: (l) => removeMemberOptimistic(l, member.userId),
      request: () => kickServerMember(server.id, member.userId, String(reason || "").trim() || undefined),
      onError: moderationFailed,
    });
    if (r.ok) {
      hapticSuccess();
      toast(t("Member kicked"), "success");
    }
  };

  const ban = async (member) => {
    if (!server?.id) return;
    const reason = await promptAction({
      message: t("Ban {name} from this server? Optional reason:", { name: member._name }),
      confirmLabel: t("Ban"),
      cancelLabel: t("Cancel"),
      danger: true,
    });
    if (reason === null) return;
    setMenu(null);
    const r = await runOptimistic({
      update: setMembers,
      change: (l) => removeMemberOptimistic(l, member.userId),
      request: () => banServerMember(server.id, member.userId, reason.trim() || undefined),
      onError: moderationFailed,
    });
    if (r.ok) {
      hapticSuccess();
      toast(t("Member banned"), "success");
    }
  };

  // Like Discord: a left click opens the profile, a right click the menu. A finger tap keeps
  // opening the menu (it carries "View profile" and the moderation rows; phones have no right click).
  const lastPointerRef = useRef("mouse");
  const onRowClick = (e, m) => {
    if (lastPointerRef.current !== "touch" && onOpenProfile) {
      e.preventDefault();
      setMenu(null);
      setRoleSubmenu(false);
      setTimeoutSubmenu(false);
      onOpenProfile(m.user);
      return;
    }
    openMenu(e, m);
  };
  const renderRow = (m, section) => (
    <button
      key={m.userId}
      data-lm-key={`${section}:${m.userId}`}
      type="button"
      className={`member-row server-member-row${m._online ? "" : " is-offline"}`}
      onPointerDown={(e) => { lastPointerRef.current = e.pointerType || "mouse"; }}
      onClick={(e) => onRowClick(e, m)}
      onContextMenu={(e) => openMenu(e, m)}
    >
      <div className="member-avatar-wrap">
        <StoryRing userId={m.userId} size={36}>
          <Avatar name={m._name} size={36} user={m.user} loading="lazy" />
        </StoryRing>
        <StatusBadge status={m._status} />
      </div>
      <div className="member-meta">
        <div className="member-name-row">
          <span className={m._color ? "member-name has-role-color" : "member-name"} style={m._color ? { color: m._color, "--role-color": m._color } : undefined}>
            {m._name}
          </span>
          <CountryBadge user={m.user || m} item={m.user?.equippedCountry || m.equippedCountry} compact />
          <AdminBadge user={m.user} variant="inline" />
          <PremiumBadge user={m.user} variant="inline" />
          {boosterIds.has(String(m.userId)) ? <BoostMark title={t("plus2.members.boosting")} /> : null}
          {m.isOwner && (
            <span className="member-owner-badge" title={t("Owner")}>
              <Crown size={11} strokeWidth={2.25} aria-hidden="true" />
              <span className="member-owner-text">{t("Owner")}</span>
            </span>
          )}
        </div>
        <span className="member-status-label">{t(STATUS_META[m._status]?.label || "Offline")}</span>
        {m.timeoutUntil && new Date(m.timeoutUntil) > new Date() && (
          <span className="member-timeout-label">{t("Timed out")}</span>
        )}
      </div>
      <MoreHorizontal size={16} className="server-member-row-more" aria-hidden />
    </button>
  );

  const knownCount = Number(server?.memberCount);
  const memberTotal = Number.isFinite(knownCount) && knownCount > 0 ? knownCount : decorated.length;
  // A failed request, or an empty list for a server that has members, is an
  // error to retry, never "Üye yok".
  const listMissing = loadFailed || (members.length === 0 && Number.isFinite(knownCount) && knownCount > 0);

  const menuMember = menu?.member;
  const isSelf = menuMember && me?.id && String(menuMember.userId) === String(me.id);
  const isFriend = menuMember && friendIds.has(String(menuMember.userId));
  const canModerateMenuMember = menuMember && !isSelf && canActOn(menuMember);
  const canEditMenuNick = menuMember && ((isSelf && canChangeOwnNick) || (!isSelf && canManageNicknames && canActOn(menuMember)));

  return (
    <>
      <div className="members-panel-header">
        <h4>
          {t("Members")}
          {/* UI audit #113: one count, the same server.memberCount the headers show. */}
          <span className="members-panel-count">{memberTotal}</span>
        </h4>
        <button type="button" className="icon-btn" onClick={onClose} title={t("Close")} aria-label={t("Close")}>
          <X size={16} />
        </button>
      </div>

      <div className="server-members-search">
        <Search size={14} aria-hidden />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t("Search members")}
          aria-label={t("Search members")}
        />
      </div>

      <div className="members-panel-scroll" ref={rowsRef}>
        {loading ? (
          <ConversationListSkeleton count={8} label={t("Loading…")} />
        ) : listMissing ? (
          <EmptyState
            compact
            tone="error"
            icon={Users}
            title={t("Members couldn't load")}
            body={t("Check your connection and try again.")}
            primary={{ label: t("Retry"), action: () => load() }}
          />
        ) : (
          <>
            {boostSections.sections.map((section) => (
              <section key={section.key} className="members-section">
                <h5
                  className="members-section-label"
                  lang={section.userLabel ? userTextLang(section.label) : undefined}
                  style={section.roleColor ? { color: section.roleColor } : undefined}
                >
                  {section.count != null
                    ? t("svoice.roleCount", { role: section.label, count: section.count })
                    : section.label}
                </h5>
                <div className="members-section-list">{section.members.map((m) => renderRow(m, section.key))}</div>
              </section>
            ))}
            {boostSections.offline.length > 0 && (
              <section className="members-section">
                <h5 className="members-section-label">
                  {t("Offline, {count}", { count: boostSections.offline.length })}
                </h5>
                <div className="members-section-list">{boostSections.offline.map((m) => renderRow(m, "offline"))}</div>
              </section>
            )}
            {decorated.length === 0 && <p className="members-empty">{t("No members")}</p>}
          </>
        )}
      </div>

      {menuMember && typeof document !== "undefined" && createPortal(
        <div
          ref={menuRef}
          className="server-member-menu"
          role="menu"
        >
          <button
            type="button"
            className="server-dropdown-item"
            onClick={() => {
              onOpenProfile?.(menuMember.user);
              setMenu(null);
            }}
          >
            <User size={14} />
            {t("View profile")}
          </button>
          {!isSelf && isFriend && (
            <button
              type="button"
              className="server-dropdown-item"
              onClick={() => {
                onStartDm?.(menuMember.user);
                setMenu(null);
                onClose?.();
              }}
            >
              <MessageSquare size={14} />
              {t("Message")}
            </button>
          )}
          {!isSelf ? (
            <>
              <StoryMenuItems
                dividerBefore
                user={{ ...(menuMember.user || {}), id: menuMember.userId || menuMember.user?.id }}
                onClose={() => setMenu(null)}
                className="server-dropdown-item"
                iconColor="currentColor"
                dividerClassName="server-dropdown-divider"
              />
            </>
          ) : null}
          <button type="button" className="server-dropdown-item" onClick={() => copyUsername(menuMember)}>
            <Copy size={14} />
            {t("Copy username")}
          </button>
          {!isSelf && (
            <button
              type="button"
              className="server-dropdown-item"
              onClick={async () => {
                const target = menuMember.user || {};
                const targetId = String(menuMember.userId || target.id || "");
                setMenu(null);
                try {
                  const next = await confirmToggleBlock({
                    userId: targetId,
                    username: menuMember.username || target.username,
                    t,
                  });
                  if (next !== null) toast(next ? t("User blocked.") : t("User unblocked."), "success");
                } catch (err) {
                  toast(err?.message || t("Something went wrong."), "error");
                }
              }}
            >
              <CircleSlash size={14} />
              {blockedIds.has(String(menuMember.userId)) ? t("Unblock") : t("Block")}
            </button>
          )}
          {!isSelf && (
            <button
              type="button"
              className="server-dropdown-item"
              onClick={() => {
                setReportTarget({
                  id: String(menuMember.userId || menuMember.user?.id || ""),
                  username: menuMember.username || menuMember.user?.username || "",
                });
                setMenu(null);
              }}
            >
              <Flag size={14} />
              {t("report.action")}
            </button>
          )}
          {/* Grouped like the server menu: personal actions, member management, removal. */}
          {(canEditMenuNick || (canModerateMenuMember && ((canManageRoles && assignableRoles.length > 0) || canTimeout))) && (
            <div className="server-dropdown-divider" role="separator" />
          )}
          {canEditMenuNick && (
            <button type="button" className="server-dropdown-item" onClick={() => openNicknameModal(menuMember)}>
              <Pencil size={14} />
              {isSelf ? t("Change nickname") : t("Change member nickname")}
            </button>
          )}
          {canManageRoles && assignableRoles.length > 0 && canModerateMenuMember && (
            <>
              <button
                type="button"
                className={`server-dropdown-item server-member-sub-toggle${roleSubmenu ? " is-open" : ""}`}
                aria-expanded={roleSubmenu}
                onClick={() => setRoleSubmenu((v) => !v)}
              >
                <Shield size={14} />
                {t("Roles")}
                <ChevronDown size={13} className="server-member-sub-caret" aria-hidden="true" />
              </button>
              {roleSubmenu && (
                <div className="server-member-role-submenu">
                  {assignableRoles.map((role) => {
                    const has = (menuMember.roleIds || []).map(String).includes(String(role.id));
                    return (
                      <button
                        key={role.id}
                        type="button"
                        className={`server-dropdown-item server-member-sub-item${has ? " is-checked" : ""}`}
                        role="menuitemcheckbox"
                        aria-checked={has}
                        disabled={busy}
                        onClick={() => toggleRole(menuMember, role.id, has)}
                      >
                        <span
                          className="server-role-dot"
                          style={{ background: colorToHex(role.color) || "var(--text-muted)" }}
                        />
                        <span className="server-member-sub-label">{role.name}</span>
                        <span className={`server-member-sub-check${has ? " is-on" : ""}`} aria-hidden="true">{has ? <Check size={12} /> : null}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </>
          )}
          {canTimeout && canModerateMenuMember && (
            <>
              <button
                type="button"
                className={`server-dropdown-item server-member-sub-toggle${timeoutSubmenu ? " is-open" : ""}`}
                aria-expanded={timeoutSubmenu}
                onClick={() => setTimeoutSubmenu((v) => !v)}
              >
                <Timer size={14} />
                {t("Timeout")}
                <ChevronDown size={13} className="server-member-sub-caret" aria-hidden="true" />
              </button>
              {timeoutSubmenu && (
                <div className="server-member-role-submenu">
                  {[
                    [60, 60, "second"],
                    [300, 5, "minute"],
                    [3600, 1, "hour"],
                    [86400, 1, "day"],
                    [604800, 1, "week"],
                  ].map(([seconds, value, unit]) => ({ seconds, label: formatNumber(value, getLocale(), { style: "unit", unit, unitDisplay: "short" }) })).map(({ seconds, label }) => (
                    <button
                      key={seconds}
                      type="button"
                      className="server-dropdown-item server-member-sub-item"
                      disabled={busy}
                      onClick={() => timeoutMember(menuMember, seconds)}
                    >
                      {label}
                    </button>
                  ))}
                  <button type="button" className="server-dropdown-item server-member-sub-item" disabled={busy} onClick={() => timeoutCustom(menuMember)}>
                    {t("Custom…")}
                  </button>
                  {menuMember.timeoutUntil && (
                    <button type="button" className="server-dropdown-item server-member-sub-item" disabled={busy} onClick={() => removeTimeout(menuMember)}>
                      {t("Remove timeout")}
                    </button>
                  )}
                </div>
              )}
            </>
          )}
          {(canKick || canBan) && canModerateMenuMember && (
            <div className="server-dropdown-divider" role="separator" />
          )}
          {canKick && canModerateMenuMember && (
            <button
              type="button"
              className="server-dropdown-item danger"
              disabled={busy}
              onClick={() => kick(menuMember)}
            >
              <UserX size={14} />
              {t("Kick")}
            </button>
          )}
          {canBan && canModerateMenuMember && (
            <button
              type="button"
              className="server-dropdown-item danger"
              disabled={busy}
              onClick={() => ban(menuMember)}
            >
              <Ban size={14} />
              {t("Ban")}
            </button>
          )}
        </div>,
        document.body,
      )}
      {nickTarget && typeof document !== "undefined"
        ? createPortal(
            <div className="server-modal-overlay" onClick={() => setNickTarget(null)}>
          <form className="server-modal server-nickname-modal" onSubmit={saveNickname} onClick={(e) => e.stopPropagation()}>
            <h3>{t("Change nickname")}</h3>
            <p className="server-modal-lead">
              {t("Set a server-specific display name for {name}. Leave blank to clear.", {
                name: nickTarget._name,
              })}
            </p>
            <label className="server-field">
              <span>{t("Nickname")}</span>
              <input
                value={nickDraft}
                onChange={(e) => setNickDraft(e.target.value)}
                maxLength={32}
                autoFocus
                placeholder={nickTarget.displayName || nickTarget.username || ""}
              />
            </label>
            <div className="server-modal-actions">
              <button type="button" className="server-ghost-btn" disabled={busy} onClick={() => setNickTarget(null)}>
                {t("Cancel")}
              </button>
              <button type="submit" className="server-primary-btn" disabled={busy}>
                {busy ? t("Please wait...") : t("Save")}
              </button>
            </div>
          </form>
        </div>,
            document.body
          )
        : null}
      <ReportUserModal
        open={Boolean(reportTarget)}
        onClose={() => setReportTarget(null)}
        targetId={reportTarget?.id}
        targetUsername={reportTarget?.username}
        contextType="server"
      />
    </>
  );
}
