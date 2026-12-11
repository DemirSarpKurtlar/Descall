"use strict";

/**
 * Admin-set temporary password (Dec 2026, owner request: friends who forgot their password or
 * have no e-mail). Only the owner account sets it (routes/adminAccountManage.js); the person
 * signs in with it once and must pick a new password before a session exists:
 *
 *   POST /auth/login (right temporary password) -> { passwordChangeRequired, changeToken }
 *   POST /auth/password/change-required { changeToken, newPassword } -> the normal login body
 *
 * State: users.must_change_password + users.temp_password_expires_at
 * (supabase/migrations/20261210a_admin_temp_password.sql). Before that migration the columns
 * are missing: the flag reads as "not required" (sign-in works as before) and the admin
 * route refuses to set a temporary password (503 NOT_READY), so a temporary password never
 * exists without the forced change and its 24 hour limit.
 */

const crypto = require("crypto");

const TEMP_TTL_MS = 24 * 60 * 60 * 1000;
const FLAG_COLS = "must_change_password, temp_password_expires_at";
// No 0/O, 1/l/I: read aloud or typed from a phone screen.
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";

function db() {
  return require("../db/supabase");
}

function isMissingColumn(err) {
  if (!err) return false;
  const code = String(err.code || "");
  const msg = String(err.message || "");
  return code === "42703" || code === "PGRST204" || /column .* does not exist|could not find the .* column|schema cache/i.test(msg);
}

/** Pure: is the flag on, and has the temporary password run out? */
function flagState(row, now = Date.now()) {
  if (!row || !row.must_change_password) return { required: false, expired: false, expiresAt: null };
  const at = row.temp_password_expires_at ? Date.parse(row.temp_password_expires_at) : NaN;
  const expired = Number.isFinite(at) ? at <= now : false;
  return { required: true, expired, expiresAt: Number.isFinite(at) ? new Date(at).toISOString() : null };
}

/** { ready, required, expired, expiresAt }; a missing column or a read error = not required. */
async function readFlag(userId, { now = Date.now() } = {}) {
  try {
    const { data, error } = await db().from("users").select(FLAG_COLS).eq("id", userId).maybeSingle();
    if (error) {
      if (!isMissingColumn(error)) console.warn("[forcedPasswordChange] flag read failed:", error.message || error);
      return { ready: !isMissingColumn(error), required: false, expired: false, expiresAt: null };
    }
    return { ready: true, ...flagState(data, now) };
  } catch (err) {
    console.warn("[forcedPasswordChange] flag read failed:", err?.message || err);
    return { ready: false, required: false, expired: false, expiresAt: null };
  }
}

/**
 * Writes the temporary password hash and the flag in ONE update, so before the migration
 * nothing is written at all.
 * @returns {{ ok: true, expiresAt: string } | { ok: false, code: "NOT_READY" | "DB_ERROR" }}
 */
async function setTemporary(userId, passwordHash, { now = Date.now() } = {}) {
  const expiresAt = new Date(now + TEMP_TTL_MS).toISOString();
  const { error } = await db()
    .from("users")
    .update({
      password_hash: passwordHash,
      must_change_password: true,
      temp_password_expires_at: expiresAt,
      password_reset_token: null,
      password_reset_sent_at: null,
    })
    .eq("id", userId);
  if (error) {
    if (isMissingColumn(error)) return { ok: false, code: "NOT_READY" };
    console.error("[forcedPasswordChange] set failed:", error.message || error);
    return { ok: false, code: "DB_ERROR" };
  }
  return { ok: true, expiresAt };
}

/** After any password change: the flag goes off (best effort, quiet before the migration). */
async function clear(userId) {
  try {
    const { error } = await db().from("users").update({ must_change_password: false, temp_password_expires_at: null }).eq("id", userId);
    if (error && !isMissingColumn(error)) console.warn("[forcedPasswordChange] clear failed:", error.message || error);
  } catch {
    /* best effort */
  }
}

/** Short fingerprint of a bcrypt hash (the change token is bound to it). */
function hashFingerprint(passwordHash) {
  return crypto.createHash("sha256").update(String(passwordHash || "")).digest("base64url").slice(0, 22);
}

/** 3 groups of 4 from ALPHABET: about 69 bits, e.g. "hT4q-8MzK-p2Wd". */
function generateTempPassword(randomBytes = crypto.randomBytes) {
  const groups = [];
  for (let g = 0; g < 3; g += 1) {
    let part = "";
    while (part.length < 4) {
      const b = randomBytes(1)[0];
      // Rejection sampling keeps every character equally likely.
      if (b < 256 - (256 % ALPHABET.length)) part += ALPHABET[b % ALPHABET.length];
    }
    groups.push(part);
  }
  return groups.join("-");
}

function signChangeToken(user) {
  return require("../config/jwt").signPasswordChangeToken({ id: user.id, ph: hashFingerprint(user.password_hash) });
}

/** The decoded change token or null (wrong scope, expired, bad signature). */
function readChangeToken(token) {
  try {
    const d = require("../config/jwt").verifyToken(String(token || ""));
    if (!d || d.scope !== "password_change" || !d.sub || typeof d.ph !== "string") return null;
    return d;
  } catch {
    return null;
  }
}

module.exports = {
  TEMP_TTL_MS,
  ALPHABET,
  isMissingColumn,
  flagState,
  readFlag,
  setTemporary,
  clear,
  hashFingerprint,
  generateTempPassword,
  signChangeToken,
  readChangeToken,
};
