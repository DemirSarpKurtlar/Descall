"use strict";

/**
 * Doğum günü morning notices (opsJobs "birthdayNotify"): leader only, skipped while the DB breaker
 * is open, never under NODE_ENV=test. Sleeps until the next 09:00 Istanbul (at most 6 hours per
 * sleep, which costs no database read when it wakes outside the window); a person who opts in
 * during the window wakes it (wake()).
 *
 * One pass (09:00-23:00 Istanbul): people who chose "Arkadaşlar" whose birthday is today
 * (28 Feb also covers 29 Feb outside leap years), then each accepted friend who is not blocked
 * either way, did not mute that birthday (bell), whose DM with the birthday person is not muted
 * and whose chat notification level is not "none": one claim in birthday_notices per
 * (birthday person, friend, day), then one in-app notice + one push (preview off = no name).
 * Bounded: 500 notices a pass; a full pass is followed by the next one a minute later.
 */

const M = require("./model");
const { rt, langOf } = require("./copy");

const MAX_SLEEP_MS = 6 * 3600000;
const MIN_SLEEP_MS = 5000;
const FULL_SLEEP_MS = 60000;
const PER_PASS = 500;

function defaultDeps() {
  return {
    now: () => Date.now(),
    store: require("./store"),
    friendsOf: (id) => require("../dmMessages").listAcceptedFriendIds(String(id)),
    blockedSet: async (id) => {
      try {
        return new Set((await require("../blocking").getBlockedList(String(id))).map(String));
      } catch {
        return new Set();
      }
    },
    isBanned: (id) => {
      try {
        return require("../../runtime/sharedState").bannedUserIds.has(String(id));
      } catch {
        return false;
      }
    },
    isDmMuted: (a, b) => require("../dmConversationPrefs").isMuted(a, b),
    chatLevel: async (userId, peerId) => {
      const np = require("../notifyPrefs");
      return np.allows(await np.levelFor(userId, "dm", peerId), { mention: false });
    },
    io: () => require("../reengage/io").getIo(),
    pushNotification: (io, userId, n) => {
      const { pushNotification } = require("../../socket/handlers");
      if (io && typeof pushNotification === "function") pushNotification(io, userId, n);
    },
    push: (ids, p) => require("../webPush").sendGrowthPush(ids, p),
    splitByPreview: (ids) => require("../pushPreview").splitByPreview(ids),
    log: console,
  };
}

let D = defaultDeps();

function configure(over = {}) {
  D = { ...defaultDeps(), ...over };
}

function nameOf(u) {
  return String(u?.display_name || u?.username || "").trim() || "Descall";
}

/** One pass. Returns { sent, owners, full, outside }. */
async function passOnce({ now = D.now(), limit = PER_PASS } = {}) {
  if (!M.inNoticeWindow(now)) return { sent: 0, owners: 0, full: false, outside: true };
  if (!D.store.ready(now)) return { sent: 0, owners: 0, full: false, notReady: true };
  const day = M.dayKey(now);
  const optedIn = await D.store.visibleOwnerIds();
  if (!optedIn.length) return { sent: 0, owners: 0, full: false };
  const users = await D.store.usersOf(optedIn);
  const owners = optedIn.filter((id) => {
    const u = users.get(id);
    return u && !u.is_banned && !D.isBanned(id) && M.isBirthday(M.parseBirth(u.birth_date), day);
  });
  if (!owners.length) return { sent: 0, owners: 0, full: false };
  const noticed = await D.store.noticedOn(owners, day);
  let sent = 0;
  for (const ownerId of owners) {
    const owner = users.get(ownerId);
    const ownerBlocks = await D.blockedSet(ownerId);
    const friends = ((await D.friendsOf(ownerId)) || []).map(String).filter((id) => id !== ownerId && !ownerBlocks.has(id) && !D.isBanned(id) && !noticed.has(`${ownerId}:${id}`));
    if (!friends.length) continue;
    const [settings, friendUsers] = await Promise.all([D.store.settingsOf(friends), D.store.usersOf(friends)]);
    for (const fid of friends) {
      if (sent >= limit) return { sent, owners: owners.length, full: true };
      const fu = friendUsers.get(fid);
      if (!fu || fu.is_banned) continue;
      if (M.normalizeSettings(settings.get(fid)).mutedIds.includes(ownerId)) continue;
      if ((await D.blockedSet(fid)).has(ownerId)) continue;
      if (await D.isDmMuted(fid, ownerId).catch(() => false)) continue;
      if (!(await D.chatLevel(fid, ownerId).catch(() => true))) continue;
      if (!(await D.store.claimNotice(ownerId, fid, day, now))) continue;
      sent += 1;
      await deliver(fid, fu, owner, day);
    }
  }
  return { sent, owners: owners.length, full: false };
}

async function deliver(friendId, friend, owner, day) {
  const lang = langOf(friend.language);
  const name = nameOf(owner);
  try {
    D.pushNotification(D.io(), friendId, {
      type: "birthday_today",
      title: rt(lang, "todayTitle", { name }),
      body: rt(lang, "todayBody"),
      meta: { ownerId: String(owner.id), username: owner.username || null, day },
    });
  } catch (err) {
    D.log.warn?.("[birthdays] in-app notice failed:", err?.message || err);
  }
  try {
    const split = await D.splitByPreview([friendId]).catch(() => ({ show: [friendId], hide: [] }));
    const base = {
      type: "birthday-today",
      tag: `birthday-${owner.id}-${day}`,
      deepLink: owner.username ? `/direct/${encodeURIComponent(owner.username)}` : "/direct",
      fromId: String(owner.id),
      fromName: owner.username || null,
      avatar: owner.avatar_url || null,
      extra: { ownerId: String(owner.id), day },
    };
    if (split.show?.length) await D.push(split.show, { ...base, texts: (l) => ({ title: rt(l, "todayTitle", { name }), body: rt(l, "todayBody") }) });
    if (split.hide?.length) await D.push(split.hide, { ...base, avatar: null, fromName: null, texts: (l) => ({ title: rt(l, "todayTitlePrivate"), body: rt(l, "todayBody") }) });
  } catch (err) {
    D.log.warn?.("[birthdays] push failed:", err?.message || err);
  }
}

/** How long to sleep after a pass. */
function sleepFor(now = Date.now(), { full = false } = {}) {
  if (full) return FULL_SLEEP_MS;
  // Nothing left (or outside the window): the next 09:00, in steps of at most 6 hours.
  return Math.max(MIN_SLEEP_MS, Math.min(MAX_SLEEP_MS, M.nextMorningMs(now) - now + 1000));
}

let timer = null;
let dueAt = 0;
let started = false;
let job = null;
let running = false;

function schedule(ms) {
  if (!started) return;
  const at = Date.now() + ms;
  if (timer && dueAt <= at) return;
  if (timer) clearTimeout(timer);
  dueAt = at;
  timer = setTimeout(tick, ms);
  timer.unref?.();
}

async function tick() {
  timer = null;
  dueAt = 0;
  if (running) return schedule(MIN_SLEEP_MS);
  const now = Date.now();
  // Outside 09:00-23:00 there is nothing to do: no gate, no read, back to sleep.
  if (!M.inNoticeWindow(now)) return schedule(sleepFor(now));
  if (!job.gate({ leader: true, breaker: true })) return schedule(FULL_SLEEP_MS);
  if (!D.store.ready(now)) {
    job.skip("not_ready");
    return schedule(sleepFor(now));
  }
  running = true;
  let next = sleepFor(now);
  try {
    await job.run(async () => {
      const out = await passOnce({ now: Date.now() });
      next = sleepFor(Date.now(), out);
      if (out.sent) console.log(`[birthdays] ${out.sent} morning notices for ${out.owners} birthdays`);
    }, { onError: (e) => console.warn("[birthdays] notice pass failed:", e?.message || e) });
  } finally {
    running = false;
    schedule(next);
  }
}

/** Someone opted in during the window: run a pass soon. */
function wake(ms = MIN_SLEEP_MS) {
  if (!started) return;
  schedule(Math.max(MIN_SLEEP_MS, Math.min(MAX_SLEEP_MS, Number(ms) || MIN_SLEEP_MS)));
}

function start() {
  if (started || process.env.NODE_ENV === "test") return;
  started = true;
  job = require("../opsJobs").job("birthdayNotify", { everyMs: MAX_SLEEP_MS, where: "leader" });
  schedule(45000);
}

function stop() {
  started = false;
  if (timer) clearTimeout(timer);
  timer = null;
}

module.exports = { MAX_SLEEP_MS, PER_PASS, configure, passOnce, sleepFor, wake, start, stop };
