import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import useModalFocus from "../../hooks/useModalFocus";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { Check, FolderOpen, Hash, Link2, Megaphone, Minus, Search, Trash2, Volume2, X } from "../ui/Icon.jsx";
import { useT } from "../../context/LocaleContext";
import { channelDisplayName } from "../../lib/serverL10n.js";
import { overridesView } from "../../lib/channelOverridesView";
import { resolveDisplayName } from "../../lib/userProfile";
import { searchPermTargets } from "../../lib/permTargetSearch.js";
import {
  draftToPermissions,
  effectiveOverride,
  groupKeys,
  overrideDraft,
  overrideKeysFromResponse,
  permDesc,
  permName,
  roleMemberCount,
  searchPermissionKeys,
} from "../../lib/permissionCatalog";
import {
  getChannelOverrides,
  putChannelOverride,
  deleteChannelOverride,
  getServerRoles,
  getServerMembers,
} from "../../api/servers";
import { BlockListSkeleton, DetailPaneSkeleton } from "../ui/Skeleton";
import EmptyState from "../ui/EmptyState";
import UnsavedChangesBar from "../ui/UnsavedChangesBar";
import { GroupHead, PermText } from "./roles/permUi";
import { roleDot } from "./roles/RoleList";
import "../../styles/roles-v2.css";

const TRI = [
  { state: "deny", key: "rperm.ui.chDeny", Icon: X },
  { state: "inherit", key: "rperm.ui.chInherit", Icon: Minus },
  { state: "allow", key: "rperm.ui.chAllow", Icon: Check },
];

function channelIcon(type) {
  if (type === "voice" || type === "stage") return Volume2;
  if (type === "category") return FolderOpen;
  if (type === "announcement") return Megaphone;
  return Hash;
}

const sameDraft = (a, b, keys) => keys.every((k) => (a?.[k] || "inherit") === (b?.[k] || "inherit"));

/**
 * Channel permissions (roles v2, draft A-4): who can do what in one channel or category, by
 * role or member. Same catalog language as the role editor (groups, one-line descriptions),
 * ✕ / – / ✓ per permission with a "Sonuç" line (allowed / blocked and where it comes from),
 * search in the add box and over the permissions, and the unsaved bar: switching target,
 * Esc or closing with edits shakes it instead of dropping them.
 */
export default function ChannelPermissionsModal({ server, channel, onClose, embedded = false, guardRef = null }) {
  const t = useT();
  const dialogRef = useRef(null);
  // Embedded = the İzinler pane of the channel settings window, which owns the focus trap,
  // Esc and the scrim; the unsaved bar guards leaving the pane through `guardRef`.
  useModalFocus(!embedded, dialogRef);
  const [roles, setRoles] = useState([]);
  const [memberCounts, setMemberCounts] = useState(null);
  const [members, setMembers] = useState([]);
  const [editableKeys, setEditableKeys] = useState([]);
  const [v2, setV2] = useState(false);
  const [overrides, setOverrides] = useState([]);
  const [selectedKey, setSelectedKey] = useState(null); // `role:id` | `member:id`
  const [pending, setPending] = useState(null); // a target added from search, not saved yet
  const [base, setBase] = useState({});
  const [draft, setDraft] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [addOpen, setAddOpen] = useState(false);
  const [addQuery, setAddQuery] = useState("");
  const [addActive, setAddActive] = useState(0);
  const [permQuery, setPermQuery] = useState("");
  const [alertTick, setAlertTick] = useState(0);
  const addOpenRef = useRef(false);
  addOpenRef.current = addOpen;
  const [loading, setLoading] = useState(true);
  const [inheritedFrom, setInheritedFrom] = useState(null); // category id when synced
  const inheritedCategory = inheritedFrom
    ? (server?.channels || []).find((c) => String(c.id) === String(inheritedFrom)) || null
    : null;

  const dirty = Boolean(selectedKey) && !sameDraft(base, draft, editableKeys);
  const dirtyRef = useRef(false);
  dirtyRef.current = dirty;
  const bump = useCallback(() => setAlertTick((n) => n + 1), []);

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
      const ks = overrideKeysFromResponse(ov);
      setEditableKeys(ks.keys);
      setV2(ks.v2);
      const loadedRoles = rolesRes?.roles?.length ? rolesRes.roles : server?.roles || [];
      setRoles(loadedRoles);
      setMemberCounts(rolesRes?.memberCounts || null);
      setMembers(membersRes?.members || []);
      if (!selectedKey) {
        const everyone = loadedRoles.find((r) => r.isEveryone || r.is_everyone);
        if (everyone) setSelectedKey(`role:${everyone.id}`);
      }
      return view.rows;
    } catch (err) {
      setError(err.message || t("Failed to load"));
      return null;
    } finally {
      if (!silent) setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [server?.id, channel?.id]);

  const guardedClose = useCallback(() => {
    if (dirtyRef.current) {
      bump();
      return;
    }
    onClose?.();
  }, [onClose, bump]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      // Esc closes the open "Rol veya üye ekle" list first, then the dialog (unless unsaved).
      if (addOpenRef.current) {
        setAddOpen(false);
        return;
      }
      if (!embedded) guardedClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [guardedClose, embedded]);

  // The window asks before another tab or a close: unsaved edits shake the bar and stay.
  useEffect(() => {
    if (!guardRef) return undefined;
    const fn = () => {
      if (dirtyRef.current) {
        bump();
        return false;
      }
      return true;
    };
    guardRef.current = fn;
    return () => {
      if (guardRef.current === fn) guardRef.current = null;
    };
  }, [guardRef, bump]);

  const selected = useMemo(() => {
    if (!selectedKey) return null;
    const [kind, id] = selectedKey.split(":");
    if (kind === "role") {
      const role = roles.find((r) => String(r.id) === id);
      if (!role) return null;
      return { kind: "role", id, label: role.isEveryone || role.is_everyone ? "@everyone" : role.name, role };
    }
    const member = members.find((m) => String(m.userId) === id);
    if (!member) return null;
    return { kind: "member", id, label: resolveDisplayName(member) || member.username || "User", member };
  }, [selectedKey, roles, members]);

  const currentOverride = useMemo(() => {
    if (!selected) return null;
    return overrides.find((o) => o.targetType === selected.kind && String(o.targetId) === String(selected.id)) || null;
  }, [overrides, selected]);

  // A new target (or reloaded rules) starts a fresh draft; local edits are never overwritten.
  useEffect(() => {
    if (!selected) {
      setBase({});
      setDraft({});
      return;
    }
    const next = overrideDraft(currentOverride, editableKeys);
    setBase(next);
    setDraft(next);
    setAlertTick(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected?.kind, selected?.id, currentOverride, editableKeys]);

  const isEveryoneRole = (r) => Boolean(r?.isEveryone || r?.is_everyone);
  const countOf = (role) => roleMemberCount(role, { memberCounts, members, memberCount: server?.memberCount });

  const targetsOnList = useMemo(() => {
    const items = [];
    const sortedRoles = [...roles].sort((a, b) => (isEveryoneRole(a) ? -1 : isEveryoneRole(b) ? 1 : (Number(b.position) || 0) - (Number(a.position) || 0)));
    for (const role of sortedRoles) {
      const has = overrides.some((o) => o.targetType === "role" && String(o.targetId) === String(role.id));
      if (has || isEveryoneRole(role) || pending === `role:${role.id}`) {
        items.push({ key: `role:${role.id}`, kind: "role", role, label: isEveryoneRole(role) ? "@everyone" : role.name });
      }
    }
    for (const m of members) {
      const has = overrides.some((o) => o.targetType === "member" && String(o.targetId) === String(m.userId));
      if (has || pending === `member:${m.userId}`) {
        items.push({ key: `member:${m.userId}`, kind: "member", member: m, label: resolveDisplayName(m) || m.username || "User" });
      }
    }
    return items;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roles, members, overrides, pending]);

  const listed = useMemo(() => new Set(targetsOnList.map((x) => x.key)), [targetsOnList]);
  // "Rol veya üye ekle" search (owner request 17 Dec 2026): roles first, then members, Turkish fold.
  const addHits = useMemo(
    () => searchPermTargets({
      roles: roles.filter((r) => !listed.has(`role:${r.id}`)),
      members: members.filter((m) => !listed.has(`member:${m.userId}`)),
      query: addQuery,
      nameOf: (m) => resolveDisplayName(m) || m.username,
      limit: 50,
    }),
    [addQuery, roles, members, listed]
  );
  const addOptions = useMemo(
    () => [
      ...addHits.roles.map((r) => ({ key: `role:${r.id}` })),
      ...addHits.members.map((m) => ({ key: `member:${m.userId}` })),
    ],
    [addHits]
  );
  useEffect(() => {
    setAddActive(0);
  }, [addQuery, addOpen]);

  const switchTo = (key) => {
    if (key === selectedKey) return true;
    if (dirty) {
      bump();
      return false;
    }
    setSelectedKey(key);
    return true;
  };
  const pickTarget = (key) => {
    if (!switchTo(key)) return;
    setPending(listed.has(key) ? null : key);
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
    if (!selected || !server?.id || !channel?.id || busy) return;
    setBusy(true);
    setError("");
    try {
      await putChannelOverride(server.id, channel.id, {
        targetType: selected.kind,
        targetId: selected.id,
        permissions: draftToPermissions(draft),
        ...(v2 ? { keysVersion: 2 } : {}),
      });
      setPending(null);
      await load({ silent: true });
    } catch (err) {
      setError(err.message || t("Failed to save"));
    } finally {
      setBusy(false);
    }
  };

  const reset = () => {
    setDraft(base);
    setAlertTick(0);
  };

  const clearOverride = async () => {
    if (!selected || isEveryoneRole(selected.role)) return;
    if (!currentOverride || currentOverride.inherited) {
      // Nothing stored for this target yet: just drop it from the list.
      setPending(null);
      setDraft(base);
      const everyone = roles.find(isEveryoneRole);
      setSelectedKey(everyone ? `role:${everyone.id}` : null);
      return;
    }
    setBusy(true);
    setError("");
    try {
      await deleteChannelOverride(server.id, channel.id, selected.kind, selected.id);
      const everyone = roles.find(isEveryoneRole);
      setSelectedKey(everyone ? `role:${everyone.id}` : null);
      await load({ silent: true });
    } catch (err) {
      setError(err.message || t("Failed to save"));
    } finally {
      setBusy(false);
    }
  };

  const groups = useMemo(() => groupKeys(editableKeys), [editableKeys]);
  const hits = useMemo(
    () => new Set(searchPermissionKeys(editableKeys, permQuery, (k) => ({ name: permName(t, k), desc: permDesc(t, k) }))),
    [editableKeys, permQuery, t]
  );
  const changedCount = editableKeys.filter((k) => (base[k] || "inherit") !== (draft[k] || "inherit")).length;
  const target = selected ? { kind: selected.kind, id: selected.id, role: selected.role, member: selected.member } : null;

  if (typeof document === "undefined") return null;

  const isCategory = channel?.type === "category";
  const chName = isCategory ? channelDisplayName(channel) : `#${channelDisplayName(channel)}`;
  const ChIcon = channelIcon(channel?.type);

  const permRow = (k) => {
    const state = draft[k] || "inherit";
    const changed = (base[k] || "inherit") !== state;
    const eff = target ? effectiveOverride({ key: k, target, roles, members, overrides, draft }) : null;
    return (
      <div key={k} className={`rv2-p${changed ? " is-changed" : ""}`} data-perm={k}>
        <PermText t={t} k={k} query={permQuery.trim()} changed={false}>
          {eff ? (
            <span className="cpv2-eff">
              {t("rperm.ui.chResult")} <b className={eff.allowed ? "" : "is-no"}>{eff.allowed ? t("rperm.ui.chAllowed") : t("rperm.ui.chDenied")}</b>
              {" · "}
              {eff.source === "admin" ? t("rperm.ui.chFromAdmin") : eff.source === "channel" ? t("rperm.ui.chSetHere") : t("rperm.ui.chFromRole")}
            </span>
          ) : null}
        </PermText>
        <div className="cpv2-tri" role="radiogroup" aria-label={permName(t, k)}>
          {TRI.map(({ state: s, key, Icon }) => (
            <button
              key={s}
              type="button"
              role="radio"
              aria-checked={state === s}
              className={`is-${s}${state === s ? " is-on" : ""}`}
              aria-label={t(key)}
              title={t(key)}
              disabled={busy}
              onClick={() => setDraft((d) => ({ ...d, [k]: s }))}
              data-testid={`tri-${k}-${s}`}
            >
              <Icon size={15} weight="bold" aria-hidden="true" />
            </button>
          ))}
        </div>
      </div>
    );
  };

  const inner = (
    <>
        <header className="cpv2-h">
          <span className="cpv2-h-ic" aria-hidden="true"><ChIcon size={20} /></span>
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2>{t("rperm.ui.chTitle", { channel: chName })}</h2>
            <p>{isCategory ? t("rperm.ui.chCatSub") : t("rperm.ui.chSub")}</p>
          </div>
          <button type="button" className="rv2-icon-btn is-lg" onClick={guardedClose} aria-label={t("Close")}>
            <X size={18} />
          </button>
        </header>

        {!loading && inheritedFrom !== null ? (
          <div className="cpv2-sync" role="status">
            <Link2 size={16} aria-hidden="true" />
            <span>{t("rperm.ui.chSynced", { category: inheritedCategory ? channelDisplayName(inheritedCategory) : t("chperm.category") })}</span>
          </div>
        ) : null}
        {error ? <p className="server-modal-error" style={{ margin: "10px 26px 0" }}>{error}</p> : null}

        {loading ? (
          <div className="cpv2-b" aria-busy="true">
            <aside className="cpv2-tl"><BlockListSkeleton count={5} label={t("Loading…")} /></aside>
            <div className="cpv2-tp"><DetailPaneSkeleton label={t("Loading…")} /></div>
          </div>
        ) : (
          <div className="cpv2-b">
            <aside className="cpv2-tl">
              <div className="cpv2-add">
                <label className="rv2-search">
                  <Search size={15} aria-hidden="true" />
                  <input
                    type="text"
                    autoComplete="off"
                    spellCheck={false}
                    value={addQuery}
                    onFocus={() => setAddOpen(true)}
                    onBlur={() => setAddOpen(false)}
                    onChange={(e) => { setAddQuery(e.target.value); setAddOpen(true); }}
                    onKeyDown={onAddKeyDown}
                    placeholder={t("chperm.searchTargets")}
                    aria-label={t("chperm.searchTargets")}
                    aria-expanded={addOpen}
                    aria-controls="chperm-add-list"
                    aria-activedescendant={addOpen && addOptions[addActive] ? `chperm-add-${addActive}` : undefined}
                    data-testid="chperm-add-search"
                  />
                </label>
                {addOpen ? (
                  <div className="cpv2-add-pop" id="chperm-add-list" role="listbox" aria-label={t("Add role or member")} onMouseDown={(e) => e.preventDefault()}>
                    {addHits.roles.length > 0 && <h6>{t("Roles")}</h6>}
                    {addHits.roles.map((r, i) => (
                      <button key={r.id} id={`chperm-add-${i}`} type="button" role="option" aria-selected={addActive === i} data-add-index={i}
                        className={`cpv2-add-row${addActive === i ? " is-active" : ""}`} onMouseEnter={() => setAddActive(i)} onClick={() => pickTarget(`role:${r.id}`)}>
                        <span className="rv2-r-dot" style={{ background: roleDot(r.color) }} aria-hidden="true" />
                        <span>{r.name}</span>
                      </button>
                    ))}
                    {addHits.members.length > 0 && <h6>{t("Members")}</h6>}
                    {addHits.members.map((m, j) => {
                      const i = addHits.roles.length + j;
                      const name = resolveDisplayName(m) || m.username;
                      return (
                        <button key={m.userId} id={`chperm-add-${i}`} type="button" role="option" aria-selected={addActive === i} data-add-index={i}
                          className={`cpv2-add-row${addActive === i ? " is-active" : ""}`} onMouseEnter={() => setAddActive(i)} onClick={() => pickTarget(`member:${m.userId}`)}>
                          <span className="cpv2-t-av" aria-hidden="true">{String(name || "?").trim().charAt(0).toLocaleUpperCase("tr")}</span>
                          <span>{name}</span>
                          {m.username && m.username !== name ? <small>@{m.username}</small> : null}
                        </button>
                      );
                    })}
                    {addHits.moreMembers > 0 ? <p className="cpv2-add-empty">{t("chperm.moreResults", { n: addHits.moreMembers })}</p> : null}
                    {!addOptions.length ? (
                      <p className="cpv2-add-empty">{addQuery.trim() ? t("chperm.noResults") : t("Everyone already listed")}</p>
                    ) : null}
                  </div>
                ) : null}
              </div>
              <h6>{t("rperm.ui.chRules")}</h6>
              {targetsOnList.map((item) => (
                <button key={item.key} type="button" className={`cpv2-t${selectedKey === item.key ? " is-on" : ""}`} onClick={() => { setAddOpen(false); switchTo(item.key); }} data-testid={`chperm-target-${item.key}`}>
                  {item.kind === "role" ? (
                    <span className="rv2-r-dot" style={{ background: roleDot(item.role.color) }} aria-hidden="true" />
                  ) : (
                    <span className="cpv2-t-av" aria-hidden="true">{String(item.label || "?").trim().charAt(0).toLocaleUpperCase("tr")}</span>
                  )}
                  <span className="n">{item.label}</span>
                  {inheritedFrom !== null && overrides.some((o) => o.inherited && `${o.targetType}:${o.targetId}` === item.key) ? (
                    <small>{t("chperm.fromCategory")}</small>
                  ) : item.kind === "role" ? (
                    <small>{t("rperm.ui.chMembersN", { n: countOf(item.role) })}</small>
                  ) : (
                    <small>{t("rperm.ui.chMember")}</small>
                  )}
                </button>
              ))}
            </aside>

            <div className="cpv2-tp">
              {!selected ? (
                <EmptyState compact title={t("Select a role or member")} body={t("Pick @everyone or add a role or member to change who can see and use this channel.")} />
              ) : (
                <>
                  <div className="cpv2-tp-h">
                    <b>{selected.label}</b>
                    {isEveryoneRole(selected.role) ? <span className="cpv2-pill">{t("rperm.ui.chAllMembers")}</span> : null}
                    <span className="cpv2-legend" aria-hidden="true">
                      <span className="is-deny"><X size={12} weight="bold" />{t("rperm.ui.chDeny")}</span>
                      <span><Minus size={12} weight="bold" />{t("rperm.ui.chInherit")}</span>
                      <span className="is-allow"><Check size={12} weight="bold" />{t("rperm.ui.chAllow")}</span>
                    </span>
                  </div>
                  <label className="rv2-search">
                    <Search size={15} aria-hidden="true" />
                    <input type="search" value={permQuery} onChange={(e) => setPermQuery(e.target.value)} placeholder={t("rperm.ui.chSearch")} aria-label={t("rperm.ui.chSearch")} autoComplete="off" spellCheck={false} />
                  </label>
                  {groups.map((g) => {
                    const shown = g.keys.filter((k) => hits.has(k));
                    if (!shown.length) return null;
                    return (
                      <section key={g.id} className="rv2-group">
                        <GroupHead t={t} group={g} showCount={false} />
                        {shown.map(permRow)}
                      </section>
                    );
                  })}
                  {permQuery.trim() && !hits.size ? <p className="rv2-empty">{t("rperm.ui.noResults", { q: permQuery.trim() })}</p> : null}
                  {!isEveryoneRole(selected.role) ? (
                    <div className="cpv2-tp-foot">
                      <button type="button" className="rv2-btn is-ghost" disabled={busy} onClick={clearOverride} data-testid="chperm-remove">
                        <Trash2 size={14} aria-hidden="true" />
                        {t("Remove override")}
                      </button>
                    </div>
                  ) : null}
                  <UnsavedChangesBar
                    show={dirty}
                    text={t("rperm.ui.chUnsaved")}
                    sub={t("rperm.ui.chUnsavedSub", { target: selected.label, n: changedCount })}
                    onReset={reset}
                    onSave={save}
                    saving={busy}
                    alertTick={alertTick}
                    onDiscard={reset}
                    testId="chperm-ubar"
                    labels={{ reset: t("rperm.ui.reset"), save: t("rperm.ui.save"), saving: t("rperm.ui.saving"), discard: t("rperm.ui.discard") }}
                  />
                </>
              )}
            </div>
          </div>
        )}
    </>
  );

  if (embedded) {
    return (
      <div
        ref={dialogRef}
        className="cpv2 is-embedded"
        role="region"
        aria-label={t("rperm.ui.chTitle", { channel: chName })}
        data-testid="channel-perms-v2"
      >
        {inner}
      </div>
    );
  }

  return createPortal(
    <motion.div
      className="server-modal-overlay"
      role="presentation"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.15 }}
      onClick={guardedClose}
    >
      <motion.div
        ref={dialogRef}
        className="server-modal server-channel-perms-modal cpv2"
        role="dialog"
        aria-modal="true"
        aria-label={t("rperm.ui.chTitle", { channel: chName })}
        data-testid="channel-perms-v2"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.15 }}
        onClick={(e) => e.stopPropagation()}
      >
        {inner}
      </motion.div>
    </motion.div>,
    document.body
  );
}
