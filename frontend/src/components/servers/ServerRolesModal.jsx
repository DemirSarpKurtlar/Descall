import { useEffect, useMemo, useState } from "react";
import { hapticImpactMedium } from "../../lib/fluid/haptics";
import { confirmAction } from "../../lib/glassConfirm";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { Plus, Shield, Trash2, X, Users } from "../ui/Icon.jsx";
import { useT } from "../../context/LocaleContext";
import {
  getServerRoles,
  createServerRole,
  updateServerRole,
  deleteServerRole,
  reorderServerRoles,
  getServerMembers,
  assignMemberRole,
  removeMemberRole,
} from "../../api/servers";
import { permissionsToFlagMap, isAssignableServerRole, canEditServerRole, canGrantServerPermission, serverHighestPosition, serverIsOwner } from "../../lib/serverPermissions";
import ServerMemberRoleAssign from "./ServerMemberRoleAssign";
import { BlockListSkeleton, DetailPaneSkeleton } from "../ui/Skeleton";
import GlassCheckbox from "../ui/GlassCheckbox";
import EmptyState from "../ui/EmptyState";
import useEscapeClose from "../../hooks/useEscapeClose";

const PRESET_COLORS = [
  0x5865f2, 0x57f287, 0xfee75c, 0xed4245, 0xeb459e, 0xf47b67, 0x3ba55d, 0x3498db, 0x9b59b6, 0x95a5a6,
];

const PERM_LABELS = {
  VIEW_CHANNEL: "View channels",
  SEND_MESSAGES: "Send messages",
  MANAGE_MESSAGES: "Manage messages",
  MANAGE_CHANNELS: "Manage channels",
  MANAGE_GUILD: "Manage server",
  MANAGE_ROLES: "Manage roles",
  USE_APPLICATION_COMMANDS: "Use app commands",
  KICK_MEMBERS: "Kick members",
  BAN_MEMBERS: "Ban members",
  MODERATE_MEMBERS: "Timeout members",
  CHANGE_NICKNAME: "Change own nickname",
  MANAGE_NICKNAMES: "Manage nicknames",
  VIEW_AUDIT_LOG: "View audit log",
  CREATE_INSTANT_INVITE: "Create invite",
  MENTION_EVERYONE: "Mention @everyone",
  ATTACH_FILES: "Attach files",
  EMBED_LINKS: "Embed links",
  ADD_REACTIONS: "Add reactions",
  READ_MESSAGE_HISTORY: "Read message history",
  CONNECT: "Connect (voice)",
  SPEAK: "Speak",
  REQUEST_TO_SPEAK: "Request to Speak",
  PRIORITY_SPEAKER: "Priority speaker",
  STREAM: "Video / stream",
  MUTE_MEMBERS: "Mute members",
  DEAFEN_MEMBERS: "Deafen members",
  MOVE_MEMBERS: "Move members",
  ADMINISTRATOR: "Administrator",
};

// Labels with no flat-locale key reuse the server hub's translated permission names
// (they showed in English in every language).
const PERM_LABEL_KEYS = {
  USE_APPLICATION_COMMANDS: "svh.p_USE_APPLICATION_COMMANDS",
  CHANGE_NICKNAME: "svh.p_CHANGE_NICKNAME",
};

function permLabel(t, key) {
  return PERM_LABEL_KEYS[key] ? t(PERM_LABEL_KEYS[key]) : t(PERM_LABELS[key] || key);
}

const EVERYONE_LOCKED_KEYS = new Set([
  "ADMINISTRATOR",
  "MANAGE_ROLES",
  "MANAGE_GUILD",
  "MANAGE_CHANNELS",
  "KICK_MEMBERS",
  "BAN_MEMBERS",
  "MODERATE_MEMBERS",
]);

function colorToHex(color) {
  const n = Math.max(0, Math.min(0xffffff, Number(color) || 0));
  return `#${n.toString(16).padStart(6, "0")}`;
}

/** Colour 0 means "no colour": a neutral dot, not a black one on the dark glass. */
function roleDotColor(color) {
  return Number(color) > 0 ? colorToHex(color) : "var(--text-muted, rgba(235, 238, 255, 0.45))";
}

function hexToColor(hex) {
  const cleaned = String(hex || "").replace("#", "").trim();
  const n = parseInt(cleaned, 16);
  return Number.isFinite(n) ? n : 0;
}

/**
 * Owner roles manager, list / create / edit / delete + member assign.
 */
/** Editor draft of a role (also set right on click, see pickRole). */
function draftOfRole(role, editableKeys) {
  return {
    name: role.name,
    color: role.color ?? 0,
    hoist: Boolean(role.hoist),
    mentionable: Boolean(role.mentionable),
    flags: permissionsToFlagMap(role.permissions, editableKeys),
  };
}

/** `embedded` (server menu v2): the Roller page of the Server Settings desk (no scrim, no close). */
export default function ServerRolesModal({ server, onClose, onRolesChanged, embedded = false }) {
  const t = useT();
  const [roles, setRoles] = useState(server?.roles || []);
  const [editableKeys, setEditableKeys] = useState(Object.keys(PERM_LABELS));
  const [members, setMembers] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [tab, setTab] = useState("roles"); // roles | members
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState(null);
  const [dragRoleId, setDragRoleId] = useState(null);
  const [dragOverRoleId, setDragOverRoleId] = useState(null);
  const [loading, setLoading] = useState(true);
  useEscapeClose(onClose, { enabled: !embedded && !busy });

  const { customRoles, everyoneRole } = useMemo(() => {
    const sorted = [...roles].sort((a, b) => (b.position || 0) - (a.position || 0));
    return {
      customRoles: sorted.filter((r) => !r.isEveryone),
      everyoneRole: sorted.find((r) => r.isEveryone) || null,
    };
  }, [roles]);

  const selected = useMemo(
    () => roles.find((r) => r.id === selectedId) || null,
    [roles, selectedId]
  );

  const load = async ({ silent = false } = {}) => {
    if (!server?.id) return;
    setError("");
    if (!silent) setLoading(true);
    try {
      const [rolesRes, membersRes] = await Promise.all([
        getServerRoles(server.id),
        getServerMembers(server.id),
      ]);
      const nextRoles = rolesRes?.roles || [];
      setRoles(nextRoles);
      if (rolesRes?.editablePermissions?.length) setEditableKeys(rolesRes.editablePermissions);
      setMembers(membersRes?.members || []);
      onRolesChanged?.(nextRoles);
      if (!selectedId && nextRoles.length) {
        const firstCustom = nextRoles.find((r) => !r.isEveryone) || nextRoles[0];
        setSelectedId(firstCustom.id);
      }
    } catch (err) {
      setError(err?.message || t("Something went wrong."));
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [server?.id]);

  // The new role's draft goes in with the selection: clearing it first painted the
  // "Select a role" empty state for a frame on every click (owner report, Dec 2026:
  // flicker when picking a role).
  const pickRole = (role) => {
    if (!role) return;
    setSelectedId(role.id);
    setDraft(draftOfRole(role, editableKeys));
  };

  useEffect(() => {
    if (!selected) {
      // "Rol oluştur" clears the selection and sets a new draft in the same click: keep it
      // (the first click used to land on "Select a role").
      setDraft((d) => (d?.isNew ? d : null));
      return;
    }
    setDraft(draftOfRole(selected, editableKeys));
  }, [selected?.id, selected?.permissions, selected?.name, selected?.color, editableKeys]);

  const startCreate = () => {
    setSelectedId(null);
    setTab("roles");
    setDraft({
      name: "",
      color: 0x5865f2,
      hoist: false,
      mentionable: false,
      flags: Object.fromEntries(editableKeys.map((k) => [k, k === "VIEW_CHANNEL" || k === "SEND_MESSAGES" || k === "CONNECT" || k === "SPEAK"])),
      isNew: true,
    });
  };

  const saveDraft = async () => {
    if (!draft || !server?.id) return;
    if (!draft.isNew && selected && !canEditServerRole(server, selected)) {
      setError(t("You cannot edit a role at or above your highest role."));
      return;
    }
    const name = draft.name.trim();
    if (!name) {
      setError(t("Role name is required."));
      return;
    }
    setBusy(true);
    setError("");
    try {
      if (draft.isNew) {
        const { role, roles: serverRoles } = await createServerRole(server.id, {
          name,
          color: draft.color,
          hoist: draft.hoist,
          mentionable: draft.mentionable,
          permissions: draft.flags,
        });
        // New roles start at the bottom and the others move up one: take the server's
        // full list when it comes back.
        setRoles((prev) => {
          const base = Array.isArray(serverRoles) && serverRoles.length ? serverRoles : [...prev.filter((r) => r.id !== role.id), role];
          const next = [...base].sort((a, b) => (b.position || 0) - (a.position || 0));
          onRolesChanged?.(next);
          return next;
        });
        setSelectedId(role.id);
      } else if (selected) {
        const patch = {
          color: draft.color,
          hoist: draft.hoist,
          mentionable: draft.mentionable,
          permissions: draft.flags,
        };
        if (!selected.isEveryone) patch.name = name;
        const { role } = await updateServerRole(server.id, selected.id, patch);
        setRoles((prev) => {
          const next = prev.map((r) => (r.id === role.id ? role : r));
          onRolesChanged?.(next);
          return next;
        });
      }
    } catch (err) {
      setError(err?.message || t("Something went wrong."));
    } finally {
      setBusy(false);
    }
  };

  const removeRole = async () => {
    if (!selected || selected.isEveryone || !server?.id) return;
    const ok = await confirmAction({
      message: t("Delete role {name}?", { name: selected.name }),
      confirmLabel: t("Delete"),
      cancelLabel: t("Cancel"),
    });
    if (!ok) return;
    setBusy(true);
    setError("");
    try {
      await deleteServerRole(server.id, selected.id);
      setRoles((prev) => {
        const next = prev.filter((r) => r.id !== selected.id);
        onRolesChanged?.(next);
        return next;
      });
      setSelectedId(null);
      setDraft(null);
    } catch (err) {
      setError(err?.message || t("Something went wrong."));
    } finally {
      setBusy(false);
    }
  };

  const toggleMemberRole = async (member, roleId, hasRole) => {
    if (!server?.id || !member?.userId || !roleId) return;
    setError("");
    try {
      if (hasRole) await removeMemberRole(server.id, member.userId, roleId);
      else await assignMemberRole(server.id, member.userId, roleId);
      setMembers((prev) =>
        prev.map((m) => {
          if (m.userId !== member.userId) return m;
          const roleIds = new Set(m.roleIds || []);
          if (hasRole) roleIds.delete(roleId);
          else roleIds.add(roleId);
          const highestPosition = [...roleIds].reduce((top, id) => {
            const role = roles.find((r) => r.id === id);
            return Math.max(top, Number(role?.position) || 0);
          }, 0);
          return { ...m, roleIds: [...roleIds], highestPosition };
        })
      );
    } catch (err) {
      setError(err?.message || t("Something went wrong."));
    }
  };

  const assignableRoles = roles.filter((r) => isAssignableServerRole(server, r));
  const selectedEditable = Boolean(draft?.isNew) || canEditServerRole(server, selected);
  const permLocked = (key) => {
    if (!selectedEditable) return true;
    if (selected?.isEveryone && !draft?.isNew && EVERYONE_LOCKED_KEYS.has(key)) return true;
    return !canGrantServerPermission(server, key);
  };

  const reorderCustomRoles = async (fromId, toId) => {
    if (!server?.id || !fromId || !toId || fromId === toId) return;
    const list = customRoles.slice();
    const fromIdx = list.findIndex((r) => r.id === fromId);
    const toIdx = list.findIndex((r) => r.id === toId);
    if (fromIdx < 0 || toIdx < 0) return;

    const [moved] = list.splice(fromIdx, 1);
    list.splice(toIdx, 0, moved);

    const prevById = new Map(customRoles.map((r) => [r.id, r.position || 0]));
    const actorPos = serverHighestPosition(server);
    const nextCustom = list.map((role, index) => {
      let position = list.length - index;
      if (!serverIsOwner(server) && Number.isFinite(actorPos)) {
        position = Math.min(position, Math.max(0, actorPos - 1));
      }
      return { ...role, position };
    });
    const nextRoles = everyoneRole ? [...nextCustom, everyoneRole] : nextCustom;

    setRoles(nextRoles);
    onRolesChanged?.(nextRoles);

    const changed = nextCustom.filter((role) => (prevById.get(role.id) || 0) !== role.position);
    const toSave = changed.filter((role) => {
      const original = customRoles.find((r) => r.id === role.id);
      return canEditServerRole(server, original);
    });
    if (!toSave.length) return;

    setBusy(true);
    setError("");
    try {
      // One request for the whole order (the server keeps roles above you in place).
      const { roles: saved } = await reorderServerRoles(server.id, list.map((r) => r.id));
      if (Array.isArray(saved) && saved.length) {
        const sorted = [...saved].sort((a, b) => (b.position || 0) - (a.position || 0));
        setRoles(sorted);
        onRolesChanged?.(sorted);
      }
    } catch (err) {
      setError(err?.message || t("Something went wrong."));
      load();
    } finally {
      setBusy(false);
    }
  };

  if (typeof document === "undefined") return null;

  const card = (
      <motion.div
        className={`server-modal server-roles-modal${tab === "members" ? " is-members" : ""}${embedded ? " is-embedded" : ""}`}
        initial={embedded ? false : { scale: 0.94, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.94, opacity: 0 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="server-roles-header">
          <div>
            <h3>{t("Roles")}</h3>
            <p className="server-modal-lead" style={{ marginBottom: 0 }}>
              {t("Create roles, set permissions, and assign them to members.")}
            </p>
          </div>
          {embedded ? null : (
          <button type="button" className="icon-btn" onClick={onClose} title={t("Close")} aria-label={t("Close")}>
            <X size={18} />
          </button>
          )}
        </div>

        <div className="server-roles-tabs" role="tablist">
          <button
            type="button"
            className={`server-roles-tab ${tab === "roles" ? "active" : ""}`}
            onClick={() => setTab("roles")}
          >
            <Shield size={14} />
            {t("Roles")}
          </button>
          <button
            type="button"
            className={`server-roles-tab ${tab === "members" ? "active" : ""}`}
            onClick={() => setTab("members")}
          >
            <Users size={14} />
            {t("Members")}
          </button>
        </div>

        {error && <p className="server-modal-error">{error}</p>}

        {loading ? (
          <div className="server-roles-layout" aria-busy="true">
            <div className="server-roles-list">
              <BlockListSkeleton count={6} label={t("Loading…")} />
            </div>
            <div className="server-roles-editor">
              <DetailPaneSkeleton label={t("Loading…")} />
            </div>
          </div>
        ) : tab === "roles" ? (
          <div className="server-roles-layout">
            <div className="server-roles-list">
              <button type="button" className="server-primary-btn server-roles-create" onClick={startCreate}>
                <Plus size={14} />
                {t("Create role")}
              </button>
              <ul>
                {customRoles.map((role) => (
                  <li
                    key={role.id}
                    className={`server-role-row-wrap${dragRoleId === role.id ? " is-dragging" : ""}${dragOverRoleId === role.id ? " is-drag-over" : ""}`}
                    draggable={!busy && canEditServerRole(server, role)}
                    onDragStart={(e) => {
                      hapticImpactMedium();
                      setDragRoleId(role.id);
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", role.id);
                    }}
                    onDragEnd={() => {
                      setDragRoleId(null);
                      setDragOverRoleId(null);
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      if (!canEditServerRole(server, role)) return;
                      if (dragRoleId && dragRoleId !== role.id) setDragOverRoleId(role.id);
                    }}
                    onDragLeave={() => {
                      if (dragOverRoleId === role.id) setDragOverRoleId(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      const fromId = e.dataTransfer.getData("text/plain") || dragRoleId;
                      setDragRoleId(null);
                      setDragOverRoleId(null);
                      if (!canEditServerRole(server, role)) return;
                      reorderCustomRoles(fromId, role.id);
                    }}
                  >
                    <button
                      type="button"
                      className={`server-role-item ${selectedId === role.id && !draft?.isNew ? "active" : ""}`}
                      onClick={() => pickRole(role)}
                    >
                      <span className="server-role-dot" style={{ background: roleDotColor(role.color) }} />
                      <span>{role.name}</span>
                    </button>
                  </li>
                ))}
                {everyoneRole && (
                  <li key={everyoneRole.id} className="server-role-row-wrap server-role-everyone">
                    <button
                      type="button"
                      className={`server-role-item ${selectedId === everyoneRole.id && !draft?.isNew ? "active" : ""}`}
                      onClick={() => pickRole(everyoneRole)}
                    >
                      <span className="server-role-dot" style={{ background: roleDotColor(everyoneRole.color) }} />
                      <span>{everyoneRole.name}</span>
                    </button>
                  </li>
                )}
              </ul>
            </div>

            <div className="server-roles-editor">
              {!draft ? (
                /* UI audit #86: a real empty state, not one grey line. */
                customRoles.length === 0 ? (
                  <EmptyState
                    icon={Shield}
                    title={t("No roles yet")}
                    body={t("Roles group permissions, like moderators who can remove messages. Create one and give it to members.")}
                    primary={{ label: t("Create role"), action: startCreate, icon: Plus }}
                  />
                ) : (
                  <EmptyState
                    compact
                    icon={Shield}
                    title={t("Select a role")}
                    body={t("Select a role to edit, or create a new one.")}
                  />
                )
              ) : (
                <>
                  {!selectedEditable && !draft.isNew ? (
                    <p className="server-empty-hint">
                      {t("You cannot edit a role at or above your highest role.")}
                    </p>
                  ) : null}
                  <label className="server-field">
                    <span>{t("Role name")}</span>
                    <input
                      value={draft.name}
                      onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))}
                      maxLength={100}
                      disabled={selected?.isEveryone && !draft.isNew}
                      readOnly={!selectedEditable}
                      autoFocus={Boolean(draft.isNew)}
                    />
                  </label>

                  {selected?.isEveryone && !draft.isNew ? null : (<>
                  <div className="server-field">
                    <span>{t("Color")}</span>
                    <div className="server-role-colors">
                      {PRESET_COLORS.map((c) => (
                        <button
                          key={c}
                          type="button"
                          className={`server-role-color ${draft.color === c ? "active" : ""}`}
                          style={{ background: colorToHex(c) }}
                          onClick={() => setDraft((d) => ({ ...d, color: c }))}
                          disabled={!selectedEditable}
                          aria-label={colorToHex(c)}
                        />
                      ))}
                      <input
                        type="color"
                        value={colorToHex(draft.color)}
                        onChange={(e) => setDraft((d) => ({ ...d, color: hexToColor(e.target.value) }))}
                        disabled={!selectedEditable}
                        title={t("Custom color")}
                      />
                    </div>
                  </div>

                  <label className="server-check">
                    <GlassCheckbox
                      checked={draft.hoist}
                      disabled={!selectedEditable}
                      onChange={(e) => setDraft((d) => ({ ...d, hoist: e.target.checked }))}
                    />
                    <span>{t("Display role members separately")}</span>
                  </label>
                  <label className="server-check">
                    <GlassCheckbox
                      checked={draft.mentionable}
                      disabled={!selectedEditable}
                      onChange={(e) => setDraft((d) => ({ ...d, mentionable: e.target.checked }))}
                    />
                    <span>{t("Allow anyone to @mention this role")}</span>
                  </label>
                  </>)}

                  <div className="server-field">
                    <span>{t("Permissions")}</span>
                    <ul className="server-perm-list">
                      {editableKeys.map((key) => (
                        <li key={key} className="server-perm-row">
                          <label className="server-perm-label">
                            <GlassCheckbox
                              checked={Boolean(draft.flags?.[key])}
                              disabled={!selectedEditable || permLocked(key)}
                              onChange={(e) => {
                                const checked = e.target.checked;
                                setDraft((d) => {
                                  const next = { ...(d.flags || {}) };
                                  if (key === "ADMINISTRATOR") {
                                    // Admin is a master switch, mirror Discord's "all permissions".
                                    for (const k of editableKeys) next[k] = checked;
                                  } else {
                                    next[key] = checked;
                                    if (!checked) next.ADMINISTRATOR = false;
                                  }
                                  return { ...d, flags: next };
                                });
                              }}
                            />
                            <span className="server-perm-text">{permLabel(t, key)}</span>
                          </label>
                        </li>
                      ))}
                    </ul>
                  </div>

                  <div className="server-modal-actions">
                    {selected && !selected.isEveryone && !draft.isNew && (
                      <button type="button" className="server-danger-btn" onClick={removeRole} disabled={busy || !selectedEditable}>
                        <Trash2 size={14} />
                        {t("Delete role")}
                      </button>
                    )}
                    {embedded ? null : (
                    <button type="button" className="server-ghost-btn" onClick={onClose} disabled={busy}>
                      {t("Cancel")}
                    </button>
                    )}
                    <button type="button" className="server-primary-btn" onClick={saveDraft} disabled={busy || !selectedEditable}>
                      {busy ? t("Please wait...") : draft.isNew ? t("Create") : t("Save")}
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        ) : (
          <ServerMemberRoleAssign
            server={server}
            members={members}
            assignableRoles={assignableRoles}
            allRoles={roles}
            busy={busy}
            onToggleRole={async (member, roleId, hasRole) => {
              try {
                await toggleMemberRole(member, roleId, hasRole);
              } catch (err) {
                setError(err?.message || t("Something went wrong."));
                throw err;
              }
            }}
          />
        )}
      </motion.div>
  );

  if (embedded) return card;

  return createPortal(
    <motion.div
      className="server-modal-overlay"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
    >
      {card}
    </motion.div>,
    document.body
  );
}
