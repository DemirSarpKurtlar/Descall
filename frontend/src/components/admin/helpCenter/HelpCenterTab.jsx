/**
 * Yönetici Paneli › Yardım Merkezi (section "helpCenter", the owner grants it).
 * support.descall.com content: articles in 7 languages (Turkish is the source; a
 * translation saved before the last source change is "stale"), the status page
 * incidents and the numbers (views, votes, support requests by topic).
 * Server: routes/adminHelpCenter.js; every write is audited there. Before the
 * migration 20261207a_help_center.sql the list says "not set up yet".
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { adminFetch } from "../../../api/adminHttp";
import { useLocale } from "../../../context/LocaleContext";
import { formatAppDateTime } from "../../../lib/datetime";
import { formatNumber } from "../../../i18n/format.js";
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  BookOpen,
  Check,
  Eye,
  Globe,
  HelpCircle,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Search,
  ThumbsUp,
  Trash2,
} from "../../ui/Icon.jsx";
import GlassCheckbox from "../../ui/GlassCheckbox.jsx";
import { confirmAction } from "../../../lib/glassConfirm";
import DossierDialog, { DialogActions, DialogError, Field, Pills } from "../dossier/DossierDialog.jsx";
import {
  CATEGORIES,
  LEVELS,
  LIMITS,
  LIST_FILTERS,
  LOCALES,
  SERVICES,
  SOURCE_LOCALE,
  STATUSES,
  TOPICS,
  articleUrl,
  blankIncident,
  filterArticles,
  helpfulShare,
  incidentBody,
  incidentFormOf,
  incidentTitle,
  localeGaps,
  newArticleBody,
  sameText,
  slugify,
  textBody,
  textFormOf,
} from "./helpCenterModel.js";
import "../../../styles/admin-help-center.css";

const TABS = [
  { id: "articles", icon: BookOpen },
  { id: "incidents", icon: Activity },
  { id: "stats", icon: BarChart3 },
];

function errText(e, t) {
  if (e?.code === "not_ready" || e?.status === 503) return t("hlpa.notReadyBody");
  return e?.message || t("hlpa.saveFailed");
}

function LocaleDots({ article, t }) {
  return (
    <span className="hlpa-dots" role="group" aria-label={t("hlpa.langs")}>
      {LOCALES.map((l) => {
        const s = article.locales?.[l];
        const state = !s?.present ? "missing" : s.stale ? "stale" : "ok";
        return (
          <span key={l} className={`hlpa-dot is-${state}`} title={`${l} · ${t(`hlpa.lstate.${state}`)}`}>
            {l === "pt-BR" ? "pt" : l}
            <span className="hlpa-sr">{` ${t(`hlpa.lstate.${state}`)}`}</span>
          </span>
        );
      })}
    </span>
  );
}

function NotReady({ t }) {
  return (
    <div className="hlpa-card hlpa-empty" data-testid="hlpa-not-ready">
      <AlertTriangle size={22} />
      <h3>{t("hlpa.notReadyTitle")}</h3>
      <p>{t("hlpa.notReadyBody")}</p>
    </div>
  );
}

/* ---------------- new article ---------------- */

function NewArticleDialog({ open, onClose, onCreated }) {
  const { t } = useLocale();
  const blank = () => ({ title: "", slug: "", slugTouched: false, category: "account", status: "draft", summary: "", body: "", keywords: "" });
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
  const set = (k) => (e) => {
    const v = e?.target ? e.target.value : e;
    setForm((f) => {
      const next = { ...f, [k]: v };
      if (k === "title" && !f.slugTouched) next.slug = slugify(v);
      if (k === "slug") next.slugTouched = true;
      return next;
    });
  };
  const { body, errors } = newArticleBody(form);
  const fieldErr = (k) => (touched && errors[k] ? t(errors[k]) : null);
  const submit = async () => {
    setTouched(true);
    if (!body || busy) return;
    setBusy(true);
    setErr(null);
    try {
      const d = await adminFetch("/help-center/articles", { method: "POST", body: JSON.stringify(body) });
      onCreated?.(d?.article?.id || null);
      onClose();
    } catch (e) {
      setErr(errText(e, t));
    } finally {
      setBusy(false);
    }
  };
  return (
    <DossierDialog open={open} onClose={onClose} busy={busy} icon={BookOpen} tone="blue" title={t("hlpa.newTitle")} subtitle={t("hlpa.newSub")} width={640} testId="hlpa-new">
      <Field id="hlpa-n-title" label={t("hlpa.f.title")} hint={fieldErr("title")}>
        <input id="hlpa-n-title" className="dsr-input" value={form.title} maxLength={LIMITS.titleMax} onChange={set("title")} />
      </Field>
      <div className="hlpa-form-row">
        <Field id="hlpa-n-slug" label={t("hlpa.f.slug")} hint={fieldErr("slug") || t("hlpa.f.slugHint")}>
          <input id="hlpa-n-slug" className="dsr-input" value={form.slug} maxLength={LIMITS.slugMax} spellCheck={false} onChange={set("slug")} />
        </Field>
        <Field id="hlpa-n-cat" label={t("hlpa.f.category")}>
          <select id="hlpa-n-cat" className="dsr-input" value={form.category} onChange={set("category")}>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>{t(`hlpa.cat.${c}`)}</option>
            ))}
          </select>
        </Field>
      </div>
      <Field label={t("hlpa.f.status")}>
        <Pills items={STATUSES.map((s) => ({ id: s, label: t(`hlpa.status.${s}`) }))} value={form.status} onChange={set("status")} tone="blue" label={t("hlpa.f.status")} />
      </Field>
      <Field id="hlpa-n-sum" label={t("hlpa.f.summary")} hint={fieldErr("summary")}>
        <input id="hlpa-n-sum" className="dsr-input" value={form.summary} maxLength={LIMITS.summaryMax} onChange={set("summary")} />
      </Field>
      <Field id="hlpa-n-body" label={t("hlpa.f.body")} hint={fieldErr("body") || t("hlpa.f.bodyHint")}>
        <textarea id="hlpa-n-body" className="dsr-ta hlpa-mono" rows={8} value={form.body} onChange={set("body")} />
      </Field>
      <Field id="hlpa-n-kw" label={t("hlpa.f.keywords")} hint={t("hlpa.f.keywordsHint")}>
        <input id="hlpa-n-kw" className="dsr-input" value={form.keywords} onChange={set("keywords")} />
      </Field>
      <DialogError text={err} />
      <DialogActions onCancel={onClose} cancelLabel={t("hlpa.cancel")} busy={busy} disabled={touched && !body} onSubmit={submit} submitLabel={t("hlpa.create")} icon={Plus} />
    </DossierDialog>
  );
}

/* ---------------- confirm (delete language / article / incident) ---------------- */

function ConfirmDialog({ open, onClose, title, subtitle, needReason, submitLabel, onConfirm }) {
  const { t } = useLocale();
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  useEffect(() => {
    if (open) {
      setReason("");
      setErr(null);
    }
  }, [open]);
  const ok = !needReason || reason.trim().length >= 3;
  const submit = async () => {
    if (!ok || busy) return;
    setBusy(true);
    setErr(null);
    try {
      await onConfirm(reason.trim());
      onClose();
    } catch (e) {
      setErr(errText(e, t));
    } finally {
      setBusy(false);
    }
  };
  return (
    <DossierDialog open={open} onClose={onClose} busy={busy} icon={Trash2} tone="red" title={title} subtitle={subtitle} width={520} testId="hlpa-confirm">
      {needReason ? (
        <Field id="hlpa-reason" label={t("hlpa.reason")} hint={t("hlpa.reasonHint")}>
          <textarea id="hlpa-reason" className="dsr-ta" rows={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      ) : null}
      <DialogError text={err} />
      <DialogActions onCancel={onClose} cancelLabel={t("hlpa.cancel")} busy={busy} disabled={!ok} onSubmit={submit} submitLabel={submitLabel} icon={Trash2} tone="danger" />
    </DossierDialog>
  );
}

/* ---------------- editor ---------------- */

function Preview({ body, t }) {
  const [out, setOut] = useState(null);
  const seq = useRef(0);
  useEffect(() => {
    const n = ++seq.current;
    const timer = setTimeout(async () => {
      try {
        const d = await adminFetch("/help-center/preview", { method: "POST", body: JSON.stringify({ body }) });
        if (n === seq.current) setOut(d);
      } catch {
        if (n === seq.current) setOut({ html: "", failed: true });
      }
    }, 450);
    return () => clearTimeout(timer);
  }, [body]);
  if (!out) return <p className="hlpa-muted">{t("hlpa.loading")}</p>;
  if (out.failed) return <p className="hlpa-muted">{t("hlpa.previewFailed")}</p>;
  return (
    <>
      <p className="hlpa-muted">{t("hlpa.words", { n: out.words || 0 })}</p>
      {/* Server output of the help center's own markdown sanitizer (lib/helpCenter/markdown.js): escaped text, fixed tags only. */}
      <div className="hlpa-preview" dangerouslySetInnerHTML={{ __html: out.html || "" }} />
    </>
  );
}

function ArticleEditor({ id, all, onBack, onChanged }) {
  const { t, locale } = useLocale();
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [lang, setLang] = useState(SOURCE_LOCALE);
  const [form, setForm] = useState(textFormOf(null));
  const [meta, setMeta] = useState(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState(null);
  const [touched, setTouched] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const [showSource, setShowSource] = useState(false);

  const apply = useCallback((d, keepLang) => {
    setData(d);
    const a = d?.article;
    if (!a) return;
    setMeta({ slug: a.slug, category: a.category, status: a.status, sort: a.sort ?? 100, related: Array.isArray(a.related) ? a.related : [] });
    const l = keepLang || SOURCE_LOCALE;
    setForm(textFormOf(a.translations?.[l]));
  }, []);

  const load = useCallback(async () => {
    try {
      apply(await adminFetch(`/help-center/articles/${encodeURIComponent(id)}`), null);
      setErr(null);
    } catch (e) {
      setErr(errText(e, t));
    }
  }, [id, apply, t]);
  useEffect(() => {
    load();
  }, [load]);

  const a = data?.article;
  const tr = a?.translations?.[lang] || null;
  const dirty = a ? !sameText(tr, form) : false;
  const metaDirty = a && meta ? meta.slug !== a.slug || meta.category !== a.category || meta.status !== a.status || Number(meta.sort) !== (a.sort ?? 100) || JSON.stringify(meta.related) !== JSON.stringify(a.related || []) : false;
  const parsed = textBody(form);
  const fieldErr = (k) => (touched && parsed.errors[k] ? t(parsed.errors[k]) : null);

  const switchLang = async (l) => {
    if (l === lang) return;
    if (dirty && !(await confirmAction({ title: t("hlpa.discard"), confirmLabel: t("hlpa.discardOk"), cancelLabel: t("hlpa.cancel") }))) return;
    setLang(l);
    setTouched(false);
    setNotice(null);
    setForm(textFormOf(a?.translations?.[l]));
  };

  const run = async (fn, okText) => {
    setBusy(true);
    setErr(null);
    setNotice(null);
    try {
      const d = await fn();
      if (d) apply(d, lang);
      setNotice(okText);
      onChanged?.();
      return true;
    } catch (e) {
      setErr(errText(e, t));
      return false;
    } finally {
      setBusy(false);
    }
  };

  const saveText = () => {
    setTouched(true);
    if (!parsed.body) return;
    run(() => adminFetch(`/help-center/articles/${encodeURIComponent(id)}/text/${encodeURIComponent(lang)}`, { method: "PUT", body: JSON.stringify(parsed.body) }), t("hlpa.savedText"));
  };
  const saveMeta = () => {
    const patch = {};
    if (meta.slug !== a.slug) patch.slug = meta.slug.trim();
    if (meta.category !== a.category) patch.category = meta.category;
    if (meta.status !== a.status) patch.status = meta.status;
    if (Number(meta.sort) !== (a.sort ?? 100)) patch.sort = Math.max(0, Math.min(9999, Math.round(Number(meta.sort) || 0)));
    if (JSON.stringify(meta.related) !== JSON.stringify(a.related || [])) patch.related = meta.related;
    run(() => adminFetch(`/help-center/articles/${encodeURIComponent(id)}`, { method: "PATCH", body: JSON.stringify(patch) }), t("hlpa.savedMeta"));
  };

  if (!a) {
    return (
      <div className="hlpa">
        <button type="button" className="hlpa-btn is-ghost" onClick={onBack}>
          <ArrowLeft size={16} /> {t("hlpa.back")}
        </button>
        {err ? <p className="hlpa-err" role="alert">{err}</p> : <p className="hlpa-muted">{t("hlpa.loading")}</p>}
      </div>
    );
  }

  const others = all.filter((x) => x.id !== a.id);
  const toggleRelated = (rid) => setMeta((m) => ({ ...m, related: m.related.includes(rid) ? m.related.filter((x) => x !== rid) : [...m.related, rid].slice(0, 6) }));

  return (
    <div className="hlpa" data-testid="hlpa-editor">
      <div className="hlpa-edhead">
        <button type="button" className="hlpa-btn is-ghost" onClick={onBack}>
          <ArrowLeft size={16} /> {t("hlpa.back")}
        </button>
        <div className="hlpa-edtitle">
          <h2>{a.title}</h2>
          <p>
            <code>{a.slug}</code>
            {" · "}
            {t(`hlpa.cat.${a.category}`)}
            {" · "}
            {t(`hlpa.status.${a.status}`)}
          </p>
        </div>
        {a.status === "published" ? (
          <a className="hlpa-btn" href={articleUrl(lang, a.slug)} target="_blank" rel="noopener noreferrer">
            <Globe size={16} /> {t("hlpa.openSite")}
          </a>
        ) : null}
        <button type="button" className="hlpa-btn is-danger" onClick={() => setConfirm({ kind: "article" })}>
          <Trash2 size={16} /> {t("hlpa.deleteArticle")}
        </button>
      </div>

      {err ? <p className="hlpa-err" role="alert">{err}</p> : null}
      {notice ? (
        <p className="hlpa-ok" role="status">
          <Check size={16} /> {notice}
        </p>
      ) : null}

      <section className="hlpa-card hlpa-meta" aria-label={t("hlpa.metaTitle")}>
        <div className="hlpa-form-row is-4">
          <Field id="hlpa-m-slug" label={t("hlpa.f.slug")}>
            <input id="hlpa-m-slug" className="dsr-input" value={meta.slug} maxLength={LIMITS.slugMax} spellCheck={false} onChange={(e) => setMeta({ ...meta, slug: e.target.value })} />
          </Field>
          <Field id="hlpa-m-cat" label={t("hlpa.f.category")}>
            <select id="hlpa-m-cat" className="dsr-input" value={meta.category} onChange={(e) => setMeta({ ...meta, category: e.target.value })}>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>{t(`hlpa.cat.${c}`)}</option>
              ))}
            </select>
          </Field>
          <Field id="hlpa-m-sort" label={t("hlpa.f.sort")}>
            <input id="hlpa-m-sort" type="number" min={0} max={9999} className="dsr-input" value={meta.sort} onChange={(e) => setMeta({ ...meta, sort: e.target.value })} />
          </Field>
          <Field label={t("hlpa.f.status")}>
            <Pills items={STATUSES.map((s) => ({ id: s, label: t(`hlpa.status.${s}`) }))} value={meta.status} onChange={(v) => setMeta({ ...meta, status: v })} tone="blue" small label={t("hlpa.f.status")} />
          </Field>
        </div>
        <details className="hlpa-related">
          <summary>{t("hlpa.related", { n: meta.related.length })}</summary>
          <div className="hlpa-related-list">
            {others.map((o) => (
              <label key={o.id}>
                <GlassCheckbox checked={meta.related.includes(o.id)} onChange={() => toggleRelated(o.id)} />
                <span>{o.title}</span>
              </label>
            ))}
          </div>
        </details>
        <div className="hlpa-acts">
          <button type="button" className="hlpa-btn is-primary" disabled={!metaDirty || busy} onClick={saveMeta}>
            <Save size={16} /> {t("hlpa.saveMeta")}
          </button>
        </div>
      </section>

      <div className="hlpa-langs" role="tablist" aria-label={t("hlpa.langs")}>
        {LOCALES.map((l) => {
          const s = a.locales?.[l];
          const state = !s?.present ? "missing" : s.stale ? "stale" : "ok";
          return (
            <button key={l} type="button" role="tab" aria-selected={lang === l} className={`hlpa-lang is-${state}${lang === l ? " is-on" : ""}`} onClick={() => switchLang(l)}>
              <b>{l}</b>
              <span>{l === SOURCE_LOCALE ? t("hlpa.source") : t(`hlpa.lstate.${state}`)}</span>
            </button>
          );
        })}
      </div>

      {tr?.stale ? (
        <p className="hlpa-warn">
          <AlertTriangle size={16} /> {t("hlpa.staleNote")}
        </p>
      ) : null}
      {!tr ? <p className="hlpa-muted">{t("hlpa.missingNote")}</p> : null}

      <div className="hlpa-split">
        <section className="hlpa-card" aria-label={t("hlpa.textTitle")}>
          <Field id="hlpa-t-title" label={t("hlpa.f.title")} hint={fieldErr("title")}>
            <input id="hlpa-t-title" className="dsr-input" value={form.title} maxLength={LIMITS.titleMax} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </Field>
          <Field id="hlpa-t-sum" label={t("hlpa.f.summary")} hint={fieldErr("summary")}>
            <input id="hlpa-t-sum" className="dsr-input" value={form.summary} maxLength={LIMITS.summaryMax} onChange={(e) => setForm({ ...form, summary: e.target.value })} />
          </Field>
          <Field id="hlpa-t-body" label={t("hlpa.f.body")} hint={fieldErr("body") || t("hlpa.f.bodyHint")}>
            <textarea id="hlpa-t-body" className="dsr-ta hlpa-mono" rows={18} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} />
          </Field>
          <Field id="hlpa-t-kw" label={t("hlpa.f.keywords")} hint={t("hlpa.f.keywordsHint")}>
            <input id="hlpa-t-kw" className="dsr-input" value={form.keywords} onChange={(e) => setForm({ ...form, keywords: e.target.value })} />
          </Field>
          <div className="hlpa-acts">
            {lang !== SOURCE_LOCALE && tr ? (
              <button type="button" className="hlpa-btn is-danger" disabled={busy} onClick={() => setConfirm({ kind: "text" })}>
                <Trash2 size={16} /> {t("hlpa.deleteText")}
              </button>
            ) : null}
            <button type="button" className="hlpa-btn is-primary" disabled={busy || (!dirty && !tr?.stale)} onClick={saveText} data-testid="hlpa-save-text">
              <Save size={16} /> {t("hlpa.saveText", { lang })}
            </button>
          </div>
        </section>
        <section className="hlpa-card" aria-label={t("hlpa.preview")}>
          <div className="hlpa-card-head">
            <Eye size={16} />
            <h3>{t("hlpa.preview")}</h3>
            {lang !== SOURCE_LOCALE && a.translations?.[SOURCE_LOCALE] ? (
              <button type="button" className="hlpa-btn is-ghost is-small" aria-pressed={showSource} onClick={() => setShowSource((v) => !v)}>
                {showSource ? t("hlpa.showPreview") : t("hlpa.showSource")}
              </button>
            ) : null}
          </div>
          {showSource && lang !== SOURCE_LOCALE ? (
            <pre className="hlpa-source">{a.translations?.[SOURCE_LOCALE]?.body || ""}</pre>
          ) : (
            <Preview body={form.body} t={t} />
          )}
          {tr?.updatedAt ? <p className="hlpa-muted">{t("hlpa.updated", { when: formatAppDateTime(tr.updatedAt, locale) })}</p> : null}
        </section>
      </div>

      <ConfirmDialog
        open={confirm?.kind === "text"}
        onClose={() => setConfirm(null)}
        title={t("hlpa.deleteTextTitle", { lang })}
        subtitle={t("hlpa.deleteTextSub")}
        submitLabel={t("hlpa.deleteText")}
        onConfirm={async () => {
          const d = await adminFetch(`/help-center/articles/${encodeURIComponent(id)}/text/${encodeURIComponent(lang)}`, { method: "DELETE" });
          apply(d, SOURCE_LOCALE);
          setLang(SOURCE_LOCALE);
          onChanged?.();
        }}
      />
      <ConfirmDialog
        open={confirm?.kind === "article"}
        onClose={() => setConfirm(null)}
        title={t("hlpa.deleteArticleTitle")}
        subtitle={t("hlpa.deleteArticleSub")}
        needReason
        submitLabel={t("hlpa.deleteArticle")}
        onConfirm={async (reason) => {
          await adminFetch(`/help-center/articles/${encodeURIComponent(id)}`, { method: "DELETE", body: JSON.stringify({ reason }) });
          onChanged?.();
          onBack();
        }}
      />
    </div>
  );
}

/* ---------------- articles list ---------------- */

function ArticlesView({ list, onOpen, onNew }) {
  const { t } = useLocale();
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState("all");
  const [category, setCategory] = useState("");
  const rows = useMemo(() => filterArticles(list, { q, filter, category }), [list, q, filter, category]);
  return (
    <>
      <div className="hlpa-toolbar">
        <div className="hlpa-chips" role="group" aria-label={t("hlpa.filterLabel")}>
          {LIST_FILTERS.map((f) => (
            <button key={f} type="button" className={filter === f ? "is-on" : ""} aria-pressed={filter === f} onClick={() => setFilter(f)}>
              {t(`hlpa.filter.${f}`)}
            </button>
          ))}
        </div>
        <div className="hlpa-tools">
          <select className="dsr-input" value={category} onChange={(e) => setCategory(e.target.value)} aria-label={t("hlpa.f.category")}>
            <option value="">{t("hlpa.allCategories")}</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>{t(`hlpa.cat.${c}`)}</option>
            ))}
          </select>
          <label className="hlpa-search">
            <Search size={14} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t("hlpa.search")} aria-label={t("hlpa.search")} />
          </label>
          <button type="button" className="hlpa-btn is-primary" onClick={onNew} data-testid="hlpa-new-btn">
            <Plus size={16} /> {t("hlpa.newArticle")}
          </button>
        </div>
      </div>
      <div className="hlpa-card hlpa-list">
        {rows.length ? (
          <ul>
            {rows.map((a) => {
              const gaps = localeGaps(a);
              const share = helpfulShare(a.helpfulYes, a.helpfulNo);
              return (
                <li key={a.id}>
                  <button type="button" className="hlpa-row" onClick={() => onOpen(a.id)}>
                    <span className={`hlpa-chip is-${a.status === "published" ? "green" : "muted"}`}>{t(`hlpa.status.${a.status}`)}</span>
                    <span className="hlpa-row-main">
                      <b>{a.title}</b>
                      <em>
                        {t(`hlpa.cat.${a.category}`)}
                        {" · "}
                        {a.slug}
                      </em>
                    </span>
                    <span className="hlpa-row-side">
                      {gaps.stale.length ? <span className="hlpa-chip is-amber">{t("hlpa.staleCount", { n: gaps.stale.length })}</span> : null}
                      <LocaleDots article={a} t={t} />
                      <span className="hlpa-num" title={t("hlpa.views")}>
                        <Eye size={14} /> {formatNumber(a.views || 0)}
                      </span>
                      <span className="hlpa-num" title={t("hlpa.helpful")}>
                        <ThumbsUp size={14} /> {share == null ? "-" : `${share}%`}
                      </span>
                      <Pencil size={14} aria-hidden="true" />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="hlpa-muted hlpa-pad">{t("hlpa.emptyList")}</p>
        )}
      </div>
    </>
  );
}

/* ---------------- incidents ---------------- */

function IncidentDialog({ open, incident, onClose, onSaved }) {
  const { t } = useLocale();
  const [form, setForm] = useState(blankIncident);
  const [lang, setLang] = useState("tr");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState(null);
  const [touched, setTouched] = useState(false);
  useEffect(() => {
    if (open) {
      setForm(incident ? incidentFormOf(incident) : blankIncident());
      setLang("tr");
      setErr(null);
      setTouched(false);
    }
  }, [open, incident]);
  const { body, errors } = incidentBody(form);
  const fieldErr = (k) => (touched && errors[k] ? t(errors[k]) : null);
  const toggle = (s) => setForm((f) => ({ ...f, services: f.services.includes(s) ? f.services.filter((x) => x !== s) : [...f.services, s] }));
  const submit = async () => {
    setTouched(true);
    if (!body || busy) return;
    setBusy(true);
    setErr(null);
    try {
      const path = incident ? `/help-center/incidents/${encodeURIComponent(incident.id)}` : "/help-center/incidents";
      await adminFetch(path, { method: incident ? "PATCH" : "POST", body: JSON.stringify(body) });
      onSaved?.();
      onClose();
    } catch (e) {
      setErr(errText(e, t));
    } finally {
      setBusy(false);
    }
  };
  return (
    <DossierDialog open={open} onClose={onClose} busy={busy} icon={Activity} tone="amber" title={incident ? t("hlpa.incEdit") : t("hlpa.incNew")} subtitle={t("hlpa.incSub")} width={640} testId="hlpa-incident">
      <Field label={t("hlpa.f.level")} hint={fieldErr("level")}>
        <Pills items={LEVELS.map((l) => ({ id: l, label: t(`hlpa.level.${l}`) }))} value={form.level} onChange={(v) => setForm({ ...form, level: v })} tone="amber" label={t("hlpa.f.level")} />
      </Field>
      <Field label={t("hlpa.f.services")} hint={fieldErr("services")}>
        <div className="hlpa-chips" role="group" aria-label={t("hlpa.f.services")}>
          {SERVICES.map((s) => (
            <button key={s} type="button" className={form.services.includes(s) ? "is-on" : ""} aria-pressed={form.services.includes(s)} onClick={() => toggle(s)}>
              {t(`hlpa.svc.${s}`)}
            </button>
          ))}
        </div>
      </Field>
      <div className="hlpa-form-row">
        <Field id="hlpa-i-start" label={t("hlpa.f.started")} hint={fieldErr("started")}>
          <input id="hlpa-i-start" type="datetime-local" className="dsr-input" value={form.started} onChange={(e) => setForm({ ...form, started: e.target.value })} />
        </Field>
        <Field id="hlpa-i-end" label={t("hlpa.f.resolved")} hint={fieldErr("resolved") || t("hlpa.f.resolvedHint")}>
          <input id="hlpa-i-end" type="datetime-local" className="dsr-input" value={form.resolved} onChange={(e) => setForm({ ...form, resolved: e.target.value })} />
        </Field>
      </div>
      <Field label={t("hlpa.f.incLang")} hint={fieldErr("title") || t("hlpa.f.incLangHint")}>
        <Pills items={LOCALES.map((l) => ({ id: l, label: form.title[l] ? `${l} ·` : l }))} value={lang} onChange={setLang} tone="blue" small label={t("hlpa.f.incLang")} />
      </Field>
      <Field id="hlpa-i-title" label={t("hlpa.f.incTitle", { lang })}>
        <input id="hlpa-i-title" className="dsr-input" value={form.title[lang] || ""} maxLength={160} onChange={(e) => setForm({ ...form, title: { ...form.title, [lang]: e.target.value } })} />
      </Field>
      <Field id="hlpa-i-body" label={t("hlpa.f.incBody", { lang })}>
        <textarea id="hlpa-i-body" className="dsr-ta" rows={4} value={form.body[lang] || ""} maxLength={1200} onChange={(e) => setForm({ ...form, body: { ...form.body, [lang]: e.target.value } })} />
      </Field>
      <DialogError text={err} />
      <DialogActions onCancel={onClose} cancelLabel={t("hlpa.cancel")} busy={busy} disabled={touched && !body} onSubmit={submit} submitLabel={t("hlpa.save")} icon={Save} />
    </DossierDialog>
  );
}

function IncidentsView() {
  const { t, locale } = useLocale();
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [editing, setEditing] = useState(null);
  const [del, setDel] = useState(null);
  const load = useCallback(async () => {
    try {
      setData(await adminFetch("/help-center/incidents"));
      setErr(null);
    } catch (e) {
      setErr(errText(e, t));
    }
  }, [t]);
  useEffect(() => {
    load();
  }, [load]);
  const resolveNow = async (inc) => {
    try {
      await adminFetch(`/help-center/incidents/${encodeURIComponent(inc.id)}`, { method: "PATCH", body: JSON.stringify({ resolved_at: new Date().toISOString() }) });
      load();
    } catch (e) {
      setErr(errText(e, t));
    }
  };
  if (data && data.ready === false) return <NotReady t={t} />;
  const list = data?.incidents || [];
  return (
    <>
      <div className="hlpa-toolbar">
        <p className="hlpa-muted">{t("hlpa.incLead")}</p>
        <div className="hlpa-tools">
          <button type="button" className="hlpa-btn is-primary" onClick={() => setEditing({ incident: null })} data-testid="hlpa-inc-new">
            <Plus size={16} /> {t("hlpa.incNew")}
          </button>
        </div>
      </div>
      {err ? <p className="hlpa-err" role="alert">{err}</p> : null}
      <div className="hlpa-card hlpa-list">
        {!data ? (
          <p className="hlpa-muted hlpa-pad">{t("hlpa.loading")}</p>
        ) : list.length ? (
          <ul>
            {list.map((inc) => (
              <li key={inc.id} className="hlpa-inc">
                <span className={`hlpa-chip is-level-${inc.level}`}>{t(`hlpa.level.${inc.level}`)}</span>
                <span className="hlpa-row-main">
                  <b>{incidentTitle(inc, locale)}</b>
                  <em>
                    {(inc.services || []).map((s) => t(`hlpa.svc.${s}`)).join(", ")}
                    {" · "}
                    {formatAppDateTime(inc.started_at, locale)}
                    {" · "}
                    {inc.resolved_at ? t("hlpa.resolvedAt", { when: formatAppDateTime(inc.resolved_at, locale) }) : t("hlpa.ongoing")}
                  </em>
                </span>
                <span className="hlpa-row-side">
                  {!inc.resolved_at ? (
                    <button type="button" className="hlpa-btn is-small" onClick={() => resolveNow(inc)}>
                      <Check size={14} /> {t("hlpa.resolveNow")}
                    </button>
                  ) : null}
                  <button type="button" className="hlpa-btn is-small" onClick={() => setEditing({ incident: inc })}>
                    <Pencil size={14} /> {t("hlpa.edit")}
                  </button>
                  <button type="button" className="hlpa-btn is-small is-danger" onClick={() => setDel(inc)} aria-label={t("hlpa.delete")}>
                    <Trash2 size={14} />
                  </button>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="hlpa-muted hlpa-pad">{t("hlpa.incEmpty")}</p>
        )}
      </div>
      <IncidentDialog open={!!editing} incident={editing?.incident || null} onClose={() => setEditing(null)} onSaved={load} />
      <ConfirmDialog
        open={!!del}
        onClose={() => setDel(null)}
        title={t("hlpa.incDeleteTitle")}
        subtitle={del ? incidentTitle(del, locale) : ""}
        submitLabel={t("hlpa.delete")}
        onConfirm={async () => {
          await adminFetch(`/help-center/incidents/${encodeURIComponent(del.id)}`, { method: "DELETE" });
          load();
        }}
      />
    </>
  );
}

/* ---------------- stats ---------------- */

function Kpi({ label, value, tone }) {
  return (
    <div className={`hlpa-kpi${tone ? ` is-${tone}` : ""}`}>
      <span>{label}</span>
      <b className="tnum">{value}</b>
    </div>
  );
}

function StatsView({ list }) {
  const { t } = useLocale();
  const [s, setS] = useState(null);
  const [err, setErr] = useState(null);
  useEffect(() => {
    adminFetch("/help-center/stats").then(setS, (e) => setErr(errText(e, t)));
  }, [t]);
  if (err) return <p className="hlpa-err" role="alert">{err}</p>;
  if (!s) return <p className="hlpa-muted">{t("hlpa.loading")}</p>;
  const share = helpfulShare(s.helpfulYes, s.helpfulNo);
  const topics = s.requests30d?.topics || {};
  const max = Math.max(1, ...TOPICS.map((x) => topics[x] || 0));
  const top = [...(list || [])].sort((a, b) => (b.views || 0) - (a.views || 0)).slice(0, 8);
  return (
    <>
      <div className="hlpa-kpis">
        <Kpi label={t("hlpa.kpi.published")} value={`${formatNumber(s.published)} / ${formatNumber(s.articles)}`} tone="brand" />
        <Kpi label={t("hlpa.kpi.views")} value={formatNumber(s.views)} />
        <Kpi label={t("hlpa.kpi.helpful")} value={share == null ? "-" : `${share}%`} />
        <Kpi label={t("hlpa.kpi.stale")} value={formatNumber(s.stale)} tone={s.stale ? "amber" : null} />
        <Kpi label={t("hlpa.kpi.missing")} value={formatNumber(s.missing)} />
        <Kpi label={t("hlpa.kpi.requests")} value={formatNumber(s.requests30d?.total || 0)} />
      </div>
      <div className="hlpa-split">
        <section className="hlpa-card">
          <div className="hlpa-card-head">
            <HelpCircle size={16} />
            <h3>{t("hlpa.byTopic")}</h3>
            <span className="hlpa-muted">{t("hlpa.guests", { n: s.requests30d?.guests || 0 })}</span>
          </div>
          <ul className="hlpa-bars">
            {TOPICS.map((x) => (
              <li key={x}>
                <span>{t(`hlpa.cat.${x}`)}</span>
                <span className="hlpa-bar" aria-hidden="true">
                  <i style={{ width: `${((topics[x] || 0) / max) * 100}%` }} />
                </span>
                <b className="tnum">{formatNumber(topics[x] || 0)}</b>
              </li>
            ))}
          </ul>
          <div className="hlpa-chips is-static">
            {Object.entries(s.requests30d?.statuses || {}).map(([k, v]) => (
              <span key={k} className="hlpa-chip">{t(`hlpa.rstatus.${k}`)} {formatNumber(v)}</span>
            ))}
          </div>
        </section>
        <section className="hlpa-card">
          <div className="hlpa-card-head">
            <Eye size={16} />
            <h3>{t("hlpa.topArticles")}</h3>
          </div>
          <ul className="hlpa-top">
            {top.map((a) => {
              const sh = helpfulShare(a.helpfulYes, a.helpfulNo);
              return (
                <li key={a.id}>
                  <span>{a.title}</span>
                  <span className="hlpa-num">
                    <Eye size={14} /> {formatNumber(a.views || 0)}
                  </span>
                  <span className="hlpa-num">
                    <ThumbsUp size={14} /> {sh == null ? "-" : `${sh}%`}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </>
  );
}

/* ---------------- page ---------------- */

export default function HelpCenterTab() {
  const { t } = useLocale();
  const [tab, setTab] = useState("articles");
  const [data, setData] = useState(null);
  const [err, setErr] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [creating, setCreating] = useState(false);
  const load = useCallback(async () => {
    try {
      setData(await adminFetch("/help-center/articles"));
      setErr(null);
    } catch (e) {
      setErr(errText(e, t));
    }
  }, [t]);
  useEffect(() => {
    load();
  }, [load]);

  if (openId) return <ArticleEditor id={openId} all={data?.articles || []} onBack={() => setOpenId(null)} onChanged={load} />;

  return (
    <div className="hlpa" data-testid="hlpa">
      <header className="hlpa-head">
        <span className="hlpa-head-ic" aria-hidden="true">
          <HelpCircle size={20} />
        </span>
        <div>
          <h1>{t("hlpa.title")}</h1>
          <p>{t("hlpa.lead")}</p>
        </div>
        <button type="button" className="hlpa-icon" onClick={load} aria-label={t("hlpa.refresh")} title={t("hlpa.refresh")}>
          <RefreshCw size={16} />
        </button>
      </header>
      <div className="hlpa-seg" role="tablist" aria-label={t("hlpa.title")}>
        {TABS.map(({ id, icon: Ic }) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? "is-on" : ""} onClick={() => setTab(id)}>
            <Ic size={15} /> {t(`hlpa.tab.${id}`)}
          </button>
        ))}
      </div>
      {err ? <p className="hlpa-err" role="alert">{err}</p> : null}
      {data && data.ready === false && tab !== "incidents" ? <NotReady t={t} /> : null}
      {tab === "articles" && data?.ready !== false ? (
        data ? <ArticlesView list={data.articles || []} onOpen={setOpenId} onNew={() => setCreating(true)} /> : <p className="hlpa-muted">{t("hlpa.loading")}</p>
      ) : null}
      {tab === "incidents" ? <IncidentsView /> : null}
      {tab === "stats" && data?.ready !== false ? <StatsView list={data?.articles || []} /> : null}
      <NewArticleDialog open={creating} onClose={() => setCreating(false)} onCreated={(id) => { load(); if (id) setOpenId(id); }} />
    </div>
  );
}
