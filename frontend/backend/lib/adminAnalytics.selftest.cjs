"use strict";

// node backend/lib/adminAnalytics.selftest.cjs
// Analitik (Dec 2026 gap analysis item 7): one users read, visitor totals from SQL (or the
// paged fallback before the migration), signup_started as a count, a 5-minute single-flight
// cache with stale-on-error, and the same body as before for the panel.
delete process.env.NODE_ENV; // caches on, as in production

const assert = require("assert");
const { createFakeSupabase } = require("../test/fakeSupabase.cjs");
const A = require("./adminAnalytics");
const { banAuditMeta, timeoutAuditMeta } = require("./moderationAuditMeta");

let n = 0;
const ok = async (name, fn) => {
  await fn();
  n += 1;
  console.log(`ok ${n} - ${name}`);
};

const NOW = new Date("2026-12-05T12:00:00.000Z");
const day = (offset) => new Date(NOW.getTime() - offset * 86400000).toISOString().slice(0, 10);

function makeDb({ rpc = null, missingColumns = null } = {}) {
  const fake = createFakeSupabase(
    {
      users: [
        { id: "u1", created_at: `${day(0)}T09:00:00.000Z`, signup_at: null, auth_method: "google", first_touch_source: "google_ads", first_touch_gclid: "1", signup_device: "desktop", signup_country: "TR", first_app_opened_at: "x", first_action_at: "x", first_message_at: null, signup_source_group: "paid" },
        { id: "u2", created_at: `${day(2)}T09:00:00.000Z`, auth_method: "password", first_touch_source: "direct", signup_device: "mobile", signup_country: "DE", first_app_opened_at: "x" },
        { id: "u3", created_at: `${day(40)}T09:00:00.000Z`, auth_method: "apple", signup_device: "mobile", signup_country: null },
      ],
      analytics_visitor_days: [
        { visitor_key: "a", day: day(0), first_touch_source: "google_ads", has_gclid: false, country: "TR" },
        { visitor_key: "b", day: day(0), first_touch_source: null, has_gclid: true, country: "TR" },
        { visitor_key: "c", day: day(1), first_touch_source: "direct", has_gclid: false, country: "DE" },
        { visitor_key: "d", day: day(45), first_touch_source: "direct", has_gclid: false, country: "US" },
      ],
      analytics_events: [
        { id: 1, event: "signup_started", visitor_key: "a", occurred_at: `${day(0)}T08:00:00.000Z` },
        { id: 2, event: "signup_started", visitor_key: "c", occurred_at: `${day(1)}T08:00:00.000Z` },
        { id: 3, event: "page_view", visitor_key: "c", occurred_at: `${day(1)}T08:00:00.000Z` },
        { id: 4, event: "signup_started", visitor_key: "z", occurred_at: `${day(50)}T08:00:00.000Z` },
      ],
    },
    missingColumns ? { missingColumns } : {}
  );
  const calls = {};
  const db = {
    _tables: fake._tables,
    calls,
    from(name) {
      calls[name] = (calls[name] || 0) + 1;
      return fake.from(name);
    },
  };
  if (rpc) {
    db.rpc = async (fn, args) => {
      calls[`rpc:${fn}`] = (calls[`rpc:${fn}`] || 0) + 1;
      return rpc(fn, args);
    };
  }
  return db;
}

(async () => {
  await ok("summarizeVisitorRows and normalizeVisitorSummary agree on shape", () => {
    const s = A.summarizeVisitorRows([
      { day: "2026-12-01", has_gclid: true, country: "TR" },
      { day: "2026-12-01", first_touch_source: "google_ads", country: "" },
      { day: "2026-12-02T00:00:00Z", country: null },
      null,
    ]);
    assert.deepStrictEqual(s, { total: 3, ads: 2, byDay: { "2026-12-01": 2, "2026-12-02": 1 }, byCountry: { TR: 1, unknown: 2 } });
    assert.deepStrictEqual(A.normalizeVisitorSummary(s), s);
    assert.deepStrictEqual(A.normalizeVisitorSummary([{ admin_visitor_summary: s }]), s, "array + function-name wrapper");
    assert.strictEqual(A.normalizeVisitorSummary(null), null);
    assert.strictEqual(A.normalizeVisitorSummary({ total: "x" }), null);
    assert.deepStrictEqual(A.normalizeVisitorSummary({ total: 2, ads: -1, byDay: { a: 2, b: "x", c: 0 }, byCountry: [] }), { total: 2, ads: 0, byDay: { a: 2 }, byCountry: {} });
  });

  await ok("one users read, visitors from the paged fallback, signup_started as a count", async () => {
    const db = makeDb();
    const body = await A.buildAnalytics(db, { now: NOW });
    assert.strictEqual(db.calls.users, 1, "users read once (the source breakdown reuses the rows)");
    assert.strictEqual(db.calls.analytics_visitor_days, 1, "visitor rows paged once without the SQL function");
    assert.strictEqual(db.calls.analytics_events, 1);
    assert.strictEqual(body.visitorSummary, "rows");
    assert.strictEqual(body.totalSignups, 3);
    const funnel = Object.fromEntries(body.funnel.map((f) => [f.key, f.count]));
    assert.deepStrictEqual(funnel, { visitors: 3, signup_started: 2, signup_completed: 3, app_opened: 2, first_action: 1, first_message: 0 }, "funnel");
    assert.ok(body.sourceBreakdown && typeof body.sourceBreakdown === "object", "breakdown built from the same rows");
    const today = body.daily[body.daily.length - 1];
    assert.strictEqual(body.daily.length, A.WINDOW_DAYS);
    assert.strictEqual(today.date, day(0));
    assert.strictEqual(today.visitors, 2, "visitors per UTC day");
    assert.strictEqual(body.daily.find((d) => d.date === day(1)).visitors, 1);
    const tr = body.countries.find((c) => c.country === "TR");
    assert.deepStrictEqual([tr.visitors, tr.signups], [2, 1], "country visitors from the summary");
    assert.ok(!body.countries.some((c) => c.country === "US"), "rows before the window are not counted");
    assert.strictEqual(body.googleAds.clicks, 2, "ads visits = gclid or google_ads in the window");
    assert.ok(body.generatedAt);
  });

  await ok("the SQL summary replaces the paged visitor read", async () => {
    const summary = { total: 7, ads: 3, byDay: { [day(0)]: 5 }, byCountry: { TR: 7 } };
    const db = makeDb({ rpc: async (fn, args) => {
      assert.strictEqual(fn, "admin_visitor_summary");
      assert.strictEqual(args.p_since, A.sinceDay(NOW));
      return { data: summary, error: null };
    } });
    const body = await A.buildAnalytics(db, { now: NOW });
    assert.strictEqual(db.calls["rpc:admin_visitor_summary"], 1);
    assert.ok(!db.calls.analytics_visitor_days, "no visitor rows read");
    assert.strictEqual(body.visitorSummary, "sql");
    assert.strictEqual(body.daily[body.daily.length - 1].visitors, 5);
    assert.strictEqual(body.countries.find((c) => c.country === "TR").visitors, 7);

    const missing = makeDb({ rpc: async () => ({ data: null, error: { code: "PGRST202", message: "Could not find the function" } }) });
    const b2 = await A.buildAnalytics(missing, { now: NOW });
    assert.strictEqual(b2.visitorSummary, "rows", "function not applied yet: paged fallback");
    assert.strictEqual(missing.calls.analytics_visitor_days, 1);
  });

  await ok("missing later columns fall back step by step; no breakdown without its columns", async () => {
    const newCols = makeDb({ missingColumns: { users: ["signup_source_group"] } });
    const b1 = await A.buildAnalytics(newCols, { now: NOW });
    assert.strictEqual(newCols.calls.users, 2, "second column set");
    assert.ok(b1.sourceBreakdown, "legacy columns still give a breakdown");
    const legacy = makeDb({ missingColumns: { users: ["signup_source_group", "signup_os"] } });
    const b2 = await A.buildAnalytics(legacy, { now: NOW });
    assert.strictEqual(legacy.calls.users, 3);
    assert.strictEqual(b2.sourceBreakdown, null);
    assert.strictEqual(b2.totalSignups, 3);
    const gone = makeDb({ missingColumns: { users: ["first_app_opened_at"] } });
    assert.deepStrictEqual(await A.buildAnalytics(gone, { now: NOW }), { unavailable: true, totalSignups: 0 });
  });

  await ok("cache: single flight, 5-minute reuse, invalidate forces a rebuild", async () => {
    const db = makeDb();
    A.__setDbForTests(db);
    const [a, b, c] = await Promise.all([A.getAnalytics(), A.getAnalytics(), A.getAnalytics()]);
    assert.strictEqual(db.calls.users, 1, "three panels, one build");
    assert.ok(a === b && b === c);
    await A.getAnalytics();
    assert.strictEqual(db.calls.users, 1, "reused within the TTL");
    A.invalidate();
    db.from = () => {
      throw new Error("db down");
    };
    let threw = false;
    try {
      await A.getAnalytics();
    } catch {
      threw = true;
    }
    assert.ok(threw, "after an invalidate there is no stale copy to serve");
    const db2 = makeDb();
    A.__setDbForTests(db2);
    const fresh = await A.getAnalytics();
    assert.strictEqual(fresh.totalSignups, 3);
    assert.ok(A.stats().loads >= 2);
  });

  await ok("report sanctions write the same audit fields as direct ones", () => {
    const result = { category: "spam", reason: "Spam", message: "m", expiresAt: "2027", sessionsRevoked: 2, emailed: true, accessBan: { added: 1 } };
    const direct = banAuditMeta(result, { auditLink: "audit:abc" });
    const fromReport = banAuditMeta(result, { report: { id: "r-1", reason: "harassment" } });
    assert.deepStrictEqual(direct, { category: "spam", reason: "Spam", message: "m", expiresAt: "2027", sessionsRevoked: 2, emailed: true, accessBan: 1, linkedTo: "audit:abc" });
    assert.deepStrictEqual(fromReport, { category: "spam", reason: "Spam", message: "m", expiresAt: "2027", sessionsRevoked: 2, emailed: true, accessBan: 1, fromReport: "r-1", reportCategory: "harassment" });
    assert.ok(!("linkedTo" in banAuditMeta(result, { auditLink: "bad link with spaces" })));
    const t = timeoutAuditMeta({ category: "spam", reason: "Spam", message: null, until: "x" }, { report: { id: "r-2" } });
    assert.deepStrictEqual(t, { category: "spam", reason: "Spam", message: null, until: "x", notified: false, fromReport: "r-2", reportCategory: "other" });
    assert.deepStrictEqual(Object.keys(timeoutAuditMeta({}, { notified: true })), ["category", "reason", "message", "until", "notified"]);
  });

  console.log(`\n${n} passed`);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
