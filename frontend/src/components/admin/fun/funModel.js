/**
 * Eğlence Köşesi (Yönetici Paneli, its own page next to Genel Bakış): pure helpers of the widgets. The numbers come
 * from GET /admin/overview/fun (backend/lib/adminFun); this file only turns them into geometry,
 * colours and the "which milestone to celebrate" decision. No React, no DOM.
 */

/** Thermometer scale: the record line sits at the top, the goal and milestones under it. */
export function thermoScale(thermo) {
  if (!thermo) return { max: 1, fill: 0, marks: [], recordAt: null };
  const goal = Math.max(1, Number(thermo.goal) || 1);
  const record = Number(thermo.record?.count) || 0;
  const today = Math.max(0, Number(thermo.today) || 0);
  const max = Math.max(goal, record, today, 1);
  const pct = (n) => Math.max(0, Math.min(1, n / max));
  return {
    max,
    fill: pct(today),
    marks: (thermo.milestones || []).map((m) => ({ n: m.n, at: pct(m.n), goal: Boolean(m.goal), done: Boolean(m.at) })),
    recordAt: record > 0 ? pct(record) : null,
  };
}

/**
 * Heat cell colour (draft: brand blue for quiet hours, violet for busy ones, orange for the
 * top 20 %). Returns a CSS colour; an empty cell is a faint tint so the grid stays readable.
 */
export function heatColor(value, max) {
  const v = Number(value) || 0;
  if (!(max > 0) || v <= 0) return "rgba(var(--adm-brand), 0.06)";
  const x = Math.min(1, v / max);
  if (x > 0.8) return "#ff8a3d";
  if (x > 0.55) return `rgba(124, 92, 255, ${(0.45 + x * 0.3).toFixed(3)})`;
  return `rgba(var(--adm-brand), ${(0.07 + x * 0.55).toFixed(3)})`;
}

/** Monday-first short weekday names in the UI locale (Turkish: Pzt, Sal, Çar ...). */
export function weekdayNames(locale, style = "short") {
  const out = [];
  let fmt;
  try {
    fmt = new Intl.DateTimeFormat(locale || "tr", { weekday: style, timeZone: "UTC" });
  } catch {
    fmt = new Intl.DateTimeFormat("en", { weekday: style, timeZone: "UTC" });
  }
  // 14 Dec 2026 is a Monday.
  for (let d = 0; d < 7; d += 1) out.push(fmt.format(new Date(Date.UTC(2026, 11, 14 + d))));
  return out;
}

export function hourLabel(hour) {
  return `${String(Math.max(0, Math.min(23, Number(hour) || 0))).padStart(2, "0")}:00`;
}

/** Remaining time of a streak at risk, `fetchedAt` = when the answer arrived (ms). */
export function remainingMs(endsInMs, fetchedAt, now = Date.now()) {
  if (endsInMs == null || !Number.isFinite(Number(endsInMs))) return null;
  return Math.max(0, Number(endsInMs) - Math.max(0, now - (Number(fetchedAt) || now)));
}

export function splitDuration(ms) {
  const total = Math.max(0, Math.floor((Number(ms) || 0) / 60000));
  return { h: Math.floor(total / 60), m: total % 60 };
}

/**
 * The highest milestone reached today worth a confetti burst: 10, 25 ..., the goal, or a new
 * record day (100 + goal so it ranks above the goal). 0 = nothing yet.
 */
export function celebrationLevel(thermo) {
  if (!thermo) return 0;
  let level = 0;
  for (const m of thermo.milestones || []) if (m.at) level = Math.max(level, Number(m.n) || 0);
  if (thermo.record?.today && Number(thermo.record.count) > 0) level = Math.max(level, (Number(thermo.goal) || 0) + 100000);
  return level;
}

/**
 * One burst per milestone per day per tab session: `seen` is the stored "YYYY-MM-DD:level".
 * Returns { fire, store } (store = the value to keep).
 */
export function confettiDecision(thermo, seen, day) {
  const level = celebrationLevel(thermo);
  const [seenDay, seenLevelRaw] = String(seen || "").split(":");
  const seenLevel = seenDay === day ? Number(seenLevelRaw) || 0 : 0;
  if (level > seenLevel) return { fire: true, store: `${day}:${level}`, level };
  return { fire: false, store: null, level };
}

/** 22 confetti pieces at fixed spots (deterministic, so the card looks the same every time). */
export function confettiPieces(count = 22, seed = 7) {
  let s = seed;
  const rnd = () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
  const colours = ["#8aa2ff", "#ffb35c", "#6fe0a3", "#f08bc0", "#c4b5fd"];
  return Array.from({ length: count }, (_, i) => ({
    left: 66 + rnd() * 28,
    top: 15 + rnd() * 8,
    rot: Math.round(rnd() * 180),
    color: colours[i % colours.length],
    // where the burst starts (around the big number), in % of the card
    fromLeft: 30 + rnd() * 10,
    fromTop: 30 + rnd() * 6,
    delay: Math.round(rnd() * 160),
  }));
}

/** Short "1,2 bin" style count for card subtitles. */
export function compactNumber(n, locale) {
  const v = Number(n) || 0;
  try {
    return new Intl.NumberFormat(locale || "tr", { notation: Math.abs(v) >= 10000 ? "compact" : "standard", maximumFractionDigits: 1 }).format(v);
  } catch {
    return String(v);
  }
}

/** Pick the shop item name in the UI locale (server sends i18n.name), else the stored name. */
export function itemName(item, locale) {
  if (!item) return "";
  const names = item.names || {};
  const base = String(locale || "").split("-")[0];
  return names[locale] || names[base] || names.en || item.name || "";
}

/** Fill a translated template with React nodes: tokens look like §key§ (see AdminFunCorner). */
export function splitRich(text, keys) {
  const parts = [];
  const re = /§(\w+)§/g;
  let last = 0;
  let m;
  const s = String(text || "");
  while ((m = re.exec(s))) {
    if (m.index > last) parts.push({ text: s.slice(last, m.index) });
    if (keys.includes(m[1])) parts.push({ key: m[1] });
    else parts.push({ text: m[0] });
    last = m.index + m[0].length;
  }
  if (last < s.length) parts.push({ text: s.slice(last) });
  return parts;
}

/** "Yeni" pill on the Eğlence Köşesi menu entry until it was opened once on this device. */
export const FUN_SEEN_KEY = "descall:afun-seen";
export const FUN_CONFETTI_KEY = "descall:afun-confetti";
