"use strict";

/**
 * The /admin/overview/fun answer from the two cached reads (lib/adminFun/load.js). Pure.
 * Privacy: the streak league names who writes to whom, so names / avatars of the pairs only go
 * to admins who may open Kullanıcılar ("people"); everyone else gets initials and a colour.
 * No e-mail, no ids of anyone else. The Render / PC race is the owner's (Sunucu Ağı is
 * owner-only), so others get null there.
 */

const M = require("./model");

/** Ideas from the list that have no real data source yet (card shows "Yakında"). */
const SOON = Object.freeze(["guess", "voiceRooms", "serverLeague"]);

function compose({ fast, slow, goal, canNames, isOwner, now = Date.now() }) {
  const f = fast || {};
  const s = slow || {};
  const thermo = f.recent ? M.thermometer({ recent: f.recent, history: s.history, goal, now }) : null;

  let streaks = null;
  if (f.league) {
    const people = f.people || {};
    streaks = {
      active: f.league.active,
      newToday: f.league.newToday,
      atRisk: f.league.atRisk,
      brokenYesterday: f.league.brokenYesterday,
      // Re-timed per request: the cache may be up to a minute old.
      endsInMs: Math.max(0, M.istDayStart(M.addDays(M.istDay(now), 1)) - now),
      names: Boolean(canNames),
      leaders: f.league.leaders.map((l) => ({
        rank: l.rank,
        count: l.count,
        best: l.best,
        risk: l.risk,
        atBest: l.atBest,
        people: [M.pairPerson(people[l.a], l.a, { names: canNames }), M.pairPerson(people[l.b], l.b, { names: canNames })],
      })),
    };
  }

  const welcome = f.recent && f.friends ? (() => {
    const w = M.welcomeRadar(f.recent, f.friends, { now });
    return { day: w.day, lastHour: w.lastHour, lonely: w.lonely };
  })() : null;

  const records = s.records || s.history ? {
    peakOnline: s.records?.peakOnline || null,
    longestCallSec: s.records?.longestCallSec ?? null,
    signupDay: thermo?.record || (s.history?.record?.day ? s.history.record : null),
  } : null;

  return {
    generatedAt: new Date(now).toISOString(),
    fastAt: f.at ? new Date(f.at).toISOString() : null,
    slowAt: s.at ? new Date(s.at).toISOString() : null,
    goal: { value: M.clampGoal(goal), min: M.MIN_GOAL, max: M.MAX_GOAL, canEdit: Boolean(isOwner) },
    thermo,
    heat: s.heat || null,
    streaks,
    cards: {
      records,
      coins: s.coins ? { in: s.coins.in, out: s.coins.out, net: s.coins.net, topReason: s.coins.topReason } : null,
      badges: s.badges || null,
      stories: f.stories || null,
      welcome,
      market: f.market || null,
      race: isOwner ? f.race || null : null,
      timeMachine: s.timeMachine || null,
      signupMap: f.recent ? M.signupCountries(f.recent, { now }) : null,
    },
    soon: [...SOON],
  };
}

module.exports = { compose, SOON };
