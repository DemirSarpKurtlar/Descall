"use strict";

/**
 * Persistence of the official interest servers (supabase/migrations/20261212f_interest_servers.sql).
 * Tolerant like lib/onboarding/store.js: before the migration every read answers
 * `ready: false` (the app keeps the flow closed) and every write throws NOT_READY (503).
 *
 *  - catalog(): the active catalog rows joined with their server (name, icon, description,
 *    public text / voice channels), one read a minute for everybody (cachedLoader).
 *  - getAnswers / saveAnswers / clearAnswers: the person's own row.
 */

const { createCachedLoader } = require("../dbLoad/cachedLoader");
const model = require("./model");

function db() {
  return require("../../db/supabase");
}

function isMissing(err) {
  if (!err) return false;
  const code = String(err.code || "");
  if (["42P01", "42703", "PGRST204", "PGRST205"].includes(code)) return true;
  return /does not exist|schema cache|could not find/i.test(String(err.message || ""));
}

function notReady() {
  const err = new Error("Interest servers are not available yet.");
  err.status = 503;
  err.code = "not_ready";
  return err;
}

const CATALOG_TTL_MS = process.env.NODE_ENV === "test" ? 0 : 60_000;
const CHANNELS_PER_SERVER = 40;

async function loadCatalog() {
  const { data, error } = await db()
    .from("interest_servers")
    .select("key, server_id, tags, sort_order, wave, active, min_age")
    .order("sort_order", { ascending: true });
  if (error) {
    if (isMissing(error)) return { ready: false, rows: [] };
    throw error;
  }
  const rows = (data || []).filter((r) => r.active !== false && r.server_id);
  const ids = rows.map((r) => r.server_id);
  let servers = [];
  let channels = [];
  if (ids.length) {
    const [s, c] = await Promise.all([
      db().from("servers").select("id, name, icon_url, banner_url, description, owner_id, directory_hidden_at, welcome_channel_id").in("id", ids),
      db().from("server_channels").select("id, server_id, name, type, position, parent_id").in("server_id", ids).order("position", { ascending: true }),
    ]);
    if (s.error) throw s.error;
    servers = s.data || [];
    channels = c.error ? [] : c.data || [];
  }
  const byId = new Map(servers.map((s) => [String(s.id), s]));
  const chans = new Map();
  for (const ch of channels) {
    const k = String(ch.server_id);
    if (!chans.has(k)) chans.set(k, []);
    const list = chans.get(k);
    if (list.length < CHANNELS_PER_SERVER) list.push(ch);
  }
  const out = [];
  for (const r of rows) {
    const s = byId.get(String(r.server_id));
    // A server Descall moderation hid, or that was deleted, leaves the list by itself.
    if (!s || s.directory_hidden_at) continue;
    const list = chans.get(String(s.id)) || [];
    out.push({
      key: r.key,
      serverId: String(s.id),
      order: Number(r.sort_order) || 0,
      wave: Number(r.wave) || 1,
      active: true,
      minAge: r.min_age == null ? null : Number(r.min_age),
      tags: Array.isArray(r.tags) ? r.tags : [],
      name: s.name || "",
      description: s.description || "",
      iconUrl: s.icon_url || null,
      bannerUrl: s.banner_url || null,
      ownerId: s.owner_id ? String(s.owner_id) : null,
      welcomeChannelId: s.welcome_channel_id ? String(s.welcome_channel_id) : null,
      text: list.filter((c) => c.type === "text" || c.type === "announcement").map((c) => ({ id: String(c.id), name: c.name })),
      voice: list.filter((c) => c.type === "voice" || c.type === "stage").map((c) => ({ id: String(c.id), name: c.name })),
    });
  }
  return { ready: true, rows: out };
}

const catalogLoader = createCachedLoader({
  name: "interest-servers-catalog",
  ttlMs: CATALOG_TTL_MS || 1,
  max: 2,
  load: () => loadCatalog(),
});

/** { ready, rows } (rows sorted by sort_order). Errors read as an empty, not-ready catalog. */
async function catalog({ fresh = false } = {}) {
  try {
    if (fresh || !CATALOG_TTL_MS) return await loadCatalog();
    return await catalogLoader.get("all");
  } catch (err) {
    console.warn("[interestServers] catalog failed:", err?.message || err);
    return { ready: false, rows: [], failed: true };
  }
}

function forgetCatalog() {
  try {
    catalogLoader.invalidate?.("all");
  } catch {
    /* ignore */
  }
}

/** The person's row: { ready, row: { answers, status, joinedAt, updatedAt } | null }. */
async function getAnswers(userId) {
  const { data, error } = await db()
    .from("user_interest_answers")
    .select("answers, status, joined_at, updated_at, created_at")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    if (isMissing(error)) return { ready: false, row: null };
    throw error;
  }
  if (!data) return { ready: true, row: null };
  return {
    ready: true,
    row: {
      answers: model.sanitizeAnswers(data.answers),
      status: data.status || "done",
      joinedAt: data.joined_at || null,
      updatedAt: data.updated_at || null,
      createdAt: data.created_at || null,
    },
  };
}

/** Save (upsert) the answers with a status. Throws NOT_READY before the migration. */
async function saveAnswers(userId, answers, { status = "done", joined = false } = {}) {
  const now = new Date().toISOString();
  const row = { user_id: userId, answers: model.sanitizeAnswers(answers), status, updated_at: now };
  if (joined) row.joined_at = now;
  const { error } = await db().from("user_interest_answers").upsert(row, { onConflict: "user_id" });
  if (error) {
    if (isMissing(error)) throw notReady();
    throw error;
  }
  return row;
}

async function markJoined(userId) {
  const { error } = await db().from("user_interest_answers").update({ joined_at: new Date().toISOString() }).eq("user_id", userId);
  if (error && isMissing(error)) throw notReady();
  if (error) throw error;
}

/** "Sil": the answers are gone; the row stays as `cleared` so nobody is asked full screen again. */
async function clearAnswers(userId) {
  const { error } = await db()
    .from("user_interest_answers")
    .upsert({ user_id: userId, answers: {}, status: "cleared", updated_at: new Date().toISOString() }, { onConflict: "user_id" });
  if (error) {
    if (isMissing(error)) throw notReady();
    throw error;
  }
}

/**
 * The flow is about to open by itself (new or legacy account): claim it once per account,
 * on the server, so a second device (or a second tab) never opens it again. Writes a
 * `skipped` row only when the person has none: answering later overwrites it with `done`;
 * closing the app mid-flow leaves `skipped` (Ayarlar reopens it). Returns { claimed }.
 */
async function claimAutoOpen(userId) {
  const { data, error } = await db()
    .from("user_interest_answers")
    .upsert({ user_id: userId, answers: {}, status: "skipped", updated_at: new Date().toISOString() }, { onConflict: "user_id", ignoreDuplicates: true })
    .select("user_id");
  if (error) {
    if (isMissing(error)) throw notReady();
    throw error;
  }
  return { claimed: Array.isArray(data) ? data.length > 0 : Boolean(data) };
}

/** For the KVKK export: the stored row as it is, or null. */
async function exportRow(userId) {
  const { data, error } = await db()
    .from("user_interest_answers")
    .select("answers, status, joined_at, created_at, updated_at")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) return { available: !isMissing(error), row: null };
  return { available: true, row: data || null };
}

module.exports = { catalog, forgetCatalog, getAnswers, saveAnswers, markJoined, clearAnswers, claimAutoOpen, exportRow, isMissing, notReady };
