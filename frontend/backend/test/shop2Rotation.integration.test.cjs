"use strict";

/**
 * Market 2.0 set rotation (owner rule, Dec 2026: 2 sets on sale at a time, the next 2 every
 * 3 weeks, every other set hidden from the Sets tab and not sold) end to end on the fake
 * database with a third set in the catalog:
 * GET /shop2/sets (only this period's sets, rotation facts, no future keys, ownedSets for
 * owners), set detail 404 / owner view, refusals with 410 off_rotation on every path (set buy,
 * piece buy, a piece in today's storefront, a gift, an open partial-price lock, the classic
 * /api/shop/purchase), storefront card available:false, admin GET / preview / PUT (reason,
 * validation, audit, live update), and the scheduler's live update when a period flips.
 * Run: node frontend/backend/test/shop2Rotation.integration.test.cjs
 */

require("./shop2PinClock.cjs");
const assert = require("node:assert/strict");
const http = require("http");
const { boot, harness, U, I, iso, PIECE_PRICES } = require("./shop2Fixture.cjs");

const { check, finish } = harness("shop2Rotation.integration.test.cjs");
const DAY = 86_400_000;
const SEED_PIECES = ["avatar_frame", "banner", "profile_color", "profile_badge", "avatar_effect", "chat_bubble", "voice_tile", "join_sound", "profile_aura"];

async function run() {
  const h = await boot();
  const { call, rows, emitted } = h;
  const now = Date.now();
  // A third set in the catalog: with the default order (gece-limani, bakir-kervan, kum-saati)
  // the first period sells gece-limani + bakir-kervan, kum-saati comes next.
  SEED_PIECES.forEach((cat, i) => {
    rows("shop_items").push({ id: I(60 + i), sku: `s2-${cat}-kum-saati`, name: `kum-saati ${cat}`, category: cat, price_descoin: PIECE_PRICES[i], rarity: "epic", active: true, sort_order: i, set_key: "kum-saati", created_at: iso(now - 40 * DAY) });
  });
  require("../lib/shop2/catalog").invalidate();
  const kumBanner = I(61);
  const balance = (u) => rows("users").find((r) => r.id === U(u)).descoin_balance;

  // Classic shop (Tüm ürünler) on the same fake database.
  const express = require("express");
  const app = express();
  app.use(express.json());
  app.use("/shop", require("../routes/shop"));
  const srv = http.createServer(app);
  await new Promise((r) => srv.listen(0, r));
  const classicBase = `http://127.0.0.1:${srv.address().port}`;

  try {
    await check("GET /sets: only this period's 2 sets, rotation facts, nothing about the next sets", async () => {
      const r = await call("/shop2/sets");
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.deepEqual(r.body.sets.map((s) => s.key), ["gece-limani", "bakir-kervan"]);
      assert.ok(r.body.sets.every((s) => s.inRotation === true && s.onSale === true));
      const rot = r.body.rotation;
      assert.equal(rot.perPeriod, 2);
      assert.equal(rot.periodDays, 21);
      assert.equal(rot.period, 1);
      assert.equal(rot.periods, 2);
      assert.ok(Date.parse(rot.endsAt) > now && Date.parse(rot.endsAt) - Date.parse(rot.startsAt) === 21 * DAY);
      assert.equal(new Date(Date.parse(rot.endsAt) + 3 * 3_600_000).getUTCDay(), 1, "a period ends at Monday 00:00 Istanbul");
      // Card end = the period end (the sets themselves have no end date).
      assert.ok(r.body.sets.every((s) => s.endsAt === rot.endsAt));
      assert.ok(!JSON.stringify(r.body).includes("kum-saati"), "the next set is a surprise");
      assert.deepEqual(r.body.ownedSets, []);
    });

    await check("off-rotation set: detail 404, set buy 410 off_rotation, nothing charged", async () => {
      assert.equal((await call("/shop2/sets/kum-saati")).status, 404);
      const before = balance(1);
      const b = await call("/shop2/sets/kum-saati/buy", { method: "POST", body: { all: true, holdToken: "hold-rot-set-0001" } });
      assert.equal(b.status, 410, JSON.stringify(b.body));
      assert.equal(b.body.code, "off_rotation");
      assert.match(b.body.error, /not on sale in this period/);
      assert.equal(balance(1), before);
    });

    await check("a piece of it: item buy 410 off_rotation even from today's storefront; the card shows available:false", async () => {
      const direct = await call(`/shop2/items/${kumBanner}/buy`, { method: "POST", body: { idempotencyKey: "rot-piece-0000001" } });
      assert.equal(direct.status, 410, JSON.stringify(direct.body));
      assert.equal(direct.body.code, "off_rotation");
      // Put the piece into today's storefront row (as if it was dealt before the period flipped).
      await call("/shop2/storefront", { user: 5 });
      const row = rows("shop2_storefronts").find((x) => x.user_id === U(5));
      row.slots = [{ ...row.slots[0], itemId: kumBanner }, ...row.slots.slice(1)];
      const sf = await call("/shop2/storefront", { user: 5 });
      const card = sf.body.slots.find((s) => s.item?.id === kumBanner);
      assert.equal(card.available, false);
      const before = balance(5);
      const no = await call(`/shop2/items/${kumBanner}/buy`, { method: "POST", user: 5, body: { idempotencyKey: "rot-piece-0000002" } });
      assert.equal(no.status, 410, JSON.stringify(no.body));
      assert.equal(no.body.code, "off_rotation");
      assert.equal(balance(5), before);
    });

    await check("new storefronts never deal pieces of off-rotation sets", async () => {
      const kumIds = new Set(SEED_PIECES.map((_, i) => I(60 + i)));
      for (const u of [1, 2, 3]) {
        await call("/shop2/storefront", { user: u });
        const row = rows("shop2_storefronts").find((x) => x.user_id === U(u));
        assert.ok(row.slots.length > 0);
        assert.ok(row.slots.every((s) => !kumIds.has(String(s.itemId))), `user ${u}`);
      }
    });

    await check("gifts: an off-rotation piece or set cannot be gifted (410 off_rotation)", async () => {
      const qi = await call("/shop2/gifts/quote", { method: "POST", body: { toUserId: U(2), itemId: kumBanner } });
      assert.equal(qi.status, 410, JSON.stringify(qi.body));
      assert.equal(qi.body.code, "off_rotation");
      const qs = await call("/shop2/gifts/quote", { method: "POST", body: { toUserId: U(2), setKey: "kum-saati" } });
      assert.equal(qs.status, 410, JSON.stringify(qs.body));
      assert.equal(qs.body.code, "off_rotation");
      const ok = await call("/shop2/gifts/quote", { method: "POST", body: { toUserId: U(2), setKey: "gece-limani" } });
      assert.equal(ok.status, 200, JSON.stringify(ok.body));
    });

    await check("classic /api/shop/purchase refuses the piece even with direct sale on", async () => {
      const row = rows("shop_items").find((r) => r.id === kumBanner);
      row.direct_sale = true;
      const token = require("../config/jwt").signToken({ id: U(1), username: "u1", sid: "s1" });
      const res = await fetch(`${classicBase}/shop/purchase`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ itemId: kumBanner }) });
      const body = await res.json();
      assert.equal(res.status, 410, JSON.stringify(body));
      assert.equal(body.code, "off_rotation");
      row.direct_sale = false;
    });

    await check("owners keep their pieces: ownedSets + owner detail, still not for sale; catalog marks onSale:false", async () => {
      rows("user_inventory").push({ id: "inv-rot-1", user_id: U(3), item_id: kumBanner, acquired_via: "purchase", acquired_at: iso(now - 30 * DAY) });
      const r = await call("/shop2/sets", { user: 3 });
      assert.deepEqual(r.body.sets.map((s) => s.key), ["gece-limani", "bakir-kervan"]);
      assert.deepEqual(r.body.ownedSets.map((s) => s.key), ["kum-saati"]);
      assert.equal(r.body.ownedSets[0].inRotation, false);
      assert.equal(r.body.ownedSets[0].onSale, false);
      assert.equal(r.body.ownedSets[0].owned, 1);
      const d = await call("/shop2/sets/kum-saati", { user: 3 });
      assert.equal(d.status, 200, JSON.stringify(d.body));
      assert.equal(d.body.inRotation, false);
      assert.equal(d.body.yourPrice, null, "no set price outside the rotation");
      const b = await call("/shop2/sets/kum-saati/buy", { method: "POST", user: 3, body: { all: true, holdToken: "hold-rot-own-0001" } });
      assert.equal(b.body.code, "off_rotation");
      const cat = await call("/shop2/catalog", { user: 3 });
      assert.equal(cat.body.items.find((x) => x.id === kumBanner).onSale, false);
      assert.equal(cat.body.items.find((x) => x.set_key === "gece-limani").onSale, true);
    });

    await check("admin GET /rotation: current period, editable order, full schedule (future visible to admins)", async () => {
      const r = await call("/admin/shop2/rotation");
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.deepEqual(r.body.current.keys, ["gece-limani", "bakir-kervan"]);
      assert.deepEqual(r.body.order, ["gece-limani", "bakir-kervan", "kum-saati"]);
      assert.equal(r.body.schedule.length, 2);
      assert.deepEqual(r.body.schedule[1].keys, ["kum-saati", "gece-limani"]);
      assert.equal(r.body.schedule[1].startsAt, r.body.current.endsAt);
      assert.equal(r.body.stored, false);
      assert.equal(r.body.perPeriod, 2);
      assert.equal(r.body.anchorDay, "2026-12-07");
      assert.ok(r.body.sets.find((s) => s.key === "kum-saati").name);
    });

    await check("admin edit: reason required, validation, preview changes nothing", async () => {
      const noReason = await call("/admin/shop2/rotation", { method: "PUT", body: { order: ["kum-saati"] } });
      assert.equal(noReason.status, 400);
      assert.equal(noReason.body.code, "reason_required");
      const few = await call("/admin/shop2/rotation", { method: "PUT", body: { order: ["kum-saati"], skip: ["gece-limani", "bakir-kervan"], reason: "only one" } });
      assert.equal(few.status, 400);
      assert.equal(few.body.code, "rotation_too_few");
      const pins = await call("/admin/shop2/rotation/preview", { method: "POST", body: { pins: ["gece-limani", "kum-saati"] } });
      assert.equal(pins.status, 400);
      assert.equal(pins.body.code, "rotation_too_many_pins");
      const pv = await call("/admin/shop2/rotation/preview", { method: "POST", body: { order: ["kum-saati", "bakir-kervan", "gece-limani"] } });
      assert.equal(pv.status, 200, JSON.stringify(pv.body));
      assert.deepEqual(pv.body.schedule[0].keys, ["kum-saati", "bakir-kervan"]);
      assert.deepEqual((await call("/shop2/sets")).body.sets.map((s) => s.key), ["gece-limani", "bakir-kervan"], "preview stores nothing");
    });

    await check("admin PUT: new pair on sale at once, audited, live update; the lock of a set that left buys nothing", async () => {
      // user 1 has an open 7-day partial price on bakir-kervan from an earlier piece.
      rows("shop2_set_locks").push({ user_id: U(1), set_key: "bakir-kervan", discount_pct: 25, until: iso(now + 5 * DAY), purchase_id: null, created_at: iso(now - 2 * DAY) });
      const mark = emitted.length;
      const r = await call("/admin/shop2/rotation", { method: "PUT", body: { order: ["kum-saati", "gece-limani", "bakir-kervan"], reason: "kum-saati launch" } });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.deepEqual(r.body.before, ["gece-limani", "bakir-kervan"]);
      assert.deepEqual(r.body.after, ["kum-saati", "gece-limani"]);
      assert.ok(emitted.slice(mark).some((e) => e.ev === "shop2:storefront" && e.p?.reason === "rotation"), "open shops reload");
      const audit = (await call("/admin/shop2/audit")).body;
      const entries = audit.entries || audit.audit || audit.items || audit;
      assert.ok(JSON.stringify(entries).includes("shop2_rotation_update"), "audited");
      const list = await call("/shop2/sets");
      assert.deepEqual(list.body.sets.map((s) => s.key), ["kum-saati", "gece-limani"]);
      const ok = await call(`/shop2/items/${kumBanner}/buy`, { method: "POST", body: { idempotencyKey: "rot-piece-0000003" } });
      assert.equal(ok.status, 200, JSON.stringify(ok.body));
      const b = await call("/shop2/sets/bakir-kervan/buy", { method: "POST", body: { all: true, holdToken: "hold-rot-lock-0001" } });
      assert.equal(b.status, 410, JSON.stringify(b.body));
      assert.equal(b.body.code, "off_rotation");
      const after = await call("/admin/shop2/rotation");
      assert.equal(after.body.stored, true);
      assert.equal(after.body.version, 1);
      assert.deepEqual(after.body.order.slice(0, 2), ["kum-saati", "gece-limani"]);
    });

    await check("scheduler: a period flip emits shop2:storefront { reason: rotation } once", async () => {
      const scheduler = require("../lib/shop2/scheduler");
      const rotation = require("../lib/shop2/rotation");
      const io = { emit: (ev, p) => emitted.push({ to: "all", ev, p }), to: () => ({ emit() {} }), sockets: { adapter: { rooms: new Map() }, sockets: new Map() } };
      const t0 = rotation.periodBounds(rotation.periodIndex(Date.now())).endMs - 60_000;
      await scheduler.tick({ getIo: () => io, now: t0 });
      const mark = emitted.length;
      await scheduler.tick({ getIo: () => io, now: t0 + 120_000 });
      const flips = emitted.slice(mark).filter((e) => e.ev === "shop2:storefront" && e.p?.reason === "rotation");
      assert.equal(flips.length, 1);
      assert.equal(flips[0].p.period, rotation.periodIndex(t0) + 1);
      await scheduler.tick({ getIo: () => io, now: t0 + 180_000 });
      assert.equal(emitted.slice(mark).filter((e) => e.p?.reason === "rotation").length, 1, "once per flip");
    });
  } finally {
    srv.close();
    h.close();
  }
  finish();
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
