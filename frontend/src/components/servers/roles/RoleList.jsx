/* Roles v2 · left column: search, draggable roles with member counts, @everyone apart, hint. */
import { useMemo, useState } from "react";
import { Crown, GripVertical, Info, Plus, Search, Users } from "../../ui/Icon.jsx";
import { hapticImpactMedium } from "../../../lib/fluid/haptics";
import { foldTr } from "../../../lib/friendFilter.js";

import { bitsFromPermissions, PERM_BITS } from "../../../lib/serverPermissions";

export function roleDot(color) {
  const n = Number(color) || 0;
  return n > 0 ? `#${Math.max(0, Math.min(0xffffff, n)).toString(16).padStart(6, "0")}` : "var(--rv2-dot-none)";
}

function isAdminRole(role) {
  return (bitsFromPermissions(role?.permissions) & PERM_BITS.ADMINISTRATOR) === PERM_BITS.ADMINISTRATOR;
}

export default function RoleList({
  t,
  customRoles,
  everyoneRole,
  selectedId,
  isNew,
  counts,
  canCreate,
  canDrag,
  onPick,
  onCreate,
  onReorder,
}) {
  const [q, setQ] = useState("");
  const [dragId, setDragId] = useState(null);
  const [overId, setOverId] = useState(null);
  const needle = foldTr(q.trim());
  const shown = useMemo(
    () => (needle ? customRoles.filter((r) => foldTr(r.name).includes(needle)) : customRoles),
    [customRoles, needle]
  );
  const everyoneShown = everyoneRole && (!needle || foldTr("@everyone").includes(needle));

  const row = (role, draggable) => {
    const on = !isNew && String(selectedId) === String(role.id);
    return (
      <li
        key={role.id}
        className={`rv2-r-wrap${dragId === role.id ? " is-dragging" : ""}${overId === role.id ? " is-over" : ""}`}
        draggable={draggable}
        onDragStart={(e) => {
          hapticImpactMedium();
          setDragId(role.id);
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData("text/plain", String(role.id));
        }}
        onDragEnd={() => { setDragId(null); setOverId(null); }}
        onDragOver={(e) => {
          if (!dragId || !draggable) return;
          e.preventDefault();
          if (dragId !== role.id) setOverId(role.id);
        }}
        onDragLeave={() => { if (overId === role.id) setOverId(null); }}
        onDrop={(e) => {
          e.preventDefault();
          const from = e.dataTransfer.getData("text/plain") || dragId;
          setDragId(null);
          setOverId(null);
          if (draggable && from && String(from) !== String(role.id)) onReorder(from, role.id);
        }}
      >
        <button
          type="button"
          className={`rv2-r${on ? " is-on" : ""}`}
          aria-current={on ? "true" : undefined}
          onClick={() => onPick(role)}
          data-testid={`role-row-${role.isEveryone ? "everyone" : role.id}`}
        >
          {draggable ? (
            <span className="rv2-r-grip" aria-hidden="true" title={t("rperm.ui.dragHandle", { role: role.name })}>
              <GripVertical size={14} weight="bold" />
            </span>
          ) : <span className="rv2-r-grip is-empty" aria-hidden="true" />}
          <span className="rv2-r-dot" style={{ background: roleDot(role.color) }} aria-hidden="true" />
          <span className="rv2-r-name">{role.isEveryone ? "@everyone" : role.name}</span>
          {isAdminRole(role) ? <span className="rv2-r-crown" role="img" aria-label={t("rperm.p.ADMINISTRATOR.t")}><Crown size={13} weight="fill" /></span> : null}
          {counts ? (
            <span className="rv2-r-ct"><Users size={12} aria-hidden="true" />{counts(role)}</span>
          ) : null}
        </button>
      </li>
    );
  };

  return (
    <div className="rv2-roles">
      <div className="rv2-roles-h">
        <span>{t("rperm.ui.listHead", { n: customRoles.length })}</span>
        {canCreate ? (
          <button type="button" className="rv2-icon-btn" onClick={onCreate} title={t("rperm.ui.createRole")} aria-label={t("rperm.ui.createRole")} data-testid="role-create">
            <Plus size={15} weight="bold" />
          </button>
        ) : null}
      </div>
      <label className="rv2-search is-sm">
        <Search size={14} aria-hidden="true" />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("rperm.ui.searchRoles")} aria-label={t("rperm.ui.searchRoles")} autoComplete="off" spellCheck={false} />
      </label>
      <ul className="rv2-rl" aria-label={t("rperm.ui.listHead", { n: customRoles.length })}>
        {isNew ? (
          <li className="rv2-r-wrap">
            <span className="rv2-r is-on is-new"><span className="rv2-r-grip is-empty" /><span className="rv2-r-dot" style={{ background: "var(--rv2-brand)" }} /><span className="rv2-r-name">{t("rperm.ui.newRole")}</span></span>
          </li>
        ) : null}
        {shown.map((r) => row(r, canDrag(r) && !needle))}
        {needle && !shown.length && !everyoneShown ? <li className="rv2-empty">{t("rperm.ui.noRoleMatch")}</li> : null}
        {everyoneShown ? (
          <>
            <li className="rv2-sep" role="separator" />
            {row(everyoneRole, false)}
          </>
        ) : null}
      </ul>
      <div className="rv2-hint">
        <Info size={16} aria-hidden="true" />
        <div><b>{t("rperm.ui.hintTitle")}</b> {t("rperm.ui.hintBody")}</div>
      </div>
    </div>
  );
}

