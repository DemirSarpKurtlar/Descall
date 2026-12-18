/* Roles v2 · Üyeleri yönet tab: who has the role (remove), search to add (applies at once). */
import { useMemo, useState } from "react";
import { Avatar } from "../../ui/Avatar";
import { Search, UserMinus, UserPlus } from "../../ui/Icon.jsx";
import { searchPermTargets } from "../../../lib/permTargetSearch.js";

function nameOf(m) {
  return m?.nickname || m?.displayName || m?.username || "?";
}

export default function RoleMembersTab({ t, role, members, canAssign, busyIds, canActOn, onAdd, onRemove }) {
  const [q, setQ] = useState("");
  const [addQ, setAddQ] = useState("");
  const rid = String(role?.id);
  const holders = useMemo(() => (members || []).filter((m) => (m.roleIds || []).map(String).includes(rid)), [members, rid]);
  const others = useMemo(() => (members || []).filter((m) => !(m.roleIds || []).map(String).includes(rid)), [members, rid]);
  const shown = useMemo(() => (q.trim() ? searchPermTargets({ members: holders, query: q, nameOf, limit: 500 }).members : holders), [holders, q]);
  const addHits = useMemo(() => (addQ.trim() ? searchPermTargets({ members: others, query: addQ, nameOf, limit: 30 }).members : []), [others, addQ]);

  const memberRow = (m, action) => (
    <li key={m.userId} className="rv2-m">
      <Avatar name={nameOf(m)} size={32} user={{ id: m.userId, username: m.username, avatarUrl: m.avatarUrl }} imageUrl={m.avatarUrl || undefined} />
      <span className="rv2-m-name">{nameOf(m)}</span>
      {m.username && m.username !== nameOf(m) ? <span className="rv2-m-sub">@{m.username}</span> : null}
      <span className="rv2-sp" />
      {action}
    </li>
  );

  const addBtn = (m) => (
    <button type="button" className="rv2-btn is-sm" disabled={busyIds.has(String(m.userId)) || !canActOn(m)} onClick={() => onAdd(m)}>
      <UserPlus size={14} aria-hidden="true" /> {t("rperm.ui.addToRole")}
    </button>
  );
  const removeBtn = (m) => (
    <button type="button" className="rv2-btn is-sm is-ghost" disabled={busyIds.has(String(m.userId)) || !canActOn(m)} onClick={() => onRemove(m)} title={t("rperm.ui.removeFromRole")}>
      <UserMinus size={14} aria-hidden="true" /> {t("rperm.ui.removeFromRole")}
    </button>
  );

  return (
    <div className="rv2-members">
      {!canAssign ? <p className="rv2-info">{t("rperm.ui.cantAssign")}</p> : null}
      {canAssign ? (
        <div className="rv2-m-add">
          <label className="rv2-search">
            <UserPlus size={15} aria-hidden="true" />
            <input type="search" value={addQ} onChange={(e) => setAddQ(e.target.value)} placeholder={t("rperm.ui.addMembers")} aria-label={t("rperm.ui.addMembers")} autoComplete="off" spellCheck={false} data-testid="role-member-add" />
          </label>
          {addHits.length ? (
            <ul className="rv2-m-list is-add" aria-label={t("rperm.ui.addHead")}>
              {addHits.map((m) => memberRow(m, addBtn(m)))}
            </ul>
          ) : null}
        </div>
      ) : null}
      <div className="rv2-m-head">
        <span>{t("rperm.ui.membersHead", { n: holders.length })}</span>
        <label className="rv2-search is-sm">
          <Search size={14} aria-hidden="true" />
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("rperm.ui.searchMembers")} aria-label={t("rperm.ui.searchMembers")} autoComplete="off" spellCheck={false} />
        </label>
      </div>
      {shown.length ? (
        <ul className="rv2-m-list">
          {shown.map((m) => memberRow(m, canAssign ? removeBtn(m) : null))}
        </ul>
      ) : (
        <p className="rv2-empty">{t("rperm.ui.noMembers")}</p>
      )}
    </div>
  );
}
