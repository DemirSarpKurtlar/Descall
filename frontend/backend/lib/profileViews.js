"use strict";

/**
 * Settings v4 "Profil": weekly profile views (public.profile_views,
 * supabase/migrations/20261130p_profile_v4.sql).
 *
 * A view = another signed-in user opened the profile (GET /auth/users/:id: the profile window
 * or the hover card). One per viewer per profile per UTC day. Privacy: the viewer is stored
 * only as a keyed hash (HMAC, never the id) and the owner only ever gets counts: total per
 * day, how many came from friends, the previous week for the trend. Never a viewer list.
 *
 * Before the migration the table is missing: recording is skipped and the summary answers
 * { ready: false } (the settings tile then hides). Rows older than RETENTION_DAYS are removed
 * at most once an hour.
 */

const crypto = require("crypto");
const { isMissingTableError } = require("./profileExtras");

const DAY_MS = 24 * 60 * 60 * 1000;
const RETENTION_DAYS = 28;
const PAUSE_MS = 10 * 60 * 1000;
const DEDUPE_MAX = 50000;
const PRUNE_EVERY_MS = 60 * 60 * 1000;

const defaultDb = () => require("../db/supabase");

const state = {
  ready: null,
  pausedUntil: 0,
  seen: new Set(), // `${day}:${profileId}:${viewerKey}` already written today
  seenDay: "",
  lastPrune: 0,
};

let cachedSecret = null;
function secret() {
  if (cachedSecret) return cachedSecret;
  const base = process.env.PROFILE_VIEW_SECRET || process.env.JWT_SECRET || "descall-profile-views";
  cachedSecret = crypto.createHmac("sha256", "descall:profile-views:v1").update(String(base)).digest();
  return cachedSecret;
}

/** Keyed hash of the viewer (32 hex). The id itself is never stored. */
function viewerKey(viewerId) {
  return crypto.createHmac("sha256", secret()).update(String(viewerId)).digest("hex").slice(0, 32);
}

function dayOf(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10);
}

function paused(now) {
  return state.ready === false && now < state.pausedUntil;
}

function markMissing(now) {
  if (state.ready !== false) console.warn("[profile-views] table missing (apply supabase/migrations/20261130p_profile_v4.sql); views are not counted");
  state.ready = false;
  state.pausedUntil = now + PAUSE_MS;
}

/**
 * Count one view. Self views, missing ids and repeats within the UTC day are ignored.
 * Fire-and-forget safe: never throws.
 */
async function record(profileId, viewerId, { fromFriend = false, getDb = defaultDb, now = Date.now() } = {}) {
  try {
    if (!profileId || !viewerId || String(profileId) === String(viewerId)) return { recorded: false, reason: "skip" };
    if (paused(now)) return { recorded: false, reason: "not_ready" };
    const day = dayOf(now);
    if (state.seenDay !== day) {
      state.seen.clear();
      state.seenDay = day;
    }
    const key = viewerKey(viewerId);
    const mark = `${day}:${profileId}:${key}`;
    if (state.seen.has(mark)) return { recorded: false, reason: "duplicate" };
    if (state.seen.size >= DEDUPE_MAX) state.seen.clear();
    state.seen.add(mark);
    const { error } = await getDb()
      .from("profile_views")
      .upsert({ profile_id: profileId, viewer_key: key, day, from_friend: Boolean(fromFriend) }, { onConflict: "profile_id,viewer_key,day", ignoreDuplicates: true });
    if (error) {
      state.seen.delete(mark);
      if (isMissingTableError(error)) markMissing(now);
      return { recorded: false, reason: "error" };
    }
    state.ready = true;
    if (now - state.lastPrune > PRUNE_EVERY_MS) {
      state.lastPrune = now;
      const cutoff = dayOf(now - RETENTION_DAYS * DAY_MS);
      Promise.resolve(getDb().from("profile_views").delete().lt("day", cutoff)).catch(() => {});
    }
    return { recorded: true };
  } catch {
    return { recorded: false, reason: "error" };
  }
}

/**
 * Pure: rows [{ day, from_friend }] → this week's per-day counts (oldest first), totals and
 * the previous week's total. `now` picks "today".
 */
function summarize(rows, now = Date.now()) {
  const days = [];
  for (let i = 6; i >= 0; i -= 1) days.push(dayOf(now - i * DAY_MS));
  const prevStart = dayOf(now - 13 * DAY_MS);
  const byDay = new Map(days.map((d) => [d, 0]));
  let total = 0;
  let fromFriends = 0;
  let previous = 0;
  for (const r of rows || []) {
    const d = String(r?.day || "").slice(0, 10);
    if (byDay.has(d)) {
      byDay.set(d, byDay.get(d) + 1);
      total += 1;
      if (r.from_friend) fromFriends += 1;
    } else if (d >= prevStart && d < days[0]) {
      previous += 1;
    }
  }
  const change = previous > 0 ? Math.round(((total - previous) / previous) * 100) : null;
  return { days: days.map((d) => ({ day: d, count: byDay.get(d) })), total, fromFriends, previous, change };
}

async function summary(profileId, { getDb = defaultDb, now = Date.now() } = {}) {
  if (paused(now)) return { ready: false };
  const since = dayOf(now - 13 * DAY_MS);
  const rows = [];
  for (let from = 0; from < 20000; from += 1000) {
    let res;
    try {
      res = await getDb().from("profile_views").select("day, from_friend").eq("profile_id", profileId).gte("day", since).range(from, from + 999);
    } catch (err) {
      res = { data: null, error: err };
    }
    if (res?.error) {
      if (isMissingTableError(res.error)) {
        markMissing(now);
        return { ready: false };
      }
      return { ready: true, error: "db_error" };
    }
    rows.push(...(res.data || []));
    if (!res.data || res.data.length < 1000) break;
  }
  state.ready = true;
  return { ready: true, ...summarize(rows, now) };
}

function __reset() {
  state.ready = null;
  state.pausedUntil = 0;
  state.seen.clear();
  state.seenDay = "";
  state.lastPrune = 0;
}

module.exports = { RETENTION_DAYS, viewerKey, dayOf, record, summarize, summary, __reset };
