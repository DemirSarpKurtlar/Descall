"use strict";

/**
 * Günlük çark (routes/dailyWheel.js under /api/daily-wheel) over real HTTP with an in-memory
 * database: 401 without a session, ready:false / 503 before the migration, one spin per
 * Istanbul day decided on the server (the same row on a replay), the second spin only with
 * Descall+, banned / frozen accounts refused, DesCoin through creditIdempotent with reason
 * daily_wheel + meta.wheel, the rare slice falling back to 150 DesCoin, try-on limited to the
 * owner's own spin and to items of the offer, coupon / shield claimed once, settings, 429.
 */

process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";
process.env.NODE_ENV = "test";

const assert = require("node:assert/strict");
const http = require("http");
const crypto = require("crypto");
const { createFakeSupabase } = require("./fakeSupabase.cjs");

const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const ME = U(1);
const PLUS = U(2);
const BANNED = U(3);
const FROZEN = U(4);
const OTHER = U(5);
const ADMIN = U(9);
const ITEM_SET = U(201);
const ITEM_FRONT = U(202);
const ITEM_OWNED = U(203);
const ITEM_FAR = U(299);

const user = (id, username, extra = {}) => ({ id, username, active_sessions: [{ id: `s-${id}` }], is_banned: false, is_admin: false, descoin_frozen: false, ...extra });
const seed = () => ({
  users: [user(ME, "ece"), user(PLUS, "plus"), user(BANNED, "yasakli", { is_banned: true }), user(FROZEN, "donuk", { descoin_frozen: true }), user(OTHER, "baska"), user(ADMIN, "admin", { is_admin: true })],
  daily_wheel_spins: [],
  daily_wheel_users: [],
  user_inventory: [{ user_id: ME, item_id: ITEM_OWNED, acquired_via: "purchase" }],
});

const fake = createFakeSupabase(seed(), { uniqueKeys: { daily_wheel_spins: ["user_id", "day", "seq"], daily_wheel_users: ["user_id"] } });
const unmigrated = createFakeSupabase(seed(), { missingTables: ["daily_wheel_spins", "daily_wheel_users"] });
const stub = (rel, exports) => {
  const p = require.resolve(rel);
  require.cache[p] = { id: p, filename: p, loaded: true, exports };
  return require.cache[p];
};
const db = stub("../db/supabase", unmigrated);
const useDb = (x) => {
  db.exports = x;
};

/* DesCoin: an idempotent ledger in memory (the real module is covered by its own tests). */
const ledger = [];
const balances = new Map();
stub("../lib/descoin", {
  creditIdempotent: async (uid, amount, reason, key, meta) => {
    const dup = ledger.find((l) => l.key === key);
    if (dup) return { duplicate: true, balance: balances.get(uid) || 0, credited: 0 };
    ledger.push({ uid, amount, reason, key, meta });
    balances.set(uid, (balances.get(uid) || 0) + amount);
    return { duplicate: false, balance: balances.get(uid), credited: amount };
  },
  isWalletFrozen: async (uid) => uid === FROZEN,
  getBalance: async (uid) => balances.get(uid) || 0,
});
stub("../lib/premium/entitlements", { planFor: async (uid) => (uid === PLUS ? { plan: "plus" } : null) });

/* Market 2.0 pieces the offer reads (storefront + this period's set). */
const items = new Map([
  [ITEM_SET, { id: ITEM_SET, name: "Gece seti çerçeve" }],
  [ITEM_FRONT, { id: ITEM_FRONT, name: "Günün bannerı" }],
  [ITEM_OWNED, { id: ITEM_OWNED, name: "Sende olan" }],
  [ITEM_FAR, { id: ITEM_FAR, name: "Katalog dışı" }],
]);
stub("../lib/shop2/catalog", {
  getCatalog: async () => ({ byId: items }),
  getSets: async () => [{ key: "gece", status: "live", items: [{ id: ITEM_SET }, { id: ITEM_OWNED }] }],
  sellable: () => true,
  publicItem: (it) => ({ id: it.id, name: it.name }),
});
stub("../lib/shop2/rotationStore", { snapshot: async () => ({ onKeys: new Set(["gece"]), allowed: () => true }) });
stub("../lib/shop2/people", { inventory: async (uid) => fake._tables.user_inventory.rows.filter((r) => r.user_id === uid) });
stub("../lib/shop2/time", { dayKey: () => "2026-12-19" });
stub("../lib/shop2/storefrontService", { readRow: async () => ({ slots: [{ itemId: ITEM_FRONT }] }) });
const equips = [];
stub("../lib/shop2/purchases", { equipBought: async (uid, ids) => (equips.push({ uid, ids }), ids) });
const grants = [];
stub("../lib/shop", {
  grantItem: async (uid, itemId, { acquiredVia } = {}) => {
    if (fake._tables.user_inventory.rows.some((r) => r.user_id === uid && r.item_id === itemId)) return null;
    fake._tables.user_inventory.rows.push({ user_id: uid, item_id: itemId, acquired_via: acquiredVia });
    grants.push({ uid, itemId, acquiredVia });
    return { item_id: itemId };
  },
});

/* Server draws: crypto.randomInt is read at call time, so the test picks the slice. */
const realRandomInt = crypto.randomInt;
let draws = [];
crypto.randomInt = (...a) => (draws.length ? draws.shift() : realRandomInt(...a));

const express = require("express");
const { signToken } = require("../config/jwt");
const wheel = require("../lib/dailyWheel");
const router = require("../routes/dailyWheel");

async function main() {
  const app = express();
  app.use(express.json());
  app.set("io", { to: () => ({ emit() {} }), sockets: { adapter: { rooms: new Map() } } });
  app.use("/api/daily-wheel", router);
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}/api/daily-wheel`;
  const call = async (method, path, { body, as = [ME, "ece"] } = {}) => {
    const res = await fetch(base + path, {
      method,
      headers: { "Content-Type": "application/json", ...(as ? { Authorization: `Bearer ${signToken({ id: as[0], username: as[1], sid: `s-${as[0]}` })}` } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : {} };
  };
  const spinsOf = (uid) => fake._tables.daily_wheel_spins.rows.filter((r) => r.user_id === uid);

  try {
    // ---- public odds, auth
    let r = await call("GET", "/odds", { as: null });
    assert.equal(r.status, 200);
    assert.equal(r.body.odds.rewards.reduce((a, x) => a + x.odds, 0), 100);
    assert.equal((await call("GET", "/", { as: null })).status, 401);
    assert.equal((await call("POST", "/spin", { as: null })).status, 401);

    // ---- before the migration: closed, writes 503
    r = await call("GET", "/");
    assert.equal(r.status, 200);
    assert.equal(r.body.ready, false);
    r = await call("POST", "/spin", { body: {} });
    assert.equal(r.status, 503);
    assert.equal(r.body.code, "not_ready");
    r = await call("PUT", "/settings", { body: { notifyReady: true } });
    assert.equal(r.status, 503);

    useDb(fake);
    wheel._reset();
    router._resetLimits();

    // ---- ready, one spin today
    r = await call("GET", "/");
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.ready, true);
    assert.deepEqual([r.body.today.allowed, r.body.today.left, r.body.today.nextSeq], [1, 1, 1]);

    // invalid seq
    assert.equal((await call("POST", "/spin", { body: { seq: 3 } })).status, 400);
    assert.equal((await call("POST", "/spin", { body: { seq: "x" } })).status, 400);

    // ---- spin: draw 40 -> c30 (cumulative 30..52)
    draws = [40];
    r = await call("POST", "/spin", { body: { seq: 1 } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.duplicate, false);
    assert.equal(r.body.spin.reward, "c30");
    assert.equal(r.body.spin.state, "added");
    assert.equal(r.body.today.left, 0);
    assert.equal(spinsOf(ME).length, 1);
    assert.equal(ledger.length, 1);
    assert.equal(ledger[0].reason, "daily_wheel");
    assert.equal(ledger[0].amount, 30);
    assert.match(ledger[0].key, /^wheel:00000000-0000-4000-8000-000000000001:\d{4}-\d{2}-\d{2}:1$/);
    assert.equal(ledger[0].meta.wheel.reward, "c30");
    assert.equal(ledger[0].meta.wheel.spinId, spinsOf(ME)[0].id);

    // replay: same row, no second ledger row, no new draw
    draws = [99];
    r = await call("POST", "/spin", { body: { seq: 1 } });
    assert.equal(r.status, 200);
    assert.equal(r.body.duplicate, true);
    assert.equal(r.body.spin.reward, "c30");
    r = await call("POST", "/spin", { body: {} });
    assert.equal(r.body.duplicate, true, "no spin left = the day's row again");
    assert.equal(spinsOf(ME).length, 1);
    assert.equal(ledger.length, 1);
    draws = [];

    // second spin needs Descall+
    r = await call("POST", "/spin", { body: { seq: 2 } });
    assert.equal(r.status, 403);
    assert.equal(r.body.code, "plus_required");

    // ---- Descall+: two spins, same odds; the second is a coupon (draw 52 -> cpn)
    draws = [0];
    r = await call("POST", "/spin", { as: [PLUS, "plus"], body: { seq: 1 } });
    assert.equal(r.body.spin.reward, "c15");
    assert.equal(r.body.today.allowed, 2);
    assert.equal(r.body.today.nextSeq, 2);
    draws = [52];
    r = await call("POST", "/spin", { as: [PLUS, "plus"], body: { seq: 2 } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.spin.reward, "cpn");
    assert.equal(r.body.spin.state, "waiting");
    assert.equal(r.body.spin.plus, true);
    assert.ok(r.body.status.coupon && r.body.status.coupon.pct === 15);

    // coupon: claimed once, given back once
    const claimed = await wheel.claimCoupon(PLUS, { itemId: ITEM_FRONT, itemName: "Günün bannerı" });
    assert.ok(claimed);
    assert.equal(await wheel.claimCoupon(PLUS, { itemId: ITEM_FRONT }), null, "a coupon is used once");
    await wheel.releaseCoupon(PLUS, claimed.id);
    assert.ok(await wheel.activeCoupon(PLUS), "released coupon is usable again");
    assert.equal(await wheel.claimCoupon(ME, {}), null, "someone else's coupon is never claimed");

    // ---- banned, frozen
    r = await call("POST", "/spin", { as: [BANNED, "yasakli"], body: {} });
    assert.equal(r.status, 403);
    assert.equal(r.body.code, "banned");
    r = await call("POST", "/spin", { as: [FROZEN, "donuk"], body: {} });
    assert.equal(r.status, 403);
    assert.equal(r.body.code, "wallet_frozen");
    assert.equal(spinsOf(FROZEN).length, 0);

    // ---- rare slice: an unowned set piece (draw 98 -> rare)
    draws = [98, 0];
    r = await call("POST", "/spin", { as: [ADMIN, "admin"], body: {} });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.spin.reward, "rare");
    assert.equal(r.body.spin.itemId, ITEM_SET);
    assert.equal(r.body.item.name, "Gece seti çerçeve");
    assert.equal(spinsOf(ADMIN)[0].meta.admin, true, "admin test accounts are marked");
    assert.ok(grants.some((g) => g.uid === ADMIN && g.itemId === ITEM_SET && g.acquiredVia === "wheel"));

    // rare with nothing left to give: 150 DesCoin
    fake._tables.user_inventory.rows.push({ user_id: OTHER, item_id: ITEM_SET, acquired_via: "purchase" }, { user_id: OTHER, item_id: ITEM_OWNED, acquired_via: "purchase" });
    draws = [99];
    r = await call("POST", "/spin", { as: [OTHER, "baska"], body: {} });
    assert.equal(r.body.spin.reward, "rare");
    assert.equal(r.body.spin.fallback, true);
    assert.equal(r.body.spin.amount, 150);
    assert.ok(ledger.some((l) => l.uid === OTHER && l.amount === 150 && l.reason === "daily_wheel"));

    router._resetLimits();
    // ---- try-on: own spin only, items of the offer only
    const tryRow = { id: U(900), user_id: ME, day: "2026-12-18", seq: 1, reward: "try", odds_version: 1, plus: false, amount: 0, item_id: null, status: "ready", expires_at: new Date(Date.now() + 3600000).toISOString(), used_at: null, trial_until: null, meta: {}, created_at: new Date().toISOString() };
    fake._tables.daily_wheel_spins.rows.push(tryRow);
    wheel.invalidate(ME);
    r = await call("GET", "/try-options");
    assert.equal(r.status, 200);
    assert.deepEqual(r.body.items.map((i) => i.id).sort(), [ITEM_FRONT, ITEM_SET].sort(), "owned and off-offer items are not offered");
    r = await call("POST", `/spins/${U(900)}/try`, { as: [OTHER, "baska"], body: { itemId: ITEM_FRONT } });
    assert.equal(r.status, 404, "another person's spin is not found");
    r = await call("POST", "/spins/not-a-uuid/try", { body: { itemId: ITEM_FRONT } });
    assert.equal(r.status, 404);
    r = await call("POST", `/spins/${U(900)}/try`, { body: { itemId: "x" } });
    assert.equal(r.status, 400);
    r = await call("POST", `/spins/${U(900)}/try`, { body: { itemId: ITEM_FAR } });
    assert.equal(r.status, 400);
    assert.equal(r.body.code, "not_in_offer");
    r = await call("POST", `/spins/${U(900)}/try`, { body: { itemId: ITEM_FRONT } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.spin.state, "wearing");
    assert.ok(grants.some((g) => g.uid === ME && g.itemId === ITEM_FRONT && g.acquiredVia === "wheel_trial"));
    assert.ok(equips.some((e) => e.uid === ME && e.ids.includes(ITEM_FRONT)));
    r = await call("POST", `/spins/${U(900)}/try`, { body: { itemId: ITEM_SET } });
    assert.equal(r.status, 409, "a try-on is used once");

    // ---- shield: counted and used once
    fake._tables.daily_wheel_spins.rows.push({ ...tryRow, id: U(901), reward: "shd", day: "2026-12-17", status: "ready", item_id: null, trial_until: null, used_at: null });
    assert.equal(await wheel.shieldsLeft(ME), 1);
    assert.equal(await wheel.shieldsLeft(OTHER), 0);
    assert.equal(await wheel.consumeShield(ME, { peerName: "Mert" }), true);
    assert.equal(await wheel.shieldsLeft(ME), 0);
    assert.equal(await wheel.consumeShield(ME, {}), false);

    // ---- settings
    assert.equal((await call("PUT", "/settings", { body: { notifyReady: "yes" } })).status, 400);
    r = await call("PUT", "/settings", { body: { notifyReady: true } });
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.notifyReady, true);
    r = await call("GET", "/");
    assert.equal(r.body.settings.notifyReady, true);
    assert.equal(fake._tables.daily_wheel_users.rows.filter((x) => x.user_id === ME).length, 1);

    router._resetLimits();
    // ---- rate limit: a burst of writes from one person is cut at 429
    let last = 0;
    for (let i = 0; i < 12; i += 1) last = (await call("POST", "/spin", { as: [OTHER, "baska"], body: {} })).status;
    assert.equal(last, 429);

    console.log("dailyWheel integration: ok");
  } finally {
    crypto.randomInt = realRandomInt;
    server.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
