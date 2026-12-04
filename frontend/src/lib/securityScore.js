/**
 * Account security score (Ayarlar v4 Hesabım + Güvenlik, draft A). One pure module for both tabs,
 * so the "3/4" ring on Hesabım and the "86 / 100" ring on Güvenlik always come from the same checks.
 *
 * Input (from GET /api/auth/security/overview, the sessions list and the passkey center):
 *   { emailVerified, hasPassword, googleLinked, appleLinked, twoFactorMethod ("totp"|"email"|null),
 *     recoveryLeft, passkeys, passkeysAvailable, sessions: [{ current, lastActiveAt, createdAt, id }],
 *     alerts: { newDevice }, alertsReady, now }
 * A check that is not available (alerts before the migration, passkeys off) is left out and
 * the score is scaled to 100 over the rest.
 *
 * Checks (weight = points out of 100):
 *   email      verified e-mail                                        15  (core)
 *   signIn     a password, or Google / Apple linked                   15  (core)
 *   twoStep    authenticator app 25, e-mail code 15                   25  (core)
 *   recovery   authenticator on and more than 3 backup codes left     10  (core)
 *   passkey    at least one passkey                                   10
 *   sessions   no other session idle for STALE_DAYS or more           10
 *   alerts     new-device alert on                                    10
 *   backup     two or more ways in (password, Google, Apple, passkey)  5
 * Hesabım shows the four core checks; Güvenlik shows the score and the two best suggestions.
 */

export const STALE_DAYS = 7;
export const LOW_RECOVERY = 3;
const DAY = 24 * 60 * 60 * 1000;

export const CHECKS = Object.freeze([
  { id: "email", weight: 15, core: true },
  { id: "signIn", weight: 15, core: true },
  { id: "twoStep", weight: 25, core: true },
  { id: "recovery", weight: 10, core: true },
  { id: "passkey", weight: 10, core: false },
  { id: "sessions", weight: 10, core: false },
  { id: "alerts", weight: 10, core: false },
  { id: "backup", weight: 5, core: false },
]);

function time(v) {
  const t = Date.parse(v || "");
  return Number.isFinite(t) ? t : 0;
}

/** Days since the session was last used (0 when unknown). */
export function idleDays(session, now = Date.now()) {
  const at = time(session?.lastActiveAt) || time(session?.createdAt);
  if (!at) return 0;
  return Math.max(0, Math.floor((now - at) / DAY));
}

/** Other sessions not used for STALE_DAYS or more, oldest first. */
export function staleSessions(sessions = [], now = Date.now(), days = STALE_DAYS) {
  return (sessions || [])
    .filter((s) => s && !s.current && idleDays(s, now) >= days)
    .sort((a, b) => idleDays(b, now) - idleDays(a, now));
}

export function signInMethodCount(s) {
  return [s.hasPassword, s.googleLinked, s.appleLinked, (s.passkeys || 0) > 0].filter(Boolean).length;
}

/**
 * @returns {{ checks: Array<{id, ok, points, weight, core, level?}>, score: number, core: { passed, total },
 *   level: "good"|"fair"|"weak", suggestions: Array<{ id, action, points, session? }> }}
 */
export function securityScore(input = {}) {
  const s = { passkeys: 0, sessions: [], recoveryLeft: 0, now: Date.now(), ...input };
  const totp = s.twoFactorMethod === "totp";
  const stale = staleSessions(s.sessions, s.now);
  const checks = CHECKS.map((c) => {
    let ok = false;
    let points = 0;
    let level = null;
    switch (c.id) {
      case "email":
        ok = Boolean(s.emailVerified);
        break;
      case "signIn":
        ok = Boolean(s.hasPassword || s.googleLinked || s.appleLinked);
        break;
      case "twoStep":
        ok = Boolean(s.twoFactorMethod);
        points = totp ? c.weight : s.twoFactorMethod === "email" ? 15 : 0;
        level = totp ? "app" : s.twoFactorMethod === "email" ? "email" : null;
        break;
      case "recovery":
        ok = totp && Number(s.recoveryLeft) > LOW_RECOVERY;
        level = !totp ? "none" : Number(s.recoveryLeft) > LOW_RECOVERY ? "ok" : "low";
        break;
      case "passkey":
        ok = Number(s.passkeys) > 0;
        break;
      case "sessions":
        ok = stale.length === 0;
        break;
      case "alerts":
        ok = s.alertsReady !== false && s.alerts?.newDevice !== false;
        break;
      case "backup":
        ok = signInMethodCount(s) >= 2;
        break;
      default:
        ok = false;
    }
    if (c.id !== "twoStep") points = ok ? c.weight : 0;
    // A check the account can not act on here (alerts before the migration, passkeys turned
    // off on the server) leaves the score instead of costing points nobody can win back.
    const available = c.id === "alerts" ? s.alertsReady !== false : c.id === "passkey" ? s.passkeysAvailable !== false : true;
    return { id: c.id, ok, points, weight: c.weight, core: c.core, level, available };
  });
  const live = checks.filter((c) => c.available);
  const max = live.reduce((n, c) => n + c.weight, 0) || 1;
  const score = Math.max(0, Math.min(100, Math.round((live.reduce((n, c) => n + c.points, 0) / max) * 100)));
  const core = checks.filter((c) => c.core);
  const passed = core.filter((c) => c.ok).length;

  const suggestions = [];
  const push = (id, action, extra = {}) => {
    const c = checks.find((x) => x.id === id);
    suggestions.push({ id, action, points: c.weight - c.points, ...extra });
  };
  for (const c of live) {
    if (c.id === "twoStep" && c.points < c.weight) push("twoStep", totp ? "" : "setupApp");
    else if (c.ok) continue;
    else if (c.id === "email") push("email", "verifyEmail");
    else if (c.id === "signIn") push("signIn", "setPassword");
    else if (c.id === "recovery" && totp) push("recovery", "regenCodes");
    else if (c.id === "passkey") push("passkey", "addPasskey");
    else if (c.id === "sessions") push("sessions", "closeSession", { session: stale[0] });
    else if (c.id === "alerts") push("alerts", "alertsOn");
    else if (c.id === "backup") push("backup", "addMethod");
  }
  // Highest gain first; ties keep the check order.
  const ordered = suggestions
    .map((x, i) => ({ ...x, i }))
    .filter((x) => x.action)
    .sort((a, b) => b.points - a.points || a.i - b.i)
    .map(({ i: _i, ...x }) => x);
  const level = score >= 85 ? "good" : score >= 60 ? "fair" : "weak";
  const raw = live.reduce((n, c) => n + c.points, 0);
  return { checks, score, raw, max, core: { passed, total: core.length }, level, suggestions: ordered, stale };
}

/** Score after the given suggestions are done (e.g. the two shown on the card). */
export function scoreIfDone(result, suggestions = []) {
  if (!result) return 0;
  const gain = (suggestions || []).reduce((n, x) => n + (Number(x?.points) || 0), 0);
  return Math.min(100, Math.round(((result.raw + gain) / (result.max || 1)) * 100));
}

/** Hesabım ring words: 4 = "Çok iyi", 3 = "İyi", 2 = "Orta", else "Zayıf". */
export function coreLevel(passed, total = 4) {
  if (passed >= total) return "great";
  if (passed === total - 1) return "good";
  if (passed === total - 2) return "fair";
  return "weak";
}
