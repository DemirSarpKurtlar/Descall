/**
 * Where Günlük çark lives (draft A section 2): the store card beside the set hero (desktop
 * store) / at the top of Mağaza (Ayarlar > Mağaza, phone), the row under Mağaza in the desk
 * column ("Hazır" with a blue dot, then the time left; never a red badge or a count) and the
 * two rows of Ayarlar > Cüzdan ve kazanç (Günlük ödül + Günlük çark). Nothing renders before
 * the migration (status.ready false) or for a banned account.
 */
import "../../../styles/daily-wheel.css";
import { useEffect } from "react";
import { CheckCircle, Clock, Crown, Sparkle } from "../../ui/Icon.jsx";
import { useLocale } from "../../../context/LocaleContext";
import { entryState } from "../../../lib/dailyWheel.js";
import { openDailyWheel, refreshDailyWheel, useDailyWheel } from "../../../lib/dailyWheelStore.js";
import WheelDisc, { RewardGlyph } from "./WheelDisc.jsx";
import { useLeft, useSecondTick } from "./DailyWheelParts.jsx";

function useWheelEntry() {
  const { status } = useDailyWheel();
  useEffect(() => {
    void refreshDailyWheel();
  }, []);
  return { status, state: entryState(status) };
}

/** Minute tick is enough for "6 sa 27 dk". */
function useMinuteNow(on) {
  return useSecondTick(on);
}

/** Store card (.wcard). variant: "desk" (96 px wheel beside the hero) | "phone" (84 px). */
export function DailyWheelCard({ variant = "desk" }) {
  const { t } = useLocale();
  const { status, state } = useWheelEntry();
  const now = useMinuteNow(state === "wait");
  const left = useLeft();
  if (state === "hidden") return null;
  const phone = variant === "phone";
  if (state === "wait") {
    return (
      <div className={`dwh-wcard is-wait${phone ? " is-phone" : ""}`} data-wheel-card="wait">
        <div className="dwh-mini is-sm"><WheelDisc size={56} rot={14} dim mini /></div>
        <div className="dwh-grow">
          <h5>{t("dwh.title")}</h5>
          <p className="dwh-cd">{t("dwh.card.wait", { time: left(status.today.resetsAt, now) })}</p>
        </div>
        <button type="button" className="dwh-btn is-sm" onClick={() => openDailyWheel({ tab: "history" })}>{t("dwh.tabHistory")}</button>
      </div>
    );
  }
  const size = phone ? 84 : 96;
  return (
    <div className={`dwh-wcard${phone ? " is-phone" : ""}`} data-wheel-card={state}>
      <div className="dwh-mini" style={{ width: size, height: size }}><WheelDisc size={size} rot={14} mini /></div>
      <div className="dwh-grow">
        <h5>{t("dwh.title")}</h5>
        <p>{state === "plus" ? t("dwh.card.plus") : phone ? t("dwh.card.readyShort") : t("dwh.card.ready")}</p>
        <button type="button" className="dwh-btn is-pri is-sm" onClick={() => openDailyWheel()} data-wheel-card-open="">
          {state === "plus" ? <Crown size={14} /> : <Sparkle size={14} />}
          {t("dwh.spin")}
        </button>
      </div>
    </div>
  );
}

/** Desk column row under Mağaza (.dnav-nv). */
export function DailyWheelNavRow() {
  const { t } = useLocale();
  const { status, state } = useWheelEntry();
  const now = useMinuteNow(state === "wait");
  const left = useLeft();
  if (state === "hidden") return null;
  return (
    <button type="button" className={`dnav-nv dwh-navrow${state === "wait" ? " is-wait" : ""}`} onClick={() => openDailyWheel({ tab: state === "wait" ? "history" : "odds" })} data-testid="dnav-wheel" data-wheel-row={state}>
      <Sparkle size={20} aria-hidden="true" />
      <span className="dnav-lb">{t("dwh.title")}</span>
      {state === "wait" ? (
        <span className="dwh-pill is-wait"><Clock size={11} /><span className="dwh-cd">{left(status.today.resetsAt, now)}</span></span>
      ) : (
        <span className="dwh-pill is-ready">{t("dwh.row.ready")}</span>
      )}
    </button>
  );
}

/** Ayarlar > Cüzdan ve kazanç: Günlük ödül + Günlük çark rows and the cap note. */
export function DailyWheelWalletRows({ daily, onClaim, claiming = false }) {
  const { t } = useLocale();
  const { status, state } = useWheelEntry();
  const now = useMinuteNow(state === "wait");
  const left = useLeft();
  const claimed = Boolean(daily?.claimedToday);
  return (
    <div className="dwh-wallet" data-wheel-wallet="">
      {daily ? (
        <div className="dwh-dcrow">
          <RewardGlyph id="c30" size={44} />
          <div className="dwh-grow">
            <h6>{t("dwh.wallet.daily")}</h6>
            <span className="dwh-s">
              {claimed
                ? t("dwh.wallet.dailyClaimedSub", { n: daily.streak || 1 })
                : daily.streakBonus > 0
                ? t("dwh.wallet.dailySub", { base: daily.baseAmount ?? daily.claimAmount, bonus: daily.streakBonus, n: daily.streak || 1 })
                : t("dwh.wallet.dailySubPlain", { amount: daily.claimAmount ?? daily.baseAmount ?? 0, n: daily.streak || 1 })}
            </span>
          </div>
          {claimed ? (
            <span className="dwh-hst is-ok"><CheckCircle size={12} /> {t("dwh.wallet.claimed")}</span>
          ) : (
            <button type="button" className="dwh-btn is-pri is-sm" onClick={onClaim} disabled={claiming}>{t("dwh.wallet.claim")}</button>
          )}
        </div>
      ) : null}
      {state !== "hidden" ? (
        <div className={`dwh-dcrow${state === "wait" ? "" : " is-hl"}`} data-wheel-wallet-row={state}>
          <div className="dwh-mini" style={{ width: 44, height: 44 }}><WheelDisc size={44} rot={30} dim={state === "wait"} mini /></div>
          <div className="dwh-grow">
            <h6>{t("dwh.title")}</h6>
            <span className="dwh-s">{state === "wait" ? t("dwh.card.wait", { time: left(status.today.resetsAt, now) }) : claimed ? t("dwh.wallet.wheelReady") : t("dwh.wallet.wheelFree")}</span>
          </div>
          <button type="button" className={`dwh-btn is-sm${state === "wait" ? "" : " is-pri"}`} onClick={() => openDailyWheel({ tab: state === "wait" ? "history" : "odds" })}>
            {state === "wait" ? t("dwh.tabHistory") : t("dwh.spin")}
          </button>
        </div>
      ) : null}
      {state !== "hidden" ? <p className="dwh-note">{t("dwh.wallet.note", { line: t("dwh.wallet.line", { n: 30 }) })}</p> : null}
    </div>
  );
}
