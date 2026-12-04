import { useLocale } from "../../context/LocaleContext";
import { formatNumber } from "../../i18n/format";
import { MILESTONES, MILESTONE_REWARDS, BADGE_MILESTONES, TIERS } from "../../lib/dmStreakModel";
import { Check, Lock } from "../ui/Icon.jsx";
import { StreakFlame, StreakMedal } from "./StreakIcons.jsx";
import "../../styles/dm-streak-surfaces.css";

/**
 * Draft C collection: 15 milestones, 15 cards. Unlocked (tick), the next one with a progress bar
 * ("723 / 800") and locked ones (lock). 100 / 500 / 1000 carry their medal; 1000 has the
 * legend border. `best` (the longest this pair ever reached) keeps cards unlocked after a break.
 */
export default function MilestoneCollection({ count = 0, best = 0, peerName = "" }) {
  const { t, locale } = useLocale();
  const reached = Math.max(Number(count) || 0, Number(best) || 0);
  const nextM = MILESTONES.find((m) => m > reached) || null;
  const open = MILESTONES.filter((m) => m <= reached).length;
  return (
    <section className="dms-coll" aria-label={t("dms.card.collection")}>
      <div className="dms-coll-hd">
        <div>
          <h3>{t("dms.card.collection")}</h3>
          <p>{t("dms.coll.sub", { name: peerName, open, total: MILESTONES.length })}</p>
        </div>
        <span className="dms-coll-ember">
          <StreakFlame tier={0} size={16} />
          {t("dms.card.ember")}
        </span>
      </div>
      <div className="dms-coll-grid">
        {MILESTONES.map((m, i) => {
          const tier = i + 1;
          const T = TIERS[tier];
          const state = m <= reached ? "open" : m === nextM ? "next" : "locked";
          const prev = i ? MILESTONES[i - 1] : 0;
          const pct = state === "next" ? Math.max(0, Math.min(1, (reached - prev) / (m - prev))) : 0;
          return (
            <div key={m} className={`dms-tc is-${state}${m === 1000 ? " is-legend" : ""}`} style={{ "--a": T.multi ? T.c[1] : T.c[1], "--a2": T.c[0] }}>
              {BADGE_MILESTONES[m] ? (
                <span className="dms-tc-badge">
                  <StreakMedal milestone={m} size={22} />
                </span>
              ) : null}
              <span className="dms-tc-art">
                <StreakFlame tier={tier} size={46} dim={state === "locked"} />
              </span>
              <span className="dms-tc-r1">
                <b>
                  {m}
                  <small>{t("dms.coll.dayUnit", { n: m })}</small>
                </b>
                <em>{t(`dms.tier.${T.key}`)}</em>
              </span>
              <span className="dms-tc-r2">
                <span className="dms-coin">
                  <i aria-hidden="true" />+{formatNumber(MILESTONE_REWARDS[m], locale)}
                </span>
                {state === "open" ? (
                  <span className="dms-tc-ok" title={t("dms.coll.unlocked")}>
                    <Check size={12} />
                  </span>
                ) : state === "next" ? (
                  <span className="dms-tc-of">{t("dms.coll.progress", { n: reached, m })}</span>
                ) : (
                  <span className="dms-tc-lock" title={t("dms.coll.locked")}>
                    <Lock size={12} />
                  </span>
                )}
              </span>
              {state === "next" ? (
                <span className="dms-tc-bar" aria-hidden="true">
                  <i style={{ width: `${Math.round(pct * 100)}%` }} />
                </span>
              ) : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}
