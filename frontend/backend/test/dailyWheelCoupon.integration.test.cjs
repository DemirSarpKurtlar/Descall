"use strict";

/**
 * Günlük çark coupon in a real Market 2.0 purchase (routes/shop2.js -> lib/shop2/purchases.js):
 * a won "%15 indirim kuponu" takes 15 % off one card of today's storefront by itself, is used
 * once (meta.wheel on the ledger row), is given back when the purchase fails, and never applies
 * to someone else.
 */

process.env.NODE_ENV = "test";
const assert = require("node:assert/strict");
const { boot, harness, U } = require("./shop2Fixture.cjs");

const { check, finish } = harness("dailyWheelCoupon.integration.test.cjs");

(async () => {
  const h = await boot();
  const { call, rows } = h;
  const balance = (u) => rows("users").find((r) => r.id === U(u)).descoin_balance;
  const now = Date.now();
  const coupon = (id, user) => ({
    id,
    user_id: U(user),
    day: "2026-12-19",
    seq: 1,
    reward: "cpn",
    odds_version: 1,
    plus: false,
    amount: 0,
    item_id: null,
    status: "ready",
    expires_at: new Date(now + 47 * 3600000).toISOString(),
    used_at: null,
    trial_until: null,
    meta: {},
    created_at: new Date(now - 3600000).toISOString(),
  });
  h.fake._tables.daily_wheel_spins = h.fake._tables.daily_wheel_spins || { rows: [] };
  try {
    const wheel = require("../lib/dailyWheel");
    wheel._reset();
    if (!h.fake._tables.daily_wheel_spins.rows) h.fake._tables.daily_wheel_spins.rows = [];
    h.fake._tables.daily_wheel_spins.rows.push(coupon(U(800), 3));

    await check("coupon: 15 % off one storefront card, used once, meta.wheel on the ledger row", async () => {
      const sf = (await call("/shop2/storefront", { user: 3 })).body;
      const slot = sf.slots.find((s) => !s.owned && s.price > 0);
      assert.ok(slot, "a card to buy");
      const before = balance(3);
      const r = await call(`/shop2/items/${slot.item.id}/buy`, { method: "POST", body: { expectedPrice: slot.price }, user: 3 });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      const want = wheel.M.couponPrice(slot.price);
      assert.equal(before - balance(3), want, `paid ${before - balance(3)}, list ${slot.price}`);
      const row = h.fake._tables.daily_wheel_spins.rows.find((x) => x.id === U(800));
      assert.equal(row.status, "used");
      assert.equal(row.meta.usedItemId, String(slot.item.id));
      const led = rows("descoin_ledger").find((l) => l.user_id === U(3) && l.reason === "shop_purchase");
      assert.ok(led && led.meta && led.meta.wheel && led.meta.wheel.pct === 15, JSON.stringify(led && led.meta));
      // The next card is full price: the coupon is gone.
      const other = sf.slots.find((s) => !s.owned && s.price > 0 && s.item.id !== slot.item.id);
      if (other) {
        const b2 = balance(3);
        const r2 = await call(`/shop2/items/${other.item.id}/buy`, { method: "POST", body: { expectedPrice: other.price }, user: 3 });
        assert.equal(r2.status, 200, JSON.stringify(r2.body));
        const led2 = rows("descoin_ledger").find((l) => l.user_id === U(3) && l.reason === "shop_purchase" && (l.meta?.itemIds || []).includes(String(other.item.id)));
        assert.ok(led2, "the second purchase has its ledger row");
        assert.equal(led2.meta.wheel, undefined, "the coupon is not used twice");
        // Today's cards depend on the date. Two pieces of one set can come together, and the
        // first one opens the 7-day set price, so only a card outside that set costs its full price.
        const sameSet = Boolean(led.meta.setKey) && led2.meta.setKey === led.meta.setKey;
        if (sameSet) assert.ok(b2 - balance(3) <= other.price, "a set piece never costs more than its card");
        else assert.equal(b2 - balance(3), other.price);
      }
    });

    await check("coupon: given back when the purchase fails (poor wallet), never someone else's", async () => {
      h.fake._tables.daily_wheel_spins.rows.push(coupon(U(801), 6));
      wheel.invalidate(U(6));
      const sf = (await call("/shop2/storefront", { user: 6 })).body;
      const slot = sf.slots.find((s) => !s.owned && s.price > 0);
      const r = await call(`/shop2/items/${slot.item.id}/buy`, { method: "POST", body: {}, user: 6 });
      assert.equal(r.status, 402);
      assert.equal(h.fake._tables.daily_wheel_spins.rows.find((x) => x.id === U(801)).status, "ready", "coupon back after a failed charge");
      // user 5 has no coupon: full price, user 6's coupon untouched
      const sf5 = (await call("/shop2/storefront", { user: 5 })).body;
      const s5 = sf5.slots.find((s) => !s.owned && s.price > 0);
      const b5 = balance(5);
      const r5 = await call(`/shop2/items/${s5.item.id}/buy`, { method: "POST", body: { expectedPrice: s5.price }, user: 5 });
      assert.equal(r5.status, 200, JSON.stringify(r5.body));
      assert.equal(b5 - balance(5), s5.price);
      assert.equal(h.fake._tables.daily_wheel_spins.rows.find((x) => x.id === U(801)).status, "ready");
    });
  } finally {
    h.close();
    finish();
  }
})();
