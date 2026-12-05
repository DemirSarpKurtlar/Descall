"use strict";

/**
 * Yönetici Paneli › Analitik (GET /admin/analytics), Dec 2026 admin gap analysis item 7.
 *
 * Before: every open read the whole users table twice (the page itself and the source
 * breakdown) and paged through 30 days of analytics_visitor_days (~36 PostgREST pages in
 * production) plus every signup_started event row, with no cache.
 *
 * Now:
 * - users is read ONCE (one paged select carries the columns of the page and of the source
 *   breakdown; missing later columns fall back step by step).
 * - Visitor rows are summed in SQL by `admin_visitor_summary(p_since)`
 *   (supabase/migrations/20261206a_admin_analytics_summary.sql); before that migration the
 *   old paged read runs and is summed here into the same shape.
 * - signup_started is a head:true count, never rows.
 * - The whole result sits in a single-flight cache (5 min, stale-on-error 30 min), so many
 *   admins or tabs cost one build. Off under NODE_ENV=test like the other caches.
 */

const { createCachedLoader } = require("./dbLoad/cachedLoader");
const { selectPaged } = require("./selectPaged");
const { aggregateAttributionStats, isMissingColumnError } = require("./signupAttribution");
const { aggregateSourceBreakdown } = require("./signupSourceTaxonomy");
const {
  googleAdsMetrics,
  buildLifecycleFunnel,
  activeUserCounts,
  headlineSourceCounts,
  signupWindowCounts,
} = require("./userAnalytics");
const { withTimeout, istanbulDayKey } = require("./adminOverview");

const QUERY_MS = 15000;
const WINDOW_DAYS = 30;

const PAGE_COLS =
  "id, created_at, signup_at, last_seen, auth_method, first_touch_source, first_touch_medium, first_touch_campaign, first_touch_term, first_touch_gclid, signup_device, signup_country, first_app_opened_at, first_action_at, first_message_at";
// What the source breakdown reads on top of PAGE_COLS (lib/signupSourceTaxonomy).
const SOURCE_LEGACY_COLS = "first_touch_referrer, first_touch_landing_page, referred_by, signup_os";
const SOURCE_NEW_COLS = "signup_source_group, signup_source_sub, signup_source_detail, signup_platform";

/** Column sets tried in order; `breakdown` says whether the source breakdown can be built. */
const USER_SELECTS = Object.freeze([
  { cols: `${PAGE_COLS}, ${SOURCE_LEGACY_COLS}, ${SOURCE_NEW_COLS}`, breakdown: true },
  { cols: `${PAGE_COLS}, ${SOURCE_LEGACY_COLS}`, breakdown: true },
  { cols: PAGE_COLS, breakdown: false },
]);

const TIMEOUT = { data: null, error: { message: "timeout" } };

function sinceDay(now = new Date(), days = WINDOW_DAYS) {
  return new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

/** Visitor rows -> { total, ads, byDay, byCountry } (same rules as the SQL function). */
function summarizeVisitorRows(rows = []) {
  const out = { total: 0, ads: 0, byDay: {}, byCountry: {} };
  for (const v of rows || []) {
    if (!v) continue;
    out.total += 1;
    if (v.has_gclid || v.first_touch_source === "google_ads") out.ads += 1;
    const day = String(v.day || "").slice(0, 10);
    if (day) out.byDay[day] = (out.byDay[day] || 0) + 1;
    const country = v.country || "unknown";
    out.byCountry[country] = (out.byCountry[country] || 0) + 1;
  }
  return out;
}

function countMap(value) {
  const out = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [k, n] of Object.entries(value)) {
    const num = Number(n);
    if (k && Number.isFinite(num) && num > 0) out[String(k)] = Math.floor(num);
  }
  return out;
}

/** The RPC answer (jsonb, sometimes wrapped in an array) -> summary, or null when unusable. */
function normalizeVisitorSummary(data) {
  const raw = Array.isArray(data) ? data[0] : data;
  const body = raw && typeof raw === "object" && raw.admin_visitor_summary ? raw.admin_visitor_summary : raw;
  if (!body || typeof body !== "object") return null;
  const total = Number(body.total);
  if (!Number.isFinite(total) || total < 0) return null;
  const ads = Number(body.ads);
  return {
    total: Math.floor(total),
    ads: Number.isFinite(ads) && ads > 0 ? Math.floor(ads) : 0,
    byDay: countMap(body.byDay),
    byCountry: countMap(body.byCountry),
  };
}

/** SQL summary first; the old paged read when the function is missing or fails. */
async function loadVisitorSummary(db, since) {
  if (typeof db.rpc === "function") {
    try {
      const res = await withTimeout(db.rpc("admin_visitor_summary", { p_since: since }), QUERY_MS, TIMEOUT);
      if (!res?.error) {
        const summary = normalizeVisitorSummary(res?.data);
        if (summary) return { ...summary, via: "sql" };
      }
    } catch {
      /* fall back to the rows */
    }
  }
  const res = await withTimeout(
    selectPaged(() =>
      db
        .from("analytics_visitor_days")
        .select("visitor_key, day, first_touch_source, has_gclid, country", { count: "exact" })
        .gte("day", since)
        .order("day")
        .order("visitor_key")
    ),
    QUERY_MS,
    TIMEOUT
  );
  if (res?.error) return { ...summarizeVisitorRows([]), via: "none" };
  return { ...summarizeVisitorRows(res.data || []), via: "rows" };
}

/** signup_started events since the window start: a count, never the rows. */
async function countSignupStarted(db, since) {
  const res = await withTimeout(
    db.from("analytics_events").select("id", { count: "exact", head: true }).eq("event", "signup_started").gte("occurred_at", since),
    QUERY_MS,
    { count: 0, error: { message: "timeout" } }
  );
  return res?.error ? 0 : Number(res?.count) || 0;
}

/** One paged read of users; walks USER_SELECTS while a column is missing. */
async function loadUsers(db) {
  let last = null;
  for (const step of USER_SELECTS) {
    const res = await withTimeout(
      selectPaged(() => db.from("users").select(step.cols, { count: "exact" }).order("id")),
      QUERY_MS,
      TIMEOUT
    );
    if (!res?.error) return { rows: res.data || [], breakdown: step.breakdown };
    last = res.error;
    if (!isMissingColumnError(res.error)) break;
  }
  return { error: last };
}

/** Pure: the response body from the loaded parts. */
function buildAnalyticsBody({ users, visitors, signupStarted, breakdown, now = new Date() }) {
  const attr = aggregateAttributionStats(users);
  const windows = signupWindowCounts(users, now);
  // "Bugünkü kayıtlar" is the Istanbul day, like Genel Bakış (polish admin-b-08); the
  // daily table stays on UTC days to line up with analytics_visitor_days.
  const todayKey = istanbulDayKey(now);
  windows.signupsToday = users.filter((u) => istanbulDayKey(u.signup_at || u.created_at || 0) === todayKey).length;
  const active = activeUserCounts(users, now);
  const sources = headlineSourceCounts(attr.bySource);
  const ads = googleAdsMetrics({ adsSignups: attr.googleAdsSignups || 0, adsVisits: visitors.ads, adsCost: null });

  const byDevice = {};
  const byCountrySignups = {};
  for (const row of users) {
    const device = row.signup_device || "unknown";
    byDevice[device] = (byDevice[device] || 0) + 1;
    const country = row.signup_country || "unknown";
    byCountrySignups[country] = (byCountrySignups[country] || 0) + 1;
  }
  const byCountryVisitors = visitors.byCountry || {};
  const countries = [...new Set([...Object.keys(byCountrySignups), ...Object.keys(byCountryVisitors)])]
    .map((country) => {
      const signups = byCountrySignups[country] || 0;
      const visitorCount = byCountryVisitors[country] || 0;
      return { country, visitors: visitorCount, signups, conversionRate: visitorCount > 0 ? signups / visitorCount : null };
    })
    .sort((a, b) => b.signups - a.signups)
    .slice(0, 20);

  const daily = [];
  for (let i = WINDOW_DAYS - 1; i >= 0; i -= 1) {
    const d = new Date(now);
    d.setUTCDate(d.getUTCDate() - i);
    const key = d.toISOString().slice(0, 10);
    daily.push({ date: key, signups: attr.byDay[key] || 0, visitors: (visitors.byDay || {})[key] || 0 });
  }
  const appOpened = users.filter((u) => u.first_app_opened_at).length;

  return {
    totalSignups: attr.totalSignups,
    ...windows,
    ...active,
    firstTimeUsers: appOpened,
    bySource: sources,
    sourceBreakdown: breakdown,
    byAuthMethod: attr.byAuthMethod,
    byDevice,
    countries,
    campaigns: Object.entries(attr.byCampaign || {}).map(([campaign, signups]) => ({ campaign, clicks: null, signups, conversionRate: null })),
    googleAds: ads,
    funnel: buildLifecycleFunnel({
      visitors: visitors.total,
      signupStarted,
      signupCompleted: attr.totalSignups,
      appOpened,
      firstAction: users.filter((u) => u.first_action_at).length,
      firstMessage: users.filter((u) => u.first_message_at).length,
    }),
    daily,
    costAvailable: false,
  };
}

/** One build. Throws { code: "TIMEOUT" } on a users timeout so a cached copy can answer. */
async function buildAnalytics(db, { now = new Date() } = {}) {
  const since = sinceDay(now);
  const [usersRes, visitors, signupStarted] = await Promise.all([loadUsers(db), loadVisitorSummary(db, since), countSignupStarted(db, since)]);
  if (usersRes.error) {
    if (usersRes.error.message === "timeout") {
      const err = new Error("Analytics timed out. Please try again.");
      err.code = "TIMEOUT";
      throw err;
    }
    if (isMissingColumnError(usersRes.error)) return { unavailable: true, totalSignups: 0 };
    const err = new Error(usersRes.error.message || "Failed to load analytics.");
    err.code = "DB_ERROR";
    throw err;
  }
  const users = usersRes.rows;
  let breakdown = null;
  if (usersRes.breakdown) {
    try {
      breakdown = aggregateSourceBreakdown(users);
    } catch {
      breakdown = null;
    }
  }
  return {
    ...buildAnalyticsBody({ users, visitors, signupStarted, breakdown, now }),
    generatedAt: now.toISOString(),
    visitorSummary: visitors.via,
  };
}

const IS_TEST = process.env.NODE_ENV === "test";
const TTL_MS = IS_TEST ? 0 : 5 * 60 * 1000;
const STALE_MS = IS_TEST ? 0 : 30 * 60 * 1000;

let dbOverride = null;
const db = () => dbOverride || require("../db/supabase");

const cache = createCachedLoader({
  name: "adminAnalytics",
  ttlMs: TTL_MS,
  staleMs: STALE_MS,
  max: 2,
  load: () => buildAnalytics(db()),
  // A missing-column answer is not worth keeping for 5 minutes (a migration may land).
  cacheIf: (value) => Boolean(value) && !value.unavailable,
});

/** Cached analytics (single flight, 5 min, stale on error). */
function getAnalytics() {
  return cache.get("all");
}

function __setDbForTests(client) {
  dbOverride = client;
  cache.clear();
}

module.exports = {
  USER_SELECTS,
  WINDOW_DAYS,
  sinceDay,
  summarizeVisitorRows,
  normalizeVisitorSummary,
  loadVisitorSummary,
  countSignupStarted,
  loadUsers,
  buildAnalyticsBody,
  buildAnalytics,
  getAnalytics,
  invalidate: () => cache.clear(),
  stats: () => cache.stats(),
  __setDbForTests,
};
