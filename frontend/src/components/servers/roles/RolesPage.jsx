/**
 * Roles v2 (Dec 2026, owner pick draft A "Discord düzeni" + B's permission search and
 * "3 / 6 açık" counters; /mnt/project-files/descall-report/toplu-surum/12-rol-izinleri):
 * the Roller page of the Server Settings desk. Left: draggable role list with member counts
 * (one PUT for the order). Right: "Rolü düzenle — X" with Görünüm / İzinler / Üyeleri yönet.
 * Every edit goes into one draft; the unsaved bar (Sıfırla / Değişiklikleri kaydet) keeps a
 * role switch, a settings page change, closing and Esc from dropping it silently.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useT } from "../../../context/LocaleContext";
import { useToast } from "../../../context/ToastContext";
import { Copy, Eraser, Hash, MoreHorizontal, Trash2, ChevronUp, Users } from "../../ui/Icon.jsx";
import { BlockListSkeleton, DetailPaneSkeleton } from "../../ui/Skeleton";
import UnsavedChangesBar from "../../ui/UnsavedChangesBar";
import EmptyState from "../../ui/EmptyState";
import { Shield, Plus } from "../../ui/Icon.jsx";
import { confirmAction } from "../../../lib/glassConfirm";
import { copyText } from "../../../lib/copyText";
import { getUser } from "../../../lib/storage";
import useUnsavedGuard from "../../../hooks/useUnsavedGuard";
import {
  assignMemberRole,
  createServerRole,
  deleteServerRole,
  getServerMembers,
  getServerRoles,
  removeMemberRole,
  reorderServerRoles,
  updateServerRole,
} from "../../../api/servers";
import {
  canActOnServerMember,
  canEditServerRole,
  canGrantServerPermission,
  isAssignableServerRole,
  serverHasPermission,
  serverHighestPosition,
  serverIsOwner,
} from "../../../lib/serverPermissions";
import {
  EVERYONE_LOCKED_KEYS,
  changedKeys,
  flagsAfterAdminOff,
  fromEveryoneKeys,
  keptAfterAdmin,
  rawFlagMap,
  roleKeysFromResponse,
  roleMemberCount,
} from "../../../lib/permissionCatalog";
import RoleList from "./RoleList";
import PermissionList from "./PermissionList";
import RoleDisplayTab from "./RoleDisplayTab";
import RoleMembersTab from "./RoleMembersTab";
import { AdminOffDialog, AdminOnDialog } from "./AdminDialogs";
import ServerMemberRoleAssign from "../ServerMemberRoleAssign";
import "../../../styles/roles-v2.css";

const byPosDesc = (a, b) => (Number(b.position) || 0) - (Number(a.position) || 0);

export function draftOf(role, keys) {
  return {
    name: role?.name || "",
    color: Number(role?.color) || 0,
    hoist: Boolean(role?.hoist),
    mentionable: Boolean(role?.mentionable),
    flags: rawFlagMap(role?.permissions, keys),
  };
}

export function newRoleDraft(keys) {
  return { name: "", color: 0x5b7cf7, hoist: false, mentionable: false, flags: Object.fromEntries(keys.map((k) => [k, false])) };
}

/** Changed display fields + changed permission keys between two drafts. */
export function draftDiff(base, draft, keys) {
  if (!base || !draft) return { fields: [], perms: [] };
  const fields = ["name", "color", "hoist", "mentionable"].filter((f) => (f === "name" ? String(base.name).trim() !== String(draft.name).trim() : base[f] !== draft[f]));
  return { fields, perms: changedKeys(base.flags, draft.flags, keys) };
}

export default function RolesPage({ server, onRolesChanged }) {
  const t = useT();
  const { toast } = useToast();
  const me = useMemo(() => getUser(), []);
  const [roles, setRoles] = useState(server?.roles || []);
  const [keys, setKeys] = useState([]);
  const [memberCounts, setMemberCounts] = useState(null);
  const [members, setMembers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selectedId, setSelectedId] = useState(null); // role id | "new"
  const [tab, setTab] = useState("perms");
  const [base, setBase] = useState(null);
  const [draft, setDraft] = useState(null);
  const [saving, setSaving] = useState(false);
  const [alertTick, setAlertTick] = useState(0);
  const [query, setQuery] = useState("");
  const [menuOpen, setMenuOpen] = useState(false);
  const [adminAsk, setAdminAsk] = useState(null); // "on" | "off"
  const [view, setView] = useState("roles"); // roles | byMember
  const [busyIds, setBusyIds] = useState(() => new Set());
  const menuRef = useRef(null);
  const editorRef = useRef(null);

  const isNew = selectedId === "new";
  const sorted = useMemo(() => [...roles].sort(byPosDesc), [roles]);
  const customRoles = useMemo(() => sorted.filter((r) => !r.isEveryone), [sorted]);
  const everyoneRole = useMemo(() => sorted.find((r) => r.isEveryone) || null, [sorted]);
  const selected = isNew ? null : roles.find((r) => String(r.id) === String(selectedId)) || null;
  const canManage = serverHasPermission(server, "MANAGE_ROLES");
  const editable = isNew ? canManage : Boolean(selected && canManage && canEditServerRole(server, selected));

  const diff = useMemo(() => draftDiff(base, draft, keys), [base, draft, keys]);
  const dirty = isNew || diff.fields.length + diff.perms.length > 0;

  const countOf = useCallback(
    (role) => roleMemberCount(role, { memberCounts, members, memberCount: server?.memberCount }),
    [memberCounts, members, server?.memberCount]
  );

  const publish = (next) => {
    setRoles(next);
    onRolesChanged?.(next);
  };

  const select = (role, list = keys) => {
    setSelectedId(role ? role.id : null);
    const d = role ? draftOf(role, list) : null;
    setBase(d);
    setDraft(d);
    setAlertTick(0);
    setMenuOpen(false);
  };

  const load = async () => {
    if (!server?.id) return;
    setError("");
    setLoading(true);
    try {
      const [rolesRes, membersRes] = await Promise.all([getServerRoles(server.id), getServerMembers(server.id).catch(() => null)]);
      const nextRoles = rolesRes?.roles || [];
      const { keys: k } = roleKeysFromResponse(rolesRes);
      setKeys(k);
      setMemberCounts(rolesRes?.memberCounts && typeof rolesRes.memberCounts === "object" ? rolesRes.memberCounts : null);
      setRoles(nextRoles);
      onRolesChanged?.(nextRoles);
      setMembers(membersRes?.members || []);
      const first = [...nextRoles].sort(byPosDesc).find((r) => !r.isEveryone) || nextRoles.find((r) => r.isEveryone) || null;
      select(first, k);
    } catch (err) {
      setError(err?.message || t("Something went wrong."));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [server?.id]);

  // Someone else saved this role while it is open: follow, unless there are local edits.
  useEffect(() => {
    if (!selected || dirty) return;
    const d = draftOf(selected, keys);
    setBase(d);
    setDraft(d);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.permissions, selected?.name, selected?.color, selected?.hoist, selected?.mentionable]);

  const bump = useCallback(() => setAlertTick((n) => n + 1), []);
  useUnsavedGuard(dirty && Boolean(draft), bump);

  const guardSwitch = () => {
    if (dirty && draft) {
      bump();
      return false;
    }
    return true;
  };

  const pickRole = (role) => {
    if (String(role.id) === String(selectedId)) return;
    if (!guardSwitch()) return;
    select(role);
  };

  const startCreate = () => {
    if (!guardSwitch()) return;
    const d = newRoleDraft(keys);
    setSelectedId("new");
    setBase(d);
    setDraft(d);
    setTab("display");
    setAlertTick(0);
    setView("roles");
  };

  const reset = () => {
    setAlertTick(0);
    if (isNew) {
      const first = customRoles[0] || everyoneRole;
      select(first);
      return;
    }
    setDraft(base);
  };

  const lockReason = (k) => {
    if (!editable) return null;
    if (selected?.isEveryone && EVERYONE_LOCKED_KEYS.has(k)) return t("rperm.ui.lockedEveryone");
    if (!canGrantServerPermission(server, k)) return t("rperm.ui.lockedNotYours");
    return null;
  };

  const toggle = (k, v) => {
    if (!editable || lockReason(k)) return;
    if (k === "ADMINISTRATOR") {
      setAdminAsk(v ? "on" : "off");
      return;
    }
    setDraft((d) => ({ ...d, flags: { ...d.flags, [k]: v } }));
  };

  const clearAll = () => {
    if (!editable) return;
    setDraft((d) => {
      const flags = { ...d.flags };
      for (const k of keys) if (!lockReason(k)) flags[k] = false;
      return { ...d, flags };
    });
    setMenuOpen(false);
  };

  const save = async () => {
    if (!draft || !server?.id || saving) return;
    const name = draft.name.trim();
    if (!name && !selected?.isEveryone) {
      setTab("display");
      toast(t("rperm.ui.nameRequired"), "error");
      return;
    }
    setSaving(true);
    setError("");
    try {
      if (isNew) {
        const res = await createServerRole(server.id, { name, color: draft.color, hoist: draft.hoist, mentionable: draft.mentionable, permissions: draft.flags });
        const list = Array.isArray(res?.roles) && res.roles.length ? res.roles : [...roles.filter((r) => r.id !== res.role.id), res.role];
        publish(list);
        setMemberCounts((c) => (c ? { ...c, [res.role.id]: 0 } : c));
        select(res.role);
        setTab("perms");
        toast(t("rperm.ui.created"), "success");
      } else if (selected) {
        const patch = { color: draft.color, hoist: draft.hoist, mentionable: draft.mentionable, permissions: draft.flags };
        if (!selected.isEveryone) patch.name = name;
        const { role } = await updateServerRole(server.id, selected.id, patch);
        publish(roles.map((r) => (r.id === role.id ? role : r)));
        const d = draftOf(role, keys);
        setBase(d);
        setDraft(d);
        setAlertTick(0);
        toast(t("rperm.ui.saved"), "success");
      }
    } catch (err) {
      setError(err?.message || t("Something went wrong."));
    } finally {
      setSaving(false);
    }
  };

  const reorder = async (list) => {
    const before = customRoles;
    const owner = serverIsOwner(server);
    const actorPos = serverHighestPosition(server);
    const optimistic = list.map((r, i) => {
      let position = list.length - i;
      if (!owner) position = Math.min(position, Math.max(0, actorPos - 1));
      return { ...r, position };
    });
    publish(everyoneRole ? [...optimistic, everyoneRole] : optimistic);
    try {
      const res = await reorderServerRoles(server.id, list.map((r) => r.id));
      if (Array.isArray(res?.roles) && res.roles.length) publish(res.roles);
      toast(t("rperm.ui.reorderSaved"), "success");
    } catch (err) {
      publish(everyoneRole ? [...before, everyoneRole] : before);
      setError(err?.message || t("Something went wrong."));
    }
  };

  const onDragReorder = (fromId, toId) => {
    const list = customRoles.slice();
    const from = list.findIndex((r) => String(r.id) === String(fromId));
    const to = list.findIndex((r) => String(r.id) === String(toId));
    if (from < 0 || to < 0 || from === to) return;
    const [moved] = list.splice(from, 1);
    list.splice(to, 0, moved);
    reorder(list);
  };

  const moveTop = () => {
    setMenuOpen(false);
    if (!selected || selected.isEveryone) return;
    reorder([selected, ...customRoles.filter((r) => r.id !== selected.id)]);
  };

  const copyRole = async () => {
    setMenuOpen(false);
    if (!selected || selected.isEveryone || !guardSwitch()) return;
    try {
      const res = await createServerRole(server.id, {
        name: t("rperm.ui.copyName", { name: selected.name }).slice(0, 100),
        color: Number(selected.color) || 0,
        hoist: Boolean(selected.hoist),
        mentionable: Boolean(selected.mentionable),
        permissions: rawFlagMap(selected.permissions, keys),
      });
      const list = Array.isArray(res?.roles) && res.roles.length ? res.roles : [...roles, res.role];
      publish(list);
      setMemberCounts((c) => (c ? { ...c, [res.role.id]: 0 } : c));
      select(res.role);
      toast(t("rperm.ui.copied"), "success");
    } catch (err) {
      setError(err?.message || t("Something went wrong."));
    }
  };

  const copyId = async () => {
    setMenuOpen(false);
    if (selected && (await copyText(String(selected.id)))) toast(t("rperm.ui.idCopied"), "success");
  };

  const removeRole = async () => {
    setMenuOpen(false);
    if (!selected || selected.isEveryone) return;
    const n = countOf(selected);
    const ok = await confirmAction({
      title: t("rperm.ui.deleteTitle", { name: selected.name }),
      message: t("rperm.ui.deleteMsg", { n }),
      confirmLabel: t("rperm.ui.deleteRole"),
      cancelLabel: t("rperm.ui.cancel"),
    });
    if (!ok) return;
    try {
      await deleteServerRole(server.id, selected.id);
      const next = roles.filter((r) => r.id !== selected.id);
      publish(next);
      setMembers((ms) => ms.map((m) => ({ ...m, roleIds: (m.roleIds || []).filter((id) => String(id) !== String(selected.id)) })));
      select([...next].sort(byPosDesc).find((r) => !r.isEveryone) || next.find((r) => r.isEveryone) || null);
      toast(t("rperm.ui.deleted"), "success");
    } catch (err) {
      setError(err?.message || t("Something went wrong."));
    }
  };

  const setMemberRole = async (member, add) => {
    if (!selected) return;
    const uid = String(member.userId);
    setBusyIds((s) => new Set(s).add(uid));
    try {
      if (add) await assignMemberRole(server.id, member.userId, selected.id);
      else await removeMemberRole(server.id, member.userId, selected.id);
      setMembers((ms) => ms.map((m) => {
        if (String(m.userId) !== uid) return m;
        const ids = new Set((m.roleIds || []).map(String));
        if (add) ids.add(String(selected.id)); else ids.delete(String(selected.id));
        return { ...m, roleIds: [...ids] };
      }));
      setMemberCounts((c) => (c ? { ...c, [selected.id]: Math.max(0, (Number(c[selected.id]) || 0) + (add ? 1 : -1)) } : c));
    } catch (err) {
      setError(err?.message || t("Something went wrong."));
    } finally {
      setBusyIds((s) => { const n = new Set(s); n.delete(uid); return n; });
    }
  };

  const toggleMemberRoleLegacy = async (member, roleId, hasRole) => {
    if (hasRole) await removeMemberRole(server.id, member.userId, roleId);
    else await assignMemberRole(server.id, member.userId, roleId);
    setMembers((ms) => ms.map((m) => {
      if (m.userId !== member.userId) return m;
      const ids = new Set(m.roleIds || []);
      if (hasRole) ids.delete(roleId); else ids.add(roleId);
      return { ...m, roleIds: [...ids] };
    }));
    setMemberCounts(null);
  };

  // Close the "…" menu on an outside click / Esc.
  useEffect(() => {
    if (!menuOpen) return undefined;
    const onDown = (e) => { if (!menuRef.current?.contains(e.target)) setMenuOpen(false); };
    const onKey = (e) => { if (e.key === "Escape") { e.preventDefault(); setMenuOpen(false); } };
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("pointerdown", onDown, true); document.removeEventListener("keydown", onKey); };
  }, [menuOpen]);

  const fromEveryone = useMemo(() => fromEveryoneKeys(selected, draft?.flags, everyoneRole, keys), [selected, draft?.flags, everyoneRole, keys]);
  const memberCount = isNew ? 0 : countOf(selected);
  const roleMembers = useMemo(
    () => (selected && !selected.isEveryone ? members.filter((m) => (m.roleIds || []).map(String).includes(String(selected.id))) : []),
    [members, selected]
  );
  const meId = me?.id || null;
  const canActOn = (m) => canActOnServerMember(server, m, meId) || Boolean(meId && String(m.userId) === String(meId));

  if (loading) {
    return (
      <div className="rv2-page" aria-busy="true">
        <div className="rv2-roles"><BlockListSkeleton count={7} label={t("Loading…")} /></div>
        <div className="rv2-ed"><DetailPaneSkeleton label={t("Loading…")} /></div>
      </div>
    );
  }

  if (view === "byMember") {
    return (
      <div className="rv2-bymember">
        <button type="button" className="rv2-btn is-ghost" onClick={() => setView("roles")}>{t("rperm.ui.byRole")}</button>
        <ServerMemberRoleAssign
          server={server}
          members={members}
          assignableRoles={roles.filter((r) => isAssignableServerRole(server, r))}
          allRoles={roles}
          busy={false}
          onToggleRole={async (member, roleId, hasRole) => {
            try {
              await toggleMemberRoleLegacy(member, roleId, hasRole);
            } catch (err) {
              setError(err?.message || t("Something went wrong."));
              throw err;
            }
          }}
        />
      </div>
    );
  }

  const headName = isNew ? (draft?.name.trim() || t("rperm.ui.newRole")) : selected?.isEveryone ? "@everyone" : selected?.name || "";
  const tabs = [
    { id: "display", label: t("rperm.ui.tabDisplay") },
    { id: "perms", label: t("rperm.ui.tabPerms") },
    ...(selected && !selected.isEveryone ? [{ id: "members", label: t("rperm.ui.tabMembers"), count: memberCount }] : []),
  ];
  const activeTab = tabs.some((x) => x.id === tab) ? tab : "perms";
  const changedTotal = diff.fields.length + diff.perms.length;
  const barSub = isNew
    ? null
    : diff.fields.length === 0
      ? t("rperm.ui.unsavedPerms", { n: diff.perms.length })
      : t("rperm.ui.unsavedCount", { n: changedTotal });

  return (
    <div className="rv2-page" data-testid="roles-v2">
      <RoleList
        t={t}
        customRoles={customRoles}
        everyoneRole={everyoneRole}
        selectedId={selectedId}
        isNew={isNew}
        counts={countOf}
        canCreate={canManage}
        canDrag={(r) => canManage && canEditServerRole(server, r)}
        onPick={pickRole}
        onCreate={startCreate}
        onReorder={onDragReorder}
      />

      <div className="rv2-ed" ref={editorRef}>
        {error ? <p className="server-modal-error" role="alert">{error}</p> : null}
        {!draft ? (
          customRoles.length === 0 && canManage ? (
            <EmptyState icon={Shield} title={t("No roles yet")} body={t("Roles group permissions, like moderators who can remove messages. Create one and give it to members.")} primary={{ label: t("rperm.ui.createRole"), action: startCreate, icon: Plus }} />
          ) : (
            <EmptyState compact icon={Shield} title={t("Select a role")} body={t("Select a role to edit, or create a new one.")} />
          )
        ) : (
          <>
            <div className="rv2-ed-h">
              <h3>
                {t("rperm.ui.editHead")} — <b>{headName}</b>
              </h3>
              <span className="rv2-sp" />
              <button type="button" className="rv2-btn is-ghost" onClick={() => { if (guardSwitch()) setView("byMember"); }}>
                <Users size={14} aria-hidden="true" />{t("rperm.ui.byMember")}
              </button>
              {selected && !selected.isEveryone ? (
                <div className="rv2-menu-wrap" ref={menuRef}>
                  <button type="button" className="rv2-icon-btn is-lg" aria-haspopup="menu" aria-expanded={menuOpen} aria-label={t("rperm.ui.more")} title={t("rperm.ui.more")} onClick={() => setMenuOpen((v) => !v)} data-testid="role-more">
                    <MoreHorizontal size={18} weight="bold" />
                  </button>
                  {menuOpen ? (
                    <div className="rv2-menu" role="menu" aria-label={t("rperm.ui.more")}>
                      {canManage ? <button type="button" role="menuitem" onClick={copyRole}><Copy size={16} />{t("rperm.ui.copyRole")}<small>{t("rperm.ui.copyRoleSub")}</small></button> : null}
                      {editable ? <button type="button" role="menuitem" onClick={clearAll}><Eraser size={16} />{t("rperm.ui.clearPerms")}</button> : null}
                      {editable ? <button type="button" role="menuitem" onClick={moveTop}><ChevronUp size={16} />{t("rperm.ui.moveTop")}{serverIsOwner(server) ? null : <small>{t("rperm.ui.moveTopSub")}</small>}</button> : null}
                      <button type="button" role="menuitem" onClick={copyId}><Hash size={16} />{t("rperm.ui.copyId")}</button>
                      {editable ? (
                        <>
                          <hr />
                          <button type="button" role="menuitem" className="is-red" onClick={removeRole} data-testid="role-delete"><Trash2 size={16} />{t("rperm.ui.deleteRole")}<small>{t("rperm.ui.deleteSub", { n: memberCount })}</small></button>
                        </>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
            <div className="rv2-tabs" role="tablist">
              {tabs.map((x) => (
                <button key={x.id} type="button" role="tab" aria-selected={activeTab === x.id} className={`rv2-tab${activeTab === x.id ? " is-on" : ""}`} onClick={() => setTab(x.id)} data-testid={`role-tab-${x.id}`}>
                  {x.label}
                  {x.count != null ? <em>{x.count}</em> : null}
                </button>
              ))}
            </div>
            {!editable && !isNew ? <p className="rv2-info is-warn">{t("rperm.ui.roleLocked")}</p> : null}

            {activeTab === "display" ? (
              <RoleDisplayTab t={t} role={selected} draft={draft} setDraft={setDraft} editable={editable} isNew={isNew} members={roleMembers} memberCount={memberCount} me={me} />
            ) : null}
            {activeTab === "perms" ? (
              <PermissionList
                t={t}
                keys={keys}
                draft={draft}
                base={isNew ? null : base}
                isEveryone={Boolean(selected?.isEveryone)}
                fromEveryone={fromEveryone}
                lockReason={lockReason}
                editable={editable}
                query={query}
                onQuery={setQuery}
                onToggle={toggle}
                onClear={clearAll}
                active
              />
            ) : null}
            {activeTab === "members" && selected ? (
              <RoleMembersTab
                t={t}
                role={selected}
                members={members}
                canAssign={isAssignableServerRole(server, selected)}
                busyIds={busyIds}
                canActOn={canActOn}
                onAdd={(m) => setMemberRole(m, true)}
                onRemove={(m) => setMemberRole(m, false)}
              />
            ) : null}

            <UnsavedChangesBar
              show={dirty && Boolean(draft) && (editable || isNew)}
              text={t("rperm.ui.unsaved")}
              sub={barSub}
              onReset={reset}
              onSave={save}
              saving={saving}
              alertTick={alertTick}
              onDiscard={reset}
              className="rv2-ubar"
              labels={{ reset: t("rperm.ui.reset"), save: isNew ? t("rperm.ui.createRole") : t("rperm.ui.saveChanges"), saveShort: isNew ? t("rperm.ui.createRole") : t("rperm.ui.save"), saving: t("rperm.ui.saving"), discard: t("rperm.ui.discard") }}
            />
          </>
        )}
      </div>

      {adminAsk === "on" ? (
        <AdminOnDialog
          t={t}
          roleName={headName}
          memberCount={memberCount}
          onCancel={() => setAdminAsk(null)}
          onConfirm={() => { setDraft((d) => ({ ...d, flags: { ...d.flags, ADMINISTRATOR: true } })); setAdminAsk(null); }}
        />
      ) : null}
      {adminAsk === "off" ? (
        <AdminOffDialog
          t={t}
          roleName={headName}
          keepCount={keptAfterAdmin(draft?.flags, keys)}
          onCancel={() => setAdminAsk(null)}
          onConfirm={(mode) => { setDraft((d) => ({ ...d, flags: flagsAfterAdminOff(d.flags, keys, mode, (k) => Boolean(lockReason(k))) })); setAdminAsk(null); }}
        />
      ) : null}
    </div>
  );
}
