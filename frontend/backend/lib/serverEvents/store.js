"use strict";

/**
 * Server events: tables public.server_events / server_event_interest / server_event_reminders
 * (supabase/migrations/20261212c_server_events.sql, service role only) and covers under
 * media/server-events/<serverId>/<eventId>.webp.
 *
 * Before the migration every read answers { ready:false } and every write throws an error that
 * isMissingTable() recognises (the route answers 503 not_ready).
 */

const supabase = require("../../db/supabase");
const model = require("./model");

const BUCKET = "media";
const ROOT = "server-events";
const COLS =
  "id, server_id, creator_id, title, description, location_kind, channel_id, location_text, cover_path, cover_preset, starts_at, ends_at, tz, repeat, repeat_until, status, next_start_at, starts_set_at, started_at, ended_at, created_at, updated_at";
const PAST_KEEP_MS = 30 * model.DAY;

function isMissingTable(error) {
  if (!error) return false;
  return ["PGRST205", "42P01", "PGRST204", "42703"].includes(error.code) || /does not exist|Could not find the table/i.test(error.message || "");
}

function notReady() {
  const err = new Error("server events are not ready");
  err.code = "42P01";
  return err;
}

function coverPathFor(serverId, eventId) {
  return `${ROOT}/${serverId}/${eventId}.webp`;
}

function publicUrl(path) {
  if (!path) return null;
  try {
    return supabase.storage.from(BUCKET).getPublicUrl(path)?.data?.publicUrl || null;
  } catch {
    return null;
  }
}

/** { ready, rows } of a server: open events and the last 30 days of past ones. */
async function listServerEvents(serverId, now = Date.now()) {
  const { data, error } = await supabase
    .from("server_events")
    .select(COLS)
    .eq("server_id", serverId)
    .gte("next_start_at", model.iso(now - PAST_KEEP_MS))
    .order("next_start_at", { ascending: true })
    .limit(300);
  if (error) {
    if (isMissingTable(error)) return { ready: false, rows: [] };
    throw error;
  }
  return { ready: true, rows: data || [] };
}

/** One event of `serverId` (an event of another server = null). */
async function getEvent(serverId, eventId) {
  const { data, error } = await supabase.from("server_events").select(COLS).eq("server_id", serverId).eq("id", eventId).maybeSingle();
  if (error) {
    if (isMissingTable(error)) throw notReady();
    throw error;
  }
  return data || null;
}

async function getEventById(eventId) {
  const { data, error } = await supabase.from("server_events").select(COLS).eq("id", eventId).maybeSingle();
  if (error) throw error;
  return data || null;
}

async function countOpen(serverId) {
  const { data, error } = await supabase.from("server_events").select("id, status").eq("server_id", serverId).in("status", ["scheduled", "live"]).limit(500);
  if (error) throw isMissingTable(error) ? notReady() : error;
  return (data || []).length;
}

async function countCreatedSince(serverId, sinceMs) {
  const { data, error } = await supabase.from("server_events").select("id").eq("server_id", serverId).gte("created_at", model.iso(sinceMs)).limit(200);
  if (error) throw isMissingTable(error) ? notReady() : error;
  return (data || []).length;
}

async function insertEvent(row) {
  const { data, error } = await supabase.from("server_events").insert(row).select(COLS).single();
  if (error) throw isMissingTable(error) ? notReady() : error;
  return data;
}

async function updateEvent(serverId, eventId, patch) {
  const { data, error } = await supabase
    .from("server_events")
    .update({ ...patch, updated_at: new Date().toISOString() })
    .eq("server_id", serverId)
    .eq("id", eventId)
    .select(COLS)
    .maybeSingle();
  if (error) throw isMissingTable(error) ? notReady() : error;
  return data || null;
}

/** Interest rows of these events (counts, "me", faces). */
async function interestFor(eventIds) {
  const ids = [...new Set((eventIds || []).filter(Boolean))];
  if (!ids.length) return [];
  const { data, error } = await supabase
    .from("server_event_interest")
    .select("event_id, user_id, created_at, notify_before, notify_start, skip_occurrence")
    .in("event_id", ids)
    .limit(10000);
  if (error) {
    if (isMissingTable(error)) return [];
    throw error;
  }
  return data || [];
}

async function setInterest(eventId, userId, patch = {}) {
  const row = { event_id: eventId, user_id: userId, ...patch };
  const { data, error } = await supabase.from("server_event_interest").upsert(row, { onConflict: "event_id,user_id" }).select("event_id, user_id, notify_before, notify_start, skip_occurrence").maybeSingle();
  if (error) throw isMissingTable(error) ? notReady() : error;
  return data || row;
}

async function removeInterest(eventId, userId) {
  const { error } = await supabase.from("server_event_interest").delete().eq("event_id", eventId).eq("user_id", userId);
  if (error) throw isMissingTable(error) ? notReady() : error;
}

/**
 * Claim one reminder: true only for the first caller (unique (event, occurrence, kind)).
 * This is what makes every reminder / notice go out once across nodes and restarts.
 */
async function claimReminder(eventId, occurrenceStartMs, kind) {
  const row = { event_id: eventId, occurrence_start: model.iso(occurrenceStartMs), kind, claimed_at: new Date().toISOString(), sent: 0 };
  const { data, error } = await supabase
    .from("server_event_reminders")
    .upsert(row, { onConflict: "event_id,occurrence_start,kind", ignoreDuplicates: true })
    .select("event_id");
  if (error) {
    if (isMissingTable(error)) return false;
    throw error;
  }
  return Array.isArray(data) ? data.length > 0 : Boolean(data);
}

async function markSent(eventId, occurrenceStartMs, kind, sent) {
  await supabase
    .from("server_event_reminders")
    .update({ sent: Math.max(0, Number(sent) || 0) })
    .eq("event_id", eventId)
    .eq("occurrence_start", model.iso(occurrenceStartMs))
    .eq("kind", kind);
}

/** Sweeper: open events whose occurrence starts within the next 16 minutes or already has. */
async function dueRows(now = Date.now()) {
  const { data, error } = await supabase
    .from("server_events")
    .select(COLS)
    .in("status", ["scheduled", "live"])
    .lte("next_start_at", model.iso(now + model.PRE_MS + model.MIN))
    .order("next_start_at", { ascending: true })
    .limit(200);
  if (error) {
    if (isMissingTable(error)) return { ready: false, rows: [] };
    throw error;
  }
  return { ready: true, rows: data || [] };
}

/** Sweeper: the earliest open events (to plan the next wake-up). */
async function earliestOpen() {
  const { data, error } = await supabase
    .from("server_events")
    .select(COLS)
    .in("status", ["scheduled", "live"])
    .order("next_start_at", { ascending: true })
    .limit(50);
  if (error) {
    if (isMissingTable(error)) return { ready: false, rows: [] };
    throw error;
  }
  return { ready: true, rows: data || [] };
}

/** Stored status / next start for `row` right now (one-off over = ended, weekly = next week). */
function progressPatch(row, now = Date.now(), { channelEmpty = false } = {}) {
  if (row.status === "cancelled") return null;
  const state = model.liveState(row, now, { channelEmpty });
  const occ = model.occurrenceAt(row, now);
  const patch = {};
  if (state === "ended" && (!occ || row.repeat !== "weekly")) {
    if (row.status !== "ended") patch.status = "ended";
    return Object.keys(patch).length ? patch : null;
  }
  if (state === "ended" && occ && row.repeat === "weekly") {
    // An open-ended weekly voice event emptied out: this week is over, wait for the next one.
    const next = model.addWeeksInZone(model.toMs(row.starts_at), occ.index + 1, row.tz || "UTC");
    patch.ended_at = model.iso(now);
    patch.next_start_at = model.iso(next);
    patch.status = "scheduled";
    return patch;
  }
  const want = state === "live" ? "live" : "scheduled";
  if (row.status !== want) patch.status = want;
  if (occ && model.toMs(row.next_start_at) !== occ.start) patch.next_start_at = model.iso(occ.start);
  return Object.keys(patch).length ? patch : null;
}

async function applyProgress(row, patch) {
  if (!patch) return row;
  const { data, error } = await supabase.from("server_events").update(patch).eq("id", row.id).select(COLS).maybeSingle();
  if (error) throw error;
  return data || { ...row, ...patch };
}

async function usersByIds(ids) {
  const list = [...new Set((ids || []).filter(Boolean).map(String))].slice(0, 200);
  const out = new Map();
  if (!list.length) return out;
  const { data } = await supabase.from("users").select("id, username, display_name, avatar_url, language").in("id", list);
  for (const u of data || []) out.set(String(u.id), u);
  return out;
}

async function friendIdsOf(userId) {
  const uid = String(userId);
  const { data, error } = await supabase
    .from("friendships")
    .select("user_id, friend_id")
    .or(`user_id.eq.${uid},friend_id.eq.${uid}`)
    .eq("status", "accepted")
    .limit(1000);
  if (error) return new Set();
  return new Set((data || []).map((r) => (String(r.user_id) === uid ? String(r.friend_id) : String(r.user_id))));
}

/** Voice / stage channels of `serverId` (+ names for the list). */
async function channelsOf(serverId) {
  const { data, error } = await supabase.from("server_channels").select("id, server_id, name, type, parent_id, position").eq("server_id", serverId).limit(500);
  if (error) throw error;
  return data || [];
}

async function uploadCover(serverId, eventId, buffer) {
  const path = coverPathFor(serverId, eventId);
  const { error } = await supabase.storage.from(BUCKET).upload(path, buffer, { contentType: "image/webp", upsert: true, cacheControl: "60" });
  if (error) throw error;
  return path;
}

async function removeCover(path) {
  if (!path || !String(path).startsWith(`${ROOT}/`)) return;
  try {
    await supabase.storage.from(BUCKET).remove([path]);
  } catch (err) {
    console.warn("[serverEvents] cover remove failed:", err?.message || err);
  }
}

/** Every cover of a deleted server (lib/serverDeletion.js). */
async function removeServerObjects(serverId) {
  if (!serverId) return 0;
  const folder = `${ROOT}/${serverId}`;
  try {
    const { data, error } = await supabase.storage.from(BUCKET).list(folder, { limit: 1000 });
    if (error) throw error;
    const paths = (data || []).map((o) => `${folder}/${o.name}`);
    if (!paths.length) return 0;
    await supabase.storage.from(BUCKET).remove(paths);
    return paths.length;
  } catch (err) {
    console.warn("[serverEvents] server cleanup failed:", err?.message || err);
    return 0;
  }
}

module.exports = {
  BUCKET,
  ROOT,
  COLS,
  isMissingTable,
  notReady,
  coverPathFor,
  publicUrl,
  listServerEvents,
  getEvent,
  getEventById,
  countOpen,
  countCreatedSince,
  insertEvent,
  updateEvent,
  interestFor,
  setInterest,
  removeInterest,
  claimReminder,
  markSent,
  dueRows,
  earliestOpen,
  progressPatch,
  applyProgress,
  usersByIds,
  friendIdsOf,
  channelsOf,
  uploadCover,
  removeCover,
  removeServerObjects,
};
