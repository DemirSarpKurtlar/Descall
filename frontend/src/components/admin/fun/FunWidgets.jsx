import { useMemo, useState } from "react";
import { Avatar } from "../../ui/Avatar";
import { Check, Crown, Flame, Heartbeat, Pencil, Sparkle, Trophy, X } from "../../ui/Icon.jsx";
import { formatNumber, formatTime } from "../../../i18n/format.js";
import { APP_TIMEZONE } from "../../../lib/datetime";
import {
  confettiPieces,
  heatColor,
  hourLabel,
  remainingMs,
  splitDuration,
  splitRich,
  thermoScale,
  weekdayNames,
} from "./funModel.js";

/**
 * The three big widgets of Eğlence Köşesi (draft taslak-genel.png): sign-up thermometer, the
 * 7 x 24 pulse heatmap and the DM streak league. Data shapes: backend/lib/adminFun/compose.js.
 */

function Rich({ text, nodes }) {
  return splitRich(text, Object.keys(nodes)).map((p, i) => (p.key ? <b key={i}>{nodes[p.key]}</b> : <span key={i}>{p.text}</span>));
}

/** Translate with §token§ placeholders kept for <Rich>. */
function tr(t, key, keys) {
  return t(key, Object.fromEntries(keys.map((k) => [k, `§${k}§`])));
}

function clock(iso, locale) {
  if (!iso) return "";
  return formatTime(iso, locale, { hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: APP_TIMEZONE });
}

export function sourceName(group, t) {
  const raw = t(`adminx.signupSource.groups.${group}`);
  if (!raw || raw.startsWith("adminx.")) return group;
  return raw.replace(/\s*\([^)]*\)\s*$/, "");
}

export function durationText(ms, t) {
  const { h, m } = splitDuration(ms);
  return h > 0 ? t("afun.streaks.hm", { h, m }) : t("afun.streaks.m", { m });
}

function CardHead({ icon: Icon, tone, title, sub, chip, extra }) {
  return (
    <div className="afun-ch">
      <span className={`afun-ico is-${tone}`} aria-hidden="true"><Icon size={17} weight="regular" /></span>
      <div className="afun-ch-tx">
        <h3>{title}</h3>
        {sub ? <p>{sub}{extra}</p> : null}
      </div>
      {chip ? <span className="afun-chip">{chip}</span> : null}
    </div>
  );
}

/* ------------------------------------------------------------------ thermometer */

export function FunThermo({ thermo, goal, t, locale, confetti, burst, onSaveGoal }) {
  const scale = useMemo(() => thermoScale(thermo), [thermo]);
  const pieces = useMemo(() => confettiPieces(), []);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const n = (v) => formatNumber(v || 0, locale);
  const canEdit = Boolean(goal?.canEdit);
  const goalValue = goal?.value || thermo?.goal || 50;

  const startEdit = () => {
    setDraft(String(goalValue));
    setEditing(true);
  };
  const save = async (e) => {
    e?.preventDefault?.();
    const v = Math.floor(Number(draft));
    if (!Number.isFinite(v) || v < (goal?.min || 1) || v > (goal?.max || 100000)) return;
    setSaving(true);
    const ok = await onSaveGoal?.(v);
    setSaving(false);
    if (ok) setEditing(false);
  };

  const sub = (
    <>
      {t(canEdit ? "afun.thermo.subEdit" : "afun.thermo.sub", { n: n(goalValue) })}
      {canEdit && !editing ? (
        <button type="button" className="afun-edit" onClick={startEdit} aria-label={t("afun.thermo.edit")} title={t("afun.thermo.edit")} data-testid="afun-goal-edit">
          <Pencil size={12} />
        </button>
      ) : null}
    </>
  );

  if (!thermo) {
    return (
      <section className="afun-card afun-thermo" data-testid="afun-thermo">
        <CardHead icon={Trophy} tone="brand" title={t("afun.thermo.title")} sub={sub} chip={t("afun.thermo.chip")} />
        <p className="afun-empty">{t("afun.noData")}</p>
      </section>
    );
  }

  const milestones = thermo.milestones || [];
  const record = thermo.record;
  const paceText = thermo.forecast != null && !thermo.reached ? (
    <Rich text={tr(t, "afun.thermo.pace", ["n"])} nodes={{ n: t("afun.thermo.paceN", { n: n(thermo.forecast) }) }} />
  ) : thermo.reached ? (
    <span>{t("afun.thermo.goalDone", { n: n(thermo.today) })}</span>
  ) : (
    <span>{t("afun.thermo.paceEarly")}</span>
  );
  const src = thermo.topSources || [];
  const srcText = src.length >= 2 ? (
    <Rich text={tr(t, "afun.thermo.sources2", ["a", "b"])} nodes={{ a: sourceName(src[0].group, t), b: sourceName(src[1].group, t) }} />
  ) : src.length === 1 ? (
    <Rich text={tr(t, "afun.thermo.sources1", ["a"])} nodes={{ a: sourceName(src[0].group, t) }} />
  ) : null;

  return (
    <section className={`afun-card afun-thermo${burst ? " is-burst" : ""}`} data-testid="afun-thermo">
      {confetti && !editing ? (
        <div className="afun-confetti" aria-hidden="true">
          {pieces.map((p, i) => (
            <i
              key={i}
              style={{
                left: `${p.left}%`,
                top: `${p.top}%`,
                background: p.color,
                "--rot": `${p.rot}deg`,
                "--fl": `${p.fromLeft}%`,
                "--ft": `${p.fromTop}%`,
                "--d": `${p.delay}ms`,
              }}
            />
          ))}
        </div>
      ) : null}
      <CardHead icon={Trophy} tone="brand" title={t("afun.thermo.title")} sub={sub} chip={t("afun.thermo.chip")} />
      {editing ? (
        <form className="afun-goal-form" onSubmit={save}>
          <label>
            <span>{t("afun.thermo.goalLabel")}</span>
            <input
              type="number"
              inputMode="numeric"
              min={goal?.min || 1}
              max={goal?.max || 100000}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              data-testid="afun-goal-input"
            />
          </label>
          <button type="submit" className="afun-btn is-primary" disabled={saving} data-testid="afun-goal-save"><Check size={14} />{t("afun.thermo.save")}</button>
          <button type="button" className="afun-btn" onClick={() => setEditing(false)} disabled={saving}><X size={14} />{t("afun.thermo.cancel")}</button>
        </form>
      ) : null}
      <div className="afun-thermo-body">
        <div className="afun-tube" role="img" aria-label={t("afun.thermo.tubeLabel", { n: thermo.today, goal: thermo.goal })}>
          {scale.marks.map((m) => (
            <span key={m.n} className={`afun-mark${m.goal ? " is-goal" : ""}`} style={{ "--at": m.at }} />
          ))}
          {scale.recordAt != null ? <span className="afun-mark is-rec" style={{ "--at": scale.recordAt }} /> : null}
          <span className="afun-fill" style={{ "--fill": scale.fill }} />
        </div>
        <div className="afun-tinfo">
          <div className="afun-big tnum">
            {n(thermo.today)} <small>{t("afun.thermo.of", { n: n(thermo.goal) })}</small>
          </div>
          <div className="afun-vs">
            {t("afun.thermo.vs", { n: n(thermo.yesterdaySameTime) })}
            {thermo.delta ? <> · <b className={thermo.delta > 0 ? "is-up" : "is-down"}>{thermo.delta > 0 ? "+" : "−"}{n(Math.abs(thermo.delta))}</b></> : null}
          </div>
          <ul className="afun-miles">
            {milestones.map((m, i) => {
              const done = Boolean(m.at);
              const label = m.goal
                ? t("afun.thermo.goal", { n: n(m.n) })
                : i === 0
                  ? t("afun.thermo.first", { n: n(m.n) })
                  : t(done && confetti ? "afun.thermo.stepConfetti" : "afun.thermo.step", { n: n(m.n) });
              return (
                <li key={m.n} className={done ? "is-done" : ""}>
                  <span className="afun-dot">{done ? <Sparkle size={10} weight="fill" /> : null}</span>
                  {label}
                  <span className="afun-r">{done ? clock(m.at, locale) : t("afun.thermo.left", { n: n(m.left) })}</span>
                </li>
              );
            })}
            {record ? (
              <li className="is-rec">
                <span className="afun-dot"><Crown size={10} weight="fill" /></span>
                {t("afun.thermo.record", { n: n(record.count) })}
                <span className="afun-r">{record.today ? t("afun.thermo.recordToday") : t("afun.thermo.recordDay")}</span>
              </li>
            ) : null}
          </ul>
          <p className="afun-pace">
            {paceText}
            {srcText ? <> {srcText}</> : null}
          </p>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ heatmap */

export function FunHeatmap({ heat, t, locale }) {
  const days = useMemo(() => weekdayNames(locale, "short"), [locale]);
  const longDays = useMemo(() => weekdayNames(locale, "long"), [locale]);
  const n1 = (v) => formatNumber(v || 0, locale, { maximumFractionDigits: 1 });
  const head = <CardHead icon={Heartbeat} tone="orange" title={t("afun.heat.title")} sub={t("afun.heat.sub")} chip={t("afun.heat.chip")} />;
  if (!heat || !heat.peak) {
    return (
      <section className="afun-card afun-heat" data-testid="afun-heat">
        {head}
        <p className="afun-empty">{heat ? t("afun.heat.empty") : t("afun.noData")}</p>
      </section>
    );
  }
  const max = heat.max || 0;
  const now = heat.now || {};
  const cap = (s) => (s ? s.charAt(0).toLocaleUpperCase(locale) + s.slice(1) : s);
  return (
    <section className="afun-card afun-heat" data-testid="afun-heat">
      {head}
      <div className="afun-hm" role="grid" aria-label={t("afun.heat.title")}>
        {heat.grid.map((row, d) => (
          <div className="afun-hm-row" role="row" key={d}>
            <span className="afun-hm-dl" role="rowheader">{cap(days[d])}</span>
            {row.map((v, h) => (
              <i
                key={h}
                role="gridcell"
                className={d === now.dow && h === now.hour ? "is-now" : undefined}
                style={{ background: heatColor(v, max) }}
                title={t("afun.heat.cell", { day: cap(longDays[d]), hour: hourLabel(h), n: n1(v) })}
              />
            ))}
          </div>
        ))}
        <div className="afun-hm-row is-hours" aria-hidden="true">
          <span className="afun-hm-dl" />
          {Array.from({ length: 24 }, (_, h) => (
            <span key={h} className="afun-hm-hl">{h % 3 === 0 ? String(h).padStart(2, "0") : ""}</span>
          ))}
        </div>
      </div>
      <div className="afun-legend">
        {t("afun.heat.less")}
        <i style={{ background: heatColor(0.15, 1) }} />
        <i style={{ background: heatColor(0.45, 1) }} />
        <i style={{ background: heatColor(0.7, 1) }} />
        <i style={{ background: heatColor(1, 1) }} />
        {t("afun.heat.more")}
        <span className="afun-legend-now">{t("afun.heat.nowHint")}</span>
      </div>
      <div className="afun-facts">
        <div className="afun-fact">
          <span className="afun-fact-l">{t("afun.heat.peak")}</span>
          <b>{cap(days[heat.peak.dow])} {hourLabel(heat.peak.hour)}</b>
          <span className="afun-fact-s">{t("afun.heat.avg", { n: n1(heat.peak.avg) })}</span>
        </div>
        <div className="afun-fact">
          <span className="afun-fact-l">{t("afun.heat.quiet")}</span>
          <b>{cap(days[heat.quiet.dow])} {hourLabel(heat.quiet.hour)}</b>
          <span className="afun-fact-s">{t("afun.heat.quietSub")}</span>
        </div>
        <div className="afun-fact">
          <span className="afun-fact-l">{t("afun.heat.now")}</span>
          <b>{cap(days[now.dow])} {hourLabel(now.hour)}</b>
          <span className={`afun-fact-s${now.pct != null && now.pct >= 100 ? " is-up" : ""}`}>
            {now.pct != null ? t("afun.heat.nowPct", { n: formatNumber(now.pct, locale) }) : t("afun.heat.nowCount", { n: formatNumber(now.count || 0, locale) })}
          </span>
        </div>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------------ streak league */

function PairFace({ p, size = 26 }) {
  if (p?.name || p?.avatarUrl) {
    return (
      <span className="afun-av is-img">
        <Avatar name={p.name || p.username || p.initial} size={size} user={{ id: p.id, avatarUrl: p.avatarUrl, username: p.username }} animate="none" frame={false} />
      </span>
    );
  }
  return (
    <span className="afun-av" style={{ background: `hsl(${p?.hue || 0} 62% 52%)` }}>{p?.initial || "?"}</span>
  );
}

export function FunStreaks({ streaks, t, locale, fetchedAt }) {
  const n = (v) => formatNumber(v || 0, locale);
  const chip = streaks ? t("afun.streaks.chip", { n: n(streaks.active) }) : null;
  const head = <CardHead icon={Flame} tone="fire" title={t("afun.streaks.title")} sub={t("afun.streaks.sub")} chip={chip} />;
  if (!streaks) {
    return (
      <section className="afun-card afun-streaks" data-testid="afun-streaks">
        {head}
        <p className="afun-empty">{t("afun.noData")}</p>
      </section>
    );
  }
  const left = remainingMs(streaks.endsInMs, fetchedAt);
  return (
    <section className="afun-card afun-streaks" data-testid="afun-streaks">
      {head}
      {streaks.leaders.length ? (
        <ol className="afun-lb">
          {streaks.leaders.map((l) => {
            const [a, b] = l.people;
            const names = a?.name && b?.name ? t("afun.streaks.pair", { a: a.name, b: b.name }) : t("afun.streaks.pair", { a: `${a?.initial || "?"}.`, b: `${b?.initial || "?"}.` });
            const subText = l.risk
              ? t("afun.streaks.risk", { time: durationText(left, t) })
              : l.atBest
                ? t("afun.streaks.atBest")
                : t("afun.streaks.best", { n: n(l.best) });
            return (
              <li key={l.rank} className={`afun-row${l.risk ? " is-risk" : ""}`} data-testid="afun-streak-row">
                <span className="afun-rank tnum">{l.rank}</span>
                <span className="afun-pair"><PairFace p={a} /><PairFace p={b} /></span>
                <span className="afun-names">
                  <b>{names}</b>
                  <span>{subText}</span>
                </span>
                <span className="afun-cnt tnum" title={t("afun.streaks.flame", { n: l.count })}>
                  <Flame size={15} weight="fill" />
                  {n(l.count)}
                </span>
              </li>
            );
          })}
        </ol>
      ) : (
        <p className="afun-empty">{t("afun.streaks.empty")}</p>
      )}
      {!streaks.names && streaks.leaders.length ? <p className="afun-note">{t("afun.streaks.hidden")}</p> : null}
      <div className="afun-pills">
        <div className="afun-pill"><span>{t("afun.streaks.newToday")}</span><b>{t("afun.streaks.count", { n: streaks.newToday })}</b></div>
        <div className="afun-pill"><span>{t("afun.streaks.atRisk")}</span><b className={streaks.atRisk ? "is-warn" : ""}>{t("afun.streaks.count", { n: streaks.atRisk })}</b></div>
        <div className="afun-pill"><span>{t("afun.streaks.broken")}</span><b>{t("afun.streaks.count", { n: streaks.brokenYesterday })}</b></div>
      </div>
    </section>
  );
}
