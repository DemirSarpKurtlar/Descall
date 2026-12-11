"use strict";

/**
 * Hesabı yönet (Dec 2026, owner request): the owner account fixes the sign-in details of a
 * person who cannot get in (forgot the password or the username, no e-mail). Pure checks for
 * routes/adminAccountManage.js. The user-facing cooldowns and e-mail codes do not apply, the
 * basic rules do: format and length, unique, no reserved or staff-looking names.
 */

const signupRules = require("./signupRules");
const { isReservedUsername, isProtectedAccountUsername, RESERVED_USERNAMES } = require("./usernamePolicy");

const DISPLAY_NAME_MAX = 32;

/** Lower case, letters and digits only: "Ad.Min" and "a_d-m_i_n" read as "admin". */
function squash(raw) {
  return String(raw || "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

const SQUASHED_RESERVED = new Set([...RESERVED_USERNAMES].map(squash).filter(Boolean));

/** A name that reads as staff: a reserved name, or one that has "admin" / starts with "descall". */
function looksLikeStaff(raw) {
  const s = squash(raw);
  if (!s) return false;
  if (SQUASHED_RESERVED.has(s)) return true;
  if (s.includes("admin")) return true;
  if (s.startsWith("descall")) return true;
  return false;
}

/** { code, message } | null */
function usernameProblem(raw) {
  const issue = signupRules.usernameIssue(raw);
  if (issue) return { code: issue.code, message: issue.message };
  if (isReservedUsername(raw) || isProtectedAccountUsername(raw) || looksLikeStaff(raw)) {
    return { code: "username_reserved", message: signupRules.USERNAME_MESSAGES.username_reserved };
  }
  return null;
}

/** Trimmed, one space between words, no control or invisible characters. */
function cleanDisplayName(raw) {
  return String(raw ?? "")
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function displayNameProblem(clean) {
  if ([...clean].length > DISPLAY_NAME_MAX) return { code: "display_name_long", message: "Display name must be at most 32 characters." };
  if (clean && looksLikeStaff(clean)) return { code: "display_name_reserved", message: "That display name looks like a Descall team name. Pick another one." };
  return null;
}

function cleanEmail(raw) {
  return String(raw ?? "").trim().toLowerCase();
}

/**
 * Body of PATCH /admin/people/:id/account -> what to change.
 * Fields left out (undefined) stay as they are. `current` is the users row.
 * @returns {{ ok: true, changes: { username?: string, displayName?: string|null, email?: string, emailVerified?: boolean } }
 *          | { ok: false, field: string, code: string, message: string }}
 */
function planChanges(body = {}, current = {}) {
  const changes = {};
  if (body.username !== undefined) {
    if (typeof body.username !== "string") return { ok: false, field: "username", code: "username_type", message: signupRules.USERNAME_MESSAGES.username_short };
    const next = body.username.trim();
    if (next !== String(current.username || "")) {
      const p = usernameProblem(next);
      if (p) return { ok: false, field: "username", ...p };
      changes.username = next;
    }
  }
  if (body.displayName !== undefined) {
    if (body.displayName !== null && typeof body.displayName !== "string") return { ok: false, field: "displayName", code: "display_name_type", message: "Invalid display name." };
    const next = cleanDisplayName(body.displayName);
    if (next !== String(current.display_name || "")) {
      const p = displayNameProblem(next);
      if (p) return { ok: false, field: "displayName", ...p };
      changes.displayName = next || null;
    }
  }
  if (body.email !== undefined) {
    if (typeof body.email !== "string") return { ok: false, field: "email", code: "email_invalid", message: "Enter a valid email address." };
    const next = cleanEmail(body.email);
    const verified = body.emailVerified !== false;
    const same = next === cleanEmail(current.email);
    if (!next) {
      if (current.email) return { ok: false, field: "email", code: "email_missing", message: "An email address can't be removed here." };
    } else if (!same || verified !== Boolean(current.email_confirmed_at)) {
      const code = signupRules.emailIssueCode(next);
      if (code) return { ok: false, field: "email", code, message: "Enter a valid email address." };
      changes.email = next;
      changes.emailVerified = verified;
    }
  }
  return { ok: true, changes };
}

module.exports = {
  DISPLAY_NAME_MAX,
  squash,
  looksLikeStaff,
  usernameProblem,
  cleanDisplayName,
  displayNameProblem,
  cleanEmail,
  planChanges,
};
