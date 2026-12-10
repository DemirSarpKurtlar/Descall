"use strict";

/**
 * Passwordless sign-up ("Şifresiz", Uyarlanan kart) and accounts with no way in.
 *
 * POST /auth/register { passwordless: true } creates the account with auth_provider
 * "passkey" and no password; the card then creates the passkey with the register
 * session (a sign-in younger than 10 minutes is the passkey re-auth proof). Owner rule
 * (Dec 2026): if that passkey is cancelled or fails, NO account may remain.
 *
 * Why "create, then abandon" and not "create the account only once the passkey exists":
 * the passkey ceremony runs on three paths (web WebAuthn, the iOS / Android native
 * plugins, and the desktop browser handoff with its polling), all of which register the
 * key for a signed-in account (routes/passkeys.js /register/*, /handoff/register). An
 * account-less "pending sign-up" ceremony would need a second copy of all three, and a
 * "pending" account state needs a users column (a migration) plus a check on every
 * route. Instead:
 *   - the client keeps the new account's session only while the passkey step runs;
 *   - on cancel / failure it calls POST /auth/register/abandon, which closes the account
 *     at once (anonymized like a finished deletion: username and email are free again)
 *     ONLY while it is a brand-new passwordless account with no sign-in method at all
 *     (no password, no passkey, no Google / Apple), so the route can never close an
 *     account someone can still sign in to;
 *   - an account that still ends up with no way in (the app was killed on the passkey
 *     step, the abandon call failed, or the 4.3.5 bug that skipped the passkey) is asked
 *     for a passkey (or a password) by the blocking "Passkey ekle" step after sign-in
 *     (GET /auth/me needsSignInMethod, components/auth/SignInMethodGate.jsx).
 */

/** The abandon route only closes accounts this young (the passkey step is a minute). */
const ABANDON_WINDOW_MS = 60 * 60 * 1000;

const USER_COLS = "id, username, email, email_confirmed_at, password_hash, google_id, apple_sub, auth_provider, created_at, deleted_at, deletion_requested_at";

function isMissingTable(err) {
  const code = String(err?.code || "");
  return code === "42P01" || code === "PGRST205" || /does not exist|Could not find the table|schema cache/i.test(String(err?.message || ""));
}

function defaultDeps() {
  return { db: require("../db/supabase"), now: () => Date.now() };
}

/** Passkeys of the account (any row; a missing passkey table means none). null = unknown. */
async function passkeyCount(userId, deps = defaultDeps()) {
  try {
    const { count, error } = await deps.db.from("passkey_credentials").select("id", { count: "exact", head: true }).eq("user_id", userId);
    if (error) return isMissingTable(error) ? 0 : null;
    return Number(count) || 0;
  } catch {
    return null;
  }
}

/**
 * A passwordless account (auth_provider "passkey") with no password, no passkey and no
 * Google / Apple link: nothing but an existing session can open it.
 */
function lacksSignInMethod(user, passkeys) {
  if (!user || user.deleted_at) return false;
  if (String(user.auth_provider || "") !== "passkey") return false;
  if (user.password_hash || user.google_id || user.apple_sub) return false;
  return passkeys === 0;
}

async function loadUser(userId, deps) {
  const { data, error } = await deps.db.from("users").select(USER_COLS).eq("id", userId).maybeSingle();
  if (error) throw error;
  return data || null;
}

/**
 * { user, noWayIn }: noWayIn only when it is certain (a failed lookup answers false, so
 * nothing is ever blocked or closed on a database hiccup).
 */
async function signInMethodState(userId, deps = defaultDeps()) {
  let user = null;
  try {
    user = await loadUser(userId, deps);
  } catch {
    return { user: null, noWayIn: false };
  }
  // Cheap first: only a passwordless account needs the passkey count.
  if (!user || user.password_hash || String(user.auth_provider || "") !== "passkey") return { user, noWayIn: false };
  const passkeys = await passkeyCount(userId, deps);
  return { user, noWayIn: lacksSignInMethod(user, passkeys) };
}

/**
 * Whether POST /auth/register/abandon may close this account now.
 * @returns {"ok"|"not_found"|"has_passkey"|"has_sign_in"|"too_old"|"unknown"}
 */
function abandonVerdict(user, passkeys, nowMs) {
  if (!user || user.deleted_at || user.deletion_requested_at) return "not_found";
  if (String(user.auth_provider || "") !== "passkey" || user.password_hash || user.google_id || user.apple_sub) return "has_sign_in";
  if (passkeys === null) return "unknown";
  if (passkeys > 0) return "has_passkey";
  const created = Date.parse(user.created_at || "");
  if (!Number.isFinite(created) || nowMs - created > ABANDON_WINDOW_MS || nowMs - created < -60 * 1000) return "too_old";
  return "ok";
}

module.exports = { ABANDON_WINDOW_MS, USER_COLS, passkeyCount, lacksSignInMethod, signInMethodState, abandonVerdict, loadUser, defaultDeps };
