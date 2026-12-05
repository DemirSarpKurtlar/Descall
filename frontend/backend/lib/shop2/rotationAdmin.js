"use strict";

/**
 * Yönetici Paneli › Mağaza › Satış düzeni: the set rotation schedule (owner only sees the
 * future; users never do). Reads go through the same pure rules the shop uses (./rotation.js),
 * so the schedule shown here is exactly what will be on sale.
 */

const catalog = require("./catalog");
const rotation = require("./rotation");
const rotationStore = require("./rotationStore");

function adminError(code, status = 400) {
  const err = new Error(code);
  err.code = code;
  err.status = status;
  return err;
}

function setMeta(s) {
  return {
    key: s.key,
    name: s.name,
    palette: s.palette,
    status: s.status,
    pieceCount: s.items.length,
    source: s.source,
  };
}

function periodView(p, byKey) {
  return {
    index: p.index,
    number: p.number,
    count: p.count,
    startsAt: p.startsAt,
    endsAt: p.endsAt,
    keys: p.keys,
    sets: p.keys.map((k) => (byKey.has(k) ? setMeta(byKey.get(k)) : { key: k })),
  };
}

async function context() {
  const sets = await catalog.getSets();
  const rotating = sets.filter((s) => rotationStore.presentKeys([s]).length);
  return { sets, present: rotating.map((s) => s.key), byKey: new Map(rotating.map((s) => [s.key, s])) };
}

function scheduleOf(config, ctx, now) {
  return rotation.upcoming(config, ctx.present, now).map((p) => periodView(p, ctx.byKey));
}

/** GET /rotation: current period, editable order (current period first), full cycle. */
async function overview({ now = Date.now() } = {}) {
  const [ctx, info] = await Promise.all([context(), rotationStore.getInfo({ fresh: true })]);
  const schedule = scheduleOf(info.config, ctx, now);
  const p = rotation.plan(info.config, ctx.present);
  return {
    perPeriod: rotation.PER_PERIOD,
    periodDays: rotation.PERIOD_DAYS,
    anchorDay: rotation.ANCHOR_DAY,
    current: schedule[0] || null,
    order: rotation.rotatedOrder(info.config, ctx.present, now),
    skip: [...p.skip],
    pins: p.pins,
    defaultOrder: rotation.rotatedOrder(rotation.defaultConfig(), ctx.present, now),
    schedule,
    sets: [...ctx.byKey.values()].map(setMeta),
    stored: info.stored,
    version: info.version,
    updatedAt: info.updatedAt,
    updatedBy: info.updatedBy,
    reason: info.reason,
  };
}

/** The config an edit would store, checked. */
async function draft(body, now) {
  const ctx = await context();
  const pinsIn = Array.isArray(body?.pins) ? body.pins : [];
  if (rotation.cleanKeys(pinsIn).length > rotation.PER_PERIOD - 1) throw adminError("rotation_too_many_pins");
  const prev = (await rotationStore.getInfo({ fresh: true })).config;
  const config = rotation.fromAdmin(body || {}, ctx.present, now, prev);
  const bad = rotation.validate(config, ctx.present);
  if (bad) throw adminError(bad);
  return { ctx, config, prev };
}

/** POST /rotation/preview: the schedule an edit would give (changes nothing). */
async function preview(body, { now = Date.now() } = {}) {
  const { ctx, config } = await draft(body, now);
  return { schedule: scheduleOf(config, ctx, now) };
}

/** PUT /rotation: store the edit. Returns { before, after, info }. */
async function update(body, { actorId = null, reason = null, now = Date.now() } = {}) {
  const { ctx, config, prev } = await draft(body, now);
  const before = rotation.scheduleAt(prev, ctx.present, now).keys;
  const after = rotation.scheduleAt(config, ctx.present, now).keys;
  const info = await rotationStore.save(config, { actorId, reason, prev });
  return { before, after, config, version: info.version };
}

module.exports = { overview, preview, update };
