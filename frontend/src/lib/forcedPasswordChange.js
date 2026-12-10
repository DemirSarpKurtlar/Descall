/**
 * Temporary password from the Descall team (Dec 2026, backend lib/forcedPasswordChange.js):
 * the right temporary password answers { passwordChangeRequired, changeToken } instead of a
 * session; the person picks a new password and POST /auth/password/change-required answers the
 * normal sign-in body (or requires2fa). components/auth/ForcedPasswordChangeSheet.jsx asks.
 *
 * The marketing shell (site/MarketingBoot.jsx) has no full catalogs, so it keeps the step for
 * 15 minutes in sessionStorage and opens the app, which shows the sheet (App.jsx).
 */
const KEY = "descall:pwChange";
const TTL_MS = 15 * 60 * 1000;

export function isPasswordChangeRequired(body) {
  return Boolean(body && body.passwordChangeRequired && typeof body.changeToken === "string" && body.changeToken);
}

/** { changeToken, username } from a login answer, or null. */
export function forcedChangeFrom(body) {
  if (!isPasswordChangeRequired(body)) return null;
  return { changeToken: body.changeToken, username: typeof body.username === "string" ? body.username : "" };
}

export function stashForcedChange(body, store = globalThis.sessionStorage, now = Date.now()) {
  const v = forcedChangeFrom(body);
  if (!v) return false;
  try {
    store?.setItem(KEY, JSON.stringify({ ...v, at: now }));
    return true;
  } catch {
    return false;
  }
}

export function takeForcedChange(store = globalThis.sessionStorage, now = Date.now()) {
  try {
    const raw = store?.getItem(KEY);
    if (!raw) return null;
    store.removeItem(KEY);
    const v = JSON.parse(raw);
    if (!v || typeof v.at !== "number" || now - v.at > TTL_MS || typeof v.changeToken !== "string" || !v.changeToken) return null;
    return { changeToken: v.changeToken, username: typeof v.username === "string" ? v.username : "" };
  } catch {
    return null;
  }
}

export async function submitForcedPasswordChange(changeToken, newPassword) {
  const { httpRequest } = await import("../api/http");
  return httpRequest("/auth/password/change-required", {
    method: "POST",
    body: JSON.stringify({ changeToken, newPassword }),
  });
}
