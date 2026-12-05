/**
 * Kuyruk SLA'ları (admin gap analysis item 8): shared UI for the four work queues.
 *   useQueueSla()       GET /admin/queues/sla, refreshed every minute (server caches 30 s)
 *   QueueSlaStrip       open / due soon / overdue of one queue + its target (queue pages)
 *   SlaAge              age badge of one open item (ok / soon / overdue)
 *   SlaSortButton       "Oldest first" toggle the queue pages share
 *   QueueSlaCard        Genel Bakış: the four strips, first-response / resolution times
 *                       (median + p90, 7 / 30 days) and the owner's target editor
 * Rules: ./queueSla.js (mirror of backend/lib/queueSla.js). Styles: styles/admin-queue-sla.css.
 */
import { useCallback, useEffect, useState } from "react";
import { adminFetch } from "../../api/adminHttp";
import { useLocale } from "../../context/LocaleContext";
import { formatNumber } from "../../i18n/format.js";
import { AlertTriangle, ChevronRight, Clock, Pencil, SortAsc, Timer } from "../ui/Icon.jsx";
import DossierDialog, { DialogActions, DialogError, Field } from "./dossier/DossierDialog.jsx";
import {
  QUEUES,
  QUEUE_TAB,
  MIN_HOURS,
  MAX_HOURS,
  STATS_WINDOWS,
  ageBadge,
  formatDuration,
  formatTarget,
  sayBadge,
  stripOf,
  targetsBody,
  targetsOf,
} from "./queueSla.js";
import "../../styles/admin-queue-sla.css";

const REFRESH_MS = 60_000;

/** Targets + counts strip; `reload` after a target change or a queue action. */
export function useQueueSla({ enabled = true } = {}) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const load = useCallback(async () => {
    try {
      const d = await adminFetch("/queues/sla");
      setData(d);
      setError(null);
    } catch (e) {
      setError(e?.message || "error");
    }
  }, []);
  useEffect(() => {
    if (!enabled) return undefined;
    load();
    const id = setInterval(() => {
      if (typeof document === "undefined" || document.visibilityState !== "hidden") load();
    }, REFRESH_MS);
    return () => clearInterval(id);
  }, [enabled, load]);
  return { data, error, reload: load, targets: targetsOf(data) };
}

/** Counts strip of one queue. `data` from useQueueSla (null = loading, nothing shown). */
export function QueueSlaStrip({ data, queue, compact = false }) {
  const { t, locale } = useLocale();
  const s = stripOf(data, queue);
  if (!s) return null;
  if (!s.ready) return null;
  return (
    <div className={`qsla-strip${compact ? " is-compact" : ""}`} role="group" aria-label={t("qsla.stripLabel", { queue: t(`qsla.queue.${queue}`) })}>
      <span className="qsla-target">
        <Timer size={14} aria-hidden="true" />
        {t("qsla.target", { d: formatTarget(s.targetHours, t) })}
      </span>
      <span className="qsla-n">
        <b className="tnum">{formatNumber(s.open, locale)}</b>
        {t("qsla.open")}
      </span>
      <span className={`qsla-n is-soon${s.soon ? " has" : ""}`}>
        <b className="tnum">{formatNumber(s.soon, locale)}</b>
        {t("qsla.soon")}
      </span>
      <span className={`qsla-n is-overdue${s.overdue ? " has" : ""}`}>
        <b className="tnum">{formatNumber(s.overdue, locale)}</b>
        {t("qsla.overdue")}
      </span>
    </div>
  );
}

/** Age badge of one open item. Closed items show nothing. */
export function SlaAge({ createdAt, targetHours, open = true, now }) {
  const { t } = useLocale();
  if (!open || !createdAt) return null;
  const b = ageBadge(createdAt, targetHours, now ?? Date.now());
  if (b.state === "unknown") return null;
  const text = sayBadge(b.label, t);
  return (
    <span className={`qsla-age is-${b.state}`} title={t(`qsla.state.${b.state}`)}>
      {b.state === "overdue" ? <AlertTriangle size={12} aria-hidden="true" /> : <Clock size={12} aria-hidden="true" />}
      {text}
    </span>
  );
}

/** "Oldest first" toggle (aria-pressed). */
export function SlaSortButton({ on, onChange }) {
  const { t } = useLocale();
  return (
    <button type="button" className={`qsla-sort${on ? " is-on" : ""}`} aria-pressed={Boolean(on)} onClick={() => onChange(!on)}>
      <SortAsc size={14} aria-hidden="true" />
      {t("qsla.sortOldest")}
    </button>
  );
}

function StatCell({ stats, t }) {
  if (!stats || !stats.n) return <td className="qsla-dim">—</td>;
  return (
    <td>
      <b className="tnum">{formatDuration(stats.medianMs, t)}</b>
      <span className="qsla-dim tnum">{t("qsla.p90", { d: formatDuration(stats.p90Ms, t) })}</span>
    </td>
  );
}

function TargetsDialog({ open, onClose, data, onSaved }) {
  const { t } = useLocale();
  const [form, setForm] = useState({});
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  useEffect(() => {
    if (!open) return;
    const cur = targetsOf(data);
    setForm(Object.fromEntries(QUEUES.map((q) => [q, String(cur[q])])));
    setReason("");
    setErr(null);
  }, [open, data]);
  const { targets, bad } = targetsBody(form);
  const submit = async () => {
    if (bad.length || busy) return;
    setBusy(true);
    setErr(null);
    try {
      await adminFetch("/queues/sla/targets", { method: "PUT", body: JSON.stringify({ targets, reason: reason.trim() || null }) });
      onSaved?.();
      onClose();
    } catch (e) {
      setErr(e?.message || t("qsla.saveFailed"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <DossierDialog open={open} onClose={onClose} busy={busy} icon={Timer} tone="blue" title={t("qsla.editTitle")} subtitle={t("qsla.editSub", { min: MIN_HOURS, max: MAX_HOURS })} width={520}>
      <div className="qsla-form">
        {QUEUES.map((q) => (
          <Field key={q} id={`qsla-${q}`} label={t(`qsla.queue.${q}`)} hint={bad.includes(q) ? t("qsla.badHours", { min: MIN_HOURS, max: MAX_HOURS }) : null}>
            <div className="qsla-hours">
              <input
                id={`qsla-${q}`}
                className="dsr-input"
                inputMode="numeric"
                value={form[q] ?? ""}
                aria-invalid={bad.includes(q)}
                onChange={(e) => setForm((f) => ({ ...f, [q]: e.target.value.replace(/[^\d]/g, "").slice(0, 4) }))}
              />
              <span>{t("qsla.hoursUnit")}</span>
            </div>
          </Field>
        ))}
        <Field id="qsla-reason" label={t("qsla.reason")}>
          <input id="qsla-reason" className="dsr-input" value={reason} maxLength={200} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </div>
      <DialogError text={err} />
      <DialogActions onCancel={onClose} cancelLabel={t("qsla.cancel")} busy={busy} disabled={bad.length > 0} onSubmit={submit} submitLabel={t("qsla.save")} />
    </DossierDialog>
  );
}

/** Genel Bakış card: four strips, timings, owner editor. */
export function QueueSlaCard({ data, onGoto, can = () => true, onChanged }) {
  const { t, locale } = useLocale();
  const [days, setDays] = useState(7);
  const [stats, setStats] = useState(null);
  const [statsErr, setStatsErr] = useState(false);
  const [editing, setEditing] = useState(false);
  const [canEdit, setCanEdit] = useState(Boolean(data?.canEdit));

  useEffect(() => {
    let live = true;
    setStatsErr(false);
    adminFetch(`/queues/sla/stats?days=${days}`)
      .then((d) => live && setStats(d))
      .catch(() => live && setStatsErr(true));
    return () => {
      live = false;
    };
  }, [days]);

  // The overview payload carries the counts but not canEdit; ask once.
  useEffect(() => {
    if (data?.canEdit !== undefined) {
      setCanEdit(Boolean(data.canEdit));
      return undefined;
    }
    let live = true;
    adminFetch("/queues/sla")
      .then((d) => live && setCanEdit(Boolean(d?.canEdit)))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [data?.canEdit]);

  if (!data?.queues) return null;
  return (
    <section className="aov-panel aov-glass qsla-card" aria-labelledby="qsla-card-title">
      <header className="aov-ph">
        <div>
          <h3 id="qsla-card-title">{t("qsla.title")}</h3>
          <p>{t("qsla.hint")}</p>
        </div>
        {canEdit ? (
          <button type="button" className="qsla-edit" onClick={() => setEditing(true)}>
            <Pencil size={14} aria-hidden="true" />
            {t("qsla.edit")}
          </button>
        ) : null}
      </header>
      <ul className="qsla-rows">
        {QUEUES.map((q) => {
          const s = stripOf(data, q);
          if (!s) return null;
          const tab = QUEUE_TAB[q];
          const body = (
            <>
              <span className="qsla-row-name">
                <b>{t(`qsla.queue.${q}`)}</b>
                <em>{s.ready ? t("qsla.target", { d: formatTarget(s.targetHours, t) }) : t("qsla.notReady")}</em>
              </span>
              <span className="qsla-row-nums">
                <span className="tnum">{formatNumber(s.open, locale)}</span>
                <span className={`tnum is-soon${s.soon ? " has" : ""}`}>{formatNumber(s.soon, locale)}</span>
                <span className={`tnum is-overdue${s.overdue ? " has" : ""}`}>{formatNumber(s.overdue, locale)}</span>
              </span>
              {can(tab) ? <ChevronRight size={13} aria-hidden="true" /> : null}
            </>
          );
          return (
            <li key={q} className={s.overdue ? "is-bad" : s.soon ? "is-warn" : ""}>
              {can(tab) && onGoto ? (
                <button type="button" className="qsla-row" onClick={() => onGoto(tab)}>{body}</button>
              ) : (
                <div className="qsla-row">{body}</div>
              )}
            </li>
          );
        })}
      </ul>
      <div className="qsla-legend" aria-hidden="true">
        <span>{t("qsla.open")}</span>
        <span className="is-soon">{t("qsla.soon")}</span>
        <span className="is-overdue">{t("qsla.overdue")}</span>
      </div>

      <div className="qsla-stats-head">
        <h4>{t("qsla.statsTitle")}</h4>
        <div className="qsla-seg" role="group" aria-label={t("qsla.window")}>
          {STATS_WINDOWS.map((d) => (
            <button key={d} type="button" className={days === d ? "is-on" : ""} aria-pressed={days === d} onClick={() => setDays(d)}>
              {t("qsla.days", { n: d })}
            </button>
          ))}
        </div>
      </div>
      {statsErr ? (
        <p className="qsla-dim">{t("qsla.statsFailed")}</p>
      ) : (
        <table className="qsla-table">
          <thead>
            <tr>
              <th scope="col">{t("qsla.queueCol")}</th>
              <th scope="col">{t("qsla.firstResponse")}</th>
              <th scope="col">{t("qsla.resolution")}</th>
            </tr>
          </thead>
          <tbody>
            {QUEUES.map((q) => {
              const s = stats?.queues?.[q];
              return (
                <tr key={q}>
                  <th scope="row">
                    {t(`qsla.queue.${q}`)}
                    {s?.ready ? <span className="qsla-dim tnum">{t("qsla.items", { n: s.total || 0 })}</span> : null}
                  </th>
                  {s?.ready === false ? (
                    <td colSpan={2} className="qsla-dim">{t("qsla.notReady")}</td>
                  ) : (
                    <>
                      <StatCell stats={s?.firstResponse} t={t} />
                      <StatCell stats={s?.resolution} t={t} />
                    </>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
      <TargetsDialog open={editing} onClose={() => setEditing(false)} data={data} onSaved={onChanged} />
    </section>
  );
}
