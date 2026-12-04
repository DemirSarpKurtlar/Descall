"use strict";

/**
 * Settings v4 "Profil": the owner's profile links, field visibility and custom status timer,
 * read from users.profile_links / profile_visibility / custom_status_expires_at
 * (supabase/migrations/20261130p_profile_v4.sql).
 *
 * Kept in memory per user (10 min, refreshed on save and on every full profile load that
 * already reads the row, see lib/userProfile.js loadUserProfile), so the sync payload builders
 * (toPublicUser, pickChatCosmetics) can apply visibility without a query.
 *
 * Before the migration the columns are missing: reads answer the defaults (nobody can have
 * chosen "friends" yet), saves answer { ok: false, error: "not_ready" } and the module retries
 * the columns every 10 minutes. Any other read error leaves the entry unknown (strangers then
 * get the safe subset, lib/profileExtras.js hiddenFields).
 */

const extras = require("./profileExtras");

const TTL_MS = 10 * 60 * 1000;
const PAUSE_MS = 10 * 60 * 1000;
const MAX_ENTRIES = 20000;
const COLS = "id, profile_visibility, profile_links, custom_status_expires_at";

const defaultDb = () => require("../db/supabase");

const state = {
  ready: null, // null unknown, true columns there, false missing
  pausedUntil: 0,
  cache: new Map(), // id -> { visibility, links, expiresAt, at, known }
  inflight: new Map(), // id -> Promise
};

function entryFromRow(row, now = Date.now()) {
  return {
    visibility: extras.normalizeVisibility(row?.profile_visibility),
    links: extras.normalizeStoredLinks(row?.profile_links),
    expiresAt: row?.custom_status_expires_at ? new Date(row.custom_status_expires_at).toISOString() : null,
    at: now,
    known: true,
  };
}

function defaultEntry(now = Date.now()) {
  return { visibility: { ...extras.DEFAULT_VISIBILITY }, links: [], expiresAt: null, at: now, known: true, defaults: true };
}

function put(id, entry) {
  const key = String(id);
  state.cache.delete(key);
  state.cache.set(key, entry);
  while (state.cache.size > MAX_ENTRIES) state.cache.delete(state.cache.keys().next().value);
  return entry;
}

/** True when the columns may be selected (unknown counts as yes; a miss pauses 10 min). */
function columnsUsable(now = Date.now()) {
  if (state.ready === false && now < state.pausedUntil) return false;
  return true;
}

function markMissing(now = Date.now()) {
  if (state.ready !== false) console.warn("[profile-privacy] profile v4 columns missing (apply supabase/migrations/20261130p_profile_v4.sql); using defaults");
  state.ready = false;
  state.pausedUntil = now + PAUSE_MS;
}

function isReady() {
  return state.ready !== false;
}

/** A users row that already carries the columns (loadUserProfile, saves). */
function rememberRow(row, now = Date.now()) {
  if (!row?.id) return null;
  if (!("profile_visibility" in row) && !("profile_links" in row) && !("custom_status_expires_at" in row)) return null;
  state.ready = true;
  return put(row.id, entryFromRow(row, now));
}

/** Cached entry (any age) or null. Before the migration every user has the defaults. */
function peek(id, now = Date.now()) {
  if (id == null) return null;
  const hit = state.cache.get(String(id));
  if (hit) return hit;
  if (state.ready === false && now < state.pausedUntil) return defaultEntry(now);
  return null;
}

async function loadIds(ids, getDb, now) {
  const out = new Map();
  if (!ids.length) return out;
  if (!columnsUsable(now)) {
    for (const id of ids) out.set(id, defaultEntry(now));
    return out;
  }
  for (let i = 0; i < ids.length; i += 200) {
    const chunk = ids.slice(i, i + 200);
    let res;
    try {
      res = await getDb().from("users").select(COLS).in("id", chunk);
    } catch (err) {
      res = { data: null, error: err };
    }
    if (res?.error) {
      if (extras.isMissingColumnError(res.error)) {
        markMissing(now);
        for (const id of ids) out.set(id, defaultEntry(now));
        return out;
      }
      // DB trouble: leave these unknown (not cached).
      continue;
    }
    state.ready = true;
    const seen = new Set();
    for (const row of res?.data || []) {
      seen.add(String(row.id));
      out.set(String(row.id), put(row.id, entryFromRow(row, now)));
    }
    for (const id of chunk) if (!seen.has(String(id))) out.set(String(id), put(id, defaultEntry(now)));
  }
  return out;
}

/**
 * Entries for these users (fresh from the cache, else one batched read). Unknown ids (read
 * failed) are missing from the map.
 */
async function getMany(ids, { getDb = defaultDb, now = Date.now(), force = false } = {}) {
  const want = [...new Set((ids || []).filter((x) => x != null && x !== "").map(String))];
  const out = new Map();
  const missing = [];
  const waits = [];
  for (const id of want) {
    const hit = state.cache.get(id);
    if (hit && !force && now - hit.at < TTL_MS) out.set(id, hit);
    else if (state.inflight.has(id)) waits.push(state.inflight.get(id).then((e) => { if (e) out.set(id, e); }));
    else missing.push(id);
  }
  if (missing.length) {
    const p = loadIds(missing, getDb, now);
    for (const id of missing) state.inflight.set(id, p.then((m) => m.get(id) || null));
    try {
      const loaded = await p;
      for (const [id, e] of loaded) out.set(id, e);
      // A failed read keeps a stale entry rather than nothing.
      for (const id of missing) if (!out.has(id) && state.cache.has(id)) out.set(id, state.cache.get(id));
    } finally {
      for (const id of missing) state.inflight.delete(id);
    }
  }
  if (waits.length) await Promise.all(waits);
  return out;
}

async function get(id, opts) {
  const m = await getMany([id], opts);
  return m.get(String(id)) || null;
}

/**
 * Save the owner's choices. patch: { visibility?, links?, expiresAt? } (already validated).
 * Returns { ok: true, entry } | { ok: false, error: "not_ready" | "db_error" }.
 */
async function save(userId, patch, { getDb = defaultDb, now = Date.now() } = {}) {
  const update = {};
  if (patch.visibility) update.profile_visibility = patch.visibility;
  if (patch.links) update.profile_links = patch.links;
  if ("expiresAt" in patch) update.custom_status_expires_at = patch.expiresAt;
  if (!Object.keys(update).length) {
    const entry = await get(userId, { getDb, now });
    return { ok: true, entry: entry || defaultEntry(now) };
  }
  if (!columnsUsable(now)) return { ok: false, error: "not_ready" };
  let res;
  try {
    res = await getDb().from("users").update(update).eq("id", userId).select(COLS).maybeSingle();
  } catch (err) {
    res = { data: null, error: err };
  }
  if (res?.error) {
    if (extras.isMissingColumnError(res.error)) {
      markMissing(now);
      return { ok: false, error: "not_ready" };
    }
    return { ok: false, error: "db_error" };
  }
  state.ready = true;
  const row = res?.data || { id: userId, profile_visibility: update.profile_visibility, profile_links: update.profile_links, custom_status_expires_at: update.custom_status_expires_at };
  const prev = state.cache.get(String(userId));
  const entry = entryFromRow({
    profile_visibility: "profile_visibility" in row ? row.profile_visibility : prev?.visibility,
    profile_links: "profile_links" in row ? row.profile_links : prev?.links,
    custom_status_expires_at: "custom_status_expires_at" in row ? row.custom_status_expires_at : prev?.expiresAt,
  }, now);
  return { ok: true, entry: put(userId, entry) };
}

/** The status text was cleared or changed without a timer: drop the timer (best effort). */
async function clearExpiry(userId, opts = {}) {
  const hit = state.cache.get(String(userId));
  if (hit && !hit.expiresAt) return { ok: true };
  if (!columnsUsable(opts.now)) return { ok: false, error: "not_ready" };
  return save(userId, { expiresAt: null }, opts);
}

/**
 * Status timer sweep: users whose custom status timer passed get an empty status. The update
 * is conditional on the same timer value, so a status renewed meanwhile is kept.
 * Returns the cleared user ids.
 */
async function sweepExpired({ getDb = defaultDb, now = Date.now(), limit = 50 } = {}) {
  if (!columnsUsable(now)) return [];
  const iso = new Date(now).toISOString();
  let res;
  try {
    res = await getDb().from("users").select("id, custom_status_expires_at").lte("custom_status_expires_at", iso).limit(limit);
  } catch (err) {
    res = { data: null, error: err };
  }
  if (res?.error) {
    if (extras.isMissingColumnError(res.error)) markMissing(now);
    return [];
  }
  state.ready = true;
  const cleared = [];
  for (const row of res?.data || []) {
    if (!row?.custom_status_expires_at) continue;
    const { error } = await getDb()
      .from("users")
      .update({ custom_status: "", custom_status_expires_at: null })
      .eq("id", row.id)
      .eq("custom_status_expires_at", row.custom_status_expires_at);
    if (error) continue;
    const prev = state.cache.get(String(row.id));
    if (prev) put(row.id, { ...prev, expiresAt: null, at: now });
    cleared.push(row.id);
  }
  return cleared;
}

/** Mark one stored link verified (rel="me" check passed). */
async function markLinkVerified(userId, url, { getDb = defaultDb, now = Date.now() } = {}) {
  const entry = await get(userId, { getDb, now, force: true });
  if (!entry) return { ok: false, error: "db_error" };
  if (entry.defaults && state.ready === false) return { ok: false, error: "not_ready" };
  const links = entry.links.map((l) => (l.url === url ? { ...l, verifiedAt: new Date(now).toISOString() } : l));
  if (!links.some((l) => l.url === url)) return { ok: false, error: "link_not_found" };
  return save(userId, { links }, { getDb, now });
}

function __reset() {
  state.ready = null;
  state.pausedUntil = 0;
  state.cache.clear();
  state.inflight.clear();
}

module.exports = {
  COLS,
  TTL_MS,
  columnsUsable,
  markMissing,
  isReady,
  rememberRow,
  peek,
  get,
  getMany,
  save,
  clearExpiry,
  sweepExpired,
  markLinkVerified,
  __reset,
};
