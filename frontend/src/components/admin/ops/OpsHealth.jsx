/**
 * Operasyon › Sağlık: one node at a time (switcher when the cluster has more than one).
 *   KPI row    background jobs, database breaker, rate-limit refusals, event loop, memory
 *   Jobs       every loop of lib/cluster/jobs.md: status, interval, last run, duration,
 *              runs / failures / skips, last error (row opens the detail)
 *   Breaker    state, counters, the recent trips (opened, why, closed, how long)
 *   Limits     429 / refusals per limiter, last 5 min / hour / day, hourly sparkline
 *   Runtime    CPU, memory, heap, lag, sockets, uptime, with the last samples
 * Read only; the data is GET /admin/ops (backend/routes/adminOps.js, cached 5 s).
 */
import { Fragment, useMemo, useState } from "react";
import { Activity, AlertTriangle, Ban, ChevronDown, ChevronRight, Clock, Cpu, Database, Gauge, Server, Timer } from "../../ui/Icon.jsx";
import { Skel } from "../tokens/TokenUi.jsx";
import {
  JOB_FILTERS,
  LIMIT_KINDS,
  agoLabel,
  breakerTone,
  countJobs,
  durationLabel,
  filterJobs,
  filterLimits,
  intervalLabel,
  jobLabelKey,
  skipSummary,
  sparkPath,
  statusTone,
  tripDurationMs,
  uptimeLabel,
} from "./opsModel.js";

function Spark({ values, tone = "acc", label }) {
  const d = sparkPath(values, 120, 28);
  if (!d) return <span className="aop-spark is-empty" aria-hidden="true" />;
  return (
    <svg className={`aop-spark is-${tone}`} viewBox="0 0 120 28" preserveAspectRatio="none" role="img" aria-label={label}>
      <path d={d} />
    </svg>
  );
}

function Kpi({ icon: Icon, label, value, sub, tone = "mute", testId }) {
  return (
    <section className={`atk-glass aop-kpi is-${tone}`} data-testid={testId}>
      <span className="aop-l">
        <Icon size={13} aria-hidden="true" />
        {label}
      </span>
      <span className="aop-v tnum">{value}</span>
      {sub ? <p className="aop-s">{sub}</p> : null}
    </section>
  );
}

function StatusPill({ tone, children, testId }) {
  return (
    <span className={`aop-pill is-${tone}`} data-testid={testId}>
      {children}
    </span>
  );
}

function JobsCard({ f, jobs, now }) {
  const { t, L } = f;
  const [filter, setFilter] = useState("all");
  const [open, setOpen] = useState(null);
  const counts = countJobs(jobs);
  const list = filterJobs(jobs, filter);
  return (
    <section className="atk-glass aop-card aop-jobs" data-testid="aops-jobs">
      <div className="aop-card-h">
        <h3>
          <Timer size={15} aria-hidden="true" />
          {t("aops.jobs.title")}
        </h3>
        <div className="atk-seg aop-seg" role="tablist" aria-label={t("aops.jobs.title")}>
          {JOB_FILTERS.map((k) => (
            <button key={k} type="button" role="tab" aria-selected={filter === k} className={filter === k ? "is-on" : ""} onClick={() => setFilter(k)} data-testid={`aops-jobs-filter-${k}`}>
              {t(`aops.jobs.filter.${k}`)}
              <em className="tnum">{f.n(k === "all" ? counts.total : counts[k])}</em>
            </button>
          ))}
        </div>
      </div>
      <p className="aop-sub">{t("aops.jobs.lead")}</p>
      {!list.length ? (
        <p className="aop-empty" data-testid="aops-jobs-empty">
          {t(jobs.length ? "aops.jobs.emptyFilter" : "aops.jobs.empty")}
        </p>
      ) : (
        <div className="aop-table-wrap">
          <table className="aop-table">
            <thead>
              <tr>
                <th scope="col">{t("aops.jobs.col.job")}</th>
                <th scope="col">{t("aops.jobs.col.status")}</th>
                <th scope="col" className="aop-hide-s">{t("aops.jobs.col.every")}</th>
                <th scope="col">{t("aops.jobs.col.last")}</th>
                <th scope="col" className="aop-hide-s">{t("aops.jobs.col.took")}</th>
                <th scope="col" className="aop-num aop-hide-m">{t("aops.jobs.col.runs")}</th>
                <th scope="col" className="aop-num aop-hide-m">{t("aops.jobs.col.failures")}</th>
                <th scope="col" className="aop-num aop-hide-m">{t("aops.jobs.col.skips")}</th>
              </tr>
            </thead>
            <tbody>
              {list.map((j) => {
                const key = jobLabelKey(j.name);
                const skips = skipSummary(j.skips);
                const skipTotal = skips.reduce((a, s) => a + s.n, 0);
                const isOpen = open === j.name;
                const lastAt = Math.max(j.lastEndAt || 0, j.lastStartAt || 0, j.lastSkip?.at || 0);
                return (
                  <Fragment key={j.name}>
                    <tr className={`aop-row${isOpen ? " is-open" : ""}`} data-testid={`aops-job-${j.name}`} data-status={j.status}>
                      <td>
                        <button type="button" className="aop-rowbtn" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : j.name)}>
                          {isOpen ? <ChevronDown size={13} aria-hidden="true" /> : <ChevronRight size={13} aria-hidden="true" />}
                          <span className="aop-job-n">
                            <b>{key ? t(key) : j.name}</b>
                            <code className="aop-code">{j.name}</code>
                          </span>
                        </button>
                      </td>
                      <td>
                        <StatusPill tone={statusTone(j.status)}>{t(`aops.status.${j.status}`)}</StatusPill>
                      </td>
                      <td className="aop-hide-s aop-mu">
                        {L(intervalLabel(j.everyMs))}
                        <span className="aop-where">{t(`aops.where.${j.where === "leader" ? "leader" : "every"}`)}</span>
                      </td>
                      <td className="aop-mu" title={lastAt ? f.dt(lastAt) : undefined}>
                        {j.running ? t("aops.jobs.runningFor", { d: L(durationLabel(j.runningForMs)) }) : L(agoLabel(lastAt || null, now))}
                      </td>
                      <td className="aop-hide-s aop-mu tnum">
                        {L(durationLabel(j.lastDurationMs))}
                        {j.avgDurationMs != null ? <span className="aop-dim"> {t("aops.jobs.avg", { d: L(durationLabel(j.avgDurationMs)) })}</span> : null}
                      </td>
                      <td className="aop-num aop-hide-m tnum">{f.n(j.runs)}</td>
                      <td className={`aop-num aop-hide-m tnum${j.failures ? " aop-bad" : ""}`}>{f.n(j.failures)}</td>
                      <td className="aop-num aop-hide-m tnum">{f.n(skipTotal)}</td>
                    </tr>
                    {isOpen ? (
                      <tr className="aop-detail" data-testid={`aops-job-detail-${j.name}`}>
                        <td colSpan={8}>
                          <dl className="aop-dl">
                            <div>
                              <dt>{t("aops.jobs.d.where")}</dt>
                              <dd>{t(`aops.where.${j.where === "leader" ? "leaderLong" : "everyLong"}`)}</dd>
                            </div>
                            <div>
                              <dt>{t("aops.jobs.d.lastStart")}</dt>
                              <dd>{j.lastStartAt ? f.dt(j.lastStartAt) : t("aops.dash")}</dd>
                            </div>
                            <div>
                              <dt>{t("aops.jobs.d.lastEnd")}</dt>
                              <dd>{j.lastEndAt ? f.dt(j.lastEndAt) : t("aops.dash")}</dd>
                            </div>
                            <div>
                              <dt>{t("aops.jobs.d.longest")}</dt>
                              <dd>{L(durationLabel(j.maxDurationMs))}</dd>
                            </div>
                            <div>
                              <dt>{t("aops.jobs.d.streak")}</dt>
                              <dd className={j.consecutiveFailures ? "aop-bad" : ""}>{f.n(j.consecutiveFailures || 0)}</dd>
                            </div>
                            <div>
                              <dt>{t("aops.jobs.d.skips")}</dt>
                              <dd>
                                {skips.length
                                  ? skips.map((s) => t("aops.jobs.skipItem", { reason: t(`aops.skip.${s.reason}`), n: f.n(s.n) })).join(", ")
                                  : t("aops.jobs.noSkips")}
                              </dd>
                            </div>
                          </dl>
                          {j.lastError ? (
                            <div className="aop-errbox" data-testid={`aops-job-error-${j.name}`}>
                              <AlertTriangle size={14} aria-hidden="true" />
                              <div>
                                <b>{t("aops.jobs.lastError", { when: L(agoLabel(j.lastError.at, now)) })}</b>
                                <code className="aop-code is-block">
                                  {j.lastError.code ? `${j.lastError.code} ` : ""}
                                  {j.lastError.message}
                                </code>
                              </div>
                            </div>
                          ) : (
                            <p className="aop-sub">{t("aops.jobs.noError")}</p>
                          )}
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function BreakerCard({ f, breaker, now }) {
  const { t, L } = f;
  const b = breaker || {};
  const tone = breakerTone(b.state);
  const trips = [...(b.trips || [])].reverse();
  return (
    <section className="atk-glass aop-card" data-testid="aops-breaker">
      <div className="aop-card-h">
        <h3>
          <Database size={15} aria-hidden="true" />
          {t("aops.breaker.title")}
        </h3>
        <StatusPill tone={tone} testId="aops-breaker-state">
          {t(`aops.breaker.state.${["closed", "half_open", "open"].includes(b.state) ? b.state : "unknown"}`)}
        </StatusPill>
      </div>
      <p className="aop-sub">{t(b.state === "open" ? "aops.breaker.openLead" : "aops.breaker.lead")}</p>
      {b.state === "open" && b.openUntil ? <p className="atk-warnbox is-flat">{t("aops.breaker.until", { when: f.clock(b.openUntil) })}</p> : null}
      <div className="aop-mini">
        <div>
          <span>{t("aops.breaker.ok")}</span>
          <b className="tnum">{f.n(b.counts?.ok || 0)}</b>
        </div>
        <div>
          <span>{t("aops.breaker.overload")}</span>
          <b className={`tnum${b.counts?.overload ? " aop-warn" : ""}`}>{f.n(b.counts?.overload || 0)}</b>
        </div>
        <div>
          <span>{t("aops.breaker.opens")}</span>
          <b className="tnum">{f.n(b.totalOpens || 0)}</b>
        </div>
        <div>
          <span>{t("aops.breaker.rejected")}</span>
          <b className="tnum">{f.n(b.rejected || 0)}</b>
        </div>
      </div>
      <h4 className="aop-h4">{t("aops.breaker.trips")}</h4>
      {!trips.length ? (
        <p className="aop-empty is-ok" data-testid="aops-trips-empty">
          {t("aops.breaker.noTrips")}
        </p>
      ) : (
        <ul className="aop-trips" data-testid="aops-trips">
          {trips.map((tr, i) => (
            <li key={`${tr.at}-${i}`}>
              <span className={`aop-dot is-${tr.closedAt ? "ok" : "bad"}`} aria-hidden="true" />
              <div className="aop-trip-m">
                <b>{f.dt(tr.at)}</b>
                <span>{tr.why || t("aops.dash")}</span>
              </div>
              <div className="aop-trip-r">
                <span className="tnum">{L(durationLabel(tripDurationMs(tr, now)))}</span>
                <small>{tr.closedAt ? t("aops.breaker.closedAt", { when: f.clock(tr.closedAt) }) : t("aops.breaker.stillOpen")}</small>
                {tr.reopens ? <small>{t("aops.breaker.reopens", { n: f.n(tr.reopens) })}</small> : null}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function LimitsCard({ f, limits }) {
  const { t } = f;
  const [kind, setKind] = useState("all");
  const kinds = useMemo(() => ["all", ...LIMIT_KINDS.filter((k) => (limits || []).some((l) => l.kind === k))], [limits]);
  const list = filterLimits(limits, kind);
  return (
    <section className="atk-glass aop-card" data-testid="aops-limits">
      <div className="aop-card-h">
        <h3>
          <Ban size={15} aria-hidden="true" />
          {t("aops.limits.title")}
        </h3>
        {kinds.length > 2 ? (
          <div className="atk-seg aop-seg" role="tablist" aria-label={t("aops.limits.title")}>
            {kinds.map((k) => (
              <button key={k} type="button" role="tab" aria-selected={kind === k} className={kind === k ? "is-on" : ""} onClick={() => setKind(k)}>
                {t(`aops.kind.${k}`)}
              </button>
            ))}
          </div>
        ) : null}
      </div>
      <p className="aop-sub">{t("aops.limits.lead")}</p>
      {!list.length ? (
        <p className="aop-empty is-ok" data-testid="aops-limits-empty">
          {t("aops.limits.empty")}
        </p>
      ) : (
        <div className="aop-table-wrap">
          <table className="aop-table">
            <thead>
              <tr>
                <th scope="col">{t("aops.limits.col.limiter")}</th>
                <th scope="col" className="aop-num">{t("aops.limits.col.m5")}</th>
                <th scope="col" className="aop-num">{t("aops.limits.col.h1")}</th>
                <th scope="col" className="aop-num aop-hide-s">{t("aops.limits.col.d1")}</th>
                <th scope="col" className="aop-hide-s">{t("aops.limits.col.trend")}</th>
              </tr>
            </thead>
            <tbody>
              {list.map((l) => (
                <tr key={l.name} data-testid="aops-limit-row">
                  <td>
                    <span className="aop-lim">
                      <span className={`atk-tag aop-kind is-${l.kind}`}>{t(`aops.kind.${l.kind}`)}</span>
                      <code className="aop-code">{l.name}</code>
                      {l.topCode ? <span className="aop-dim">{l.topCode}</span> : null}
                    </span>
                  </td>
                  <td className={`aop-num tnum${l.last5m ? " aop-warn" : ""}`}>{f.n(l.last5m)}</td>
                  <td className="aop-num tnum">{f.n(l.last1h)}</td>
                  <td className="aop-num tnum aop-hide-s">{f.n(l.last24h)}</td>
                  <td className="aop-hide-s">
                    <Spark values={l.spark} tone="warn" label={t("aops.limits.trendLabel")} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function RuntimeCard({ f, runtime, node }) {
  const { t, L } = f;
  const r = runtime || {};
  const memPct = r.memLimitMb ? Math.round((r.rssMb / r.memLimitMb) * 100) : null;
  const rows = [
    ["cpu", r.cpu != null ? t("aops.pct", { n: f.n(r.cpu) }) : t("aops.dash"), r.cores ? t("aops.rt.cores", { n: f.n(r.cores) }) : null],
    ["rss", t("aops.mb", { n: f.n(r.rssMb) }), memPct != null ? t("aops.rt.ofLimit", { pct: f.n(memPct), max: f.n(r.memLimitMb) }) : null],
    ["heap", r.heapUsedMb != null ? t("aops.mb", { n: f.n(r.heapUsedMb) }) : t("aops.dash"), r.heapTotalMb != null ? t("aops.rt.ofHeap", { n: f.n(r.heapTotalMb) }) : null],
    ["external", r.externalMb != null ? t("aops.mb", { n: f.n(r.externalMb) }) : t("aops.dash"), null],
    ["lag", r.lagMs != null ? t("aops.dur.ms", { n: f.n(r.lagMs) }) : t("aops.dash"), r.lagP99 != null ? t("aops.rt.p99", { n: f.n(r.lagP99) }) : null],
    ["sockets", f.n(r.sockets || 0), r.edgeSockets ? t("aops.rt.edge", { n: f.n(r.edgeSockets) }) : null],
    ["db", r.dbMs != null ? t("aops.dur.ms", { n: f.n(r.dbMs) }) : t("aops.dash"), null],
    ["uptime", L(uptimeLabel(r.uptimeSec)), node?.startedAt ? t("aops.rt.since", { when: f.dt(node.startedAt) }) : null],
    ["version", node?.version || t("aops.dash"), r.nodeVersion || null],
  ];
  return (
    <section className="atk-glass aop-card" data-testid="aops-runtime">
      <div className="aop-card-h">
        <h3>
          <Cpu size={15} aria-hidden="true" />
          {t("aops.rt.title")}
        </h3>
      </div>
      <div className="aop-sparks">
        <div>
          <span>{t("aops.rt.lagTrend")}</span>
          <Spark values={r.series?.lag} tone="acc" label={t("aops.rt.lagTrend")} />
        </div>
        <div>
          <span>{t("aops.rt.rssTrend")}</span>
          <Spark values={r.series?.rss} tone="ok" label={t("aops.rt.rssTrend")} />
        </div>
      </div>
      <dl className="aop-dl is-rt">
        {rows.map(([k, v, s]) => (
          <div key={k}>
            <dt>{t(`aops.rt.${k}`)}</dt>
            <dd>
              <b className="tnum">{v}</b>
              {s ? <small>{s}</small> : null}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  );
}

export function OpsHealthSkeleton() {
  return (
    <div className="aop-health" aria-hidden="true">
      <div className="aop-kpis">
        {[0, 1, 2, 3, 4].map((k) => (
          <section key={k} className="atk-glass aop-kpi">
            <Skel w="50%" h={12} />
            <Skel w="40%" h={26} />
            <Skel w="70%" h={10} />
          </section>
        ))}
      </div>
      <section className="atk-glass aop-card">
        <Skel w="30%" h={16} />
        {[0, 1, 2, 3, 4, 5].map((k) => (
          <Skel key={k} h={14} />
        ))}
      </section>
    </div>
  );
}

export default function OpsHealth({ f, data, now }) {
  const { t, L } = f;
  const nodes = data?.nodes || [];
  const [pick, setPick] = useState(null);
  const node = nodes.find((n) => n.node?.id === pick) || nodes[0] || null;
  if (!node) return <OpsHealthSkeleton />;
  const counts = countJobs(node.jobs);
  const limits = node.limits || [];
  const lim1h = limits.reduce((a, l) => a + (Number(l.last1h) || 0), 0);
  const lim5m = limits.reduce((a, l) => a + (Number(l.last5m) || 0), 0);
  const rt = node.runtime || {};
  const memPct = rt.memLimitMb ? Math.round((rt.rssMb / rt.memLimitMb) * 100) : null;
  const lagTone = rt.lagP99 == null ? "mute" : rt.lagP99 >= 500 ? "bad" : rt.lagP99 >= 200 ? "warn" : "ok";
  const memTone = memPct == null ? "mute" : memPct >= 90 ? "bad" : memPct >= 75 ? "warn" : "ok";
  const failing = (node.jobs || []).some((j) => j.status === "stuck" || j.status === "failing");
  return (
    <div className="aop-health" data-testid="aops-health">
      {nodes.length > 1 ? (
        <div className="aop-nodes" role="tablist" aria-label={t("aops.nodes.label")} data-testid="aops-node-switch">
          {nodes.map((n) => {
            const on = n === node;
            return (
              <button key={n.node?.id} type="button" role="tab" aria-selected={on} className={`aop-node${on ? " is-on" : ""}${n.stale ? " is-stale" : ""}`} onClick={() => setPick(n.node?.id)}>
                <Server size={14} aria-hidden="true" />
                <b>{n.node?.id}</b>
                <span>{t(`aops.nodes.role.${n.node?.role === "secondary" ? "secondary" : "primary"}`)}</span>
                {n.node?.leader ? <span className="atk-tag is-acc">{t("aops.nodes.leader")}</span> : null}
                {n.self ? <span className="aop-dim">{t("aops.nodes.self")}</span> : null}
                {n.stale ? <span className="aop-pill is-warn">{t("aops.nodes.stale", { when: L(agoLabel(n.at, now)) })}</span> : null}
              </button>
            );
          })}
        </div>
      ) : null}
      <div className="aop-kpis" data-testid="aops-kpis">
        <Kpi
          icon={Timer}
          label={t("aops.kpi.jobs")}
          tone={failing ? "bad" : counts.attention ? "warn" : "ok"}
          value={counts.attention ? t("aops.kpi.jobsAttention", { n: f.n(counts.attention) }) : t("aops.kpi.jobsOk")}
          sub={t("aops.kpi.jobsSub", { total: f.n(counts.total), standby: f.n(counts.standby) })}
          testId="aops-kpi-jobs"
        />
        <Kpi
          icon={Database}
          label={t("aops.kpi.breaker")}
          tone={breakerTone(node.breaker?.state)}
          value={t(`aops.breaker.state.${["closed", "half_open", "open"].includes(node.breaker?.state) ? node.breaker.state : "unknown"}`)}
          sub={t("aops.kpi.breakerSub", { n: f.n(node.breaker?.trips?.length || 0) })}
          testId="aops-kpi-breaker"
        />
        <Kpi icon={Ban} label={t("aops.kpi.limits")} tone={lim5m ? "warn" : "ok"} value={f.n(lim1h)} sub={t("aops.kpi.limitsSub", { n: f.n(lim5m) })} testId="aops-kpi-limits" />
        <Kpi
          icon={Gauge}
          label={t("aops.kpi.lag")}
          tone={lagTone}
          value={rt.lagP99 != null ? t("aops.dur.ms", { n: f.n(rt.lagP99) }) : t("aops.dash")}
          sub={t("aops.kpi.lagSub", { n: rt.lagMs != null ? f.n(rt.lagMs) : t("aops.dash") })}
          testId="aops-kpi-lag"
        />
        <Kpi
          icon={Activity}
          label={t("aops.kpi.memory")}
          tone={memTone}
          value={t("aops.mb", { n: f.n(rt.rssMb || 0) })}
          sub={memPct != null ? t("aops.kpi.memorySub", { pct: f.n(memPct), sockets: f.n(rt.sockets || 0) }) : t("aops.kpi.socketsSub", { sockets: f.n(rt.sockets || 0) })}
          testId="aops-kpi-memory"
        />
      </div>
      <JobsCard f={f} jobs={node.jobs || []} now={now} />
      <div className="aop-g2">
        <BreakerCard f={f} breaker={node.breaker} now={now} />
        <LimitsCard f={f} limits={limits} />
      </div>
      <RuntimeCard f={f} runtime={rt} node={node.node} />
      <p className="aop-foot">
        <Clock size={12} aria-hidden="true" />
        {t("aops.foot", { when: L(agoLabel(node.at, now)) })}
      </p>
    </div>
  );
}
