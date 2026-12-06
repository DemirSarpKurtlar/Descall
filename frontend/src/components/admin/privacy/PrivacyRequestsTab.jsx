/**
 * Yönetici Paneli › KVKK talepleri (Dec 2026). Data subject requests in one log:
 * automatic rows (data exports, account deletion requested / withdrawn / completed)
 * and requests the team records by hand (access, delete, rectify, object) with the
 * 30-day legal deadline, status, assignee, timeline notes and closure.
 * Server: routes/adminPrivacyRequests.js (section "privacyRequests", owner grants it).
 * Before migration 20261206c_privacy_requests.sql the tab shows "not set up yet".
 */
import { useCallback, useEffect, useState } from "react";
import { adminFetch } from "../../../api/adminHttp";
import { useLocale } from "../../../context/LocaleContext";
import { formatAppDate, formatAppDateTime } from "../../../lib/datetime";
import { formatNumber } from "../../../i18n/format.js";
import { useModalFocusRef } from "../../../hooks/useModalFocus";
import { ADMIN_MODAL_FOCUS } from "../../../lib/focusPolicy.js";
import OverlayPortal from "../../ui/OverlayPortal.jsx";
import { AlertTriangle, Check, Clock, Database, FileText, Plus, RefreshCw, Scale, Search, UserCheck, X } from "../../ui/Icon.jsx";
import DossierDialog, { DialogActions, DialogError, Field, Pills } from "../dossier/DossierDialog.jsx";
import {
  CHANNELS,
  CLOSED_STATUSES,
  KINDS,
  LIST_FILTERS,
  OPEN_STATUSES,
  SOURCE_FILTERS,
  closeBody,
  deadlineLabel,
  deadlineTone,
  dueFrom,
  isOpen,
  listQuery,
  manualBody,
  noteLine,
  receivedIso,
  subjectOf,
  todayInput,
} from "./privacyModel.js";
import "../../../styles/admin-privacy.css";

function Kpi({ label, value, tone }) {
  return (
    <div className={`prq-kpi${tone ? ` is-${tone}` : ""}`}>
      <span>{label}</span>
      <b className="tnum">{value}</b>
    </div>
  );
}

function DeadlineChip({ req, t }) {
  const [key, vars] = deadlineLabel(req);
  return <span className={`prq-chip is-${deadlineTone(req)}`}>{t(key, vars)}</span>;
}

function sayLine(note, t) {
  const [key, vars] = noteLine(note);
  return t(key, { ...vars, status: vars?.status ? t(`preq.status.${vars.status}`) : "" });
}

function NewRequestDialog({ open, onClose, assignees, onCreated }) {
  const { t, locale } = useLocale();
  const blank = () => ({ kind: "access", channel: "email", received: todayInput(), subject: "", contact: "", userId: "", summary: "", assigneeId: "" });
  const [form, setForm] = useState(blank);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (open) {
      setForm(blank());
      setErr(null);
      setTouched(false);
    }
  }, [open]);
  const set = (k) => (e) => setForm((f) => ({ ...f, [k]: e?.target ? e.target.value : e }));
  const { body, errors } = manualBody(form);
  const due = dueFrom(receivedIso(form.received));
  const fieldErr = (k) => (touched && errors[k] ? t(errors[k]) : null);
  const submit = async () => {
    setTouched(true);
    if (!body || busy) return;
    setBusy(true);
    setErr(null);
    try {
      const d = await adminFetch("/privacy-requests", { method: "POST", body: JSON.stringify(body) });
      onCreated?.(d?.request?.id || null);
      onClose();
    } catch (e) {
      setErr(e?.message || t("preq.saveFailed"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <DossierDialog open={open} onClose={onClose} busy={busy} icon={FileText} tone="blue" title={t("preq.newTitle")} subtitle={t("preq.newSub")} width={600}>
      <Field label={t("preq.f.kind")} hint={fieldErr("kind")}>
        <Pills items={KINDS.map((k) => ({ id: k, label: t(`preq.kind.${k}`) }))} value={form.kind} onChange={set("kind")} tone="blue" label={t("preq.f.kind")} />
      </Field>
      <div className="prq-form-row">
        <Field id="prq-received" label={t("preq.f.received")} hint={fieldErr("received") || (due ? t("preq.f.dueHint", { date: formatAppDate(due, locale) }) : null)}>
          <input id="prq-received" type="date" className="dsr-input" value={form.received} max={todayInput()} onChange={set("received")} />
        </Field>
        <Field id="prq-channel" label={t("preq.f.channel")}>
          <select id="prq-channel" className="dsr-input" value={form.channel} onChange={set("channel")}>
            {CHANNELS.map((c) => (
              <option key={c} value={c}>{t(`preq.channel.${c}`)}</option>
            ))}
          </select>
        </Field>
      </div>
      <div className="prq-form-row">
        <Field id="prq-subject" label={t("preq.f.subject")} hint={fieldErr("subject")}>
          <input id="prq-subject" className="dsr-input" value={form.subject} maxLength={120} onChange={set("subject")} />
        </Field>
        <Field id="prq-contact" label={t("preq.f.contact")}>
          <input id="prq-contact" className="dsr-input" value={form.contact} maxLength={200} onChange={set("contact")} />
        </Field>
      </div>
      <Field id="prq-user" label={t("preq.f.userId")} hint={fieldErr("userId") || t("preq.f.userIdHint")}>
        <input id="prq-user" className="dsr-input" value={form.userId} maxLength={36} spellCheck={false} onChange={set("userId")} />
      </Field>
      <Field id="prq-summary" label={t("preq.f.summary")} hint={fieldErr("summary")}>
        <textarea id="prq-summary" className="dsr-ta" rows={4} value={form.summary} maxLength={2000} onChange={set("summary")} />
      </Field>
      {assignees.length ? (
        <Field id="prq-assignee" label={t("preq.f.assignee")}>
          <select id="prq-assignee" className="dsr-input" value={form.assigneeId} onChange={set("assigneeId")}>
            <option value="">{t("preq.unassigned")}</option>
            {assignees.map((a) => (
              <option key={a.id} value={a.id}>@{a.username}</option>
            ))}
          </select>
        </Field>
      ) : null}
      <DialogError text={err} />
      <DialogActions onCancel={onClose} cancelLabel={t("preq.cancel")} busy={busy} disabled={touched && !body} onSubmit={submit} submitLabel={t("preq.create")} icon={Plus} />
    </DossierDialog>
  );
}

function Drawer({ id, onClose, assignees, onChanged }) {
  const { t, locale } = useLocale();
  const trap = useModalFocusRef(ADMIN_MODAL_FOCUS);
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [closeForm, setCloseForm] = useState({ status: "completed", note: "" });
  const [closing, setClosing] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await adminFetch(`/privacy-requests/${encodeURIComponent(id)}`));
      setErr(null);
    } catch (e) {
      setErr(e?.message || t("preq.loadFailed"));
    }
  }, [id, t]);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const run = async (path, method, body) => {
    setBusy(true);
    setErr(null);
    try {
      setData(await adminFetch(path, { method, body: JSON.stringify(body) }));
      onChanged?.();
      return true;
    } catch (e) {
      setErr(e?.message || t("preq.saveFailed"));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const r = data?.request;
  const open = r ? isOpen(r.status) : false;
  const subject = r ? subjectOf(r) : null;
  const closeParsed = closeBody(closeForm);

  return (
    <OverlayPortal>
      <div className="prq-scrim" role="presentation" onClick={() => !busy && onClose()}>
        <aside ref={trap} className="prq-drawer" role="dialog" aria-modal="true" aria-label={t("preq.detail")} onClick={(e) => e.stopPropagation()}>
          <header className="prq-dhead">
            <span className="prq-dic" aria-hidden="true">
              <Scale size={18} />
            </span>
            <h2>{r ? `${t(`preq.kind.${r.kind}`)} · ${subject.key ? t(subject.key) : subject.text}` : t("preq.detail")}</h2>
            <button type="button" className="prq-icon" onClick={onClose} aria-label={t("preq.close")}>
              <X size={16} />
            </button>
          </header>
          {err ? (
            <p className="prq-err" role="alert">
              <AlertTriangle size={14} aria-hidden="true" /> {err}
            </p>
          ) : null}
          {!r ? (
            err ? null : <p className="prq-muted prq-pad">{t("preq.loading")}</p>
          ) : (
            <div className="prq-dbody">
              <div className="prq-chips">
                <span className={`prq-chip is-status-${r.status}`}>{t(`preq.status.${r.status}`)}</span>
                <DeadlineChip req={r} t={t} />
                <span className="prq-chip is-gray">{t(`preq.source.${r.source}`)}</span>
              </div>
              <dl className="prq-facts">
                <div><dt>{t("preq.f.received")}</dt><dd>{formatAppDateTime(r.receivedAt, locale)}</dd></div>
                <div><dt>{t("preq.f.due")}</dt><dd>{formatAppDate(r.dueAt, locale)}</dd></div>
                <div><dt>{t("preq.f.channel")}</dt><dd>{t(`preq.channel.${r.channel}`)}</dd></div>
                <div><dt>{t("preq.f.account")}</dt><dd>{r.user?.username ? `@${r.user.username}` : t("preq.none")}</dd></div>
                {r.contact ? <div><dt>{t("preq.f.contact")}</dt><dd className="prq-break">{r.contact}</dd></div> : null}
                {r.meta?.purgeAfter ? <div><dt>{t("preq.f.purgeAfter")}</dt><dd>{formatAppDate(r.meta.purgeAfter, locale)}</dd></div> : null}
                {r.closedAt ? <div><dt>{t("preq.f.closedAt")}</dt><dd>{formatAppDateTime(r.closedAt, locale)}</dd></div> : null}
              </dl>
              {r.summary ? <p className="prq-summary">{r.summary}</p> : null}
              {r.closureNote ? (
                <div className="prq-closure">
                  <b>{t("preq.f.closure")}</b>
                  <p>{r.closureNote}</p>
                </div>
              ) : null}

              {open ? (
                <section className="prq-sec">
                  <div className="prq-ctl">
                    <label>
                      <span>{t("preq.f.status")}</span>
                      <select className="dsr-input" value={r.status} disabled={busy} onChange={(e) => run(`/privacy-requests/${r.id}`, "PATCH", { status: e.target.value })}>
                        {OPEN_STATUSES.map((s) => (
                          <option key={s} value={s}>{t(`preq.status.${s}`)}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      <span>{t("preq.f.assignee")}</span>
                      <select className="dsr-input" value={r.assignee?.id || ""} disabled={busy} onChange={(e) => run(`/privacy-requests/${r.id}`, "PATCH", { assigneeId: e.target.value || null })}>
                        <option value="">{t("preq.unassigned")}</option>
                        {assignees.map((a) => (
                          <option key={a.id} value={a.id}>@{a.username}</option>
                        ))}
                      </select>
                    </label>
                  </div>
                </section>
              ) : null}

              <section className="prq-sec">
                <h3>{t("preq.timeline")}</h3>
                <ol className="prq-tl">
                  {(data.notes || []).map((n) => (
                    <li key={n.id} className={`is-${n.kind}`}>
                      <div className="prq-tl-head">
                        <span>{sayLine(n, t)}</span>
                        <time>{formatAppDateTime(n.createdAt, locale)}</time>
                      </div>
                      {n.body ? <p>{n.body}</p> : null}
                    </li>
                  ))}
                  {!(data.notes || []).length ? <li className="prq-muted">{t("preq.noNotes")}</li> : null}
                </ol>
                <div className="prq-note">
                  <textarea className="dsr-ta" rows={2} value={note} maxLength={2000} aria-label={t("preq.addNote")} onChange={(e) => setNote(e.target.value)} />
                  <button
                    type="button"
                    className="dsr-btn"
                    disabled={busy || !note.trim()}
                    onClick={async () => {
                      if (await run(`/privacy-requests/${r.id}/notes`, "POST", { body: note.trim() })) setNote("");
                    }}
                  >
                    {t("preq.addNote")}
                  </button>
                </div>
              </section>

              {open ? (
                <section className="prq-sec">
                  {!closing ? (
                    <button type="button" className="dsr-btn is-primary" onClick={() => setClosing(true)}>
                      <Check size={15} aria-hidden="true" />
                      {t("preq.closeRequest")}
                    </button>
                  ) : (
                    <div className="prq-closebox">
                      <h3>{t("preq.closeRequest")}</h3>
                      <Pills
                        items={CLOSED_STATUSES.map((s) => ({ id: s, label: t(`preq.status.${s}`) }))}
                        value={closeForm.status}
                        onChange={(s) => setCloseForm((f) => ({ ...f, status: s }))}
                        tone="blue"
                        label={t("preq.f.status")}
                      />
                      <textarea
                        className="dsr-ta"
                        rows={3}
                        value={closeForm.note}
                        maxLength={2000}
                        aria-label={t("preq.f.closure")}
                        onChange={(e) => setCloseForm((f) => ({ ...f, note: e.target.value }))}
                      />
                      <p className="prq-muted">{t("preq.closeHint")}</p>
                      <DialogActions
                        onCancel={() => setClosing(false)}
                        cancelLabel={t("preq.cancel")}
                        busy={busy}
                        disabled={!closeParsed.body}
                        onSubmit={async () => {
                          if (closeParsed.body && (await run(`/privacy-requests/${r.id}/close`, "POST", closeParsed.body))) setClosing(false);
                        }}
                        submitLabel={t("preq.closeConfirm")}
                        icon={Check}
                      />
                    </div>
                  )}
                </section>
              ) : null}
            </div>
          )}
        </aside>
      </div>
    </OverlayPortal>
  );
}

export default function PrivacyRequestsTab() {
  const { t, locale } = useLocale();
  const [filter, setFilter] = useState({ status: "open", kind: "", source: "", assignee: "", q: "" });
  const [search, setSearch] = useState("");
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [loading, setLoading] = useState(false);
  const [assignees, setAssignees] = useState([]);
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await adminFetch(`/privacy-requests?${listQuery(filter)}`));
      setErr(null);
    } catch (e) {
      setErr(e?.message || t("preq.loadFailed"));
    } finally {
      setLoading(false);
    }
  }, [filter, t]);
  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    const id = setTimeout(() => setFilter((f) => (f.q === search ? f : { ...f, q: search })), 300);
    return () => clearTimeout(id);
  }, [search]);
  useEffect(() => {
    if (data?.ready !== true) return;
    adminFetch("/privacy-requests/assignees")
      .then((d) => setAssignees(d?.assignees || []))
      .catch(() => setAssignees([]));
  }, [data?.ready]);

  const s = data?.summary;
  const list = data?.requests || [];
  const setF = (k, v) => setFilter((f) => ({ ...f, [k]: v }));

  return (
    <section className="prq" aria-busy={loading || undefined}>
      <div className="prq-head">
        <span className="prq-head-ic" aria-hidden="true">
          <Database size={20} />
        </span>
        <div>
          <h1>{t("preq.title")}</h1>
          <p>{t("preq.lead")}</p>
        </div>
        <button type="button" className="prq-icon" onClick={load} disabled={loading} aria-label={t("preq.refresh")}>
          <RefreshCw size={15} className={loading ? "spin" : ""} />
        </button>
        {data?.ready ? (
          <button type="button" className="dsr-btn is-primary" onClick={() => setCreating(true)}>
            <Plus size={15} aria-hidden="true" />
            {t("preq.new")}
          </button>
        ) : null}
      </div>

      {err ? (
        <p className="prq-err" role="alert">
          <AlertTriangle size={14} aria-hidden="true" /> {err}
        </p>
      ) : null}

      {data && data.ready === false ? (
        <div className="prq-card prq-empty">
          <Database size={26} aria-hidden="true" />
          <h3>{t("preq.notReadyTitle")}</h3>
          <p>{t("preq.notReadyBody")}</p>
        </div>
      ) : (
        <>
          {s?.overdue > 0 ? (
            <div className="prq-banner" role="status">
              <AlertTriangle size={16} aria-hidden="true" />
              {t("preq.overdueBanner", { n: s.overdue })}
            </div>
          ) : null}
          <div className="prq-kpis">
            <Kpi label={t("preq.kpi.open")} value={formatNumber(s?.open || 0, locale)} tone="brand" />
            <Kpi label={t("preq.kpi.overdue")} value={formatNumber(s?.overdue || 0, locale)} tone={s?.overdue ? "red" : null} />
            <Kpi label={t("preq.kpi.soon")} value={formatNumber(s?.soon || 0, locale)} tone={s?.soon ? "amber" : null} />
            <Kpi label={t("preq.kpi.unassigned")} value={formatNumber(s?.unassigned || 0, locale)} />
            <Kpi label={t("preq.kpi.closed30")} value={formatNumber(s?.closed30 || 0, locale)} />
            <Kpi
              label={t("preq.kpi.median")}
              value={s?.medianCloseDays == null ? "—" : t("preq.daysValue", { n: s.medianCloseDays })}
              tone={s?.closedLate30 ? "amber" : null}
            />
          </div>

          <div className="prq-card prq-toolbar">
            <div className="prq-seg" role="group" aria-label={t("preq.filter.status")}>
              {LIST_FILTERS.map((id) => (
                <button key={id} type="button" className={filter.status === id ? "is-on" : ""} aria-pressed={filter.status === id} onClick={() => setF("status", id)}>
                  {t(`preq.filter.${id}`)}
                </button>
              ))}
            </div>
            <div className="prq-chips-row" role="group" aria-label={t("preq.filter.kind")}>
              {["", ...KINDS].map((k) => (
                <button key={k || "all"} type="button" className={filter.kind === k ? "is-on" : ""} aria-pressed={filter.kind === k} onClick={() => setF("kind", k)}>
                  {k ? t(`preq.kind.${k}`) : t("preq.filter.allKinds")}
                </button>
              ))}
            </div>
            <div className="prq-tools">
              <select className="dsr-input" value={filter.source} onChange={(e) => setF("source", e.target.value)} aria-label={t("preq.filter.source")}>
                {SOURCE_FILTERS.map((v) => (
                  <option key={v || "all"} value={v}>{t(`preq.filter.src.${v || "all"}`)}</option>
                ))}
              </select>
              <select className="dsr-input" value={filter.assignee} onChange={(e) => setF("assignee", e.target.value)} aria-label={t("preq.filter.assignee")}>
                <option value="">{t("preq.filter.anyone")}</option>
                <option value="me">{t("preq.filter.mine")}</option>
                <option value="none">{t("preq.unassigned")}</option>
              </select>
              <label className="prq-search">
                <Search size={14} aria-hidden="true" />
                <input type="search" value={search} maxLength={64} onChange={(e) => setSearch(e.target.value)} aria-label={t("preq.search")} />
              </label>
            </div>
          </div>

          <div className="prq-card prq-list">
            {data == null ? (
              <p className="prq-muted prq-pad">{t("preq.loading")}</p>
            ) : !list.length ? (
              <div className="prq-empty">
                <Check size={24} aria-hidden="true" />
                <p>{t(`preq.empty.${filter.status}`)}</p>
              </div>
            ) : (
              <ul>
                {list.map((r) => {
                  const subj = subjectOf(r);
                  return (
                    <li key={r.id}>
                      <button type="button" className={`prq-row is-${r.deadline?.state || "ok"}`} onClick={() => setOpenId(r.id)}>
                        <span className={`prq-kind is-${r.kind}`}>{t(`preq.kind.${r.kind}`)}</span>
                        <span className="prq-row-main">
                          <b>{subj.key ? t(subj.key) : subj.text}</b>
                          <em>
                            {t(`preq.source.${r.source}`)} · {formatAppDate(r.receivedAt, locale)}
                            {r.summary ? ` · ${r.summary}` : ""}
                          </em>
                        </span>
                        <span className="prq-row-side">
                          <span className={`prq-chip is-status-${r.status}`}>{t(`preq.status.${r.status}`)}</span>
                          <DeadlineChip req={r} t={t} />
                          {r.assignee?.username ? (
                            <span className="prq-who">
                              <UserCheck size={12} aria-hidden="true" />@{r.assignee.username}
                            </span>
                          ) : isOpen(r.status) ? (
                            <span className="prq-who is-none">
                              <Clock size={12} aria-hidden="true" />
                              {t("preq.unassigned")}
                            </span>
                          ) : null}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            {data?.truncated ? <p className="prq-muted prq-pad">{t("preq.truncated")}</p> : null}
          </div>
        </>
      )}

      <NewRequestDialog open={creating} onClose={() => setCreating(false)} assignees={assignees} onCreated={(id) => { load(); if (id) setOpenId(id); }} />
      {openId ? <Drawer id={openId} onClose={() => setOpenId(null)} assignees={assignees} onChanged={load} /> : null}
    </section>
  );
}
