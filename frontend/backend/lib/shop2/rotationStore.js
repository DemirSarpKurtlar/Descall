"use strict";

/**
 * Stored set rotation (shop2_settings key "set_rotation", the same key/value/version table the
 * shop limits use, so no new table). Missing row = the built-in default order. The pure rules
 * live in ./rotation.js; this module only reads / writes the config and applies it to the
 * catalog sets (`annotate` marks set.inRotation, which sets.onSale and every purchase path read).
 */

const db = require("./db");
const rotation = require("./rotation");

const KEY = "set_rotation";
const CACHE_MS = 15_000;
let cache = null;

function invalidateLocal() {
  cache = null;
}
// Hybrid server: an admin save clears the cache on the other nodes too (no-op on one node).
const invalidate = require("../cluster").linkInvalidate("shop2Rotation", invalidateLocal);

async function readRow() {
  await db.ready();
  return db.one(db.from("shop2_settings").select("*").eq("key", KEY).maybeSingle());
}

function infoFromRow(row) {
  return {
    config: rotation.normalizeConfig(row?.value || {}),
    stored: !!row,
    version: Number(row?.version) || 0,
    updatedAt: row?.updated_at || null,
    updatedBy: row?.updated_by || null,
    reason: row?.reason || null,
  };
}

/** { config, stored, version, updatedAt, updatedBy, reason } (15 s cache; a read error = default). */
async function getInfo({ fresh = false } = {}) {
  if (!fresh && cache && Date.now() - cache.at < CACHE_MS) return cache.info;
  const row = await readRow().catch(() => null);
  const info = infoFromRow(row);
  cache = { at: Date.now(), info };
  return info;
}

async function getConfig() {
  return (await getInfo()).config;
}

/** Keys that take part in the rotation: sets with pieces that are not drafts or archived. */
function presentKeys(sets) {
  return (sets || []).filter((s) => s && s.items && s.items.length > 0 && !["draft", "archived"].includes(s.status)).map((s) => s.key);
}

/** The period at `now` for these catalog sets. */
function scheduleFor(sets, config, now = Date.now()) {
  return rotation.scheduleAt(config, presentKeys(sets), now);
}

/**
 * Marks every set with `inRotation` (on sale in this period) and `rotationEndsAt` (period end)
 * and returns the period. Sets outside the rotation (drafts, archived) are never in it.
 */
function annotate(sets, config, now = Date.now()) {
  const period = scheduleFor(sets, config, now);
  const current = new Set(period.keys);
  for (const s of sets || []) {
    s.inRotation = current.has(s.key);
    s.rotationEndsAt = s.inRotation ? period.endsAt : null;
  }
  return period;
}

/**
 * set key per item id (pieceIds of admin rows win over item.setKey), for items that belong to a
 * rotating set. Used to know which set a piece is sold through.
 */
function pieceIndex(sets) {
  const map = new Map();
  for (const s of sets || []) for (const it of s.items || []) map.set(String(it.id), s.key);
  return map;
}

/**
 * Rotation facts for one moment: { period, onKeys, pieceSet(itemId) -> key|null, allowed(item) }.
 * `allowed` is false only for a piece of a rotating set that is not in this period.
 */
async function snapshot(at = Date.now(), sets = null) {
  const list = sets || (await require("./catalog").getSets());
  const config = await getConfig();
  const period = scheduleFor(list, config, at);
  const onKeys = new Set(period.keys);
  const rotating = new Set(presentKeys(list));
  const index = pieceIndex(list);
  const setOf = (item) => {
    const id = String(item?.id ?? item);
    const key = index.get(id) || (item && typeof item === "object" ? item.setKey : null) || null;
    return key && rotating.has(key) ? key : null;
  };
  return {
    period,
    onKeys,
    setOf,
    allowed: (item) => {
      if (item && typeof item === "object" && item.legacy) return true;
      const key = setOf(item);
      return !key || onKeys.has(key);
    },
  };
}

/** Save an admin edit (already validated). Returns the stored info. */
async function save(config, { actorId = null, reason = null, prev = null } = {}) {
  const info = await getInfo({ fresh: true });
  const row = {
    key: KEY,
    value: rotation.normalizeConfig(config),
    prev_value: prev || info.config,
    version: info.version + 1,
    reason: reason || null,
    updated_by: actorId || null,
    updated_at: new Date().toISOString(),
  };
  await db.one(db.from("shop2_settings").upsert(row, { onConflict: "key" }).select("*").maybeSingle());
  invalidate();
  return getInfo({ fresh: true });
}

module.exports = { KEY, PER_PERIOD: rotation.PER_PERIOD, PERIOD_DAYS: rotation.PERIOD_DAYS, getInfo, getConfig, presentKeys, scheduleFor, annotate, pieceIndex, snapshot, save, invalidate };
