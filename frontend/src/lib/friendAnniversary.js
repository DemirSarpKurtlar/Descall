/**
 * Arkadaşlık yıl dönümü (draft A "Sohbet içi anı kartı"): pure client rules. The milestone math
 * mirrors backend/lib/friendAnniversary/model.js (parity selftest); the server decides what is
 * shown, the client only formats it and recognises the Kutla token in a chat.
 */

const IST_OFFSET_MS = 3 * 3600000;
const TOKEN_RE = /^:ds-anniv-(y[1-9]\d?|m1|m6):$/;
const KEY_RE = /^(?:y([1-9]\d?)|m(1|6))$/;
export const WHICH = Object.freeze(["month", "half", "year"]);
export const DEFAULT_SETTINGS = Object.freeze({ cards: true, which: "month", notify: true, stats: true, firstMessage: true, profileLine: true });

export function istDay(at = Date.now()) {
  const t = typeof at === "number" ? at : Date.parse(String(at || ""));
  if (!Number.isFinite(t)) return null;
  return new Date(t + IST_OFFSET_MS).toISOString().slice(0, 10);
}

function parseDay(day) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(day || "").slice(0, 10));
  return m ? { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) } : null;
}
const pad = (n, w = 2) => String(n).padStart(w, "0");
const dayStr = ({ y, m, d }) => `${pad(y, 4)}-${pad(m)}-${pad(d)}`;
const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
function addMonths(s, n) {
  const idx = s.y * 12 + (s.m - 1) + n;
  const y = Math.floor(idx / 12);
  const m = (idx % 12) + 1;
  return { y, m, d: Math.min(s.d, daysIn(y, m)) };
}

export function parseKey(key) {
  const m = KEY_RE.exec(String(key || ""));
  if (!m) return null;
  if (m[1]) return { kind: "year", n: Number(m[1]), key: `y${Number(m[1])}` };
  return { kind: "month", n: Number(m[2]), key: `m${Number(m[2])}` };
}

export function milestoneOn(startDay, today) {
  const s = parseDay(startDay);
  const t = parseDay(today);
  if (!s || !t) return null;
  const months = (t.y - s.y) * 12 + (t.m - s.m);
  if (months <= 0 || dayStr(addMonths(s, months)) !== dayStr(t)) return null;
  if (months % 12 === 0) return months / 12 > 99 ? null : { kind: "year", n: months / 12, key: `y${months / 12}` };
  if (months === 1 || months === 6) return { kind: "month", n: months, key: `m${months}` };
  return null;
}

export function elapsed(startDay, today) {
  const s = parseDay(startDay);
  const t = parseDay(today);
  if (!s || !t) return { years: 0, months: 0, total: 0 };
  let total = (t.y - s.y) * 12 + (t.m - s.m);
  if (total > 0 && dayStr(addMonths(s, total)) > today) total -= 1;
  total = Math.max(0, total);
  return { years: Math.floor(total / 12), months: total % 12, total };
}

export function whichAllows(which, ms) {
  if (!ms) return false;
  if (ms.kind === "year") return true;
  const w = WHICH.includes(which) ? which : DEFAULT_SETTINGS.which;
  if (ms.n === 6) return w === "month" || w === "half";
  if (ms.n === 1) return w === "month";
  return false;
}

export function celebrateToken(key) {
  const ms = parseKey(key);
  return ms ? `:ds-anniv-${ms.key}:` : null;
}

/** { key, kind, n } when the whole message is a Kutla token, else null. */
export function parseAnnivToken(text) {
  if (typeof text !== "string") return null;
  const m = TOKEN_RE.exec(text.trim());
  return m ? parseKey(m[1]) : null;
}

/** The chip / big number text key + vars: "1 yıl", "1 ay". */
export function milestoneLabel(ms) {
  if (!ms) return null;
  return ms.kind === "year" ? { key: "fan.years", vars: { n: ms.n } } : { key: "fan.months", vars: { n: ms.n } };
}

/** "1 yıl 1 ay" / "3 ay" / "1 yıl" / "1 aydan az" as { key, vars }. */
export function elapsedLabel(e) {
  const y = Math.max(0, Number(e?.years) || 0);
  const m = Math.max(0, Number(e?.months) || 0);
  if (y && m) return { key: "fan.elapsedYm", vars: { y, m } };
  if (y) return { key: "fan.years", vars: { n: y } };
  if (m) return { key: "fan.months", vars: { n: m } };
  return { key: "fan.elapsedNew", vars: {} };
}

/** Voice time as { key, vars }: whole hours from one hour on, minutes below. */
export function voiceValue(seconds, { short = false } = {}) {
  const s = Math.max(0, Math.floor(Number(seconds) || 0));
  if (s >= 3600) return { key: short ? "fan.hoursShort" : "fan.hours", vars: { n: Math.round(s / 3600) } };
  return { key: "fan.minutes", vars: { n: Math.round(s / 60) } };
}

/**
 * Turkish ablative after a date that ends in a year ("19 Aralık 2025" -> "19 Aralık 2025'ten",
 * "1 Ocak 2020" -> "'den"), read the way the number is spoken. Anything else: trLocative + n.
 */
const ONES = ["", "den", "den", "ten", "ten", "ten", "dan", "den", "den", "dan"];
const TENS = ["", "dan", "den", "dan", "tan", "den", "tan", "ten", "den", "dan"];
export function trAblativeDate(text) {
  const s = String(text || "").trim();
  const m = /(\d+)$/.exec(s);
  if (!m) return s;
  const n = Number(m[1]);
  let suf = "den"; // bin / yüz
  if (n % 10) suf = ONES[n % 10];
  else if (n % 100) suf = TENS[(n % 100) / 10];
  else if (n === 0) suf = "dan";
  return `${s}'${suf}`;
}

/** The friendship start date as "19 Aralık 2025" in the UI language (dates are Istanbul days). */
export function sinceDate(day, locale, formatDate) {
  if (!day) return "";
  return formatDate(new Date(`${String(day).slice(0, 10)}T12:00:00Z`), locale, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

/** Vars for "{dateAbl} beri" style strings. */
export function sinceVars(day, locale, formatDate) {
  const date = sinceDate(day, locale, formatDate);
  return { date, dateAbl: locale === "tr" ? trAblativeDate(date) : date };
}

/** Whether the card for `peerId` was hidden today on this device. */
export function hiddenKey(peerId, day) {
  return `descall:fan-hidden:${peerId}:${day}`;
}
