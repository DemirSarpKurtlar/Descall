import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, Ban, Check, Flag, RefreshCw, Timer, FolderOpen } from "../ui/Icon.jsx";
import { adminFetch } from "../../api/adminHttp";
import { Avatar } from "../ui/Avatar";
import RippleButton from "../ui/RippleButton";
import { useLocale } from "../../context/LocaleContext";
import { formatAppDateTime } from "../../lib/datetime";
import AdminUserDossier from "./AdminUserDossier";
import { AssigneeButton, CaseTimeline } from "./ReportCase.jsx";
import BanDialog from "./BanDialog.jsx";
import { useAdminPerms } from "./dossier/adminPerms.js";
import { reportSanctionsAllowed } from "./dossier/dossierModel.js";
import { QueueSlaStrip, SlaAge, SlaSortButton, useQueueSla } from "./QueueSla.jsx";
import { oldestOpenAt, sortByAge } from "./queueSla.js";
import "../../styles/report-case.css";

/** Report states the server stores (lib/userReports.js); each has an admin.reportStatus.* label. */
const REPORT_STATUSES = ["open", "actioned", "dismissed"];

export default function AdminReports({ onOpenDossier, selectedUserId, onSelectUser }) {
  const { t, locale } = useLocale();
  // A ban or timeout from a report needs "moderation" as well as "reports" (server rule,
  // lib/adminPermissions EXTRA_RULES): without it the buttons stay visible but disabled.
  const canSanction = reportSanctionsAllowed(useAdminPerms());
  const noAccess = canSanction ? undefined : t("dossier.err_noAccess");
  const [status, setStatus] = useState("open");
  // 3.4.0: "" = everyone's, "me" = assigned to me, "none" = nobody works it yet.
  const [assignee, setAssignee] = useState("");
  const [payload, setPayload] = useState(null);
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");
  const [busy, setBusy] = useState(false);
  const [autoOpened, setAutoOpened] = useState(null);
  // Ban from a report opens the shared ban dialog (draft 5-admin) instead of a one-click permanent ban.
  const [banFor, setBanFor] = useState(null);
  // Kuyruk SLA'ları: counts strip + "oldest first" (the SLA order).
  const sla = useQueueSla();
  const [oldestFirst, setOldestFirst] = useState(false);

  const load = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      const q = new URLSearchParams({ status });
      if (assignee) q.set("assignee", assignee);
      const data = await adminFetch(`/reports?${q.toString()}`);
      setPayload(data);
    } catch (err) {
      setError(err.message || t("admin.reportsLoadError"));
    } finally {
      setBusy(false);
    }
  }, [status, assignee, t]);

  useEffect(() => {
    load().catch(() => {});
  }, [load]);

  useEffect(() => {
    const id = payload?.autoOpenUserId;
    if (!id || autoOpened === id) return;
    setAutoOpened(id);
    onSelectUser?.(id);
    onOpenDossier?.(id);
  }, [payload?.autoOpenUserId, autoOpened, onSelectUser, onOpenDossier]);

  const act = async (fn, success) => {
    setBusy(true);
    setError("");
    setOk("");
    try {
      await fn();
      setOk(success);
      await load();
    } catch (err) {
      setError(err.message || t("admin.dossierActionFailed"));
    } finally {
      setBusy(false);
    }
  };

  const rawGroups = payload?.groups || [];
  const groups = oldestFirst ? sortByAge(rawGroups, oldestOpenAt) : rawGroups;
  const hot = payload?.autoOpenUserId;
  const reportTarget = sla.targets.reports;

  return (
    <section className="admin-section admin-section-full reports-suite">
      <div className="mod-suite-head">
        <div>
          <h2>{t("admin.reportsTitle")}</h2>
          <p className="muted">{t("admin.reportsSubtitle")}</p>
        </div>
        <RippleButton type="button" onClick={() => load()} disabled={busy} className="refresh-btn">
          <RefreshCw size={16} className={busy ? "spin" : ""} />
          {t("common.refresh")}
        </RippleButton>
      </div>

      <div className="mod-panel-tabs">
        {["open", "actioned", "dismissed", "all"].map((id) => (
          <button
            key={id}
            type="button"
            className={`mod-panel-tab ${status === id ? "active" : ""}`}
            onClick={() => setStatus(id)}
          >
            {t(`admin.reportStatus.${id}`)}
            {id === "open" && payload?.openCount ? ` · ${payload.openCount}` : ""}
          </button>
        ))}
      </div>

      <div className="rc-filter" role="group" aria-label={t("admin.caseFilter")}>
        {[["", "admin.caseFilterAll"], ["me", "admin.caseFilterMine"], ["none", "admin.caseFilterNone"]].map(([id, key]) => (
          <button key={id || "all"} type="button" className={`rc-seg${assignee === id ? " is-on" : ""}`} aria-pressed={assignee === id} onClick={() => setAssignee(id)}>
            {t(key)}
          </button>
        ))}
      </div>

      <div className="qsla-bar">
        <QueueSlaStrip data={sla.data} queue="reports" />
        <SlaSortButton on={oldestFirst} onChange={setOldestFirst} />
      </div>

      {error ? (
        <div className="admin-error-banner">
          <AlertTriangle size={16} /> {error}
        </div>
      ) : null}
      {ok ? <div className="dossier-ok">{ok}</div> : null}

      {hot && status === "open" ? (
        <div className="reports-auto-banner">
          <Flag size={16} />
          {t("admin.reportsAutoOpen")}
        </div>
      ) : null}

      {groups.length === 0 && !busy ? (
        <div className="people-empty">
          <Flag size={28} />
          <h3>{t("admin.reportsEmptyTitle")}</h3>
          <p>{t("admin.reportsEmptyBody")}</p>
        </div>
      ) : (
        <div className="reports-layout">
          <div className="reports-queue">
            {groups.map((g) => (
              <article key={g.targetId} className={`report-group ${g.targetId === selectedUserId ? "active" : ""} ${g.openCount >= 3 ? "hot" : ""}`}>
                <header>
                  <button type="button" className="report-group-id" onClick={() => onSelectUser?.(g.targetId)}>
                    <Avatar
                      name={g.targetDisplayName || g.targetUsername || "?"}
                      size={36}
                      user={{ avatarUrl: g.targetAvatarUrl, username: g.targetUsername }}
                    />
                    <div>
                      <strong>@{g.targetUsername || "?"}</strong>
                      <span>
                        {g.openCount} {t("admin.open")} · {g.totalCount} {t("admin.total")}
                      </span>
                    </div>
                  </button>
                  <SlaAge createdAt={oldestOpenAt(g)} targetHours={reportTarget} open={g.openCount > 0} />
                  <button
                    type="button"
                    className="dossier-act slate"
                    onClick={() => {
                      onSelectUser?.(g.targetId);
                      onOpenDossier?.(g.targetId);
                    }}
                  >
                    <FolderOpen size={14} /> {t("admin.openDossier")}
                  </button>
                </header>
                {g.openCount > 0 ? (
                  <div className="rc-row">
                    <AssigneeButton group={g} t={t} onChanged={load} />
                  </div>
                ) : null}
                <ul>
                  {(g.reports || []).map((r) => (
                    <li key={r.id}>
                      <div className="report-meta">
                        <strong>@{r.reporterUsername || "?"}</strong>
                        <span>{r.reasonLabel}</span>
                        <time>{formatAppDateTime(r.createdAt, locale) || r.createdAt}</time>
                        <SlaAge createdAt={r.createdAt} targetHours={reportTarget} open={r.status === "open"} />
                      </div>
                      {r.snippet ? <blockquote>“{r.snippet}”</blockquote> : null}
                      {r.note ? <p className="muted">{r.note}</p> : null}
                      {r.status === "open" ? (
                        <div className="report-actions">
                          <button
                            type="button"
                            className="dossier-act slate"
                            disabled={busy}
                            onClick={() =>
                              act(
                                () => adminFetch(`/reports/${r.id}/dismiss`, { method: "POST", body: JSON.stringify({}) }),
                                t("admin.reportDismissed")
                              )
                            }
                          >
                            <Check size={13} /> {t("admin.dismiss")}
                          </button>
                          <button
                            type="button"
                            className="dossier-act amber"
                            disabled={busy || !canSanction}
                            title={noAccess}
                            onClick={() =>
                              act(
                                () => adminFetch(`/reports/${r.id}/timeout`, { method: "POST", body: JSON.stringify({ presetId: "1h" }) }),
                                t("User timed out")
                              )
                            }
                          >
                            <Timer size={13} /> {t("Timeout")}
                          </button>
                          <button
                            type="button"
                            className="dossier-act red"
                            disabled={busy || !canSanction}
                            title={noAccess}
                            onClick={() => setBanFor({ group: g, report: r })}
                          >
                            <Ban size={13} /> {t("Ban")}
                          </button>
                        </div>
                      ) : (
                        <span className={`st ${r.status}`}>{REPORT_STATUSES.includes(r.status) ? t(`admin.reportStatus.${r.status}`) : r.status}</span>
                      )}
                    </li>
                  ))}
                </ul>
                <CaseTimeline targetId={g.targetId} latestReportId={g.reports?.[0]?.id} t={t} locale={locale} />
              </article>
            ))}
          </div>
          {selectedUserId ? (
            <AdminUserDossier userId={selectedUserId} onRefreshInbox={load} onOpenPerson={onSelectUser} />
          ) : null}
        </div>
      )}

      <BanDialog
        open={Boolean(banFor) && canSanction}
        target={
          banFor
            ? {
                id: banFor.group.targetId,
                username: banFor.group.targetUsername,
                displayName: banFor.group.targetDisplayName,
                avatarUrl: banFor.group.targetAvatarUrl,
                isAdmin: banFor.group.targetIsAdmin,
              }
            : null
        }
        endpoint={banFor ? `/reports/${encodeURIComponent(banFor.report.id)}/ban` : undefined}
        reportCount={banFor ? banFor.group.totalCount : undefined}
        defaultCategory={banFor?.report.reason}
        onClose={() => setBanFor(null)}
        onBanned={({ message: done }) => {
          setError("");
          setOk(done);
          load().catch(() => {});
        }}
      />
    </section>
  );
}
