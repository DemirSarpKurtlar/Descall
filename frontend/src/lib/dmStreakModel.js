/**
 * DM serisi, client side (owner pick B + C, docs/design/dm-streak/). Pure: tiers (the flame look
 * per milestone, the same 15 steps as backend lib/dmStreaks/model.js), milestone rewards, the
 * live risk / countdown read from a server view. The server decides every count; this only shows.
 */

export const MILESTONES = Object.freeze([3, 7, 14, 30, 50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000]);
export const MILESTONE_REWARDS = Object.freeze({
  3: 10, 7: 20, 14: 30, 30: 50, 50: 75, 100: 150, 200: 200, 300: 250,
  400: 300, 500: 400, 600: 450, 700: 500, 800: 550, 900: 600, 1000: 1000,
});
export const BADGE_MILESTONES = Object.freeze({ 100: "seri100", 500: "seri500", 1000: "seri1000" });
export const RESTORE_PRICE = 100;
export const POKE_GAP_MS = 5 * 60000;
export const RISK_HOUR = 20;
const IST_OFFSET_MS = 3 * 3600000;

/**
 * Flame looks: index = tier (0 = "kor" for days 1-2, then one per milestone). `key` names the
 * look in the catalog (dms.tier.<key>); colours: c = gradient stops (light, deep), core = inner.
 */
export const TIERS = Object.freeze([
  { d: 0, key: "ember", c: ["#ffbf7a", "#ff7a3d"], core: "#ffe6bf" },
  { d: 3, key: "spark", c: ["#ffc46a", "#ff8a2a"], core: "#fff0c4" },
  { d: 7, key: "flame", c: ["#ffad4d", "#ff5e2a"], core: "#ffe08a", lick: 1 },
  { d: 14, key: "fire", c: ["#ff9440", "#ee3d2c"], core: "#ffd36b", tongues: 1 },
  { d: 30, key: "crimson", c: ["#ff6f45", "#cf1f48"], core: "#ffbe73", tongues: 1 },
  { d: 50, key: "rose", c: ["#ff7cb5", "#c4258c"], core: "#ffd6ea", tongues: 1 },
  { d: 100, key: "blue", c: ["#97b4ff", "#3f5fe8"], core: "#e8eeff", tongues: 1, halo: 1 },
  { d: 200, key: "night", c: ["#ac94ff", "#5a3fe0"], core: "#efe9ff", tongues: 1, halo: 1, sparks: 1 },
  { d: 300, key: "amethyst", c: ["#d796ff", "#7a2fd6"], core: "#f7e8ff", tongues: 1, halo: 1, sparks: 1, crown: 1 },
  { d: 400, key: "glacier", c: ["#8af0ff", "#1f86d6"], core: "#e8fcff", tongues: 1, halo: 1, sparks: 1, crown: 1 },
  { d: 500, key: "emerald", c: ["#78ffcb", "#0f9d78"], core: "#e8fff5", tongues: 1, halo: 1, sparks: 1, crown: 1, orbit: 1 },
  { d: 600, key: "gold", c: ["#ffe37f", "#dd9a14"], core: "#fffbe8", tongues: 1, halo: 1, sparks: 1, crown: 1, orbit: 1, rays: 1 },
  { d: 700, key: "sun", c: ["#fff0a6", "#ff8f1a"], core: "#ffffff", tongues: 1, halo: 1, sparks: 1, crown: 1, orbit: 1, rays: 1 },
  { d: 800, key: "dawn", c: ["#ffd4b8", "#e0624f"], core: "#fff2ec", tongues: 1, halo: 1, sparks: 1, crown: 1, orbit: 1, rays: 1 },
  { d: 900, key: "prism", c: ["#ff86c8", "#9a7bff", "#86f0ff"], multi: 1, core: "#ffffff", tongues: 1, halo: 1, sparks: 1, crown: 1, orbit: 1, rays: 1 },
  { d: 1000, key: "legend", c: ["#8a6bff", "#4fd6ff", "#ffd75a", "#fff3c2"], multi: 1, core: "#ffffff", tongues: 1, halo: 1, sparks: 1, crown: 1, orbit: 2, rays: 1, mark: 1 },
]);

export function tierFor(count) {
  const n = Number(count) || 0;
  let t = 0;
  for (const m of MILESTONES) if (n >= m) t += 1;
  return t;
}

export function nextMilestone(count) {
  const n = Number(count) || 0;
  return MILESTONES.find((m) => m > n) || null;
}

export function prevMilestone(count) {
  const n = Number(count) || 0;
  let p = 0;
  for (const m of MILESTONES) if (m <= n) p = m;
  return p;
}

/** 0..1 progress from the last milestone reached to the next one (1 at 1000+). */
export function progressToNext(count) {
  const n = Number(count) || 0;
  const next = nextMilestone(n);
  if (!next) return 1;
  const prev = prevMilestone(n);
  return Math.max(0, Math.min(1, (n - prev) / (next - prev)));
}

/** The flame's accent colour (rings, capsules): deep stop for one-colour tiers. */
export function tierAccent(tier) {
  const T = TIERS[Math.max(0, Math.min(TIERS.length - 1, Number(tier) || 0))];
  return T.multi ? T.c[1] : T.c[1];
}

export function istHour(now = Date.now()) {
  return new Date(now + IST_OFFSET_MS).getUTCHours();
}

/** Istanbul calendar day "YYYY-MM-DD" of a timestamp (same as the server's istDay). */
export function istYmd(now = Date.now()) {
  return new Date(now + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** Milliseconds until `iso`, never negative. */
export function msUntil(iso, now = Date.now()) {
  const t = Date.parse(iso || "");
  return Number.isFinite(t) ? Math.max(0, t - now) : 0;
}

/** { h, m } of a duration, minutes rounded down. */
export function hoursMinutes(ms) {
  const totalMin = Math.floor(Math.max(0, Number(ms) || 0) / 60000);
  return { h: Math.floor(totalMin / 60), m: totalMin % 60 };
}

/**
 * Re-read a server view at `now` (the view can be minutes old): an alive chain becomes "risk"
 * from 20:00 when today is not done, and "broken" once its end passed; a restore expires.
 */
export function liveView(view, now = Date.now()) {
  if (!view) return null;
  const v = { ...view };
  // A view loaded yesterday after both wrote still says doneToday: once the Istanbul day rolled
  // over, today is open again (no "Bugün tamam", today card and hourglass come back).
  if (v.status !== "broken" && v.doneToday && v.lastDay && String(v.lastDay).slice(0, 10) < istYmd(now)) {
    v.doneToday = false;
    v.meToday = false;
    v.peerToday = false;
  }
  if (v.status !== "broken" && v.endsAt && msUntil(v.endsAt, now) === 0) {
    v.restore = v.count > 0 ? { count: v.count, until: new Date(Date.parse(v.endsAt) + 48 * 3600000).toISOString(), price: RESTORE_PRICE, freeLeft: v.restore?.freeLeft ?? null } : null;
    v.count = 0;
    v.status = "broken";
    v.atRisk = false;
    v.tier = 0;
  }
  if (v.status !== "broken") {
    const risk = !v.doneToday && istHour(now) >= RISK_HOUR;
    v.atRisk = risk;
    v.status = risk ? "risk" : "alive";
  }
  if (v.restore && msUntil(v.restore.until, now) === 0) v.restore = null;
  if (v.status === "broken" && !v.restore) return null;
  return v;
}

/** What a DM row shows: null (nothing), or { count, tier, risk, broken }. */
export function rowBadge(view, now = Date.now()) {
  const v = liveView(view, now);
  if (!v) return null;
  if (v.status === "broken") return { count: v.restore?.count || 0, tier: tierFor(v.restore?.count || 0), risk: false, broken: true };
  return { count: v.count, tier: v.tier ?? tierFor(v.count), risk: v.status === "risk", broken: false };
}

/** Days left to the next milestone are worth a sticker in the last 3 days ("100 güne 3 gün"). */
export function closeToMilestone(view) {
  if (!view || view.status === "broken" || !view.nextMilestone) return null;
  const left = view.nextMilestone - view.count;
  return left > 0 && left <= 3 ? { left, milestone: view.nextMilestone, reward: MILESTONE_REWARDS[view.nextMilestone] || 0 } : null;
}

/** A poke message row (dm_messages.media_type "poke"). */
export function isPokeMessage(m) {
  return Boolean(m) && (m.mediaType === "poke" || m.media_type === "poke");
}
