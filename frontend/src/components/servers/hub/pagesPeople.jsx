/* 11 Roller · 12 Rol üyeleri · 13 Üye · 22 Sahipliği devret (iPad) + iPhone devret sayfaları. */
import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, Reorder, motion, useDragControls } from "framer-motion";
import { ActionSheet, Act, AlertBox, Av, Btn, Chip, Dim, Field, Foot, Group, I, Layer, Nav, PRESENCE_DOT, Row, Scroll, Sec, Seg, Spinner } from "./kit";
import { useReducedMotionPref } from "./useHubMode";
import { SPRINGS, framerSpring } from "../../../lib/fluid/springs";
import { DoneBtn, PageFrame, Rich, useHub, useRouteDraft, useRun } from "./hubCore";
import { useToast } from "../../../context/ToastContext";
import { copyText } from "../../../lib/copyText";
import { promptAction } from "../../../lib/glassConfirm";
import { hapticError, hapticSelection, hapticSuccess, hapticWarning } from "../../../lib/fluid/haptics";
import { runOptimistic, removeMemberOptimistic, patchMemberOptimistic } from "../../../lib/optimisticMembers";
import { isBlockedByMe, setUserBlocked, useBlockedUserIds } from "../../../lib/blockedUsers";
import ReportUserModal from "../../social/ReportUserModal";
import {
  assignMemberRole, removeMemberRole, kickServerMember, banServerMember, updateMemberNickname, timeoutServerMember,
  removeServerMemberTimeout, createServerRole, updateServerRole, deleteServerRole, getOwnershipTransferInfo, transferServerOwnership,
  reorderServerRoles,
} from "../../../api/servers";
import { useT } from "../../../context/LocaleContext";
import {
  EVERYONE_LOCKED_KEYS, NEW_KEYS, RISK_KEYS, changedKeys, countOn, flagsAfterAdminOff, fromEveryoneKeys, groupKeys, keptAfterAdmin,
  permDesc, permName, rawFlagMap, roleMemberCount, rolePermCount, searchPermissionKeys,
} from "../../../lib/permissionCatalog";
import "../../../styles/roles-v2.css";
import {
  canActOnServerMember, canEditServerRole, canGrantServerPermission, isAssignableServerRole,
  serverHasPermission, serverHighestPosition, serverIsOwner,
} from "../../../lib/serverPermissions";
import {
  ROLE_SWATCHES, TIMEOUT_OPTIONS, colorToHex, durationLabel, hexToColor, memberAge, memberName,
  memberRoleLine, presenceOf, roleHex, sortMembers, timeLeftLabel, confirmNameMatches } from "./hubData";

const lower = (v) => String(v || "").toLocaleLowerCase("tr");
const matches = (m, q) => !q || [m.nickname, m.displayName, m.username].some((x) => x && lower(x).includes(q));
const userOf = (m) => (m ? { ...m, id: m.userId } : null);
const byPosDesc = (a, b) => (Number(b.position) || 0) - (Number(a.position) || 0);

function useRolesById() {
  const { data } = useHub();
  return useMemo(() => new Map((data.roles || []).map((r) => [String(r.id), r])), [data.roles]);
}
function presence(hub, m) {
  if (hub.deps.me?.id && String(m.userId) === String(hub.deps.me.id)) return presenceOf(hub.deps.onlineUsers, m.userId) || "online";
  return presenceOf(hub.deps.onlineUsers, m.userId);
}
/** 3.7.32: optimistic member change on the shared hub list, rolled back on failure. */
function optimisticMembers(hub, change, request, onError) {
  return runOptimistic({
    update: (fn) => hub.setData((d) => ({ ...d, members: fn(d.members || []) })),
    change,
    request,
    onError,
  });
}
/** Patch one member in the shared hub data. */
function patchMember(hub, userId, fn) {
  hub.setData((d) => ({ ...d, members: (d.members || []).map((m) => (String(m.userId) === String(userId) ? fn(m) : m)) }));
}
function highestOf(roleIds, roles) {
  return (roleIds || []).reduce((top, id) => Math.max(top, Number((roles || []).find((r) => String(r.id) === String(id))?.position) || 0), 0);
}

/* ───────────────────────── Members (13) ───────────────────────── */

function MemberList({ sel, onPick, chev, style }) {
  const hub = useHub();
  const { s, f, server, data } = hub;
  const rolesById = useRolesById();
  const [q, setQ] = useState("");
  useEffect(() => { hub.load("members"); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const needle = lower(q.trim());
  const all = useMemo(() => sortMembers(data.members || []), [data.members]);
  const list = all.filter((m) => matches(m, needle));
  const online = list.filter((m) => presence(hub, m));
  const offline = list.filter((m) => !presence(hub, m));
  const row = (m) => {
    const p = presence(hub, m);
    return (
      <Row key={m.userId} av={<Av user={userOf(m)} name={memberName(m)} s={32} dot={p ? PRESENCE_DOT[p] : null} />} inset={58} t={memberName(m)}
        sub={memberRoleLine(m, rolesById, s) || `@${m.username}`} chev={chev} sel={sel != null && String(sel) === String(m.userId)} onClick={() => { hapticSelection(); onPick(m); }} />
    );
  };
  return (
    <>
      <Field value={q} onChange={setQ} icon="search" placeholder={f("searchInN", { n: server?.memberCount || all.length || 1 })} style={style} />
      {!data.members ? (data.membersError ? <div className="svh-err">{data.membersError}</div> : <Spinner />) : null}
      {online.length ? <><Sec>{f("onlineN", { n: online.length })}</Sec><Group>{online.map(row)}</Group></> : null}
      {offline.length ? <><Sec>{f("offlineN", { n: offline.length })}</Sec><Group>{offline.map(row)}</Group></> : null}
      {data.members && needle && !list.length ? <div className="svh-empty">{s.noResults}</div> : null}
    </>
  );
}

export function MembersSide({ route }) {
  const hub = useHub();
  const sel = route.sel || defaultMemberId(hub);
  return (
    <>
      <Nav style={{ height: 18 }} />
      <Scroll style={{ padding: "0 14px" }}>
        <MemberList sel={sel} style={{ marginBottom: 6 }} onPick={(m) => hub.updateRoute(route.key, { sel: m.userId })} />
      </Scroll>
    </>
  );
}
function defaultMemberId(hub) {
  const list = sortMembers(hub.data.members || []);
  const other = list.find((m) => String(m.userId) !== String(hub.deps.me?.id) && presence(hub, m)) || list[0];
  return other?.userId || null;
}

/** "mb": iPhone list page; iPad = split (MembersSide | member body). */
export function MembersPage({ route }) {
  const hub = useHub();
  const { s } = hub;
  if (hub.tablet) {
    const sel = route.sel || defaultMemberId(hub);
    return (
      <>
        <Nav />
        <Scroll form>{sel ? <MemberBody key={sel} userId={sel} /> : <Spinner />}</Scroll>
      </>
    );
  }
  return (
    <PageFrame route={route} title={s.rMembers}>
      <MemberList chev style={{ margin: "2px 0 6px" }} onPick={(m) => hub.push({ id: "member", userId: m.userId })} />
    </PageFrame>
  );
}

/** "member": the member sheet (13). Standalone (opened from the member list) shows the close button. */
export function MemberPage({ route }) {
  const hub = useHub();
  const i = hub.stack.findIndex((x) => x.key === route.key);
  const standalone = i === 0;
  return (
    <>
      <Nav left={standalone ? null : hub.backFor(route)} right={standalone ? <XBtnLocal /> : null} />
      <Scroll form={hub.tablet}><MemberBody userId={route.userId} /></Scroll>
    </>
  );
}
function XBtnLocal() {
  const hub = useHub();
  return <button type="button" className="svh-xbtn" onClick={hub.close} aria-label={hub.s.close}><I n="x" s={15} w={2.6} /></button>;
}

export function MemberBody({ userId }) {
  const hub = useHub();
  const { s, f, server, data, deps } = hub;
  const { toast } = useToast();
  const rolesById = useRolesById();
  const [run, busy] = useRun();
  const [sheet, setSheet] = useState(null); // "more" | "kick"
  const [report, setReport] = useState(false);
  useBlockedUserIds();
  useEffect(() => { hub.load("members"); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const m = (data.members || []).find((x) => String(x.userId) === String(userId));
  if (!m) return data.members ? <div className="svh-empty">{s.noResults}</div> : <Spinner />;

  const meId = deps.me?.id;
  const isSelf = meId && String(meId) === String(m.userId);
  const canAct = canActOnServerMember(server, m, meId);
  const has = (k) => serverHasPermission(server, k);
  const canNick = (isSelf && has("CHANGE_NICKNAME")) || (!isSelf && has("MANAGE_NICKNAMES") && canAct);
  const canRoles = has("MANAGE_ROLES");
  const canTimeout = !isSelf && has("MODERATE_MEMBERS") && canAct;
  const canKick = !isSelf && has("KICK_MEMBERS") && canAct;
  const canBan = !isSelf && has("BAN_MEMBERS") && canAct;
  const name = memberName(m);
  const p = presence(hub, m);
  const chips = (m.roleIds || []).map((id) => rolesById.get(String(id))).filter((r) => r && !r.isEveryone).sort(byPosDesc);
  const timeLeft = m.timeoutUntil ? timeLeftLabel(m.timeoutUntil, f) : null;
  const blocked = isBlockedByMe(m.userId);
  const user = userOf(m);

  const leaveTo = (fn) => { hub.close(); setTimeout(fn, 0); };
  const openNick = () => hub.push({
    id: "text", title: s.nickname, value: m.nickname || "", placeholder: m.displayName || m.username || s.nicknamePh, maxLength: 32, foot: s.nicknameFoot,
    onDone: async (v) => {
      const nickname = v || null;
      await updateMemberNickname(server.id, m.userId, nickname);
      patchMember(hub, m.userId, (x) => ({ ...x, nickname }));
      toast(s.nickSaved, "success");
    },
  });
  const openTimeout = () => hub.push({
    id: "pick", title: s.timeout, value: timeLeft ? "__on" : "__none",
    options: [
      ...TIMEOUT_OPTIONS.map((sec) => ({ id: sec, t: durationLabel(sec, f) })),
      ...(timeLeft ? [{ id: "__clear", t: s.timeoutRemove }] : []),
    ],
    onPick: async (id) => {
      if (id === "__clear") {
        const r = await optimisticMembers(hub, (l) => patchMemberOptimistic(l, m.userId, { timeoutUntil: null, timeoutReason: null }),
          () => removeServerMemberTimeout(server.id, m.userId));
        if (!r.ok) throw r.error;
        toast(s.timeoutCleared, "success");
        return true;
      }
      const reason = await promptAction({ title: s.reasonOpt, placeholder: s.reasonOpt, confirmLabel: s.ok, cancelLabel: s.cancel });
      if (reason === null) return false;
      const until = new Date(Date.now() + id * 1000).toISOString();
      const r = await optimisticMembers(hub, (l) => patchMemberOptimistic(l, m.userId, { timeoutUntil: until, timeoutReason: reason.trim() || null }),
        () => timeoutServerMember(server.id, m.userId, { durationSeconds: id, reason: reason.trim() || undefined }));
      if (!r.ok) throw r.error;
      const timeout = r.result?.timeout;
      if (timeout?.until) patchMember(hub, m.userId, (x) => ({ ...x, timeoutUntil: timeout.until }));
      toast(s.timeoutDone, "success");
      return true;
    },
  });
  // 3.7.32: kick/ban leave the list at once; a failure puts the member back with a toast.
  const removeOptimistic = async (request, okText) => {
    setSheet(null);
    const uid = m.userId;
    leaveProfile();
    const r = await optimisticMembers(hub, (l) => removeMemberOptimistic(l, uid), request, (err) => {
      hapticError();
      toast(`${s.reverted} ${err?.message || ""}`.trim(), "error");
    });
    if (r.ok) { hapticSuccess(); toast(okText, "success"); }
    return r.ok;
  };
  const kick = () => removeOptimistic(() => kickServerMember(server.id, m.userId), s.kickDone);
  const leaveProfile = () => {
    if (hub.phone && hub.stack.length > 1) hub.pop(); else if (hub.phone) hub.close();
    else hub.updateRoute(hub.stack[hub.stack.length - 1].key, { sel: null });
  };
  const ban = async () => {
    hapticWarning();
    const reason = await promptAction({ title: f("banPrompt", { name }), placeholder: s.reasonOpt, confirmLabel: s.ban, cancelLabel: s.cancel });
    if (reason === null) return;
    const ok = await removeOptimistic(() => banServerMember(server.id, m.userId, reason.trim() || undefined), s.banDone);
    if (ok) hub.load("bans", true);
  };
  const toggleBlock = () => run(async () => {
    await setUserBlocked(m.userId, !blocked);
    toast(blocked ? s.unblocked : s.blocked, "success");
  });

  return (
    <>
      <div className="svh-hero">
        <Av user={user} name={name} s={84} dot={p ? PRESENCE_DOT[p] : null} />
        <div className="n">{name}</div>
        <div className="m">{f("memberFor", { handle: m.username || name, age: memberAge(m.joinedAt, f) || s.ageToday })}</div>
        {chips.length || m.isOwner ? (
          <div style={{ display: "flex", gap: 6, marginTop: 6, flexWrap: "wrap", justifyContent: "center" }}>
            {m.isOwner ? <Chip color="#FFD60A">{s.ownerRole}</Chip> : null}
            {chips.map((r) => <Chip key={r.id} color={roleHex(r)}>{r.name}</Chip>)}
          </div>
        ) : null}
      </div>
      <div className="svh-pillrow" style={{ margin: "16px 0 4px" }}>
        <Act i="msg" label={s.aMessage} disabled={isSelf || !deps.onStartDm} onClick={() => leaveTo(() => deps.onStartDm?.(user))} />
        <Act i="phone" label={s.aCall} disabled={isSelf || !deps.onStartCall} onClick={() => leaveTo(() => deps.onStartCall?.(user, "voice"))} />
        <Act i="user" label={s.aProfile} onClick={() => leaveTo(() => (deps.onOpenProfile ? deps.onOpenProfile(user) : window.dispatchEvent(new CustomEvent("descall:open-profile", { detail: { userId: m.userId, user } }))))} />
        <Act i="more" label={s.aMore} onClick={() => setSheet("more")} />
      </div>
      <Sec>{s.secOnServer}</Sec>
      <Group>
        <Row ico="pen" t={s.nickname} val={m.nickname || s.none} chev={canNick} onClick={canNick ? openNick : undefined} />
        <Row ico="shield" c="yellow" t={s.roles} val={String(chips.length)} chev={canRoles} onClick={canRoles ? () => hub.push({ id: "memberRoles", userId: m.userId }) : undefined} />
        {!isSelf && !m.isOwner ? <Row ico="clock" c="orange" t={s.timeout} val={timeLeft ? f("timeoutLeft", { t: timeLeft }) : s.none} chev={canTimeout} onClick={canTimeout ? openTimeout : undefined} /> : null}
      </Group>
      {canKick || canBan ? (
        <>
          <Sec>{s.secModeration}</Sec>
          <Group>
            {canKick ? <Row ico="boot" c="red" t={s.kick} red onClick={() => { hapticWarning(); setSheet("kick"); }} disabled={busy} /> : null}
            {canBan ? <Row ico="ban" c="red" t={s.ban} red onClick={ban} disabled={busy} /> : null}
          </Group>
        </>
      ) : null}
      {!isSelf ? (
        <>
          <Sec>{""}</Sec>
          <Group>
            <Row t={blocked ? s.unblock : s.block} red onClick={toggleBlock} disabled={busy} />
            <Row t={s.report} red onClick={() => setReport(true)} />
          </Group>
        </>
      ) : null}
      <AnimatePresence>
        {sheet === "more" ? (
          <ActionSheet key="more" title={name} onCancel={() => setSheet(null)} cancel={s.giveUp}
            actions={[
              { t: s.copyId, onClick: async () => { setSheet(null); if (await copyText(String(m.userId))) toast(s.copied, "success"); } },
              { t: s.copyName, onClick: async () => { setSheet(null); if (await copyText(m.username || name)) toast(s.copied, "success"); } },
            ]} />
        ) : null}
        {sheet === "kick" ? (
          <AlertBox key="kick" title={f("kickTitle", { name })} msg={s.kickMsg} cancel={s.giveUp} confirm={s.kickShort} onCancel={() => setSheet(null)} onConfirm={kick} busy={busy} />
        ) : null}
      </AnimatePresence>
      <ReportUserModal open={report} onClose={() => setReport(false)} targetId={m.userId} targetUsername={m.username} contextType="server" contextId={server?.id} />
    </>
  );
}

/** "memberRoles": assign / remove roles right away (same as the old menu). */
export function MemberRolesPage({ route }) {
  const hub = useHub();
  const { s, server, data } = hub;
  const [run, busy] = useRun();
  const m = (data.members || []).find((x) => String(x.userId) === String(route.userId));
  const roles = (data.roles || []).filter((r) => !r.isEveryone).sort(byPosDesc);
  const toggle = (r) => {
    if (!m) return;
    const hasRole = (m.roleIds || []).map(String).includes(String(r.id));
    hapticSelection();
    run(async () => {
      if (hasRole) await removeMemberRole(server.id, m.userId, r.id);
      else await assignMemberRole(server.id, m.userId, r.id);
      patchMember(hub, m.userId, (x) => {
        const ids = new Set((x.roleIds || []).map(String));
        if (hasRole) ids.delete(String(r.id)); else ids.add(String(r.id));
        return { ...x, roleIds: [...ids], highestPosition: highestOf([...ids], data.roles) };
      });
    });
  };
  return (
    <PageFrame route={route} title={s.roles}>
      <Sec first>{m ? memberName(m) : ""}</Sec>
      {roles.length ? (
        <Group>
          {roles.map((r) => (
            <Row key={r.id} lead={<i style={{ width: 12, height: 12, borderRadius: "50%", background: roleHex(r) || "#8E8E93", margin: "0 9px", flex: "none" }} />} inset={44} t={r.name}
              check={(m?.roleIds || []).map(String).includes(String(r.id))} disabled={busy || !isAssignableServerRole(server, r)} onClick={() => toggle(r)} />
          ))}
        </Group>
      ) : <div className="svh-empty">{s.noRoles}</div>}
    </PageFrame>
  );
}

/* ───────────────────────── Roles (11-12) ───────────────────────── */

function memberCountOf(role, members, server, memberCounts) {
  return roleMemberCount(role, { memberCounts, members, memberCount: server?.memberCount });
}

function isAdminRole(role) {
  return rawFlagMap(role?.permissions, ["ADMINISTRATOR"]).ADMINISTRATOR;
}

function RoleTile({ role }) {
  const hex = role.isEveryone ? "#636366" : roleHex(role) || "#8E8E93";
  return (
    <span className="svh-ico" style={{ background: hex, color: "#fff", width: 30, height: 30, borderRadius: 8 }} aria-hidden="true">
      <I n={role.isEveryone ? "users" : isAdminRole(role) ? "crown" : "shield"} s={17} w={2.2} />
    </span>
  );
}

function RoleItem({ role, sub, chev, sel, onClick, draggable, onDragEnd }) {
  const controls = useDragControls();
  const dragged = useRef(false);
  const grip = draggable ? (
    <span className="svh-grip" style={{ opacity: 0.35, touchAction: "none", display: "grid", placeItems: "center", width: 30, height: 40, margin: "0 -6px" }}
      onPointerDown={(e) => { dragged.current = false; e.stopPropagation(); controls.start(e); }}
      onClick={(e) => e.stopPropagation()} aria-hidden="true"><I n="grip" s={18} /></span>
  ) : null;
  const row = (
    <Row lead={<RoleTile role={role} />}
      t={role.isEveryone ? "@everyone" : role.name} sub={sub} tail={grip} chev={chev} sel={sel} inset={56}
      onClick={() => { if (dragged.current) { dragged.current = false; return; } onClick(); }} />
  );
  if (!draggable) return row;
  return (
    <Reorder.Item as="div" value={role} className="svh-ri" dragListener={false} dragControls={controls}
      onDragStart={() => { dragged.current = true; hapticSelection(); }} onDragEnd={onDragEnd}
      whileDrag={{ scale: 1.02, zIndex: 3, backgroundColor: "var(--svh-drag)", boxShadow: "0 12px 30px rgba(0,0,0,.45)" }}>
      {row}
    </Reorder.Item>
  );
}

/** Roles v2 iPhone list (draft A-5): search, "N üye · M izin", one request for the order. */
function RoleList({ sel, onPick, chev }) {
  const hub = useHub();
  const t = useT();
  const { s, f, server, data, deps } = hub;
  const { toast } = useToast();
  useEffect(() => { hub.load("roles"); hub.load("members"); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const roles = data.roles || [];
  const custom = useMemo(() => roles.filter((r) => !r.isEveryone).sort(byPosDesc), [roles]);
  const everyone = roles.find((r) => r.isEveryone);
  const [order, setOrder] = useState(custom);
  const [q, setQ] = useState("");
  const orderRef = useRef(order);
  orderRef.current = order;
  useEffect(() => setOrder(custom), [custom]);
  const canManage = serverHasPermission(server, "MANAGE_ROLES");
  const keys = data.editable || [];
  const needle = lower(q.trim());
  const count = (r) => memberCountOf(r, data.members, server, data.memberCounts);
  const subOf = (r) => {
    const base = isAdminRole(r)
      ? `${f("nMembers", { n: count(r) })} · ${t("rperm.ui.phAdmin")}`
      : t("rperm.ui.phRoleSub", { n: count(r), p: rolePermCount(r, keys) });
    return r.mentionable ? `${base} · ${t("rperm.ui.phMentionable")}` : base;
  };

  // H11: the whole order in one PUT (it used to be one PATCH per moved role, which could
  // leave ties or a half-saved order).
  const commit = async () => {
    const list = orderRef.current;
    if (list.map((r) => r.id).join() === custom.map((r) => r.id).join()) return;
    const actorPos = serverHighestPosition(server);
    const owner = serverIsOwner(server);
    const next = list.map((r, i) => {
      let position = list.length - i;
      if (!owner && Number.isFinite(actorPos)) position = Math.min(position, Math.max(0, actorPos - 1));
      return { ...r, position };
    });
    const all = everyone ? [...next, everyone] : next;
    hub.setData((d) => ({ ...d, roles: all }));
    deps.onRolesChanged?.(all);
    try {
      const res = await reorderServerRoles(server.id, list.map((r) => r.id));
      if (Array.isArray(res?.roles) && res.roles.length) {
        hub.setData((d) => ({ ...d, roles: res.roles }));
        deps.onRolesChanged?.(res.roles);
      }
      toast(s.reorderSaved, "success");
    } catch (err) {
      toast(err?.message || "Error", "error");
      hub.load("roles", true);
    }
  };

  if (!data.roles) return data.rolesError ? <div className="svh-err">{data.rolesError}</div> : <Spinner />;
  const shown = needle ? order.filter((r) => lower(r.name).includes(needle)) : order;
  return (
    <>
      <Field value={q} onChange={setQ} icon="search" placeholder={t("rperm.ui.searchRoles")} style={{ margin: "2px 0 6px" }} />
      <Sec><span className="rv2h-sec"><span>{t("rperm.ui.phListHead", { n: custom.length })}</span>{canManage && !needle ? <small>{t("rperm.ui.phSortHint")}</small> : null}</span></Sec>
      {needle ? (
        shown.length ? <Group>{shown.map((r) => <RoleItem key={r.id} role={r} sub={subOf(r)} chev={chev} sel={sel != null && String(sel) === String(r.id)} onClick={() => { hapticSelection(); onPick(r); }} />)}</Group> : <div className="svh-empty">{t("rperm.ui.noRoleMatch")}</div>
      ) : (
        <Reorder.Group as="div" axis="y" values={order} onReorder={setOrder} className="svh-group">
          {order.map((r) => (
            <RoleItem key={r.id} role={r} sub={subOf(r)} chev={chev} sel={sel != null && String(sel) === String(r.id)}
              draggable={canManage && canEditServerRole(server, r)} onDragEnd={commit} onClick={() => { hapticSelection(); onPick(r); }} />
          ))}
        </Reorder.Group>
      )}
      <Foot>{t("rperm.ui.phHierFoot")}</Foot>
      {everyone ? (
        <>
          <Sec>{t("rperm.ui.phDefault")}</Sec>
          <Group>
            <RoleItem role={everyone} sub={t("rperm.ui.phEveryoneSub", { n: count(everyone), p: rolePermCount(everyone, keys) })} chev sel={sel != null && String(sel) === String(everyone.id)} onClick={() => { hapticSelection(); onPick(everyone); }} />
          </Group>
        </>
      ) : null}
      {canManage ? (
        <Btn variant="gray" style={{ marginTop: 16, height: 46, color: "var(--svh-link)" }} onClick={() => onPick({ id: "new" })}><I n="plus" s={18} /> {t("rperm.ui.createRole")}</Btn>
      ) : null}
    </>
  );
}

function defaultRoleId(data) {
  const custom = (data.roles || []).filter((r) => !r.isEveryone).sort(byPosDesc);
  return (custom[0] || (data.roles || [])[0])?.id || null;
}

export function RolesSide({ route }) {
  const hub = useHub();
  const sel = route.sel || defaultRoleId(hub.data);
  return (
    <>
      <Nav style={{ height: 18 }} />
      <Scroll style={{ padding: "0 14px" }}>
        <RoleList sel={sel} onPick={(r) => hub.updateRoute(route.key, { sel: r.id })} />
      </Scroll>
    </>
  );
}

/** "rl": iPhone list; iPad split (RolesSide | role editor). */
export function RolesPage({ route }) {
  const hub = useHub();
  const { s } = hub;
  if (hub.tablet) {
    const sel = route.sel || defaultRoleId(hub.data);
    if (!sel || !hub.data.editable) return <><Nav /><Scroll form>{hub.data.rolesError ? <div className="svh-err">{hub.data.rolesError}</div> : <Spinner />}</Scroll></>;
    return <RoleEditor key={`${route.key}:${sel}`} route={route} roleId={sel} draftKey={`${route.key}:${sel}`} />;
  }
  return (
    <PageFrame route={route} title={s.rRoles}>
      <RoleList chev onPick={(r) => hub.push({ id: "role", roleId: r.id })} />
    </PageFrame>
  );
}

export function RoleEditPage({ route }) {
  const hub = useHub();
  // Wait for editablePermissions: a draft seeded from an empty key list would save the role with no permissions.
  if (!hub.data.editable) return <><Nav left={hub.backFor(route)} /><Scroll form={hub.tablet}>{hub.data.rolesError ? <div className="svh-err">{hub.data.rolesError}</div> : <Spinner />}</Scroll></>;
  return <RoleEditor route={route} roleId={route.roleId} draftKey={route.key} />;
}

/** Yönetici on (draft A-7): bottom card with what it means, red confirm, Vazgeç below. The Layer around it traps Tab and makes the app behind inert. */
function AdminSheet({ t, roleName, n, onCancel, onConfirm }) {
  const reduced = useReducedMotionPref();
  const title = t("rperm.ui.phAdminTitle");
  return (
    <Layer onClose={onCancel} z={10060} label={title}>
      <Dim strong onClick={onCancel} />
      <motion.div className="svh-as rv2h-as" role="alertdialog" aria-label={title} data-testid="ph-admin-sheet"
        initial={reduced ? { opacity: 0 } : { y: "110%" }} animate={reduced ? { opacity: 1 } : { y: 0 }} exit={reduced ? { opacity: 0 } : { y: "110%" }}
        transition={reduced ? { duration: 0.2 } : framerSpring(SPRINGS.sheet)}>
        <div className="grp svh-heavy rv2h-as-card">
          <span className="rv2h-as-ic" aria-hidden="true"><I n="crown" s={26} w={2.2} /></span>
          <h4>{title}</h4>
          <p>{t("rperm.ui.phAdminLead", { role: roleName, n })}</p>
          <ul>
            <li><I n="check" s={16} w={2.6} />{t("rperm.ui.phAdminB1")}</li>
            <li><I n="check" s={16} w={2.6} />{t("rperm.ui.phAdminB2")}</li>
          </ul>
          <button type="button" className="rv2h-as-red svh-tap" data-press-scale="1" onClick={onConfirm} data-testid="ph-admin-confirm">{t("rperm.ui.adminGive")}</button>
        </div>
        <button type="button" className="grp svh-heavy svh-tap rv2h-as-cancel" data-press-scale="1" onClick={onCancel}>{t("rperm.ui.cancel")}</button>
      </motion.div>
    </Layer>
  );
}

function RoleEditor({ route, roleId, draftKey }) {
  const hub = useHub();
  const t = useT();
  const { s, f, server, data, deps } = hub;
  const { toast } = useToast();
  const isNew = roleId === "new";
  const role = isNew ? null : (data.roles || []).find((r) => String(r.id) === String(roleId));
  const editableKeys = data.editable || [];
  const initDraft = () => (isNew
    ? { name: "", color: 0x5b7cf7, hoist: false, mentionable: false, flags: Object.fromEntries(editableKeys.map((k) => [k, false])) }
    : { name: role?.name || "", color: role?.color ?? 0, hoist: Boolean(role?.hoist), mentionable: Boolean(role?.mentionable), flags: rawFlagMap(role?.permissions, editableKeys) });
  const [d, setD] = useRouteDraft({ key: `role:${draftKey}` }, initDraft);
  const [seg, setSeg] = useRouteDraft({ key: `roleSeg:${draftKey}` }, () => (isNew ? "display" : "perms"));
  const [q, setQ] = useState("");
  const [run, busy] = useRun();
  const [del, setDel] = useState(false);
  const [adminAsk, setAdminAsk] = useState(null);
  if (!isNew && !role) return <><Nav left={hub.backFor(route)} /><Scroll form={hub.tablet}>{data.roles ? <div className="svh-empty">{s.noResults}</div> : <Spinner />}</Scroll></>;

  const base = initDraft();
  const editable = isNew || canEditServerRole(server, role);
  const lockOf = (k) => (role?.isEveryone && EVERYONE_LOCKED_KEYS.has(k)) || !canGrantServerPermission(server, k);
  const locked = (k) => !editable || lockOf(k);
  const hex = colorToHex(d.color) || "#8E8E93";
  const membersWith = isNew ? [] : (data.members || []).filter((m) => (m.roleIds || []).map(String).includes(String(role.id)));
  const count = isNew ? 0 : memberCountOf(role, data.members, server, data.memberCounts);
  const title = isNew ? (d.name.trim() || s.newRole) : role.isEveryone ? "@everyone" : role.name;
  const admin = Boolean(d.flags?.ADMINISTRATOR);
  const everyone = (data.roles || []).find((r) => r.isEveryone);
  const fromEv = fromEveryoneKeys(role, d.flags, everyone, editableKeys);
  const changedPerms = changedKeys(base.flags, d.flags, editableKeys);
  const changedFields = ["name", "color", "hoist", "mentionable"].filter((k) => (k === "name" ? base.name.trim() !== d.name.trim() : base[k] !== d[k]));
  const nChanged = changedPerms.length + changedFields.length;
  const dirty = isNew || nChanged > 0;

  const setFlag = (k, v) => {
    if (locked(k)) return;
    hapticSelection();
    if (k === "ADMINISTRATOR") { setAdminAsk(v ? "on" : "off"); return; }
    setD((x) => ({ ...x, flags: { ...(x.flags || {}), [k]: v } }));
  };
  const save = async () => {
    const name = d.name.trim();
    if (!name && !role?.isEveryone) { toast(s.roleNameNeeded, "error"); setSeg("display"); return; }
    const ok = await run(async () => {
      if (isNew) {
        const res = await createServerRole(server.id, { name, color: d.color, hoist: d.hoist, mentionable: d.mentionable, permissions: d.flags });
        const created = res.role;
        const next = Array.isArray(res?.roles) && res.roles.length ? res.roles : [...(data.roles || []).filter((r) => r.id !== created.id), created].sort(byPosDesc);
        hub.setData((x) => ({ ...x, roles: next }));
        deps.onRolesChanged?.(next);
        return created;
      }
      const patch = { color: d.color, hoist: d.hoist, mentionable: d.mentionable, permissions: d.flags };
      if (!role.isEveryone) patch.name = name;
      const { role: saved } = await updateServerRole(server.id, role.id, patch);
      const next = (data.roles || []).map((r) => (r.id === saved.id ? saved : r));
      hub.setData((x) => ({ ...x, roles: next }));
      deps.onRolesChanged?.(next);
      return saved;
    }, { ok: isNew ? s.roleCreated : s.roleSaved });
    if (!ok) return;
    hub.drafts.delete(`role:${draftKey}`);
    if (hub.tablet) hub.updateRoute(route.key, { sel: ok.id });
    else hub.pop();
  };
  const resetDraft = () => { hapticSelection(); setD(initDraft()); };
  const remove = async () => {
    const ok = await run(async () => {
      await deleteServerRole(server.id, role.id);
      const next = (data.roles || []).filter((r) => r.id !== role.id);
      hub.setData((x) => ({ ...x, roles: next, members: (x.members || []).map((m) => ({ ...m, roleIds: (m.roleIds || []).filter((id) => String(id) !== String(role.id)) })) }));
      deps.onRolesChanged?.(next);
    }, { ok: s.roleDeleted });
    if (!ok) return;
    setDel(false);
    if (hub.tablet) hub.updateRoute(route.key, { sel: null }); else hub.pop();
  };
  const names = membersWith.map(memberName);
  const membersVal = names.length ? (names.length > 2 ? `${names.slice(0, 2).join(", ")} +${names.length - 2}` : names.join(", ")) : s.noMembersYet;

  const segs = [
    { id: "display", label: t("rperm.ui.tabDisplay") },
    { id: "perms", label: t("rperm.ui.tabPerms") },
    ...(!isNew && !role.isEveryone ? [{ id: "members", label: t("rperm.ui.phMembersSeg", { n: count }) }] : []),
  ];
  const cur = segs.some((x) => x.id === seg) ? seg : "perms";
  const hits = new Set(searchPermissionKeys(editableKeys, q, (k) => ({ name: permName(t, k), desc: permDesc(t, k) })));
  const groups = groupKeys(editableKeys);

  const permRow = (k) => {
    const viaAdmin = admin && k !== "ADMINISTRATOR";
    const on = viaAdmin || Boolean(d.flags?.[k]);
    const changed = changedPerms.includes(k);
    const desc = permDesc(t, k);
    const note = viaAdmin ? t("rperm.ui.viaAdmin") : !on && fromEv.has(k) ? t("rperm.ui.fromEveryone") : null;
    const warn = role?.isEveryone && k === "MENTION_EVERYONE" && on ? t("rperm.ui.everyoneMentionWarn") : null;
    return (
      <Row key={k} label={permName(t, k)}
        t={<span className="rv2h-name">{permName(t, k)}{RISK_KEYS.has(k) ? <span className="rv2h-risk" aria-hidden="true"><I n="shield" s={13} w={2.4} /></span> : null}{NEW_KEYS.has(k) ? <span className="rv2h-new">{t("rperm.ui.isNew")}</span> : null}{changed ? <span className="rv2h-dot" aria-label={t("rperm.ui.changed")} /> : null}</span>}
        sub={<>{desc}{note ? <span className="rv2h-note">{note}</span> : null}{warn ? <span className="rv2h-warn">{warn}</span> : null}</>}
        tg={on} disabled={locked(k) || viaAdmin} onClick={() => setFlag(k, !d.flags?.[k])} />
    );
  };

  return (
    <>
      <Nav left={hub.tablet ? null : hub.backFor(route)} title={title} right={editable ? <DoneBtn label={s.save} onClick={save} disabled={busy || !dirty} /> : null} />
      <Scroll form={hub.tablet}>
        <Seg options={segs} value={cur} onChange={(v) => { hapticSelection(); setSeg(v); }} style={{ margin: "4px 0 12px" }} />
        {!editable ? <Foot>{s.roleLocked}</Foot> : null}
        {cur === "display" ? (
          <>
            <div className="svh-hero">
              <span className="svh-ico" style={{ width: 60, height: 60, borderRadius: 18, background: hex, color: "#fff" }}><I n={role?.isEveryone ? "users" : admin ? "crown" : "shield"} s={30} w={2} /></span>
              <div className="n">{title}</div>
              <div className="m">{role?.isEveryone ? f("everyoneAll", { n: count }) : f("nMembers", { n: count })}</div>
            </div>
            {role?.isEveryone ? <Foot>{t("rperm.ui.everyoneNoDisplay")}</Foot> : (
              <>
                <Sec>{s.secLook}</Sec>
                <Group>
                  <Row t={s.name} val={d.name || s.newRole} chev={editable} disabled={!editable}
                    onClick={editable ? () => hub.push({ id: "text", title: s.name, value: d.name, required: true, maxLength: 100, onDone: async (v) => setD((x) => ({ ...x, name: v })) }) : undefined} />
                  <Row t={s.color} tail={(
                    <span style={{ display: "flex", gap: 7 }} role="radiogroup" aria-label={s.color}>
                      {ROLE_SWATCHES.map((c) => (
                        <button key={c} type="button" role="radio" aria-checked={hex.toLowerCase() === c.toLowerCase()} aria-label={c} disabled={!editable}
                          className={`svh-swatch${hex.toLowerCase() === c.toLowerCase() ? " on" : ""}`} style={{ background: c, border: 0, padding: 0 }} data-press-scale="0.9"
                          onClick={() => { hapticSelection(); setD((x) => ({ ...x, color: hexToColor(c) })); }} />
                      ))}
                    </span>
                  )} />
                </Group>
                <Sec>{t("rperm.ui.visibility")}</Sec>
                <Group className="rv2h-perms">
                  <Row t={t("rperm.ui.hoistT")} sub={t("rperm.ui.hoistD")} tg={d.hoist} disabled={!editable} onClick={() => { hapticSelection(); setD((x) => ({ ...x, hoist: !x.hoist })); }} />
                  <Row t={t("rperm.ui.mentionT")} sub={t("rperm.ui.mentionD", { role: title, n: count })} tg={d.mentionable} disabled={!editable} onClick={() => { hapticSelection(); setD((x) => ({ ...x, mentionable: !x.mentionable })); }} />
                </Group>
              </>
            )}
          </>
        ) : null}
        {cur === "perms" ? (
          <>
            <Field value={q} onChange={setQ} icon="search" placeholder={t("rperm.ui.searchPermsShort")} style={{ margin: "0 0 4px" }} />
            {role?.isEveryone ? <Foot>{t("rperm.ui.everyoneNote")}</Foot> : null}
            {admin ? <Foot>{t("rperm.ui.adminOnNote")}</Foot> : null}
            {q.trim() && !hits.size ? <div className="svh-empty">{t("rperm.ui.noResults", { q: q.trim() })}</div> : null}
            {groups.map((g) => {
              const shown = g.keys.filter((k) => hits.has(k));
              if (!shown.length) return null;
              if (g.id === "advanced") {
                return (
                  <div key={g.id}>
                    <Sec style={{ color: "var(--svh-err)" }}>{t("rperm.g.advanced")}</Sec>
                    <Group className="rv2h-perms rv2h-adm">
                      <Row lead={<span className="svh-ico" style={{ background: "#FF453A", color: "#fff" }}><I n="crown" s={17} w={2.2} /></span>}
                        t={<span className="rv2h-name is-red">{permName(t, "ADMINISTRATOR")}{changedPerms.includes("ADMINISTRATOR") ? <span className="rv2h-dot" /> : null}</span>}
                        sub={permDesc(t, "ADMINISTRATOR")} tg={admin} disabled={locked("ADMINISTRATOR")} onClick={() => setFlag("ADMINISTRATOR", !admin)} label={permName(t, "ADMINISTRATOR")} />
                    </Group>
                  </div>
                );
              }
              const on = admin ? g.keys.length : countOn(g.keys, d.flags);
              return (
                <div key={g.id}>
                  <Sec><span className="rv2h-sec"><span>{t(`rperm.g.${g.id}`)}</span><small>{t("rperm.ui.groupCount", { on, n: g.keys.length })}</small></span></Sec>
                  <Group className="rv2h-perms">{shown.map(permRow)}</Group>
                </div>
              );
            })}
          </>
        ) : null}
        {cur === "members" && role ? (
          <>
            <Sec>{s.rMembers}</Sec>
            <Group>
              <Row ico="users" c="orange" t={s.rMembers} val={membersVal} chev disabled={!isAssignableServerRole(server, role)}
                onClick={() => hub.push({ id: "roleMembers", roleId: role.id })} />
            </Group>
            {!isAssignableServerRole(server, role) ? <Foot>{t("rperm.ui.cantAssign")}</Foot> : null}
          </>
        ) : null}
        {!isNew && !role.isEveryone && editable && cur !== "members" ? (
          <>
            <Sec>{""}</Sec>
            <Group><Row t={s.deleteRole} red center onClick={() => { hapticWarning(); setDel(true); }} /></Group>
          </>
        ) : null}
        {dirty && editable ? <div style={{ height: 76 }} aria-hidden="true" /> : null}
        <AnimatePresence>
          {del ? <AlertBox key="del" title={f("delRoleTitle", { name: role.name })} msg={s.delRoleMsg} cancel={s.giveUp} confirm={s.deleteRole} onCancel={() => setDel(false)} onConfirm={remove} busy={busy} /> : null}
          {adminAsk === "on" ? (
            <AdminSheet key="adm" t={t} roleName={title} n={count} onCancel={() => setAdminAsk(null)}
              onConfirm={() => { hapticWarning(); setD((x) => ({ ...x, flags: { ...x.flags, ADMINISTRATOR: true } })); setAdminAsk(null); }} />
          ) : null}
          {adminAsk === "off" ? (
            <ActionSheet key="admoff" title={t("rperm.ui.adminOffTitle")} sub={t("rperm.ui.adminOffLead", { role: title })} onCancel={() => setAdminAsk(null)} cancel={t("rperm.ui.cancel")}
              actions={[
                { t: t("rperm.ui.adminOffClear"), onClick: () => { setD((x) => ({ ...x, flags: flagsAfterAdminOff(x.flags, editableKeys, "clear", lockOf) })); setAdminAsk(null); } },
                { t: `${t("rperm.ui.adminOffKeep")} (${keptAfterAdmin(d.flags, editableKeys)})`, onClick: () => { setD((x) => ({ ...x, flags: flagsAfterAdminOff(x.flags, editableKeys, "keep") })); setAdminAsk(null); } },
              ]} />
          ) : null}
        </AnimatePresence>
      </Scroll>
      {dirty && editable ? (
        <div className="rv2h-ubar" role="region" aria-label={t("rperm.ui.unsaved")} data-testid="ph-unsaved">
          <span className="rv2h-ubar-ic" aria-hidden="true">!</span>
          <span className="rv2h-ubar-t">{isNew ? t("rperm.ui.newRole") : t("rperm.ui.unsavedCount", { n: nChanged })}</span>
          <span style={{ flex: 1 }} />
          <button type="button" className="rv2h-ubar-reset" onClick={resetDraft} disabled={busy}>{t("rperm.ui.reset")}</button>
          <button type="button" className="rv2h-ubar-save" onClick={save} disabled={busy}>{isNew ? t("rperm.ui.createRole") : t("rperm.ui.save")}</button>
        </div>
      ) : null}
    </>
  );
}

/** "roleMembers" (12): pick who has the role; Kaydet applies the diff. */
export function RoleMembersPage({ route }) {
  const hub = useHub();
  const { s, f, server, data } = hub;
  const role = (data.roles || []).find((r) => String(r.id) === String(route.roleId));
  const initial = useMemo(() => (data.members || []).filter((m) => (m.roleIds || []).map(String).includes(String(route.roleId))).map((m) => String(m.userId)), [data.members, route.roleId]);
  const [picked, setPicked] = useRouteDraft(route, () => initial);
  const [q, setQ] = useState("");
  const [run, busy] = useRun();
  const set = new Set(picked);
  const before = new Set(initial);
  const adds = picked.filter((id) => !before.has(id));
  const removes = initial.filter((id) => !set.has(id));
  const dirty = adds.length + removes.length > 0;
  const needle = lower(q.trim());
  const all = sortMembers(data.members || []);
  const current = all.filter((m) => before.has(String(m.userId)) && matches(m, needle));
  const others = all.filter((m) => !before.has(String(m.userId)) && matches(m, needle));
  const toggle = (m) => {
    hapticSelection();
    const id = String(m.userId);
    setPicked((x) => (x.includes(id) ? x.filter((v) => v !== id) : [...x, id]));
  };
  const save = async () => {
    if (!dirty || !role) return;
    const ok = await run(async () => {
      for (const id of adds) await assignMemberRole(server.id, id, role.id);
      for (const id of removes) await removeMemberRole(server.id, id, role.id);
      hub.setData((d) => ({
        ...d,
        members: (d.members || []).map((m) => {
          const id = String(m.userId);
          if (!adds.includes(id) && !removes.includes(id)) return m;
          const ids = new Set((m.roleIds || []).map(String));
          if (adds.includes(id)) ids.add(String(role.id)); else ids.delete(String(role.id));
          return { ...m, roleIds: [...ids], highestPosition: highestOf([...ids], d.roles) };
        }),
      }));
    }, { ok: s.roleSaved });
    if (ok) { hub.load("members", true); hub.pop(); }
  };
  const circle = <span style={{ width: 24, height: 24, borderRadius: "50%", border: "1.5px solid rgba(255,255,255,.28)", flex: "none" }} />;
  const row = (m) => {
    const on = set.has(String(m.userId));
    return (
      <Row key={m.userId} av={<Av user={userOf(m)} name={memberName(m)} s={34} />} t={memberName(m)} sub={`@${m.username}`} inset={60}
        check={on} tail={on ? null : circle} onClick={() => toggle(m)} disabled={busy} />
    );
  };
  return (
    <PageFrame route={route} title={s.rMembers} right={<DoneBtn label={s.save} onClick={save} disabled={!dirty || busy} />}>
      <Field value={q} onChange={setQ} icon="search" placeholder={s.memberSearch} style={{ margin: "2px 0 6px" }} />
      <Sec>{f("roleMembersSec", { role: role?.name || "", n: initial.length })}</Sec>
      {current.length ? <Group>{current.map(row)}</Group> : <div className="svh-empty" style={{ padding: "14px 12px" }}>{s.noMembersYet}</div>}
      {others.length ? <><Sec>{s.addSec}</Sec><Group>{others.map(row)}</Group></> : null}
      <Foot>{f("roleMembersFoot", { role: role?.name || "" })}</Foot>
    </PageFrame>
  );
}

/* ───────────────────────── Ownership transfer (22) ───────────────────────── */

export function TransferPage({ route }) {
  const hub = useHub();
  const { s, f, data, dat, gen } = hub;
  const rolesById = useRolesById();
  const [q, setQ] = useState("");
  const [sel, setSel] = useRouteDraft(route, null);
  useEffect(() => { hub.load("members"); hapticWarning(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const candidates = useMemo(() => (data.members || []).filter((m) => !m.isOwner).sort((a, b) => (Number(b.highestPosition) || 0) - (Number(a.highestPosition) || 0) || memberName(a).localeCompare(memberName(b), "tr")), [data.members]);
  const needle = lower(q.trim());
  const visible = candidates.filter((m) => matches(m, needle));
  const picked = candidates.find((m) => String(m.userId) === String(sel)) || null;
  const pn = picked ? memberName(picked) : "";
  return (
    <PageFrame route={route} title={s.transfer}>
      <Sec first>{s.pickOwner}</Sec>
      <Field value={q} onChange={setQ} icon="search" placeholder={s.memberSearch} style={{ marginBottom: 8 }} />
      {!data.members ? <Spinner /> : candidates.length ? (
        <Group>
          {visible.map((m) => {
            const on = String(m.userId) === String(sel);
            return <Row key={m.userId} av={<Av user={userOf(m)} name={memberName(m)} s={34} />} t={memberName(m)} sub={memberRoleLine(m, rolesById, s) || `@${m.username}`} inset={60} check={on} sel={on}
              onClick={() => { hapticSelection(); setSel(m.userId); }} />;
          })}
        </Group>
      ) : <div className="svh-empty">{s.noCandidates}</div>}
      <div className="svh-group" style={{ marginTop: 18, padding: "14px 16px", display: "flex", gap: 12, alignItems: "center", background: "rgba(255,214,10,.1)", boxShadow: "inset 0 0 0 .5px rgba(255,214,10,.3)" }}>
        <span style={{ color: "#FFD60A", flex: "none", display: "grid" }}><I n="crown" s={22} /></span>
        <div style={{ fontSize: 14, lineHeight: 1.4, color: "var(--svh-note)" }}>
          {picked ? <Rich text={f(route.leaveAfter ? "transferNoticeLeave" : "transferNotice", { name: pn, nameGen: gen(pn) })} /> : s.transferNoticeNone}
        </div>
      </div>
      <Btn style={{ marginTop: 20 }} disabled={!picked} onClick={() => hub.push({ id: "trConfirm", userId: picked.userId, leaveAfter: route.leaveAfter })}>
        {picked ? f("transferTo", { name: pn, nameDat: dat(pn) }) : s.transfer}
      </Btn>
    </PageFrame>
  );
}

export function TransferConfirmPage({ route }) {
  const hub = useHub();
  const { s, f, server, data, deps, dat } = hub;
  const { toast } = useToast();
  const [d, setD] = useRouteDraft(route, { name: "", password: "" });
  const [pwRequired, setPwRequired] = useState(true);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  useEffect(() => {
    let alive = true;
    getOwnershipTransferInfo(server.id).then((r) => alive && setPwRequired(r?.passwordRequired !== false)).catch(() => {});
    return () => { alive = false; };
  }, [server.id]);
  const target = (data.members || []).find((m) => String(m.userId) === String(route.userId));
  const tn = target ? memberName(target) : "";
  const serverName = String(server?.name || "");
  const nameOk = confirmNameMatches(d.name, serverName);
  const canSubmit = Boolean(target) && nameOk && (!pwRequired || d.password.length > 0) && !busy;
  const submit = async () => {
    if (!canSubmit || busyRef.current) return;
    busyRef.current = true; setBusy(true); setErr("");
    try {
      const result = await transferServerOwnership(server.id, { userId: target.userId, confirmName: d.name.trim(), password: pwRequired ? d.password : undefined });
      toast(f("transferDone", { name: tn, nameDat: dat(tn) }), "success");
      hub.close();
      await deps.onTransferred?.({ result, target, leaveAfter: Boolean(route.leaveAfter) });
    } catch (e) {
      const code = e?.code;
      setErr(code === "PASSWORD_REQUIRED" ? s.wrongPassword : code === "CONFIRM_NAME_REQUIRED" ? s.nameMismatch : e?.message || "Error");
      if (code === "PASSWORD_REQUIRED") setD((x) => ({ ...x, password: "" }));
      busyRef.current = false; setBusy(false);
    }
  };
  const ok = <span style={{ marginLeft: "auto", color: "#30D158", display: "grid" }}><I n="check" s={18} w={2.6} /></span>;
  return (
    <PageFrame route={route} title={s.transferConfirm}>
      <Foot style={{ margin: "2px 4px 6px", fontSize: 15 }}>{f("transferConfirmMsg", { name: tn, nameDat: dat(tn) })}</Foot>
      <Sec>{s.delTypeName}</Sec>
      <Field value={d.name} onChange={(v) => setD((x) => ({ ...x, name: v }))} placeholder={serverName} autoFocus right={nameOk ? ok : null} onEnter={submit} label={s.delTypeName} />
      {pwRequired ? (
        <>
          <Sec>{s.password}</Sec>
          <Field type="password" autoComplete="current-password" value={d.password} onChange={(v) => setD((x) => ({ ...x, password: v }))} placeholder={s.passwordPh} onEnter={submit} label={s.password} />
        </>
      ) : null}
      {err ? <div className="svh-err" role="alert">{err}</div> : null}
      <Btn style={{ marginTop: 22 }} disabled={!canSubmit} onClick={submit}>{busy ? <Spinner /> : f("transferTo", { name: tn, nameDat: dat(tn) })}</Btn>
    </PageFrame>
  );
}
