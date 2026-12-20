/**
 * Doğum günü (owner pick draft B "Kutlama kartı", docs/design/birthday/): pure client rules.
 * The server decides who sees what (backend/lib/birthdays/model.js); this module only formats it
 * and places the in-DM card. Same day rules as the server: Europe/Istanbul (fixed +03:00) and a
 * 29 February birthday on 28 February outside leap years.
 */

import { trDative, trGenitive } from "../trSuffix.js";

export const IST_OFFSET_MS = 3 * 3600000;
export const NEAR_DAYS = 7;
export const SECTION_ROWS = 3;
/** Draft labels for the three suggested categories; others use the Market 2.0 name. */
export const GIFT_CAT_KEYS = Object.freeze({ banner: "bday.cat.banner", avatar_effect: "bday.cat.avatar_effect", profile_color: "bday.cat.profile_color" });

export function dayKey(ms = Date.now()) {
  return new Date(Number(ms) + IST_OFFSET_MS).toISOString().slice(0, 10);
}

/** ms until the next Istanbul midnight (for the one "day changed" refresh). */
export function msUntilNextDay(now = Date.now()) {
  const start = Date.parse(`${dayKey(now)}T00:00:00Z`) - IST_OFFSET_MS;
  return Math.max(1000, start + 86400000 - now + 1000);
}

export function isLeap(y) {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

/** { month, day } in `year` as a UTC date (29 Feb -> 28 Feb outside leap years). */
export function dateIn({ month, day }, year) {
  let d = Number(day);
  if (Number(month) === 2 && d === 29 && !isLeap(year)) d = 28;
  return new Date(Date.UTC(year, Number(month) - 1, d));
}

/** "22 Aralık" / "22 December" in the UI language (never the year). */
export function dayMonthLabel(b, locale, format) {
  if (!b || !b.month || !b.day) return "";
  const year = b.date ? Number(String(b.date).slice(0, 4)) : 2000;
  const value = dateIn(b, Number.isFinite(year) ? year : 2000);
  return format(value, locale, { day: "numeric", month: "long", timeZone: "UTC" });
}

/** Second line of a "Doğum günleri" row: [key, vars]. */
export function rowLine(b, { celebrated = 0, date = "" } = {}) {
  if (!b) return null;
  if (b.today) return celebrated > 0 ? ["bday.row.today", { n: celebrated }] : ["bday.row.todayFirst", {}];
  if (b.daysUntil === 1) return ["bday.row.tomorrow", { date }];
  if (b.daysUntil > 1 && b.daysUntil <= NEAR_DAYS) return ["bday.row.inDays", { n: b.daysUntil, date }];
  return [null, { date }];
}

/** "Mert, Zeynep ve 4 kişi kutladı": [key, vars] from the named people and the total count. */
export function celebratedLine(names, count) {
  const list = (names || []).filter(Boolean);
  const n = Math.max(Number(count) || 0, list.length);
  if (n <= 0) return ["bday.card.none", {}];
  if (!list.length) return ["bday.card.count", { n }];
  if (list.length === 1) return n === 1 ? ["bday.card.one", { a: list[0] }] : ["bday.card.oneMore", { a: list[0], n: n - 1 }];
  if (n === 2) return ["bday.card.two", { a: list[0], b: list[1] }];
  return ["bday.card.more", { a: list[0], b: list[1], n: n - 2 }];
}

/** Rows of the home column section: today first, then the next ones (3 unless expanded). */
export function sectionRows(friends, { expanded = false } = {}) {
  const list = Array.isArray(friends) ? friends.filter((f) => f && f.user && f.birthday) : [];
  return expanded ? list : list.slice(0, SECTION_ROWS);
}

export function isBirthdayCard(msg) {
  return Boolean(msg) && (msg.mediaType === "birthday_card" || msg.media_type === "birthday_card");
}

/** The card of a birthday_card DM: { ownerId, day, name } (reply_to.birthday, server made). */
export function cardOf(msg) {
  let r = msg?.replyTo ?? msg?.reply_to ?? null;
  if (typeof r === "string") {
    try {
      r = JSON.parse(r);
    } catch {
      return null;
    }
  }
  const b = r && typeof r === "object" ? r.birthday : null;
  if (!b || typeof b !== "object") return null;
  return { ownerId: b.ownerId != null ? String(b.ownerId) : null, day: typeof b.day === "string" ? b.day : null, name: typeof b.name === "string" ? b.name.slice(0, 80) : "" };
}

/**
 * Where the in-DM card sits: it appears once a day in each chat, right after the messages that
 * were already there the first time the chat was opened that day (later messages flow under it).
 * storage: { get(key), set(key, value) }. Returns the anchor time in ms.
 */
export function cardAnchor(peerId, day, now, storage) {
  const key = `descall:bday-anchor:${peerId}`;
  let saved = null;
  try {
    saved = JSON.parse(storage.get(key) || "null");
  } catch {
    saved = null;
  }
  if (saved && saved.day === day && Number.isFinite(saved.at)) return saved.at;
  try {
    storage.set(key, JSON.stringify({ day, at: now }));
  } catch {
    /* private mode */
  }
  return now;
}

/** Index in a time-ordered message list after which the card goes (-1 = before everything). */
export function insertAfterIndex(times, anchor) {
  let at = -1;
  for (let i = 0; i < times.length; i += 1) {
    const t = Number(times[i]);
    if (Number.isFinite(t) && t <= anchor) at = i;
  }
  return at;
}

/** Once per Istanbul day per device and account (the owner's "Doğum günün kutlu olsun" toast). */
export function shouldGreet(meId, day, storage) {
  const key = `descall:bday-greeted:${meId}`;
  if (storage.get(key) === day) return false;
  try {
    storage.set(key, day);
  } catch {
    /* private mode */
  }
  return true;
}

/** Group the owner's incoming list: gifts and cards one row each, typed wishes in one row. */
export function groupIncoming(items) {
  const rows = [];
  const messages = [];
  for (const it of items || []) {
    if (!it || !it.from) continue;
    if (it.kind === "message") messages.push(it);
    else rows.push({ kind: it.kind, item: it });
  }
  if (messages.length) {
    const seen = new Set();
    const people = messages.filter((m) => !seen.has(m.from.id) && seen.add(m.from.id)).map((m) => m.from);
    rows.push({ kind: "messages", people, first: messages[0] });
  }
  return rows;
}

/** Stable pseudo random numbers for the confetti (same picture on every render). */
export function seeded(seed) {
  let s = (Number(seed) >>> 0) || 1;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** { name, nameGen, nameDat } for t(): the Turkish strings use the case forms. */
export function nameVars(name, locale) {
  const n = String(name || "");
  const tr = String(locale || "").startsWith("tr");
  return { name: n, nameGen: tr ? trGenitive(n) : n, nameDat: tr ? trDative(n) : n };
}
