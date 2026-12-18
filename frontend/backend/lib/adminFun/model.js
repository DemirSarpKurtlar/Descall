"use strict";

/**
 * Eğlence Köşesi (Yönetici Paneli › Genel Bakış, Dec 2026, analysis 14 idea list): every number
 * of the fun widgets as pure functions over rows the loader already read. No database, no
 * clock of its own (`now` is passed in), so the selftest pins every rule.
 *
 * Days and hours are Europe/Istanbul (Turkey has no DST since 2016), like Genel Bakış and the
 * DM streak rules. `user_activity_hours` rows carry the person's own local day / hour; almost
 * every account is in Turkey, so they are read as Istanbul time.
 */

const IST_OFFSET_MS = 3 * 3600000;
const DAY_MS = 86400000;
const HOUR_MS = 3600000;

const DEFAULT_GOAL = 50;
const MIN_GOAL = 1;
const MAX_GOAL = 100000;
const MILESTONES = Object.freeze([10, 25]);
const HEAT_WEEKS = 4;
const STREAK_TOP = 5;

/** ms of a DB timestamp; a value without a zone (timestamp without time zone) is UTC. */
function toMs(value) {
  if (value == null || value === "") return NaN;
  if (value instanceof Date) return value.getTime();
  if (typeof value === "number") return value;
  let s = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(s)) s = `${s.replace(" ", "T")}Z`;
  const t = Date.parse(s);
  return Number.isFinite(t) ? t : NaN;
}

function istDay(ms) {
  if (!Number.isFinite(ms)) return null;
  return new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 10);
}

function istHour(ms) {
  return new Date(ms + IST_OFFSET_MS).getUTCHours();
}

/** Start of an Istanbul calendar day (YYYY-MM-DD), in ms. */
function istDayStart(day) {
  return Date.parse(`${String(day).slice(0, 10)}T00:00:00Z`) - IST_OFFSET_MS;
}

function addDays(day, n) {
  const t = Date.parse(`${String(day).slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(t)) return null;
  return new Date(t + n * DAY_MS).toISOString().slice(0, 10);
}

/** 0 = Monday ... 6 = Sunday, for a YYYY-MM-DD day. */
function weekdayOf(day) {
  const t = Date.parse(`${String(day).slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(t)) return -1;
  return (new Date(t).getUTCDay() + 6) % 7;
}

function clampGoal(value) {
  const n = Math.floor(Number(value));
  if (!Number.isFinite(n)) return DEFAULT_GOAL;
  return Math.min(MAX_GOAL, Math.max(MIN_GOAL, n));
}

function signupMs(row) {
  const a = toMs(row?.signup_at);
  return Number.isFinite(a) ? a : toMs(row?.created_at);
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

/* ------------------------------------------------------------------ thermometer */

/**
 * Daily counts (Istanbul days) of every account, the all-time record day and the share of a
 * day's sign-ups that usually arrive by each hour (from the last `paceDays` full days).
 * `rows` = [{ created_at, signup_at }] of every user; heavy, so the loader caches this part.
 */
function signupHistory(rows, { now, paceDays = 14 } = {}) {
  const today = istDay(now);
  const perDay = new Map();
  const hourly = new Array(24).fill(0);
  const paceFrom = istDayStart(addDays(today, -paceDays));
  const todayStart = istDayStart(today);
  let total = 0;
  for (const row of rows || []) {
    const t = signupMs(row);
    if (!Number.isFinite(t)) continue;
    total += 1;
    const d = istDay(t);
    perDay.set(d, (perDay.get(d) || 0) + 1);
    if (t >= paceFrom && t < todayStart) hourly[istHour(t)] += 1;
  }
  let record = { count: 0, day: null };
  for (const [day, count] of perDay) {
    if (count > record.count || (count === record.count && record.day && day > record.day)) record = { count, day };
  }
  const paceTotal = hourly.reduce((a, b) => a + b, 0);
  // cumShare[h] = share of a day's sign-ups that came before hour h ends.
  const cumShare = [];
  let run = 0;
  for (let h = 0; h < 24; h += 1) {
    run += hourly[h];
    cumShare.push(paceTotal ? run / paceTotal : (h + 1) / 24);
  }
  return { total, record, cumShare, paceTotal, perDay };
}

/**
 * Users who existed `days` ago (Zaman makinesi) from the same rows: accounts made before
 * that instant (deleted ones are not in the table any more either way).
 */
function countBefore(rows, ms) {
  let n = 0;
  for (const row of rows || []) {
    const t = signupMs(row);
    if (Number.isFinite(t) && t < ms) n += 1;
  }
  return n;
}

/**
 * The thermometer. `recent` = [{ created_at, signup_at, signup_source_group, signup_country }]
 * since the start of yesterday (Istanbul); `history` = signupHistory() (may be null when the
 * slow part has not loaded yet: no record line, linear forecast).
 */
function thermometer({ recent, history, goal, now }) {
  const today = istDay(now);
  const todayStart = istDayStart(today);
  const yStart = istDayStart(addDays(today, -1));
  const sinceMidnight = now - todayStart;
  const todayTimes = [];
  let yesterdaySameTime = 0;
  let yesterdayTotal = 0;
  const sources = new Map();
  for (const row of recent || []) {
    const t = signupMs(row);
    if (!Number.isFinite(t) || t > now) continue;
    if (t >= todayStart) {
      todayTimes.push(t);
      const g = String(row.signup_source_group || "unknown");
      sources.set(g, (sources.get(g) || 0) + 1);
    } else if (t >= yStart) {
      yesterdayTotal += 1;
      if (t - yStart <= sinceMidnight) yesterdaySameTime += 1;
    }
  }
  todayTimes.sort((a, b) => a - b);
  const count = todayTimes.length;
  const g = clampGoal(goal);
  const steps = [...MILESTONES.filter((m) => m < g), g];
  const milestones = steps.map((n) => ({
    n,
    goal: n === g,
    at: count >= n ? new Date(todayTimes[n - 1]).toISOString() : null,
    left: Math.max(0, n - count),
  }));

  let record = history?.record?.day ? { ...history.record } : null;
  // Today already beats the stored record (the history copy may be a few minutes old).
  if (record && count > record.count) record = { count, day: today, today: true };
  else if (record) record.today = record.day === today;

  // End-of-day forecast: today's count over the usual share of a day done by now.
  const hour = istHour(now);
  const minuteShare = (now - todayStart - hour * HOUR_MS) / HOUR_MS;
  let forecast = null;
  const cum = history?.cumShare;
  let share;
  if (Array.isArray(cum) && cum.length === 24 && (history.paceTotal || 0) >= 20) {
    const before = hour > 0 ? cum[hour - 1] : 0;
    share = before + (cum[hour] - before) * minuteShare;
  } else {
    share = sinceMidnight / DAY_MS;
  }
  // Too early in the day to say anything honest (under 8 % of a usual day done).
  if (share >= 0.08) forecast = Math.max(count, Math.round(count / Math.min(1, share)));

  const topSources = [...sources.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 2)
    .map(([group, n]) => ({ group, n }));

  return {
    today: count,
    goal: g,
    yesterdaySameTime,
    yesterdayTotal,
    delta: count - yesterdaySameTime,
    milestones,
    record,
    forecast,
    topSources,
    reached: count >= g,
  };
}

/* ------------------------------------------------------------------ heatmap */

/**
 * 7 x 24 grid (Monday first) of the average number of different people active in that hour,
 * over the last HEAT_WEEKS full weeks before today. `rows` = [{ day, hour }] (one row per
 * person, day and hour already). Also: busiest / quietest cell and how the current hour of
 * today compares with its usual value so far.
 */
function heatmap(rows, { now, weeks = HEAT_WEEKS } = {}) {
  const today = istDay(now);
  const from = addDays(today, -7 * weeks);
  const sums = Array.from({ length: 7 }, () => new Array(24).fill(0));
  const nowDow = weekdayOf(today);
  const nowHour = istHour(now);
  let nowCount = 0;
  let seen = 0;
  for (const r of rows || []) {
    const day = String(r?.day || "").slice(0, 10);
    const hour = Number(r?.hour);
    if (!day || !(hour >= 0 && hour < 24)) continue;
    if (day === today) {
      if (hour === nowHour) nowCount += 1;
      continue;
    }
    if (day < from || day > today) continue;
    const dow = weekdayOf(day);
    if (dow < 0) continue;
    sums[dow][hour] += 1;
    seen += 1;
  }
  const grid = sums.map((row) => row.map((v) => round1(v / weeks)));
  let max = 0;
  let peak = null;
  let quiet = null;
  for (let d = 0; d < 7; d += 1) {
    for (let h = 0; h < 24; h += 1) {
      const v = grid[d][h];
      if (v > max) max = v;
      if (!peak || v > peak.avg) peak = { dow: d, hour: h, avg: v };
      if (!quiet || v < quiet.avg) quiet = { dow: d, hour: h, avg: v };
    }
  }
  const usual = grid[nowDow]?.[nowHour] || 0;
  // People who show up in an hour mostly show up early in it, so a pro-rated compare reads far
  // too high: the % is given once half of the hour has passed (until then: the count only).
  const passed = (now % HOUR_MS) / HOUR_MS;
  const pct = usual > 0 && passed >= 0.5 ? Math.round((nowCount / usual) * 100) : null;
  return {
    weeks,
    grid,
    max,
    rows: seen,
    peak: seen ? peak : null,
    quiet: seen ? quiet : null,
    now: { dow: nowDow, hour: nowHour, count: nowCount, usual, pct },
  };
}

/** Bucket 0..4 of a heatmap value (0 = empty, 4 = top 20 % of the max): the client colours. */
function heatLevel(value, max) {
  const v = Number(value) || 0;
  if (!(max > 0) || v <= 0) return 0;
  const x = v / max;
  if (x > 0.8) return 4;
  if (x > 0.55) return 3;
  if (x > 0.25) return 2;
  return 1;
}

/* ------------------------------------------------------------------ streak league */

function dayNum(day) {
  const t = Date.parse(`${String(day).slice(0, 10)}T00:00:00Z`);
  return Number.isFinite(t) ? Math.round(t / DAY_MS) : NaN;
}

/**
 * The league over `shared_streaks` rows (the loader reads rows whose last_day is today,
 * yesterday or the day before). Same rules as lib/dmStreaks/model.js viewFor: alive while the
 * last full day is today or yesterday; not done today = breaks at Istanbul midnight.
 */
function streakLeague(rows, { now, top = STREAK_TOP } = {}) {
  const today = istDay(now);
  const t = dayNum(today);
  const alive = [];
  let newToday = 0;
  let atRisk = 0;
  let brokenYesterday = 0;
  for (const r of rows || []) {
    const count = Number(r?.count) || 0;
    const last = r?.last_day ? dayNum(r.last_day) : NaN;
    if (count > 0 && Number.isFinite(last) && t - last <= 1) {
      const doneToday = last === t;
      const risk = !doneToday;
      if (risk) atRisk += 1;
      if (r.started_on && String(r.started_on).slice(0, 10) === today) newToday += 1;
      alive.push({ row: r, count, best: Math.max(Number(r.best) || 0, count), risk, doneToday });
    } else if (Number.isFinite(last) && t - last === 2 && (count > 0 || (Number(r?.broken_count) || 0) > 0)) {
      brokenYesterday += 1;
    }
  }
  alive.sort((a, b) => b.count - a.count || b.best - a.best || String(b.row.updated_at || "").localeCompare(String(a.row.updated_at || "")));
  const endsAt = istDayStart(addDays(today, 1));
  const leaders = alive.slice(0, top).map((x, i) => ({
    rank: i + 1,
    a: String(x.row.user_a),
    b: String(x.row.user_b),
    count: x.count,
    best: x.best,
    risk: x.risk,
    // "kendi rekorunda" when the chain is its best so far, else the pair's best.
    atBest: x.count >= x.best,
    endsInMs: x.risk ? Math.max(0, endsAt - now) : null,
  }));
  return { active: alive.length, newToday, atRisk, brokenYesterday, leaders, endsInMs: Math.max(0, endsAt - now) };
}

/** What the panel may show of one person of a pair. */
function pairPerson(user, id, { names }) {
  const label = String(user?.display_name || user?.username || "").trim();
  const initial = label ? Array.from(label)[0].toLocaleUpperCase("tr-TR") : "?";
  const out = { id: names ? String(id) : null, initial, hue: hueOf(id) };
  if (names && user) {
    out.name = label || null;
    out.username = user.username || null;
    out.avatarUrl = user.avatar_url || null;
  }
  return out;
}

/** Stable hue 0..359 of an id (avatar fallback colour without a name). */
function hueOf(id) {
  let h = 0;
  for (const ch of String(id || "")) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % 360;
}

/* ------------------------------------------------------------------ small cards */

/** DesCoin in / out of today from ledger rows [{ amount, reason }]. */
function coinFlow(rows) {
  let inflow = 0;
  let outflow = 0;
  const by = new Map();
  for (const r of rows || []) {
    const a = Number(r?.amount) || 0;
    if (a > 0) inflow += a;
    else outflow += -a;
    const k = String(r?.reason || "other");
    by.set(k, (by.get(k) || 0) + a);
  }
  const topIn = [...by.entries()].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1])[0] || null;
  return { in: inflow, out: outflow, net: inflow - outflow, rows: (rows || []).length, topReason: topIn ? topIn[0] : null };
}

/** New members of the last 24 h and how many of them have no friend yet. */
function welcomeRadar(recent, friendIds, { now }) {
  const since = now - DAY_MS;
  const hourAgo = now - HOUR_MS;
  const ids = [];
  let lastHour = 0;
  for (const row of recent || []) {
    const t = signupMs(row);
    if (!Number.isFinite(t) || t < since || t > now) continue;
    ids.push(String(row.id));
    if (t >= hourAgo) lastHour += 1;
  }
  const friends = friendIds instanceof Set ? friendIds : new Set(friendIds || []);
  const lonely = ids.filter((id) => !friends.has(id)).length;
  return { day: ids.length, lastHour, lonely, ids };
}

/** Today's sign-ups by country (top 3 + how many countries). */
function signupCountries(recent, { now }) {
  const start = istDayStart(istDay(now));
  const by = new Map();
  for (const row of recent || []) {
    const t = signupMs(row);
    if (!Number.isFinite(t) || t < start || t > now) continue;
    const cc = String(row.signup_country || "").trim().toUpperCase().slice(0, 2);
    if (!/^[A-Z]{2}$/.test(cc)) continue;
    by.set(cc, (by.get(cc) || 0) + 1);
  }
  const list = [...by.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return { countries: list.length, top: list.slice(0, 3).map(([cc, n]) => ({ cc, n })) };
}

module.exports = {
  DEFAULT_GOAL,
  MIN_GOAL,
  MAX_GOAL,
  MILESTONES,
  HEAT_WEEKS,
  STREAK_TOP,
  toMs,
  istDay,
  istHour,
  istDayStart,
  addDays,
  weekdayOf,
  clampGoal,
  signupHistory,
  countBefore,
  thermometer,
  heatmap,
  heatLevel,
  streakLeague,
  pairPerson,
  hueOf,
  coinFlow,
  welcomeRadar,
  signupCountries,
};
