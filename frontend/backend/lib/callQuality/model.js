"use strict";

/**
 * Ses kalitesi (Dec 2026, gap analysis item 10, voice half): pure rules for the
 * call quality dashboard. Clients already send one aggregate `call:telemetry`
 * summary per call setup / voice session / failed peer link (lib/callTelemetry.js
 * whitelists it: no ids, names or IPs). This module turns those summaries into
 * hourly counters per (hour, kind, platform) and the counters into the admin
 * report. Nothing here touches the database.
 *
 * Counters (one row per UTC hour x kind x platform, columns of
 * public.call_quality_hourly, supabase/migrations/20261206d_call_quality.sql):
 *   sessions        call setups (DM) and voice sessions (group, server voice)
 *   setup_ok / setup_failed   DM: media connected / setup failed (lib/callDiag.js
 *                   isSetupFailure); group + server: joined / "failed" or "mic-error"
 *   talk_seconds    session length (server voice and group calls report it)
 *   link_attempts / link_ok   peer links that should carry audio / did carry audio
 *                   (DM: an answered call / ICE connected; mesh: peers / peersAudio)
 *   link_failed     one per failed peer link episode (result "link-failed")
 *   sock_drops, pc_failed, ice_restarts, rebuilds   server voice link health sums
 *   pair_known / pair_relay   sessions with a known candidate pair / of those over TURN
 *   ns_sessions / ns_underruns / ns_bad_sessions    noise suppression: sessions that
 *                   reported the engine, render underruns, sessions that struggled
 *   mos_sum / mos_n mean opinion score estimate (E-model from RTT and uplink loss)
 *   results, drop_reasons, link_fail, ns_engines    token -> count maps
 */

const KINDS = Object.freeze(["dm", "group", "server"]);
const PLATFORMS = Object.freeze(["web", "electron", "tauri", "ios", "android", "other"]);

const COUNTERS = Object.freeze([
  "sessions", "setup_ok", "setup_failed", "talk_seconds",
  "link_attempts", "link_ok", "link_failed",
  "sock_drops", "pc_failed", "ice_restarts", "rebuilds",
  "pair_known", "pair_relay",
  "ns_sessions", "ns_underruns", "ns_bad_sessions",
  "mos_n",
]);
const FLOATS = Object.freeze(["mos_sum"]);
const MAPS = Object.freeze(["results", "drop_reasons", "link_fail", "ns_engines"]);

/** Every result token a client sends today (frontend hooks); anything else is "other". */
const RESULTS = Object.freeze([
  // DM setup timeline + native CallKit engine
  "done", "timeout", "closed", "ended", "connect-timeout", "lost", "auth", "pc", "remote-sdp", "answer", "local-sdp", "no-audio",
  // group + server voice
  "failed", "mic-error", "dropped", "kicked", "afk", "timedout", "refused", "moved",
]);
/** Involuntary ends of a voice session: the "drop" the dashboard counts. */
const DROP_RESULTS = Object.freeze(["dropped"]);
/** Sessions that left for a reason other than quality (still listed under results). */
const OTHER_END_RESULTS = Object.freeze(["kicked", "afk", "timedout", "refused", "moved"]);
const LINK_FAILS = Object.freeze([
  "answer-timeout", "no-remote-cands", "no-local-cands", "no-turn", "no-relay", "remote-no-relay", "connect-timeout", "ice-failed",
]);
const NS_ENGINES = Object.freeze(["gtcrn", "rnnoise", "speex", "dsp", "off", "raw-fallback"]);
const TOKEN_RE = /^[a-z][a-z_-]{0,31}$/;
const MAX_MAP_KEYS = 24;
// lib/noiseSuppression.js steps the engine down after 4 underruns in 10 s.
const NS_BAD_UNDERRUNS = 4;
// Engine changes that mean the suppressor struggled (src/lib/noiseSuppression.js
// engineReason): render overload, a dead / crashed worklet, speech swallowed.
const NS_BAD_REASONS = Object.freeze(["overload", "dead", "processor-error", "silent"]);
// A failed DM setup (lib/callDiag.js): kept here so the model stays pure.
const DM_FAILED_RESULTS = new Set(["connect-timeout", "lost", "auth", "pc", "remote-sdp", "answer", "local-sdp", "no-audio"]);

const HOUR_MS = 3600e3;
const DAY_MS = 24 * HOUR_MS;
// Turkey keeps UTC+3 all year (no DST since 2016): daily buckets follow the Istanbul day.
const ISTANBUL_OFFSET_MS = 3 * HOUR_MS;

/** Coarse platform from the telemetry token (web, electron, tauri, ios-app, android-app). */
function normPlatform(token) {
  const p = String(token || "").toLowerCase();
  if (p === "web") return "web";
  if (p === "electron") return "electron";
  if (p === "tauri") return "tauri";
  if (p === "ios-app" || p === "ios") return "ios";
  if (p === "android-app" || p === "android") return "android";
  return "other";
}

function hourKey(ms) {
  const d = new Date(Math.floor(ms / HOUR_MS) * HOUR_MS);
  return d.toISOString().replace(/\.\d{3}Z$/, "Z");
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}
function nonNeg(v) {
  return Math.max(0, Math.round(num(v)));
}

function token(v, allowed) {
  const s = String(v || "").toLowerCase();
  if (allowed) return allowed.includes(s) ? s : "other";
  return TOKEN_RE.test(s) ? s : "other";
}

function iceEverConnected(s) {
  if (s.path === "native") return s.iceConnected != null;
  return s.ice != null || s.iceConnected != null;
}

function isDmSetupFailure(s) {
  const result = String(s.result || "");
  if (DM_FAILED_RESULTS.has(result)) return true;
  if (result === "timeout") return !iceEverConnected(s);
  return s.iceFailed != null && !iceEverConnected(s);
}

/**
 * Mean opinion score estimate (1..4.5) from a simplified ITU-T G.107 E-model:
 * one-way delay = RTT / 2 (+10 ms codec), loss in percent. Null without RTT.
 */
function mosEstimate(rttMs, lossPct = 0) {
  if (rttMs == null || rttMs === "") return null;
  const rtt = Number(rttMs);
  if (!Number.isFinite(rtt) || rtt < 0) return null;
  const loss = Math.max(0, Math.min(100, Number(lossPct) || 0));
  const eff = rtt / 2 + 10;
  let r = eff < 160 ? 93.2 - eff / 40 : 93.2 - (eff - 120) / 10;
  r -= loss * 2.5;
  r = Math.max(0, Math.min(100, r));
  const mos = 1 + 0.035 * r + 0.000007 * r * (r - 60) * (100 - r);
  return Math.round(Math.max(1, Math.min(4.5, mos)) * 100) / 100;
}

function isRelayPair(pair) {
  const [local, remote] = String(pair || "").split("/");
  return local === "relay" || remote === "relay";
}
function isKnownPair(pair) {
  return /^(host|srflx|prflx|relay|\?)\/(host|srflx|prflx|relay|\?)$/.test(String(pair || "")) && String(pair) !== "?/?";
}

/**
 * One sanitized summary -> { key: {hour, kind, platform}, delta } or null when
 * it is not a call quality fact (voice_health pings, unknown kinds).
 */
function deltaOf(summary, nowMs) {
  if (!summary || typeof summary !== "object") return null;
  const kind = String(summary.kind || "");
  if (!KINDS.includes(kind)) return null;
  const key = { hour: hourKey(nowMs), kind, platform: normPlatform(summary.platform) };
  const d = { maps: {} };
  const add = (k, n = 1) => {
    d[k] = (d[k] || 0) + n;
  };
  const addMap = (map, k) => {
    d.maps[map] = d.maps[map] || {};
    d.maps[map][k] = (d.maps[map][k] || 0) + 1;
  };

  if (summary.result === "link-failed") {
    add("link_failed");
    addMap("link_fail", token(summary.linkFail, LINK_FAILS));
    return { key, delta: d };
  }

  const result = token(summary.result, RESULTS);
  add("sessions");
  addMap("results", result);
  if (kind === "dm") {
    const answered = summary.answerSent != null || summary.answerRecv != null || summary.answered != null || iceEverConnected(summary);
    if (isDmSetupFailure(summary)) add("setup_failed");
    else if (iceEverConnected(summary)) add("setup_ok");
    if (answered) {
      add("link_attempts");
      if (iceEverConnected(summary)) add("link_ok");
    }
  } else {
    if (result === "failed" || result === "mic-error") add("setup_failed");
    else add("setup_ok");
    const peers = nonNeg(summary.peers);
    if (peers > 0) {
      add("link_attempts", peers);
      add("link_ok", Math.min(peers, nonNeg(summary.peersAudio)));
    }
  }
  if (DROP_RESULTS.includes(result)) addMap("drop_reasons", token(summary.dropReason));
  const sessionS = nonNeg(summary.sessionS);
  // A session longer than 12 h is a stuck timer, not talk time.
  if (sessionS > 0) add("talk_seconds", Math.min(sessionS, 12 * 3600));
  for (const [field, col] of [["sockDrops", "sock_drops"], ["pcFailed", "pc_failed"], ["iceRestarts", "ice_restarts"], ["rebuilds", "rebuilds"]]) {
    const n = nonNeg(summary[field]);
    if (n) add(col, n);
  }
  if (isKnownPair(summary.pair)) {
    add("pair_known");
    if (isRelayPair(summary.pair)) add("pair_relay");
  }
  if (typeof summary.nsEngine === "string" || summary.nsUnderruns != null) {
    add("ns_sessions");
    const under = nonNeg(summary.nsUnderruns);
    if (under) add("ns_underruns", under);
    if (under >= NS_BAD_UNDERRUNS || NS_BAD_REASONS.includes(summary.nsEngineReason) || summary.nsEngine === "raw-fallback") add("ns_bad_sessions");
    if (typeof summary.nsEngine === "string") addMap("ns_engines", token(summary.nsEngine, NS_ENGINES));
  }
  if (summary.rttMs != null) {
    const mos = mosEstimate(summary.rttMs, num(summary.lossPm) / 10);
    if (mos != null) {
      add("mos_n");
      d.mos_sum = (d.mos_sum || 0) + mos;
    }
  }
  return { key, delta: d };
}

function emptyRow(key) {
  const row = { hour: key.hour, kind: key.kind, platform: key.platform };
  for (const c of COUNTERS) row[c] = 0;
  for (const f of FLOATS) row[f] = 0;
  for (const m of MAPS) row[m] = {};
  return row;
}

function mergeMap(into, from) {
  for (const [k, v] of Object.entries(from || {})) {
    const n = nonNeg(v);
    if (!n) continue;
    if (into[k] == null && Object.keys(into).length >= MAX_MAP_KEYS) {
      into.other = (into.other || 0) + n;
    } else {
      into[k] = (into[k] || 0) + n;
    }
  }
}

/** Add a counters row (DB shape) or a delta into `row` in place. */
function addInto(row, src) {
  for (const c of COUNTERS) if (src[c]) row[c] += nonNeg(src[c]);
  for (const f of FLOATS) if (src[f]) row[f] = Math.round((row[f] + num(src[f])) * 100) / 100;
  for (const m of MAPS) {
    const from = src.maps ? src.maps[m] : src[m];
    if (from) mergeMap(row[m], from);
  }
  return row;
}

/**
 * In-memory hourly buckets. `add` never throws; `drain` hands the rows over and
 * starts empty; `restore` puts rows back after a failed flush (bounded by maxRows).
 */
function createAggregator({ now = () => Date.now(), maxRows = 600 } = {}) {
  let rows = new Map();
  const keyOf = (k) => `${k.hour}|${k.kind}|${k.platform}`;
  function bucket(key) {
    const id = keyOf(key);
    let row = rows.get(id);
    if (!row) {
      if (rows.size >= maxRows) return null;
      row = emptyRow(key);
      rows.set(id, row);
    }
    return row;
  }
  function add(summary) {
    try {
      const got = deltaOf(summary, now());
      if (!got) return false;
      const row = bucket(got.key);
      if (!row) return false;
      addInto(row, got.delta);
      return true;
    } catch {
      return false;
    }
  }
  function drain() {
    const out = [...rows.values()];
    rows = new Map();
    return out;
  }
  function restore(list) {
    for (const r of list || []) {
      if (!r || !KINDS.includes(r.kind) || !PLATFORMS.includes(r.platform) || !r.hour) continue;
      const row = bucket(r);
      if (row) addInto(row, r);
    }
  }
  return { add, drain, restore, size: () => rows.size };
}

/* ------------------------------------------------------------------ report */

function sumRows(list) {
  const acc = emptyRow({ hour: null, kind: null, platform: null });
  for (const r of list) addInto(acc, r);
  return acc;
}

const pct = (a, b) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);

/** Headline numbers of a set of rows. */
function kpisOf(list) {
  const t = sumRows(list);
  const drops = DROP_RESULTS.reduce((n, r) => n + (t.results[r] || 0), 0);
  const talkHours = t.talk_seconds / 3600;
  return {
    sessions: t.sessions,
    talkHours: Math.round(talkHours * 10) / 10,
    linkAttempts: t.link_attempts,
    linkOk: t.link_ok,
    linkSuccess: pct(t.link_ok, t.link_attempts),
    linkFailed: t.link_failed,
    setupFailed: t.setup_failed,
    setupFailRate: pct(t.setup_failed, t.setup_ok + t.setup_failed),
    drops,
    // Drops per hour of talk; null until there is at least 6 minutes of talk to divide by.
    dropsPerHour: talkHours >= 0.1 ? Math.round((drops / talkHours) * 100) / 100 : null,
    relayShare: pct(t.pair_relay, t.pair_known),
    pairKnown: t.pair_known,
    iceRestarts: t.ice_restarts,
    rebuilds: t.rebuilds,
    sockDrops: t.sock_drops,
    pcFailed: t.pc_failed,
    nsSessions: t.ns_sessions,
    nsUnderruns: t.ns_underruns,
    nsBadShare: pct(t.ns_bad_sessions, t.ns_sessions),
    mos: t.mos_n > 0 ? Math.round((t.mos_sum / t.mos_n) * 100) / 100 : null,
    mosSamples: t.mos_n,
  };
}

function topList(map, limit = 8) {
  return Object.entries(map || {})
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([key, count]) => ({ key, count }));
}

function rowMs(row) {
  const ms = Date.parse(row.hour);
  return Number.isFinite(ms) ? ms : NaN;
}

/** "2026-12-05" (Istanbul day of an instant). */
function istanbulDay(ms) {
  return new Date(ms + ISTANBUL_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * Buckets for the chart: 24 hourly columns for one day, Istanbul days otherwise.
 * Each column carries the numbers the UI draws.
 */
function seriesOf(list, { days, nowMs }) {
  const hourly = days <= 1;
  const cols = [];
  const index = new Map();
  if (hourly) {
    const end = Math.floor(nowMs / HOUR_MS) * HOUR_MS;
    for (let i = 23; i >= 0; i -= 1) {
      const ms = end - i * HOUR_MS;
      const label = hourKey(ms);
      index.set(label, cols.length);
      cols.push({ label, rows: [] });
    }
  } else {
    for (let i = days - 1; i >= 0; i -= 1) {
      const label = istanbulDay(nowMs - i * DAY_MS);
      if (index.has(label)) continue;
      index.set(label, cols.length);
      cols.push({ label, rows: [] });
    }
  }
  for (const r of list) {
    const ms = rowMs(r);
    if (!Number.isFinite(ms)) continue;
    const label = hourly ? hourKey(ms) : istanbulDay(ms);
    const at = index.get(label);
    if (at != null) cols[at].rows.push(r);
  }
  return {
    bucket: hourly ? "hour" : "day",
    points: cols.map((c) => {
      const k = kpisOf(c.rows);
      return {
        label: c.label,
        sessions: k.sessions,
        linkFailed: k.linkFailed,
        drops: k.drops,
        setupFailed: k.setupFailed,
        talkHours: k.talkHours,
        linkSuccess: k.linkSuccess,
        relayShare: k.relayShare,
      };
    }),
  };
}

function breakdown(list, field, order) {
  const groups = new Map();
  for (const r of list) {
    const k = r[field];
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(r);
  }
  return order
    .filter((k) => groups.has(k))
    .map((k) => {
      const kp = kpisOf(groups.get(k));
      const t = sumRows(groups.get(k));
      return { key: k, ...kp, topLinkFail: topList(t.link_fail, 1)[0]?.key || null };
    })
    .filter((x) => x.sessions > 0 || x.linkFailed > 0);
}

function deltaOfKpis(cur, prev) {
  const out = {};
  for (const k of ["sessions", "talkHours", "linkSuccess", "linkFailed", "setupFailRate", "drops", "dropsPerHour", "relayShare", "nsBadShare", "mos"]) {
    out[k] = cur[k] == null || prev[k] == null ? null : Math.round((cur[k] - prev[k]) * 100) / 100;
  }
  return out;
}

/**
 * Whole report for GET /admin/voice-quality. `rows` = DB rows (any order) that
 * cover at least the last max(days, 2) days; `days` = 1, 7 or 30.
 */
function buildReport(rows, { days = 7, nowMs = Date.now() } = {}) {
  const list = (rows || []).filter((r) => r && KINDS.includes(r.kind) && PLATFORMS.includes(r.platform) && Number.isFinite(rowMs(r)));
  const since = nowMs - days * DAY_MS;
  const inRange = list.filter((r) => rowMs(r) >= since - HOUR_MS + 1 && rowMs(r) <= nowMs);
  const total = sumRows(inRange);
  const kpis = kpisOf(inRange);
  const last24 = list.filter((r) => rowMs(r) > nowMs - DAY_MS && rowMs(r) <= nowMs);
  const prev24 = list.filter((r) => rowMs(r) > nowMs - 2 * DAY_MS && rowMs(r) <= nowMs - DAY_MS);
  const cur = kpisOf(last24);
  const prev = kpisOf(prev24);
  const dropReasons = topList(total.drop_reasons);
  const linkFail = topList(total.link_fail);
  const topReasons = [
    ...linkFail.map((x) => ({ type: "link", ...x })),
    ...dropReasons.map((x) => ({ type: "drop", ...x })),
  ]
    .sort((a, b) => b.count - a.count)
    .slice(0, 6);
  return {
    ready: true,
    days,
    kpis,
    topReasons,
    linkFail,
    dropReasons,
    results: topList(total.results, RESULTS.length + 1),
    nsEngines: topList(total.ns_engines),
    otherEnds: OTHER_END_RESULTS.reduce((n, r) => n + (total.results[r] || 0), 0),
    series: seriesOf(inRange, { days, nowMs }),
    byPlatform: breakdown(inRange, "platform", PLATFORMS),
    byKind: breakdown(inRange, "kind", KINDS),
    compare: { current: cur, previous: prev, delta: deltaOfKpis(cur, prev) },
    generatedAt: new Date(nowMs).toISOString(),
  };
}

const RANGES = Object.freeze([1, 7, 30]);
function rangeOf(v) {
  const n = Number(v);
  return RANGES.includes(n) ? n : 7;
}

module.exports = {
  KINDS,
  PLATFORMS,
  COUNTERS,
  FLOATS,
  MAPS,
  RESULTS,
  DROP_RESULTS,
  OTHER_END_RESULTS,
  LINK_FAILS,
  NS_ENGINES,
  MAX_MAP_KEYS,
  RANGES,
  rangeOf,
  normPlatform,
  hourKey,
  istanbulDay,
  mosEstimate,
  deltaOf,
  createAggregator,
  kpisOf,
  buildReport,
};
