"use strict";

/**
 * Yönetici Paneli › Kayıt İstatistikleri (Descall 3.0.0).
 *
 *  - computeSignupStats(): pure aggregation (unit tested), Istanbul calendar days.
 *  - recordActiveDay(): one user_active_days row per user per Istanbul day (D1 / D7).
 *  - trackSignupAttempt(): outcome of POST /auth/register into signup_attempts.
 *    Only an HMAC of (ip, user agent, day) is stored, never the address, e-mail or name.
 *  - pruneOldRows(): ~400 day retention for both tables.
 */

const crypto = require("crypto");
const supabase = require("../db/supabase");

const TZ = "Europe/Istanbul";
const RETENTION_DAYS = 400;
const DAY_MS = 86400000;
const { bt, pickLang } = require("./i18n");
const { aggregateSourceSplit } = require("./signupDirectSplit");
const { intlTag } = require("./locales");
const failureLog = require("./signupFailureLog");

// Chart labels in the admin's language (Intl month / weekday names, words from
// backend/i18n/<locale>.js stats.*). Turkish by default, as before.
const labelFmtCache = new Map();
function labelFmt(lang, opts) {
  const key = `${lang}|${JSON.stringify(opts)}`;
  if (!labelFmtCache.has(key)) labelFmtCache.set(key, new Intl.DateTimeFormat(intlTag(lang), { timeZone: "UTC", ...opts }));
  return labelFmtCache.get(key);
}
function statsLang(lang) {
  return pickLang([lang], "tr");
}

const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
const timeFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", minute: "2-digit", hourCycle: "h23" });

/** "2026-10-26" for an instant, in Istanbul time. */
function istDay(when) {
  const d = when instanceof Date ? when : new Date(when);
  if (Number.isNaN(d.getTime())) return null;
  return dayFmt.format(d);
}
function istTime(when) {
  return timeFmt.format(when instanceof Date ? when : new Date(when));
}

const toUtc = (day) => Date.parse(`${day}T00:00:00Z`);
const fromUtc = (ms) => new Date(ms).toISOString().slice(0, 10);
const addDays = (day, n) => fromUtc(toUtc(day) + n * DAY_MS);
const diffDays = (a, b) => Math.round((toUtc(b) - toUtc(a)) / DAY_MS);
const isDay = (v) => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(toUtc(v)) && fromUtc(toUtc(v)) === v;

function dayLabel(day, { year = false, weekday = false, lang = "tr" } = {}) {
  const d = new Date(toUtc(day));
  const L = statsLang(lang);
  let s = labelFmt(L, year ? { day: "numeric", month: "short", year: "numeric" } : { day: "numeric", month: "short" }).format(d);
  if (weekday) s += ` · ${labelFmt(L, { weekday: "short" }).format(d)}`;
  return s;
}

function monthLabel(day, lang = "tr") {
  return labelFmt(statsLang(lang), { month: "short", year: "numeric" }).format(new Date(toUtc(day)));
}

/** ISO week start (Monday) of a day key. */
function weekStart(day) {
  const dow = (new Date(toUtc(day)).getUTCDay() + 6) % 7;
  return addDays(day, -dow);
}
const monthStart = (day) => `${day.slice(0, 7)}-01`;

function bucketKey(day, granularity) {
  if (granularity === "week") return weekStart(day);
  if (granularity === "month") return monthStart(day);
  return day;
}
function nextBucket(key, granularity) {
  if (granularity === "week") return addDays(key, 7);
  if (granularity === "month") {
    const [y, m] = key.split("-").map(Number);
    return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`;
  }
  return addDays(key, 1);
}

/** Validated range: defaults to the last 30 days ending today (Istanbul). Max ~3 years. */
function resolveRange({ from, to, granularity } = {}, now = new Date()) {
  const today = istDay(now);
  const g = ["day", "week", "month"].includes(granularity) ? granularity : "day";
  let end = isDay(to) ? to : today;
  if (end > today) end = today;
  let start = isDay(from) ? from : addDays(end, -29);
  if (start > end) start = end;
  if (diffDays(start, end) > 1100) start = addDays(end, -1100);
  return { from: start, to: end, granularity: g, today };
}

// Brand names stay as they are; "direct", "google_organic" and "referral" are words
// (stats.source.* in the catalog).
const SOURCE_WORDS = { direct: "stats.sourceDirect", google_organic: "stats.sourceGoogleOrganic", referral: "stats.sourceReferral", invite: "stats.sourceReferral" };
const SOURCE_LABELS = {
  direct: "Direct",
  google_organic: "Google (organic)",
  google_ads: "Google Ads",
  referral: "Friend invite",
  invite: "Friend invite",
  discord: "Discord",
  instagram: "Instagram",
  reddit: "Reddit",
  youtube: "YouTube",
  twitter: "X (Twitter)",
  tiktok: "TikTok",
  facebook: "Facebook",
  bing_organic: "Bing",
  bing_ads: "Bing Ads",
};
const SOURCE_COLORS = { referral: "#30D158", invite: "#30D158", discord: "#8E8CF8", instagram: "#FF5E8A", google_ads: "#F5A524", reddit: "#FF7A45", youtube: "#FF5C5C", twitter: "#9AA3B8", tiktok: "#14B8A6" };

function pct(a, b) {
  return b > 0 ? Math.round((a / b) * 100) : 0;
}

function delta(cur, prev, { percent }) {
  if (percent) {
    if (!prev) return { dir: cur > 0 ? "up" : "flat", value: null };
    const p = Math.round(((cur - prev) / prev) * 100);
    return { dir: p > 0 ? "up" : p < 0 ? "down" : "flat", value: Math.abs(p) };
  }
  const d = cur - prev;
  return { dir: d > 0 ? "up" : d < 0 ? "down" : "flat", value: Math.abs(d) };
}

/**
 * users:        [{ id, created_at, signup_at, auth_method, first_touch_source, signup_country, first_app_opened_at, deleted_at,
 *                  heard_about?, joined_via_invite_code?, referred_by? }]
 * startedDays:  ["2026-10-01", …] Istanbul day of each signup_started event (one per visitor)
 * attempts:     [{ created_at, status, attempt_key, reason?, reason_detail? }]
 * activeDays:   [{ user_id, day }]
 */
function computeSignupStats({ users = [], startedDays = [], attempts = [], activeDays = [], cardEvents = null, range, now = new Date(), lang = "tr" }) {
  const L = statsLang(lang);
  const sourceLabel = (k) => (SOURCE_WORDS[k] ? bt(L, SOURCE_WORDS[k]) : SOURCE_LABELS[k]);
  const { from, to, granularity, today } = range;
  const signupDay = new Map();
  const byDay = new Map();
  for (const u of users) {
    const d = istDay(u.signup_at || u.created_at);
    if (!d) continue;
    signupDay.set(String(u.id), d);
    byDay.set(d, (byDay.get(d) || 0) + 1);
  }
  const countBetween = (a, b) => {
    let n = 0;
    for (const [d, c] of byDay) if (d >= a && d <= b) n += c;
    return n;
  };

  // KPIs (rolling windows ending today).
  const kToday = countBetween(today, today);
  const kYesterday = countBetween(addDays(today, -1), addDays(today, -1));
  const k7 = countBetween(addDays(today, -6), today);
  const kPrev7 = countBetween(addDays(today, -13), addDays(today, -7));
  const k30 = countBetween(addDays(today, -29), today);
  const kPrev30 = countBetween(addDays(today, -59), addDays(today, -30));
  let firstDay = null;
  let deleted = 0;
  for (const u of users) {
    const d = signupDay.get(String(u.id));
    if (d && (!firstDay || d < firstDay)) firstDay = d;
    if (u.deleted_at) deleted += 1;
  }
  const kpis = {
    today: { value: kToday, delta: delta(kToday, kYesterday, { percent: false }) },
    week: { value: k7, delta: delta(k7, kPrev7, { percent: true }) },
    month: { value: k30, delta: delta(k30, kPrev30, { percent: true }) },
    total: { value: users.length, since: firstDay, sinceLabel: firstDay ? dayLabel(firstDay, { year: true }) : null, deleted },
  };

  // Trend: buckets inside [from, to]; trailing average uses the days before `from` too.
  const span = granularity === "week" ? 4 : granularity === "month" ? 3 : 7;
  const keys = [];
  for (let k = bucketKey(from, granularity); k <= to; k = nextBucket(k, granularity)) keys.push(k);
  const bucketCount = (k) => {
    const end = addDays(nextBucket(k, granularity), -1);
    return countBetween(k < from ? from : k, end > to ? to : end);
  };
  const fullCount = (k) => countBetween(k, addDays(nextBucket(k, granularity), -1));
  const series = keys.map((k) => {
    const back = [];
    let p = k;
    for (let i = 0; i < span; i += 1) {
      back.push(fullCount(p));
      p = granularity === "day" ? addDays(p, -1) : granularity === "week" ? addDays(p, -7) : monthStart(addDays(p, -1));
    }
    const avg = back.reduce((a, b) => a + b, 0) / span;
    const tip =
      granularity === "month"
        ? monthLabel(k, L)
        : granularity === "week"
          ? bt(L, "stats.weekOf", { date: dayLabel(k, { year: true, lang: L }) })
          : dayLabel(k, { year: true, weekday: true, lang: L });
    return { key: k, label: dayLabel(k, { lang: L }), tip, count: bucketCount(k), avg: Math.round(avg * 100) / 100 };
  });

  // Funnel (range).
  const inRange = (d) => d && d >= from && d <= to;
  const started = startedDays.filter(inRange).length;
  const rangeUsers = users.filter((u) => inRange(signupDay.get(String(u.id))));
  const completed = rangeUsers.length;
  const appOpened = rangeUsers.filter((u) => u.first_app_opened_at).length;
  const okKeys = new Set();
  const failKeys = new Set();
  for (const a of attempts) {
    if (!inRange(istDay(a.created_at))) continue;
    if (a.status === "completed") okKeys.add(a.attempt_key);
    else if (a.status === "failed") failKeys.add(a.attempt_key);
  }
  let failed = 0;
  for (const k of failKeys) if (!okKeys.has(k)) failed += 1;
  const startedTotal = Math.max(started, completed + failed);
  const funnel = { started: startedTotal, completed, appOpened, failed, abandoned: Math.max(0, startedTotal - completed - failed), completedPct: pct(completed, startedTotal) };
  const failures = failureBreakdown(attempts, inRange);
  const heardAbout = heardAboutBreakdown(rangeUsers);
  const invites = inviteBreakdown(rangeUsers);
  const adaptiveCard = cardEvents ? adaptiveCardBreakdown(cardEvents, attempts, inRange) : null;
  // Sources of the range, "direct" split into what it really was (lib/signupDirectSplit.js).
  // Only when the rows carry the touch columns (an old database keeps just the all-time card).
  const splitReady = rangeUsers.some((u) => u && Object.prototype.hasOwnProperty.call(u, "first_touch_landing_page"));
  const sourceSplit = splitReady ? { first: aggregateSourceSplit(rangeUsers, { touch: "first" }), last: aggregateSourceSplit(rangeUsers, { touch: "last" }) } : null;

  // Sources (all time).
  const src = new Map();
  let unknownSource = 0;
  for (const u of users) {
    const k = String(u.first_touch_source || "").trim().toLowerCase();
    if (!k || k === "unknown") { unknownSource += 1; continue; }
    const key = k === "invite" ? "referral" : k;
    src.set(key, (src.get(key) || 0) + 1);
  }
  const known = [...src.entries()].filter(([k]) => SOURCE_LABELS[k]).sort((a, b) => b[1] - a[1]);
  const top = known.slice(0, 5);
  const other = [...src.entries()].reduce((n, [k, c]) => n + c, 0) - top.reduce((n, [, c]) => n + c, 0);
  const sources = top.map(([k, c]) => ({ key: k, label: sourceLabel(k), color: SOURCE_COLORS[k] || null, count: c }));
  if (other > 0) sources.push({ key: "other", label: bt(L, "stats.other"), color: "#9AA3B8", count: other });
  sources.push({ key: "unknown", label: bt(L, "stats.unknown"), color: null, muted: true, count: unknownSource });

  // Sign-in method (all time).
  const authMethods = { email: 0, google: 0, other: 0, unknown: 0 };
  for (const u of users) {
    const m = String(u.auth_method || "").toLowerCase();
    if (!m) authMethods.unknown += 1;
    else if (m === "email" || m === "google") authMethods[m] += 1;
    else authMethods.other += 1;
  }

  // D1 / D7 (signups in range, counted only once tracking existed and the day has passed).
  let trackingStart = null;
  const active = new Set();
  for (const r of activeDays) {
    if (!r?.day) continue;
    const d = String(r.day).slice(0, 10);
    active.add(`${r.user_id}|${d}`);
    if (!trackingStart || d < trackingStart) trackingStart = d;
  }
  const ret = { d1: { returned: 0, eligible: 0 }, d7: { returned: 0, eligible: 0 }, trackingStart };
  if (trackingStart) {
    for (const u of rangeUsers) {
      const d = signupDay.get(String(u.id));
      if (d < trackingStart) continue;
      for (const [key, n] of [["d1", 1], ["d7", 7]]) {
        const target = addDays(d, n);
        if (target >= today) continue; // that day is not over yet
        ret[key].eligible += 1;
        if (active.has(`${u.id}|${target}`)) ret[key].returned += 1;
      }
    }
  }

  // Countries (all time); rows from before country tracking are "Bilinmiyor".
  const cc = new Map();
  let unknownCountry = 0;
  let countrySince = null;
  for (const u of users) {
    const c = String(u.signup_country || "").toUpperCase();
    if (!/^[A-Z]{2}$/.test(c)) { unknownCountry += 1; continue; }
    cc.set(c, (cc.get(c) || 0) + 1);
    const d = signupDay.get(String(u.id));
    if (d && (!countrySince || d < countrySince)) countrySince = d;
  }
  const ctop = [...cc.entries()].sort((a, b) => b[1] - a[1]);
  const countries = ctop.slice(0, 3).map(([code, count]) => ({ code, count }));
  const cOther = ctop.slice(3).reduce((n, [, c]) => n + c, 0);
  if (cOther) countries.push({ code: "other", count: cOther });
  countries.push({ code: "unknown", count: unknownCountry });

  return {
    tz: TZ,
    range: { from, to, granularity, fromLabel: dayLabel(from, { lang: L }), toLabel: dayLabel(to, { year: true, lang: L }) },
    updatedAt: now.toISOString(),
    updatedLabel: istTime(now),
    kpis,
    series,
    avgSpan: span,
    funnel,
    failures,
    heardAbout,
    invites,
    adaptiveCard,
    sourceSplit,
    sources,
    total: users.length,
    authMethods,
    retention: ret,
    countries,
    countrySince: countrySince ? dayLabel(countrySince, { year: true }) : null,
    countrySinceDay: countrySince,
  };
}

/**
 * Failed register attempts in the range by the rule that stopped them. Rows from
 * before reason_detail existed only say "validation" / "conflict" and keep that key.
 */
function failureBreakdown(attempts, inRange) {
  const by = new Map();
  let total = 0;
  let detailed = 0;
  for (const a of attempts) {
    if (a.status !== "failed" || !inRange(istDay(a.created_at))) continue;
    total += 1;
    const detail = String(a.reason_detail || "").trim();
    if (detail) detailed += 1;
    const key = detail || String(a.reason || "").trim() || "unknown";
    by.set(key, (by.get(key) || 0) + 1);
  }
  const rows = [...by.entries()].map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count || a.key.localeCompare(b.key));
  return { total, detailed, rows };
}

/**
 * Uyarlanan kart (growth 1B) Ölçüm for the range:
 *   routed   identifier_routed: a registered email typed on the sign-up card, sent to sign-in
 *            (instead of an "email taken" error)
 *   warned   breach_warned_inline: the card flagged a breached password while it was typed
 *   fixed    breach_fixed: accounts created after such a warning, by method
 *   flows    sign-up outcomes by form: the card vs the older forms (apps not updated yet)
 *   avoided  email_taken + conflict failures in the range (the number the card should end)
 */
function adaptiveCardBreakdown(events, attempts, inRange) {
  const out = { routed: 0, warned: 0, fixed: 0, fixedPct: 0, byVia: { suggested: 0, own: 0, passkey: 0 }, flows: null, emailTaken: 0, breached: 0 };
  for (const e of Array.isArray(events) ? events : []) {
    if (!inRange(istDay(e.occurred_at))) continue;
    if (e.event === "identifier_routed") out.routed += 1;
    else if (e.event === "breach_warned_inline") out.warned += 1;
    else if (e.event === "breach_fixed") {
      out.fixed += 1;
      const via = String(e.props?.method || "");
      if (via in out.byVia) out.byVia[via] += 1;
    }
  }
  out.fixedPct = pct(out.fixed, out.warned);
  const flows = { card: { completed: 0, failed: 0 }, classic: { completed: 0, failed: 0 } };
  let tracked = false;
  for (const a of Array.isArray(attempts) ? attempts : []) {
    if (!inRange(istDay(a.created_at))) continue;
    if (a.status === "failed") {
      const d = String(a.reason_detail || a.reason || "");
      if (d === "email_taken" || d === "conflict") out.emailTaken += 1;
      if (d === "password_breached") out.breached += 1;
    }
    const f = a.flow === "card" || a.flow === "classic" ? a.flow : null;
    if (!f) continue;
    tracked = true;
    if (a.status === "completed") flows[f].completed += 1;
    else if (a.status === "failed") flows[f].failed += 1;
  }
  if (tracked) {
    for (const f of Object.values(flows)) f.completedPct = pct(f.completed, f.completed + f.failed);
    out.flows = flows;
  }
  return out;
}

const HEARD_ABOUT_KEYS = ["google", "ai_assistant", "instagram", "tiktok", "youtube", "friend", "discord", "forum", "other"];

/** "How did you hear about us?" answers of the sign-ups in the range (users.heard_about). */
function heardAboutBreakdown(rangeUsers) {
  const tracked = rangeUsers.some((u) => u && Object.prototype.hasOwnProperty.call(u, "heard_about"));
  const by = new Map(HEARD_ABOUT_KEYS.map((k) => [k, 0]));
  let answered = 0;
  let skipped = 0;
  for (const u of rangeUsers) {
    const v = String(u?.heard_about || "").trim();
    if (!v) continue;
    if (v === "skipped") { skipped += 1; continue; }
    answered += 1;
    const key = by.has(v) ? v : "other";
    by.set(key, by.get(key) + 1);
  }
  const rows = [...by.entries()].filter(([, c]) => c > 0).map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count);
  return { tracked, answered, skipped, noAnswer: Math.max(0, rangeUsers.length - answered - skipped), rows };
}

/** Invite kind of a stored users.joined_via_invite_code ("server:abc", "friend:ali", ...). */
function inviteKindOf(u) {
  const raw = String(u?.joined_via_invite_code || "");
  const kind = raw.includes(":") ? raw.slice(0, raw.indexOf(":")) : "";
  if (["server", "vanity", "group", "friend"].includes(kind)) return kind;
  if (u?.referred_by) return "friend";
  return null;
}

/** Sign-ups in the range that came through an invite, by kind. */
function inviteBreakdown(rangeUsers) {
  const tracked = rangeUsers.some((u) => u && Object.prototype.hasOwnProperty.call(u, "joined_via_invite_code"));
  const byKind = { server: 0, vanity: 0, group: 0, friend: 0 };
  let total = 0;
  for (const u of rangeUsers) {
    const kind = inviteKindOf(u);
    if (!kind) continue;
    byKind[kind] += 1;
    total += 1;
  }
  return { tracked, total, signups: rangeUsers.length, byKind };
}

/** CSV of the trend buckets (UTF-8 BOM so Excel opens Turkish characters). */
function statsCsv(stats, lang = "tr") {
  const L = statsLang(lang);
  const rows = [[bt(L, "stats.csvPeriod"), bt(L, "stats.csvSignups"), bt(L, "stats.csvAverage")]];
  for (const s of stats.series) rows.push([s.key, String(s.count), String(s.avg).replace(".", ",")]);
  return "\uFEFF" + rows.map((r) => r.join(";")).join("\r\n") + "\r\n";
}

/**
 * CSV of the range's sources: one row per source, then one per "direct" sub-source and per
 * "other" site (keys, not labels, so a sheet can group them). Share = of all sign-ups in the range.
 */
function sourceSplitCsv(split, lang = "tr") {
  const L = statsLang(lang);
  const rows = [[bt(L, "stats.csvSource"), bt(L, "stats.csvSubSource"), bt(L, "stats.csvSignups"), bt(L, "stats.csvShare")]];
  const share = (n) => String(split?.total ? Math.round((n / split.total) * 1000) / 10 : 0).replace(".", ",");
  const cell = (c) => (/[;"\r\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c);
  for (const src of split?.sources || []) {
    rows.push([src.key, "", String(src.count), share(src.count)]);
    for (const sub of src.subs || []) rows.push([src.key, sub.key, String(sub.count), share(sub.count)]);
    for (const h of src.hosts || []) rows.push([src.key, h.key, String(h.count), share(h.count)]);
  }
  return "﻿" + rows.map((r) => r.map(cell).join(";")).join("\r\n") + "\r\n";
}

// ---- write paths -------------------------------------------------------------

function hashKey() {
  return process.env.SIGNUP_STATS_HASH_KEY || process.env.JWT_SECRET || "descall-signup-stats";
}

/** HMAC of (ip, ua, Istanbul day): groups one browser's retries, not reversible, rotates daily. */
function attemptKey(ip, ua, day) {
  return crypto.createHmac("sha256", hashKey()).update(`${ip || "-"}\n${ua || "-"}\n${day}`).digest("hex").slice(0, 32);
}

const recorded = new Map(); // userId -> last recorded Istanbul day (per process)
async function recordActiveDay(userId, now = new Date()) {
  if (!userId) return false;
  const day = istDay(now);
  if (recorded.get(userId) === day) return false;
  recorded.set(userId, day);
  if (recorded.size > 50000) recorded.clear();
  try {
    const { error } = await supabase.from("user_active_days").upsert({ user_id: userId, day }, { onConflict: "user_id,day", ignoreDuplicates: true });
    if (error) {
      recorded.delete(userId);
      if (!/does not exist|schema cache/i.test(String(error.message || ""))) console.warn("[signup-stats] active day write failed");
      return false;
    }
    return true;
  } catch {
    recorded.delete(userId);
    return false;
  }
}

function failureReason(status) {
  if (status === 429) return "rate_limited";
  if (status === 409) return "conflict";
  if (status >= 400 && status < 500) return "validation";
  return "error";
}

const DETAIL_RE = /^[a-z0-9_]{1,40}$/;

/**
 * Which rule stopped this sign-up (lib/signupRules.js codes, e.g. "password_short").
 * Stored next to the coarse reason in signup_attempts.reason_detail.
 */
function noteSignupFailure(res, detail) {
  if (!res || !DETAIL_RE.test(String(detail || ""))) return;
  res.locals = res.locals || {};
  res.locals.signupFailDetail = String(detail);
}

const isMissingColumn = (e) => /column|schema cache|does not exist|42703|PGRST204/i.test(`${e?.code || ""} ${e?.message || ""}`);

async function insertAttempt(row) {
  let r = await supabase.from("signup_attempts").insert(row);
  // flow (20261124x_adaptive_signup.sql) and reason_detail (20261111_signup_measurement.sql)
  // are newer than the table: drop the newest first and keep the row when they are not there.
  if (r?.error && "flow" in row && isMissingColumn(r.error)) {
    const { flow: _flow, ...rest } = row;
    row = rest;
    r = await supabase.from("signup_attempts").insert(row);
  }
  if (r?.error && "reason_detail" in row && isMissingColumn(r.error)) {
    const { reason_detail: _drop, ...rest } = row;
    r = await supabase.from("signup_attempts").insert(rest);
  }
  return r;
}

/** Express helper: call at the top of POST /auth/register; records the outcome when the response ends. */
const FLOWS = new Set(["card", "classic"]);

function trackSignupAttempt(req, res, { method = "email", countryFromHeaders, flow = null } = {}) {
  const day = istDay(new Date());
  const key = attemptKey(req.ip || "", String(req.headers?.["user-agent"] || "").slice(0, 300), day);
  let country = null;
  try {
    const c = countryFromHeaders ? countryFromHeaders(req.headers || {}) : "";
    country = /^[A-Z]{2}$/.test(c) ? c : null;
  } catch {
    country = null;
  }
  res.on("finish", () => {
    const ok = res.statusCode >= 200 && res.statusCode < 300;
    const row = { status: ok ? "completed" : "failed", reason: ok ? null : failureReason(res.statusCode), method, attempt_key: key, country };
    // Uyarlanan kart vs the older forms (apps that have not updated yet).
    if (FLOWS.has(flow)) row.flow = flow;
    const detail = res.locals?.signupFailDetail;
    if (!ok && detail && DETAIL_RE.test(detail)) row.reason_detail = detail;
    // Failures also reach the log (one line a minute), so they are visible while the
    // database that stores signup_attempts is down (lib/signupFailureLog.js).
    if (!ok) {
      failureLog.note({ flow: row.flow || "classic", reason: row.reason_detail || row.reason, platform: req.body?.clientPlatform || "web", stage: "server" });
    }
    writeAttempt(row);
  });
}

function writeAttempt(row) {
  Promise.resolve(insertAttempt(row))
    .then((r) => {
      if (r?.error && !/does not exist|schema cache/i.test(String(r.error.message || ""))) {
        console.warn("[signup-stats] attempt write failed");
        if (row.status === "failed") failureLog.noteDbWriteFailed();
      }
    })
    .catch(() => {
      if (row.status === "failed") failureLog.noteDbWriteFailed();
    });
}

/**
 * A sign-up the card stopped before POST /auth/register (POST /auth/register/blocked,
 * src/lib/adaptiveSignup/signupBlocked.js): stored like a server-side validation failure
 * (failed, validation, card, reason_detail = the rule) so Kayıt İstatistikleri shows why
 * people stop again. Returns false when the reason is not one of the closed codes.
 */
const BLOCKED_REASONS = new Set([
  "terms_missing",
  "birth_date_invalid",
  "under_age",
  "username_short",
  "username_long",
  "username_chars",
  "username_reserved",
  "username_taken",
  "password_short",
  "password_long",
  "password_breached",
  "email_missing",
  "email_invalid",
]);

function recordBlockedAttempt(req, { reason, platform, countryFromHeaders } = {}) {
  const code = String(reason || "").toLowerCase();
  if (!BLOCKED_REASONS.has(code)) return false;
  const day = istDay(new Date());
  const key = attemptKey(req.ip || "", String(req.headers?.["user-agent"] || "").slice(0, 300), day);
  let country = null;
  try {
    const c = countryFromHeaders ? countryFromHeaders(req.headers || {}) : "";
    country = /^[A-Z]{2}$/.test(c) ? c : null;
  } catch {
    country = null;
  }
  failureLog.note({ flow: "card", reason: code, platform, stage: "client" });
  writeAttempt({ status: "failed", reason: "validation", method: "email", attempt_key: key, country, flow: "card", reason_detail: code });
  return true;
}

/** Per-address cap for the blocked beacon (20 per 10 minutes; past it the beacon is ignored). */
const blockedHits = new Map();
const BLOCKED_WINDOW_MS = 10 * 60 * 1000;
const BLOCKED_MAX = 20;
function allowBlockedBeacon(ip, now = Date.now()) {
  const k = String(ip || "-");
  const cur = blockedHits.get(k);
  if (!cur || now - cur.at > BLOCKED_WINDOW_MS) {
    blockedHits.set(k, { at: now, n: 1 });
    if (blockedHits.size > 20000) blockedHits.clear();
    return true;
  }
  cur.n += 1;
  return cur.n <= BLOCKED_MAX;
}

async function pruneOldRows(now = new Date()) {
  const cutoffDay = addDays(istDay(now), -RETENTION_DAYS);
  const cutoffIso = new Date(now.getTime() - RETENTION_DAYS * DAY_MS).toISOString();
  try {
    await supabase.from("user_active_days").delete().lt("day", cutoffDay);
    await supabase.from("signup_attempts").delete().lt("created_at", cutoffIso);
  } catch {
    /* best effort */
  }
}

let pruneTimer = null;
function startRetention() {
  if (pruneTimer || process.env.NODE_ENV === "test") return;
  // Hybrid server: once per cluster, on the leader (lib/cluster/jobs.md).
  const run = require("./cluster").leaderOnly("signupStatsPrune", () => pruneOldRows(), { everyMs: DAY_MS });
  setTimeout(run, 60_000).unref?.();
  pruneTimer = setInterval(run, DAY_MS);
  pruneTimer.unref?.();
}

module.exports = {
  TZ,
  RETENTION_DAYS,
  istDay,
  addDays,
  dayLabel,
  resolveRange,
  computeSignupStats,
  failureBreakdown,
  adaptiveCardBreakdown,
  heardAboutBreakdown,
  inviteBreakdown,
  HEARD_ABOUT_KEYS,
  statsCsv,
  sourceSplitCsv,
  attemptKey,
  recordActiveDay,
  trackSignupAttempt,
  recordBlockedAttempt,
  allowBlockedBeacon,
  BLOCKED_REASONS,
  noteSignupFailure,
  failureReason,
  pruneOldRows,
  startRetention,
};
