"use strict";

/**
 * Medya güvenliği: public.media_scans (supabase/migrations/20261212b_media_safety.sql,
 * service role only). Only flagged results are stored (queue / block): a clean upload
 * writes nothing. Before the migration every call is a no-op that answers `ready: false`;
 * the first miss logs once and writes pause for 10 minutes.
 */

const TABLE = "media_scans";
const PAUSE_MS = 10 * 60 * 1000;

const S = { pausedUntil: 0, warned: false, supabase: null };

function db() {
  if (S.supabase) return S.supabase;
  return require("../../db/supabase");
}

function isMissingTable(error) {
  if (!error) return false;
  const code = String(error.code || "");
  if (code === "42P01" || code === "PGRST205") return true;
  return /does not exist|schema cache/i.test(String(error.message || ""));
}

function paused() {
  return Date.now() < S.pausedUntil;
}

function noteMissing() {
  S.pausedUntil = Date.now() + PAUSE_MS;
  if (!S.warned) {
    S.warned = true;
    console.warn("[mediaSafety] media_scans table missing (migration 20261212b_media_safety.sql not applied); verdicts are not stored, retrying in 10 min");
  }
}

function notReady() {
  const e = new Error("Media safety storage is not ready.");
  e.status = 503;
  e.code = "not_ready";
  return e;
}

/** Insert one scan row. Resolves the stored row or null (missing table / error). */
async function insert(row) {
  if (paused()) return null;
  try {
    let { data, error } = await db().from(TABLE).insert(row).select("*").single();
    // A purpose newer than the table's CHECK list (e.g. "story" while
    // 20261215a_stories.sql is not applied yet): keep the review row as "message".
    if (error && String(error.code) === "23514" && row?.purpose && row.purpose !== "message" && /purpose/i.test(String(error.message || ""))) {
      ({ data, error } = await db().from(TABLE).insert({ ...row, purpose: "message" }).select("*").single());
    }
    if (error) {
      if (isMissingTable(error)) noteMissing();
      else console.warn("[mediaSafety] store insert failed:", error.code || error.message);
      return null;
    }
    return data || null;
  } catch (err) {
    console.warn("[mediaSafety] store insert failed:", err?.message || err);
    return null;
  }
}

const LIST_COLS =
  "id, sha256, user_id, purpose, mime, kind, verdict, categories, action, bucket, object_path, origin_bucket, origin_path, origin_url, quarantined, preview, urgent, source, created_at, reviewed_by, reviewed_at, review, review_note";

/**
 * @param {{ status?: "pending"|"decided", limit?: number }} opts
 * @returns {Promise<{ ready: boolean, items: object[] }>}
 */
async function list({ status = "pending", limit = 50 } = {}) {
  if (paused()) return { ready: false, items: [] };
  let q = db().from(TABLE).select(LIST_COLS);
  q = status === "decided" ? q.not("review", "is", null) : q.is("review", null);
  const { data, error } = await q.order("created_at", { ascending: false }).limit(Math.max(1, Math.min(200, Number(limit) || 50)));
  if (error) {
    if (isMissingTable(error)) {
      noteMissing();
      return { ready: false, items: [] };
    }
    throw new Error(error.message);
  }
  const items = data || [];
  if (status !== "decided") items.sort((a, b) => Number(Boolean(b.urgent)) - Number(Boolean(a.urgent)));
  return { ready: true, items };
}

async function countPending() {
  if (paused()) return null;
  const { count, error } = await db().from(TABLE).select("id", { count: "exact", head: true }).is("review", null);
  if (error) {
    if (isMissingTable(error)) noteMissing();
    return null;
  }
  return count ?? 0;
}

async function get(id) {
  if (paused()) throw notReady();
  const { data, error } = await db().from(TABLE).select("*").eq("id", id).maybeSingle();
  if (error) {
    if (isMissingTable(error)) {
      noteMissing();
      throw notReady();
    }
    throw new Error(error.message);
  }
  return data || null;
}

async function update(id, patch) {
  const { data, error } = await db().from(TABLE).update(patch).eq("id", id).select("*");
  if (error) {
    if (isMissingTable(error)) {
      noteMissing();
      throw notReady();
    }
    throw new Error(error.message);
  }
  return Array.isArray(data) ? data[0] || null : data || null;
}

/** Tests only. */
function __reset({ supabase = null } = {}) {
  S.pausedUntil = 0;
  S.warned = false;
  S.supabase = supabase;
}

module.exports = { insert, list, countPending, get, update, isMissingTable, notReady, TABLE, __reset };
