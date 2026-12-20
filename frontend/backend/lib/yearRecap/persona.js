"use strict";

/**
 * Descall Yılın: the "Descall kişiliğin" label (draft A slide 11). Pure rules, no I/O
 * (tested by persona.selftest.cjs).
 *
 *   personaFor(recap) -> { key, vars, runnerUp }
 *
 * Every rule reads only the person's own normalised recap numbers (lib/yearRecap/model.js
 * buildRecap) and returns a score in 0..1 when it applies, else 0. The highest score wins, the
 * second one is the "... yakın" chip; "explorer" is the fallback that always applies a little.
 * Ties break by the order below, so the same numbers always give the same label.
 */

const KEYS = Object.freeze(["night", "morning", "talker", "voice", "loyal", "community", "reactor", "weekend", "explorer"]);

const clamp01 = (x) => Math.max(0, Math.min(1, Number(x) || 0));
const sum = (a) => (Array.isArray(a) ? a.reduce((s, v) => s + (Number(v) || 0), 0) : 0);

/** Share (0..100) of the activity of hours [from, to) (wraps past midnight). */
function hourShare(hours, from, to) {
  const total = sum(hours);
  if (!total) return 0;
  let part = 0;
  for (let i = 0; i < 24; i += 1) {
    const inside = from <= to ? i >= from && i < to : i >= from || i < to;
    if (inside) part += Number(hours[i]) || 0;
  }
  return Math.round((part / total) * 100);
}

/** Share (0..100) of Saturday + Sunday in an ISO week array (Mon..Sun). */
function weekendShare(week) {
  const total = sum(week);
  if (!total) return 0;
  return Math.round((((Number(week[5]) || 0) + (Number(week[6]) || 0)) / total) * 100);
}

const RULES = [
  {
    key: "night",
    score(r) {
      const pct = hourShare(r.hours, 22, 4);
      return pct >= 30 ? { s: clamp01(0.55 + (pct - 30) / 60), vars: { pct } } : null;
    },
  },
  {
    key: "morning",
    score(r) {
      const pct = hourShare(r.hours, 5, 10);
      return pct >= 25 ? { s: clamp01(0.5 + (pct - 25) / 60), vars: { pct } } : null;
    },
  },
  {
    key: "talker",
    score(r) {
      const perDay = r.activeDays ? r.msg.total / r.activeDays : 0;
      const top = r.ranks?.msgPct;
      if (r.msg.total < 1000 && !(top && top <= 10)) return null;
      const s = Math.max(clamp01(perDay / 120), top ? clamp01(1 - top / 40) : 0);
      return s >= 0.3 ? { s: clamp01(0.35 + s * 0.6), vars: { n: r.msg.total } } : null;
    },
  },
  {
    key: "voice",
    score(r) {
      const perDay = r.activeDays ? r.voice.minutes / r.activeDays : 0;
      if (r.voice.minutes < 600) return null;
      const s = clamp01(perDay / 90);
      return s >= 0.3 ? { s: clamp01(0.35 + s * 0.6), vars: { n: r.voice.minutes } } : null;
    },
  },
  {
    key: "loyal",
    score(r) {
      const d = r.streak?.days || 0;
      return d >= 30 ? { s: clamp01(0.45 + (d - 30) / 200), vars: { n: d } } : null;
    },
  },
  {
    key: "community",
    score(r) {
      const n = r.servers?.joined || 0;
      return n >= 5 ? { s: clamp01(0.4 + (n - 5) / 30), vars: { n } } : null;
    },
  },
  {
    key: "reactor",
    score(r) {
      const n = r.reactions?.[0]?.n ? sum(r.reactions.map((x) => x.n)) : 0;
      return n >= 300 ? { s: clamp01(0.35 + (n - 300) / 3000), vars: { n } } : null;
    },
  },
  {
    key: "weekend",
    score(r) {
      const pct = weekendShare(r.week);
      return pct >= 40 ? { s: clamp01(0.4 + (pct - 40) / 60), vars: { pct } } : null;
    },
  },
  {
    key: "explorer",
    score(r) {
      return { s: 0.2, vars: { n: r.activeDays || 0 } };
    },
  },
];

function personaFor(recap) {
  const r = recap || {};
  const safe = {
    hours: Array.isArray(r.hours) ? r.hours : [],
    week: Array.isArray(r.week) ? r.week : [],
    activeDays: Number(r.activeDays) || 0,
    msg: { total: Number(r.msg?.total) || 0 },
    voice: { minutes: Number(r.voice?.minutes) || 0 },
    streak: r.streak || null,
    servers: r.servers || null,
    reactions: Array.isArray(r.reactions) ? r.reactions : [],
    ranks: r.ranks || null,
  };
  const hits = [];
  RULES.forEach((rule, order) => {
    const out = rule.score(safe);
    if (out && out.s > 0) hits.push({ key: rule.key, s: out.s, vars: out.vars || {}, order });
  });
  hits.sort((a, b) => b.s - a.s || a.order - b.order);
  const [first, second] = hits;
  return { key: first.key, vars: first.vars, runnerUp: second && second.key !== "explorer" ? second.key : null };
}

module.exports = { KEYS, personaFor, hourShare, weekendShare };
