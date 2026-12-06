import { useCallback, useEffect, useRef, useState } from "react";
import { RefreshCw, Info, Bug, TrendingUp, TrendingDown, Minus, ChevronDown } from "../../ui/Icon.jsx";
import { adminFetch } from "../../../api/adminHttp";
import { useLocale } from "../../../context/LocaleContext";
import { formatNumber, formatTime } from "../../../i18n/format.js";
import { ColumnChart, SERIES_A, SERIES_B, fmtNum, fmtPct } from "../growth/GrowthCharts.jsx";
import {
  RANGES,
  LINK_FAIL_KEYS,
  DROP_KEYS,
  reasonName,
  reasonText,
  errorsQueryFor,
  errorsRangeFor,
  compareRows,
  kpiTone,
  tickLabel,
  chartRows,
} from "./voiceQualityModel.js";
import "../../../styles/admin-growth.css";
import "../../../styles/admin-voice-quality.css";

/**
 * Yönetici Paneli › Ses kalitesi (Dec 2026, gap analysis item 10, voice half).
 * GET /admin/voice-quality?days=1|7|30: hourly counters built from the
 * anonymous call telemetry (backend/lib/callQuality). Charts are the shared
 * hand-made SVG ones (growth/GrowthCharts.jsx). `onOpenErrors(query, range)`
 * opens Hata Kayıtları filtered to the peer link failures (only when the admin
 * may open that section).
 */

function Kpi({ label, value, hint, tone }) {
  return (
    <div className={`agr-kpi${tone ? ` is-${tone}` : ""}`}>
      <span>{label}</span>
      <strong>{value}</strong>
      {hint ? <em title={hint}>{hint}</em> : null}
    </div>
  );
}

function RangePicker({ days, setDays, t }) {
  return (
    <div className="agr-range" role="tablist" aria-label={t("voiceQuality.rangeLabel")}>
      {RANGES.map((n) => (
        <button key={n} type="button" role="tab" aria-selected={days === n} className={days === n ? "is-on" : ""} onClick={() => setDays(n)}>
          {t(`voiceQuality.range${n}`)}
        </button>
      ))}
    </div>
  );
}

/** One value in the UI locale by its kind (count, percent 0-100, rate, 1-5 score). */
function fmtValue(kind, v, locale) {
  if (v == null || Number.isNaN(Number(v))) return "–";
  if (kind === "pct") return fmtPct(v, locale);
  if (kind === "rate" || kind === "score") return formatNumber(Number(v), locale, { maximumFractionDigits: 2 });
  return fmtNum(v, locale);
}

function fmtDelta(kind, v, locale) {
  if (v == null || Number.isNaN(Number(v))) return "–";
  if (kind === "pct") return formatNumber(Number(v) / 100, locale, { style: "percent", maximumFractionDigits: 1, signDisplay: "exceptZero" });
  return formatNumber(Number(v), locale, { maximumFractionDigits: 2, signDisplay: "exceptZero" });
}

function ChangeIcon({ tone, delta }) {
  if (delta == null || tone === "same" || Number(delta) === 0) return <Minus size={14} aria-hidden="true" />;
  return Number(delta) > 0 ? <TrendingUp size={14} aria-hidden="true" /> : <TrendingDown size={14} aria-hidden="true" />;
}

function BreakdownTable({ rows, first, label, t, locale }) {
  if (!rows?.length) return <p className="muted avq-empty">{t("voiceQuality.empty")}</p>;
  return (
    <div className="avq-table-wrap">
      <table className="agr-table avq-table">
        <thead>
          <tr>
            <th scope="col">{first}</th>
            <th scope="col">{t("voiceQuality.colSessions")}</th>
            <th scope="col">{t("voiceQuality.colLinkSuccess")}</th>
            <th scope="col">{t("voiceQuality.colLinkFailed")}</th>
            <th scope="col">{t("voiceQuality.colDrops")}</th>
            <th scope="col">{t("voiceQuality.colRelay")}</th>
            <th scope="col">{t("voiceQuality.colMos")}</th>
            <th scope="col">{t("voiceQuality.colTop")}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <th scope="row">{label(r.key)}</th>
              <td>{fmtNum(r.sessions, locale)}</td>
              <td className={kpiTone("linkSuccess", r.linkSuccess) ? "is-warn" : ""}>{fmtPct(r.linkSuccess, locale)}</td>
              <td>{fmtNum(r.linkFailed, locale)}</td>
              <td className={kpiTone("dropsPerHour", r.dropsPerHour) ? "is-warn" : ""}>{fmtValue("rate", r.dropsPerHour, locale)}</td>
              <td>{fmtPct(r.relayShare, locale)}</td>
              <td className={kpiTone("mos", r.mos) ? "is-warn" : ""}>{fmtValue("score", r.mos, locale)}</td>
              <td title={r.topLinkFail ? reasonText(t, "link", r.topLinkFail) : undefined}>{r.topLinkFail ? reasonName(t, "link", r.topLinkFail) : "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export default function VoiceQualityTab({ onOpenErrors } = {}) {
  const { t, locale } = useLocale();
  const [days, setDays] = useState(1);
  const [data, setData] = useState(null);
  const [err, setErr] = useState("");
  const [loading, setLoading] = useState(true);
  // Only the newest answer may fill the page (a slow "30 gün" must not land after "24 saat").
  const seq = useRef(0);
  const load = useCallback(() => {
    const mine = ++seq.current;
    setLoading(true);
    setErr("");
    adminFetch(`/voice-quality?days=${days}`)
      .then((d) => {
        if (mine === seq.current) setData(d);
      })
      .catch((e) => {
        if (mine === seq.current) setErr(e?.message || t("voiceQuality.loadError"));
      })
      .finally(() => {
        if (mine === seq.current) setLoading(false);
      });
  }, [days, t]);
  useEffect(load, [load]);

  const ready = data?.ready === true;
  const k = data?.kpis || {};
  const bucket = data?.series?.bucket || (days <= 1 ? "hour" : "day");
  const charts = chartRows(data?.series);
  const tick = (label) => tickLabel(bucket, label);
  const openErrors = (token) => onOpenErrors?.(errorsQueryFor(token), errorsRangeFor(days));
  const platformLabel = (key) => t(`voiceQuality.platform_${key}`);
  const kindLabel = (key) => t(`voiceQuality.kind_${key}`);

  return (
    <section className="admin-section agr avq">
      <header className="agr-head">
        <div>
          <h2>{t("voiceQuality.title")}</h2>
          <p className="muted">{t("voiceQuality.subtitle")}</p>
        </div>
        <div className="agr-actions">
          <RangePicker days={days} setDays={setDays} t={t} />
          <button type="button" className="agr-icon" onClick={load} disabled={loading} aria-label={t("voiceQuality.refresh")}>
            <RefreshCw size={16} className={loading ? "spin" : ""} />
          </button>
        </div>
      </header>

      {err ? <p className="admin-inline-error">{err}</p> : null}
      {!data && loading ? <p className="muted">{t("Loading...")}</p> : null}

      {data && !ready ? (
        <div className="agr-card avq-notice" role="status">
          <Info size={18} aria-hidden="true" />
          <div>
            <h3>{t("voiceQuality.notReadyTitle")}</h3>
            <p className="muted">{t("voiceQuality.notReadyBody")}</p>
          </div>
        </div>
      ) : null}

      {ready ? (
        <>
          <div className="agr-kpis">
            <Kpi label={t("voiceQuality.kpiSessions")} value={fmtNum(k.sessions, locale)} hint={t("voiceQuality.kpiSessionsHint", { hours: fmtNum(k.talkHours, locale) })} />
            <Kpi
              label={t("voiceQuality.kpiLinkSuccess")}
              value={fmtPct(k.linkSuccess, locale)}
              hint={t("voiceQuality.kpiLinkSuccessHint", { ok: fmtNum(k.linkOk, locale), total: fmtNum(k.linkAttempts, locale) })}
              tone={kpiTone("linkSuccess", k.linkSuccess)}
            />
            <Kpi label={t("voiceQuality.kpiLinkFailed")} value={fmtNum(k.linkFailed, locale)} hint={t("voiceQuality.kpiLinkFailedHint")} />
            <Kpi
              label={t("voiceQuality.kpiDrops")}
              value={fmtValue("rate", k.dropsPerHour, locale)}
              hint={t("voiceQuality.kpiDropsHint", { n: fmtNum(k.drops, locale) })}
              tone={kpiTone("dropsPerHour", k.dropsPerHour)}
            />
            <Kpi label={t("voiceQuality.kpiRelay")} value={fmtPct(k.relayShare, locale)} hint={t("voiceQuality.kpiRelayHint", { n: fmtNum(k.pairKnown, locale) })} />
            <Kpi
              label={t("voiceQuality.kpiSetup")}
              value={fmtPct(k.setupFailRate, locale)}
              hint={t("voiceQuality.kpiSetupHint", { n: fmtNum(k.setupFailed, locale) })}
              tone={kpiTone("setupFailRate", k.setupFailRate)}
            />
            <Kpi label={t("voiceQuality.kpiNs")} value={fmtPct(k.nsBadShare, locale)} hint={t("voiceQuality.kpiNsHint")} tone={kpiTone("nsBadShare", k.nsBadShare)} />
            <Kpi
              label={t("voiceQuality.kpiMos")}
              value={fmtValue("score", k.mos, locale)}
              hint={t("voiceQuality.kpiMosHint", { n: fmtNum(k.mosSamples, locale) })}
              tone={kpiTone("mos", k.mos)}
            />
          </div>

          {!k.sessions && !k.linkFailed ? <p className="muted avq-empty">{t("voiceQuality.empty")}</p> : null}

          <div className="agr-grid2">
            <div className="agr-card">
              <h3>{t(bucket === "hour" ? "voiceQuality.seriesTitleHour" : "voiceQuality.seriesTitleDay")}</h3>
              <ColumnChart
                ariaLabel={t(bucket === "hour" ? "voiceQuality.seriesTitleHour" : "voiceQuality.seriesTitleDay")}
                locale={locale}
                rows={charts.sessions}
                series={[{ label: t("voiceQuality.seriesSessions"), color: SERIES_A }]}
                tick={tick}
              />
            </div>
            <div className="agr-card">
              <h3>{t("voiceQuality.problemsTitle")}</h3>
              <ColumnChart
                ariaLabel={t("voiceQuality.problemsTitle")}
                locale={locale}
                rows={charts.problems}
                series={[
                  { label: t("voiceQuality.seriesLinkFailed"), color: SERIES_A },
                  { label: t("voiceQuality.seriesDrops"), color: SERIES_B },
                ]}
                tick={tick}
              />
            </div>
          </div>

          <div className="agr-grid2">
            <div className="agr-card">
              <div className="avq-card-head">
                <h3>{t("voiceQuality.reasonsTitle")}</h3>
                {onOpenErrors && k.linkFailed ? (
                  <button type="button" className="avq-link" onClick={() => openErrors(null)}>
                    <Bug size={14} aria-hidden="true" />
                    {t("voiceQuality.openErrorsAll")}
                  </button>
                ) : null}
              </div>
              {data.topReasons?.length ? (
                <ul className="avq-reasons">
                  {data.topReasons.map((r) => {
                    const max = data.topReasons[0]?.count || 1;
                    return (
                      <li key={`${r.type}:${r.key}`}>
                        <div className="avq-reason-top">
                          <span className={`avq-tag is-${r.type}`}>{t(r.type === "link" ? "voiceQuality.reasonLink" : "voiceQuality.reasonDrop")}</span>
                          <strong>{reasonName(t, r.type, r.key)}</strong>
                          <b>{fmtNum(r.count, locale)}</b>
                        </div>
                        <span className="agr-bl-track avq-track">
                          <span style={{ width: `${Math.max(2, (r.count / max) * 100)}%`, background: r.type === "link" ? SERIES_A : SERIES_B }} />
                        </span>
                        <p className="muted">{reasonText(t, r.type, r.key)}</p>
                        {r.type === "link" && onOpenErrors ? (
                          <button type="button" className="avq-link" onClick={() => openErrors(r.key)}>
                            <Bug size={14} aria-hidden="true" />
                            {t("voiceQuality.openErrors")}
                          </button>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="muted avq-empty">{t("voiceQuality.reasonsEmpty")}</p>
              )}
            </div>

            <div className="agr-card">
              <h3>{t("voiceQuality.compareTitle")}</h3>
              <div className="avq-table-wrap">
                <table className="agr-table avq-table avq-compare">
                  <thead>
                    <tr>
                      <th scope="col">{t("voiceQuality.compareMetric")}</th>
                      <th scope="col">{t("voiceQuality.compareNow")}</th>
                      <th scope="col">{t("voiceQuality.comparePrev")}</th>
                      <th scope="col">{t("voiceQuality.compareChange")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {compareRows(data.compare).map((row) => (
                      <tr key={row.id}>
                        <th scope="row">{t(row.label)}</th>
                        <td>{fmtValue(row.kind, row.now, locale)}</td>
                        <td>{fmtValue(row.kind, row.prev, locale)}</td>
                        <td className={`avq-change is-${row.tone}`}>
                          <ChangeIcon tone={row.tone} delta={row.delta} />
                          <span>{fmtDelta(row.kind, row.delta, locale)}</span>
                          {row.tone === "better" || row.tone === "worse" ? (
                            <span className="avq-sr">{t(row.tone === "better" ? "voiceQuality.better" : "voiceQuality.worse")}</span>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="agr-card">
            <h3>{t("voiceQuality.byPlatform")}</h3>
            <BreakdownTable rows={data.byPlatform} first={t("voiceQuality.colPlatform")} label={platformLabel} t={t} locale={locale} />
          </div>
          <div className="agr-card">
            <h3>{t("voiceQuality.byKind")}</h3>
            <p className="muted agr-note">{t("voiceQuality.kindNote")}</p>
            <BreakdownTable rows={data.byKind} first={t("voiceQuality.colKind")} label={kindLabel} t={t} locale={locale} />
          </div>

          <details className="agr-card avq-glossary">
            <summary>
              <h3>{t("voiceQuality.glossaryTitle")}</h3>
              <ChevronDown size={16} aria-hidden="true" />
            </summary>
            <h4>{t("voiceQuality.glossaryLinks")}</h4>
            <dl>
              {LINK_FAIL_KEYS.map((key) => (
                <div key={key}>
                  <dt>{reasonName(t, "link", key)}</dt>
                  <dd>{reasonText(t, "link", key)}</dd>
                </div>
              ))}
            </dl>
            <h4>{t("voiceQuality.glossaryDrops")}</h4>
            <dl>
              {DROP_KEYS.map((key) => (
                <div key={key}>
                  <dt>{reasonName(t, "drop", key)}</dt>
                  <dd>{reasonText(t, "drop", key)}</dd>
                </div>
              ))}
            </dl>
            <h4>{t("voiceQuality.glossaryMetrics")}</h4>
            <dl>
              {["LinkSuccess", "Drops", "Relay", "Ns", "Mos"].map((id) => (
                <div key={id}>
                  <dt>{t(`voiceQuality.kpi${id}`)}</dt>
                  <dd>{t(`voiceQuality.explain${id}`)}</dd>
                </div>
              ))}
            </dl>
          </details>

          <p className="muted agr-foot">
            {t("voiceQuality.privacy")}{" "}
            {data.generatedAt ? t("voiceQuality.updated", { time: formatTime(data.generatedAt, locale) }) : null}
          </p>
        </>
      ) : null}
    </section>
  );
}
