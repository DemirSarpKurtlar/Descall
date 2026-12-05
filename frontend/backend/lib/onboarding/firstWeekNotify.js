"use strict";

/**
 * "İlk gün planı" notifications: a team-link join (to the inviter and the pair) and the evening
 * voice reminder 15 minutes before (both people). In-app = socket event (the Başla page shows
 * its own toast in the reader's language); push = lib/webPush.sendGrowthPush (web, Android,
 * iPhone) where the account has a subscription. The reminder sweeper runs once a minute on the
 * leader node and claims each plan (reminded_at) before it sends, so a plan reminds once.
 */

const { COPY } = require("../../i18n/firstWeek");
const fw = require("./firstWeek");
const fws = require("./firstWeekStore");

const LANGS = Object.freeze(["tr", "en", "de", "es", "fr", "pt-BR", "ru"]);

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
  const text = entry[langOf(lang)] ?? entry.tr;
  return String(text).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

function nameOf(u) {
  return (u && (u.display_name || u.displayName || u.username)) || "";
}

function emit(io, userId, event, payload) {
  try {
    io?.to?.(`user:${userId}`)?.emit?.(event, payload);
  } catch {
    /* best effort */
  }
}

async function push(userIds, p) {
  try {
    await require("../webPush").sendGrowthPush(userIds, p);
  } catch (err) {
    console.warn("[first-week] push failed:", err?.message || err);
  }
}

/** Someone came through a team link: tell the inviter and the pair (in-app + push). */
async function notifyJoined({ io, invitee, inviterId, pairId }) {
  const who = { id: String(invitee.id), username: invitee.username || null, displayName: invitee.display_name || null, avatarUrl: invitee.avatar_url || null };
  const to = [inviterId, pairId].filter(Boolean).map(String);
  for (const id of to) {
    require("./store").bumpRowGen(id);
    emit(io, id, "onboarding:team", { kind: "joined", who });
  }
  if (!to.length) return;
  const name = nameOf(invitee);
  await push(to, {
    type: "first-week-team",
    fromId: who.id,
    fromName: name,
    avatar: who.avatarUrl,
    tag: `fw-team-${who.id}`,
    deepLink: "/direct",
    texts: (l) => ({ title: rt(l, "joinedTitle", { name }), body: rt(l, "joinedBody", {}) }),
  });
}

function hhmm(startsAt) {
  const d = new Date(Date.parse(startsAt) + 3 * 3600_000);
  return `${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
}

/** One sweep: send every due reminder once. Returns the number of people reminded. */
async function sweepReminders({ io = null, now = Date.now() } = {}) {
  const plans = await fws.duePlans(now);
  let sent = 0;
  for (const plan of plans) {
    const due = fw.dueReminders(plan, now);
    if (!due.length) continue;
    if (!(await fws.claimReminder(plan.pair_key))) continue;
    const users = await fws.usersByIds([plan.user_a, plan.user_b]);
    const time = hhmm(plan.starts_at);
    for (const { userId, otherId } of due) {
      const other = users.get(String(otherId)) || { id: otherId };
      const me = users.get(String(userId)) || {};
      const name = nameOf(other);
      emit(io, userId, "onboarding:plan-reminder", {
        time,
        startsAt: plan.starts_at,
        with: { id: String(other.id), username: other.username || null, displayName: other.display_name || null, avatarUrl: other.avatar_url || null },
      });
      await push([userId], {
        type: "first-week-voice",
        fromId: String(other.id),
        fromName: name,
        avatar: other.avatar_url || null,
        tag: `fw-voice-${plan.pair_key}`,
        deepLink: `/?dm=${encodeURIComponent(String(other.id))}`,
        texts: (l) => ({ title: rt(l || me.language, "remindTitle", { time }), body: rt(l || me.language, "remindBody", { name }) }),
      });
      sent += 1;
    }
  }
  return sent;
}

let timer = null;
/** Start the minute sweeper (server.js, never under NODE_ENV=test). Leader only, breaker-aware. */
function startReminderSweeper({ getIo }) {
  if (timer || process.env.NODE_ENV === "test") return;
  timer = setInterval(() => {
    try {
      const cluster = require("../cluster");
      if (typeof cluster.isLeader === "function" && !cluster.isLeader()) return;
      if (require("../dbLoad/dbBreaker").breaker.isOpen()) return;
    } catch {
      /* single node */
    }
    sweepReminders({ io: getIo?.() }).catch((err) => console.warn("[first-week] sweep failed:", err?.message || err));
  }, 60_000);
  timer.unref?.();
}

module.exports = { LANGS, rt, langOf, notifyJoined, sweepReminders, startReminderSweeper, hhmm };
