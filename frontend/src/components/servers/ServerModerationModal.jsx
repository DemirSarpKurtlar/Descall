import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { Ban, ScrollText, UserCheck, RefreshCw, X, Search } from "../ui/Icon.jsx";
import { useT } from "../../context/LocaleContext";
import { foldTr } from "../../lib/friendFilter.js";
import { useToast } from "../../context/ToastContext";
import { Avatar } from "../ui/Avatar";
import EmptyState from "../ui/EmptyState";
import { ConversationListSkeleton, BlockListSkeleton } from "../ui/Skeleton";
import {
  listServerBans,
  unbanServerMember,
  getServerAuditLogs,
} from "../../api/servers";
import { resolveDisplayName } from "../../lib/userProfile";
import { serverHasPermission } from "../../lib/serverPermissions";
import { formatDate } from "../../i18n/format.js";
import { getLocale } from "../../i18n/runtime.js";
import useEscapeClose from "../../hooks/useEscapeClose";
import useModalFocus from "../../hooks/useModalFocus";
import { confirmAction } from "../../lib/glassConfirm.js";
import { channelDisplayName, serverDisplayName } from "../../lib/serverL10n.js";

const ACTION_LABELS = {
  SERVER_CREATE: "Server created",
  SERVER_UPDATE: "Server updated",
  SERVER_DELETE: "Server deleted",
  MEMBER_JOIN: "Member joined",
  MEMBER_LEAVE: "Member left",
  MEMBER_KICK: "Member kicked",
  MEMBER_BAN: "Member banned",
  MEMBER_UNBAN: "Member unbanned",
  MEMBER_ROLE_ADD: "Role assigned",
  MEMBER_ROLE_REMOVE: "Role removed",
  ROLE_CREATE: "Role created",
  ROLE_UPDATE: "Role updated",
  ROLE_DELETE: "Role deleted",
  CHANNEL_CREATE: "Channel created",
  CHANNEL_UPDATE: "Channel updated",
  CHANNEL_DELETE: "Channel deleted",
  INVITE_CREATE: "Invite created",
  INVITE_DELETE: "Invite revoked",
  OWNERSHIP_TRANSFER: "Ownership transferred",
  // Polish (Nov 2026): every action the backend writes has a label (these showed the raw key).
  MEMBER_TIMEOUT: "svoice.audit.MEMBER_TIMEOUT",
  MEMBER_TIMEOUT_CLEAR: "svoice.audit.MEMBER_TIMEOUT_CLEAR",
  MEMBER_TEMPORARY_EXPIRED: "svoice.audit.MEMBER_TEMPORARY_EXPIRED",
  MEMBER_NICKNAME_UPDATE: "svoice.audit.MEMBER_NICKNAME_UPDATE",
  MEMBER_NICKNAME_SELF: "svoice.audit.MEMBER_NICKNAME_SELF",
  ROLE_REORDER: "svoice.audit.ROLE_REORDER",
  CHANNEL_OVERRIDE_SET: "svoice.audit.CHANNEL_OVERRIDE_SET",
  CHANNEL_OVERRIDE_CLEAR: "svoice.audit.CHANNEL_OVERRIDE_CLEAR",
  CHANNEL_OVERRIDE_DELETE: "svoice.audit.CHANNEL_OVERRIDE_DELETE",
  MESSAGE_BULK_DELETE: "svoice.audit.MESSAGE_BULK_DELETE",
  RULES_ACCEPT: "svoice.audit.RULES_ACCEPT",
  RULES_UPDATE: "rsc.audit.RULES_UPDATE",
  RULES_SCREENING_ON: "rsc.audit.RULES_SCREENING_ON",
  RULES_SCREENING_OFF: "rsc.audit.RULES_SCREENING_OFF",
  RULES_REACCEPT: "rsc.audit.RULES_REACCEPT",
  DIRECTORY_UPDATE: "svoice.audit.DIRECTORY_UPDATE",
  // Public server page desk (pubpage.audit.* in every locale).
  PUBLIC_PAGE_ENABLE: "pubpage.audit.PUBLIC_PAGE_ENABLE",
  PUBLIC_PAGE_DISABLE: "pubpage.audit.PUBLIC_PAGE_DISABLE",
  PUBLIC_PAGE_UNDO: "pubpage.audit.PUBLIC_PAGE_UNDO",
  PUBLIC_PAGE_UPDATE: "pubpage.audit.PUBLIC_PAGE_UPDATE",
  PUBLIC_PAGE_AUTO_HIDE: "pubpage.audit.PUBLIC_PAGE_AUTO_HIDE",
  // Server events (sev.audit.* in every locale).
  EVENT_CREATE: "sev.audit.EVENT_CREATE",
  EVENT_UPDATE: "sev.audit.EVENT_UPDATE",
  EVENT_CANCEL: "sev.audit.EVENT_CANCEL",
  EVENT_START: "sev.audit.EVENT_START",
  EVENT_END: "sev.audit.EVENT_END",
};

/** Label key for an audit action; an action this build does not know reads "Other change". */
export function auditActionLabelKey(action) {
  return ACTION_LABELS[action] || "svoice.audit.other";
}

/**
 * Who or what an audit entry acted on, by name: the member (sent by the server), the
 * channel or role (looked up in the open server, then the name the entry kept), else a
 * short id. Never the raw UUID of a channel or role that still exists.
 */
export function auditTargetLabel(log, server, deletedLabel = "") {
  if (!log) return "";
  const c = log.changes && typeof log.changes === "object" ? log.changes : {};
  const person = log.targetDisplayName || log.targetUsername || c.username || c.targetUsername || c.displayName;
  if (person) return String(person);
  const id = log.targetId != null ? String(log.targetId) : "";
  if (log.targetType === "server") return "";
  // A member target without a name is an account that no longer exists.
  if (log.targetType === "member") return deletedLabel || (id ? id.slice(0, 8) : "");
  if (log.targetType === "channel") {
    const ch = (server?.channels || []).find((x) => String(x.id) === id);
    const name = ch ? channelDisplayName(ch) : c.name;
    if (name) return ch?.type === "category" ? String(name) : `#${name}`;
  }
  if (log.targetType === "role") {
    const role = (server?.roles || []).find((x) => String(x.id) === id);
    const name = role?.name || c.roleName || c.name;
    if (name) return String(name);
  }
  if (c.roleName) return String(c.roleName);
  return id ? id.slice(0, 8) : "";
}

/**
 * Bans list + recent audit log (Step 9).
 */
export default function ServerModerationModal({
  server,
  onClose,
  initialTab = "bans",
  // Server menu v2: the Yasaklar / Denetim kaydı page of the Server Settings desk; the desk's
  // left menu picks the tab, so the tab row, close and focus trap stay out.
  embedded = false,
}) {
  const t = useT();
  const { toast } = useToast();
  const canBan = serverHasPermission(server, "BAN_MEMBERS");
  const canAudit = serverHasPermission(server, "VIEW_AUDIT_LOG");

  const [tab, setTab] = useState(() => {
    if (initialTab === "audit" && canAudit) return "audit";
    if (canBan) return "bans";
    return canAudit ? "audit" : "bans";
  });
  const [bans, setBans] = useState([]);
  const [logs, setLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  // A real dialog: focus moves in and Tab stays inside (it reached the app behind).
  const dialogRef = useRef(null);
  useModalFocus(!embedded, dialogRef, { allowTextFocus: false });
  const [busyId, setBusyId] = useState(null);
  const [auditActionFilter, setAuditActionFilter] = useState("all");
  const [auditSearch, setAuditSearch] = useState("");
  useEscapeClose(onClose, { enabled: !embedded });
  useEffect(() => {
    if (!embedded) return;
    if (initialTab === "audit" && canAudit) setTab("audit");
    else if (initialTab === "bans" && canBan) setTab("bans");
  }, [embedded, initialTab, canAudit, canBan]);

  const loadBans = async () => {
    if (!server?.id || !canBan) return;
    const data = await listServerBans(server.id);
    setBans(data?.bans || []);
  };

  const loadLogs = async () => {
    if (!server?.id || !canAudit) return;
    const data = await getServerAuditLogs(server.id, { limit: 50 });
    setLogs(data?.logs || []);
  };

  // A refresh keeps the rows (and the scroll) on screen; the skeleton is for the first load.
  const load = async ({ silent = false } = {}) => {
    if (!server?.id) return;
    if (!silent) setLoading(true);
    try {
      if (tab === "bans" && canBan) await loadBans();
      if (tab === "audit" && canAudit) await loadLogs();
    } catch (err) {
      toast(err?.message || t("Something went wrong."), "error");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [server?.id, tab]);

  const auditActionOptions = useMemo(() => {
    const actions = [...new Set((logs || []).map((log) => log.action).filter(Boolean))].sort();
    return actions;
  }, [logs]);

  const filteredLogs = useMemo(() => {
    const q = foldTr(auditSearch.trim().replace(/^@/, ""));
    return (logs || []).filter((log) => {
      if (auditActionFilter !== "all" && log.action !== auditActionFilter) return false;
      if (!q) return true;
      const actorName = foldTr(log.actorDisplayName || log.actorUsername || log.actorId || "");
      const targetName = foldTr(auditTargetLabel(log, server) || log.targetId || "");
      const reason = foldTr(log.reason || "");
      return actorName.includes(q) || targetName.includes(q) || reason.includes(q);
    });
  }, [logs, auditActionFilter, auditSearch]);

  const unban = async (ban) => {
    if (!server?.id) return;
    const who = ban.displayName || ban.username || "";
    const ok = await confirmAction({ title: who ? `${t("Unban")}: ${who}` : t("Unban"), message: ban.reason || "", confirmLabel: t("Unban"), cancelLabel: t("Cancel") });
    if (!ok) return;
    setBusyId(ban.userId);
    try {
      await unbanServerMember(server.id, ban.userId);
      setBans((prev) => prev.filter((b) => String(b.userId) !== String(ban.userId)));
      toast(t("Member unbanned"), "success");
    } catch (err) {
      toast(err?.message || t("Something went wrong."), "error");
    } finally {
      setBusyId(null);
    }
  };

  const nameOf = (row) =>
    resolveDisplayName({
      id: row.userId || row.actorId,
      username: row.username || row.actorUsername,
      displayName: row.displayName || row.actorDisplayName,
    });

  if (typeof document === "undefined") return null;

  const card = (
      <motion.div
        ref={dialogRef}
        className={`server-modal server-moderation-modal${embedded ? " is-embedded" : ""}`}
        role={embedded ? undefined : "dialog"}
        aria-modal={embedded ? undefined : "true"}
        aria-labelledby="server-moderation-title"
        initial={embedded ? false : { scale: 0.94, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.94, opacity: 0 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="server-moderation-head">
          <h3 id="server-moderation-title">{t("Server moderation")}</h3>
          {/* UI audit #122: refresh sits in the title row, not alone under the tabs. */}
          <button type="button" className="icon-btn" onClick={() => load({ silent: true })} title={t("Refresh")} aria-label={t("Refresh")}>
            <RefreshCw size={14} />
          </button>
          {embedded ? null : (
          <button type="button" className="icon-btn" onClick={onClose} aria-label={t("Close")}>
            <X size={16} />
          </button>
          )}
        </div>
        <p className="server-modal-lead">
          {t("Manage bans and review recent activity for {name}.", {
            name: serverDisplayName(server) || t("this server"),
          })}
        </p>

        <div className="server-join-tabs" hidden={embedded}>
          {canBan && (
            <button
              type="button"
              className={tab === "bans" ? "active" : ""}
              onClick={() => setTab("bans")}
            >
              <Ban size={14} />
              {t("Bans")}
            </button>
          )}
          {canAudit && (
            <button
              type="button"
              className={tab === "audit" ? "active" : ""}
              onClick={() => setTab("audit")}
            >
              <ScrollText size={14} />
              {t("Audit log")}
            </button>
          )}
        </div>

        {tab === "audit" && canAudit ? (
        <div className="server-moderation-toolbar">
          {(
            <>
              <label className="server-audit-filter">
                <span className="sr-only">{t("Filter by action")}</span>
                <select
                  value={auditActionFilter}
                  onChange={(e) => setAuditActionFilter(e.target.value)}
                  aria-label={t("Filter by action")}
                >
                  <option value="all">{t("All actions")}</option>
                  {auditActionOptions.map((action) => (
                    <option key={action} value={action}>
                      {t(auditActionLabelKey(action))}
                    </option>
                  ))}
                </select>
              </label>
              <label className="server-audit-search">
                <Search size={14} aria-hidden />
                <input
                  type="search"
                  value={auditSearch}
                  onChange={(e) => setAuditSearch(e.target.value)}
                  placeholder={t("Search by username")}
                  aria-label={t("Search by username")}
                />
              </label>
            </>
          )}
        </div>
        ) : null}

        <div className="server-moderation-body">
          {loading ? (
            tab === "bans" ? (
              <ConversationListSkeleton count={6} label={t("Loading…")} />
            ) : (
              <BlockListSkeleton count={6} label={t("Loading…")} />
            )
          ) : tab === "bans" ? (
            bans.length === 0 ? (
              <EmptyState
                className="is-compact server-moderation-empty"
                illustration="none"
                icon={Ban}
                title={t("No banned members")}
                body={t("People you ban from this server show up here.")}
              />
            ) : (
              bans.map((ban) => {
                const name = ban.username || ban.displayName ? nameOf(ban) : t("Deleted user");
                return (
                  <div key={ban.userId} className="server-moderation-row">
                    <Avatar
                      name={name}
                      size={36}
                      user={{
                        id: ban.userId,
                        username: ban.username,
                        displayName: ban.displayName,
                        avatarUrl: ban.avatarUrl,
                      }}
                    />
                    <div className="server-moderation-meta">
                      <strong>{name}</strong>
                      <span>
                        {ban.reason ? ban.reason : t("No reason")}
                        {ban.createdAt
                          ? ` · ${formatDate(ban.createdAt, getLocale(), { dateStyle: "medium", timeStyle: "short" })}`
                          : ""}
                        {ban.moderatorUsername
                          ? ` · ${t("by {name}", { name: ban.moderatorDisplayName || ban.moderatorUsername })}`
                          : ""}
                      </span>
                    </div>
                    <button
                      type="button"
                      className="server-ghost-btn sm"
                      disabled={busyId === ban.userId}
                      onClick={() => unban(ban)}
                    >
                      <UserCheck size={14} />
                      {t("Unban")}
                    </button>
                  </div>
                );
              })
            )
          ) : filteredLogs.length === 0 ? (
            <EmptyState
              className="is-compact server-moderation-empty"
              illustration="none"
              icon={ScrollText}
              title={logs.length === 0 ? t("No audit events yet") : t("No matching audit events")}
            />
          ) : (
            filteredLogs.map((log) => {
              const actorName = nameOf({
                actorId: log.actorId,
                actorUsername: log.actorUsername,
                actorDisplayName: log.actorDisplayName,
              });
              const targetHint = auditTargetLabel(log, server, t("Deleted user"));
              return (
                <div key={log.id} className="server-audit-row">
                  <div className="server-audit-action">
                    {t(auditActionLabelKey(log.action))}
                  </div>
                  <div className="server-audit-detail">
                    <span>
                      {!log.actorId ? t("System") : log.actorDisplayName || log.actorUsername ? actorName : t("Deleted user")}
                      {targetHint ? ` → ${targetHint}` : ""}
                      {log.reason ? ` · ${log.reason}` : ""}
                    </span>
                    <time dateTime={log.createdAt || undefined}>
                      {log.createdAt ? formatDate(log.createdAt, getLocale(), { dateStyle: "medium", timeStyle: "short" }) : ""}
                    </time>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {embedded ? null : (
        <div className="server-modal-actions">
          <button type="button" className="server-ghost-btn" onClick={onClose}>
            {t("Close")}
          </button>
        </div>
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
