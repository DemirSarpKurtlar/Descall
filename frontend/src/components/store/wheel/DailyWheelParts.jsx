/**
 * Pieces of the Günlük çark window (draft A): odds list, fairness line, Descall+ line, history
 * (month tiles + last 30 days), the countdown lock, the "Hazır olunca bildir" switch and the
 * try-on picker. Pure render, state comes from DailyWheelDialog.
 */
import { useEffect, useState } from "react";
import { BellRing, CalendarCheck, Clock, Crown, History, Info, Percent, ShieldStar, Sparkle } from "../../ui/Icon.jsx";
import { useLocale } from "../../../context/LocaleContext";
import { formatDate, formatNumber, formatRelativeDay, formatTime } from "../../../i18n/format.js";
import { REWARDS, BY_ID, countdownParts, historyBadge, hms, oddsBar } from "../../../lib/dailyWheel.js";
import Shop2Art, { useItemName } from "../../shop2/Shop2Art.jsx";
import { RewardGlyph } from "./WheelDisc.jsx";

/** Re-render every second while mounted (countdowns). */
export function useSecondTick(on = true) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on) return undefined;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [on]);
  return now;
}

export function useLeft() {
  const { t } = useLocale();
  return (iso, now = Date.now()) => {
    const p = countdownParts(iso, now);
    if (p.h >= 1) return t("dwh.time.hm", { h: p.h, m: p.m });
    return t("dwh.time.m", { m: Math.max(1, p.m) });
  };
}
export function useHoursLeft() {
  const { t } = useLocale();
  return (iso, now = Date.now()) => {
    const p = countdownParts(iso, now);
    if (p.h >= 1) return t("dwh.time.h", { h: p.h });
    return t("dwh.time.m", { m: Math.max(1, p.m) });
  };
}

export function rewardLabel(t, id) {
  return t(`dwh.reward.${id}.label`);
}

export function OddsList() {
  const { t } = useLocale();
  return (
    <div className="dwh-olist" data-wheel-odds="">
      {REWARDS.map((r) => (
        <div className="dwh-orow" key={r.id} data-wheel-odd={r.id}>
          <RewardGlyph id={r.id} size={32} />
          <div className="dwh-l">
            <b>{rewardLabel(t, r.id)}</b>
            <span>{t(`dwh.reward.${r.id}.sub`)}</span>
            <div className="dwh-obar"><i style={{ "--t": r.tone, width: oddsBar(r.odds) }} /></div>
          </div>
          <div className="dwh-p">{t("dwh.pct", { n: r.odds })}</div>
        </div>
      ))}
    </div>
  );
}

export function Fair({ text }) {
  return (
    <div className="dwh-fair">
      <ShieldStar size={18} />
      <span>{text}</span>
    </div>
  );
}

/** "{plus} ile her gün bir çevirme daha" with the brand name bold. */
export function PlusLine({ k = "dwh.plusLine" }) {
  const { t } = useLocale();
  const mark = "\u0001";
  const parts = t(k, { plus: mark }).split(mark);
  return (
    <div className="dwh-plusline">
      <span className="dwh-pluslogo"><Crown size={14} /></span>
      <span>
        {parts.map((p, i) => (
          <span key={i}>
            {i > 0 ? <b>{t("dwh.plusName")}</b> : null}
            {p}
          </span>
        ))}
      </span>
    </div>
  );
}

export function Seg({ tab, onTab }) {
  const { t } = useLocale();
  return (
    <div className="dwh-seg" role="tablist">
      <button type="button" role="tab" aria-selected={tab === "odds"} className={tab === "odds" ? "is-on" : ""} onClick={() => onTab("odds")} data-wheel-tab="odds">
        <Percent size={14} />{t("dwh.tabOdds")}
      </button>
      <button type="button" role="tab" aria-selected={tab === "history"} className={tab === "history" ? "is-on" : ""} onClick={() => onTab("history")} data-wheel-tab="history">
        <History size={14} />{t("dwh.tabHistory")}
      </button>
    </div>
  );
}

export function LeftLine({ status, frozenMode = null }) {
  const { t } = useLocale();
  if (!status?.today) return null;
  // frozenMode: the mode before a spin, kept while that spin and its card are on screen.
  const plus = frozenMode ? frozenMode === "plus" : status.today.used > 0 && status.today.left > 0;
  const left = frozenMode ? 1 : status.today.left;
  return (
    <div className="dwh-leftline">
      {plus ? <Crown size={14} /> : <CalendarCheck size={14} />}
      {left > 0 ? t(plus ? "dwh.leftPlus" : "dwh.left") : t("dwh.leftNone")}
    </div>
  );
}

export function LockBox({ resetsAt, now }) {
  const { t } = useLocale();
  return (
    <div className="dwh-lockbox" data-wheel-lock="">
      <div className="dwh-lockbox-k">{t("dwh.lock.k")}</div>
      <div className="dwh-lockbox-v dwh-cd">{hms(countdownParts(resetsAt, now))}</div>
      <div className="dwh-lockbox-s">{t("dwh.lock.sub")}</div>
    </div>
  );
}

export function NotifyRow({ on, onToggle, busy }) {
  const { t } = useLocale();
  return (
    <div className="dwh-dcrow is-tight">
      <BellRing size={22} />
      <div className="dwh-grow">
        <h6>{t("dwh.notify")}</h6>
        <span className="dwh-s">{t("dwh.notifySub")}</span>
      </div>
      <button type="button" role="switch" aria-checked={on} aria-label={t("dwh.notify")} className={`dwh-switch${on ? " is-on" : ""}`} onClick={() => !busy && onToggle(!on)} data-wheel-notify="">
        <i />
      </button>
    </div>
  );
}

/** Sub line of one history row (when · state). */
function useHistoryLine() {
  const { t, locale } = useLocale();
  const nameOf = useItemName();
  const hoursLeft = useHoursLeft();
  return (v, items, now) => {
    const item = v.itemId && items ? items[v.itemId] : null;
    const name = item ? nameOf(item) : "";
    if (v.state === "expired") return t("dwh.line.expired");
    if (v.kind === "coin" || (v.kind === "rare" && v.fallback)) return v.state === "pending" ? t("dwh.line.pending") : t("dwh.line.coinAdded");
    if (v.kind === "rare") return name ? t("dwh.line.rareAdded", { item: name }) : t("dwh.line.coinAdded");
    if (v.kind === "coupon") return v.state === "waiting" ? t("dwh.line.waiting", { left: hoursLeft(v.expiresAt, now) }) : v.usedWith ? t("dwh.line.cpnUsed", { item: v.usedWith }) : t("dwh.hist.used");
    if (v.kind === "try") {
      if (v.state === "waiting") return t("dwh.line.tryWaiting", { left: hoursLeft(v.expiresAt, now) });
      if (v.state === "wearing") return t("dwh.line.tryWearing", { item: name, left: hoursLeft(v.trialUntil, now) });
      return name ? t("dwh.line.tryOver", { item: name }) : t("dwh.hist.over");
    }
    if (v.kind === "shield") return v.state === "waiting" ? t("dwh.line.waiting", { left: hoursLeft(v.expiresAt, now) }) : v.usedWith ? t("dwh.line.shdUsed", { name: v.usedWith }) : t("dwh.hist.used");
    void locale;
    return "";
  };
}

export function useWhen() {
  const { locale } = useLocale();
  return (iso, now = Date.now()) => {
    if (!iso) return "";
    const d = new Date(iso);
    const days = Math.round((new Date(d.getFullYear(), d.getMonth(), d.getDate()) - new Date(new Date(now).getFullYear(), new Date(now).getMonth(), new Date(now).getDate())) / 86400000);
    if (days === 0 || days === -1) return `${formatRelativeDay(d, locale, { now })}, ${formatTime(d, locale)}`;
    return formatDate(d, locale, { day: "numeric", month: "long" });
  };
}

export function HistoryPanel({ status, onPickTry, now }) {
  const { t, locale } = useLocale();
  const line = useHistoryLine();
  const when = useWhen();
  const month = status?.month;
  const monthName = month ? formatDate(`${month.month}-15T12:00:00Z`, locale, { month: "long" }) : "";
  const rows = (status?.history || []).slice(0, 30);
  return (
    <div className="dwh-hist" data-wheel-history="">
      <div className="dwh-tiles">
        {[
          [month?.spins ?? 0, "dwh.tile.spins"],
          [month?.coins ?? 0, "dwh.tile.coins"],
          [month?.coupons ?? 0, "dwh.tile.coupons"],
        ].map(([n, k]) => (
          <div className="dwh-tile" key={k}>
            <div className="dwh-tile-n">{formatNumber(n, locale)}</div>
            <div className="dwh-tile-l">{t(k, { month: monthName })}</div>
          </div>
        ))}
      </div>
      {rows.length ? (
        <div className="dwh-hlist">
          {rows.map((v) => {
            const b = historyBadge(v);
            return (
              <div className="dwh-hrow" key={v.id} data-wheel-spin={v.reward}>
                <RewardGlyph id={v.reward} size={34} />
                <div className="dwh-l">
                  <b>{v.kind === "coin" || (v.kind === "rare" && v.fallback) ? t("dwh.reward.coinN", { n: v.amount || BY_ID[v.reward]?.amount || 0 }) : rewardLabel(t, v.reward)}</b>
                  <span>{when(v.at, now)} · {line(v, status.items, now)}</span>
                </div>
                {v.kind === "try" && v.state === "waiting" && onPickTry ? (
                  <button type="button" className="dwh-btn is-pri is-sm" onClick={() => onPickTry(v)}>{t("dwh.try.pick")}</button>
                ) : (
                  <span className={`dwh-hst${b.tone ? ` is-${b.tone}` : ""}`}>{t(b.key)}</span>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <p className="dwh-note">{t("dwh.hist.empty")}</p>
      )}
      <p className="dwh-note">{t("dwh.hist.note")}</p>
    </div>
  );
}

/** First spin of a Descall+ day (statePlus dc-row). */
export function FirstSpinRow({ view, now }) {
  const { t, locale } = useLocale();
  const hoursLeft = useHoursLeft();
  if (!view) return null;
  const b = historyBadge(view);
  const label = view.kind === "coin" ? t("dwh.reward.coinN", { n: view.amount }) : t(`dwh.reward.${view.reward}.short`);
  return (
    <div className="dwh-dcrow is-tight">
      <RewardGlyph id={view.reward} size={34} />
      <div className="dwh-grow">
        <h6>{t("dwh.firstSpin", { reward: label })}</h6>
        <span className="dwh-s">{view.expiresAt && view.state === "waiting" ? t("dwh.spinAtLeft", { time: formatTime(view.at, locale), left: hoursLeft(view.expiresAt, now) }) : formatTime(view.at, locale)}</span>
      </div>
      <span className={`dwh-hst${b.tone ? ` is-${b.tone}` : ""}`}>{t(b.key)}</span>
    </div>
  );
}

/** Try-on picker: today's storefront + this period's set pieces the user does not own. */
export function TryPicker({ items, loading, onWear, busyId, me }) {
  const { t } = useLocale();
  const nameOf = useItemName();
  if (loading) return <p className="dwh-note"><Clock size={13} /> {t("dwh.try.loading")}</p>;
  if (!items?.length) return <p className="dwh-note"><Info size={13} /> {t("dwh.try.none")}</p>;
  return (
    <div className="dwh-trygrid" data-wheel-try="">
      {items.map((it) => (
        <button type="button" key={it.id} className="dwh-tryitem" onClick={() => onWear(it)} disabled={Boolean(busyId)} data-wheel-try-item={it.id}>
          <span className="dwh-tryart"><Shop2Art item={it} size="card" me={me} /></span>
          <b>{nameOf(it)}</b>
          <span>{t(it.source === "set" ? "dwh.try.fromSet" : "dwh.try.fromStore")}</span>
          <span className="dwh-btn is-pri is-sm">{busyId === it.id ? t("dwh.try.wearing") : <><Sparkle size={13} />{t("dwh.try.wear")}</>}</span>
        </button>
      ))}
    </div>
  );
}
