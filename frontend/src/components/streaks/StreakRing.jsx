import { TIERS, tierAccent } from "../../lib/dmStreakModel";
import { StreakFlame, HourglassIcon } from "./StreakIcons.jsx";

/**
 * Draft C: the flame inside a progress ring that fills toward the next milestone. `risk` adds
 * the amber hourglass badge (B); `burnt` draws the grey, smoking flame (broken chain).
 */
export default function StreakRing({ tier = 0, progress = 0, size = 32, stroke = 3, risk = false, burnt = false, animate = false, className = "" }) {
  const T = TIERS[Math.max(0, Math.min(TIERS.length - 1, Number(tier) || 0))];
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const p = burnt ? 0 : Math.max(0, Math.min(1, Number(progress) || 0));
  const accent = risk ? "#f0b44c" : tierAccent(tier);
  const light = T.c[0];
  const gid = `dmsr${size}${Number(tier) || 0}${risk ? "r" : ""}`;
  return (
    <span className={`dms-ring${risk ? " is-risk" : ""}${burnt ? " is-burnt" : ""} ${className}`} style={{ width: size, height: size }} aria-hidden="true">
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} focusable="false">
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor={risk ? "#ffd27a" : light} />
            <stop offset="1" stopColor={accent} />
          </linearGradient>
        </defs>
        <circle className="dms-ring-track" cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} />
        {p > 0 ? (
          <circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            fill="none"
            stroke={`url(#${gid})`}
            strokeWidth={stroke}
            strokeLinecap="round"
            strokeDasharray={`${(c * p).toFixed(2)} ${c.toFixed(2)}`}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        ) : null}
      </svg>
      <span className="dms-ring-in">
        <StreakFlame tier={tier} size={Math.round(size * 0.56)} burnt={burnt} animate={animate} />
      </span>
      {risk ? (
        <span className="dms-ring-hg">
          <HourglassIcon size={size >= 80 ? 20 : Math.max(9, Math.round(size * 0.28))} animate />
        </span>
      ) : null}
    </span>
  );
}
