/**
 * Descall Yılın (draft A "Gece Işıkları", docs/design/descall-year/): pure client rules, no DOM
 * (tested by model.selftest.mjs).
 *
 *   buildDeck(view, { t, locale })  GET /api/year -> everything the player and the card draw:
 *                                   slide list, numbers, palettes, ready-made (HTML-safe) lines
 *   cardScene(deck, opts)           the 1080 x 1920 share card scene (names / servers toggles)
 *   entryState(view, now)           which entry points show (banner, ring, notice card)
 *   tr helpers                      Turkish suffixes the copy needs ("Mert'e", "18 Mayıs'tı",
 *                                   "3 Mart'tan", "%3'ündesin", "%41'i", "100'e")
 *
 * Only numbers, names, dates and reaction emoji come in (the server never sends message text);
 * every name is escaped here before it reaches an innerHTML line.
 */

import { formatNumber, formatDate, formatList } from "../../i18n/format.js";
import { trDative, trGenitive, trLocativeTime } from "../trSuffix.js";

export const YEAR = 2026;

/** Slide keys in order and their length (ms), the draft's timings. */
export const SLIDE_MS = Object.freeze({
  intro: 5200, first: 5200, voice: 5600, messages: 5600, friends: 6200, streak: 5800,
  hour: 5800, reaction: 5400, servers: 5600, more: 6000, persona: 6400, summary: 7000,
});
export const SLIDE_KEYS = Object.freeze(Object.keys(SLIDE_MS));

/** Aurora palette per slide: three blobs + the base (draft AP). */
export const PALETTES = Object.freeze({
  intro: ["#587AF6", "#7a5cff", "#2b3fbf", "#090c22"],
  first: ["#3fd0e0", "#1f86d6", "#2be0b0", "#05141f"],
  voice: ["#587AF6", "#9a7bff", "#3f5fe8", "#070a28"],
  messages: ["#2be0a0", "#18b47b", "#3fd0e0", "#04170f"],
  friends: ["#ffb547", "#ff7a3d", "#ffd36b", "#1c0d05"],
  streak: ["#ff7cb5", "#c4258c", "#7a2fd6", "#1b0617"],
  hour: ["#5a3fe0", "#ac94ff", "#1f2a8a", "#0a0822"],
  reaction: ["#ffd75a", "#ff9440", "#ff5e2a", "#1d0e04"],
  servers: ["#4fd6ff", "#587AF6", "#2be0b0", "#041424"],
  more: ["#ffd36b", "#9a7bff", "#ff7cb5", "#120a24"],
  persona: ["#9a7bff", "#4fd6ff", "#ff7cb5", "#0a0a24"],
  summary: ["#587AF6", "#9a7bff", "#ff7cb5", "#080a1e"],
});

/** The persona emblem icon (lib/yearRecap/icons.generated.js names). */
export const PERSONA_ICON = Object.freeze({
  night: "MoonStars", morning: "Sun", talker: "ChatsCircle", voice: "Headphones", loyal: "Fire",
  community: "UsersThree", reactor: "Smiley", weekend: "Confetti", explorer: "Compass",
});

export const STREAK_CHIPS = Object.freeze([3, 7, 14, 30, 50, 100]);
const MILESTONES = [3, 7, 14, 30, 50, 100, 200, 300, 500, 1000];

/* ---- escaping ------------------------------------------------------------ */

export function esc(s) {
  // Every attribute we write is double-quoted, so the apostrophe stays (Turkish suffixes: "Mert'e").
  return String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
}

/* ---- Turkish suffixes ----------------------------------------------------- */

// Grammar tables (not copy): Turkish letters are written as escapes so the i18n scan treats them as data.
const BACK = "a\u0131ou";
const VOWELS = "ae\u0131io\u00f6u\u00fc";
const HARD = "fstk\u00e7\u015fhp";
const UNITS = ["", "bir", "iki", "\u00fc\u00e7", "d\u00f6rt", "be\u015f", "alt\u0131", "yedi", "sekiz", "dokuz"];
const TENS = ["", "on", "yirmi", "otuz", "k\u0131rk", "elli", "altm\u0131\u015f", "yetmi\u015f", "seksen", "doksan"];

const lowerTr = (s) => String(s || "").replace(/I/g, "\u0131").replace(/İ/g, "i").toLowerCase();
function lastVowel(s) {
  for (let i = s.length - 1; i >= 0; i -= 1) if (VOWELS.includes(s[i])) return s[i];
  return "e";
}
const four = (v) => (v === "a" || v === "\u0131" ? "\u0131" : v === "o" || v === "u" ? "u" : v === "\u00f6" || v === "\u00fc" ? "\u00fc" : "i");
const two = (v) => (BACK.includes(v) ? "a" : "e");

/** How a number ends when read aloud: 3 -> "üç", 40 -> "kırk", 100 -> "yüz", 2000 -> "bin". */
export function trNumberWord(n) {
  const x = Math.abs(Math.round(Number(n) || 0));
  if (x === 0) return "s\u0131f\u0131r";
  if (x % 10) return UNITS[x % 10];
  if (x % 100) return TENS[Math.floor((x % 100) / 10)];
  if (x % 1000) return "y\u00fcz";
  if (x % 1000000) return "bin";
  return "milyon";
}

/** The sound the suffix follows: a trailing number is read aloud, else the last word. */
function soundOf(text) {
  const s = String(text || "").trim();
  const m = s.match(/(\d+)$/);
  return m ? trNumberWord(m[1]) : lowerTr(s);
}

/** "Mart" -> "Mart'tan", "Mayıs" -> "Mayıs'tan", "Haziran" -> "Haziran'dan" (ablative). */
export function trAbl(text) {
  const s = soundOf(text);
  const v = lastVowel(s);
  const last = s.slice(-1);
  const d = HARD.includes(last) ? "t" : "d";
  return `${String(text).trim()}'${d}${two(v)}n`;
}

/** Dative that reads numbers: "100" -> "100'e", "Mayıs" -> "Mayıs'a", "2026" -> "2026'ya". */
export function trDat(text) {
  const s = soundOf(text);
  const v = lastVowel(s);
  return `${String(text).trim()}'${VOWELS.includes(s.slice(-1)) ? "y" : ""}${two(v)}`;
}

/**
 * Dative of a persona name: two-word names ending in a vowel are possessive compounds and take
 * the buffer "n" ("Sohbet Ustası" -> "Sohbet Ustası'na", "Gece Kuşu" -> "Gece Kuşu'na");
 * everything else is the plain dative ("Erkenci'ye", "Sadık Dost'a").
 */
export function trCompoundDat(name) {
  const n = String(name || "").trim();
  const s = lowerTr(n);
  if (/\s/.test(n) && VOWELS.includes(s.slice(-1))) return `${n}'n${two(lastVowel(s))}`;
  return trDat(n);
}

/** Past copula: "18 Mayıs" -> "18 Mayıs'tı", "Ekim" -> "Ekim'di", "Eylül" -> "Eylül'dü". */
export function trWas(text) {
  const s = soundOf(text);
  const v = lastVowel(s);
  const last = s.slice(-1);
  if (VOWELS.includes(last)) return `${String(text).trim()}'yd${four(v)}`;
  return `${String(text).trim()}'${HARD.includes(last) ? "t" : "d"}${four(v)}`;
}

/** 3rd person possessive of a percent: 41 -> "%41'i", 30 -> "%30'u", 50 -> "%50'si". */
export function trPctPoss(n) {
  const w = trNumberWord(n);
  const v = lastVowel(w);
  return `%${n}'${VOWELS.includes(w.slice(-1)) ? "s" : ""}${four(v)}`;
}

/** "...en çok konuşanların %3'ündesin": 3 -> "ündesin", 6 -> "sındasın", 10 -> "undasın". */
export function trPctIn(n) {
  const w = trNumberWord(n);
  const v = lastVowel(w);
  const p = four(v);
  const front = !BACK.includes(v);
  return `${VOWELS.includes(w.slice(-1)) ? "s" : ""}${p}nd${front ? "e" : "a"}s${front ? "i" : "\u0131"}n`;
}

/* ---- formatting ----------------------------------------------------------- */

export const fmtNum = (n, locale) => formatNumber(Math.round(Number(n) || 0), locale);

/** "2026-05-18" -> "18 Mayıs" in the UI language (no year). */
export function dayMonth(day, locale) {
  if (!day) return "";
  const d = new Date(`${day.slice(0, 10)}T12:00:00Z`);
  return formatDate(d, locale, { day: "numeric", month: "long", timeZone: "UTC" });
}

export function fullDate(day, locale) {
  if (!day) return "";
  const d = new Date(`${day.slice(0, 10)}T12:00:00Z`);
  return formatDate(d, locale, { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}

/** Mon-first weekday name: 0 -> Monday. */
export function weekdayName(i, locale, style = "long") {
  const d = new Date(Date.UTC(2026, 0, 5 + i, 12)); // 5 Jan 2026 was a Monday
  return formatDate(d, locale, { weekday: style, timeZone: "UTC" });
}

export function monthLetter(i, locale) {
  const d = new Date(Date.UTC(2026, i, 15, 12));
  const s = formatDate(d, locale, { month: "short", timeZone: "UTC" });
  return s.slice(0, 1).toLocaleUpperCase(locale);
}

const pad2 = (n) => String(n).padStart(2, "0");
export const hourLabel = (h) => `${pad2(h)}:00`;

/** Part of the day of an hour (the hour slide line). */
export function partOfDay(h) {
  if (h >= 22 || h < 5) return "night";
  if (h < 12) return "morning";
  if (h < 14) return "noon";
  if (h < 18) return "afternoon";
  return "evening";
}

/** 6 clock labels ending at the first message's time (23:58 ... 00:03 in the draft). */
export function clockSeq(hhmm) {
  const [h, m] = String(hhmm || "00:00").split(":").map(Number);
  const end = (h * 60 + m) % 1440;
  return Array.from({ length: 6 }, (_, i) => {
    const x = (end - 5 + i + 1440) % 1440;
    return `${pad2(Math.floor(x / 60))}:${pad2(x % 60)}`;
  });
}

export function durationText(min, t) {
  const m = Math.max(0, Math.round(min));
  if (m >= 60) return t("dyr.durHm", { h: Math.floor(m / 60), m: m % 60 });
  return t("dyr.durM", { m });
}

const LAUGH = ["😂", "🤣", "😆", "😄", "😁", "😅", "😹"];
const LOVE = ["❤️", "❤", "💕", "💖", "😍", "🥰", "💗", "💜", "💙"];
const FIRE = ["🔥"];

function reactionLineKey(e) {
  if (LAUGH.includes(e)) return "dyr.rxLaugh";
  if (LOVE.includes(e)) return "dyr.rxLove";
  if (FIRE.includes(e)) return "dyr.rxFire";
  return "dyr.rxOther";
}

const isTr = (locale) => String(locale || "").toLowerCase().startsWith("tr");

/* ---- the deck --------------------------------------------------------------- */

function personName(p, t) {
  if (!p) return null;
  if (p.hidden || !p.name) return esc(t("dyr.frHidden"));
  return esc(p.name);
}

function hueOf(s) {
  // FNV-1a + a final mix: ids that differ in one character still get far-apart hues.
  let h = 2166136261;
  for (const ch of String(s || "")) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  h ^= h >>> 15;
  h = Math.imul(h, 2246822507);
  h ^= h >>> 13;
  return (h >>> 0) % 360;
}

/**
 * View (GET /api/year owner view) -> deck. `t(key, vars)` is the app translator; vars passed here
 * are already HTML-safe. Unknown / zero numbers never reach a slide: the server's slide list
 * already skips them, and this keeps the same list.
 */
export function buildDeck(view, { t, locale = "tr" } = {}) {
  if (!view || !view.recap) return null;
  const tr = isTr(locale);
  const r = view.recap;
  const N = (n) => fmtNum(n, locale);
  const name = esc(view.name || view.username || "");
  const slides = (view.slides || []).filter((k) => SLIDE_MS[k]);
  const friends = (view.friends || []).slice(0, 3).map((f, i) => ({
    name: personName(f, t),
    raw: f.hidden ? t("dyr.frHidden") : f.name || "",
    avatarUrl: f.hidden ? null : f.avatarUrl || null,
    hue: hueOf(f.id || `h${i}`),
    minutes: Number(f.minutes) || 0,
    dm: Number(f.dm) || 0,
    longestMin: Number(f.longestMin) || 0,
    id: f.id || null,
    hidden: Boolean(f.hidden),
  }));
  const streak = view.streak || null;
  const streakWith = streak?.with || null;
  friends.forEach((f, i) => {
    if (i === 0 && streak && streakWith && f.id && streakWith.id === f.id) f.sub = t("dyr.frStreak", { n: N(streak.days) });
    else if (f.longestMin >= 10) f.sub = t("dyr.frLongest", { dur: durationText(f.longestMin, t) });
    else f.sub = t("dyr.frDm", { n: f.dm });
  });

  const L = {};
  // intro
  L.introHello = t("dyr.introHello", { name });
  L.introLede = t("dyr.introLede");
  L.introTap = t("dyr.introTap");
  // first
  const first = view.first || null;
  if (first) {
    const [d, hm] = first.at.split("T");
    const toName = first.to ? personName(first.to, t) : null;
    if (first.kind === "dm" && toName) L.firstTitle = t("dyr.firstTo", { name: toName, nameDat: esc(trDative(first.to?.hidden ? t("dyr.frHidden") : first.to.name)) });
    else if (first.kind === "group" && first.groupName) L.firstTitle = t("dyr.firstToGroup", { group: esc(first.groupName) });
    else if (first.kind === "server") L.firstTitle = t("dyr.firstToServer");
    else L.firstTitle = t("dyr.firstToFriend");
    const [hh, mm] = hm.split(":").map(Number);
    const minutesIn = hh * 60 + mm;
    if (d === `${YEAR}-01-01` && minutesIn < 60) L.firstLine = t("dyr.firstSoon", { year: YEAR, yearDat: trDat(String(YEAR)), n: minutesIn });
    else L.firstLine = t("dyr.firstLater", { date: esc(fullDate(d, locale)), time: hm, timeLoc: trLocativeTime(hm) });
    L.firstDate = esc(fullDate(d, locale));
    L.firstClock = clockSeq(hm);
    L.firstLock = t("dyr.firstLock");
    L.firstAvatar = first.to && !first.to.hidden ? { name: first.to.name, url: first.to.avatarUrl, hue: hueOf(first.to.id) } : { name: "?", url: null, hue: 200 };
  }
  // voice
  const minutes = Number(r.voice?.minutes) || 0;
  if (minutes >= 1440) L.voiceChip1 = t("dyr.voiceDays", { days: formatNumber(Math.round((minutes / 1440) * 10) / 10, locale, { maximumFractionDigits: 1, minimumFractionDigits: 1 }) });
  else L.voiceChip1 = t("dyr.voiceHours", { hours: N(Math.max(1, Math.round(minutes / 60))) });
  const vp = r.ranks?.voicePct;
  if (vp && vp <= 50) L.voiceChip2 = t("dyr.voiceRank", { pct: tr ? `%${vp}` : `${vp}%`, pctLoc: `<b>%${vp}</b>'${trPctIn(vp)}` });
  // messages
  const busyDay = r.msg?.busyDay;
  if (busyDay && r.msg?.busyCount) {
    const dm = esc(dayMonth(busyDay, locale));
    const was = trWas(dayMonth(busyDay, locale));
    L.msgBusy = t("dyr.msgBusy", { date: dm, dateNom: `<b>${dm}</b>${esc(was.slice(dayMonth(busyDay, locale).length))}`, n: N(r.msg.busyCount) });
  }
  // streak
  if (streak) {
    const who = streakWith ? personName(streakWith, t) : null;
    if (who && streak.from && streak.to) {
      const f = dayMonth(streak.from, locale);
      const to = dayMonth(streak.to, locale);
      L.streakLine = t("dyr.stLine", { name: who, from: esc(f), to: esc(to), fromAbl: esc(trAbl(f)), toDat: esc(trDat(to)) });
    } else if (who) L.streakLine = t("dyr.stLineNoDate", { name: who });
    else L.streakLine = t("dyr.stLineAnon");
    if (streak.next) L.streakNext = t("dyr.stNext", { next: N(streak.next.at), nextDat: trDat(String(streak.next.at)), left: streak.next.left });
    L.streakWith = streakWith && !streakWith.hidden ? { name: streakWith.name, url: streakWith.avatarUrl, hue: hueOf(streakWith.id) } : null;
  }
  // hour
  const peakHour = Number.isInteger(r.peakHour) && r.peakHour >= 0 ? r.peakHour : 21;
  const peakDay = Number.isInteger(r.peakDay) && r.peakDay >= 0 ? r.peakDay : 4;
  const dayName = weekdayName(peakDay, locale);
  L.hourLine = t("dyr.hrLine", {
    part: t(`dyr.part.${partOfDay(peakHour)}`),
    time: hourLabel(peakHour),
    timeLoc: trLocativeTime(hourLabel(peakHour)),
    day: esc(tr ? dayName.toLocaleLowerCase("tr") : dayName),
  });
  // reaction
  const rx = (r.reactions || [])[0] || null;
  if (rx) L.rxLine = t(reactionLineKey(rx.e));
  // servers
  if (view.servers?.joined) {
    L.svTitle = t("dyr.svTitle", { n: view.servers.joined });
    if (view.servers.top) L.svTop = t("dyr.svTop", { hours: N(view.servers.top.hours) });
  }
  // more
  const badges = (r.badges || []).slice(0, 4);
  if (badges.length) L.moBadgeList = t("dyr.moBadgeList", { list: esc(formatList(badges.map((b) => t(`badges.names.${b}`)), locale)) });
  if (r.stories?.count) L.moStories = r.stories.bestDay && r.stories.bestViews ? t("dyr.moStoriesBest", { date: esc(dayMonth(r.stories.bestDay, locale)) }) : t("dyr.moStories");
  // persona
  const per = view.persona || { key: "explorer", vars: { n: r.activeDays || 0 }, runnerUp: null };
  const pv = per.vars || {};
  const pVars = { n: N(pv.n ?? 0), pct: tr ? `%${pv.pct ?? 0}` : `${pv.pct ?? 0}%`, pctPoss: trPctPoss(pv.pct ?? 0) };
  L.perName = t(`dyr.per.${per.key}.name`);
  L.perLine = t(`dyr.per.${per.key}.line`, pVars);
  L.perCard = t(`dyr.per.${per.key}.card`, pVars);
  L.perChips = [hourLabel(peakHour), esc(dayName)];
  if (per.runnerUp) {
    const rn = t(`dyr.per.${per.runnerUp}.name`);
    L.perChips.push(t("dyr.peNear", { name: esc(rn), nameDat: esc(trCompoundDat(rn)) }));
  }

  const totalMs = slides.reduce((s, k) => s + SLIDE_MS[k], 0);
  return {
    year: YEAR,
    locale,
    name,
    username: esc(view.username || ""),
    slides,
    totalMs,
    minutes,
    messages: Number(r.msg?.total) || 0,
    msgMonths: Array.from({ length: 12 }, (_, i) => Number(r.msg?.months?.[i]) || 0),
    voiceMonths: Array.from({ length: 12 }, (_, i) => Number(r.voice?.months?.[i]) || 0),
    hours: normalise(r.hours || [], 24),
    week: normalise(r.week || [], 7),
    peakHour,
    peakDay,
    monthLetters: Array.from({ length: 12 }, (_, i) => esc(monthLetter(i, locale))),
    dayShort: Array.from({ length: 7 }, (_, i) => esc(weekdayName(i, locale, "short"))),
    friends,
    streakDays: Number(streak?.days) || 0,
    reaction: rx,
    reactions2: (r.reactions || []).slice(1, 3),
    servers: { joined: Number(view.servers?.joined) || 0, tiles: (view.servers?.tiles || []).slice(0, 9), top: view.servers?.top || null },
    badges,
    coins: Number(r.coins) || 0,
    stories: Number(r.stories?.count) || 0,
    persona: { key: per.key, icon: PERSONA_ICON[per.key] || "Compass" },
    L,
  };
}

/** Peak-relative 0..100 list (the dial and the week bars). */
export function normalise(list, n) {
  const a = Array.from({ length: n }, (_, i) => Math.max(0, Number(list[i]) || 0));
  const max = Math.max(...a, 0);
  return a.map((v) => (max ? Math.round((v / max) * 100) : 0));
}

/**
 * The share card scene: what the card shows, with the two toggles of the share sheet
 * ("Arkadaşlarının adlarını göster" on by default, "Sunucu adlarını göster" off by default).
 */
export function cardScene(deck, { t, showNames = true, showServers = false, inviteUrl = "" } = {}) {
  if (!deck) return null;
  const N = (n) => fmtNum(n, deck.locale);
  const streakName = deck.L.streakWith && showNames ? deck.L.streakWith.name : null;
  const tiles = [
    { kind: "num", n: deck.minutes, label: t("dyr.cardVoice") },
    { kind: "num", n: deck.messages, label: t("dyr.cardMsg") },
  ];
  if (deck.streakDays) tiles.push({ kind: "streak", n: deck.streakDays, unit: t("dyr.cardDays"), label: streakName ? t("dyr.cardStreak", { name: streakName }) : t("dyr.cardStreakAnon") });
  tiles.push({ kind: "text", text: hourLabel(deck.peakHour), label: t("dyr.cardHour", { day: weekdayName(deck.peakDay, deck.locale).toLocaleLowerCase(deck.locale) }) });
  if (deck.reaction) tiles.push({ kind: "rx", e: deck.reaction.e, n: deck.reaction.n, label: t("dyr.cardRx") });
  if (deck.badges.length || deck.coins) tiles.push({ kind: "badges", ids: deck.badges, label: t("dyr.cardMore", { badges: deck.badges.length, coins: N(deck.coins) }) });
  if (showServers && deck.servers.top && tiles.length < 6) tiles.push({ kind: "text", text: N(deck.servers.top.hours), label: deck.servers.top.name });
  const friends = deck.friends.map((f) => ({
    name: showNames && !f.hidden ? f.raw : "",
    initial: showNames && !f.hidden ? (f.raw || "?").slice(0, 1) : "?",
    avatarUrl: showNames ? f.avatarUrl : null,
    hue: f.hue,
    minutes: f.minutes,
    minText: t("dyr.cardMin", { n: N(f.minutes) }),
  }));
  return {
    kind: "year",
    seconds: 6,
    year: deck.year,
    handle: deck.username ? `@${deck.username}` : "",
    persona: { key: deck.persona.key, icon: deck.persona.icon, name: deck.L.perName, line: deck.L.perCard },
    tiles: tiles.slice(0, 6),
    friends: showNames ? friends : friends.map((f) => ({ ...f, name: t("dyr.frHidden") })),
    texts: { kicker: t("dyr.cardPersona"), friends: t("dyr.cardFriends"), invite: t("dyr.cardInvite"), brand: t("dyr.brand") },
    invite: { url: inviteUrl, label: inviteUrl.replace(/^https?:\/\//, "") },
    locale: deck.locale,
  };
}

/**
 * Which entry points show. view = GET /api/year; dismissedLocal = the banner was closed on this
 * device (the server keeps dismissed_at too).
 */
export function entryState(view, { dismissedLocal = false, now = Date.now() } = {}) {
  const has = Boolean(view && view.ready && view.recap && view.available !== false && view.until && now < Date.parse(view.until));
  if (!has) return { banner: false, ring: false, notice: false };
  return {
    banner: !view.dismissed && !dismissedLocal,
    ring: true,
    ringSeen: Boolean(view.seen),
    notice: !view.seen && !view.dismissed,
  };
}

/** The banner's minute count text ("18.432") and the total length in minutes ("2"). */
export function bannerNumbers(deck) {
  return { minutes: deck ? fmtNum(deck.minutes, deck.locale) : "", playMinutes: deck ? Math.max(1, Math.ceil(deck.totalMs / 60000)) : 0, frames: deck ? deck.slides.length : 0 };
}

export const __test = { soundOf, lastVowel };
