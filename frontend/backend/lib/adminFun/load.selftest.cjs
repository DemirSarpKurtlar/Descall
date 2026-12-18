"use strict";

// node backend/lib/adminFun/load.selftest.cjs — the reads with a fake PostgREST client:
// paging, a missing table / column leaves that part null, no write is ever made, and the
// route maps to the "overview" section.
process.env.NODE_ENV = "test";
const assert = require("assert");
const loader = require("./load");
const perms = require("../adminPermissions");

const calls = [];
function fakeDb(tables) {
  return {
    from(table) {
      const q = { table, filters: [], range: null, head: false, cols: "" };
      const chain = {
        select(cols, opts) { q.cols = cols; q.head = Boolean(opts?.head); return chain; },
        insert() { throw new Error("write"); },
        update() { throw new Error("write"); },
        upsert() { throw new Error("write"); },
        delete() { throw new Error("write"); },
        eq(c, v) { q.filters.push(["eq", c, v]); return chain; },
        gte(c, v) { q.filters.push(["gte", c, v]); return chain; },
        in(c, v) { q.filters.push(["in", c, v]); return chain; },
        is(c, v) { q.filters.push(["is", c, v]); return chain; },
        not() { return chain; },
        order() { return chain; },
        limit() { return chain; },
        range(a, b) { q.range = [a, b]; return chain; },
        then(res, rej) {
          calls.push(q);
          const spec = tables[table];
          let out;
          if (!spec) out = { data: null, error: { code: "42P01", message: `relation "${table}" does not exist` } };
          else if (typeof spec === "function") out = spec(q);
          else out = { data: spec, error: null, count: spec.length };
          if (q.range && Array.isArray(out.data)) out = { ...out, data: out.data.slice(q.range[0], q.range[1] + 1) };
          return Promise.resolve(out).then(res, rej);
        },
      };
      return chain;
    },
  };
}

(async () => {
  const now = Date.now();
  const iso = (ms) => new Date(now - ms).toISOString();
  const users = Array.from({ length: 2500 }, (_, i) => ({ id: `u${i}`, created_at: iso(i * 3600000), signup_at: null }));
  loader.__setDbForTests(
    fakeDb({
      users: (q) => {
        // the recent read asks for the source columns: pretend they are missing (old schema)
        if (/signup_source_group/.test(q.cols)) return { data: null, error: { code: "42703", message: "column users.signup_source_group does not exist" } };
        if (q.filters.some((f) => f[0] === "in")) return { data: [{ id: "u1", username: "ece", display_name: "Ece", avatar_url: null }], error: null };
        return { data: users, error: null };
      },
      shared_streaks: [{ user_a: "u1", user_b: "u2", count: 3, best: 3, last_day: new Date(now + 3 * 3600000).toISOString().slice(0, 10) }],
      friendships: [],
      user_activity_hours: [{ day: "2026-12-01", hour: 20 }],
      descoin_ledger: [{ amount: 5, reason: "daily_claim" }],
      system_metrics_daily: [{ day: "2026-11-24", peak_sockets: 57 }],
      // dm_calls, stories, story_views, shop2_purchases, user_special_badges missing
    })
  );

  const fast = await loader.loadFast();
  assert.ok(Array.isArray(fast.recent) && fast.recent.length > 0, "fell back to the base columns");
  assert.equal(fast.league.active, 1);
  assert.equal(fast.people.u1.username, "ece");
  assert.equal(fast.stories, null, "missing table -> null");
  assert.equal(fast.market, null);

  const slow = await loader.loadSlow();
  assert.equal(slow.timeMachine.now, 2500, "paged past 1000 rows");
  assert.ok(calls.filter((c) => c.table === "users" && c.range).length >= 3, "three pages");
  assert.equal(slow.records.peakOnline.n, 57);
  assert.equal(slow.records.longestCallSec, null);
  assert.equal(slow.coins.in, 5);
  assert.equal(slow.badges, null);
  assert.ok(slow.heat && slow.heat.grid.length === 7);

  assert.equal(perms.sectionForPath("/overview/fun"), "overview");
  assert.equal(perms.sectionForPath("/overview/fun/goal"), "overview");

  console.log("adminFun load selftest: ok");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
