"use strict";

/**
 * Automatic special badges: the rules. Each rule is one catalog badge whose description is a
 * condition the server can measure with data it already stores.
 *
 *   id         special_badges.id (the badge it gives)
 *   kind       date_window | account_age | first_event | counter | rank
 *   hooks      cheap event hooks that may give it at once (lib/autoBadges/index.js note*)
 *   online     the people connected while the window is open count too (per-node online sweep)
 *   everyMs    how often the leader sweeper re-runs the backfill while the rule is on
 *   qualifies  PURE: facts -> { ok, vars } (vars feed the popup reason)
 *   backfill   batched read of everyone who qualifies today: ctx -> [{ userId, facts }]
 *
 * qualifies() never touches the database; backfill() reads only through ctx (paged, capped, one
 * shared cache per run so the call tables are read once). Nothing here grants: the engine
 * (index.js) does that through special_badge_auto_grant, which also refuses a rule that is off,
 * a badge someone already holds and a badge that was taken back.
 */

const IST_OFFSET_MS = 3 * 3600_000; // Europe/Istanbul, no DST since 2016
const HOUR = 3600_000;
const DAY = 24 * HOUR;

// ---- pure time helpers (Europe/Istanbul) ------------------------------------------------------

function toMs(value) {
  if (value == null || value === "") return NaN;
  if (typeof value === "number") return value;
  if (value instanceof Date) return value.getTime();
  const s = String(value).trim();
  // "timestamp without time zone" columns come back without an offset; they are UTC.
  const iso = /[zZ]$|[+-]\d{2}:?\d{2}$/.test(s) ? s : `${s.replace(" ", "T")}Z`;
  return Date.parse(iso);
}

function istDay(ms) {
  const t = toMs(ms);
  if (!Number.isFinite(t)) return null;
  return new Date(t + IST_OFFSET_MS).toISOString().slice(0, 10);
}

function istHour(ms) {
  const t = toMs(ms);
  if (!Number.isFinite(t)) return null;
  return new Date(t + IST_OFFSET_MS).getUTCHours();
}

/** Istanbul wall clock "YYYY-MM-DDTHH:MM" -> epoch ms. */
function istMs(local) {
  return Date.parse(`${local}:00+03:00`);
}

/** Does [start, end] touch an Istanbul HH:00-HH:59 hour on any day? */
function overlapsIstHour(start, end, hour) {
  const a = toMs(start);
  let b = toMs(end);
  if (!Number.isFinite(a)) return false;
  if (!Number.isFinite(b) || b < a) b = a;
  if (b - a >= DAY) return true;
  // First HH:00 Istanbul at or before a, then step a day at a time.
  const local = a + IST_OFFSET_MS;
  const dayStart = local - (local % DAY);
  for (let from = dayStart + hour * HOUR - IST_OFFSET_MS - DAY; from <= b; from += DAY) {
    const to = from + HOUR;
    if (a < to && b >= from) return true;
  }
  return false;
}

// ---- windows ------------------------------------------------------------------------------------

const EKIM29 = { month: "10-29", firstYear: 2026 };
// "31 Aralık 2026 gecesi": New Year's Eve 20:00 to 04:00 on 1 January, Istanbul time.
const YILBASI26 = { from: istMs("2026-12-31T20:00"), to: istMs("2027-01-01T04:00"), year: 2027 };
const NIGHT_HOUR = 3;
const SAAT1000_SECONDS = 1000 * 3600;
const HERGUN_DAYS = 100;
const DOST_INVITES = 10;
const ILK100_RANK = 100;
// A single call row longer than this is a stuck row, not a real session: capped when summed.
const MAX_ROW_SECONDS = 12 * 3600;

const reason = (id, vars = {}) => ({ key: `badges.auto.${id}`, vars });

function ekim29Day(day) {
  const d = String(day || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d.slice(5) !== EKIM29.month) return null;
  const year = Number(d.slice(0, 4));
  return year >= EKIM29.firstYear ? year : null;
}

function ekim29Days(now) {
  const today = istDay(now);
  const out = [];
  for (let y = EKIM29.firstYear; y <= Number(today.slice(0, 4)); y += 1) {
    const day = `${y}-${EKIM29.month}`;
    if (day <= today) out.push(day); // days that have started (Istanbul)
  }
  return out;
}

// ---- shared reads (ctx.memo keeps one copy per run) ---------------------------------------------

/** Completed DM calls with a duration: [{ a, b, start, end, seconds }]. */
function dmCalls(ctx) {
  return ctx.memo("dmCalls", async () => {
    const rows = await ctx.pageAll(() => ctx.db().from("dm_calls")
      .select("id, caller_id, callee_id, started_at, ended_at, duration_seconds")
      .eq("status", "completed").gt("duration_seconds", 0).order("id", { ascending: true }));
    return rows.map((r) => {
      const seconds = Math.min(MAX_ROW_SECONDS, Math.max(0, Number(r.duration_seconds) || 0));
      const start = toMs(r.started_at);
      const end = Number.isFinite(toMs(r.ended_at)) ? toMs(r.ended_at) : start + seconds * 1000;
      return { a: r.caller_id, b: r.callee_id, start, end, seconds };
    });
  });
}

/** Group call seats of calls that had 2+ people: [{ userId, start, end, seconds }]. */
function groupSeats(ctx) {
  return ctx.memo("groupSeats", async () => {
    const calls = await ctx.pageAll(() => ctx.db().from("group_calls")
      .select("id").gte("participant_count", 2).order("id", { ascending: true }));
    const ids = calls.map((c) => c.id);
    const out = [];
    for (let i = 0; i < ids.length; i += 150) {
      const chunk = ids.slice(i, i + 150);
      const rows = await ctx.pageAll(() => ctx.db().from("group_call_participants")
        .select("call_id, user_id, joined_at, left_at").in("call_id", chunk).order("call_id", { ascending: true }));
      for (const r of rows) {
        const start = toMs(r.joined_at);
        const endRaw = toMs(r.left_at);
        const end = Number.isFinite(endRaw) ? endRaw : NaN;
        const seconds = Number.isFinite(start) && Number.isFinite(end) && end > start
          ? Math.min(MAX_ROW_SECONDS, Math.round((end - start) / 1000)) : 0;
        out.push({ userId: r.user_id, start, end: Number.isFinite(end) ? end : start, seconds });
      }
    }
    return out;
  });
}

/** Server voice channel sessions: [{ userId, start, end, seconds }] (empty where not recorded). */
function serverVoice(ctx) {
  return ctx.memo("serverVoice", async () => {
    const rows = await ctx.pageAll(() => ctx.db().from("server_voice_sessions")
      .select("id, user_id, joined_at, left_at, duration_seconds").order("id", { ascending: true }));
    return rows.map((r) => {
      const start = toMs(r.joined_at);
      const end = toMs(r.left_at);
      const seconds = Math.min(MAX_ROW_SECONDS, Math.max(0, Number(r.duration_seconds)
        || (Number.isFinite(start) && Number.isFinite(end) && end > start ? Math.round((end - start) / 1000) : 0)));
      return { userId: r.user_id, start, end: Number.isFinite(end) ? end : start, seconds };
    });
  });
}

function addTo(map, key, n) {
  if (!key) return;
  map.set(key, (map.get(key) || 0) + n);
}

// ---- metric rules (Dec 2026, 30 more badges) ------------------------------------------------------

const MIN = 60_000;
const OWL_HOUR = 3;
const OWL_MINUTE = 33;
const MORNING_HOUR = 6;

/** Istanbul wall clock hour and minute of a moment. */
function istMinute(ms) {
  const t = toMs(ms);
  if (!Number.isFinite(t)) return null;
  const d = new Date(t + IST_OFFSET_MS);
  return { hour: d.getUTCHours(), minute: d.getUTCMinutes() };
}
function isIstMinute(ms, hour, minute) {
  const m = istMinute(ms);
  return Boolean(m && m.hour === hour && m.minute === minute);
}

/**
 * [id, metric, need, vars, opts]. `need` is in the metric's own unit (seconds for the voice /
 * screen times); `unit` turns it into what the vault shows (hours). vars feed the popup reason.
 */
const METRIC_RULES = Object.freeze([
  ["cenedusuk", "messages", 1000, { count: 1000 }],
  ["klavyecanavari", "messages", 10000, { count: 10000 }],
  ["seslinotcu", "voice_notes", 25, { count: 25 }],
  ["durtmeustasi", "pokes", 50, { count: 50 }],
  ["emojiyagmuru", "reactions", 500, { count: 500 }],
  ["kamuoyu", "polls", 5, { count: 5 }],
  ["mikrofonisindi", "voice_seconds", 10 * 3600, { hours: 10 }, { unit: 3600 }],
  ["maratoncu", "longest_call", 5 * 3600, { hours: 5 }, { unit: 3600 }],
  ["ekranyildizi", "screen_seconds", 10 * 3600, { hours: 10 }, { unit: 3600 }],
  ["kalabalikmasa", "big_call", 1, { count: 5 }, { yesNo: true }],
  ["sabahkusu", "voice_morning", 1, {}, { yesNo: true, hooks: ["voice"], everyMs: 1 * HOUR }],
  ["sosyalkelebek", "friends", 25, { count: 25 }],
  ["mahallemuhtari", "friends", 100, { count: 100 }],
  ["cetelideri", "groups_created", 3, { count: 3 }],
  ["kalesahibi", "own_server_members", 25, { count: 25 }],
  ["gezgin", "servers_joined", 10, { count: 10 }],
  ["kivilcim", "best_streak", 7, { days: 7 }],
  ["kapiacan", "paid_invites", 3, { count: 3 }],
  ["stilikonu", "equipped_items", 5, { count: 5 }],
  ["koleksiyoncu", "owned_items", 25, { count: 25 }],
  ["hediyepaketi", "gifts_sent", 3, { count: 3 }],
  ["kasadolu", "descoin_earned", 10000, { count: 10000 }],
  ["populer", "profile_viewers", 100, { count: 100 }],
  ["hikayeci", "stories", 10, { count: 10 }],
  ["gundem", "story_reach", 50, { count: 50 }],
  ["mudavim", "active_days", 30, { count: 30 }],
  ["gorevavcisi", "daily_tasks", 50, { count: 50 }],
  ["kalkan", "secured", 1, {}, { yesNo: true, everyMs: 1 * HOUR }],
]);

/** Everyone whose metric reaches `need`: [{ userId, facts: { value } }] (one SQL aggregate, memoised per run). */
async function metricRows(ctx, metric, need) {
  const rows = await ctx.memo(`metric:${metric}:${need}`, async () => {
    const { data, error } = await ctx.db().rpc("auto_badge_metric", { p_metric: metric, p_min: need, p_user_id: null });
    if (error) throw error;
    return Array.isArray(data) ? data : [];
  });
  return rows.map((r) => ({ userId: String(r.user_id), facts: { value: Number(r.value) || 0 } }));
}

function metricRule([id, metric, need, vars, opts = {}]) {
  return {
    id,
    kind: "counter",
    metric,
    need,
    unit: opts.unit || 1,
    yesNo: Boolean(opts.yesNo),
    hooks: opts.hooks || [],
    everyMs: opts.everyMs ?? 30 * MIN,
    /** facts: { value } in the metric's unit, or { voiceAt } for a live voice beat (sabahkusu). */
    qualifies(facts = {}) {
      if (metric === "voice_morning" && facts.voiceAt != null) {
        return istHour(facts.voiceAt) === MORNING_HOUR ? { ok: true, vars: { ...vars } } : { ok: false };
      }
      return Number(facts.value) >= need ? { ok: true, vars: { ...vars } } : { ok: false };
    },
    async backfill(ctx) {
      return metricRows(ctx, metric, need);
    },
  };
}

/** Vault progress for one rule from auto_badge_progress values: { have, need } in display units, or null. */
function progressOf(rule, values) {
  if (!rule || rule.hidden || !rule.metric || rule.yesNo) return null;
  const raw = Number(values?.[rule.metric]);
  const unit = rule.unit || 1;
  const need = Math.round(rule.need / unit);
  const have = Math.min(need, Math.max(0, Math.floor((Number.isFinite(raw) ? raw : 0) / unit)));
  return { have, need };
}

// ---- the rules ----------------------------------------------------------------------------------

const RULES = Object.freeze([
  {
    id: "ekim29",
    kind: "date_window",
    hooks: ["active"],
    online: true,
    everyMs: 6 * HOUR,
    /** facts: { activeDay: "YYYY-MM-DD" } (Istanbul day the person was active / online). */
    qualifies(facts = {}) {
      const year = ekim29Day(facts.activeDay);
      return year ? { ok: true, vars: { year } } : { ok: false };
    },
    windowOpen(now) {
      return Boolean(ekim29Day(istDay(now)));
    },
    onlineFacts(now) {
      return { activeDay: istDay(now) };
    },
    async backfill(ctx) {
      const days = ekim29Days(ctx.now);
      const rows = await ctx.pageAll(() => ctx.db().from("user_active_days")
        .select("user_id, day").in("day", days).order("day", { ascending: true }).order("user_id", { ascending: true }));
      const first = new Map();
      for (const r of rows) if (!first.has(r.user_id) || String(r.day) < first.get(r.user_id)) first.set(r.user_id, String(r.day));
      return [...first].map(([userId, activeDay]) => ({ userId, facts: { activeDay } }));
    },
  },
  {
    id: "yilbasi26",
    kind: "date_window",
    hooks: ["active"],
    online: true,
    everyMs: 0, // no stored record says who was online at night: hooks + the online sweep only
    /** facts: { at: epoch ms the person was seen } */
    qualifies(facts = {}) {
      const at = toMs(facts.at);
      return Number.isFinite(at) && at >= YILBASI26.from && at < YILBASI26.to
        ? { ok: true, vars: { year: YILBASI26.year } } : { ok: false };
    },
    windowOpen(now) {
      return now >= YILBASI26.from && now < YILBASI26.to;
    },
    onlineFacts(now) {
      return { at: now };
    },
    async backfill() {
      return [];
    },
  },
  {
    id: "yil1",
    kind: "account_age",
    hooks: [],
    everyMs: 6 * HOUR,
    /** facts: { createdAt, now } */
    qualifies(facts = {}) {
      const created = toMs(facts.createdAt);
      const now = toMs(facts.now);
      if (!Number.isFinite(created) || !Number.isFinite(now)) return { ok: false };
      const anniversary = new Date(created);
      anniversary.setUTCFullYear(anniversary.getUTCFullYear() + 1);
      return now >= anniversary.getTime() ? { ok: true, vars: { years: 1 } } : { ok: false };
    },
    async backfill(ctx) {
      const cutoff = new Date(ctx.now - 365 * DAY).toISOString();
      const rows = await ctx.pageAll(() => ctx.db().from("users")
        .select("id, created_at").is("deleted_at", null).lte("created_at", cutoff).order("id", { ascending: true }));
      return rows.map((r) => ({ userId: r.id, facts: { createdAt: r.created_at, now: ctx.now } }));
    },
  },
  {
    id: "ilkarama",
    kind: "first_event",
    hooks: ["call"],
    everyMs: 6 * HOUR,
    /** facts: { calls: number of answered voice calls (DM answered, or a group call with 2+ people) } */
    qualifies(facts = {}) {
      return Number(facts.calls) >= 1 ? { ok: true, vars: {} } : { ok: false };
    },
    async backfill(ctx) {
      const count = new Map();
      for (const c of await dmCalls(ctx)) {
        addTo(count, c.a, 1);
        addTo(count, c.b, 1);
      }
      for (const s of await groupSeats(ctx)) addTo(count, s.userId, 1);
      return [...count].map(([userId, calls]) => ({ userId, facts: { calls } }));
    },
  },
  {
    id: "hergun",
    kind: "counter",
    hooks: ["daily"],
    everyMs: 6 * HOUR,
    /** facts: { dailyStreak: users.descoin_streak (days in a row with the daily reward claimed) } */
    qualifies(facts = {}) {
      return Number(facts.dailyStreak) >= HERGUN_DAYS ? { ok: true, vars: { days: HERGUN_DAYS } } : { ok: false };
    },
    async backfill(ctx) {
      const rows = await ctx.pageAll(() => ctx.db().from("users")
        .select("id, descoin_streak").is("deleted_at", null).gte("descoin_streak", HERGUN_DAYS).order("id", { ascending: true }));
      return rows.map((r) => ({ userId: r.id, facts: { dailyStreak: Number(r.descoin_streak) || 0 } }));
    },
  },
  {
    id: "dost",
    kind: "counter",
    hooks: [],
    everyMs: 1 * HOUR,
    /** facts: { paidInvites: invitees who joined through the person's link and passed the reward checks } */
    qualifies(facts = {}) {
      return Number(facts.paidInvites) >= DOST_INVITES ? { ok: true, vars: { count: DOST_INVITES } } : { ok: false };
    },
    async backfill(ctx) {
      const rows = await ctx.pageAll(() => ctx.db().from("referral_rewards")
        .select("id, inviter_id").eq("status", "paid").is("revoked_at", null).order("id", { ascending: true }));
      const count = new Map();
      for (const r of rows) addTo(count, r.inviter_id, 1);
      return [...count].map(([userId, paidInvites]) => ({ userId, facts: { paidInvites } }));
    },
  },
  {
    id: "ilk100",
    kind: "rank",
    hooks: [],
    everyMs: 6 * HOUR,
    /** facts: { signupRank: 1-based place by sign-up time among every account ever created } */
    qualifies(facts = {}) {
      const rank = Number(facts.signupRank);
      return rank >= 1 && rank <= ILK100_RANK ? { ok: true, vars: { rank } } : { ok: false };
    },
    async backfill(ctx) {
      // Deleted accounts keep their place (they were among the first 100), they just get nothing.
      const { data, error } = await ctx.db().from("users")
        .select("id, created_at").order("created_at", { ascending: true }).order("id", { ascending: true }).limit(ILK100_RANK);
      if (error) throw error;
      return (data || []).map((r, i) => ({ userId: r.id, facts: { signupRank: i + 1 } }));
    },
  },
  {
    id: "saat1000",
    kind: "counter",
    hooks: [],
    everyMs: 24 * HOUR,
    /** facts: { voiceSeconds: DM calls + group calls + server voice, summed } */
    qualifies(facts = {}) {
      return Number(facts.voiceSeconds) >= SAAT1000_SECONDS ? { ok: true, vars: { hours: 1000 } } : { ok: false };
    },
    async backfill(ctx) {
      const secs = new Map();
      for (const c of await dmCalls(ctx)) {
        addTo(secs, c.a, c.seconds);
        addTo(secs, c.b, c.seconds);
      }
      for (const s of await groupSeats(ctx)) addTo(secs, s.userId, s.seconds);
      for (const s of await serverVoice(ctx)) addTo(secs, s.userId, s.seconds);
      return [...secs].map(([userId, voiceSeconds]) => ({ userId, facts: { voiceSeconds } }));
    },
  },
  {
    id: "gece",
    kind: "first_event",
    hooks: ["voice"],
    everyMs: 24 * HOUR,
    /** facts: { voiceAt: ms } (a live voice moment) or { voiceFrom, voiceTo } (a stored session). */
    qualifies(facts = {}) {
      if (facts.voiceAt != null) return istHour(facts.voiceAt) === NIGHT_HOUR ? { ok: true, vars: {} } : { ok: false };
      return overlapsIstHour(facts.voiceFrom, facts.voiceTo, NIGHT_HOUR) ? { ok: true, vars: {} } : { ok: false };
    },
    async backfill(ctx) {
      const hit = new Map();
      const see = (userId, start, end) => {
        if (userId && !hit.has(userId) && overlapsIstHour(start, end, NIGHT_HOUR)) hit.set(userId, { voiceFrom: start, voiceTo: end });
      };
      for (const c of await dmCalls(ctx)) {
        see(c.a, c.start, c.end);
        see(c.b, c.start, c.end);
      }
      for (const s of await groupSeats(ctx)) see(s.userId, s.start, s.end);
      for (const s of await serverVoice(ctx)) see(s.userId, s.start, s.end);
      return [...hit].map(([userId, facts]) => ({ userId, facts }));
    },
  },
  // ---- 30 more (owner pick 18 Dec 2026, descall-report/rozetler/) -----------------------------------
  // Counters read one aggregate per run through the SQL function auto_badge_metric(metric, min)
  // (supabase/migrations/20261218r_more_badges.sql); progress for the badge vault comes from
  // auto_badge_progress(user). Hidden ones (gecekusu, gizligecit) show "???" until earned.
  ...METRIC_RULES.map(metricRule),
  {
    id: "gecekusu",
    kind: "first_event",
    hidden: true,
    hooks: ["voice"],
    everyMs: 1 * HOUR,
    metric: "voice_0333",
    /** facts: { voiceAt: ms } (a live voice beat) or { value: stored sessions touching 03:33 Istanbul }. */
    qualifies(facts = {}) {
      if (facts.voiceAt != null) return isIstMinute(facts.voiceAt, OWL_HOUR, OWL_MINUTE) ? { ok: true, vars: {} } : { ok: false };
      return Number(facts.value) >= 1 ? { ok: true, vars: {} } : { ok: false };
    },
    async backfill(ctx) {
      return metricRows(ctx, "voice_0333", 1);
    },
  },
  {
    id: "gizligecit",
    kind: "first_event",
    hidden: true,
    hooks: ["secret"],
    everyMs: 0, // nothing is stored: only the in-app secret (POST /api/special-badges/me/secret)
    /** facts: { found: true } after the Konami code (desktop) or 7 taps on the Descall logo (phone). */
    qualifies(facts = {}) {
      return facts.found === true ? { ok: true, vars: {} } : { ok: false };
    },
    async backfill() {
      return [];
    },
  },
]);

/**
 * Catalog badges with an "automatic-sounding" description that are NOT automated, and why.
 * Shown to admins next to the rules; kept here so the list and the code never drift.
 */
const SKIPPED = Object.freeze({
  og: "no_data_2025", // "2025'te katılan ilk kullanıcılar": the first account was created in April 2026.
  sessiz: "no_data_listening", // nothing records who spoke and who only listened.
  sezon1: "no_window", // no season start / end date exists anywhere.
  beta: "no_data_beta", // no record of who joined the open beta.
  ilkselam: "already_auto", // given by lib/onboarding/firstHello.js after the first real message.
  seri100: "already_auto", // DM streak milestones (lib/dmStreaks).
  seri500: "already_auto",
  seri1000: "already_auto",
});

const BY_ID = new Map(RULES.map((r) => [r.id, r]));

function ruleById(id) {
  return BY_ID.get(String(id || "")) || null;
}

/** Reason for the popup: { key: "badges.auto.<id>", vars }. null when the facts do not qualify. */
function reasonFor(id, facts) {
  const rule = ruleById(id);
  if (!rule) return null;
  const res = rule.qualifies(facts);
  return res.ok ? reason(id, res.vars || {}) : null;
}

/** Rules that stay "???" in the vault until earned. */
const HIDDEN = Object.freeze(RULES.filter((r) => r.hidden).map((r) => r.id));

module.exports = {
  RULES,
  HIDDEN,
  METRIC_RULES,
  progressOf,
  istMinute,
  isIstMinute,
  OWL_HOUR,
  OWL_MINUTE,
  MORNING_HOUR,
  SKIPPED,
  ruleById,
  reasonFor,
  // pure helpers (selftest)
  toMs,
  istDay,
  istHour,
  overlapsIstHour,
  ekim29Day,
  ekim29Days,
  YILBASI26,
  NIGHT_HOUR,
  SAAT1000_SECONDS,
  HERGUN_DAYS,
  DOST_INVITES,
  ILK100_RANK,
  MAX_ROW_SECONDS,
};
