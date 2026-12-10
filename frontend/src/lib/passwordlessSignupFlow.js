/**
 * Passwordless sign-up ("Şifresiz" tab of the Uyarlanan kart): what happens when the
 * passkey step does not end with a passkey (backend lib/passwordlessSignup.js has the why).
 *
 * The account exists from POST /auth/register on; its session only lives on the card while
 * the passkey step runs. Cancelled or failed -> POST /auth/register/abandon closes it:
 *   "closed"  the account is gone: the card goes back to the form with a message;
 *   "kept"    the server says the account has a way in after all (the key was saved, the
 *             answer got lost): it opens like a finished sign-up;
 *   "failed"  the account could not be closed (network, too old): it opens anyway and the
 *             "Passkey ekle" step (SignInMethodGate) asks for a key or a password, because
 *             an account nobody can sign in to again is the one outcome that must not be.
 */

/** Error the card recognises: the sign-up ended without an account. */
export const PASSKEY_SIGNUP_CANCELLED = "passkey_signup_cancelled";

export function passkeySignupCancelledError(cause) {
  const err = new Error("The passkey was not created, so no account was opened.");
  err.code = PASSKEY_SIGNUP_CANCELLED;
  err.cause = cause || null;
  return err;
}

const KEPT_CODES = new Set(["abandon_has_passkey", "abandon_has_sign_in"]);

/**
 * @param {string} token  the new account's session
 * @param {{ abandon: (token: string) => Promise<any>, attempts?: number, wait?: (ms: number) => Promise<void> }} o
 * @returns {Promise<"closed" | "kept" | "failed">}
 */
export async function settleAbandonedSignup(token, { abandon, attempts = 3, wait = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  if (!token || typeof abandon !== "function") return "failed";
  for (let i = 0; i < attempts; i += 1) {
    try {
      const res = await abandon(token);
      if (res?.status === "closed") return "closed";
      return "failed";
    } catch (err) {
      const code = err?.body?.code || err?.code || "";
      if (KEPT_CODES.has(code)) return "kept";
      // Gone already (closed by an earlier try whose answer got lost): nothing to sign in to.
      if (code === "abandon_not_found" || err?.status === 401) return "closed";
      // A definite "no" (too old, unknown passkey state): trying again will not change it.
      if (err?.status === 409 || err?.status === 403) return "failed";
      if (i < attempts - 1) await wait(600 * (i + 1));
    }
  }
  return "failed";
}
