"use strict";

/**
 * DM serisi notices. A leader-only minute sweeper (never under NODE_ENV=test, skipped while the
 * DB breaker is open):
 *  - from 21:00 Istanbul: "bitmek üzere" to the people of a chain that is alive but not done today
 *    (only the ones who have not written yet), claimed once per pair per day in SQL;
 *  - 09:00-23:00 Istanbul: chains that broke at midnight are booked (restore window) and the two
 *    people hear about it once. A break at night waits for the morning (the list shows it lazily).
 * Each person gets at most one push of a kind per sweep (their longest chain); everyone else of
 * that sweep still gets the in-app event. Settings: dm_streak_users.notify_risk / notify_break.
 */

const M = require("./model");
const { COPY } = require("../../i18n/dmStreaks");

const LANGS = Object.freeze(["tr", "en", "de", "es", "fr", "pt-BR", "ru"]);
const BREAK_FROM_HOUR = 9;
const BREAK_TO_HOUR = 23;
const MIN_BREAK_NOTICE = 3; // a 1-2 day chain breaking is not worth a push

function langOf(lang) {
  const l = String(lang || "").trim();
  if (LANGS.includes(l)) return l;
  const base = l.slice(0, 2).toLowerCase();
  if (base === "pt") return "pt-BR";
  return LANGS.includes(base) ? base : "tr";
}

function rt(lang, key, vars = {}) {
  const entry = COPY[key];
  if (!entry) return key;
  const text = entry[langOf(lang)] ?? entry.en;
  return String(text).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

function deps(over = {}) {
  return {
    db: over.db || (() => require("../../db/supabase")),
    push: over.push || ((ids, p) => require("../webPush").sendGrowthPush(ids, p)),
    emit: over.emit || require("../reengage/io").emitToUser,
    log: over.log || console,
  };
}

async function usersByIds(ids, d) {
  const list = [...new Set(ids.map(String))];
  const out = new Map();
  if (!list.length) return out;
  const { data } = await d.db().from("users").select("id, username, display_name, avatar_url").in("id", list);
  for (const u of data || []) out.set(String(u.id), u);
  return out;
}

async function prefsByIds(ids, d) {
  const out = new Map();
  const list = [...new Set(ids.map(String))];
  if (!list.length) return out;
  const { data, error } = await d.db().from("dm_streak_users").select("user_id, notify_risk, notify_break").in("user_id", list);
  if (error) return out;
  for (const r of data || []) out.set(String(r.user_id), r);
  return out;
}

function nameOf(u) {
  return (u && (u.display_name || u.username)) || "";
}

/** Keep each person's longest chain: [{ to, peer, count, ... }] -> Map(to -> entry). */
function bestPerPerson(entries) {
  const out = new Map();
  for (const e of entries) {
    const cur = out.get(e.to);
    if (!cur || e.count > cur.count) out.set(e.to, e);
  }
  return out;
}

async function safePush(d, ids, p) {
  try {
    await d.push(ids, p);
  } catch (e) {
    d.log.warn("[dm-streak] push failed:", e?.message || e);
  }
}

/** "Bitmek üzere": claim today's at-risk pairs, tell the people who have not written yet. */
async function sweepRisk({ now = Date.now(), limit = 300 } = {}, opts = {}) {
  const d = deps(opts);
  const day = M.istDay(now);
  const { data, error } = await d.db().rpc("dm_streak_claim_risk", { p_today: day, p_limit: limit });
  if (error || !Array.isArray(data) || !data.length) return 0;
  const entries = [];
  for (const r of data) {
    if (!r.aToday) entries.push({ to: String(r.userA), peer: String(r.userB), count: r.count });
    if (!r.bToday) entries.push({ to: String(r.userB), peer: String(r.userA), count: r.count });
  }
  const best = bestPerPerson(entries);
  const [users, prefs] = await Promise.all([usersByIds(entries.flatMap((e) => [e.to, e.peer]), d), prefsByIds([...best.keys()], d)]);
  let sent = 0;
  for (const e of entries) d.emit(e.to, "dm:streak:risk", { peerId: e.peer, count: e.count });
  for (const [to, e] of best) {
    if (prefs.get(to)?.notify_risk === false) continue;
    const peer = users.get(e.peer) || { id: e.peer };
    const name = nameOf(peer);
    await safePush(d, [to], {
      type: "dm-streak-risk",
      fromId: e.peer,
      fromName: name,
      avatar: peer.avatar_url || null,
      tag: `dm-streak-risk-${e.peer}`,
      deepLink: `/?dm=${encodeURIComponent(e.peer)}`,
      texts: (l) => ({ title: rt(l, "riskTitle", { name, count: e.count }), body: rt(l, "riskBody") }),
    });
    sent += 1;
  }
  return sent;
}

/** Midnight breaks: book them and tell both people (once). */
async function sweepBreaks({ now = Date.now(), limit = 300 } = {}, opts = {}) {
  const d = deps(opts);
  const day = M.istDay(now);
  const { data, error } = await d.db().rpc("dm_streak_claim_breaks", { p_today: day, p_limit: limit });
  if (error || !Array.isArray(data) || !data.length) return 0;
  const entries = [];
  for (const r of data) {
    if (r.active === false) continue;
    const base = { count: r.count, restoreUntil: r.restoreUntil };
    entries.push({ ...base, to: String(r.userA), peer: String(r.userB) });
    entries.push({ ...base, to: String(r.userB), peer: String(r.userA) });
  }
  for (const e of entries) d.emit(e.to, "dm:streak:broken", { peerId: e.peer, count: e.count, restoreUntil: e.restoreUntil });
  const best = bestPerPerson(entries.filter((e) => e.count >= MIN_BREAK_NOTICE));
  if (!best.size) return 0;
  const [users, prefs] = await Promise.all([usersByIds([...best.values()].map((e) => e.peer), d), prefsByIds([...best.keys()], d)]);
  let sent = 0;
  for (const [to, e] of best) {
    if (prefs.get(to)?.notify_break === false) continue;
    const peer = users.get(e.peer) || { id: e.peer };
    const name = nameOf(peer);
    await safePush(d, [to], {
      type: "dm-streak-break",
      fromId: e.peer,
      fromName: name,
      avatar: peer.avatar_url || null,
      tag: `dm-streak-break-${e.peer}`,
      deepLink: `/?dm=${encodeURIComponent(e.peer)}`,
      texts: (l) => ({ title: rt(l, "breakTitle", { name, count: e.count }), body: rt(l, "breakBody") }),
    });
    sent += 1;
  }
  return sent;
}

/** Someone restored the chain: tell the other person. */
async function notifyRestored({ by, to, count }, opts = {}) {
  const d = deps(opts);
  const users = await usersByIds([by], d);
  const who = users.get(String(by)) || { id: by };
  const name = nameOf(who);
  await safePush(d, [String(to)], {
    type: "dm-streak-restored",
    fromId: String(by),
    fromName: name,
    avatar: who.avatar_url || null,
    tag: `dm-streak-restored-${by}`,
    deepLink: `/?dm=${encodeURIComponent(String(by))}`,
    texts: (l) => ({ title: rt(l, "restoredTitle", { name }), body: rt(l, "restoredBody", { count }) }),
  });
}

/** One minute tick: risk from 21:00, breaks in the day hours. */
async function tick({ now = Date.now() } = {}, opts = {}) {
  const hour = M.istHour(now);
  const out = { risk: 0, breaks: 0 };
  if (!require("./index").ready(now)) return out;
  if (hour >= BREAK_FROM_HOUR && hour < BREAK_TO_HOUR) out.breaks = await sweepBreaks({ now }, opts);
  if (hour >= M.RISK_PUSH_HOUR) out.risk = await sweepRisk({ now }, opts);
  return out;
}

let timer = null;
function startSweeper() {
  if (timer || process.env.NODE_ENV === "test") return;
  timer = setInterval(() => {
    try {
      const cluster = require("../cluster");
      if (typeof cluster.isLeader === "function" && !cluster.isLeader()) return;
      if (require("../dbLoad/dbBreaker").breaker.isOpen()) return;
    } catch {
      /* single node */
    }
    tick().catch((e) => console.warn("[dm-streak] sweep failed:", e?.message || e));
  }, 60_000);
  timer.unref?.();
}

module.exports = { LANGS, rt, langOf, sweepRisk, sweepBreaks, notifyRestored, tick, startSweeper, bestPerPerson };
