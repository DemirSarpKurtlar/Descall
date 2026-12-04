import { useT } from "../../context/LocaleContext";
import { useDmStreak } from "../../lib/dmStreakStore";
import { TIERS, hoursMinutes, liveView, msUntil, progressToNext, rowBadge } from "../../lib/dmStreakModel";
import { StreakFlame, HourglassIcon } from "./StreakIcons.jsx";
import { RotateCcw } from "../ui/Icon.jsx";
import "../../styles/dm-streak-list.css";

/**
 * DM serisi capsule for list rows (owner pick B + C, docs/design/dm-streak/): a pill tinted with
 * the flame's colours, the flame and the day count. From draft C a thin ring around the flame
 * fills toward the next milestone (`ring`). Risk (from 20:00 Istanbul, today not done) = orange
 * capsule + small hourglass; broken but restorable = grey burnt flame and the "Kurtar · 26 sa"
 * hint. Days 1-2 draw the small "kor" flame (tier 0). Rows are buttons, so the
 * capsule is a labelled image, never its own control. No emoji; motion = the hourglass turning a
 * few times when the risk starts, nothing at rest.
 */

const RISK_COLORS = ["#ffbf5a", "#ff7a2e"];
const GREY = ["#7b8199", "#4a4f66"];

function colorsFor({ tier, risk, broken }) {
  if (broken) return GREY;
  if (risk) return RISK_COLORS;
  const T = TIERS[Math.max(0, Math.min(TIERS.length - 1, Number(tier) || 0))];
  return [T.c[0], T.c[1]];
}

/** Restore countdown words: "26 sa" / "45 dk". */
export function restoreLeftText(ms, t) {
  const { h, m } = hoursMinutes(ms);
  return h >= 1 ? t("dmsx.cap.hours", { n: h }) : t("dmsx.cap.minutes", { n: Math.max(1, m) });
}

/**
 * Pure capsule (render tests, previews). badge = rowBadge() output; restoreMs = time left to
 * restore a broken chain; size "sm" (friends, 20 px) | "md" (DM list, 22 px) | "lg" (phone, 24 px).
 */
export function StreakCapsuleView({ badge, restoreMs = 0, ring = false, size = "md", className = "" }) {
  const t = useT();
  if (!badge) return null;
  const { count, tier, risk, broken } = badge;
  const [a, b] = colorsFor(badge);
  const flamePx = size === "sm" ? 13 : size === "lg" ? 16 : 14;
  const showRing = ring && !broken;
  const progress = showRing ? progressToNext(count) : 0;
  const label = broken
    ? t("dmsx.cap.brokenAria", { n: count, left: restoreLeftText(restoreMs, t) })
    : risk
      ? t("dmsx.cap.riskAria", { n: count })
      : t("dmsx.cap.aria", { n: count });
  const cls = [
    "dmsx-cap",
    `is-${size}`,
    risk ? "is-risk" : "",
    broken ? "is-broken" : "",
    showRing ? "has-ring" : "",
    tier === 0 && !broken ? "is-ember" : "",
    className,
  ].filter(Boolean).join(" ");
  const ringBox = flamePx + 6;
  const r = ringBox / 2 - 1.1;
  const c = 2 * Math.PI * r;
  return (
    <span className={cls} style={{ "--a": a, "--b": b }} role="img" aria-label={label} title={label} data-tier={broken ? undefined : tier}>
      <span className="dmsx-cap-fl" aria-hidden="true">
        {showRing ? (
          <svg className="dmsx-cap-ring" width={ringBox} height={ringBox} viewBox={`0 0 ${ringBox} ${ringBox}`} focusable="false">
            <circle className="bg" cx={ringBox / 2} cy={ringBox / 2} r={r} />
            {progress > 0 ? (
              <circle
                className="fg"
                cx={ringBox / 2}
                cy={ringBox / 2}
                r={r}
                strokeDasharray={`${(c * progress).toFixed(2)} ${c.toFixed(2)}`}
                transform={`rotate(-90 ${ringBox / 2} ${ringBox / 2})`}
              />
            ) : null}
          </svg>
        ) : null}
        <StreakFlame tier={broken ? 0 : tier} size={flamePx} burnt={broken} />
      </span>
      {/* Broken: draft B shows only the burnt flame and the restore hint (the lost count is in the label). */}
      {broken ? null : <b className="dmsx-cap-n">{count}</b>}
      {risk ? (
        <span className="dmsx-cap-hg" aria-hidden="true">
          <HourglassIcon size={size === "sm" ? 9 : 10} animate />
        </span>
      ) : null}
      {broken ? (
        <span className="dmsx-cap-rx" aria-hidden="true">
          <RotateCcw size={size === "sm" ? 10 : 11} weight="bold" />
          {t("dmsx.cap.restore", { left: restoreLeftText(restoreMs, t) })}
        </span>
      ) : null}
    </span>
  );
}

/**
 * Store-fed capsule for one friend. variant "dm" shows broken-but-restorable chains too and the
 * progress ring; "friend" shows only a live count (> 0) or a risk.
 */
export default function StreakCapsule({ peerId, variant = "dm", size, className = "" }) {
  const view = useDmStreak(peerId);
  if (!view) return null;
  const now = Date.now();
  const badge = rowBadge(view, now);
  if (!badge) return null;
  if (variant === "friend" && (badge.broken || (!badge.count && !badge.risk))) return null;
  if (!badge.broken && !badge.count) return null;
  const live = badge.broken ? liveView(view, now) : null;
  const restoreMs = live?.restore ? msUntil(live.restore.until, now) : 0;
  return (
    <StreakCapsuleView
      badge={badge}
      restoreMs={restoreMs}
      ring={variant === "dm"}
      size={size || (variant === "friend" ? "sm" : "md")}
      className={className}
    />
  );
}
