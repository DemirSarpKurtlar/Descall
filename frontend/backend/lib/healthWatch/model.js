"use strict";

/**
 * Sağlık bildirimleri (Dec 2026, owner request: "her 3 saatte bir veri merkezi, backend,
 * frontend sağlıklı mı diye bildirim, devasa bir şey olursa hemen"). Pure rules, no I/O:
 *
 *   observe()     one probe result of a part (database, api, site, storage) -> the part goes
 *                 down after FAIL_TO_DOWN failures in a row and up again after OK_TO_UP
 *                 successes; each change is one event (platformDown / platformRecovered).
 *   digestSlot()  the 3-hour slot (Europe/Istanbul 00, 03, 06 ... 21) a digest is due for.
 *   summarize()   the digest's label vars (state, db, server, site, errors, online) and its
 *                 severity: info when all is well (a quiet push), warning / critical otherwise.
 */

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const ISTANBUL_OFFSET_MS = 3 * HOUR; // UTC+3, no DST
const SLOT_MS = 3 * HOUR;
/** A slot's digest is sent in its first minutes only (a node started later skips it). */
const SLOT_GRACE_MS = 10 * MIN;

const PARTS = Object.freeze(["database", "api", "site", "storage"]);
/** Failed probes in a row before a part counts as down (database probe = 1 / min, the rest = 1 / 2 min). */
const FAIL_TO_DOWN = Object.freeze({ database: 3, api: 2, site: 2, storage: 2 });
const OK_TO_UP = 2;

const DB_SLOW_MS = 800;
const SITE_SLOW_MS = 3000;
const ERRORS_WARN = 100;

function createState() {
  const parts = {};
  for (const p of PARTS) parts[p] = { fails: 0, oks: 0, down: false, firstFailAt: null, downSince: null };
  return { parts };
}

/**
 * One probe of `part` at `at`. Returns the event it causes, or null:
 * { kind: "platformDown" | "platformRecovered", part, minutes }.
 */
function observe(state, part, ok, at) {
  const s = state?.parts?.[part];
  if (!s) return null;
  if (ok) {
    s.fails = 0;
    s.firstFailAt = null;
    if (!s.down) {
      s.oks = 0;
      return null;
    }
    s.oks += 1;
    if (s.oks < OK_TO_UP) return null;
    const minutes = Math.max(1, Math.round((at - (s.downSince ?? at)) / MIN));
    s.down = false;
    s.oks = 0;
    s.downSince = null;
    return { kind: "platformRecovered", part, minutes };
  }
  s.oks = 0;
  if (s.firstFailAt == null) s.firstFailAt = at;
  s.fails += 1;
  if (s.down || s.fails < (FAIL_TO_DOWN[part] || 2)) return null;
  s.down = true;
  s.downSince = s.firstFailAt;
  const minutes = Math.max(1, Math.round((at - s.firstFailAt) / MIN));
  return { kind: "platformDown", part, minutes };
}

function isDown(state, part) {
  return Boolean(state?.parts?.[part]?.down);
}

/** Start (UTC ms) of the Istanbul 3-hour slot `at` falls in. */
function slotStart(at) {
  const local = at + ISTANBUL_OFFSET_MS;
  return Math.floor(local / SLOT_MS) * SLOT_MS - ISTANBUL_OFFSET_MS;
}

/** The slot a digest is due for now, or null (already sent, or past the slot's first minutes). */
function digestSlot(at, lastSentSlot) {
  const slot = slotStart(at);
  if (slot === lastSentSlot) return null;
  if (at - slot > SLOT_GRACE_MS) return null;
  return slot;
}

/**
 * input: { dbMs, breakerOpen, siteOk, siteMs, down: { database, api, site, storage },
 *          staleNodes, serverLevel ("ok" | "warn" | "bad"), errors, online }
 * Unknown numbers (null) never make a part look broken on their own; a database that missed
 * its last probe (dbMs null with dbKnown true) reads "slow" until it is really down.
 */
function summarize(input = {}) {
  const down = input.down || {};
  let db = "ok";
  if (down.database) db = "down";
  // One failed probe is not an outage yet (that takes FAIL_TO_DOWN in a row): "slow".
  else if (input.dbKnown && input.dbMs == null) db = "slow";
  else if (input.breakerOpen) db = "busy";
  else if (Number(input.dbMs) >= DB_SLOW_MS) db = "slow";

  let site = "ok";
  if (down.site || input.siteOk === false) site = "down";
  else if (Number(input.siteMs) >= SITE_SLOW_MS) site = "slow";

  let server = "ok";
  if (down.api || Number(input.staleNodes) > 0) server = "down";
  else if (input.serverLevel === "bad" || down.storage) server = "busy";

  const errors = Math.max(0, Math.round(Number(input.errors) || 0));
  const online = Math.max(0, Math.round(Number(input.online) || 0));

  const anyDown = db === "down" || site === "down" || server === "down" || Boolean(down.storage);
  const anyWarn = db !== "ok" || site !== "ok" || server !== "ok" || errors >= ERRORS_WARN;
  const state = anyDown ? "down" : anyWarn ? "warn" : "ok";
  const severity = state === "down" ? "critical" : state === "warn" ? "warning" : "info";
  return { vars: { state, db, server, site, errors, online }, severity };
}

module.exports = {
  PARTS,
  FAIL_TO_DOWN,
  OK_TO_UP,
  SLOT_MS,
  SLOT_GRACE_MS,
  DB_SLOW_MS,
  SITE_SLOW_MS,
  ERRORS_WARN,
  createState,
  observe,
  isDown,
  slotStart,
  digestSlot,
  summarize,
};
