/**
 * Günlük çark (owner pick draft A "Olasılık çarkı", docs/design/daily-wheel/draft-a.*): pure
 * rules of the client. The server (backend/lib/dailyWheel/model.js) decides every spin; this
 * mirror only draws the wheel (slice size = the odds), aims the animation at the server's
 * result and formats times. Same rewards, odds and order as the server (parity selftest).
 */

/** Draft order (odds list). tone = rgb of the reward colour, icon = glyph key. */
export const REWARDS = Object.freeze([
  Object.freeze({ id: "c15", kind: "coin", amount: 15, odds: 30, tone: "246,196,82", icon: "coins" }),
  Object.freeze({ id: "c30", kind: "coin", amount: 30, odds: 22, tone: "246,196,82", icon: "coins" }),
  Object.freeze({ id: "cpn", kind: "coupon", amount: 0, odds: 14, tone: "61,214,190", icon: "ticket" }),
  Object.freeze({ id: "try", kind: "try", amount: 0, odds: 12, tone: "157,128,255", icon: "tshirt" }),
  Object.freeze({ id: "c60", kind: "coin", amount: 60, odds: 10, tone: "246,196,82", icon: "coins" }),
  Object.freeze({ id: "shd", kind: "shield", amount: 0, odds: 8, tone: "255,150,72", icon: "shield" }),
  Object.freeze({ id: "c150", kind: "coin", amount: 150, odds: 2, tone: "246,196,82", icon: "coins" }),
  Object.freeze({ id: "rare", kind: "rare", amount: 0, odds: 2, tone: "255,110,196", icon: "diamond" }),
]);
export const BY_ID = Object.freeze(Object.fromEntries(REWARDS.map((r) => [r.id, r])));

/** Around the wheel, clockwise from the pointer (draft ORDER). */
export const WHEEL_ORDER = Object.freeze(["c15", "shd", "c30", "rare", "cpn", "c150", "try", "c60"]);
export const COUPON_PCT = 15;
export const SPIN_MS = 5200;
export const SPIN_TURNS = 5;
export const SETTLE_DEG = 2.2;
export const REST_OFFSET = 3;
export const HAPTIC_MAX = 30;

/** Slices in degrees, 0 = top, clockwise. 1 % of odds = 3.6 degrees. */
export const SLICES = Object.freeze(
  (() => {
    let a = 0;
    return WHEEL_ORDER.map((id) => {
      const s = Object.freeze({ id, a0: a, a1: a + BY_ID[id].odds * 3.6 });
      a = s.a1;
      return s;
    });
  })(),
);

/** Label inside a slice: number for coins, i18n key for the others, none for the thin ones. */
export const SLICE_LABEL = Object.freeze({ c15: "+15", c30: "+30", c60: "+60", c150: "", cpn: "dwh.slice.cpn", try: "dwh.slice.try", shd: "dwh.slice.shd", rare: "" });

export function point(a, r) {
  const rad = (a * Math.PI) / 180;
  return [r * Math.sin(rad), -r * Math.cos(rad)];
}

const f = (n) => Math.round(n * 100) / 100;
/** Ring segment path between angles a0..a1 and radii r0..r1 (draft wheelSVG arc). */
export function arcPath(a0, a1, r0, r1) {
  const [x0, y0] = point(a0, r1);
  const [x1, y1] = point(a1, r1);
  const [x2, y2] = point(a1, r0);
  const [x3, y3] = point(a0, r0);
  const L = a1 - a0 > 180 ? 1 : 0;
  return `M${f(x0)} ${f(y0)}A${r1} ${r1} 0 ${L} 1 ${f(x1)} ${f(y1)}L${f(x2)} ${f(y2)}A${r0} ${r0} 0 ${L} 0 ${f(x3)} ${f(y3)}Z`;
}

/** Wheel rotation that puts the middle of `id` under the pointer (+ a small offset). */
export function restAngle(id, off = 0) {
  const s = SLICES.find((x) => x.id === id);
  if (!s) return 0;
  return 360 - ((s.a0 + s.a1) / 2 + off);
}

/** Where a spin ends: five turns, then the server's slice under the pointer. */
export function finalAngle(id, { turns = SPIN_TURNS, off = REST_OFFSET } = {}) {
  return 360 * turns + restAngle(id, off);
}

/**
 * Labels are drawn along the rim and read upright at the top. A slice whose label would end up
 * on the lower half once the wheel rests at `turn` degrees is turned 180 degrees there, so every
 * label reads upright where the wheel stops (it used to use the slice's own angle only, which
 * left the landed slice upside down under the pointer after most spins).
 */
export function labelFlipped(mid, turn = 0) {
  const a = ((((Number(mid) || 0) + (Number(turn) || 0)) % 360) + 360) % 360;
  return a > 90 && a < 270;
}

/** Slice under the pointer for a wheel rotation. */
export function sliceAt(angle) {
  const pa = (((360 - (angle % 360)) % 360) + 360) % 360;
  return SLICES.find((s) => pa >= s.a0 && pa < s.a1)?.id || SLICES[SLICES.length - 1].id;
}

const outQuint = (t) => 1 - Math.pow(1 - t, 5);
const outCubic = (t) => 1 - Math.pow(1 - t, 3);
/** Angle at progress t (0..1): ease out to 88 %, overshoot SETTLE_DEG, spring back (draft). */
export function spinAngle(t, final, settle = SETTLE_DEG) {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.88 ? outQuint(x / 0.88) * (final + settle) : final + settle * (1 - outCubic((x - 0.88) / 0.12));
}

/** True when the pointer passed a slice border between two rotations. */
export function crossedBoundary(prev, ang) {
  return sliceAt(prev) !== sliceAt(ang);
}

export function couponPrice(price) {
  const p = Math.max(0, Math.round(Number(price) || 0));
  return Math.max(0, Math.round((p * (100 - COUPON_PCT)) / 100));
}

/** { h, m, s } left until `iso` (never negative). */
export function countdownParts(iso, now = Date.now()) {
  const end = typeof iso === "number" ? iso : Date.parse(iso || "");
  const left = Number.isFinite(end) ? Math.max(0, Math.floor((end - now) / 1000)) : 0;
  return { h: Math.floor(left / 3600), m: Math.floor((left % 3600) / 60), s: left % 60, total: left };
}
export const pad2 = (n) => String(n).padStart(2, "0");
export function hms(parts) {
  return `${pad2(parts.h)}:${pad2(parts.m)}:${pad2(parts.s)}`;
}

/** What the column row / store card show: hidden (not ready / migration), ready, plus, wait. */
export function entryState(status) {
  if (!status || !status.ready || !status.today) return "hidden";
  if (status.banned) return "hidden";
  const t = status.today;
  if (t.left > 0) return t.used > 0 ? "plus" : "ready";
  return "wait";
}

/** Europe/Istanbul calendar day (UTC+3 all year), like the server. */
export function istDay(now = Date.now()) {
  return new Date(now + 3 * 3600000).toISOString().slice(0, 10);
}

/** Today's spins, newest seq first. */
export function todaysSpins(status, now = Date.now()) {
  const day = istDay(now);
  return (status?.history || []).filter((h) => h.day === day).sort((a, b) => b.seq - a.seq);
}

/** History row badge: tone + i18n key. */
export function historyBadge(view) {
  switch (view?.state) {
    case "added":
      return { tone: "ok", key: "dwh.hist.added" };
    case "waiting":
      return { tone: "wait", key: "dwh.hist.waiting" };
    case "wearing":
      return { tone: "ok", key: "dwh.hist.wearing" };
    case "used":
      return view.kind === "try" ? { tone: "", key: "dwh.hist.over" } : { tone: "ok", key: "dwh.hist.used" };
    case "expired":
      return { tone: "", key: "dwh.hist.expired" };
    default:
      return { tone: "wait", key: "dwh.hist.pending" };
  }
}

/** The odds list bar width (draft: odds * 3.2 %). */
export const oddsBar = (odds) => `${Math.min(100, odds * 3.2)}%`;
