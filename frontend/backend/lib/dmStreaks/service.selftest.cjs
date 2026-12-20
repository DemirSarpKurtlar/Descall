"use strict";
// Modules this test loads build the Supabase client on require; a placeholder keeps them offline.
process.env.SUPABASE_URL = process.env.SUPABASE_URL || "http://127.0.0.1:9";
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "test";

/**
 * DM serisi service + notices with fakes (no DB): note -> events + milestone pay (once, both,
 * badge at 100), not-ready pause, poke gap, list views, restore (free / 402 / paid / refund when
 * the restore fails), risk pushes only to who has not written (one per person, prefs off),
 * break pushes from 3 days up. Run: node lib/dmStreaks/service.selftest.cjs
 */

const assert = require("assert");
const S = require("./index");
const N = require("./notify");
const M = require("./model");

const A = "00000000-0000-4000-8000-0000000000a1";
const B = "00000000-0000-4000-8000-0000000000b2";
const C = "00000000-0000-4000-8000-0000000000c3";
const NOW = Date.parse("2026-12-10T19:30:00Z"); // 22:30 Istanbul

function fakeDb({ rpc = {}, tables = {} } = {}) {
  const calls = [];
  const q = (table) => {
    const st = { table, filters: [], op: "select" };
    const api = {
      select() { return api; },
      eq(k, v) { st.filters.push([k, v]); return api; },
      in(k, v) { st.filters.push([k, v, "in"]); return api; },
      limit() { return api; },
      upsert(row) { st.op = "upsert"; st.row = row; return api; },
      maybeSingle() { return Promise.resolve(run(true)); },
      then(res, rej) { return Promise.resolve(run(false)).then(res, rej); },
    };
    function run(single) {
      calls.push(st);
      if (st.op === "upsert") return { data: { ...st.row }, error: null };
      const rows = (tables[table] || []).filter((r) => st.filters.every(([k, v, how]) => (how === "in" ? v.map(String).includes(String(r[k])) : String(r[k]) === String(v))));
      return { data: single ? rows[0] || null : rows, error: null };
    }
    return api;
  };
  return {
    calls,
    from: q,
    rpc: async (name, args) => {
      calls.push({ rpc: name, args });
      const h = rpc[name];
      if (!h) return { data: null, error: { code: "PGRST202", message: "Could not find the function" } };
      return h(args);
    },
  };
}

function harness(db, extra = {}) {
  const emits = [];
  const credits = [];
  const debits = [];
  const grants = [];
  const opts = {
    now: () => NOW,
    db: () => db,
    emit: (uid, ev, p) => emits.push({ uid, ev, p }),
    isFriend: async () => true,
    plusOf: async () => false,
    rewardsOn: async () => true,
    log: { warn() {} },
    badges: () => ({
      grant: async (g) => { grants.push(g); return { serial: 7, rowId: 1 }; },
      markNotified: async () => {},
    }),
    descoin: {
      creditIdempotent: async (uid, amount, reason, key) => { credits.push({ uid, amount, reason, key }); return { credited: amount, balance: 1000 + amount }; },
      debitIdempotent: async (uid, amount, reason, key) => {
        if (extra.broke) throw new Error("INSUFFICIENT_BALANCE");
        debits.push({ uid, amount, reason, key });
        return { debited: amount, balance: 500 };
      },
    },
    ...extra.opts,
  };
  return { opts, emits, credits, debits, grants };
}

async function run() {
  // Not ready: a missing function pauses the service.
  S._reset();
  let h = harness(fakeDb());
  assert.strictEqual(await S.noteMessage({ from: A, to: B }, h.opts), null);
  assert.strictEqual(S.ready(NOW), false, "paused after a missing function");
  assert.deepStrictEqual(await S.list(A, h.opts), { ready: false, streaks: [], best: 0 });

  // A day completes on 100: both get the event, the reward and the badge.
  S._reset();
  const day = M.istDay(NOW);
  const noted = { ok: true, repeat: false, completed: true, milestone: 100, userA: A, userB: B, count: 100, best: 100, lastDay: day, startedOn: "2026-09-01", aDay: day, bDay: day, brokenCount: 0, restoreUntil: null };
  h = harness(fakeDb({ rpc: { dm_streak_note: async () => ({ data: noted, error: null }) } }));
  await S.noteMessage({ from: A, to: B }, h.opts);
  const views = h.emits.filter((e) => e.ev === "dm:streak");
  assert.strictEqual(views.length, 2);
  assert.strictEqual(views[0].p.view.count, 100);
  assert.strictEqual(views[0].p.view.tier, 6);
  assert.deepStrictEqual(h.credits.map((c) => [c.uid, c.amount]), [[A, 150], [B, 150]]);
  assert.ok(h.credits.every((c) => c.reason === "dm_streak_milestone" && c.key.includes(":100:")));
  assert.deepStrictEqual(h.grants.map((g) => g.badgeId), ["seri100", "seri100"]);
  assert.strictEqual(h.emits.filter((e) => e.ev === "dm:streak:milestone").length, 2);
  // Same side same day: memory fast path, no second rpc.
  const before = h.opts.db().calls.length;
  await S.noteMessage({ from: A, to: B }, h.opts);
  assert.strictEqual(h.opts.db().calls.length, before, "fast path skips the DB");

  // Rewards switched off: no credit, badge still given.
  S._reset();
  h = harness(fakeDb({ rpc: { dm_streak_note: async () => ({ data: { ...noted, milestone: 3, count: 3 }, error: null }) } }), { opts: { rewardsOn: async () => false } });
  await S.noteMessage({ from: A, to: B }, h.opts);
  assert.strictEqual(h.credits.length, 0);
  {
    const cel = h.emits.filter((e) => e.ev === "dm:streak:milestone");
    assert.strictEqual(cel.length, 2, "the milestone is still celebrated");
    assert.ok(cel.every((e) => !e.p.reward && !e.p.plannedReward), "rewards off: the celebration shows no DesCoin");
  }
  // Paid milestone: the celebration carries the reward.
  S._reset();
  h = harness(fakeDb({ rpc: { dm_streak_note: async () => ({ data: { ...noted, milestone: 3, count: 3 }, error: null }) } }));
  await S.noteMessage({ from: A, to: B }, h.opts);
  assert.deepStrictEqual(h.emits.filter((e) => e.ev === "dm:streak:milestone").map((e) => [e.p.reward, e.p.plannedReward]), [[10, 10], [10, 10]]);
  // A frozen wallet gets no coins and the celebration says none; the friend still gets theirs.
  S._reset();
  h = harness(fakeDb({ rpc: { dm_streak_note: async () => ({ data: { ...noted, milestone: 3, count: 3 }, error: null }) } }));
  h.opts.descoin = {
    ...h.opts.descoin,
    creditIdempotent: async (uid, amount) => {
      if (uid === A) throw Object.assign(new Error("WALLET_FROZEN"), { code: "WALLET_FROZEN" });
      return { credited: amount, balance: 1000 };
    },
  };
  await S.noteMessage({ from: A, to: B }, h.opts);
  {
    const byUser = Object.fromEntries(h.emits.filter((e) => e.ev === "dm:streak:milestone").map((e) => [e.uid, e.p]));
    assert.deepStrictEqual([byUser[A].reward, byUser[A].plannedReward], [0, 0], "frozen: no +10 DesCoin shown");
    assert.deepStrictEqual([byUser[B].reward, byUser[B].plannedReward], [10, 10]);
  }
  // Idempotent replay (already paid before): credited 0, the reward is still the one they got.
  S._reset();
  h = harness(fakeDb({ rpc: { dm_streak_note: async () => ({ data: { ...noted, milestone: 3, count: 3 }, error: null }) } }));
  h.opts.descoin = { ...h.opts.descoin, creditIdempotent: async () => ({ credited: 0, balance: 1000 }) };
  await S.noteMessage({ from: A, to: B }, h.opts);
  assert.ok(h.emits.filter((e) => e.ev === "dm:streak:milestone").every((e) => e.p.reward === 0 && e.p.plannedReward === 10));

  // Poke gap.
  S._reset();
  assert.ok(S.pokeCheck(A, B, NOW).ok);
  S.notePoke(A, B, NOW);
  const g = S.pokeCheck(A, B, NOW + 60000);
  assert.ok(!g.ok && g.retryAfterMs === M.POKE_GAP_MS - 60000);
  assert.ok(S.pokeCheck(B, A, NOW).ok, "the other direction has its own gap");
  assert.ok(S.pokeCheck(A, B, NOW + M.POKE_GAP_MS).ok);

  // List: alive, at risk (22:30, not done today), broken + restorable.
  S._reset();
  const yesterday = M.addDays(day, -1);
  const tables = {
    shared_streaks: [
      { user_a: A, user_b: B, count: 12, best: 12, last_day: yesterday, a_day: day, b_day: yesterday, started_on: "2026-11-28", broken_count: 0, restore_until: null, status: "active" },
      { user_a: A, user_b: C, count: 5, best: 5, last_day: M.addDays(day, -2), a_day: null, b_day: null, started_on: "2026-11-30", broken_count: 0, restore_until: null, status: "active" },
    ],
    dm_streak_users: [{ user_id: A, best: 40, show_best: false, notify_risk: true, notify_break: true, restore_month: "2026-12", restores_used: 1 }],
  };
  h = harness(fakeDb({ tables }));
  const out = await S.list(A, h.opts);
  assert.strictEqual(out.ready, true);
  assert.strictEqual(out.best, 40);
  assert.strictEqual(out.freeRestoresLeft, 0);
  assert.deepStrictEqual(out.streaks.map((v) => [v.peerId, v.status, v.count]), [[B, "risk", 12], [C, "broken", 0]]);
  assert.strictEqual(out.streaks[1].restore.count, 5);
  assert.strictEqual(out.settings.showBest, false);
  // bestFor hides from others when switched off.
  assert.deepStrictEqual(await S.bestFor(A, B, h.opts), { ready: true, best: null, hidden: true });
  assert.deepStrictEqual(await S.bestFor(A, A, h.opts), { ready: true, best: 40 });

  // Restore: free.
  S._reset();
  h = harness(fakeDb({ tables, rpc: { dm_streak_restore: async () => ({ data: { ok: true, free: true, count: 5, milestones: [] }, error: null }) } }));
  const notifySpy = N.notifyRestored;
  require("./notify").notifyRestored = async () => {};
  let r = await S.restore(A, C, {}, h.opts);
  assert.deepStrictEqual([r.ok, r.free, r.paid, r.count], [true, true, 0, 5]);
  assert.ok(h.emits.some((e) => e.uid === C && e.ev === "dm:streak:restored"));

  // Restore: payment required, then paid.
  S._reset();
  let paidCalls = 0;
  const payRpc = async (args) => {
    if (!args.p_paid) return { data: { ok: false, error: "payment_required", used: 1, freeLimit: 1 }, error: null };
    paidCalls += 1;
    return { data: { ok: true, free: false, count: 5, milestones: [3] }, error: null };
  };
  h = harness(fakeDb({ tables, rpc: { dm_streak_restore: payRpc } }));
  await assert.rejects(S.restore(A, C, {}, h.opts), (e) => e.code === "payment_required" && e.status === 402 && e.price === 100);
  r = await S.restore(A, C, { pay: true }, h.opts);
  assert.deepStrictEqual([r.ok, r.paid, paidCalls], [true, 100, 1]);
  assert.strictEqual(h.debits[0].reason, "dm_streak_restore");
  assert.ok(h.debits[0].key.startsWith(`dmstreak-restore:${A}:${C}:`));
  assert.deepStrictEqual(h.credits.map((c) => c.amount), [10, 10], "milestone 3 crossed by the restore paid to both");

  // Paid restore that then fails: refunded.
  S._reset();
  h = harness(fakeDb({ tables, rpc: { dm_streak_restore: async (a) => ({ data: a.p_paid ? { ok: false, error: "expired" } : { ok: false, error: "payment_required" }, error: null }) } }));
  await assert.rejects(S.restore(A, C, { pay: true }, h.opts), (e) => e.code === "expired" && e.status === 410);
  assert.deepStrictEqual(h.credits.map((c) => [c.amount, c.key.endsWith(":refund")]), [[100, true]]);

  // Broke.
  S._reset();
  h = harness(fakeDb({ tables, rpc: { dm_streak_restore: payRpc } }), { broke: true });
  await assert.rejects(S.restore(A, C, { pay: true }, h.opts), (e) => e.code === "insufficient_balance");
  // Not friends.
  h = harness(fakeDb({ tables }), { opts: { isFriend: async () => false } });
  await assert.rejects(S.restore(A, C, {}, h.opts), (e) => e.code === "not_friends");
  require("./notify").notifyRestored = notifySpy;

  // Risk notices: only who has not written, one per person, prefs respected.
  S._reset();
  const pushes = [];
  const nOpts = (db) => ({ db: () => db, push: async (ids, p) => pushes.push({ ids, p }), emit: () => {}, log: { warn() {} } });
  let db = fakeDb({
    rpc: {
      dm_streak_claim_risk: async () => ({
        data: [
          { userA: A, userB: B, count: 12, aToday: true, bToday: false },
          { userA: A, userB: C, count: 30, aToday: false, bToday: false },
          { userA: B, userB: C, count: 4, aToday: false, bToday: false },
        ],
        error: null,
      }),
    },
    tables: { users: [{ id: A, username: "ayse" }, { id: B, username: "mert" }, { id: C, username: "can", display_name: "Can" }], dm_streak_users: [{ user_id: B, notify_risk: false }] },
  });
  let n = await N.sweepRisk({ now: NOW }, nOpts(db));
  assert.strictEqual(n, 2, "A (with C, 30) and C (with A, 30); B switched it off");
  const toA = pushes.find((x) => x.ids[0] === A);
  assert.strictEqual(toA.p.fromId, C);
  assert.strictEqual(toA.p.texts("tr").title, "Can ile 30 günlük serin bitmek üzere");
  assert.strictEqual(toA.p.texts("en").title, "Your 30-day streak with Can is about to end");

  // Break notices: from 3 days up.
  pushes.length = 0;
  db = fakeDb({
    rpc: { dm_streak_claim_breaks: async () => ({ data: [{ userA: A, userB: B, count: 2, active: true }, { userA: A, userB: C, count: 9, active: true }], error: null }) },
    tables: { users: [{ id: B, username: "mert" }, { id: C, username: "can" }] },
  });
  n = await N.sweepBreaks({ now: NOW }, nOpts(db));
  assert.strictEqual(n, 2);
  assert.deepStrictEqual(pushes.map((x) => x.ids[0]).sort(), [A, C].sort());
  assert.strictEqual(pushes.find((x) => x.ids[0] === A).p.texts("tr").title, "can ile 9 günlük serin koptu");

  // Copy: same placeholders in every language.
  const { COPY } = require("../../i18n/dmStreaks");
  for (const [key, byLang] of Object.entries(COPY)) {
    const want = JSON.stringify((byLang.en.match(/\{\w+\}/g) || []).sort());
    for (const l of N.LANGS) {
      assert.ok(byLang[l], `${key} ${l}`);
      assert.strictEqual(JSON.stringify((byLang[l].match(/\{\w+\}/g) || []).sort()), want, `${key} ${l} placeholders`);
      assert.ok(!/[\u{1F300}-\u{1FAFF}☀-➿]/u.test(byLang[l]), `${key} ${l} no emoji`);
    }
  }

  console.log("dmStreaks service.selftest: ok");
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
