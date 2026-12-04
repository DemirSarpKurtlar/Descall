import { useEffect, useState } from "react";
import { useT } from "../../context/LocaleContext";
import { getDmStreakBest } from "../../api/dmStreaks";
import { useDmStreaks } from "../../lib/dmStreakStore";
import { BADGE_MILESTONES, TIERS, tierFor } from "../../lib/dmStreakModel";
import { StreakFlame, StreakMedal } from "./StreakIcons.jsx";
import "../../styles/dm-streak-list.css";

/**
 * "En uzun seri" (DM serisi, owner pick B + C): flame of the best chain's tier, the label, the day
 * count and a medal for every badge milestone reached (100 / 500 / 1000). Nothing renders for 0,
 * while loading, or when the owner hides it (GET /api/dm-streaks/best/:id answers best: null).
 * Self reads the store (always visible to the owner, Settings shows it too).
 */

const TTL_MS = 60000;
const cache = new Map(); // userId -> { at, best }
const inflight = new Map();

/** Cached best for one user: number, or null when hidden / unknown. */
export function loadStreakBest(userId) {
  const key = String(userId || "");
  if (!key) return Promise.resolve(null);
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return Promise.resolve(hit.best);
  if (inflight.has(key)) return inflight.get(key);
  const p = getDmStreakBest(key)
    .then((out) => {
      const best = out?.hidden || out?.best == null ? null : Number(out.best) || 0;
      cache.set(key, { at: Date.now(), best });
      return best;
    })
    .catch(() => null)
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

export function cachedStreakBest(userId) {
  const hit = cache.get(String(userId || ""));
  return hit && Date.now() - hit.at < TTL_MS ? hit.best : undefined;
}

/** Medals earned for a best count, highest last. */
export function bestMedals(best) {
  return Object.keys(BADGE_MILESTONES)
    .map(Number)
    .filter((m) => best >= m)
    .sort((a, b) => a - b);
}

/** Pure card: best > 0 renders, anything else nothing. */
export function StreakBestView({ best, compact = false, className = "", medals = true }) {
  const t = useT();
  const n = Number(best) || 0;
  if (n <= 0) return null;
  const tier = tierFor(n);
  const T = TIERS[Math.min(TIERS.length - 1, tier)];
  const earned = medals ? bestMedals(n) : [];
  const shown = compact ? earned.slice(-1) : earned;
  return (
    <div
      className={`dmsx-best${compact ? " is-compact" : ""}${className ? ` ${className}` : ""}`}
      style={{ "--a": T.c[0], "--b": T.c[T.c.length - 1] }}
      data-testid="streak-best"
    >
      <StreakFlame tier={tier} size={compact ? 26 : 34} />
      <div className="dmsx-best-tx">
        <span className="dmsx-best-k">{t("dmsx.best.label")}</span>
        <span className="dmsx-best-v">{t("dmsx.best.days", { n })}</span>
      </div>
      {shown.length ? (
        <span className="dmsx-best-medals" aria-hidden="true">
          {shown.map((m) => (
            <StreakMedal key={m} milestone={m} size={compact ? 24 : 30} />
          ))}
        </span>
      ) : null}
    </div>
  );
}

/**
 * Store / API fed card. self = the signed-in user's own profile (store best, never hidden for
 * them, except in "Profili önizle" = asPublic, which follows the showBest switch); otherwise the
 * public endpoint decides (hidden = nothing).
 */
export default function StreakBest({ userId, self = false, asPublic = false, compact = false, className = "" }) {
  const snap = useDmStreaks();
  const [best, setBest] = useState(() => (self ? null : cachedStreakBest(userId) ?? null));
  useEffect(() => {
    if (self || !userId) return undefined;
    let alive = true;
    loadStreakBest(userId).then((b) => {
      if (alive) setBest(b);
    });
    return () => {
      alive = false;
    };
  }, [userId, self]);
  const value = self ? (snap.ready && !(asPublic && snap.settings?.showBest === false) ? snap.best : null) : best;
  if (!value) return null;
  return <StreakBestView best={value} compact={compact} className={className} />;
}
