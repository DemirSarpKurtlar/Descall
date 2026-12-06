import { useMemo, useState } from "react";
import {
  Search,
  Shield,
  Lock,
  Check,
  Crown,
  UserRound,
  Filter,
  X,
  Plus,
  Users,
} from "../ui/Icon.jsx";
import { useT } from "../../context/LocaleContext";
import { foldTr } from "../../lib/friendFilter.js";
import { Avatar } from "../ui/Avatar";
import { canActOnServerMember } from "../../lib/serverPermissions";
import { getUser } from "../../lib/storage";

function colorToHex(color) {
  const n = Math.max(0, Math.min(0xffffff, Number(color) || 0));
  return `#${n.toString(16).padStart(6, "0")}`;
}

/** Relative luminance (0 dark .. 1 light) of a role colour. */
function roleLuma(color) {
  const n = Math.max(0, Math.min(0xffffff, Number(color) || 0));
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
}

/** Swatch / badge fill: colour 0 means "no colour" (neutral), never black. */
function roleFill(color) {
  return Number(color) > 0 ? colorToHex(color) : "var(--text-muted, rgba(235, 238, 255, 0.45))";
}

/**
 * Text colour of a role, or undefined for the theme ink: no colour, and colours too dark
 * or too light to read on either theme (#101010, #ffffff) fall back to the ink.
 */
function roleInk(color) {
  if (!(Number(color) > 0)) return undefined;
  const l = roleLuma(color);
  return l < 0.06 || l > 0.85 ? undefined : colorToHex(color);
}

function memberLabel(member, t) {
  return member?.displayName || member?.username || member?.userId || t("Unknown");
}

/**
 * Member ↔ role assignment UI.
 * Primary interaction: inline role chips per member (works on mobile).
 * Secondary: by-role view to add/remove members for one role.
 */
export default function ServerMemberRoleAssign({
  server,
  members = [],
  assignableRoles = [],
  allRoles = [],
  busy = false,
  onToggleRole,
}) {
  const t = useT();
  const meId = getUser()?.id || null;
  const [view, setView] = useState("members"); // members | roles
  const [query, setQuery] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [selectedRoleId, setSelectedRoleId] = useState(assignableRoles[0]?.id || null);
  const [addQuery, setAddQuery] = useState("");
  const [pendingId, setPendingId] = useState(null);

  const roleById = useMemo(() => {
    const map = new Map();
    for (const role of allRoles || []) map.set(role.id, role);
    return map;
  }, [allRoles]);

  // Your own roles too (the owner can wear a colour role; others only roles below their
  // own top role without extra permissions, enforced by isAssignableServerRole).
  const canManageMember = (member) =>
    canActOnServerMember(server, member, meId) || Boolean(meId && member && String(member.userId) === String(meId));

  const sortedMembers = useMemo(() => {
    const q = foldTr(query.trim().replace(/^@/, ""));
    return [...(members || [])]
      .filter((m) => {
        if (roleFilter !== "all" && !(m.roleIds || []).includes(roleFilter)) return false;
        if (!q) return true;
        const hay = foldTr(`${m.displayName || ""} ${m.username || ""} ${m.nickname || ""}`);
        return hay.includes(q);
      })
      .sort((a, b) => {
        // Manageable members first, then name, avoids defaulting to a locked owner row.
        const am = canManageMember(a) ? 0 : 1;
        const bm = canManageMember(b) ? 0 : 1;
        if (am !== bm) return am - bm;
        return memberLabel(a, t).localeCompare(memberLabel(b, t));
      });
  }, [members, query, roleFilter, server, t, meId]);

  const selectedRole =
    assignableRoles.find((r) => r.id === selectedRoleId) || assignableRoles[0] || null;

  const membersWithSelectedRole = useMemo(() => {
    if (!selectedRole) return [];
    return [...(members || [])]
      .filter((m) => (m.roleIds || []).includes(selectedRole.id))
      .sort((a, b) => memberLabel(a, t).localeCompare(memberLabel(b, t)));
  }, [members, selectedRole, t]);

  const addCandidates = useMemo(() => {
    if (!selectedRole) return [];
    const q = foldTr(addQuery.trim().replace(/^@/, ""));
    return [...(members || [])]
      .filter((m) => canManageMember(m) && !(m.roleIds || []).includes(selectedRole.id))
      .filter((m) => {
        if (!q) return true;
        const hay = foldTr(`${m.displayName || ""} ${m.username || ""}`);
        return hay.includes(q);
      })
      .slice(0, 8);
  }, [members, selectedRole, addQuery, server, meId]);

  const roleCounts = useMemo(() => {
    const counts = new Map();
    for (const role of assignableRoles) counts.set(role.id, 0);
    for (const m of members || []) {
      for (const id of m.roleIds || []) {
        if (counts.has(id)) counts.set(id, (counts.get(id) || 0) + 1);
      }
    }
    return counts;
  }, [members, assignableRoles]);

  const toggle = async (member, role, hasRole) => {
    if (!member || !role) return;
    if (!canManageMember(member)) return;
    const key = `${member.userId}:${role.id}`;
    if (pendingId === key) return;
    setPendingId(key);
    try {
      await onToggleRole?.(member, role.id, hasRole);
    } finally {
      setPendingId(null);
    }
  };

  if (!assignableRoles.length) {
    return (
      <div className="sra-empty">
        <Shield size={28} strokeWidth={1.5} />
        <h4>{t("No assignable roles yet")}</h4>
        {/* Roles exist but all sit at or above the actor: creating one would not help. */}
        <p>{allRoles.some((r) => r && !r.isEveryone && !r.managed)
          ? t("You can only assign roles below your own. No role is below yours right now.")
          : t("Create a role first, then assign it to members.")}</p>
      </div>
    );
  }

  return (
    <div className="sra-root">
      <div className="sra-toolbar">
        <div className="sra-search">
          <Search size={15} />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("Search members")}
            aria-label={t("Search members")}
          />
          {query ? (
            <button type="button" className="sra-icon-clear" onClick={() => setQuery("")} aria-label={t("Clear")}>
              <X size={14} />
            </button>
          ) : null}
        </div>

        <label className="sra-filter">
          <Filter size={14} />
          <select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
            <option value="all">{t("All roles")}</option>
            {assignableRoles.map((role) => (
              <option key={role.id} value={role.id}>
                {role.name}
              </option>
            ))}
          </select>
        </label>

        <div className="sra-view-toggle" role="tablist">
          <button
            type="button"
            role="tab"
            className={view === "members" ? "active" : ""}
            aria-selected={view === "members"}
            onClick={() => setView("members")}
          >
            <UserRound size={14} />
            {t("By member")}
          </button>
          <button
            type="button"
            role="tab"
            className={view === "roles" ? "active" : ""}
            aria-selected={view === "roles"}
            onClick={() => setView("roles")}
          >
            <Shield size={14} />
            {t("By role")}
          </button>
        </div>

        <span className="sra-count">
          <Users size={13} />
          {sortedMembers.length}
        </span>
      </div>

      {view === "members" ? (
        <div className="sra-chip-list">
          {sortedMembers.length === 0 ? (
            <p className="sra-list-empty">{t("No members match your filters.")}</p>
          ) : (
            sortedMembers.map((member) => {
              const locked = !canManageMember(member);
              const assigned = (member.roleIds || [])
                .map((id) => roleById.get(id))
                .filter((r) => r && !r.isEveryone)
                .sort((a, b) => (b.position || 0) - (a.position || 0));
              return (
                <div
                  key={member.userId}
                  className={`sra-chip-row${locked ? " is-locked" : ""}`}
                >
                  <div className="sra-chip-identity">
                    <Avatar
                      name={memberLabel(member, t)}
                      size={40}
                      user={{
                        id: member.userId,
                        username: member.username,
                        avatarUrl: member.avatarUrl,
                      }}
                      imageUrl={member.avatarUrl || undefined}
                    />
                    <div className="sra-member-meta">
                      <strong
                        style={{
                          color: assigned[0] ? roleInk(assigned[0].color) : undefined,
                        }}
                      >
                        {memberLabel(member, t)}
                        {member.isOwner ? (
                          <Crown size={12} className="sra-owner-icon" title={t("Owner")} />
                        ) : null}
                        {locked ? <Lock size={12} className="sra-lock" /> : null}
                      </strong>
                      <span>
                        @{member.username || "—"}
                        {member.isOwner ? ` · ${t("Owner")}` : ""}
                      </span>
                    </div>
                  </div>

                  {locked ? (
                    <p className="sra-chip-hint">
                      {member.isOwner
                        ? t("Server owners manage their own roles.")
                        : meId && String(member.userId) === String(meId)
                          ? t("You cannot change your own roles.")
                          : t("This member has an equal or higher role.")}
                    </p>
                  ) : null}

                  <div className="sra-role-chips" role="group" aria-label={t("Assigned roles")}>
                    {assignableRoles.map((role) => {
                      const has = (member.roleIds || []).includes(role.id);
                      const pending = pendingId === `${member.userId}:${role.id}`;
                      const hex = roleInk(role.color) || "var(--text-1)";
                      return (
                        <button
                          key={role.id}
                          type="button"
                          className={`server-role-chip${has ? " active" : ""}${
                            pending ? " is-pending" : ""
                          }`}
                          style={
                            has
                              ? { borderColor: hex, color: hex, ["--role-color"]: hex }
                              : undefined
                          }
                          disabled={locked || pending}
                          title={
                            locked
                              ? t("This member has an equal or higher role.")
                              : has
                                ? t("Remove role")
                                : t("Assign role")
                          }
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            void toggle(member, role, has);
                          }}
                        >
                          {has ? <Check size={12} aria-hidden /> : null}
                          {role.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>
      ) : (
        <div className="sra-layout">
          <div className="sra-list sra-role-side">
            {assignableRoles.map((role) => {
              const active = selectedRole?.id === role.id;
              const hex = roleFill(role.color);
              return (
                <button
                  key={role.id}
                  type="button"
                  className={`sra-role-side-row${active ? " active" : ""}`}
                  onClick={() => setSelectedRoleId(role.id)}
                  style={active ? { "--role-color": hex } : undefined}
                >
                  <span className="sra-role-swatch" style={{ background: hex }} />
                  <span className="sra-role-copy">
                    <strong>{role.name}</strong>
                    <small>
                      {roleCounts.get(role.id) || 0} {t("counts.members", { n: roleCounts.get(role.id) || 0 })}
                    </small>
                  </span>
                </button>
              );
            })}
          </div>

          <div className="sra-detail">
            {!selectedRole ? (
              <div className="sra-empty">
                <Shield size={28} strokeWidth={1.5} />
                <h4>{t("Select a role")}</h4>
                <p>{t("Pick a role to see and manage its members.")}</p>
              </div>
            ) : (
              <div className="sra-detail-inner">
                <div className="sra-detail-head">
                  <span
                    className="sra-role-badge-lg"
                    style={{ background: roleFill(selectedRole.color) }}
                  >
                    <Shield size={22} color={Number(selectedRole.color) > 0 && roleLuma(selectedRole.color) < 0.3 ? "#ffffff" : "#0b0c10"} />
                  </span>
                  <div>
                    <h4 style={{ color: roleInk(selectedRole.color) }} title={selectedRole.name}>{selectedRole.name}</h4>
                    <p>
                      {roleCounts.get(selectedRole.id) || 0} {t("members with this role")}
                    </p>
                  </div>
                </div>

                <div className="sra-add-box">
                  <div className="sra-search">
                    <Plus size={15} />
                    <input
                      value={addQuery}
                      onChange={(e) => setAddQuery(e.target.value)}
                      placeholder={t("Add members to this role…")}
                    />
                  </div>
                  {addQuery.trim() && addCandidates.length > 0 ? (
                    <ul className="sra-add-results">
                      {addCandidates.map((member) => (
                        <li key={member.userId}>
                          <button
                            type="button"
                            disabled={Boolean(pendingId)}
                            onClick={async () => {
                              await toggle(member, selectedRole, false);
                              setAddQuery("");
                            }}
                          >
                            <Avatar
                              name={memberLabel(member, t)}
                              size={28}
                              user={{
                                id: member.userId,
                                username: member.username,
                                avatarUrl: member.avatarUrl,
                              }}
                              imageUrl={member.avatarUrl || undefined}
                            />
                            <span>
                              {memberLabel(member, t)}
                              <small>@{member.username || "—"}</small>
                            </span>
                            <Plus size={14} />
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : addQuery.trim() ? (
                    <p className="sra-add-empty">{t("No results")}</p>
                  ) : null}
                </div>

                <div className="sra-section-label">
                  <Users size={13} />
                  {t("Members")}
                </div>

                {membersWithSelectedRole.length === 0 ? (
                  <p className="sra-list-empty">{t("No members have this role yet.")}</p>
                ) : (
                  <ul className="sra-role-members">
                    {membersWithSelectedRole.map((member) => {
                      const locked = !canManageMember(member);
                      const pending = pendingId === `${member.userId}:${selectedRole.id}`;
                      return (
                        <li key={member.userId}>
                          <Avatar
                            name={memberLabel(member, t)}
                            size={32}
                            user={{
                              id: member.userId,
                              username: member.username,
                              avatarUrl: member.avatarUrl,
                            }}
                            imageUrl={member.avatarUrl || undefined}
                          />
                          <div className="sra-member-meta">
                            <strong>{memberLabel(member, t)}</strong>
                            <span>@{member.username || "—"}</span>
                          </div>
                          <button
                            type="button"
                            className="sra-remove"
                            disabled={locked || pending}
                            title={
                              locked
                                ? t("This member has an equal or higher role.")
                                : t("Remove role")
                            } aria-label={
                              locked
                                ? t("This member has an equal or higher role.")
                                : t("Remove role")
                            }
                            onClick={() => toggle(member, selectedRole, true)}
                          >
                            {locked ? <Lock size={14} /> : <X size={14} />}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
          </div>
        </div>
      )}
      {/* busy reserved for parent role CRUD; chips use pendingId only */}
      {busy ? <span className="sra-busy-sr" aria-live="polite" /> : null}
    </div>
  );
}
