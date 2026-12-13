/**
 * Sign-up attempts the card stopped before POST /auth/register (a missing birth date, the
 * terms box, a name or password the rules refuse). Since the card checks everything first
 * (28 Nov 2026), these never reached the server, so Kayıt İstatistikleri showed ~0 failures
 * while mobile email sign-ups fell. One small beacon per reason and card: POST
 * /auth/register/blocked { reason, surface, platform } -> a `signup_attempts` row (failed,
 * validation) and the server's [signup-fail] log line. Counts and closed reason codes only:
 * never the email, the name, the password or the birth date. Never throws.
 */

/** Codes the card can stop on (backend lib/signupRules.js SIGNUP_FAIL_DETAILS subset). */
export const BLOCKED_REASONS = Object.freeze([
  "terms_missing",
  "birth_date_invalid",
  "under_age",
  "username_short",
  "username_long",
  "username_chars",
  "username_reserved",
  "username_taken",
  "password_short",
  "password_long",
  "password_breached",
  "email_missing",
  "email_invalid",
]);
const ALLOWED = new Set(BLOCKED_REASONS);
const SURFACES = new Set(["site", "modal", "desktop", "ios", "android"]);

/** The code a blocked submit reports, or null (pure). */
export function blockedReason(code) {
  const c = String(code || "").toLowerCase();
  return ALLOWED.has(c) ? c : null;
}

const sent = new Set();

/**
 * One beacon per card instance and reason (`cardKey` = the card's id). Returns true when a
 * beacon was sent. `send` is injectable for tests.
 */
export function reportSignupBlocked({ reason, surface, platform = "", cardKey = "" } = {}, send = defaultSend) {
  const code = blockedReason(reason);
  if (!code) return false;
  const key = `${cardKey}:${code}`;
  if (sent.has(key)) return false;
  sent.add(key);
  const body = {
    reason: code,
    surface: SURFACES.has(surface) ? surface : "site",
    ...(platform ? { platform } : {}),
  };
  try {
    send(body);
  } catch {
    /* never breaks the card */
  }
  return true;
}

function defaultSend(body) {
  if (typeof fetch !== "function") return;
  import("../nodeRouting.js")
    .then(({ apiBase }) =>
      fetch(`${apiBase()}/auth/register/blocked`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        keepalive: true,
        credentials: "omit",
      })
    )
    .catch(() => {});
}

/** Tests only. */
export function __resetSignupBlocked() {
  sent.clear();
}
