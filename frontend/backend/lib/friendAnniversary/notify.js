"use strict";

/**
 * Arkadaşlık yıl dönümü morning notice: one per pair per year, at 09:00 Istanbul (or later that
 * day, until 22:00, when no leader was up at 09:00). Leader only, skipped while the DB breaker is
 * open, never under NODE_ENV=test (FRIEND_ANNIVERSARY_NOTICES=off disables it). Between runs it
 * sleeps until the next 09:00 without touching the database: the minute ticker only compares the
 * clock with nextCheckAt.
 *
 * A pair is claimed once per milestone in friend_anniversary_notices (unique user_a, user_b, key)
 * so two nodes or a restart never send it twice; before the migration nothing is sent.
 * Each side gets socket `friend:anniversary` (the in-app "Sohbeti aç / Sonra" card) and a push,
 * unless that person turned "Sabah bildirimi" or the cards off, muted the DM (old mute switch or
 * the per-chat level "none") or a block stands either way. The push carries names only.
 */

const M = require("./model");
const store = require("./index");
const { rt, yearsPhrase, langOf } = require("../../i18n/friendAnniversary");

const PAGE = 1000;
const MAX_PAGES = 200;
const MAX_CLAIMS = 2000;

function defaults() {
  return {
    db: () => require("../../db/supabase"),
    now: () => Date.now(),
    emit: (userId, ev, payload) => require("../reengage/io").emitToUser(userId, ev, payload),
    push: (ids, p) => require("../webPush").sendGrowthPush(ids, p),
    isMuted: (a, b) => require("../dmConversationPrefs").isMuted(a, b),
    level: (a, b) => require("../notifyPrefs").levelFor(a, "dm", b),
    isBlocked: (a, b) => require("../blocking").isBlockedEitherWay(a, b),
    log: console,
  };
}

let D = defaults();
function configure(over = {}) {
  D = { ...defaults(), ...over };
}

/** Pairs with a year milestone today: [{ a, b, ms }] (a < b), from a paged friendships scan. */
async function duePairs(day) {
  const out = new Map();
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const from = page * PAGE;
    const { data, error } = await D.db()
      .from("friendships")
      .select("user_id, friend_id, created_at")
      .eq("status", "accepted")
      .order("created_at", { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new Error("friendships scan failed");
    const rows = data || [];
    for (const r of rows) {
      if (!r?.user_id || !r?.friend_id || !r.created_at) continue;
      const ms = M.milestoneOn(M.istDay(r.created_at), day);
      if (!ms || ms.kind !== "year") continue;
      const [a, b] = M.pairOf(r.user_id, r.friend_id);
      if (!out.has(`${a}|${b}`)) out.set(`${a}|${b}`, { a, b, ms });
    }
    if (rows.length < PAGE) break;
  }
  return [...out.values()];
}

/** true = this node claimed it, false = already sent, null = table missing. */
async function claim(pair, day) {
  const { error } = await D.db()
    .from("friend_anniversary_notices")
    .insert({ user_a: pair.a, user_b: pair.b, key: pair.ms.key, day });
  if (!error) return true;
  if (String(error.code) === "23505") return false;
  if (store.isMissing(error, "friend_anniversary_notices")) return null;
  throw new Error("claim failed");
}

async function usersByIds(ids) {
  const out = new Map();
  const list = [...new Set(ids.map(String))];
  if (!list.length) return out;
  const { data } = await D.db().from("users").select("id, username, display_name, avatar_url, language").in("id", list);
  for (const u of data || []) out.set(String(u.id), u);
  return out;
}

const nameOf = (u) => (u && (u.display_name || u.username)) || "";

async function quiet(to, peer) {
  try {
    if (await D.isMuted(to, peer)) return true;
    if ((await D.level(to, peer)) === "none") return true;
  } catch {
    /* unknown = allowed */
  }
  return false;
}

/** Tell one side. Returns whether anything was sent. */
async function tellSide({ to, peer, ms, day, users, settings }) {
  const s = settings.get(to) || M.normalizeSettings(null);
  if (!s.notify || !s.cards) return false;
  if (await quiet(to, peer)) return false;
  const who = users.get(peer) || { id: peer };
  const name = nameOf(who);
  D.emit(to, "friend:anniversary", { peerId: peer, key: ms.key, kind: ms.kind, n: ms.n, day, at: new Date(D.now()).toISOString() });
  try {
    await D.push([to], {
      type: "friend-anniversary",
      fromId: peer,
      fromName: name,
      avatar: who.avatar_url || null,
      tag: `friend-anniversary-${peer}`,
      deepLink: `/?dm=${encodeURIComponent(peer)}`,
      texts: (lang) => {
        const years = yearsPhrase(langOf(lang), ms.n);
        return { title: rt(lang, "title", { name, years }), body: rt(lang, "body", { n: ms.n, years }) };
      },
    });
  } catch (e) {
    D.log.warn("[friend-anniversary] push failed:", e?.message || e);
  }
  return true;
}

/** One sweep for `now`'s Istanbul day. { ready, due, claimed, sent }. */
async function sweep({ now = D.now() } = {}) {
  const day = M.istDay(now);
  const pairs = await duePairs(day);
  const out = { ready: true, due: pairs.length, claimed: 0, sent: 0 };
  for (const pair of pairs.slice(0, MAX_CLAIMS)) {
    const got = await claim(pair, day);
    if (got === null) return { ...out, ready: false };
    if (!got) continue;
    out.claimed += 1;
    let blocked = false;
    try {
      blocked = Boolean(await D.isBlocked(pair.a, pair.b));
    } catch {
      blocked = true;
    }
    if (blocked) continue;
    const [users, settings] = await Promise.all([usersByIds([pair.a, pair.b]), store.settingsOf([pair.a, pair.b])]);
    for (const [to, peer] of [[pair.a, pair.b], [pair.b, pair.a]]) {
      if (await tellSide({ to, peer, ms: pair.ms, day, users, settings })) out.sent += 1;
    }
  }
  return out;
}

let timer = null;
let nextCheckAt = 0;
let doneDay = null;
let running = false;

async function tick(job) {
  const now = D.now();
  if (now < nextCheckAt) return; // asleep: no database read
  if (!M.inNoticeWindow(now)) {
    nextCheckAt = M.nextNoticeAt(now, { doneDay });
    return;
  }
  if (job && !job.gate({ leader: true, breaker: true })) return;
  if (running) return job?.skip("busy");
  running = true;
  try {
    const run = () => sweep({ now });
    const res = job ? await job.run(run, { onError: (e) => D.log.warn("[friend-anniversary] sweep failed:", e?.message || e) }) : await run();
    if (res && res.ready !== false) {
      doneDay = M.istDay(now);
      nextCheckAt = M.nextNoticeAt(now, { doneDay });
    } else if (res && res.ready === false) {
      nextCheckAt = now + 10 * 60000; // migration not applied: look again in 10 minutes
    }
  } finally {
    running = false;
  }
}

function startSweeper() {
  if (timer || process.env.NODE_ENV === "test" || process.env.FRIEND_ANNIVERSARY_NOTICES === "off") return;
  // Runs once a day: the registry's "late" check is scaled to that (3 days + 1 minute).
  const job = require("../opsJobs").job("friendAnniversaryNotify", { everyMs: M.DAY_MS, where: "leader" });
  timer = setInterval(() => {
    tick(job).catch((e) => D.log.warn("[friend-anniversary] tick failed:", e?.message || e));
  }, 60_000);
  timer.unref?.();
}

module.exports = {
  configure,
  duePairs,
  claim,
  sweep,
  tick,
  startSweeper,
  __state: () => ({ nextCheckAt, doneDay }),
  __reset: () => {
    nextCheckAt = 0;
    doneDay = null;
    running = false;
  },
};
