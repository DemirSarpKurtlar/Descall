import { useState } from "react";
import { useLocale } from "../../context/LocaleContext";
import { formatDate, formatNumber } from "../../i18n/format";
import { RESTORE_PRICE, hoursMinutes, msUntil, tierFor } from "../../lib/dmStreakModel";
import { restoreDmStreak } from "../../api/dmStreaks";
import { refreshDmStreaks } from "../../lib/dmStreakStore";
import { RotateCcw, Sparkles } from "../ui/Icon.jsx";
import { StreakFlame } from "./StreakIcons.jsx";
import { dayNoon, nameVars } from "./streakUi";
import "../../styles/dm-streak-surfaces.css";

const ERRORS = new Set(["payment_required", "insufficient_balance", "expired", "not_restorable", "not_friends", "rate_limited", "wallet_frozen"]);

/** "2026-12-03" + 1 day, as "YYYY-MM-DD". */
function nextDay(ymd) {
  const noon = dayNoon(ymd);
  return noon == null ? null : new Date(noon + 86400000).toISOString().slice(0, 10);
}

/**
 * Draft B restore screen: the burnt-out, smoking flame, "Alev söndü", the day the chain broke,
 * big hour / minute tiles until the 48 hours end, the free restore (this month's count) or
 * 100 DesCoin, and "Seriyi geri yak · 31 gün". The server decides: free first, then a paid
 * retry only when the person picked DesCoin (restoreDmStreak(peerId, { pay })).
 */
export default function StreakRestoreSheet({ view, peerName = "", peerId, freeLeft = null, plus = false, balance = null, now = Date.now(), onDone, restore = restoreDmStreak }) {
  const { t, locale } = useLocale();
  const hasFree = freeLeft == null || freeLeft > 0;
  const [choice, setChoice] = useState(hasFree ? "free" : "coin");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  if (!view?.restore) return null;
  const n = view.restore.count || 0;
  const names = nameVars(peerName, locale);
  const { h, m } = hoursMinutes(msUntil(view.restore.until, now));
  const brokeOn = nextDay(view.lastDay);
  const price = view.restore.price || RESTORE_PRICE;
  const lowBalance = balance != null && balance < price;

  const submit = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const out = await restore(peerId, { pay: choice === "coin" });
      void refreshDmStreaks({ force: true });
      onDone?.(out);
    } catch (e) {
      const code = ERRORS.has(e?.code) ? e.code : "failed";
      if (code === "payment_required") setChoice("coin");
      setError(code);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="dms-restore">
      <div className="dms-restore-art" aria-hidden="true">
        <span className="dms-smoke" />
        <span className="dms-smoke is-2" />
        <StreakFlame tier={tierFor(n)} size={92} burnt />
      </div>
      <h2>{t("dms.restore.title")}</h2>
      <p className="dms-restore-body">
        {brokeOn
          ? t("dms.restore.body", { ...names, n, date: formatDate(dayNoon(brokeOn), locale, { day: "numeric", month: "long" }) })
          : t("dms.restore.bodyNoDate", { ...names, n })}
      </p>
      <div className="dms-restore-left" role="timer" aria-label={t("dms.restore.timeLeft")}>
        <span className="dms-cd">
          <b>{h}</b>
          <small>{t("dms.restore.hours")}</small>
        </span>
        <span className="dms-cd">
          <b>{String(m).padStart(2, "0")}</b>
          <small>{t("dms.restore.minutes")}</small>
        </span>
      </div>
      <p className="dms-restore-cap">{t("dms.restore.timeLeft")}</p>
      <div className="dms-opts" role="radiogroup" aria-label={t("dms.restore.label")}>
        <button
          type="button"
          role="radio"
          aria-checked={choice === "free"}
          disabled={!hasFree}
          className={`dms-opt${choice === "free" ? " is-sel" : ""}`}
          onClick={() => setChoice("free")}
        >
          <span className="dms-opt-ic">
            <RotateCcw size={18} />
          </span>
          {hasFree && freeLeft != null ? <span className="dms-opt-tag">{t("dms.restore.freeTag", { n: freeLeft })}</span> : null}
          <b>{t("dms.restore.free")}</b>
          <small>{hasFree ? t("dms.restore.freeSub") : t("dms.restore.freeNone")}</small>
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={choice === "coin"}
          className={`dms-opt${choice === "coin" ? " is-sel" : ""}`}
          onClick={() => setChoice("coin")}
        >
          <span className="dms-opt-ic is-coin">
            <i />
          </span>
          <b>{t("dms.restore.coin", { price: formatNumber(price, locale) })}</b>
          <small className={lowBalance ? "is-bad" : ""}>{balance != null ? t("dms.restore.balance", { balance: formatNumber(balance, locale) }) : t("dms.restore.coinSub")}</small>
        </button>
      </div>
      {error ? (
        <p className="dms-restore-err" role="alert">
          {t(`dms.restore.err.${error}`)}
        </p>
      ) : null}
      <button type="button" className="dms-btn is-brand is-lg" onClick={submit} disabled={busy || (choice === "coin" && lowBalance)}>
        <StreakFlame tier={tierFor(n)} size={18} />
        {t("dms.restore.cta", { n })}
      </button>
      {/* Members already have the extra restores: no upsell for them. */}
      {!plus ? (
        <p className="dms-restore-plus">
          <Sparkles size={13} />
          {t("dms.restore.plus")}
        </p>
      ) : null}
    </div>
  );
}
