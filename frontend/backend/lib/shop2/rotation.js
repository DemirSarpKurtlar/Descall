"use strict";

/**
 * Market 2.0 set rotation (owner rule, Dec 2026; layout draft C "Büyük vitrin + sıra
 * göstergesi"): only PER_PERIOD (2) sets are on sale at a time. Every PERIOD_DAYS (21) days, at
 * 00:00 Europe/Istanbul on a Monday, the next sets of the order come. Every other set is neither
 * shown in the Sets tab nor sold (set buy, single piece, storefront card, night market card,
 * gift, classic direct sale); pieces people own stay in the inventory and stay equippable.
 *
 * Pure: no clock, no database. lib/shop2/rotationStore.js reads the stored config
 * (shop2_settings key "set_rotation") and applies it; the server checks every purchase against
 * the same `scheduleAt` the API shows.
 *
 * Model. `order` is a cyclic queue of set keys. `skip` keys never come; `pins` (at most
 * PER_PERIOD - 1) take one slot in every period until unpinned; the rest of the queue (the
 * "stream") moves `slots = PER_PERIOD - pins.length` sets per period. `base` says which stream
 * position was current in which period: position(k) = base.pos + (k - base.period) * slots
 * (mod stream length). An admin save stores the order as shown, starting with the current
 * period, and sets base = { period: now, pos: 0 }, so saving an unchanged list never moves
 * anything and the current pair only changes when the admin puts other sets first.
 * Keys that are not in the catalog are left out (the order may name sets another branch adds
 * later); catalog sets missing from the order join at its end.
 *
 * Period index k counts whole periods since ANCHOR_DAY; before the anchor it is 0, so the first
 * period is already current from the release until ANCHOR_DAY + 21 days.
 */

const time = require("./time");

const PERIOD_DAYS = 21;
const PER_PERIOD = 2;
/** Monday 7 Dec 2026, 00:00 Istanbul (21:00 UTC on the 6th). Every period starts on a Monday. */
const ANCHOR_DAY = "2026-12-07";
const ANCHOR_MS = time.dayStartMs(ANCHOR_DAY);
const PERIOD_MS = PERIOD_DAYS * time.DAY_MS;
const KEY_RE = /^[a-z0-9][a-z0-9-]{1,40}$/;
const MAX_KEYS = 200;

/**
 * Default order (owner may reorder in Yönetici Paneli › Mağaza › Satış düzeni). Pairs mix a new
 * set with an older one and keep look-alikes apart; the first pair is the one the owner saw in
 * docs/design/shop-sets-v2/rotation.png, winter sets land around New Year, tulips in April.
 */
const DEFAULT_ORDER = Object.freeze([
  "derin-isilti", "kapadokya-safagi", //  1: 7 Dec 2026
  "kar-feneri", "yildiz-tozu", //         2: 28 Dec
  "saat-dislisi", "gece-limani", //       3: 18 Jan 2027
  "piksel-kale", "kor-bahcesi", //        4: 8 Feb
  "buzul-sessizligi", "altin-hasat", //   5: 1 Mar
  "kiraz-alacasi", "mor-sis", //          6: 22 Mar
  "lale-cini", "kuzey-isigi", //          7: 12 Apr
  "bakir-kervan", "zumrut-orman", //      8: 3 May
  "orkide-sisi", "kum-saati", //          9: 24 May
  "neon-sahil", "inci-kiyisi", //        10: 14 Jun
  "gece-mercani", "firtina-cekirdegi", // 11: 5 Jul
  "neon-carsi", "lav-akisi", //          12: 26 Jul
]);
const DEFAULT_RANK = new Map(DEFAULT_ORDER.map((k, i) => [k, i]));

function cleanKeys(list, max = MAX_KEYS) {
  const out = [];
  const seen = new Set();
  for (const raw of Array.isArray(list) ? list : []) {
    const k = typeof raw === "string" ? raw.trim() : "";
    if (!KEY_RE.test(k) || seen.has(k)) continue;
    seen.add(k);
    out.push(k);
    if (out.length >= max) break;
  }
  return out;
}

function intOr(v, d) {
  const n = Number(v);
  return Number.isInteger(n) ? n : d;
}

/** Stored config, cleaned (unknown keys are kept: they may arrive in the catalog later). */
function normalizeConfig(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const order = Array.isArray(r.order) ? cleanKeys(r.order) : null;
  const skip = cleanKeys(r.skip);
  const pins = cleanKeys(r.pins, PER_PERIOD - 1).filter((k) => !skip.includes(k));
  const b = r.base && typeof r.base === "object" ? r.base : {};
  return {
    order: order && order.length ? order : null,
    skip,
    pins,
    base: { period: Math.max(0, intOr(b.period, 0)), pos: Math.max(0, intOr(b.pos, 0)) },
  };
}

function defaultConfig() {
  return normalizeConfig({});
}

/** Sort for catalog keys the order does not name: default order first, then by name. */
function byDefaultRank(a, b) {
  const ra = DEFAULT_RANK.has(a) ? DEFAULT_RANK.get(a) : Infinity;
  const rb = DEFAULT_RANK.has(b) ? DEFAULT_RANK.get(b) : Infinity;
  if (ra !== rb) return ra - rb;
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * The full list for `present` catalog keys: the stored (or default) order without keys the
 * catalog lacks, then present keys it does not name. Skipped and pinned keys keep their place.
 */
function effectiveOrder(config, present) {
  const have = new Set(cleanKeys([...(present || [])]));
  const base = (config && config.order) || DEFAULT_ORDER;
  const list = base.filter((k) => have.has(k));
  const named = new Set(list);
  const extra = [...have].filter((k) => !named.has(k)).sort(byDefaultRank);
  return [...list, ...extra];
}

/** Period index at `now` (0 before the anchor). */
function periodIndex(now) {
  const t = time.ms(now);
  if (t == null || t < ANCHOR_MS) return 0;
  return Math.floor((t - ANCHOR_MS) / PERIOD_MS);
}

function periodBounds(k) {
  const startMs = ANCHOR_MS + k * PERIOD_MS;
  return { startMs, endMs: startMs + PERIOD_MS };
}

function mod(a, n) {
  return ((a % n) + n) % n;
}

/** Stream, pins and slots of a config for the present keys. */
function plan(config, present) {
  const cfg = config || defaultConfig();
  const list = effectiveOrder(cfg, present);
  const inList = new Set(list);
  const skip = new Set(cfg.skip.filter((k) => inList.has(k)));
  const pins = cfg.pins.filter((k) => inList.has(k) && !skip.has(k)).slice(0, PER_PERIOD - 1);
  const pinSet = new Set(pins);
  const stream = list.filter((k) => !skip.has(k) && !pinSet.has(k));
  const slots = PER_PERIOD - pins.length;
  return { cfg, list, skip, pins, stream, slots };
}

/**
 * Sets of period `k`: { index, number, count, keys, startsAt, endsAt, startMs, endMs }.
 * `number` is the 1-based position of the period in one pass through the stream, `count` the
 * periods one pass takes ("Dönem 3 / 12").
 */
function periodOf(p, k) {
  const { startMs, endMs } = periodBounds(k);
  const n = p.stream.length;
  const keys = [...p.pins];
  let number = 1;
  let count = 1;
  let pos = 0;
  if (n > 0) {
    pos = mod(p.cfg.base.pos + (k - p.cfg.base.period) * p.slots, n);
    for (let j = 0; j < Math.min(p.slots, n); j += 1) keys.push(p.stream[(pos + j) % n]);
    count = Math.max(1, Math.ceil(n / p.slots));
    number = Math.min(count, Math.floor(pos / p.slots) + 1);
  }
  return { index: k, number, count, keys, pos, startMs, endMs, startsAt: time.iso(startMs), endsAt: time.iso(endMs) };
}

/** What is on sale at `now`. */
function scheduleAt(config, present, now) {
  return periodOf(plan(config, present), periodIndex(now));
}

/** The current period and the next `ahead` ones (admin schedule; users never see the future). */
function upcoming(config, present, now, ahead = null) {
  const p = plan(config, present);
  const k0 = periodIndex(now);
  const first = periodOf(p, k0);
  const n = ahead == null ? first.count : Math.max(1, ahead);
  const out = [];
  for (let i = 0; i < n; i += 1) out.push(periodOf(p, k0 + i));
  return out;
}

/**
 * The list the admin edits: the queue from the current period's first set on, then pinned and
 * skipped sets (they are not part of the queue).
 */
function rotatedOrder(config, present, now) {
  const p = plan(config, present);
  const inStream = new Set(p.stream);
  const rest = p.list.filter((k) => !inStream.has(k));
  if (!p.stream.length) return rest;
  const cur = periodOf(p, periodIndex(now));
  return [...p.stream.slice(cur.pos), ...p.stream.slice(0, cur.pos), ...rest];
}

/**
 * Config from an admin edit: `order` as shown (its first queue sets are on sale from now on),
 * `skip`, `pins`. Keys outside `known` are dropped, known keys the order misses are appended.
 * With `prev` (the config in force) the period number ("Dönem 3 / 12") carries on instead of
 * starting again at 1: the queue is stored rotated so the new head sits where the old one was.
 */
function fromAdmin(input, known, now, prev = null) {
  const allowed = new Set(cleanKeys([...(known || [])]));
  const order = cleanKeys(input?.order).filter((k) => allowed.has(k));
  for (const k of [...allowed].sort(byDefaultRank)) if (!order.includes(k)) order.push(k);
  const skip = cleanKeys(input?.skip).filter((k) => allowed.has(k));
  const pins = cleanKeys(input?.pins).filter((k) => allowed.has(k) && !skip.includes(k)).slice(0, PER_PERIOD - 1);
  const out = new Set([...skip, ...pins]);
  const stream = order.filter((k) => !out.has(k));
  const slots = PER_PERIOD - pins.length;
  let pos = 0;
  if (prev && stream.length) {
    pos = (scheduleAt(prev, [...allowed], now).number - 1) * slots;
    if (pos >= stream.length) pos = 0;
  }
  const stored = pos ? [...stream.slice(stream.length - pos), ...stream.slice(0, stream.length - pos)] : stream;
  return normalizeConfig({
    order: [...stored, ...order.filter((k) => out.has(k))],
    skip,
    pins,
    base: { period: periodIndex(now), pos },
  });
}

/** Why an admin config cannot be saved, or null. */
function validate(config, present) {
  const raw = config || defaultConfig();
  if (raw.pins.length > PER_PERIOD - 1) return "rotation_too_many_pins";
  const p = plan(raw, present);
  if (p.stream.length + p.pins.length < Math.min(PER_PERIOD, p.list.length)) return "rotation_too_few";
  return null;
}

/** Same schedule? (true when only cosmetic list changes were made). */
function sameKeys(a, b) {
  const x = [...(a || [])].sort();
  const y = [...(b || [])].sort();
  return x.length === y.length && x.every((k, i) => k === y[i]);
}

module.exports = {
  PERIOD_DAYS,
  PER_PERIOD,
  ANCHOR_DAY,
  ANCHOR_MS,
  PERIOD_MS,
  DEFAULT_ORDER,
  cleanKeys,
  normalizeConfig,
  defaultConfig,
  effectiveOrder,
  periodIndex,
  periodBounds,
  plan,
  periodOf,
  scheduleAt,
  upcoming,
  rotatedOrder,
  fromAdmin,
  validate,
  sameKeys,
};
