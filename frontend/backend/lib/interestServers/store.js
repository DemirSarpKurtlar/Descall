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
/**
 * The invite card's columns (migration 20261218p_personalize_invite.sql) may not exist yet:
 * then reads and writes fall back to the base row, re-checked every INVITE_RECHECK_MS.
 */
const INVITE_RECHECK_MS = process.env.NODE_ENV === "test" ? 0 : 10 * 60_000;
const INVITE_DAYS = 7;
let inviteColsMissingUntil = 0;
const inviteCols = () => Date.now() >= inviteColsMissingUntil;
const noInviteCols = () => {
  inviteColsMissingUntil = Date.now() + INVITE_RECHECK_MS;
};
const BASE_COLS = "answers, status, joined_at, updated_at, created_at";

async function getAnswers(userId) {
  const read = (cols) => db().from("user_interest_answers").select(cols).eq("user_id", userId).maybeSingle();
  let withInvite = inviteCols();
  let { data, error } = withInvite ? await read(`${BASE_COLS}, invite_count, invite_next_at`) : await read(BASE_COLS);
  if (error && withInvite && isMissing(error)) {
    ({ data, error } = await read(BASE_COLS));
    if (!error) noInviteCols();
    withInvite = false;
  }
  if (error) {
    if (isMissing(error)) return { ready: false, row: null };
    throw error;
  }
  if (!data) return { ready: true, row: null, invite: withInvite };
  return {
    ready: true,
    invite: withInvite,
    row: {
      answers: model.sanitizeAnswers(data.answers),
      status: data.status || "done",
      joinedAt: data.joined_at || null,
      updatedAt: data.updated_at || null,
      createdAt: data.created_at || null,
      inviteCount: Number(data.invite_count) || 0,
      inviteNextAt: data.invite_next_at || null,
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
 * The flow (new account) or the invite card (older account) is about to open by itself:
 * claim it on the server, so a second device (or a second tab) never opens it too. Writes a
 * `skipped` row only when the person has none: answering later overwrites it with `done`;
 * closing the app mid-flow leaves `skipped` (Ayarlar reopens it).
 *   invite (older account)  first showing: invite_count 1 and invite_next_at = 7 days later
 *                           (one more showing then, unless "Başla" or answering clears it);
 *                           `again`: the second and last showing (invite_count 1 -> 2, only
 *                           once invite_next_at has passed), invite_next_at cleared.
 * Returns { claimed, nextAt } (nextAt: when the card may come back, null = never).
 */
async function claimAutoOpen(userId, { invite = false, again = false } = {}) {
  const now = new Date();
  const table = () => db().from("user_interest_answers");
  const claimed = (data) => (Array.isArray(data) ? data.length > 0 : Boolean(data));
  if (again) {
    if (!inviteCols()) return { claimed: false, nextAt: null };
    const { data, error } = await table()
      .update({ invite_count: 2, invite_next_at: null })
      .eq("user_id", userId)
      .eq("status", "skipped")
      .eq("invite_count", 1)
      .lte("invite_next_at", now.toISOString())
      .select("user_id");
    if (error) {
      if (isMissing(error)) {
        noInviteCols();
        return { claimed: false, nextAt: null };
      }
      throw error;
    }
    return { claimed: claimed(data), nextAt: null };
  }
  const base = { user_id: userId, answers: {}, status: "skipped", updated_at: now.toISOString() };
  const insert = (row) => table().upsert(row, { onConflict: "user_id", ignoreDuplicates: true }).select("user_id");
  if (invite && inviteCols()) {
    const nextAt = new Date(now.getTime() + INVITE_DAYS * 86400_000).toISOString();
    const { data, error } = await insert({ ...base, invite_count: 1, invite_next_at: nextAt });
    if (!error) return { claimed: claimed(data), nextAt: claimed(data) ? nextAt : null };
    if (!isMissing(error)) throw error;
    noInviteCols();
  }
  const { data, error } = await insert(base);
  if (error) {
    if (isMissing(error)) throw notReady();
    throw error;
  }
  return { claimed: claimed(data), nextAt: null };
}

/**
 * The invite card's buttons. "start" (Başla): never by itself again (the flow then saves
 * done / skipped as usual). "later" (Şimdi değil, X): after the first showing it comes back
 * once, INVITE_DAYS from now; after the second, never. Returns { nextAt }.
 */
async function inviteAction(userId, action) {
  if (!inviteCols()) return { nextAt: null };
  const mine = await getAnswers(userId);
  if (!mine.ready || !mine.invite || !mine.row) return { nextAt: null };
  const nextAt = action === "later" && mine.row.status === "skipped" && mine.row.inviteCount === 1 ? new Date(Date.now() + INVITE_DAYS * 86400_000).toISOString() : null;
  if ((mine.row.inviteNextAt || null) === nextAt) return { nextAt };
  const { error } = await db().from("user_interest_answers").update({ invite_next_at: nextAt }).eq("user_id", userId);
  if (error) {
    if (isMissing(error)) {
      noInviteCols();
      return { nextAt: null };
    }
    throw error;
  }
  return { nextAt };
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

module.exports = { catalog, forgetCatalog, getAnswers, saveAnswers, markJoined, clearAnswers, claimAutoOpen, inviteAction, exportRow, isMissing, notReady, INVITE_DAYS };
