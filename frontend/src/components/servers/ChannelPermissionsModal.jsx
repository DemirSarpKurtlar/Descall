import { useEffect, useMemo, useRef, useState } from "react";
import useModalFocus from "../../hooks/useModalFocus";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { Check, Minus, Search, Shield, UserPlus, X, Trash2 } from "../ui/Icon.jsx";
import { useT } from "../../context/LocaleContext";
import { channelDisplayName } from "../../lib/serverL10n.js";
import { overridesView } from "../../lib/channelOverridesView";
import { resolveDisplayName } from "../../lib/userProfile";
import { searchPermTargets } from "../../lib/permTargetSearch.js";
import {
  getChannelOverrides,
  putChannelOverride,
  deleteChannelOverride,
  getServerRoles,
  getServerMembers,
} from "../../api/servers";
import { BlockListSkeleton, DetailPaneSkeleton } from "../ui/Skeleton";
import EmptyState from "../ui/EmptyState";
import { permLabel as permLabelOf } from "../../lib/permissionLabels";

const PERM_LABELS = {
  VIEW_CHANNEL: "View channel",
  SEND_MESSAGES: "Send messages",
  MANAGE_MESSAGES: "Manage messages",
  CREATE_INSTANT_INVITE: "Create invite",
  MENTION_EVERYONE: "Mention @everyone",
  ATTACH_FILES: "Attach files",
  EMBED_LINKS: "Embed links",
  ADD_REACTIONS: "Add reactions",
  READ_MESSAGE_HISTORY: "Read message history",
  CONNECT: "Join voice",
  SPEAK: "Speak",
  REQUEST_TO_SPEAK: "Request to Speak",
  PRIORITY_SPEAKER: "Priority speaker",
  STREAM: "Video / stream",
  MUTE_MEMBERS: "Mute members",
  DEAFEN_MEMBERS: "Deafen members",
  MOVE_MEMBERS: "Move members",
};

const TRI_STATES = [
  { state: "allow", labelKey: "Allow", Icon: Check },
  { state: "inherit", labelKey: "Inherit", Icon: Minus },
  { state: "deny", labelKey: "Deny", Icon: X },
];

function stateFromOverride(override, key) {
  if (!override) return "inherit";
  if (override.allow?.[key]) return "allow";
  if (override.deny?.[key]) return "deny";
  return "inherit";
}

/**
 * Channel access menu, role/member allow/deny/inherit overrides.
 */
export default function ChannelPermissionsModal({ server, channel, onClose }) {
  const t = useT();
  const dialogRef = useRef(null);
  useModalFocus(true, dialogRef);
  const [roles, setRoles] = useState([]);
  const [members, setMembers] = useState([]);
  const [editableKeys, setEditableKeys] = useState([]);
  const [overrides, setOverrides] = useState([]);
  const [selectedKey, setSelectedKey] = useState(null); // `role:id` | `member:id`
  const [draft, setDraft] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [addQuery, setAddQuery] = useState("");
  const [addActive, setAddActive] = useState(0);
  const addOpenRef = useRef(false);
  addOpenRef.current = addOpen;
  const [loading, setLoading] = useState(true);
  const [inheritedFrom, setInheritedFrom] = useState(null); // category id when synced
  const inheritedCategory = inheritedFrom
    ? (server?.channels || []).find((c) => String(c.id) === String(inheritedFrom)) || null
    : null;

  const load = async ({ silent = false } = {}) => {
    if (!server?.id || !channel?.id) return;
    setError("");
    if (!silent) setLoading(true);
    try {
      const [ov, rolesRes, membersRes] = await Promise.all([
        getChannelOverrides(server.id, channel.id),
        getServerRoles(server.id),
        getServerMembers(server.id),
      ]);
      // Synced child (no own rules): show the category's rules as inherited (server audit P5).
      const view = await overridesView(ov, {
        parentId: channel?.parentId || channel?.parent_id || null,
        isCategory: channel?.type === "category",
        fetchParent: (id) => getChannelOverrides(server.id, id),
      });
      setInheritedFrom(view.synced ? view.parentId || "" : null);
      setOverrides(view.rows);
      setEditableKeys(ov?.editableKeys || Object.keys(PERM_LABELS));
      const loadedRoles = rolesRes?.roles?.length ? rolesRes.roles : server?.roles || [];
      setRoles(loadedRoles);
      setMembers(membersRes?.members || []);
      if (!selectedKey) {
        const everyone = loadedRoles.find((r) => r.isEveryone || r.is_everyone);
        if (everyone) setSelectedKey(`role:${everyone.id}`);
      }
    } catch (err) {
      setError(err.message || t("Failed to load"));
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [server?.id, channel?.id]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "Escape") return;
      // Esc closes the open "Rol veya üye ekle" list first, then the dialog.
      if (addOpenRef.current) {
        setAddOpen(false);
        return;
      }
      onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const selected = useMemo(() => {
    if (!selectedKey) return null;
    const [kind, id] = selectedKey.split(":");
    if (kind === "role") {
      const role = roles.find((r) => r.id === id);
      if (!role) return null;
      return { kind: "role", id, label: role.name, role };
    }
    const member = members.find((m) => m.userId === id);
    if (!member) return null;
    return {
      kind: "member",
      id,
      label: resolveDisplayName(member) || member.username || "User",
      member,
    };
  }, [selectedKey, roles, members]);

  const currentOverride = useMemo(() => {
    if (!selected) return null;
    return (
      overrides.find(
        (o) => o.targetType === selected.kind && String(o.targetId) === String(selected.id)
      ) || null
    );
  }, [overrides, selected]);

  useEffect(() => {
    if (!selected) {
      setDraft({});
      return;
    }
    const next = {};
    for (const key of editableKeys) {
      next[key] = stateFromOverride(currentOverride, key);
    }
    setDraft(next);
  }, [selected, currentOverride, editableKeys]);

  const targetsOnList = useMemo(() => {
    const items = [];
    for (const role of roles) {
      const has = overrides.some(
        (o) => o.targetType === "role" && String(o.targetId) === String(role.id)
      );
      if (has || role.isEveryone || role.is_everyone) {
        items.push({
          key: `role:${role.id}`,
          kind: "role",
          label: role.name,
          color: role.color,
          pinned: Boolean(role.isEveryone || role.is_everyone),
        });
      }
    }
    for (const m of members) {
      const has = overrides.some(
        (o) => o.targetType === "member" && String(o.targetId) === String(m.userId)
      );
      if (has) {
        items.push({
          key: `member:${m.userId}`,
          kind: "member",
          label: resolveDisplayName(m) || m.username || "User",
        });
      }
    }
    return items;
  }, [roles, members, overrides]);

  const addableRoles = roles.filter(
    (r) => !targetsOnList.some((item) => item.key === `role:${r.id}`)
  );
  const addableMembers = members.filter(
    (m) => !targetsOnList.some((item) => item.key === `member:${m.userId}`)
  );
  // "Rol veya üye ekle" search (owner request 17 Dec 2026): roles first, then members, Turkish fold.
  const addHits = useMemo(
    () => searchPermTargets({ roles: addableRoles, members: addableMembers, query: addQuery, nameOf: (m) => resolveDisplayName(m) || m.username, limit: 50 }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [addQuery, roles, members, targetsOnList]
  );
  const addOptions = useMemo(
    () => [
      ...addHits.roles.map((r) => ({ key: `role:${r.id}`, kind: "role", role: r })),
      ...addHits.members.map((m) => ({ key: `member:${m.userId}`, kind: "member", member: m })),
    ],
    [addHits]
  );
  useEffect(() => {
    setAddActive(0);
  }, [addQuery, addOpen]);
  const pickTarget = (key) => {
    setSelectedKey(key);
    setAddOpen(false);
    setAddQuery("");
  };
  const onAddKeyDown = (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setAddActive((i) => Math.min(addOptions.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setAddActive((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const opt = addOptions[addActive];
      if (opt) pickTarget(opt.key);
    }
  };
  useEffect(() => {
    if (!addOpen) return;
    const el = dialogRef.current?.querySelector(`[data-add-index="${addActive}"]`);
    el?.scrollIntoView?.({ block: "nearest" });
  }, [addActive, addOpen]);

  const save = async () => {
    if (!selected || !server?.id || !channel?.id) return;
    setBusy(true);
    setError("");
    try {
      const permissions = {};
      for (const key of editableKeys) {
        const v = draft[key] || "inherit";
        if (v === "allow") permissions[key] = "allow";
        else if (v === "deny") permissions[key] = "deny";
      }
      await putChannelOverride(server.id, channel.id, {
        targetType: selected.kind,
        targetId: selected.id,
        permissions,
      });
      await load({ silent: true });
    } catch (err) {
      setError(err.message || t("Failed to save"));
    } finally {
      setBusy(false);
    }
  };

  const clearOverride = async () => {
    if (!selected || selected.role?.isEveryone || selected.role?.is_everyone) return;
    setBusy(true);
    setError("");
    try {
      await deleteChannelOverride(server.id, channel.id, selected.kind, selected.id);
      setSelectedKey(null);
      await load({ silent: true });
    } catch (err) {
      setError(err.message || t("Failed to save"));
    } finally {
      setBusy(false);
    }
  };

  if (typeof document === "undefined") return null;

  return createPortal(
    <motion.div
      className="server-modal-overlay"
      role="presentation"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.15 }}
      onClick={onClose}
    >
      <motion.div
        ref={dialogRef}
        className="server-modal server-channel-perms-modal"
        role="dialog"
        aria-modal="true"
        aria-label={t("Channel access")}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.15 }}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="server-modal-head">
          <div>
            <h2>{t("Channel access")}</h2>
            <p className="server-modal-sub">
              {channel?.type === "category" ? channelDisplayName(channel) : `#${channelDisplayName(channel)}`} · {t("Role or member overrides")}
            </p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t("Close")}>
            <X size={18} />
          </button>
        </header>

        {error ? <p className="server-modal-error">{error}</p> : null}
        {!loading && inheritedFrom !== null ? (
          <p className="server-modal-sub chperm-synced-note" role="status">
            {t("chperm.syncedWith", { name: inheritedCategory?.name || t("chperm.category") })}
          </p>
        ) : null}

        {loading ? (
          <div className="server-channel-perms-layout" aria-busy="true">
            <aside className="server-channel-perms-targets">
              <BlockListSkeleton count={5} label={t("Loading…")} />
            </aside>
            <div className="server-channel-perms-editor">
              <DetailPaneSkeleton label={t("Loading…")} />
            </div>
          </div>
        ) : (
          <>
        <div className="server-channel-perms-layout">
          <aside className="server-channel-perms-targets">
            <div className="server-channel-perms-targets-head">
              <span>{t("Overrides")}</span>
            </div>
            {/* UI audit #123: a labelled add button, not a lone icon. */}
            <button
              type="button"
              className="server-ghost-btn server-channel-perms-add-btn"
              aria-expanded={addOpen}
              onClick={() => {
                setAddOpen((v) => !v);
                setAddQuery("");
              }}
            >
              <UserPlus size={15} />
              <span>{t("Add role or member")}</span>
            </button>
            {addOpen && (
              <div className="server-channel-perms-add" role="dialog" aria-label={t("Add role or member")}>
                <label className="chperm-add-search">
                  <Search size={14} aria-hidden="true" />
                  <input
                    autoFocus
                    type="text"
                    autoComplete="off"
                    spellCheck={false}
                    value={addQuery}
                    onChange={(e) => setAddQuery(e.target.value)}
                    onKeyDown={onAddKeyDown}
                    placeholder={t("chperm.searchTargets")}
                    aria-label={t("chperm.searchTargets")}
                    aria-controls="chperm-add-list"
                    aria-activedescendant={addOptions[addActive] ? `chperm-add-${addActive}` : undefined}
                    data-testid="chperm-add-search"
                  />
                </label>
                <div className="chperm-add-list" id="chperm-add-list" role="listbox">
                  {addHits.roles.length > 0 && <p>{t("Roles")}</p>}
                  {addHits.roles.map((r, i) => (
                    <button
                      key={r.id}
                      id={`chperm-add-${i}`}
                      type="button"
                      role="option"
                      aria-selected={addActive === i}
                      data-add-index={i}
                      className={`server-dropdown-item chperm-add-row${addActive === i ? " is-active" : ""}`}
                      onMouseEnter={() => setAddActive(i)}
                      onClick={() => pickTarget(`role:${r.id}`)}
                    >
                      <Shield size={14} style={r.color ? { color: `#${Number(r.color).toString(16).padStart(6, "0")}` } : undefined} />
                      <span className="chperm-add-name">{r.name}</span>
                    </button>
                  ))}
                  {addHits.members.length > 0 && <p>{t("Members")}</p>}
                  {addHits.members.map((m, j) => {
                    const i = addHits.roles.length + j;
                    const name = resolveDisplayName(m) || m.username;
                    return (
                      <button
                        key={m.userId}
                        id={`chperm-add-${i}`}
                        type="button"
                        role="option"
                        aria-selected={addActive === i}
                        data-add-index={i}
                        className={`server-dropdown-item chperm-add-row${addActive === i ? " is-active" : ""}`}
                        onMouseEnter={() => setAddActive(i)}
                        onClick={() => pickTarget(`member:${m.userId}`)}
                      >
                        <span className="chperm-add-av" aria-hidden="true">{String(name || "?").trim().charAt(0).toLocaleUpperCase("tr")}</span>
                        <span className="chperm-add-name">{name}</span>
                        {m.username && m.username !== name ? <span className="chperm-add-sub">@{m.username}</span> : null}
                      </button>
                    );
                  })}
                  {addHits.moreMembers > 0 ? (
                    <p className="chperm-add-more">{t("chperm.moreResults", { n: addHits.moreMembers })}</p>
                  ) : null}
                  {!addOptions.length && (
                    <p className="server-empty-hint">
                      {addQuery.trim() ? t("chperm.noResults") : t("Everyone already listed")}
                    </p>
                  )}
                </div>
              </div>
            )}
            <ul>
              {targetsOnList.map((item) => (
                <li key={item.key}>
                  <button
                    type="button"
                    className={`server-channel-perms-target ${selectedKey === item.key ? "active" : ""}`}
                    onClick={() => setSelectedKey(item.key)}
                  >
                    {item.kind === "role" ? <Shield size={14} /> : null}
                    <span>{item.label}</span>
                    {inheritedFrom !== null && overrides.some((o) => o.inherited && `${o.targetType}:${o.targetId}` === item.key) ? (
                      <span className="chperm-from-cat">{t("chperm.fromCategory")}</span>
                    ) : null}
                  </button>
                </li>
              ))}
            </ul>
          </aside>

          <div className="server-channel-perms-editor">
            {!selected ? (
              <EmptyState
                compact
                icon={Shield}
                title={t("Select a role or member")}
                body={t("Pick @everyone or add a role or member to change who can see and use this channel.")}
              />
            ) : (
              <>
                <div className="server-channel-perms-editor-head">
                  <h3>{selected.label}</h3>
                  {!(selected.role?.isEveryone || selected.role?.is_everyone) && (
                    <button
                      type="button"
                      className="server-ghost-btn danger"
                      disabled={busy}
                      onClick={clearOverride}
                    >
                      <Trash2 size={14} />
                      <span className="server-channel-perms-remove-label">{t("Remove override")}</span>
                    </button>
                  )}
                </div>
                <div className="server-channel-perms-rows">
                  {editableKeys.map((key) => (
                    <div key={key} className="server-channel-perms-row">
                      <span className="server-channel-perms-label">
                        {permLabelOf(t, key, PERM_LABELS[key])}
                      </span>
                      <div className="server-channel-perms-tri" role="group" aria-label={permLabelOf(t, key, PERM_LABELS[key])}>
                        {TRI_STATES.map(({ state, labelKey, Icon }) => (
                          <button
                            key={state}
                            type="button"
                            className={`server-perm-tri ${draft[key] === state ? `is-${state}` : ""}`}
                            aria-label={t(labelKey)}
                            title={t(labelKey)}
                            onClick={() => setDraft((d) => ({ ...d, [key]: state }))}
                          >
                            <Icon size={15} strokeWidth={2.4} aria-hidden />
                            <span className="server-perm-tri-text">{t(labelKey)}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>

        {selected ? (
          <footer className="server-modal-actions server-channel-perms-footer">
            <button type="button" className="server-ghost-btn" onClick={onClose}>
              {t("Cancel")}
            </button>
            <button
              type="button"
              className="server-primary-btn"
              disabled={busy}
              onClick={save}
            >
              {busy ? t("Please wait...") : t("Save")}
            </button>
          </footer>
        ) : null}
          </>
        )}
      </motion.div>
    </motion.div>,
    document.body
  );
}
