/**
 * İşlem kaydı, Dec 2026:
 *   TargetHistory  one target's whole history (a user, a server, a promo code, ...):
 *                  every action about it from every audit table, merged by time,
 *                  with category counts, who acted most and the first / last action.
 *                  GET /admin/audit/target?id=
 *   ChainDialog    "Zincir doğrulama": checks the tamper-evident hash chain of
 *                  admin_audit (prev_hash / row_hash). GET /admin/audit/chain
 * Both render through OverlayPortal (document.body).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { adminFetch } from "../../../api/adminHttp";
import OverlayPortal from "../../ui/OverlayPortal.jsx";
import { Link, RefreshCw, Server, ShieldCheck, SlidersHorizontal, User, X } from "../../ui/Icon.jsx";
import { formatDate, formatNumber } from "../../../i18n/format.js";
import { ActionChip, Av, AuditDialog, useFocusTrap } from "./AuditUi.jsx";
import { CAT_TONE, chainView, handle, historyCategories, qs } from "./auditModel.js";
import { relText, sentenceText } from "./auditText.js";

const PAGE = 60;

/* ------------------------------------------------------------------ */
/* one target's history                                                */
/* ------------------------------------------------------------------ */

export function TargetHistory({ target, onClose, onOpenEntry, onFilter, onDossier, can, now, t, locale, covered = false }) {
  const open = Boolean(target?.id);
  const ref = useRef(null);
  const seq = useRef(0);
  const [state, setState] = useState({ loading: false, more: false, err: "", data: null });
  // An entry opened from the list lies on top (its own trap owns Esc and Tab until it closes).
  useFocusTrap(open && !covered, ref, onClose, { initial: "[data-autofocus]" });

  const load = useCallback(
    async (cursor = null) => {
      if (!target?.id) return;
      const my = ++seq.current;
      setState((s) => ({ ...s, loading: !cursor, more: Boolean(cursor), err: "" }));
      try {
        const d = await adminFetch(`/audit/target${qs({ id: target.id, limit: PAGE, cursor })}`);
        if (my !== seq.current) return;
        setState((s) => {
          if (!cursor || !s.data) return { loading: false, more: false, err: "", data: d };
          const seen = new Set(s.data.entries.map((e) => e.id));
          const entries = [...s.data.entries, ...(d.entries || []).filter((e) => !seen.has(e.id))];
          const byCategory = { ...s.data.stats.byCategory };
          for (const [k, v] of Object.entries(d.stats?.byCategory || {})) byCategory[k] = (byCategory[k] || 0) + v;
          return {
            loading: false,
            more: false,
            err: "",
            data: {
              ...s.data,
              entries,
              nextCursor: d.nextCursor || null,
              users: { ...s.data.users, ...(d.users || {}) },
              servers: { ...s.data.servers, ...(d.servers || {}) },
              stats: { ...s.data.stats, count: entries.length, more: Boolean(d.nextCursor), byCategory, first: d.stats?.first || s.data.stats.first },
            },
          };
        });
      } catch (e) {
        if (my !== seq.current) return;
        setState((s) => ({ ...s, loading: false, more: false, err: e?.message || t("auditLog.history.failed") }));
      }
    },
    [target?.id, t]
  );

  useEffect(() => {
    if (!open) return;
    setState({ loading: true, more: false, err: "", data: null });
    load();
  }, [open, load]);

  if (!open) return null;
  const d = state.data;
  const subject = d?.subject || { kind: target.kind || "other" };
  const users = d?.users || {};
  const servers = d?.servers || {};
  const name =
    subject.kind === "user" && subject.user
      ? handle(subject.user.username)
      : subject.kind === "server" && subject.server
        ? subject.server.name || target.label || target.id
        : target.label || target.id;
  const entries = d?.entries || [];
  const cats = historyCategories(d?.stats?.byCategory);
  const fmt = (at) => (at ? formatDate(at, locale, { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "");

  return (
    <OverlayPortal>
      <div className="alg-drawer-wrap alg-hist-wrap" aria-hidden={covered ? "true" : undefined}>
        <div className="alg-dim" onMouseDown={onClose} aria-hidden="true" />
        <aside ref={ref} className="alg-drawer alg-hist" role="dialog" aria-modal="true" aria-label={t("auditLog.history.label", { target: name })} tabIndex={-1} data-testid="audit-history">
          <header className="alg-dh">
            {subject.kind === "user" ? (
              <Av user={subject.user} name={name} size="l" />
            ) : (
              <span className="alg-aic is-violet" aria-hidden="true">
                {subject.kind === "server" ? <Server size={20} /> : <Link size={20} />}
              </span>
            )}
            <div className="alg-dh-t">
              <h2>
                {subject.kind === "user" && subject.user?.displayName ? subject.user.displayName : name}
                {subject.server?.deleted ? <span className="alg-chip is-red">{t("auditLog.history.deleted")}</span> : null}
                {subject.user?.isBanned ? <span className="alg-chip is-red">{t("auditLog.drawer.banned")}</span> : null}
                {subject.user?.isAdmin ? <span className="alg-chip is-blue">{t("auditLog.drawer.admin")}</span> : null}
              </h2>
              <p>
                {t(`auditLog.history.kind.${subject.kind === "user" || subject.kind === "server" ? subject.kind : "other"}`)}
                {subject.kind === "user" && subject.user?.displayName ? (
                  <>
                    {" "}
                    <span className="alg-dot-sep">·</span> {name}
                  </>
                ) : null}
              </p>
            </div>
            <button type="button" className="alg-mbtn" onClick={onClose} aria-label={t("auditLog.close")} data-autofocus>
              <X size={20} />
            </button>
          </header>

          <div className="alg-dbody">
            {state.err && !d ? (
              <div className="alg-hist-empty">
                <p className="alg-err">{state.err}</p>
                <button type="button" className="alg-btn is-ghost" onClick={() => load()}>
                  {t("auditLog.retry")}
                </button>
              </div>
            ) : null}
            {state.loading && !d ? (
              <div className="alg-hist-list" aria-busy="true">
                {Array.from({ length: 5 }, (_, i) => (
                  <span key={i} className="alg-skel" style={{ height: 38, borderRadius: 10 }} />
                ))}
              </div>
            ) : null}

            {d ? (
              <>
                <div className="alg-hist-stats">
                  <div className="alg-hist-stat">
                    <b className="tnum">
                      {formatNumber(d.stats?.count || 0, locale)}
                      {d.stats?.more ? "+" : ""}
                    </b>
                    <small>{t("auditLog.history.count", { n: d.stats?.count || 0 })}</small>
                  </div>
                  <div className="alg-hist-stat">
                    <b>{d.stats?.first ? relText(d.stats.first, now, t) : "—"}</b>
                    <small>{d.stats?.more ? t("auditLog.history.firstLoaded") : t("auditLog.history.first")}</small>
                  </div>
                  <div className="alg-hist-stat">
                    <b>{d.stats?.last ? relText(d.stats.last, now, t) : "—"}</b>
                    <small>{t("auditLog.history.last")}</small>
                  </div>
                </div>
                {d.stats?.first ? (
                  <p className="alg-muted alg-small">{t("auditLog.history.span", { from: fmt(d.stats.first), to: fmt(d.stats.last) })}</p>
                ) : null}

                {cats.length ? (
                  <div>
                    <div className="alg-lab">{t("auditLog.history.byCategory")}</div>
                    <div className="alg-hist-chips">
                      {cats.map((c) => (
                        <span key={c.id} className={`alg-mk is-${CAT_TONE[c.id] || "gray"}`}>
                          {t(`auditLog.cat.${c.id}`)} <b className="tnum">{formatNumber(c.n, locale)}</b>
                        </span>
                      ))}
                    </div>
                  </div>
                ) : null}

                {d.stats?.actors?.length ? (
                  <div>
                    <div className="alg-lab">{t("auditLog.history.actors")}</div>
                    <div className="alg-hist-chips">
                      {d.stats.actors.map((a) => (
                        <span key={a.name} className="alg-mk">
                          {handle(a.name)} <b className="tnum">{formatNumber(a.n, locale)}</b>
                        </span>
                      ))}
                    </div>
                  </div>
                ) : null}

                <div>
                  <div className="alg-lab">{t("auditLog.history.timeline")}</div>
                  {!entries.length ? <p className="alg-muted">{t("auditLog.history.empty")}</p> : null}
                  <ol className="alg-hist-list">
                    {entries.map((e) => (
                      <li key={e.id}>
                        <button type="button" className="alg-hist-row" onClick={() => onOpenEntry(e)} data-testid="audit-history-row">
                          <ActionChip action={e.action} category={e.category} t={t} compact />
                          <span className="alg-t">{sentenceText(e, users, servers, t, locale)}</span>
                          <span className="alg-muted tnum" title={fmt(e.at)}>
                            {relText(e.at, now, t)}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ol>
                  {d.nextCursor ? (
                    <div className="alg-more">
                      <button type="button" className="alg-btn is-ghost" disabled={state.more} onClick={() => load(d.nextCursor)} data-testid="audit-history-more">
                        {state.more ? t("auditLog.table.loadingMore") : t("auditLog.table.loadMore")}
                      </button>
                    </div>
                  ) : entries.length ? (
                    <p className="alg-muted alg-small alg-more">{t("auditLog.table.end")}</p>
                  ) : null}
                  {state.err && d ? <p className="alg-err">{state.err}</p> : null}
                </div>
              </>
            ) : null}
          </div>

          <footer className="alg-dfoot">
            <button type="button" className="alg-btn" onClick={() => onFilter(target.id)}>
              <SlidersHorizontal size={18} />
              {t("auditLog.history.filter")}
            </button>
            {subject.kind === "user" && subject.user?.id && can("people") ? (
              <button type="button" className="alg-btn alg-ml" onClick={() => onDossier(subject.user.id)}>
                <User size={18} />
                {t("auditLog.drawer.dossier")}
              </button>
            ) : null}
          </footer>
        </aside>
      </div>
    </OverlayPortal>
  );
}

/* ------------------------------------------------------------------ */
/* hash chain                                                          */
/* ------------------------------------------------------------------ */

const DEPTHS = [200, 1000];

export function ChainDialog({ open, onClose, onOpenEntry, t, locale }) {
  const [depth, setDepth] = useState(DEPTHS[0]);
  const [state, setState] = useState({ loading: false, err: "", data: null });
  const seq = useRef(0);

  const run = useCallback(
    async (n, fresh = false) => {
      const my = ++seq.current;
      setState((s) => ({ ...s, loading: true, err: "" }));
      try {
        const d = await adminFetch(`/audit/chain${qs({ n, fresh: fresh ? "1" : null })}`);
        if (my === seq.current) setState({ loading: false, err: "", data: d });
      } catch (e) {
        if (my === seq.current) setState((s) => ({ loading: false, err: e?.message || t("auditLog.chain.failed"), data: s.data }));
      }
    },
    [t]
  );

  useEffect(() => {
    if (open) run(depth);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const view = state.data ? chainView(state.data) : null;
  const broken = state.data?.broken || [];

  return (
    <AuditDialog
      open={open}
      onClose={onClose}
      icon={ShieldCheck}
      tone={view?.tone === "red" ? "red" : "blue"}
      title={t("auditLog.chain.title")}
      subtitle={t("auditLog.chain.subtitle")}
      width={600}
      testId="audit-chain"
    >
      <div>
        <div className="alg-lab">{t("auditLog.chain.depth")}</div>
        <div className="alg-pills" role="group" aria-label={t("auditLog.chain.depth")}>
          {DEPTHS.map((n) => (
            <button
              key={n}
              type="button"
              className={`alg-pill${depth === n ? " is-on" : ""}`}
              aria-pressed={depth === n}
              disabled={state.loading}
              onClick={() => {
                setDepth(n);
                run(n);
              }}
            >
              {t("auditLog.chain.lastN", { n })}
            </button>
          ))}
        </div>
      </div>

        {state.loading && !state.data ? <p className="alg-muted" aria-busy="true">{t("auditLog.chain.checking")}</p> : null}
        {state.err ? <p className="alg-err">{state.err}</p> : null}

        {view ? (
          <div className={`alg-chainp-res is-${view.tone}`} role="status" data-testid="audit-chain-result" data-state={view.state}>
            <b>{t(view.key, view.vars)}</b>
            {view.state === "ok" || view.state === "broken" ? (
              <small>
                {t("auditLog.chain.stats", { checked: state.data.checked || 0, chained: state.data.chained || 0 })}
                {state.data.checkedAt ? (
                  <>
                    {" "}
                    <span className="alg-dot-sep">·</span> {formatDate(state.data.checkedAt, locale, { hour: "2-digit", minute: "2-digit", second: "2-digit" })}
                  </>
                ) : null}
              </small>
            ) : null}
            {view.state === "notReady" ? <small>{t("auditLog.chain.notReadyHint")}</small> : null}
            {view.state === "notStarted" ? <small>{t("auditLog.chain.notStartedHint")}</small> : null}
            {view.warnUnchained ? <small className="alg-chainp-warn">{t("auditLog.chain.unchainedRecent", { n: state.data.unchainedRecent })}</small> : null}
          </div>
        ) : null}

        {broken.length ? (
          <div>
            <div className="alg-lab">{t("auditLog.chain.brokenList")}</div>
            <ol className="alg-hist-list">
              {broken.slice(0, 20).map((b) => (
                <li key={`${b.id}-${b.kind}`}>
                  <button type="button" className="alg-hist-row" onClick={() => onOpenEntry({ id: String(b.id) })}>
                    <span className="alg-mk is-red tnum">{t("auditLog.chain.position", { n: b.position })}</span>
                    <span className="alg-t">{t(b.kind === "missing_prev" ? "auditLog.chain.kindMissing" : "auditLog.chain.kindHash")}</span>
                    <span className="alg-muted tnum">{b.at ? formatDate(b.at, locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" }) : ""}</span>
                  </button>
                </li>
              ))}
            </ol>
          </div>
        ) : null}

        <p className="alg-muted alg-small">{t("auditLog.chain.explain")}</p>
      <div className="alg-row">
        <button type="button" className="alg-btn is-ghost" onClick={onClose}>
          {t("auditLog.close")}
        </button>
        <button type="button" className="alg-btn is-brand" disabled={state.loading} onClick={() => run(depth, true)} data-testid="audit-chain-run">
          <RefreshCw size={18} />
          {state.loading ? t("auditLog.chain.checking") : t("auditLog.chain.run")}
        </button>
      </div>
    </AuditDialog>
  );
}
