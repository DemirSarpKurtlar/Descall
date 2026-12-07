import Icon from "../Icon.jsx";
import { tx, fmtDate, fmtNumber } from "../i18n.js";
import { useApi } from "../useApi.js";
import { Loading } from "../ui.jsx";

const OVERALL = {
  ok: { icon: "CheckCircle", title: "status.ok", text: "status.okText" },
  minor: { icon: "Warning", title: "status.minor", text: "status.issueText" },
  major: { icon: "Warning", title: "status.major", text: "status.issueText" },
  maint: { icon: "Wrench", title: "status.maint", text: "status.issueText" },
};

function Bars({ bars }) {
  return (
    <span className="sup-bars" aria-hidden="true">
      {bars.map((b) => <i key={b.day} className={`b-${b.state}`} title={`${fmtDate(b.day, { day: "numeric", month: "short" })} · ${tx(`status.state.${b.state}`)}`} />)}
    </span>
  );
}

function Service({ s, days }) {
  const summary = `${tx(`status.svc.${s.id}`)}: ${tx(`status.state.${s.current}`)}${s.uptime != null ? `, ${tx("status.uptime", { pct: fmtNumber(s.uptime, { maximumFractionDigits: 2 }) })}` : ""}`;
  return (
    <li className="sup-svc" aria-label={summary}>
      <div className="sup-svc-h">
        <b>{tx(`status.svc.${s.id}`)}</b>
        <span className="sup-sp" />
        <span className={`sup-svc-st sup-st-${s.current}`}>
          <i className={`sup-dot sup-dot-${s.current}`} aria-hidden="true" />
          {tx(`status.state.${s.current}`)}
        </span>
      </div>
      <Bars bars={s.bars} />
      <div className="sup-svc-f">
        <span>{tx("status.daysAgo", { n: days })}</span>
        <span className="sup-up">
          {s.uptime != null ? tx("status.uptime", { pct: fmtNumber(s.uptime, { maximumFractionDigits: 2 }) }) : tx("status.state.none")}
        </span>
        <span>{tx("status.today")}</span>
      </div>
    </li>
  );
}

function Incident({ h }) {
  const title = h.kind === "outage" ? tx("status.outage") : h.title || (h.kind === "maint" ? tx("status.maintenance") : "");
  const body = h.kind === "outage" ? tx("status.outageText", { n: h.minutes }) : h.body;
  return (
    <li className="sup-inc">
      <time className="sup-inc-d" dateTime={h.startedAt}>{fmtDate(h.startedAt, { day: "numeric", month: "short", year: "numeric" })}</time>
      <div className="sup-inc-b">
        <div className="sup-inc-h">
          <i className={`sup-lv sup-lv-${h.level}`} aria-hidden="true" />
          <b>{title}</b>
        </div>
        {body ? <p>{body}</p> : null}
        <div className="sup-inc-m">
          <span className={`sup-chip ${h.resolvedAt ? "sup-chip-ok" : ""}`}>
            {h.resolvedAt ? tx("status.resolved") : tx("status.ongoing")}
          </span>
          <span className="sup-mut sup-sm">{(h.services || []).map((s) => tx(`status.svc.${s}`)).join(", ")}</span>
        </div>
      </div>
    </li>
  );
}

export default function StatusPage() {
  const { data, error, loading, reload } = useApi("/status");
  const o = OVERALL[data?.overall] || null;
  return (
    <div className="sup-wrap sup-narrow">
      <div className="sup-ttl">
        <h1>{tx("status.title")}</h1>
        <p className="sup-sub sup-sub-l">{tx("status.sub")}</p>
      </div>
      {loading && !data ? <Loading /> : null}
      {error ? (
        <div className="sup-card sup-empty">
          <Icon name="Pulse" size={40} />
          <p>{tx("status.unavailable")}</p>
          <button type="button" className="sup-ghost" onClick={reload}>
            <Icon name="ArrowClockwise" size={16} />
            {tx("status.retry")}
          </button>
        </div>
      ) : null}
      {data ? (
        <>
          <section className={`sup-card sup-okb sup-okb-${data.overall}`} aria-live="polite">
            <span className="sup-okb-i"><Icon name={o?.icon || "Info"} size={40} /></span>
            <div>
              <b>{o ? tx(o.title) : tx("home.statusUnknown")}</b>
              <p>{o ? tx(o.text) : ""}</p>
            </div>
          </section>
          <div className="sup-row-h sup-row-h-gap">
            <h2>{tx("status.services")}</h2>
            <div className="sup-legend" aria-hidden="true">
              {["ok", "minor", "major", "maint", "none"].map((k) => (
                <span key={k}><i className={`b-${k}`} />{tx(`status.legend.${k}`)}</span>
              ))}
            </div>
          </div>
          <ul className="sup-card sup-svcs">
            {data.services.map((s) => <Service key={s.id} s={s} days={data.days} />)}
          </ul>
          {data.dataSince ? <p className="sup-mut sup-sm sup-since">{tx("status.dataSince", { date: fmtDate(data.dataSince) })}</p> : null}
          <div className="sup-row-h sup-row-h-gap">
            <h2>{tx("status.history")}</h2>
          </div>
          <section className="sup-card sup-incs">
            {data.history.length ? <ul>{data.history.map((h, i) => <Incident key={`${h.kind}-${h.startedAt}-${i}`} h={h} />)}</ul> : <p className="sup-empty-line">{tx("status.noHistory")}</p>}
          </section>
        </>
      ) : null}
    </div>
  );
}
