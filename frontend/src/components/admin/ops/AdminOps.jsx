/**
 * Yönetici Paneli › Operasyon (section "ops", Dec 2026, admin gap analysis items 9 and 5).
 *   Sağlık            background jobs, database breaker, rate-limit refusals, runtime, per
 *                     node (GET /admin/ops, polled every 10 s while the page is visible)
 *   Masaüstü geçişi   the Electron -> Tauri rollout console (GET/PATCH/POST
 *                     /admin/desktop-migration*), every change confirmed with a reason
 * Same design language as Sunucu Ağı / Admin Token: the .atk kit (admin-tokens.css) plus
 * styles/admin-ops.css (prefix aop-, container queries on the atk container).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocale } from "../../../context/LocaleContext";
import { formatDate, formatNumber } from "../../../i18n/format.js";
import { AlertTriangle, ChevronRight, Database, Gauge, RefreshCw, Server, WindowsLogo } from "../../ui/Icon.jsx";
import { Toast } from "../tokens/TokenUi.jsx";
import OpsHealth, { OpsHealthSkeleton } from "./OpsHealth.jsx";
import DesktopMigrationPanel, { DesktopMigrationSkeleton } from "./DesktopMigrationPanel.jsx";
import { opsApi } from "./opsApi.js";
import { POLL_MS, agoLabel, breakerTone, errorKey, levelTone } from "./opsModel.js";
import "../../../styles/admin-tokens.css";
import "../../../styles/admin-ops.css";

const TABS = ["health", "desktop"];

function usePageVisible() {
  const [visible, setVisible] = useState(() => typeof document === "undefined" || !document.hidden);
  useEffect(() => {
    if (typeof document === "undefined") return undefined;
    const on = () => setVisible(!document.hidden);
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, []);
  return visible;
}

function useOpsFmt() {
  const { t, locale } = useLocale();
  return useMemo(
    () => ({
      t,
      locale,
      L: (l) => (l ? t(l.key, l.vars) : ""),
      n: (v) => formatNumber(Number(v) || 0, locale, { maximumFractionDigits: 2 }),
      dt: (v) => formatDate(typeof v === "number" ? new Date(v).toISOString() : v, locale, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" }),
      clock: (v) => formatDate(typeof v === "number" ? new Date(v).toISOString() : v, locale, { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
    }),
    [t, locale]
  );
}

export default function AdminOps({ initialTab = "health", onGoto }) {
  const f = useOpsFmt();
  const { t, L } = f;
  const visible = usePageVisible();
  const [tab, setTab] = useState(TABS.includes(initialTab) ? initialTab : "health");
  const [report, setReport] = useState(null);
  const [reportErr, setReportErr] = useState(null);
  const [migration, setMigration] = useState(null);
  const [migrationErr, setMigrationErr] = useState(null);
  const [loading, setLoading] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [toast, setToast] = useState(null);
  const toastTimer = useRef(null);
  const seq = useRef(0);

  const notify = useCallback((text, tone = "ok") => {
    setToast({ text, tone, id: Date.now() });
    clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 4500);
  }, []);
  useEffect(() => () => clearTimeout(toastTimer.current), []);

  const loadReport = useCallback(async () => {
    const my = ++seq.current;
    try {
      const d = await opsApi.report();
      if (my !== seq.current) return;
      setReport(d);
      setReportErr(null);
    } catch (e) {
      if (my === seq.current) setReportErr(e);
    }
  }, []);

  const loadMigration = useCallback(async () => {
    try {
      setMigration(await opsApi.migration());
      setMigrationErr(null);
    } catch (e) {
      setMigrationErr(e);
    }
  }, []);

  const refresh = useCallback(async () => {
    setLoading(true);
    try {
      await (tab === "desktop" ? loadMigration() : loadReport());
    } finally {
      setLoading(false);
    }
  }, [tab, loadMigration, loadReport]);

  useEffect(() => {
    if (tab === "health") loadReport();
    else loadMigration();
  }, [tab, loadReport, loadMigration]);

  // Live while the page is visible: the report every 10 s (the server caches it 5 s).
  useEffect(() => {
    if (!visible || tab !== "health") return undefined;
    const id = setInterval(loadReport, POLL_MS);
    return () => clearInterval(id);
  }, [visible, tab, loadReport]);

  useEffect(() => {
    if (!visible) return undefined;
    const id = setInterval(() => setNow(Date.now()), 5000);
    return () => clearInterval(id);
  }, [visible]);

  const summary = report?.summary || null;
  const self = report?.nodes?.find((n) => n.self) || report?.nodes?.[0] || null;
  const err = tab === "health" ? reportErr : migrationErr;
  const hasData = tab === "health" ? Boolean(report) : Boolean(migration);

  const header = (
    <header className="atk-head aop-head">
      <div className="atk-head-t">
        <nav className="atk-crumb" aria-label={t("aops.title")}>
          <span>{t("aops.crumbRoot")}</span>
          <ChevronRight size={12} aria-hidden="true" />
          <span>{t("aops.crumbGroup")}</span>
          <ChevronRight size={12} aria-hidden="true" />
          <b>{t("aops.title")}</b>
        </nav>
        <h1>{t("aops.title")}</h1>
        <p className="atk-lead">{t("aops.lead")}</p>
        <div className="atk-badges" data-testid="aops-chips">
          <span className={`atk-bdg${summary?.staleNodes ? " is-warn" : ""}`}>
            <Server size={12} aria-hidden="true" />
            {summary ? t("aops.chip.nodes", { n: f.n(summary.nodes) }) : t("aops.loading")}
          </span>
          <span className={`atk-bdg${self && breakerTone(self.breaker?.state) !== "ok" ? " is-warn" : ""}`}>
            <Database size={12} aria-hidden="true" />
            {self ? t(`aops.chip.breaker.${self.breaker?.state === "open" ? "open" : self.breaker?.state === "half_open" ? "half" : "closed"}`) : t("aops.dash")}
          </span>
          <span className={`atk-bdg${summary && levelTone(summary.level) !== "ok" ? " is-warn" : ""}`} data-testid="aops-level">
            <Gauge size={12} aria-hidden="true" />
            {summary ? t(`aops.chip.level.${levelTone(summary.level)}`) : t("aops.dash")}
          </span>
        </div>
      </div>
      <div className="atk-head-a">
        <span className={`atk-live${visible ? "" : " is-muted"}`}>
          {visible ? t("aops.chip.updated", { when: L(agoLabel(tab === "health" ? report?.generatedAt : null, now)) }) : t("aops.chip.paused")}
        </span>
        <button type="button" className="atk-btn" onClick={refresh} disabled={loading} data-testid="aops-refresh">
          <RefreshCw size={15} className={loading ? "aop-spin" : undefined} />
          {t("aops.refresh")}
        </button>
      </div>
      <div className="atk-seg aop-tabs" role="tablist" aria-label={t("aops.title")}>
        {TABS.map((k) => (
          <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "is-on" : ""} onClick={() => setTab(k)} data-testid={`aops-tab-${k}`}>
            {k === "health" ? <Gauge size={13} aria-hidden="true" /> : <WindowsLogo size={13} aria-hidden="true" />}
            {t(`aops.tab.${k}`)}
          </button>
        ))}
      </div>
    </header>
  );

  return (
    <div className="atk aop" data-testid="admin-ops" data-tab={tab}>
      {header}
      {err && !hasData ? (
        <section className="atk-glass atk-state" data-testid="aops-error">
          <span className="atk-state-ic is-red" aria-hidden="true">
            <AlertTriangle size={24} />
          </span>
          <h2>{t("aops.fail.title")}</h2>
          <p>{t(errorKey(err))}</p>
          <button type="button" className="atk-btn" onClick={refresh}>
            <RefreshCw size={14} />
            {t("aops.retry")}
          </button>
        </section>
      ) : tab === "health" ? (
        report ? (
          <OpsHealth f={f} data={report} now={now} />
        ) : (
          <OpsHealthSkeleton />
        )
      ) : migration ? (
        <DesktopMigrationPanel f={f} data={migration} now={now} onChanged={loadMigration} notify={notify} />
      ) : (
        <DesktopMigrationSkeleton />
      )}
      {tab === "health" && report && onGoto ? (
        <p className="aop-links">
          <button type="button" className="atk-btn is-sm is-ghost" onClick={() => onGoto("errors")}>
            {t("aops.link.errors")}
          </button>
          <button type="button" className="atk-btn is-sm is-ghost" onClick={() => onGoto("system")}>
            {t("aops.link.system")}
          </button>
        </p>
      ) : null}
      <Toast toast={toast} onClose={() => setToast(null)} onUndo={() => {}} />
    </div>
  );
}
