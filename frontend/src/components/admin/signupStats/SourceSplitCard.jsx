/**
 * Kayıt İstatistikleri › Kaynaklar: the range's sign-up sources with "direct" split into
 * what it really was (apps, invites, in-app browsers, ...). List on the left, the selected
 * source's details in the side panel on the right (below on narrow windows).
 * Data: stats.sourceSplit.first | .last (backend lib/signupDirectSplit.js).
 */
import { useEffect, useMemo, useState } from "react";
import { useLocale } from "../../../context/LocaleContext";
import { formatNumber } from "../../../i18n/format.js";
import { num } from "./statsModel.js";
import {
  FAMILY_COLOR,
  captureGap,
  defaultSelection,
  detailName,
  groupByFamily,
  heardName,
  mixSegments,
  platformName,
  resolveSelection,
  sourceColor,
  sourceName,
  subDescription,
  subName,
} from "./sourceSplitModel.js";

const pct1 = (p, locale) => formatNumber((Number(p) || 0) / 100, locale, { style: "percent", maximumFractionDigits: 1 });

function Track({ value, color }) {
  return (
    <span className="ss-track" aria-hidden="true">
      <i style={{ width: `${Math.max(0, Math.min(100, value))}%`, background: color }} />
    </span>
  );
}

function Chips({ rows, label, total, locale }) {
  return (
    <div className="ss-chips">
      {rows.map((r) => (
        <span key={r.key} className="ss-chipx">
          <span className="k">{label(r.key)}</span>
          <b>{num(r.count, locale)}</b>
          {total ? <small>{pct1((r.count / total) * 100, locale)}</small> : null}
        </span>
      ))}
    </div>
  );
}

function Panel({ sel, t, locale }) {
  if (!sel) return <div className="ss-panel ss-panel-empty">{t("srcx.pick")}</div>;
  if (sel.kind === "sub") {
    const s = sel.sub;
    return (
      <div className="ss-panel" aria-live="polite">
        <div className="ss-ph">
          <span className="ss-fam" style={{ "--ss-c": FAMILY_COLOR[s.family] }}>{t(`srcx.family.${s.family}`)}</span>
          <h3>{subName(s.key, t)}</h3>
          <div className="ss-big">
            <b>{num(s.count, locale)}</b>
            <span>{t("srcx.detail.count", { n: s.count })}</span>
          </div>
          <div className="ss-shares">
            <span>{t("srcx.ofDirect", { pct: pct1(s.pctOfDirect, locale) })}</span>
            <span>{t("srcx.ofAll", { pct: pct1(s.pct, locale) })}</span>
          </div>
          <p className="ss-desc">{subDescription(s, t)}</p>
        </div>
        <div className="ss-sec">
          <h4>{t("srcx.detail.platforms")}</h4>
          <Chips rows={s.platforms || []} label={(k) => platformName(k, t)} total={s.count} locale={locale} />
        </div>
        <div className="ss-sec">
          <h4>{t("srcx.detail.heard")}</h4>
          {s.heard?.length ? (
            <Chips rows={s.heard} label={(k) => heardName(k, t)} total={0} locale={locale} />
          ) : (
            <div className="ss-muted">{t("srcx.detail.noHeard")}</div>
          )}
        </div>
        {s.details?.length ? (
          <div className="ss-sec">
            <h4>{t("srcx.detail.details")}</h4>
            <ul className="ss-dl">
              {s.details.map((d) => (
                <li key={d.key}>
                  <span title={d.key}>{detailName(d.key, t)}</span>
                  <b>{num(d.count, locale)}</b>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    );
  }
  const src = sel.source;
  const families = src.key === "direct" ? groupByFamily(src.subs || [], src.count) : [];
  return (
    <div className="ss-panel" aria-live="polite">
      <div className="ss-ph">
        <h3>{sourceName(src.key, t)}</h3>
        <div className="ss-big">
          <b>{num(src.count, locale)}</b>
          <span>{t("srcx.detail.count", { n: src.count })}</span>
        </div>
        <div className="ss-shares">
          <span>{t("srcx.ofAll", { pct: pct1(src.pct, locale) })}</span>
        </div>
      </div>
      {families.length ? (
        <div className="ss-sec">
          {families.map((g) => (
            <div key={g.family} className="ss-frow">
              <span className="ss-dot" style={{ background: FAMILY_COLOR[g.family] }} />
              <span className="k">{t(`srcx.family.${g.family}`)}</span>
              <Track value={g.pctOfDirect} color={FAMILY_COLOR[g.family]} />
              <b>{num(g.count, locale)}</b>
              <small>{pct1(g.pctOfDirect, locale)}</small>
            </div>
          ))}
        </div>
      ) : null}
      {src.hosts?.length ? (
        <div className="ss-sec">
          <h4>{t("srcx.detail.details")}</h4>
          <ul className="ss-dl">
            {src.hosts.map((h) => (
              <li key={h.key || "-"}>
                <span>{h.key || t("srcx.src.unknown")}</span>
                <b>{num(h.count, locale)}</b>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

export default function SourceSplitCard({ split: splitBoth, cap, onCsv, csvBusy, narrow }) {
  const { t, locale } = useLocale();
  const [touch, setTouch] = useState("first");
  const split = splitBoth?.[touch] || null;
  const [open, setOpen] = useState(() => new Set(["direct"]));
  const [selected, setSelected] = useState(() => defaultSelection(splitBoth?.first));
  useEffect(() => {
    if (!split) return;
    if (!resolveSelection(split, selected)) setSelected(defaultSelection(split));
  }, [split, selected]);
  const sel = useMemo(() => resolveSelection(split, selected), [split, selected]);
  const segments = useMemo(() => mixSegments(split), [split]);
  if (!split) return null;
  const n = (v) => num(v, locale);
  const d = split.direct;
  const gap = captureGap(split);
  const toggle = (key) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  return (
    <div className={`st-card ss${narrow ? " ss-narrow" : ""}`} data-testid="signup-source-split">
      <div className="st-ch ss-ch">
        <b>{t("srcx.title")}</b>
        <span className="mut ss-cap">{cap}</span>
        <div className="st-seg ss-seg" role="tablist" aria-label={t("srcx.touchAria")}>
          {["first", "last"].map((k) => (
            <button key={k} type="button" role="tab" aria-selected={touch === k} className={touch === k ? "on" : ""} onClick={() => setTouch(k)}>
              {t(k === "first" ? "srcx.touchFirst" : "srcx.touchLast")}
            </button>
          ))}
        </div>
        <button type="button" className="st-pill" aria-label={t("srcx.csvAria")} onClick={() => onCsv?.(touch)} disabled={csvBusy || !split.total}>
          {t("srcx.csv")}
        </button>
      </div>

      <div className="ss-kpis">
        <div className="ss-kpi">
          <div className="l">{t("srcx.kpi.signups")}</div>
          <div className="v">{n(split.total)}</div>
          <div className="s">{t("srcx.kpi.signupsSub")}</div>
        </div>
        <div className="ss-kpi">
          <div className="l">{t("srcx.kpi.direct")}</div>
          <div className="v">{n(d.count)}</div>
          <div className="s">{t("srcx.kpi.directSub", { pct: pct1(d.pct, locale) })}</div>
        </div>
        <div className="ss-kpi is-accent">
          <div className="l">{t("srcx.kpi.explained")}</div>
          <div className="v">{pct1(d.explainedPct, locale)}</div>
          <div className="s">{t("srcx.kpi.explainedSub", { explained: n(d.explained), direct: n(d.count) })}</div>
        </div>
        <div className="ss-kpi">
          <div className="l">{t("srcx.kpi.coverage")}</div>
          <div className="v">{pct1(split.coverage.pct, locale)}</div>
          <div className="s">{t("srcx.kpi.coverageSub", { n: n(split.coverage.withSignal), total: n(split.total) })}</div>
        </div>
      </div>

      {split.total ? (
        <div className="ss-mix" role="img" aria-label={t("srcx.mixAria")}>
          {segments.map((s) => (
            <i
              key={s.key}
              style={{ width: `${s.pct}%`, background: s.color }}
              title={`${s.family ? `${sourceName("direct", t)} · ${t(`srcx.family.${s.family}`)}` : sourceName(s.source, t)}: ${n(s.count)} (${pct1(s.pct, locale)})`}
            />
          ))}
        </div>
      ) : null}

      {gap > 0 ? (
        <div className="ss-gap" role="status">
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 3 2 20h20L12 3z" />
            <path d="M12 10v4M12 17h.01" />
          </svg>
          <span>{t("srcx.gap", { n: gap })}</span>
        </div>
      ) : null}

      {!split.total ? (
        <div className="ss-muted ss-empty">{t("srcx.empty")}</div>
      ) : (
        <div className="ss-work">
          <ul className="ss-list" aria-label={t("srcx.listAria")}>
            {split.sources.map((s, i) => {
              const expandable = Boolean(s.subs?.length || s.hosts?.length);
              const isOpen = expandable && open.has(s.key);
              const color = sourceColor(s.key, i);
              return (
                <li key={s.key} className={`ss-src${isOpen ? " is-open" : ""}`}>
                  <button
                    type="button"
                    className={`ss-row ss-srow${selected === `src:${s.key}` ? " on" : ""}`}
                    aria-expanded={expandable ? isOpen : undefined}
                    onClick={() => {
                      setSelected(`src:${s.key}`);
                      if (expandable) toggle(s.key);
                    }}
                  >
                    <span className="ss-dot" style={{ background: color }} />
                    <span className="k">
                      {sourceName(s.key, t)}
                      {s.subs?.length ? <small>{t("srcx.subsCount", { n: s.subs.length })}</small> : null}
                      {s.hosts?.length ? <small>{t("srcx.hostsCount", { n: s.hosts.length })}</small> : null}
                    </span>
                    <Track value={s.pct} color={color} />
                    <b>{n(s.count)}</b>
                    <small className="p">{pct1(s.pct, locale)}</small>
                    <span className={`ss-chev${expandable ? "" : " is-off"}`} aria-hidden="true">›</span>
                  </button>
                  {isOpen && s.subs?.length ? (
                    <div className="ss-fams">
                      {groupByFamily(s.subs, s.count).map((g) => (
                        <div key={g.family} className="ss-fam-block">
                          <div className="ss-fh">
                            <span className="ss-dot" style={{ background: FAMILY_COLOR[g.family] }} />
                            <span>{t(`srcx.family.${g.family}`)}</span>
                            <b>{n(g.count)}</b>
                            <small>{t("srcx.ofDirect", { pct: pct1(g.pctOfDirect, locale) })}</small>
                          </div>
                          {g.subs.map((sub) => (
                            <button
                              key={sub.key}
                              type="button"
                              className={`ss-row ss-sub${selected === `direct:${sub.key}` ? " on" : ""}`}
                              aria-pressed={selected === `direct:${sub.key}`}
                              onClick={() => setSelected(`direct:${sub.key}`)}
                            >
                              <span className="k">{subName(sub.key, t)}</span>
                              <Track value={sub.pctOfDirect} color={FAMILY_COLOR[g.family]} />
                              <b>{n(sub.count)}</b>
                              <small className="p">{pct1(sub.pct, locale)}</small>
                            </button>
                          ))}
                        </div>
                      ))}
                    </div>
                  ) : null}
                  {isOpen && s.hosts?.length ? (
                    <ul className="ss-hosts">
                      {s.hosts.map((h) => (
                        <li key={h.key || "-"}>
                          <span>{h.key || t("srcx.src.unknown")}</span>
                          <b>{n(h.count)}</b>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              );
            })}
          </ul>
          <Panel sel={sel} t={t} locale={locale} />
        </div>
      )}
    </div>
  );
}
