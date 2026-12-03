"use strict";

/**
 * Database side of Ayarlar v4 Hesabım + Güvenlik (supabase/migrations/20261130s_account_security.sql):
 * public.account_security, public.user_known_devices, public.user_trusted_devices.
 * Service role only. Before the migration every read answers ready:false with the defaults,
 * every write { ok:false, error:"not_ready" }, and nothing throws. A missing table is
 * re-checked after a minute (the migration may be applied while the server runs).
 */

const model = require("./model");

let dbOverride = null;
const db = () => dbOverride || require("../../db/supabase");

const RECHECK_MS = 60 * 1000;
const missing = new Map(); // table -> time it was found missing

function isMissingTable(err) {
  if (!err) return false;
  const code = String(err.code || "");
  const msg = String(err.message || "");
  return code === "42P01" || code === "PGRST205" || code === "PGRST204" || /does not exist|Could not find the table|schema cache/i.test(msg);
}

function knownMissing(table, now = Date.now()) {
  const at = missing.get(table);
  if (!at) return false;
  if (now - at > RECHECK_MS) {
    missing.delete(table);
    return false;
  }
  return true;
}

function noteError(table, error) {
  if (isMissingTable(error)) {
    if (!missing.has(table)) console.warn(`[accountSecurity] ${table} missing: apply supabase/migrations/20261130s_account_security.sql`);
    missing.set(table, Date.now());
    return "not_ready";
  }
  return "failed";
}

/* ---------------- account_security (prefs, password change, freeze) ---------------- */

async function readRow(userId) {
  if (!userId) return { ready: false, row: null };
  if (knownMissing("account_security")) return { ready: false, row: null };
  try {
    const { data, error } = await db().from("account_security").select("*").eq("user_id", userId).maybeSingle();
    if (error) {
      noteError("account_security", error);
      return { ready: false, row: null };
    }
    return { ready: true, row: data || null };
  } catch {
    return { ready: false, row: null };
  }
}

async function readPrefs(userId) {
  const { ready, row } = await readRow(userId);
  return { ready, prefs: model.prefsFromRow(row), row };
}

async function upsertRow(userId, patch) {
  if (knownMissing("account_security")) return { ok: false, error: "not_ready" };
  try {
    const { data, error } = await db()
      .from("account_security")
      .upsert({ user_id: userId, ...patch, updated_at: new Date().toISOString() }, { onConflict: "user_id" })
      .select("*")
      .maybeSingle();
    if (error) return { ok: false, error: noteError("account_security", error) };
    return { ok: true, row: data || null };
  } catch {
    return { ok: false, error: "failed" };
  }
}

async function savePrefs(userId, patch) {
  const res = await upsertRow(userId, patch);
  if (!res.ok) return res;
  return { ok: true, prefs: model.prefsFromRow(res.row) };
}

async function notePasswordChanged(userId, at = new Date().toISOString()) {
  return upsertRow(userId, { password_changed_at: at });
}

async function setFrozen(userId, frozenAt) {
  return upsertRow(userId, { frozen_at: frozenAt });
}

/** Frozen accounts among `userIds` (Set). Unknown / not ready = none. */
async function frozenSet(userIds) {
  const ids = [...new Set((userIds || []).filter(Boolean).map(String))];
  const out = new Set();
  if (!ids.length || knownMissing("account_security")) return out;
  try {
    const { data, error } = await db().from("account_security").select("user_id, frozen_at").in("user_id", ids);
    if (error) {
      noteError("account_security", error);
      return out;
    }
    for (const r of data || []) if (r?.frozen_at) out.add(String(r.user_id));
  } catch {
    /* fail open: nobody hidden */
  }
  return out;
}

/* ---------------- user_known_devices ---------------- */

async function knownDeviceKeys(userId) {
  if (knownMissing("user_known_devices")) return { ready: false, keys: [] };
  try {
    const { data, error } = await db().from("user_known_devices").select("device_key").eq("user_id", userId).limit(200);
    if (error) {
      noteError("user_known_devices", error);
      return { ready: false, keys: [] };
    }
    return { ready: true, keys: (data || []).map((r) => r.device_key).filter(Boolean) };
  } catch {
    return { ready: false, keys: [] };
  }
}

async function rememberDevices(userId, entries) {
  const list = (entries || []).filter((e) => e && e.key);
  if (!list.length || knownMissing("user_known_devices")) return { ok: false };
  const now = new Date().toISOString();
  try {
    const rows = list.map((e) => ({ user_id: userId, device_key: e.key, label: e.label ? String(e.label).slice(0, 80) : null, last_seen_at: now }));
    const { error } = await db().from("user_known_devices").upsert(rows, { onConflict: "user_id,device_key" });
    if (error) return { ok: false, error: noteError("user_known_devices", error) };
    return { ok: true };
  } catch {
    return { ok: false };
  }
}

/* ---------------- user_trusted_devices ---------------- */

async function listTrusted(userId, now = Date.now()) {
  if (knownMissing("user_trusted_devices")) return { ready: false, devices: [] };
  try {
    const { data, error } = await db()
      .from("user_trusted_devices")
      .select("device_hash, label, created_at, expires_at, last_used_at")
      .eq("user_id", userId)
      .limit(50);
    if (error) {
      noteError("user_trusted_devices", error);
      return { ready: false, devices: [] };
    }
    return { ready: true, devices: (data || []).filter((r) => model.isTrustActive(r, now)) };
  } catch {
    return { ready: false, devices: [] };
  }
}

async function isTrusted(userId, deviceHash, now = Date.now()) {
  if (!userId || !deviceHash || knownMissing("user_trusted_devices")) return false;
  try {
    const { data, error } = await db()
      .from("user_trusted_devices")
      .select("device_hash, expires_at")
      .eq("user_id", userId)
      .eq("device_hash", deviceHash)
      .maybeSingle();
    if (error) {
      noteError("user_trusted_devices", error);
      return false;
    }
    return model.isTrustActive(data, now);
  } catch {
    return false;
  }
}

async function trustDevice(userId, deviceHash, label, now = Date.now()) {
  if (knownMissing("user_trusted_devices")) return { ok: false, error: "not_ready" };
  try {
    const row = {
      user_id: userId,
      device_hash: deviceHash,
      label: label ? String(label).slice(0, 80) : null,
      created_at: new Date(now).toISOString(),
      expires_at: model.trustExpiry(now),
      last_used_at: null,
    };
    const { error } = await db().from("user_trusted_devices").upsert(row, { onConflict: "user_id,device_hash" });
    if (error) return { ok: false, error: noteError("user_trusted_devices", error) };
    return { ok: true, expiresAt: row.expires_at };
  } catch {
    return { ok: false, error: "failed" };
  }
}

async function untrustDevice(userId, deviceHash) {
  if (knownMissing("user_trusted_devices")) return { ok: false, error: "not_ready" };
  try {
    const { error } = await db().from("user_trusted_devices").delete().eq("user_id", userId).eq("device_hash", deviceHash);
    if (error) return { ok: false, error: noteError("user_trusted_devices", error) };
    return { ok: true };
  } catch {
    return { ok: false, error: "failed" };
  }
}

async function clearTrusted(userId) {
  if (knownMissing("user_trusted_devices")) return { ok: false, error: "not_ready" };
  try {
    const { error } = await db().from("user_trusted_devices").delete().eq("user_id", userId);
    if (error) return { ok: false, error: noteError("user_trusted_devices", error) };
    return { ok: true };
  } catch {
    return { ok: false, error: "failed" };
  }
}

async function touchTrusted(userId, deviceHash) {
  if (knownMissing("user_trusted_devices")) return;
  try {
    await db().from("user_trusted_devices").update({ last_used_at: new Date().toISOString() }).eq("user_id", userId).eq("device_hash", deviceHash);
  } catch {
    /* best effort */
  }
}

function __setDbForTests(fake) {
  dbOverride = fake;
  missing.clear();
}

module.exports = {
  isMissingTable,
  readRow,
  readPrefs,
  savePrefs,
  upsertRow,
  notePasswordChanged,
  setFrozen,
  frozenSet,
  knownDeviceKeys,
  rememberDevices,
  listTrusted,
  isTrusted,
  trustDevice,
  untrustDevice,
  clearTrusted,
  touchTrusted,
  __setDbForTests,
};
