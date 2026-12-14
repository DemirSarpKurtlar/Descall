import { useLocale } from "../../context/LocaleContext";
import { formatNumber } from "../../i18n/format";
import { MILESTONES, TIERS, BADGE_MILESTONES } from "../../lib/dmStreakModel";
import { Share, Star } from "../ui/Icon.jsx";
import { StreakFlame, StreakMedal } from "./StreakIcons.jsx";
import { nameVars } from "./streakUi";
import "../../styles/dm-streak-surfaces.css";

const CONFETTI = ["#ffd37a", "#7d97ff", "#ff7ab8", "#78ffcb", "#ff9a3c", "#ffffff", "#a27bff", "#4fd6ff"];

/**
 * Draft B milestone celebration: confetti (one fall, then still), the new flame popping in,
 * the giant day number, "+150 DesCoin" for both of you and the 100 / 500 / 1000 badge.
 * Content only (StreakSheet is the shell: centred on desktop, a bottom sheet on phones).
 */
export default function StreakCelebration({ item, peerName = "", onEquipBadge, onClose, onShareStory = null }) {
  const { t, locale } = useLocale();
  if (!item) return null;
  const m = Number(item.milestone) || 0;
  const tierIdx = Math.max(1, TIERS.findIndex((x) => x.d === m));
  const T = TIERS[tierIdx];
  const names = nameVars(peerName, locale);
  const badge = item.badge || BADGE_MILESTONES[m] || null;
  const reward = Number(item.reward) || 0;
  const nextM = MILESTONES.find((x) => x > m) || null;
  const nextT = nextM ? TIERS[TIERS.findIndex((x) => x.d === nextM)] : null;
  return (
    <div className="dms-cel" style={{ "--tier": T.multi ? T.c[1] : T.c[1], "--tier2": T.c[0] }}>
      <div className="dms-conf" aria-hidden="true">
        {Array.from({ length: 28 }, (_, i) => (
          <span
            key={i}
            style={{
              left: `${(i * 37) % 100}%`,
              background: CONFETTI[i % CONFETTI.length],
              animationDelay: `${((i * 0.13) % 1.4).toFixed(2)}s`,
              width: i % 3 === 0 ? 8 : 6,
              height: i % 3 === 0 ? 8 : 14,
              borderRadius: i % 3 === 0 ? "50%" : 3,
            }}
          />
        ))}
      </div>
      <div className="dms-cel-fl">
        <span className="dms-cel-ring" aria-hidden="true" />
        <StreakFlame tier={tierIdx} size={132} animate />
      </div>
      <div className="dms-cel-big" aria-hidden="true">
        {m}
      </div>
      <h2 className="dms-cel-h">{t("dms.cel.head", { ...names, n: m })}</h2>
      <p className="dms-cel-sub">{t("dms.cel.tier", { tier: t(`dms.tier.${T.key}`) })}</p>
      <p className="dms-cel-sub2">{t("dms.cel.sub", { ...names, n: m })}</p>
      <div className="dms-prize">
        {reward > 0 ? (
          <span className="dms-pz">
            <span className="dms-coinbig" aria-hidden="true" />
            <span>
              <b>{t("dms.cel.coins", { coins: formatNumber(reward, locale) })}</b>
              <small>{t("dms.cel.both")}</small>
            </span>
          </span>
        ) : null}
        {badge ? (
          <span className="dms-pz">
            <StreakMedal milestone={m} size={34} />
            <span>
              <b>{t("dms.cel.badge", { milestone: m })}</b>
              <small>{t("dms.cel.badgeSub")}</small>
            </span>
          </span>
        ) : null}
      </div>
      <div className="dms-cel-acts">
        {badge && onEquipBadge ? (
          <button type="button" className="dms-btn is-brand" onClick={onEquipBadge}>
            <Star size={15} />
            {t("dms.cel.equip")}
          </button>
        ) : null}
        {onShareStory ? (
          <button type="button" className={`dms-btn ${badge && onEquipBadge ? "is-ghost" : "is-brand"}`} onClick={onShareStory} data-testid="streak-share-story">
            <Share size={15} />
            {t("sts.shareStory")}
          </button>
        ) : null}
        <button type="button" className={`dms-btn ${(badge && onEquipBadge) || onShareStory ? "is-ghost" : "is-brand"}`} onClick={onClose}>
          {t("dms.cel.back")}
        </button>
      </div>
      {nextT ? <p className="dms-cel-next">{t("dms.cel.next", { milestone: nextM, tier: t(`dms.tier.${nextT.key}`) })}</p> : null}
    </div>
  );
}
