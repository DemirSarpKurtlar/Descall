import { useLocale } from "../../context/LocaleContext";
import { progressToNext, closeToMilestone, hoursMinutes, msUntil, tierFor } from "../../lib/dmStreakModel";
import StreakRing from "./StreakRing.jsx";
import { chipSegments, milestoneVars } from "./streakUi";
import "../../styles/dm-streak-surfaces.css";

/**
 * Draft C header chip: flame in a progress ring + "12 gün" + segmented bar + "14'e 2 gün".
 * In the last 3 days before a milestone the label becomes B's tilted sticker ("100 güne 3 gün!").
 * A broken chain that can still be restored shows the burnt flame + "Kurtar · 26 sa".
 * `compact` (phone header): the ring and the count only.
 */
export default function StreakHeaderChip({ view, peerName = "", compact = false, onOpen, now = Date.now() }) {
  const { t, locale } = useLocale();
  if (!view) return null;
  const broken = view.status === "broken";
  const risk = view.status === "risk";
  if (broken) {
    const { h } = hoursMinutes(msUntil(view.restore?.until, now));
    return (
      <button type="button" className={`dms-hchip is-broken${compact ? " is-compact" : ""}`} onClick={onOpen} aria-label={t("dms.chip.restoreAria", { name: peerName, n: view.restore?.count || 0 })}>
        <StreakRing tier={tierFor(view.restore?.count || 0)} burnt size={compact ? 30 : 32} />
        {compact ? null : <span className="dms-hchip-n is-struck">{t("dms.days", { n: view.restore?.count || 0 })}</span>}
        <span className="dms-hchip-restore">{t("dms.chip.restore", { h })}</span>
      </button>
    );
  }
  const seg = chipSegments(view);
  const close = closeToMilestone(view);
  const mv = view.nextMilestone ? milestoneVars(view.nextMilestone, locale) : null;
  return (
    <button
      type="button"
      className={`dms-hchip${risk ? " is-risk" : ""}${compact ? " is-compact" : ""}`}
      onClick={onOpen}
      aria-label={t("dms.chip.aria", { name: peerName, n: view.count })}
      aria-haspopup="dialog"
    >
      <StreakRing tier={view.tier ?? tierFor(view.count)} progress={progressToNext(view.count)} risk={risk} size={compact ? 30 : 32} />
      <span className="dms-hchip-n">{compact ? view.count : t("dms.days", { n: view.count })}</span>
      {compact ? null : (
        <>
          <span className="dms-seg" aria-hidden="true">
            {Array.from({ length: seg.total }, (_, i) => (
              <i key={i} className={i < seg.lit ? "is-lit" : i === seg.lit && seg.pending ? "is-today" : ""} />
            ))}
          </span>
          {mv ? (
            close ? (
              <span className="dms-sticker">{t("dms.chip.close", { ...mv, left: close.left })}</span>
            ) : (
              <span className="dms-hchip-next">{t("dms.chip.toNext", { ...mv, left: view.toNext })}</span>
            )
          ) : null}
        </>
      )}
    </button>
  );
}
