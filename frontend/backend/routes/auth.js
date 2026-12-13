const express = require("express");
const { burstLimit } = require("../lib/burstLimit");
const bcrypt = require("bcryptjs");
const { OAuth2Client } = require("google-auth-library");
const supabase = require("../db/supabase");
const { signToken, signPending2faToken, verifyToken } = require("../config/jwt");
const { requireAuth } = require("../middleware/auth");
const { revokedSessionIds, authCodeAttempts, systemConfig } = require("../runtime/sharedState");
const platformPolicy = require("../lib/platformPolicy");
const twoFactor = require("../lib/twoFactorService");
const { sendEmail, generateCode, SUPPORT_EMAIL } = require("../lib/mailer");
const { buildCodeEmail, langFrom } = require("../lib/emailTemplates");
const { bt } = require("../lib/i18n");
const { notifyTeamNewSignup } = require("../lib/signupReport");
const { buildUserAttributionColumns, isMissingColumnError, countryFromHeaders } = require("../lib/signupAttribution");
const { trackSignupAttempt, noteSignupFailure, recordBlockedAttempt, allowBlockedBeacon, HEARD_ABOUT_KEYS } = require("../lib/signupStats");
const signupRules = require("../lib/signupRules");
const inviteAttribution = require("../lib/inviteAttribution");
const { sanitizeVisitorKey } = require("../lib/userAnalytics");
const { recordSignupAnalytics, flagSuspiciousSignup, recordAppOpened, recordAnalyticsEvent } = require("../lib/userAnalyticsStore");
const { hashCode, verifyStoredCode, isCodeFresh } = require("../lib/authCodes");
const { getCodeAttempts, bumpCodeAttempts, clearCodeAttempts, codeLockMinutes } = require("../lib/authAttempts");
/** auth_code_attempts purpose of wrong authenticator-app codes at sign-in. */
const TOTP_LOGIN_PURPOSE = "2fa_totp";

/**
 * Five wrong codes lock that code purpose for the rest of the rolling hour (also for
 * a newly emailed code), so the answer says how long to wait instead of "request a
 * new code" / "log in again", which only sent codes that were refused as well.
 */
const CODE_LOCKED = "Too many incorrect attempts. Try again in {minutes, plural, one {# minute} other {# minutes}}.";
async function codeLockedBody(userId, purpose) {
  const minutes = await codeLockMinutes(userId, purpose).catch(() => 60);
  return apiError(CODE_LOCKED, { minutes: Math.max(1, minutes || 60) }, { code: "code_locked" });
}
/** Sends the 429 and returns true while `purpose` is locked for this account. */
async function rejectIfCodeLocked(res, userId, purpose) {
  const minutes = await codeLockMinutes(userId, purpose).catch(() => 0);
  if (!minutes) return false;
  res.status(429).json(apiError(CODE_LOCKED, { minutes }, { code: "code_locked" }));
  return true;
}
const { checkNewPassword } = require("../lib/passwordPolicy");
const { peek, recordFailure, rejectIfLimited, isReviewDemo, recentCount } = require("../lib/rateLimit");
// Uyarlanan kart (growth 1B): email-first card helpers (identify, breach range, ideas).
const adaptive = require("../lib/adaptiveSignup");
const { noteDroppedSessions } = require("../lib/sessionGuard");
const accessBans = require("../lib/accessBans");
// Güvenlik Merkezi live threat feed (merged + sampled in lib/securityEvents.js).
const securityEvents = require("../lib/securityEvents");
// Ayarlar v4 Hesabım + Güvenlik: sign-in alerts, trusted devices, account freeze.
const accountSecurity = require("../lib/accountSecurity");
// Cloudflare Turnstile human check (sign-up, password reset, sign-in step-up).
const turnstile = require("../lib/turnstile");
const { createSession, listSessions, removeSession, removeOtherSessions, clearAllSessions, clientIp } = require("../lib/sessions");
const { touchLastSeen } = require("../lib/presenceTouch");
const shop = require("../lib/shop");

const { toPublicUser, cacheUserProfile, broadcastUserProfileUpdate } = require("../lib/userProfile");
const premiumBadges = require("../lib/premium/badges");
const moderation = require("../lib/moderation");
const banExperience = require("../lib/banExperience");
const accountDeletion = require("../lib/accountDeletion");
const passwordlessSignup = require("../lib/passwordlessSignup");
const ageGate = require("../lib/ageGate");
const appleAuth = require("../lib/appleAuth");
const { socialSignupGate } = require("../lib/socialSignup");
// iPhone "Google ile giriş" through the browser (Dec 2026).
const googleHandoff = require("../lib/googleHandoff");
// Admin-set temporary password: change it before the first session (Dec 2026).
const forcedPasswordChange = require("../lib/forcedPasswordChange");
const { apiError, apiText } = require("../lib/apiError");
const {
  isReservedUsername,
  isProtectedAccountUsername,
  escapeLike,
} = require("../lib/usernamePolicy");

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Real bcrypt cost-12 hash so unknown users take the same time as a miss. Not a login credential. */
const DUMMY_BCRYPT_HASH = "$2b$12$vBwiXx.Pn.bQ3emAQbmAPuQnbGxVl8zBbmWYnLoFFy2XbHw7nvqLi";
const GENERIC_LOGIN_ERROR = "Invalid username or password.";
const GENERIC_RESET_MESSAGE = "If an account with a confirmed email exists, a reset code is on the way.";
const EMAIL_CHANGE_NEEDS_PASSWORD = "Enter your current password to change your email.";
const EMAIL_CHANGE_NEEDS_REAUTH = "This account has no password. Enter the code sent to your saved email, then you can add the new address.";
const PASSWORD_CHANGE_NEEDS_CURRENT = "Enter your current password to change your password.";

function guard(res, ipKey, accountKey, opts, accountOpts) {
  const checks = [peek(ipKey, opts)];
  if (accountKey) checks.push(peek(accountKey, accountOpts || opts));
  return rejectIfLimited(res, checks);
}

/**
 * Second sign-in step (3.2.0): authenticator app first, else the e-mail code.
 * Used by password, Google and Apple sign-in for existing accounts. Responds
 * and returns true when a code is required; false = issue the session now.
 */
/** Whether this account signs in with a second factor (TOTP or email code). */
async function hasSecondFactor(user) {
  let row = null;
  try {
    row = await twoFactor.loadTotp(user.id);
  } catch {
    row = null;
  }
  return Boolean(twoFactor.methodFor(user, row));
}

/**
 * A banned account with two-factor sign-in proves the second factor before it gets
 * the ban answer (its ban ticket can export and delete the account). Password, Google
 * and Apple sign-in all use this; /2fa/verify-login answers the ban.
 */
async function banDeferredTo2fa(user) {
  if (!user?.is_banned) return false;
  if (user.ban_expires_at && new Date(user.ban_expires_at).getTime() <= Date.now()) return false;
  return hasSecondFactor(user);
}

async function secondFactorGate(res, user) {
  let row = null;
  try {
    row = await twoFactor.loadTotp(user.id);
  } catch {
    row = null;
  }
  const method = twoFactor.methodFor(user, row);
  if (!method) return false;
  // "Bu cihazı hatırla" (Ayarlar > Güvenlik): this device proved the second step within 30 days.
  if (await accountSecurity.skipSecondFactor(res.req, user.id).catch(() => false)) return false;
  if (method === "email" && (await rejectIfCodeLocked(res, user.id, "2fa_login"))) return true;
  if (method === "totp" && (await rejectIfCodeLocked(res, user.id, TOTP_LOGIN_PURPOSE))) return true;
  const pendingToken = signPending2faToken({ id: user.id, username: user.username });
  if (method === "totp") {
    res.status(200).json({
      message: "Two-factor code required.",
      requires2fa: true,
      method: "totp",
      pendingToken,
      recoveryAvailable: Array.isArray(row?.totp_recovery_hashes) && row.totp_recovery_hashes.length > 0,
    });
    return true;
  }
  const result = await issueAndSendCode({
    userId: user.id,
    email: user.email,
    username: user.username,
    purpose: "2fa_login",
    lang: langFrom(res.req?.headers?.["accept-language"]),
    column: "reauthentication_token",
    sentAtColumn: "reauthentication_sent_at",
  }).catch(() => ({ sent: false, error: "send_failed" }));
  if (!result.sent) {
    console.error("[AUTH] 2FA code email failed", result.error);
    res.status(503).json({ error: "Could not send your sign-in code. Please try again shortly." });
    return true;
  }
  res.status(200).json({ message: "Two-factor code sent.", requires2fa: true, method: "email", pendingToken, emailHint: maskEmail(user.email) });
  return true;
}

const { applySignupInvite, signupInviteKind } = require("../lib/signupInvite");
const { buildSignupSourceColumns, inviteFromPath, resolvePlatform } = require("../lib/signupSourceTaxonomy");

const { buildSignupAttribution, mergeInstallIntoFirst, parseInstallReferrer } = require("../lib/signupTouch");

/**
 * A Google Play campaign install (Android app, install referrer) with no web touch becomes
 * the first touch, so the source is the campaign instead of "direct".
 */
function withInstallReferrer(attribution) {
  if (!attribution || typeof attribution !== "object" || !attribution.install) return attribution;
  const install = parseInstallReferrer(attribution.install);
  if (!install || install.organic) return attribution;
  const first = attribution.first && typeof attribution.first === "object" ? attribution.first : null;
  if (!first) return attribution;
  return { ...attribution, first: mergeInstallIntoFirst(first, install) };
}

async function insertUserWithAttribution(basePayload, selectCols, rawAttribution, authMethod, extra = {}) {
  const attribution = withInstallReferrer(rawAttribution);
  const attributionColumns = buildUserAttributionColumns({
    attribution,
    authMethod,
    req: extra.req,
    invitedBy: extra.invitedBy,
  });
  const visitorKey = sanitizeVisitorKey(attribution?.visitorKey);
  const full = { ...basePayload, ...attributionColumns };
  if (visitorKey) full.signup_visitor_key = visitorKey;
  const userAgent = extra.req?.headers?.["user-agent"] || "";
  // What the app says it is (src/api/auth.js signupContext: web | electron | ios | ipad |
  // android). Without it a Capacitor WebView looks like mobile Safari / Chrome.
  const clientPlatform = signupClientPlatform(extra.req);
  let sourceColumns = null;
  try {
    const snap = attribution && typeof attribution === "object" ? attribution.first || attribution : {};
    sourceColumns = buildSignupSourceColumns({
      snapshot: {
        ...snap,
        invite_kind:
          (extra.inviteCode ? inviteAttribution.inviteKindForTaxonomy(extra.inviteCode) : "") ||
          inviteFromPath(snap?.landing_page || snap?.landing_path) ||
          inviteFromPath(attribution?.last?.landing_page || attribution?.last?.landing_path) ||
          // The invite landing the sign-up started from (even when the first visit was elsewhere).
          signupInviteKind(extra.signupInvite) ||
          "",
      },
      invitedBy: extra.invitedBy,
      userAgent,
      clientPlatform,
    });
  } catch {
    sourceColumns = null;
  }
  // signup_platform is written on every path, also when the source classifier failed.
  const platformOnly = { signup_platform: sourceColumns?.signup_platform || resolvePlatform({ clientPlatform, userAgent }) };
  // Privacy-safe first / last touch, in-app browser and install referrer (20261128c).
  let touch = null;
  try {
    touch = buildSignupAttribution({ attribution: rawAttribution, userAgent, platform: platformOnly.signup_platform });
  } catch {
    touch = null;
  }
  const withSource = sourceColumns ? { ...full, ...sourceColumns } : { ...full, ...platformOnly };
  const attempts = [
    ...(touch ? [{ ...withSource, signup_attribution: touch }] : []),
    withSource,
    // Granular source columns not migrated yet: keep the legacy attribution.
    full,
    // Legacy attribution columns missing but the 20261105 ones exist.
    { ...basePayload, ...platformOnly },
    basePayload,
  ];
  let result = { error: { code: "42703", message: "skip" } };
  for (let i = 0; i < attempts.length; i += 1) {
    if (i === attempts.length - 1) console.warn("[AUTH] attribution columns missing; creating user without them");
    result = await supabase.from("users").insert(attempts[i]).select(selectCols).single();
    if (!result.error || !isMissingColumnError(result.error)) break;
  }
  // signup_platform rides along for the signup_completed analytics event (platform / device).
  return { ...result, attributionColumns: { ...attributionColumns, signup_platform: platformOnly.signup_platform } };
}

const CLIENT_PLATFORMS = new Set(["web", "electron", "tauri", "ios", "ipad", "android", "watch"]);
function signupClientPlatform(req) {
  const raw = String(req?.body?.clientPlatform || req?.get?.("x-descall-platform") || "").trim().toLowerCase();
  return CLIENT_PLATFORMS.has(raw) ? raw : "";
}

const USER_BAN_COLS =
  "is_banned, ban_category, ban_reason, ban_message, banned_at, ban_expires_at";

/**
 * Banned account: 403 with the CONTRACT section 1 body (ban detail, a 30 min
 * banTicket for the ban screen's appeal / export / delete, appeal state).
 * Only called after the password, OAuth identity or 2FA code was verified.
 */
async function rejectIfBanned(res, user) {
  if (!user?.is_banned) return false;
  const expired = user.ban_expires_at && new Date(user.ban_expires_at).getTime() <= Date.now();
  if (expired) {
    await moderation.revokeBan({ targetUserId: user.id, actorUserId: null, note: "Expired ban auto-clear" }).catch(() => {});
    return false;
  }
  res.status(403).json(
    await banExperience.accountBanBody({
      userId: user.id,
      username: user.username,
      emailOnFile: Boolean(user.email && user.email_confirmed_at),
      detail: banExperience.detailFromUserRow(user),
    })
  );
  return true;
}

function attemptKey(userId, purpose) {
  return `${userId}:${purpose}`;
}

async function judgeCode({ userId, purpose, code, storedHash, sentAtIso }) {
  const attempts = await getCodeAttempts(userId, purpose);
  const verdict = verifyStoredCode({ code, storedHash, sentAtIso, attempts });
  const key = attemptKey(userId, purpose);
  if (!verdict.ok) {
    const next = await bumpCodeAttempts(userId, purpose);
    authCodeAttempts.set(key, next);
    return verdict;
  }
  await clearCodeAttempts(userId, purpose);
  authCodeAttempts.delete(key);
  return verdict;
}

/** Security notice to the account's email, in its language (Turkish when none matches). */
/**
 * users.language defaults to "en" and the app never writes it, so security mails use
 * the request's Accept-Language (the app sends its UI language on the public auth
 * calls), Turkish when nothing matches.
 */
async function notifyAccountChange(user, kind, req) {
  // In-app notice, "last changed" time, trusted devices forgotten on a new password.
  void accountSecurity.onAccountChange({ req, user, kind });
  if (!user?.email || !user.email_confirmed_at) return;
  const lang = langFrom(req?.headers?.["accept-language"]);
  const text = bt(lang, kind === "password" ? "security.passwordChangedBody" : "security.emailChangeBody");
  const subject = bt(lang, kind === "password" ? "security.passwordChangedSubject" : "security.emailChangeSubject");
  await sendEmail({
    to: user.email,
    subject,
    text,
    html: `<p>${text}</p><p>${SUPPORT_EMAIL}</p>`,
  });
}

/**
 * After every finished sign-in (password, Google, Apple, passkey, two-step code): a frozen
 * account is active again (with a notice) and the new-device alert runs in the background.
 */
async function afterSignIn(req, userId, session) {
  await accountSecurity.reactivateIfFrozen({ req, userId }).catch(() => false);
  void accountSecurity.onSignIn({ req, userId, session });
}

async function dropSessions(req, userId, keepSessionId) {
  const removed = keepSessionId
    ? (await removeOtherSessions(userId, keepSessionId)).removed
    : await clearAllSessions(userId);
  for (const id of removed) disconnectSocketsForSession(req, userId, id);
  return removed;
}

/**
 * Store a fresh 6-digit code and send it with the designed email
 * (lib/emailTemplates.js, 3.7.8). `template` picks the copy
 * ("email_verify_signup" for a new account), `lang` is a locale id from langFrom().
 */
async function issueAndSendCode({
  userId,
  email,
  username,
  purpose,
  column,
  sentAtColumn,
  template,
  lang,
}) {
  const code = generateCode();
  const update = { [column]: hashCode(code), [sentAtColumn]: new Date().toISOString() };
  await supabase.from("users").update(update).eq("id", userId);
  // Attempt counts stay for the hour. Sending another code must not reset them.
  const mail = buildCodeEmail({ purpose: template || purpose, code, username, lang: lang || "tr", minutes: 10 });
  const result = await sendEmail({ to: email, subject: mail.subject, text: mail.text, html: mail.html });
  if (!result.sent && !result.skipped) {
    console.warn(`[AUTH] ${purpose} email failed`, result.error);
  }
  return result;
}

/**
 * Google / Apple link an existing account by its address only when it is the same address
 * (case-insensitive). An unescaped ILIKE let "_" match any character, so a verified
 * "john_doe@outlook.com" signed in as "john.doe@outlook.com" (auth audit 28 Nov 2026).
 */
function sameEmail(a, b) {
  const x = String(a || "").trim().toLowerCase();
  return Boolean(x) && x === String(b || "").trim().toLowerCase();
}

function maskEmail(email) {
  const [name, domain] = String(email || "").split("@");
  if (!domain) return email || "";
  const visible = name.slice(0, Math.min(2, name.length));
  return `${visible}${"•".repeat(Math.max(1, name.length - visible.length))}@${domain}`;
}

/**
 * users_email_uidx is unique on lower(email) for every row, verified or not, so an
 * address typed into an account that never verified it blocked everyone else
 * (sign-up answered "Email is already in use.", an email change "verified" without
 * saving). A holder that has not verified within a day loses the address to an
 * account that wants it; a fresh one (someone mid sign-up) keeps it.
 */
const STALE_UNVERIFIED_EMAIL_MS = 24 * 60 * 60 * 1000;
async function emailHolders(email, exceptUserId) {
  const { data, error } = await supabase
    .from("users")
    .select("id, email_confirmed_at, confirmation_sent_at, created_at")
    .ilike("email", escapeLike(email))
    .limit(10);
  if (error) return { confirmed: false, fresh: false, staleIds: [] };
  const now = Date.now();
  const rows = (data || []).filter((r) => r.id !== exceptUserId);
  const isFresh = (r) => {
    const at = Date.parse(r.confirmation_sent_at || r.created_at || "");
    return Number.isFinite(at) && now - at < STALE_UNVERIFIED_EMAIL_MS;
  };
  return {
    confirmed: rows.some((r) => r.email_confirmed_at),
    fresh: rows.some((r) => !r.email_confirmed_at && isFresh(r)),
    staleIds: rows.filter((r) => !r.email_confirmed_at && !isFresh(r)).map((r) => r.id),
  };
}
async function releaseUnverifiedEmail(ids) {
  for (const id of ids || []) {
    await supabase
      .from("users")
      .update({ email: null, confirmation_token: null, confirmation_sent_at: null })
      .eq("id", id)
      .is("email_confirmed_at", null)
      .then(() => {}, () => {});
  }
}

const router = express.Router();
const BCRYPT_ROUNDS = 12;
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || process.env.VITE_GOOGLE_CLIENT_ID || "";
const googleClient = GOOGLE_CLIENT_ID ? new OAuth2Client(GOOGLE_CLIENT_ID) : null;

function authUserPayload(user, extra = {}) {
  const displayName = user.display_name || user.displayName || null;
  const isAdmin = Boolean(user.is_admin) || user.username === "admin";
  return {
    id: user.id,
    username: user.username,
    avatarUrl: user.avatar_url || null,
    avatar_url: user.avatar_url || null,
    displayName,
    display_name: displayName,
    bio: user.bio || null,
    customStatus: user.custom_status || user.customStatus || null,
    bannerUrl: user.banner_url || user.bannerUrl || null,
    updated_at: user.updated_at || null,
    is_admin: isAdmin,
    isAdmin,
    email: user.email || null,
    // null = known missing (ask for it), undefined = not loaded on this path
    birthDate: Object.prototype.hasOwnProperty.call(user, "birth_date") ? user.birth_date || null : undefined,
    emailVerified: Boolean(user.email_confirmed_at),
    twoFactorEnabled: Boolean(user.two_factor_enabled),
    descoinBalance: Number(user.descoin_balance) || 0,
    equippedAvatarFrame: extra.equippedAvatarFrame || null,
    equippedBanner: extra.equippedBanner || null,
    equippedBackground: extra.equippedBackground || null,
    equippedTheme: extra.equippedTheme || null,
    equippedBadge: extra.equippedBadge || null,
    equippedTitle: extra.equippedTitle || null,
    equippedCountry: extra.equippedCountry || null,
    equippedSpecialBadge: extra.equippedSpecialBadge || null,
    equippedNameEffect: extra.equippedNameEffect || null,
    equippedAvatarEffect: extra.equippedAvatarEffect || null,
    equippedChatBubble: extra.equippedChatBubble || null,
    equippedPresenceFlare: extra.equippedPresenceFlare || null,
    equippedProfileAura: extra.equippedProfileAura || null,
    equippedSoundPack: extra.equippedSoundPack || null,
    equippedTypingFlare: extra.equippedTypingFlare || null,
    equippedReactionBurst: extra.equippedReactionBurst || null,
    equippedCallOverlay: extra.equippedCallOverlay || null,
    equippedProfileColor: extra.equippedProfileColor || null,
    equippedVoiceTile: extra.equippedVoiceTile || null,
    equippedJoinSound: extra.equippedJoinSound || null,
  };
}

/** Resolves equipped cosmetics for a freshly-authenticated user (login / 2FA / Google) — same shape as GET /me. */
async function resolveEquippedExtra(userId) {
  const equipped = await shop.getEquippedCosmeticsForUser(userId).catch(() => ({}));
  return {
    equippedAvatarFrame: equipped.avatarFrame || null,
    equippedBanner: equipped.banner || null,
    equippedBackground: equipped.background || null,
    equippedTheme: equipped.theme || null,
    equippedBadge: equipped.badge || null,
    equippedTitle: equipped.title || null,
    equippedCountry: equipped.country || null,
    equippedSpecialBadge: equipped.specialBadge || null,
    equippedNameEffect: equipped.nameEffect || null,
    equippedAvatarEffect: equipped.avatarEffect || null,
    equippedChatBubble: equipped.chatBubble || null,
    equippedPresenceFlare: equipped.presenceFlare || null,
    equippedProfileAura: equipped.profileAura || null,
    equippedSoundPack: equipped.soundPack || null,
    equippedTypingFlare: equipped.typingFlare || null,
    equippedReactionBurst: equipped.reactionBurst || null,
    equippedCallOverlay: equipped.callOverlay || null,
    equippedProfileColor: equipped.profileColor || null,
    equippedVoiceTile: equipped.voiceTile || null,
    equippedJoinSound: equipped.joinSound || null,
  };
}

function sanitizeUsernameBase(raw) {
  const cleaned = String(raw || "")
    .toLowerCase()
    .replace(/[^a-z0-9_.-]/g, "")
    .replace(/^[_.-]+|[_.-]+$/g, "")
    .slice(0, 20);
  return cleaned.length >= 2 && !isReservedUsername(cleaned) ? cleaned : "user";
}

async function allocateUniqueUsername(preferredBase) {
  const base = sanitizeUsernameBase(preferredBase);
  for (let attempt = 0; attempt < 25; attempt += 1) {
    const candidate =
      attempt === 0 ? base : `${base.slice(0, 16)}${Math.floor(1000 + Math.random() * 9000)}`;
    const { data: existing, error } = await supabase
      .from("users")
      .select("id")
      .ilike("username", escapeLike(candidate))
      .maybeSingle();
    if (error) throw error;
    if (!existing) return candidate;
  }
  return `user${Date.now().toString(36).slice(-8)}`;
}

async function usernameTaken(candidate) {
  const { data, error } = await supabase
    .from("users")
    .select("id")
    .ilike("username", escapeLike(candidate))
    .limit(1);
  if (error) throw error;
  return Boolean(data && data.length);
}

/** Up to 3 free alternatives for a taken username. */
async function usernameSuggestions(candidate) {
  const base = sanitizeUsernameBase(candidate).slice(0, 18);
  const tries = [`${base}_`, `${base}.tr`, ...Array.from({ length: 6 }, () => `${base}${Math.floor(10 + Math.random() * 990)}`)];
  const out = [];
  for (const t of tries) {
    if (out.length >= 3) break;
    if (validateUsername(t) || out.includes(t)) continue;
    if (!(await usernameTaken(t))) out.push(t);
  }
  return out;
}

/** English message of the first failing username rule (lib/signupRules.js), or null. */
function validateUsername(username) {
  const issue = signupRules.usernameIssue(username);
  return issue ? issue.message : null;
}

/**
 * A failed POST /auth/register: the response says which field to fix (`field`, `code`)
 * and Kayıt İstatistikleri records the rule (signup_attempts.reason_detail).
 */
function rejectSignup(res, status, detail, body) {
  noteSignupFailure(res, detail);
  const field = signupRules.fieldOf(detail);
  return res.status(status).json({ ...body, ...(field ? { field } : {}), code: body.code || detail });
}

async function validatePassword(password) {
  const checked = await checkNewPassword(password);
  return checked.error;
}

/**
 * Personal invite loop: when a new user registers with invitedBy=<username>,
 * auto-accept friendship so both land with a real connection (not a pending ask).
 * Davet Merkezi (growth phase 4): the DesCoin reward is no longer paid at sign-up. The
 * sign-up writes a pending referral (lib/referrals/engine.js recordSignup, with the same
 * device / network / throwaway email signals) that pays 100 + 50 only after the invitee's
 * first message and a return visit the next day. Rewards paid before stay paid.
 */
async function applyFriendInvite(newUserId, invitedByRaw, io, ctx = {}) {
  const invitedBy = String(invitedByRaw || "")
    .trim()
    .replace(/^@/, "");
  if (!newUserId || !invitedBy || invitedBy.length < 2 || invitedBy.length > 24) {
    return { linked: false };
  }

  const { data: inviter, error } = await supabase
    .from("users")
    .select("id, username")
    .ilike("username", escapeLike(invitedBy))
    .maybeSingle();

  if (error || !inviter || inviter.id === newUserId) {
    return { linked: false };
  }

  // Attribution on every friend-invite sign-up, not only when the DesCoin reward is paid.
  await supabase.from("users").update({ referred_by: inviter.id }).eq("id", newUserId).is("referred_by", null).then(() => {}, () => {});

  const { data: existingRows } = await supabase
    .from("friendships")
    .select("id, status")
    .or(
      `and(user_id.eq.${newUserId},friend_id.eq.${inviter.id}),and(user_id.eq.${inviter.id},friend_id.eq.${newUserId})`
    );

  const alreadyFriends = (existingRows || []).some((r) => r.status === "accepted");

  if (!alreadyFriends) {
    if (existingRows?.length) {
      await supabase
        .from("friendships")
        .delete()
        .or(
          `and(user_id.eq.${newUserId},friend_id.eq.${inviter.id}),and(user_id.eq.${inviter.id},friend_id.eq.${newUserId})`
        );
    }

    const { error: insertError } = await supabase.from("friendships").insert({
      user_id: newUserId,
      friend_id: inviter.id,
      status: "accepted",
    });

    if (insertError) {
      console.warn("[AUTH] invite friendship insert failed:", insertError.message);
      return { linked: false, inviterUsername: inviter.username, inviterId: inviter.id };
    }

    try {
      const { friends: friendsMap } = require("../runtime/sharedState");
      if (!friendsMap.has(newUserId)) friendsMap.set(newUserId, new Set());
      if (!friendsMap.has(inviter.id)) friendsMap.set(inviter.id, new Set());
      friendsMap.get(newUserId).add(inviter.id);
      friendsMap.get(inviter.id).add(newUserId);
    } catch {
      /* ignore runtime sync */
    }

    if (io) {
      try {
        io.to(`user:${newUserId}`).emit("friend:accepted", { by: { id: inviter.id, username: inviter.username } });
        io.to(`user:${inviter.id}`).emit("friend:accepted", { by: { id: newUserId } });
      } catch {
        /* ignore */
      }
    }
  }

  const reward = await require("../lib/referrals/engine")
    .recordSignup({ inviterId: inviter.id, inviteeId: newUserId, email: ctx.email || null, req: ctx.req || null, io })
    .catch(() => ({ recorded: false }));

  return {
    linked: true,
    inviterUsername: inviter.username,
    inviterId: inviter.id,
    // Nothing is paid at sign-up any more; the amounts are what unlocks later.
    referralRewarded: false,
    referralPending: Boolean(reward.recorded) && ["pending", "held"].includes(reward.status),
    referralInviterAmount: reward.inviterAmount || 0,
    referralInviteeAmount: reward.inviteeAmount || 0,
  };
}

/**
 * users.joined_via_invite_code for a new account (lib/inviteAttribution.js): the server /
 * group invite the app sent with the sign-up (`inviteCode`), else the friend invite.
 */
function noteSignupInvite(userId, body, invite) {
  const value =
    inviteAttribution.normalizeInviteAttribution(body?.inviteCode) ||
    (invite?.inviterUsername ? inviteAttribution.inviteValue("friend", invite.inviterUsername) : null);
  if (value) void inviteAttribution.recordJoinedViaInvite(userId, value);
}

/**
 * Erişim yasakları (3.5.0, lib/accessBans.js): a banned IP, network or device
 * cannot sign in, sign up or finish a Google / Apple sign-in. Admin accounts
 * are exempt (a ban on a shared network must not lock the team out).
 */
async function accessGate(req, res, { action, user = null }) {
  const isAdmin = Boolean(user?.is_admin) || user?.username === "admin";
  const hit = await accessBans.check({ ip: clientIp(req), deviceId: req.get("x-descall-device"), action, userId: user?.id || null, isAdmin });
  if (!hit) return false;
  res.status(403).json(hit.publicBody);
  return true;
}

router.post("/register", async (req, res) => {
  // Uyarlanan kart: { passwordless: true } creates the account without a password (the card
  // adds a passkey right after, Settings can add a password later, like a Google account).
  const passwordless = req.body?.passwordless === true;
  const card = adaptive.cardContext(req.body);
  // Kayıt İstatistikleri: completed / failed outcome, hashed key only.
  // signup_attempts.method is CHECKed (email | google | apple | other): a passwordless
  // sign-up stays "email" there; users.auth_method says "passkey".
  trackSignupAttempt(req, res, { method: "email", countryFromHeaders, flow: card ? "card" : "classic" });
  try {
    {
      // Yönetici Paneli › Güvenlik: "Kayıtlara izin ver" kapalıyken yeni hesap yok (3.1.3).
      const closed = platformPolicy.checkRegistration({ config: systemConfig });
      if (!closed.ok) {
        noteSignupFailure(res, "registration_closed");
        securityEvents.note("signup_denied", { req, reason: "closed", detail: { method: "email" } });
        return res.status(403).json({ error: closed.message, code: closed.code });
      }
    }
    noteSignupFailure(res, "access_banned");
    if (await accessGate(req, res, { action: "register" })) return;
    res.locals.signupFailDetail = null;
    const ip = clientIp(req);
    if (guard(res, `register:ip:${ip}`, null, { max: 20 })) {
      securityEvents.note("ip_blocked", { req, reason: "register", detail: { scope: "register" } });
      return;
    }
    recordFailure(`register:ip:${ip}`, { max: 20 });
    const { username, password, email: rawEmail, termsAccepted, invitedBy, attribution, birthDate, signupInvite } = req.body ?? {};

    if (!termsAccepted) {
      return rejectSignup(res, 400, "terms_missing", { error: "You must accept the Terms of Service and Privacy Policy to register." });
    }

    const birth = ageGate.validateBirthDate(birthDate);
    if (!birth.ok) {
      return rejectSignup(res, birth.status, birth.code === "under_age" ? "under_age" : "birth_date_invalid", { error: birth.error, code: birth.code });
    }

    const usernameIssue = signupRules.usernameIssue(username);
    if (usernameIssue) {
      return rejectSignup(res, 400, usernameIssue.code, { error: usernameIssue.message });
    }

    // Human check (lib/turnstile.js): after the cheap field checks, before the breached-
    // password lookup, any database read and the insert.
    {
      const hc = await turnstile.gate(req, { action: "register", ip });
      if (!hc.ok) {
        if (hc.outcome !== "challenged") securityEvents.note("signup_denied", { req, reason: "human_check", detail: { method: "email" } });
        return rejectSignup(res, hc.status, "human_check", hc.body);
      }
    }

    if (!passwordless) {
      const passwordCheck = await checkNewPassword(password);
      if (passwordCheck.error) {
        const detail = passwordCheck.code === "pwned" ? "password_breached" : signupRules.passwordLengthCode(password) || "password_short";
        return rejectSignup(res, 400, detail, { error: passwordCheck.error, code: passwordCheck.code });
      }
    }

    // 3.7.17 (owner rule): a new password account needs an email; it gets the
    // verification code right away. Existing accounts without one are unchanged.
    const email = rawEmail ? String(rawEmail).trim().toLowerCase() : null;
    const emailCode = signupRules.emailIssueCode(email);
    if (emailCode === "email_missing") {
      return rejectSignup(res, 400, emailCode, { error: "Email is required.", code: "EMAIL_REQUIRED" });
    }
    if (emailCode) {
      return rejectSignup(res, 400, emailCode, { error: "Enter a valid email address.", code: "EMAIL_INVALID" });
    }
    // Güvenlik Merkezi "Tek kullanımlık e-posta engeli": throwaway providers are refused.
    if (email && systemConfig.disposableEmailBlock === true) {
      const domain = email.split("@")[1] || "";
      if (require("../lib/signupReport").isDisposableDomain(domain)) {
        securityEvents.note("signup_denied", { req, reason: "disposable", detail: { email: `${email.slice(0, 1)}***@${domain}`.slice(0, 80) } });
        return rejectSignup(res, 400, "email_disposable", { error: "This email provider isn't accepted. Use your regular email address.", code: "EMAIL_DISPOSABLE" });
      }
    }

    const cleanUsername = username.trim();

    const { data: existing, error: lookupError } = await supabase
      .from("users")
      .select("id")
      .ilike("username", escapeLike(cleanUsername))
      .maybeSingle();

    if (lookupError) {
      return res.status(500).json({ error: "Internal server error." });
    }

    if (existing) {
      return rejectSignup(res, 409, "username_taken", { error: "Username is already taken.", suggestions: await usernameSuggestions(cleanUsername).catch(() => []) });
    }

    if (email) {
      const holders = await emailHolders(email, null);
      if (holders.confirmed || holders.fresh) {
        return rejectSignup(res, 409, "email_taken", { error: "Email is already in use." });
      }
      await releaseUnverifiedEmail(holders.staleIds);
    }

    const password_hash = passwordless ? null : await bcrypt.hash(password, BCRYPT_ROUNDS);
    const baseRow = { username: cleanUsername, password_hash, email, terms_accepted_at: new Date().toISOString(), birth_date: birth.birthDate };
    if (passwordless) baseRow.auth_provider = "passkey";

    const { data: newUser, error: insertError, attributionColumns } = await insertUserWithAttribution(
      baseRow,
      "id, username, avatar_url, display_name, bio, custom_status, banner_url, updated_at, email, email_confirmed_at, two_factor_enabled, is_admin, descoin_balance, birth_date",
      attribution,
      passwordless ? "passkey" : "email",
      { req, invitedBy, signupInvite, inviteCode: req.body?.inviteCode },
    );

    if (insertError) {
      console.error("[AUTH] register insert:", insertError);
      const code = String(insertError.code || "");
      const msg = String(insertError.message || "");
      if (code === "23505" || /duplicate|unique/i.test(msg)) {
        if (/email/i.test(msg)) {
          return rejectSignup(res, 409, "email_taken", { error: "Email is already in use." });
        }
        return rejectSignup(res, 409, "username_taken", { error: "Username is already taken." });
      }
      if (code === "42703") {
        return res.status(500).json({
          error: "Failed to create user. Database columns are missing. Run pending migrations.",
        });
      }
      return res.status(500).json({ error: "Failed to create user." });
    }

    let emailSent = false;
    if (email) {
      const result = await issueAndSendCode({
        userId: newUser.id,
        email,
        username: cleanUsername,
        purpose: "email_verify",
        template: "email_verify_signup",
        lang: langFrom(req.headers["accept-language"]),
        column: "confirmation_token",
        sentAtColumn: "confirmation_sent_at",
      }).catch(() => ({ sent: false }));
      emailSent = Boolean(result?.sent);
    }

    const invite = await applyFriendInvite(newUser.id, invitedBy, req.app.get("io"), { req, email }).catch((err) => {
      console.warn("[AUTH] invite apply failed:", err?.message);
      return { linked: false };
    });
    // After the friend invite: a personal invite link that already set referred_by wins.
    await applySignupInvite(supabase, newUser.id, signupInvite);
    noteSignupInvite(newUser.id, req.body, invite);

    void recordSignupAnalytics(newUser, attributionColumns);
    // Uyarlanan kart Ölçüm: a password the card flagged as breached was replaced before the
    // submit (suggested / own / passkey). breach_warned_inline comes from the card itself.
    if (card?.breachWarned) {
      const via = passwordless ? "passkey" : card.fixedVia;
      if (via) void recordAnalyticsEvent({ userId: newUser.id, event: "breach_fixed", props: { method: via, source: card.surface } });
    }
    void flagSuspiciousSignup(newUser.id, attribution?.visitorKey);
    void notifyTeamNewSignup({
      user: { id: newUser.id, username: newUser.username, email, display_name: newUser.username },
      method: passwordless ? "passkey" : "email_password",
      invitedBy: invite.inviterUsername || null,
      req,
      verified: false,
      onboarding: email ? "E-posta doğrulama" : "Kayıt tamam",
      attribution: attributionColumns,
      visitorKey: sanitizeVisitorKey(attribution?.visitorKey),
    });

    let token = null;
    let sessionId = null;
    let publicUser = authUserPayload({ ...newUser, email });
    try {
      const { session } = await createSession(newUser.id, {
        userAgent: req.headers["user-agent"],
        ip: clientIp(req),
        deviceId: req.get("x-descall-device"),
      headers: req.headers,
        method: "register",
      });
      token = signToken({ id: newUser.id, username: newUser.username, sid: session.id });
      sessionId = session.id;
      await touchLastSeen(newUser.id, { force: true });
      void recordAppOpened(newUser.id);
      publicUser = authUserPayload({ ...newUser, email }, await resolveEquippedExtra(newUser.id));
    } catch (sessionErr) {
      console.warn("[AUTH] auto-login after register failed:", sessionErr?.message || sessionErr);
    }
    // A passwordless account without its session could never get its passkey (nothing else
    // signs it in): close it again instead of leaving an account nobody can open.
    if (passwordless && !token) {
      await accountDeletion.anonymizeUser(newUser.id, { log: false }).catch((err) => console.error("[AUTH] passwordless sign-up close:", err?.message || err));
      noteSignupFailure(res, "session_failed");
      return res.status(503).json(apiError("The account could not be opened. Try again."));
    }

    return res.status(201).json({
      message: "User registered successfully.",
      token,
      sessionId,
      user: publicUser,
      needsEmailVerification: Boolean(email),
      verificationEmailSent: emailSent,
      invitedBy: invite.inviterUsername || null,
      inviteLinked: Boolean(invite.linked),
      ...(passwordless ? { passwordless: true } : {}),
    });
  } catch (err) {
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * POST /auth/register/blocked { reason, surface?, platform? } -> 204. The sign-up card
 * reports a submit it stopped itself (no date of birth, terms not ticked, a refused name or
 * password: src/lib/adaptiveSignup/signupBlocked.js). Stored as a failed card attempt with
 * the rule as reason_detail (lib/signupStats.js recordBlockedAttempt) and counted in the
 * [signup-fail] log line. Closed codes only, no account data; 20 per address per 10 min,
 * anything else is ignored. Always 204 so the beacon never shows an error.
 */
router.post("/register/blocked", (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    if (allowBlockedBeacon(clientIp(req))) {
      recordBlockedAttempt(req, { reason: req.body?.reason, platform: req.body?.platform, countryFromHeaders });
    }
  } catch {
    /* never fails the beacon */
  }
  return res.status(204).end();
});

/**
 * Passwordless sign-up whose passkey was cancelled or failed (lib/passwordlessSignup.js):
 * the card's register session closes the account it just made, so no account without a
 * way in remains. Only a brand-new (1 h) passwordless account with no password, passkey,
 * Google or Apple link qualifies; anything else answers 409 with the reason
 * ("has_passkey": the key was saved after all, the client keeps the account).
 */
router.post("/register/abandon", requireAuth, async (req, res) => {
  try {
    if (req.apiToken) return res.status(403).json(apiError("Not available with an API token.", null, { code: "api_token" }));
    const ip = clientIp(req);
    if (guard(res, `regabandon:ip:${ip}`, `regabandon:acct:${req.user.id}`, { max: 20 })) return;
    recordFailure(`regabandon:ip:${ip}`, { max: 20 });
    recordFailure(`regabandon:acct:${req.user.id}`, { max: 20 });
    const deps = passwordlessSignup.defaultDeps();
    const user = await passwordlessSignup.loadUser(req.user.id, deps);
    const passkeys = user ? await passwordlessSignup.passkeyCount(user.id, deps) : null;
    const verdict = passwordlessSignup.abandonVerdict(user, passkeys, Date.now());
    if (verdict !== "ok") return res.status(409).json(apiError("This account can't be closed this way.", null, { code: `abandon_${verdict}`, status: verdict }));
    // Sessions first (the list is cleared by the anonymize step), then the account itself:
    // the username and the email are free again for the next try.
    await dropSessions(req, user.id, null);
    await accountDeletion.anonymizeUser(user.id, { log: false });
    return res.json({ status: "closed" });
  } catch (err) {
    console.error("[AUTH] register/abandon:", err?.message || err);
    return res.status(500).json(apiError("Internal server error."));
  }
});

/**
 * "Passkey ekle" step (components/auth/SignInMethodGate.jsx) for an account with no way in
 * (lib/passwordlessSignup.js): its first password instead of a passkey. The session is the
 * only credential such an account has, so it is the proof here (as it is for its first
 * passkey, routes/passkeys.js); any account with a sign-in method gets 409.
 */
router.post("/signin-method/password", requireAuth, async (req, res) => {
  try {
    if (req.apiToken) return res.status(403).json(apiError("Not available with an API token.", null, { code: "api_token" }));
    const ip = clientIp(req);
    if (guard(res, `firstpw:ip:${ip}`, `firstpw:acct:${req.user.id}`, { max: 10 })) return;
    recordFailure(`firstpw:ip:${ip}`, { max: 10 });
    recordFailure(`firstpw:acct:${req.user.id}`, { max: 10 });
    const state = await passwordlessSignup.signInMethodState(req.user.id);
    if (!state.noWayIn) return res.status(409).json(apiError("This account already has a way to sign in.", null, { code: "has_sign_in" }));
    const password = req.body?.password;
    const check = await checkNewPassword(password);
    if (check.error) return res.status(400).json({ error: check.error, code: check.code });
    const password_hash = await bcrypt.hash(password, BCRYPT_ROUNDS);
    const { data: updated, error } = await supabase.from("users").update({ password_hash }).eq("id", req.user.id).is("password_hash", null).select("id");
    if (error) throw error;
    if (!updated?.length) return res.status(409).json(apiError("This account already has a way to sign in.", null, { code: "has_sign_in" }));
    await notifyAccountChange(state.user, "password", req).catch(() => {});
    return res.json({ ok: true });
  } catch (err) {
    console.error("[AUTH] signin-method/password:", err?.message || err);
    return res.status(500).json(apiError("Internal server error."));
  }
});

// Coarse per-IP burst cap; the per-account and per-IP failure limits inside stay as they are.
const loginBurst = burstLimit({ name: "login", limit: 120 });

router.post("/login", loginBurst, async (req, res) => {
  try {
    const { username, password } = req.body ?? {};

    if (!username || !password) {
      return res.status(400).json({ error: "Username and password are required." });
    }

    if (typeof username !== "string" || typeof password !== "string") {
      return res.status(400).json({ error: "Invalid request body." });
    }

    const cleanUsername = username.trim();
    const ip = clientIp(req);
    const accountKey = isReviewDemo(cleanUsername) ? null : `login:acct:${cleanUsername.toLowerCase()}`;
    if (guard(res, `login:ip:${ip}`, accountKey, { max: 40 }, { max: 30 })) {
      const ipLimited = !peek(`login:ip:${ip}`, { max: 40 }).ok;
      securityEvents.note(ipLimited ? "ip_blocked" : "account_locked", { req, reason: ipLimited ? "login" : "window", detail: ipLimited ? { scope: "login" } : { lookup: cleanUsername.slice(0, 64), window: "15m" } });
      return;
    }
    // Yönetici Paneli › Güvenlik: "Dakikada maksimum giriş denemesi" per account (3.1.3).
    const minuteKey = accountKey ? `${accountKey}:min` : null;
    const perMinute = { windowMs: 60_000, max: platformPolicy.loginAttemptsPerMinute(systemConfig) };
    if (minuteKey && rejectIfLimited(res, [peek(minuteKey, perMinute)])) {
      securityEvents.note("account_locked", { req, reason: "minute", detail: { lookup: cleanUsername.slice(0, 64), perMinute: perMinute.max } });
      return;
    }
    // Step-up human check after repeated wrong passwords from this address or on this
    // account name (lib/turnstile.js loginNeedsCheck); before the lookup and bcrypt.
    if (turnstile.loginNeedsCheck({ ip, accountKey }) && (await turnstile.rejectUnlessHuman(req, res, { action: "login", ip }))) return;

    const loginCols =
      "id, username, password_hash, avatar_url, display_name, bio, custom_status, banner_url, updated_at, auth_provider, email, email_confirmed_at, two_factor_enabled, is_admin, descoin_balance, birth_date, is_banned, ban_category, ban_reason, ban_message, banned_at, ban_expires_at";
    // Uyarlanan kart: the identifier is the username or the account's email (one row per
    // address, users_email_uidx). Same generic answer and the same bcrypt work either way.
    const byEmail = adaptive.looksLikeEmail(cleanUsername);
    let user = null;
    let lookupError = null;
    if (byEmail) {
      const email = adaptive.normalizeEmail(cleanUsername);
      if (email) {
        const r = await supabase.from("users").select(loginCols).ilike("email", escapeLike(email)).limit(1);
        lookupError = r.error || null;
        user = (Array.isArray(r.data) ? r.data[0] : r.data) || null;
      }
    } else {
      const r = await supabase.from("users").select(loginCols).ilike("username", escapeLike(cleanUsername)).maybeSingle();
      lookupError = r.error || null;
      user = r.data || null;
    }

    if (lookupError) {
      console.error("[AUTH] Supabase lookup error");
      return res.status(500).json({ error: "Database error." });
    }
    // Signing in by email shares the account's per-name limit, so the two names of one
    // account do not double the attempts.
    const nameKey = byEmail && user?.username && !isReviewDemo(user.username) ? `login:acct:${String(user.username).toLowerCase()}` : null;
    if (nameKey && rejectIfLimited(res, [peek(nameKey, { max: 30 })])) {
      securityEvents.note("account_locked", { req, reason: "window", detail: { lookup: String(user.username).slice(0, 64), window: "15m" } });
      return;
    }

    const hashToCompare = user?.password_hash || DUMMY_BCRYPT_HASH;
    let passwordMatch = false;
    try {
      passwordMatch = await bcrypt.compare(password, hashToCompare);
    } catch {
      passwordMatch = false;
    }

    if (!user || !user.password_hash || !passwordMatch) {
      recordFailure(`login:ip:${ip}`, { max: 40 });
      if (accountKey) recordFailure(accountKey, { max: 30 });
      if (nameKey) recordFailure(nameKey, { max: 30 });
      if (minuteKey) recordFailure(minuteKey, perMinute);
      // The account name is stored only when the account exists (a typed password never is).
      securityEvents.note("failed_login", { req, userId: user?.id || null, username: user ? user.username : null, accountKey: accountKey || null, detail: { method: "password" } });
      // Giriş uyarıları: three wrong passwords in a row on a real account = one alert.
      if (user?.id) void accountSecurity.onFailedPassword({ req, user });
      return res.status(401).json({ error: GENERIC_LOGIN_ERROR });
    }

    // A banned account with two-factor sign-in proves the second factor before it gets the
    // ban answer: its ban ticket can export and delete the account, which a password alone
    // must not allow. /2fa/verify-login answers the ban once the code is right.
    const banActive = Boolean(user.is_banned) && !(user.ban_expires_at && new Date(user.ban_expires_at).getTime() <= Date.now());
    const deferBan = banActive && (await hasSecondFactor(user));
    if (!deferBan && (await rejectIfBanned(res, user))) return;
    if (await rejectIfChildAccount(req, res, user)) return;
    if (await accessGate(req, res, { action: "login", user })) return;
    // Signing in again cancels a pending deletion, only once every gate passed (never for a
    // banned account still on its way through two-factor).
    if (!deferBan) await accountDeletion.cancelDeletionIfPending(user.id).catch(() => false);
    // Temporary password set by the owner (lib/forcedPasswordChange.js): a new password
    // comes first, no session yet. An expired one no longer signs in.
    if (!deferBan) {
      const forced = await forcedPasswordChange.readFlag(user.id);
      if (forced.required) {
        res.set("Cache-Control", "no-store");
        if (forced.expired) return res.status(401).json({ error: TEMP_PASSWORD_EXPIRED, code: "TEMP_PASSWORD_EXPIRED" });
        return res.status(200).json({
          passwordChangeRequired: true,
          changeToken: forcedPasswordChange.signChangeToken(user),
          username: user.username,
        });
      }
    }
    if (await secondFactorGate(res, user)) return;

    const { session } = await createSession(user.id, {
      userAgent: req.headers["user-agent"],
      ip: clientIp(req),
      deviceId: req.get("x-descall-device"),
      headers: req.headers,
      method: "password",
      signInMs: req.body?.signInMs,
    });
    const token = signToken({ id: user.id, username: user.username, sid: session.id });
    await afterSignIn(req, user.id, session);

    await touchLastSeen(user.id, { force: true });
    void recordAppOpened(user.id);
    void recordAnalyticsEvent({ userId: user.id, event: "login", props: { method: byEmail ? "password_email" : "password" } });

    return res.status(200).json({
      message: "Login successful.",
      token,
      sessionId: session.id,
      user: authUserPayload(user, await resolveEquippedExtra(user.id)),
    });
  } catch (err) {
    console.error("[AUTH] Login error:", err?.message || err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * POST /auth/password/change-required { changeToken, newPassword }: the step after a temporary
 * password (lib/forcedPasswordChange.js). Sets the new password, turns the flag off and then
 * finishes like POST /login (bans, two-factor, session).
 */
const CHANGE_TOKEN_INVALID = "This step expired. Sign in again with the temporary password.";
const TEMP_PASSWORD_EXPIRED = "This temporary password expired. Ask the Descall team for a new one.";
router.post("/password/change-required", loginBurst, async (req, res) => {
  try {
    const ip = clientIp(req);
    const limit = { max: 20 };
    if (guard(res, `pwforced:ip:${ip}`, null, limit)) return;
    const d = forcedPasswordChange.readChangeToken(req.body?.changeToken);
    if (!d) {
      recordFailure(`pwforced:ip:${ip}`, limit);
      return res.status(401).json({ error: CHANGE_TOKEN_INVALID, code: "CHANGE_TOKEN_INVALID" });
    }
    const cols =
      "id, username, password_hash, avatar_url, display_name, bio, custom_status, banner_url, updated_at, auth_provider, email, email_confirmed_at, two_factor_enabled, is_admin, descoin_balance, birth_date, is_banned, ban_category, ban_reason, ban_message, banned_at, ban_expires_at";
    const { data: user, error: loadError } = await supabase.from("users").select(cols).eq("id", d.sub).maybeSingle();
    if (loadError) return res.status(500).json({ error: "Database error." });
    if (!user || !user.password_hash || forcedPasswordChange.hashFingerprint(user.password_hash) !== d.ph) {
      recordFailure(`pwforced:ip:${ip}`, limit);
      return res.status(401).json({ error: CHANGE_TOKEN_INVALID, code: "CHANGE_TOKEN_INVALID" });
    }
    const forced = await forcedPasswordChange.readFlag(user.id);
    if (!forced.required) return res.status(401).json({ error: CHANGE_TOKEN_INVALID, code: "CHANGE_TOKEN_INVALID" });
    if (forced.expired) return res.status(401).json({ error: TEMP_PASSWORD_EXPIRED, code: "TEMP_PASSWORD_EXPIRED" });

    const newPassword = req.body?.newPassword;
    if (typeof newPassword !== "string" || !newPassword) return res.status(400).json({ error: "Enter a new password.", code: "weak_password" });
    if (await bcrypt.compare(newPassword, user.password_hash).catch(() => false)) {
      return res.status(400).json({ error: "Choose a password that is different from the temporary one.", code: "same_password" });
    }
    const checked = await checkNewPassword(newPassword);
    if (checked.error) return res.status(400).json({ error: checked.error, code: checked.code });

    const password_hash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
    // Conditional on the hash the token was issued for: two tabs cannot both change it.
    const { data: changed, error: updateError } = await supabase
      .from("users")
      .update({ password_hash, must_change_password: false, temp_password_expires_at: null, password_reset_token: null, password_reset_sent_at: null })
      .eq("id", user.id)
      .eq("password_hash", user.password_hash)
      .select("id");
    if (updateError) {
      console.error("[AUTH] forced password change failed:", updateError.message || updateError);
      return res.status(500).json({ error: "Could not update password." });
    }
    if (!changed || (Array.isArray(changed) && !changed.length)) {
      return res.status(401).json({ error: CHANGE_TOKEN_INVALID, code: "CHANGE_TOKEN_INVALID" });
    }
    user.password_hash = password_hash;
    void require("../lib/accountSecurity/store").notePasswordChanged(user.id).catch(() => {});

    if (await rejectIfBanned(res, user)) return;
    if (await rejectIfChildAccount(req, res, user)) return;
    if (await accessGate(req, res, { action: "login", user })) return;
    if (await secondFactorGate(res, user)) return;

    const { session } = await createSession(user.id, {
      userAgent: req.headers["user-agent"],
      ip: clientIp(req),
      deviceId: req.get("x-descall-device"),
      headers: req.headers,
      method: "password",
    });
    const token = signToken({ id: user.id, username: user.username, sid: session.id });
    await afterSignIn(req, user.id, session);
    await touchLastSeen(user.id, { force: true });
    void recordAppOpened(user.id);
    void recordAnalyticsEvent({ userId: user.id, event: "login", props: { method: "password_temp" } });
    return res.status(200).json({
      message: "Login successful.",
      token,
      sessionId: session.id,
      user: authUserPayload(user, await resolveEquippedExtra(user.id)),
    });
  } catch (err) {
    console.error("[AUTH] password/change-required error:", err?.message || err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

router.post("/2fa/verify-login", async (req, res) => {
  try {
    const ip = clientIp(req);
    if (guard(res, `2fa:ip:${ip}`, null, { max: 40 })) return;
    const { pendingToken, code } = req.body ?? {};
    if (!pendingToken || !code) {
      recordFailure(`2fa:ip:${ip}`, { max: 40 });
      return res.status(400).json({ error: "Code is required." });
    }

    let decoded;
    try {
      decoded = verifyToken(pendingToken);
    } catch {
      return res.status(401).json({ error: "Sign-in session expired. Please log in again." });
    }
    if (!decoded.pending2fa || !decoded.sub) {
      return res.status(401).json({ error: "Invalid sign-in session." });
    }

    const { data: user, error } = await supabase
      .from("users")
      .select(
        `id, username, avatar_url, display_name, bio, custom_status, banner_url, updated_at, email, email_confirmed_at, two_factor_enabled, reauthentication_token, reauthentication_sent_at, is_admin, descoin_balance, birth_date, ${USER_BAN_COLS}`
      )
      .eq("id", decoded.sub)
      .maybeSingle();
    if (error || !user) {
      recordFailure(`2fa:ip:${ip}`, { max: 40 });
      return res.status(401).json({ error: "Invalid sign-in session." });
    }

    const accountKey = isReviewDemo(user.username) ? null : `2fa:acct:${user.id}`;
    if (accountKey && guard(res, null, accountKey, { max: 30 })) return;

    // Authenticator app (3.2.0): a 6-digit app code or a single-use recovery code.
    let totpRow = null;
    try {
      totpRow = await twoFactor.loadTotp(user.id);
    } catch {
      totpRow = null;
    }
    let verdict;
    if (twoFactor.methodFor(user, totpRow) === "totp") {
      // Same persisted lock as the e-mail code (five wrong codes per rolling hour), so an
      // attacker who has the password cannot keep guessing app codes (auth audit 28 Nov 2026).
      if (await rejectIfCodeLocked(res, user.id, TOTP_LOGIN_PURPOSE)) return;
      const v = await twoFactor.verifySecondFactor(user.id, code, { row: totpRow });
      if (v.ok) {
        await clearCodeAttempts(user.id, TOTP_LOGIN_PURPOSE).catch(() => {});
      } else if (v.reason !== "replay") {
        await bumpCodeAttempts(user.id, TOTP_LOGIN_PURPOSE).catch(() => 0);
      }
      verdict = v.ok ? { ok: true, via: v.via } : { ok: false, reason: v.reason === "replay" ? "replay" : "mismatch", totp: true };
    } else {
      verdict = await judgeCode({
        userId: user.id,
        purpose: "2fa_login",
        code,
        storedHash: user.reauthentication_token,
        sentAtIso: user.reauthentication_sent_at,
      });
    }
    if (!verdict.ok) {
      recordFailure(`2fa:ip:${ip}`, { max: 40 });
      if (accountKey) recordFailure(accountKey, { max: 30 });
      if (verdict.totp) {
        return res.status(401).json({
          error: verdict.reason === "replay" ? "This code was already used. Wait for the next code." : "Wrong code. Enter the current code from your authenticator app or a backup code.",
          code: verdict.reason,
        });
      }
      if (verdict.reason === "too_many_attempts") {
        return res.status(429).json(await codeLockedBody(user.id, "2fa_login"));
      }
      const message =
        verdict.reason === "expired"
          ? "Code expired. Please log in again to request a new one."
          : "Incorrect code.";
      return res.status(401).json({ error: message });
    }

    await supabase
      .from("users")
      .update({ reauthentication_token: null, reauthentication_sent_at: null })
      .eq("id", user.id);
    // The account may have been banned between the password step and this code.
    if (await rejectIfBanned(res, user)) return;
    if (await rejectIfChildAccount(req, res, user)) return;
    if (await accessGate(req, res, { action: "login", user })) return;
    const { session } = await createSession(user.id, {
      userAgent: req.headers["user-agent"],
      ip: clientIp(req),
      deviceId: req.get("x-descall-device"),
      headers: req.headers,
      method: verdict.via ? `2fa_${verdict.via}` : "2fa_email",
    });
    const token = signToken({ id: user.id, username: user.username, sid: session.id });
    await afterSignIn(req, user.id, session);
    await touchLastSeen(user.id, { force: true });
    void recordAppOpened(user.id);
    void recordAnalyticsEvent({ userId: user.id, event: "login", props: { method: verdict.via ? `2fa_${verdict.via}` : "2fa" } });

    return res.status(200).json({
      message: "Login successful.",
      token,
      sessionId: session.id,
      user: authUserPayload(user, await resolveEquippedExtra(user.id)),
    });
  } catch (err) {
    console.error("[AUTH] 2FA verify error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/**
 * POST /2fa/resend { pendingToken } -> { ok, emailHint }
 * A new e-mail sign-in code without starting over (expired or lost mail). One per
 * minute; nothing is sent while five wrong codes keep the purpose locked.
 */
router.post("/2fa/resend", async (req, res) => {
  try {
    const ip = clientIp(req);
    if (guard(res, `2faresend:ip:${ip}`, null, { max: 20 })) return;
    recordFailure(`2faresend:ip:${ip}`, { max: 20 });
    let decoded;
    try {
      decoded = verifyToken(String(req.body?.pendingToken || ""));
    } catch {
      return res.status(401).json({ error: "Sign-in session expired. Please log in again." });
    }
    if (!decoded?.pending2fa || !decoded.sub) return res.status(401).json({ error: "Invalid sign-in session." });
    const { data: user } = await supabase
      .from("users")
      .select("id, username, email, email_confirmed_at, two_factor_enabled, reauthentication_sent_at")
      .eq("id", decoded.sub)
      .maybeSingle();
    if (!user) return res.status(401).json({ error: "Invalid sign-in session." });
    const totpRow = await twoFactor.loadTotp(user.id).catch(() => null);
    if (twoFactor.methodFor(user, totpRow) !== "email") {
      return res.status(400).json({ error: "This sign-in uses the authenticator app.", code: "not_email" });
    }
    const sentAt = Date.parse(user.reauthentication_sent_at || "");
    if (Number.isFinite(sentAt) && Date.now() - sentAt < 60 * 1000) {
      return res.status(429).json({ error: "A code was just sent. Wait a minute before requesting another.", code: "cooldown" });
    }
    if (await rejectIfCodeLocked(res, user.id, "2fa_login")) return;
    const result = await issueAndSendCode({
      userId: user.id,
      email: user.email,
      username: user.username,
      purpose: "2fa_login",
      lang: langFrom(req.headers["accept-language"]),
      column: "reauthentication_token",
      sentAtColumn: "reauthentication_sent_at",
    }).catch(() => ({ sent: false }));
    if (!result.sent) return res.status(503).json({ error: "Could not send your sign-in code. Please try again shortly." });
    return res.json({ ok: true, emailHint: maskEmail(user.email) });
  } catch (err) {
    console.error("[AUTH] 2fa/resend error:", err?.message || err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

router.post("/google", async (req, res) => {
  try {
    // Erişim yasağı (3.5.0): a new account from a banned device / network is never created.
    if (req.body?.termsAccepted && (await accessGate(req, res, { action: "register" }))) return;
    const ip = clientIp(req);
    if (guard(res, `oauth:ip:${ip}`, null, { max: 60 })) return;
    if (!googleClient || !GOOGLE_CLIENT_ID) {
      return res.status(503).json({
        error: "Google Sign-In is not configured. Set GOOGLE_CLIENT_ID on the server.",
      });
    }

    const credential = req.body?.credential;
    const invitedBy = req.body?.invitedBy;
    const attribution = req.body?.attribution;
    const signupInvite = req.body?.signupInvite;
    if (!credential || typeof credential !== "string") {
      recordFailure(`oauth:ip:${ip}`, { max: 60 });
      return res.status(400).json({ error: "Google credential is required." });
    }

    const ticket = await googleClient.verifyIdToken({
      idToken: credential,
      audience: GOOGLE_CLIENT_ID,
    });
    const payload = ticket.getPayload();
    if (!payload?.sub) {
      recordFailure(`oauth:ip:${ip}`, { max: 60 });
      return res.status(401).json({ error: "Invalid Google token." });
    }

    let isNewUser = false;
    let attributionColumns = null;
    const googleId = payload.sub;
    const email = payload.email ? String(payload.email).trim().toLowerCase() : null;
    const emailVerified = Boolean(payload.email_verified);
    const picture = payload.picture || null;
    const displayName = payload.name || null;

    if (email && !emailVerified) {
      return res.status(401).json({ error: "Google email is not verified." });
    }

    let { data: user, error: byGoogleError } = await supabase
      .from("users")
      .select(`id, username, avatar_url, display_name, bio, custom_status, banner_url, updated_at, email, google_id, auth_provider, email_confirmed_at, two_factor_enabled, is_admin, descoin_balance, birth_date, ${USER_BAN_COLS}`)
      .eq("google_id", googleId)
      .maybeSingle();

    if (byGoogleError) {
      console.error("[AUTH] Google lookup error:", byGoogleError);
      return res.status(500).json({ error: "Database error." });
    }
    // Ban and access gates run before any email is linked or a 2FA code is sent
    // (a banned account with two-factor gets the ban answer after its code).
    let deferBan = user ? await banDeferredTo2fa(user) : false;
    if (user && !deferBan && (await rejectIfBanned(res, user))) return;
    if (user && (await accessGate(req, res, { action: "oauth", user }))) return;

    // Link an existing account with the same email only when Descall itself has verified that
    // email (and Google has too); otherwise someone could pre-register a victim's address and
    // capture their Google login. Mirrors the Sign in with Apple rule (2.9.123).
    let emailTakenUnverified = false;
    if (!user && email && emailVerified) {
      let { data: byEmail, error: byEmailError } = await supabase
        .from("users")
        .select(`id, username, avatar_url, display_name, bio, custom_status, banner_url, updated_at, email, google_id, auth_provider, email_confirmed_at, two_factor_enabled, is_admin, descoin_balance, birth_date, ${USER_BAN_COLS}`)
        .ilike("email", escapeLike(email))
        .maybeSingle();

      if (byEmailError) {
        console.error("[AUTH] Email lookup error:", byEmailError?.message || byEmailError);
        return res.status(500).json({ error: "Database error." });
      }
      // Wildcards are escaped above; the address must also be the same one (auth audit 28 Nov 2026).
      if (byEmail && !sameEmail(byEmail.email, email)) byEmail = null;

      if (byEmail && !byEmail.email_confirmed_at) emailTakenUnverified = true;
      if (byEmail && byEmail.email_confirmed_at) {
        if (byEmail.google_id && byEmail.google_id !== googleId) {
          return res.status(409).json({ error: "Email is already linked to another account." });
        }
        const deferLinkBan = await banDeferredTo2fa(byEmail);
        if (!deferLinkBan && (await rejectIfBanned(res, byEmail))) return;
        if (await accessGate(req, res, { action: "oauth", user: byEmail })) return;
        if (deferLinkBan) {
          // Banned with two-factor: the code comes first and nothing is linked.
          deferBan = true;
          user = byEmail;
        }
      }
      if (byEmail && byEmail.email_confirmed_at && !deferBan) {
        const linkUpdate = {
          google_id: googleId,
          email,
          auth_provider: byEmail.auth_provider === "local" ? "local+google" : "google",
          avatar_url: byEmail.avatar_url || picture,
        };
        if (displayName) linkUpdate.display_name = displayName;

        const { data: linked, error: linkError } = await supabase
          .from("users")
          .update(linkUpdate)
          .eq("id", byEmail.id)
          .select(`id, username, avatar_url, display_name, bio, custom_status, banner_url, updated_at, email, email_confirmed_at, two_factor_enabled, is_admin, descoin_balance, birth_date, ${USER_BAN_COLS}`)
          .single();

        if (linkError || !linked) {
          console.error("[AUTH] Google link error:", linkError);
          return res.status(500).json({ error: "Failed to link Google account." });
        }
        user = linked;
      }
    }

    if (user && (await rejectIfChildAccount(req, res, user))) return;
    // A new account from a banned device / network is never created.
    if (!user && (await accessGate(req, res, { action: "register" }))) return;
    if (user && !deferBan) await accountDeletion.cancelDeletionIfPending(user.id).catch(() => false);

    let newBirthDate = null;
    if (!user) {
      // Same as Sign in with Apple: a new Google account is only created after the
      // app has collected Terms acceptance + date of birth (also from the Login tab).
      // Without them we answer 428 google_signup_required and create nothing; the app
      // re-sends the same Google credential from its Terms + date-of-birth step.
      const gate = socialSignupGate(req.body, "google");
      if (!gate.ok) return res.status(gate.status).json(gate.body);
      newBirthDate = gate.birthDate;
    }

    if (!user) {
      const preferred =
        (email && email.split("@")[0]) ||
        payload.given_name ||
        displayName ||
        `user${googleId.slice(-6)}`;
      {
        const closed = platformPolicy.checkRegistration({ config: systemConfig });
        if (!closed.ok) {
          securityEvents.note("signup_denied", { req, reason: "closed", detail: { method: "google" } });
          return res.status(403).json({ error: closed.message, code: closed.code });
        }
      }
      // Human check for the new account (lib/turnstile.js); an existing account never gets here.
      {
        const hc = await turnstile.gate(req, { action: "social_signup", ip });
        if (!hc.ok) {
          if (hc.outcome !== "challenged") securityEvents.note("signup_denied", { req, reason: "human_check", detail: { method: "google" } });
          return res.status(hc.status).json(hc.body);
        }
      }
      const username = await allocateUniqueUsername(preferred);

      const insertPayload = {
        username,
        password_hash: null,
        // An unverified account already holds this address: keep the Google account separate, no
        // email (users_email_uidx forbids a duplicate). The existing account is left untouched.
        email: emailTakenUnverified ? null : email,
        email_confirmed_at: !emailTakenUnverified && email && emailVerified ? new Date().toISOString() : null,
        google_id: googleId,
        auth_provider: "google",
        avatar_url: picture,
        display_name: displayName,
      };
      if (newBirthDate) insertPayload.birth_date = newBirthDate;
      if (req.body?.termsAccepted) insertPayload.terms_accepted_at = new Date().toISOString();

      const googleSelect =
        "id, username, avatar_url, display_name, bio, custom_status, banner_url, updated_at, email, email_confirmed_at, two_factor_enabled, is_admin, descoin_balance, birth_date";
      const {
        data: created,
        error: insertError,
        attributionColumns: createdAttribution,
      } = await insertUserWithAttribution(insertPayload, googleSelect, attribution, "google", {
        req,
        invitedBy,
        signupInvite,
        inviteCode: req.body?.inviteCode,
      });

      if (insertError || !created) {
        console.error("[AUTH] Google register error:", insertError);
        const needsMigration = insertError?.message?.includes("google_id") || insertError?.code === "42703";
        // Operator hint stays in the log; the user gets one static sentence.
        if (needsMigration) console.error("[AUTH] Run supabase/migrations/20260729_add_google_oauth_columns.sql first.");
        return res.status(500).json({ error: "Failed to create Google user." });
      }
      user = created;
      attributionColumns = createdAttribution;
      isNewUser = true;
    }

    let invite = { linked: false };
    if (isNewUser) {
      invite = await applyFriendInvite(user.id, invitedBy, req.app.get("io"), { req, email: user.email }).catch((err) => {
        console.warn("[AUTH] Google invite apply failed:", err?.message);
        return { linked: false };
      });
      await applySignupInvite(supabase, user.id, signupInvite);
      noteSignupInvite(user.id, req.body, invite);
      void recordSignupAnalytics(user, attributionColumns);
      void flagSuspiciousSignup(user.id, attribution?.visitorKey);
      void notifyTeamNewSignup({
        user: {
          id: user.id,
          username: user.username,
          email: user.email,
          display_name: user.display_name || user.username,
        },
        method: "google",
        invitedBy: invite.inviterUsername || null,
        req,
        verified: Boolean(user.email_confirmed_at),
        onboarding: "Google ile giriş",
        attribution: attributionColumns,
        visitorKey: sanitizeVisitorKey(attribution?.visitorKey),
      });
    }

    // Existing accounts with two-factor finish with a code (3.2.0); new ones have none yet.
    if (!isNewUser && (await secondFactorGate(res, user))) return;
    if (deferBan && (await rejectIfBanned(res, user))) return;

    if (await accessGate(req, res, { action: "oauth", user })) return;
    const { session } = await createSession(user.id, {
      userAgent: req.headers["user-agent"],
      ip: clientIp(req),
      deviceId: req.get("x-descall-device"),
      headers: req.headers,
      method: "google",
    });
    const token = signToken({ id: user.id, username: user.username, sid: session.id });
    await afterSignIn(req, user.id, session);
    await touchLastSeen(user.id, { force: true });
    void recordAppOpened(user.id);
    void recordAnalyticsEvent({
      userId: user.id,
      event: "login",
      props: { method: "google" },
    });

    return res.status(200).json({
      message: "Google login successful.",
      token,
      sessionId: session.id,
      user: authUserPayload(user, await resolveEquippedExtra(user.id)),
      isNewUser,
      invitedBy: invite.inviterUsername || null,
      inviteLinked: Boolean(invite.linked),
    });
  } catch (err) {
    console.error("[AUTH] Google login error:", err);
    recordFailure(`oauth:ip:${clientIp(req)}`, { max: 60 });
    return res.status(401).json({ error: "Google Sign-In failed." });
  }
});

/**
 * "Google ile giriş" in the iPhone app through the browser (lib/googleHandoff.js).
 *   POST /google/handoff          { credential, challenge } (descall.com/app/google-signin;
 *                                 the ID token's nonce must be the challenge)
 *                                 -> { code, expiresInSec }  2 minutes, single use
 *   POST /google/handoff/exchange { code, verifier }         (the app, PKCE S256)
 *                                 -> { credential }          then the usual POST /google
 * The credential is checked with Google before a code is made; the app signs in with it
 * through POST /google, so the sign-up gate, two-factor and bans stay in one place.
 */
const HANDOFF_LIMIT = { max: 30 };
const HANDOFF_ERR = Object.freeze({
  HANDOFF_INVALID: "This Google sign-in did not finish. Try again.",
  HANDOFF_EXPIRED: "This Google sign-in expired. Try again.",
  HANDOFF_USED: "This Google sign-in was already used. Try again.",
});

router.post("/google/handoff", async (req, res) => {
  try {
    const ip = clientIp(req);
    if (guard(res, `ghandoff:ip:${ip}`, null, HANDOFF_LIMIT)) return;
    recordFailure(`ghandoff:ip:${ip}`, HANDOFF_LIMIT);
    if (!googleClient || !GOOGLE_CLIENT_ID) {
      return res.status(503).json({ error: "Google Sign-In is not configured. Set GOOGLE_CLIENT_ID on the server." });
    }
    const credential = req.body?.credential;
    const challenge = req.body?.challenge;
    if (typeof credential !== "string" || !credential || credential.length > 4096 || !googleHandoff.validChallenge(challenge)) {
      return res.status(400).json({ error: HANDOFF_ERR.HANDOFF_INVALID, code: "HANDOFF_INVALID" });
    }
    let payload = null;
    try {
      const ticket = await googleClient.verifyIdToken({ idToken: credential, audience: GOOGLE_CLIENT_ID });
      payload = ticket.getPayload();
    } catch {
      payload = null;
    }
    if (!payload?.sub) return res.status(401).json({ error: "Invalid Google token." });
    // The page asks Google with nonce = the app's PKCE challenge, so the ID token was minted
    // for this one app session: a credential taken from anywhere else gets no code.
    if (typeof payload.nonce !== "string" || payload.nonce !== challenge) {
      return res.status(400).json({ error: HANDOFF_ERR.HANDOFF_INVALID, code: "HANDOFF_INVALID" });
    }
    const out = googleHandoff.issueCode(credential, challenge);
    if (!out) return res.status(400).json({ error: HANDOFF_ERR.HANDOFF_INVALID, code: "HANDOFF_INVALID" });
    res.set("Cache-Control", "no-store");
    return res.json(out);
  } catch (err) {
    console.error("[AUTH] Google handoff error:", err?.message || err);
    return res.status(500).json({ error: "Google Sign-In failed." });
  }
});

router.post("/google/handoff/exchange", async (req, res) => {
  try {
    const ip = clientIp(req);
    if (guard(res, `ghandoffx:ip:${ip}`, null, HANDOFF_LIMIT)) return;
    const out = googleHandoff.exchangeCode(req.body?.code, req.body?.verifier);
    if (!out.ok) {
      recordFailure(`ghandoffx:ip:${ip}`, HANDOFF_LIMIT);
      return res.status(out.status).json({ error: HANDOFF_ERR[out.code] || HANDOFF_ERR.HANDOFF_INVALID, code: out.code });
    }
    res.set("Cache-Control", "no-store");
    return res.json({ credential: out.credential });
  } catch (err) {
    console.error("[AUTH] Google handoff exchange error:", err?.message || err);
    return res.status(500).json({ error: "Google Sign-In failed." });
  }
});

/**
 * Sign in with Apple (native iOS). Body: { identityToken, authorizationCode?, givenName?, familyName?,
 * birthDate?, termsAccepted?, invitedBy?, attribution? }.
 */
router.post("/apple", async (req, res) => {
  try {
    // Erişim yasağı (3.5.0): a new account from a banned device / network is never created.
    if (req.body?.termsAccepted && (await accessGate(req, res, { action: "register" }))) return;
    const ip = clientIp(req);
    if (guard(res, `oauth:ip:${ip}`, null, { max: 60 })) return;
    const { identityToken, authorizationCode, givenName, familyName, nonce, invitedBy, attribution, signupInvite } = req.body ?? {};
    if (!identityToken || typeof identityToken !== "string") {
      recordFailure(`oauth:ip:${ip}`, { max: 60 });
      return res.status(400).json({ error: "Apple identity token is required." });
    }

    let apple;
    try {
      apple = await appleAuth.verifyIdentityToken(identityToken, {
        nonce: typeof nonce === "string" && nonce ? nonce : undefined,
      });
    } catch (err) {
      console.warn("[AUTH] Apple token rejected:", err?.message || err);
      recordFailure(`oauth:ip:${ip}`, { max: 60 });
      return res.status(401).json({ error: "Sign in with Apple failed." });
    }

    const userCols = `id, username, avatar_url, display_name, bio, custom_status, banner_url, updated_at, email, google_id, apple_sub, auth_provider, email_confirmed_at, two_factor_enabled, is_admin, descoin_balance, birth_date, ${USER_BAN_COLS}`;
    const email = apple.email && apple.emailVerified ? apple.email : null;
    const nameFromApple = [givenName, familyName].map((s) => String(s || "").trim()).filter(Boolean).join(" ").slice(0, 32) || null;

    let { data: user, error: lookupError } = await supabase
      .from("users")
      .select(userCols)
      .eq("apple_sub", apple.sub)
      .maybeSingle();
    if (lookupError) {
      console.error("[AUTH] Apple lookup error:", lookupError);
      return res.status(500).json({ error: "Database error." });
    }
    // Ban and access gates run before any email is linked or a 2FA code is sent
    // (a banned account with two-factor gets the ban answer after its code).
    let deferBan = user ? await banDeferredTo2fa(user) : false;
    if (user && !deferBan && (await rejectIfBanned(res, user))) return;
    if (user && (await accessGate(req, res, { action: "oauth", user }))) return;

    // Link an existing account with the same email only when Descall itself has verified that
    // email; otherwise someone could pre-register a victim's address and capture their Apple login.
    let emailTakenUnverified = false;
    if (!user && email && !apple.isPrivateEmail) {
      let { data: byEmail } = await supabase.from("users").select(userCols).ilike("email", escapeLike(email)).maybeSingle();
      if (byEmail && !sameEmail(byEmail.email, email)) byEmail = null;
      if (byEmail && !byEmail.email_confirmed_at) emailTakenUnverified = true;
      if (byEmail && byEmail.email_confirmed_at) {
        if (byEmail.apple_sub && byEmail.apple_sub !== apple.sub) {
          return res.status(409).json({ error: "Email is already linked to another account." });
        }
        const deferLinkBan = await banDeferredTo2fa(byEmail);
        if (!deferLinkBan && (await rejectIfBanned(res, byEmail))) return;
        if (await accessGate(req, res, { action: "oauth", user: byEmail })) return;
        if (deferLinkBan) {
          // Banned with two-factor: the code comes first and nothing is linked.
          deferBan = true;
          user = byEmail;
        }
      }
      if (byEmail && byEmail.email_confirmed_at && !deferBan) {
        const provider = String(byEmail.auth_provider || "local");
        const { data: linked, error: linkError } = await supabase
          .from("users")
          .update({
            apple_sub: apple.sub,
            auth_provider: provider.includes("apple") ? provider : `${provider}+apple`,
          })
          .eq("id", byEmail.id)
          .select(userCols)
          .single();
        if (linkError || !linked) {
          console.error("[AUTH] Apple link error:", linkError);
          return res.status(500).json({ error: "Failed to link Apple account." });
        }
        user = linked;
      }
    }

    if (user && (await rejectIfChildAccount(req, res, user))) return;
    // A new account from a banned device / network is never created.
    if (!user && (await accessGate(req, res, { action: "register" }))) return;
    if (user && !deferBan) await accountDeletion.cancelDeletionIfPending(user.id).catch(() => false);

    let isNewUser = false;
    let attributionColumns = null;
    if (!user) {
      // New accounts always go through the Terms + date-of-birth step, also when
      // the user tapped "Continue with Apple" on the Login tab. Nothing is created
      // until the app sends termsAccepted + birthDate (the same Apple token and
      // authorization code are re-sent from that step).
      const gate = socialSignupGate(req.body, "apple");
      if (!gate.ok) {
        if (gate.status === 428 && req.body?.usernameStep) {
          const base = [givenName, familyName].map((x) => String(x || "").trim()).filter(Boolean).join("") ||
            (email && !apple.isPrivateEmail && email.split("@")[0]) || "";
          if (base) gate.body.suggestedUsername = await allocateUniqueUsername(base).catch(() => undefined);
        }
        return res.status(gate.status).json(gate.body);
      }
      const birthDate = gate.birthDate;
      const preferred =
        [givenName, familyName].map((x) => String(x || "").trim()).filter(Boolean).join("") ||
        (email && !apple.isPrivateEmail && email.split("@")[0]) ||
        `user${apple.sub.replace(/[^a-z0-9]/gi, "").slice(-6)}`;
      // 2.13.8: the person picks the username in the app; nothing is created until
      // they send one. 3.7.19 (owner rule): never made up, older clients included
      // (they see "Choose a username to finish creating your account.").
      let username;
      const chosen = typeof req.body?.username === "string" ? req.body.username.trim() : "";
      if (!chosen) {
        return res.status(428).json({
          error: "Choose a username to finish creating your account.",
          code: "apple_username_required",
          requiresSignup: true,
          suggestedUsername: await allocateUniqueUsername(preferred),
        });
      }
      if (chosen) {
        const formatError = validateUsername(chosen);
        if (formatError) return res.status(400).json({ error: formatError, code: "username_invalid" });
        if (await usernameTaken(chosen)) {
          return res.status(409).json({
            error: "Username is already taken.",
            code: "username_taken",
            suggestions: await usernameSuggestions(chosen),
          });
        }
        username = chosen;
      }
      {
        const closed = platformPolicy.checkRegistration({ config: systemConfig });
        if (!closed.ok) {
          securityEvents.note("signup_denied", { req, reason: "closed", detail: { method: "apple" } });
          return res.status(403).json({ error: closed.message, code: closed.code });
        }
      }
      // Human check for the new account (lib/turnstile.js), after the username step.
      {
        const hc = await turnstile.gate(req, { action: "social_signup", ip });
        if (!hc.ok) {
          if (hc.outcome !== "challenged") securityEvents.note("signup_denied", { req, reason: "human_check", detail: { method: "apple" } });
          return res.status(hc.status).json(hc.body);
        }
      }
      const insertPayload = {
        username,
        password_hash: null,
        // An unverified account already holds this address: keep the Apple account separate, no email.
        email: emailTakenUnverified ? null : apple.email || null,
        email_confirmed_at: !emailTakenUnverified && apple.email && apple.emailVerified ? new Date().toISOString() : null,
        apple_sub: apple.sub,
        auth_provider: "apple",
        display_name: nameFromApple,
      };
      if (birthDate) insertPayload.birth_date = birthDate;
      if (req.body?.termsAccepted) insertPayload.terms_accepted_at = new Date().toISOString();

      const { data: created, error: insertError, attributionColumns: createdAttribution } =
        await insertUserWithAttribution(
          insertPayload,
          "id, username, avatar_url, display_name, bio, custom_status, banner_url, updated_at, email, email_confirmed_at, two_factor_enabled, is_admin, descoin_balance, birth_date",
          attribution,
          "apple",
          { req, invitedBy, signupInvite, inviteCode: req.body?.inviteCode }
        );
      if (insertError || !created) {
        console.error("[AUTH] Apple register error:", insertError);
        const msg = String(insertError?.message || "");
        if (/email/i.test(msg) && /duplicate|unique/i.test(msg)) {
          return res.status(409).json({ error: "Email is already in use." });
        }
        return res.status(500).json({ error: "Failed to create Apple user." });
      }
      user = created;
      attributionColumns = createdAttribution;
      isNewUser = true;
    }

    // Keep a refresh token so the Apple grant can be revoked on account deletion.
    if (authorizationCode) {
      const encrypted = await appleAuth.exchangeAuthorizationCode(authorizationCode);
      if (encrypted) {
        await supabase.from("users").update({ apple_refresh_token: encrypted }).eq("id", user.id);
      }
    }

    let invite = { linked: false };
    if (isNewUser) {
      invite = await applyFriendInvite(user.id, invitedBy, req.app.get("io"), { req, email: user.email }).catch(() => ({ linked: false }));
      await applySignupInvite(supabase, user.id, signupInvite);
      noteSignupInvite(user.id, req.body, invite);
      void recordSignupAnalytics(user, attributionColumns);
      void flagSuspiciousSignup(user.id, attribution?.visitorKey);
      void notifyTeamNewSignup({
        user: { id: user.id, username: user.username, email: user.email, display_name: user.display_name || user.username },
        method: "apple",
        invitedBy: invite.inviterUsername || null,
        req,
        verified: Boolean(user.email_confirmed_at),
        onboarding: "Apple ile giriş",
        attribution: attributionColumns,
        visitorKey: sanitizeVisitorKey(attribution?.visitorKey),
      });
    }

    if (!isNewUser && (await secondFactorGate(res, user))) return;
    if (deferBan && (await rejectIfBanned(res, user))) return;

    if (await accessGate(req, res, { action: "oauth", user })) return;
    const { session } = await createSession(user.id, {
      userAgent: req.headers["user-agent"],
      ip: clientIp(req),
      deviceId: req.get("x-descall-device"),
      headers: req.headers,
      method: "apple",
    });
    const token = signToken({ id: user.id, username: user.username, sid: session.id });
    await afterSignIn(req, user.id, session);
    await touchLastSeen(user.id, { force: true });
    void recordAppOpened(user.id);
    void recordAnalyticsEvent({ userId: user.id, event: "login", props: { method: "apple" } });

    return res.status(200).json({
      message: "Apple login successful.",
      token,
      sessionId: session.id,
      user: authUserPayload(user, await resolveEquippedExtra(user.id)),
      isNewUser,
      invitedBy: invite.inviterUsername || null,
      inviteLinked: Boolean(invite.linked),
    });
  } catch (err) {
    console.error("[AUTH] Apple login error:", err);
    return res.status(401).json({ error: "Sign in with Apple failed." });
  }
});

router.get("/google/config", (_req, res) => {
  return res.json({
    enabled: Boolean(GOOGLE_CLIENT_ID),
    clientId: GOOGLE_CLIENT_ID || null,
  });
});

router.get("/me", requireAuth, async (req, res) => {
  try {
    const { data: user, error } = await supabase
      .from("users")
      .select(
        "id, username, avatar_url, display_name, bio, custom_status, banner_url, is_admin, updated_at, created_at, language, email, email_confirmed_at, two_factor_enabled, blocked_users, equipped_avatar_frame_id, equipped_banner_id, equipped_background_id, equipped_theme_id, descoin_balance, birth_date, deletion_requested_at, deleted_at, auth_provider"
      )
      .eq("id", req.user.id)
      .single();
    
    if (error || !user) {
      return res.status(404).json({ error: "User not found" });
    }
    if (user.deleted_at || user.deletion_requested_at) {
      // Closed account: the client drops the session. Signing in again within
      // the grace period cancels a pending deletion.
      return res.status(401).json({ error: "This account is closed.", code: "account_closed" });
    }

    const [equipped, premiumPlan, priv, signIn] = await Promise.all([
      shop.getEquippedCosmeticsForUser(user.id).catch(() => ({})),
      premiumBadges.planOf(user.id).catch(() => null),
      // Settings v4 "Profil": own links, visibility and status timer (lib/profilePrivacy.js).
      require("../lib/profilePrivacy").get(user.id).catch(() => null),
      // A passwordless account with no passkey (lib/passwordlessSignup.js): the app asks
      // for one ("Passkey ekle", SignInMethodGate) before anything else. Only passwordless
      // sign-ups (auth_provider "passkey") are looked up again: /auth/me runs on every
      // reconnect and the wave has a DB budget (test/reconnectDbBudget.integration).
      String(user.auth_provider || "") === "passkey"
        ? passwordlessSignup.signInMethodState(user.id).catch(() => ({ noWayIn: false }))
        : { noWayIn: false },
    ]);
    return res.status(200).json({
      user: {
        ...toPublicUser(user, { relation: "self" }),
        premium_plan: premiumPlan,
        profileVisibility: priv ? priv.visibility : null,
        customStatusExpiresAt: priv?.expiresAt || null,
        birthDate: user.birth_date || null,
        email: user.email || null,
        emailVerified: Boolean(user.email_confirmed_at),
        twoFactorEnabled: Boolean(user.two_factor_enabled),
        blockedUsers: Array.isArray(user.blocked_users) ? user.blocked_users : [],
        equippedAvatarFrame: equipped.avatarFrame || null,
        equippedBanner: equipped.banner || null,
        equippedBackground: equipped.background || null,
        equippedTheme: equipped.theme || null,
        equippedBadge: equipped.badge || null,
        equippedTitle: equipped.title || null,
        equippedCountry: equipped.country || null,
        equippedSpecialBadge: equipped.specialBadge || null,
        equippedNameEffect: equipped.nameEffect || null,
        equippedAvatarEffect: equipped.avatarEffect || null,
        equippedChatBubble: equipped.chatBubble || null,
        equippedPresenceFlare: equipped.presenceFlare || null,
        equippedProfileAura: equipped.profileAura || null,
        equippedSoundPack: equipped.soundPack || null,
        equippedTypingFlare: equipped.typingFlare || null,
        equippedReactionBurst: equipped.reactionBurst || null,
        equippedCallOverlay: equipped.callOverlay || null,
        equippedProfileColor: equipped.profileColor || null,
        equippedVoiceTile: equipped.voiceTile || null,
        equippedJoinSound: equipped.joinSound || null,
        descoinBalance: Number(user.descoin_balance) || 0,
        ...(signIn?.noWayIn ? { needsSignInMethod: true } : {}),
      },
    });
  } catch (err) {
    console.error("[AUTH] /me error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

router.get("/users/:userId", requireAuth, async (req, res) => {
  try {
    const { userId } = req.params;
    // Settings v4 "Profil": "?as=public" on your own id = your profile as a stranger sees it
    // (Profili önizle). Anyone else's profile follows its owner's visibility for this viewer.
    const selfView = String(userId) === String(req.user.id);
    const previewPublic = selfView && req.query?.as === "public";
    const { data: user, error } = await supabase
      .from("users")
      .select(
        "id, username, avatar_url, display_name, bio, custom_status, banner_url, is_admin, updated_at, created_at, equipped_avatar_frame_id, equipped_banner_id, equipped_background_id"
      )
      .eq("id", userId)
      .single();

    if (error || !user) return res.status(404).json({ error: "User not found" });
    // Hesabı dondur (Ayarlar v4): others see a frozen account as unavailable, no profile.
    if (user.id !== req.user.id && (await accountSecurity.isFrozen(user.id).catch(() => false))) {
      return res.json({
        user: { id: user.id, username: user.username, displayName: user.display_name || user.username, display_name: user.display_name || user.username, avatarUrl: null, avatar_url: null, bio: null, customStatus: null, bannerUrl: null, unavailable: true, frozen: true },
      });
    }

    const profileVis = require("../lib/profileVisibilityView");
    const [equipped, premiumPlan, view] = await Promise.all([
      shop.getEquippedCosmeticsForUser(user.id).catch(() => ({})),
      premiumBadges.planOf(user.id).catch(() => null),
      profileVis.viewerContext(req.user.id, user.id, { previewPublic }),
    ]);
    const payload = {
      user: {
        ...toPublicUser(user, { relation: "self" }),
        premium_plan: premiumPlan,
        createdAt: user.created_at,
        equippedAvatarFrame: equipped.avatarFrame || null,
        equippedBanner: equipped.banner || null,
        equippedBackground: equipped.background || null,
        equippedTheme: equipped.theme || null,
        equippedBadge: equipped.badge || null,
        equippedTitle: equipped.title || null,
        equippedCountry: equipped.country || null,
        equippedSpecialBadge: equipped.specialBadge || null,
        equippedNameEffect: equipped.nameEffect || null,
        equippedAvatarEffect: equipped.avatarEffect || null,
        equippedChatBubble: equipped.chatBubble || null,
        equippedPresenceFlare: equipped.presenceFlare || null,
        equippedProfileAura: equipped.profileAura || null,
        equippedSoundPack: equipped.soundPack || null,
        equippedTypingFlare: equipped.typingFlare || null,
        equippedReactionBurst: equipped.reactionBurst || null,
        equippedCallOverlay: equipped.callOverlay || null,
        equippedProfileColor: equipped.profileColor || null,
        equippedVoiceTile: equipped.voiceTile || null,
        equippedJoinSound: equipped.joinSound || null,
      },
    };
    payload.user = profileVis.applyForViewer(payload.user, view);
    if (!selfView) profileVis.countView(user.id, req.user.id, view);
    return res.json(payload);
  } catch (err) {
    console.error("[AUTH] /users/:userId error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

// ─── Email verification ─────────────────────────────────────────────

router.post("/email/reauth", requireAuth, async (req, res) => {
  try {
    const ip = clientIp(req);
    if (guard(res, `emailreauth:ip:${ip}`, `emailreauth:acct:${req.user.id}`, { max: 10 })) return;
    recordFailure(`emailreauth:ip:${ip}`, { max: 10 });
    recordFailure(`emailreauth:acct:${req.user.id}`, { max: 10 });
    const { data: user } = await supabase
      .from("users")
      .select("username, email, email_confirmed_at")
      .eq("id", req.user.id)
      .maybeSingle();
    if (!user?.email || !user.email_confirmed_at) {
      return res.status(400).json({ error: "There is no verified email. Verify your current address first." });
    }
    if (await rejectIfCodeLocked(res, req.user.id, "email_reauth")) return;
    const result = await issueAndSendCode({
      userId: req.user.id,
      email: user.email,
      username: user.username,
      purpose: "email_reauth",
      lang: langFrom(req.headers["accept-language"]),
      column: "reauthentication_token",
      sentAtColumn: "reauthentication_sent_at",
    });
    if (!result.sent && !result.skipped) {
      return res.status(503).json({ error: "Could not send verification email. Please try again." });
    }
    return res.json({ message: "Code sent to your current email.", emailHint: maskEmail(user.email) });
  } catch (err) {
    console.error("[AUTH] email/reauth error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

router.post("/email/set", requireAuth, async (req, res) => {
  try {
    const email = String(req.body?.email || "").trim().toLowerCase();
    const password = req.body?.password;
    const reauthCode = String(req.body?.reauthCode || "").trim();
    if (!EMAIL_RE.test(email)) {
      return res.status(400).json({ error: "Enter a valid email address." });
    }
    const ip = clientIp(req);
    if (guard(res, `emailset:ip:${ip}`, `emailset:acct:${req.user.id}`, { max: 15 })) return;
    recordFailure(`emailset:ip:${ip}`, { max: 15 });
    recordFailure(`emailset:acct:${req.user.id}`, { max: 15 });

    const { data: user, error: loadErr } = await supabase
      .from("users")
      .select("id, username, email, email_confirmed_at, two_factor_enabled, password_hash, reauthentication_token, reauthentication_sent_at")
      .eq("id", req.user.id)
      .maybeSingle();
    if (loadErr || !user) return res.status(500).json({ error: "Internal server error." });

    if (user.password_hash) {
      if (typeof password !== "string" || !password) {
        return res.status(400).json({ error: EMAIL_CHANGE_NEEDS_PASSWORD });
      }
      const match = await bcrypt.compare(password, user.password_hash);
      if (!match) return res.status(401).json({ error: "Incorrect password." });
    } else if (user.email_confirmed_at && user.email) {
      if (!reauthCode) {
        return res.status(428).json({ error: EMAIL_CHANGE_NEEDS_REAUTH, code: "reauth_required" });
      }
      const verdict = await judgeCode({
        userId: user.id,
        purpose: "email_reauth",
        code: reauthCode,
        storedHash: user.reauthentication_token,
        sentAtIso: user.reauthentication_sent_at,
      });
      if (!verdict.ok) {
        if (verdict.reason === "too_many_attempts") return res.status(429).json(await codeLockedBody(user.id, "email_reauth"));
        return res.status(401).json({ error: "Incorrect code." });
      }
    }

    const holders = await emailHolders(email, req.user.id);
    if (holders.confirmed || holders.fresh) return res.status(409).json({ error: "This email is already in use." });

    const pendingUpdate = await supabase.from("users").update({ pending_email: email }).eq("id", req.user.id);
    if (pendingUpdate.error) {
      if (isMissingColumnError(pendingUpdate.error)) {
        return res.status(503).json({ error: "Email change is unavailable right now. Try again in a bit." });
      }
      console.error("[AUTH] email/set pending update failed");
      return res.status(500).json({ error: "Internal server error." });
    }

    if (user.email && user.email_confirmed_at && user.email !== email) {
      await notifyAccountChange(user, "email", req).catch((err) => {
        console.warn("[AUTH] email change notice failed:", err?.message || err);
      });
    }

    const result = await issueAndSendCode({
      userId: req.user.id,
      email,
      username: user.username || req.user.username,
      purpose: "email_verify",
      lang: langFrom(req.headers["accept-language"]),
      column: "confirmation_token",
      sentAtColumn: "confirmation_sent_at",
    });
    if (!result.sent && !result.skipped) {
      return res.status(503).json({ error: "Could not send verification email. Please try again." });
    }

    await dropSessions(req, req.user.id, req.user.sid);
    return res.json({ message: "Verification code sent.", emailConfigured: !result.skipped, pending: true });
  } catch (err) {
    console.error("[AUTH] email/set error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

router.post("/email/resend", requireAuth, async (req, res) => {
  try {
    const ip = clientIp(req);
    if (guard(res, `emailresend:ip:${ip}`, `emailresend:acct:${req.user.id}`, { max: 10 })) return;
    recordFailure(`emailresend:ip:${ip}`, { max: 10 });
    recordFailure(`emailresend:acct:${req.user.id}`, { max: 10 });

    let { data: user, error } = await supabase
      .from("users")
      .select("email, email_confirmed_at, pending_email")
      .eq("id", req.user.id)
      .maybeSingle();
    if (error && isMissingColumnError(error)) {
      const fallback = await supabase
        .from("users")
        .select("email, email_confirmed_at")
        .eq("id", req.user.id)
        .maybeSingle();
      user = fallback.data;
      error = fallback.error;
    }
    if (error || !user) return res.status(500).json({ error: "Internal server error." });
    const target = user.pending_email || user.email;
    if (!target) return res.status(400).json({ error: "No email on file. Add one first." });
    if (user.email_confirmed_at && !user.pending_email) {
      return res.status(400).json({ error: "Email is already verified." });
    }
    if (await rejectIfCodeLocked(res, req.user.id, "email_verify")) return;

    const result = await issueAndSendCode({
      userId: req.user.id,
      email: target,
      username: req.user.username,
      purpose: "email_verify",
      lang: langFrom(req.headers["accept-language"]),
      column: "confirmation_token",
      sentAtColumn: "confirmation_sent_at",
    });
    if (!result.sent && !result.skipped) {
      return res.status(503).json({ error: "Could not send verification email. Please try again." });
    }
    return res.json({ message: "Verification code sent." });
  } catch (err) {
    console.error("[AUTH] email/resend error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

router.post("/email/verify", requireAuth, async (req, res) => {
  try {
    const code = String(req.body?.code || "").trim();
    let { data: user, error } = await supabase
      .from("users")
      .select("email, pending_email, confirmation_token, confirmation_sent_at, two_factor_enabled")
      .eq("id", req.user.id)
      .maybeSingle();
    if (error && isMissingColumnError(error)) {
      const fallback = await supabase
        .from("users")
        .select("email, confirmation_token, confirmation_sent_at, two_factor_enabled")
        .eq("id", req.user.id)
        .maybeSingle();
      user = fallback.data;
    }

    const verdict = await judgeCode({
      userId: req.user.id,
      purpose: "email_verify",
      code,
      storedHash: user?.confirmation_token,
      sentAtIso: user?.confirmation_sent_at,
    });
    if (!verdict.ok) {
      if (verdict.reason === "too_many_attempts") {
        return res.status(429).json(await codeLockedBody(req.user.id, "email_verify"));
      }
      const message =
        verdict.reason === "expired"
          ? "Code expired. Request a new one."
          : verdict.reason === "no_pending_code"
          ? "No verification pending. Add your email first."
          : "Incorrect code.";
      return res.status(400).json({ error: message });
    }

    const update = {
      email_confirmed_at: new Date().toISOString(),
      confirmation_token: null,
      confirmation_sent_at: null,
    };
    if (user?.pending_email) {
      // Someone may have taken the address since /email/set: keep it pending then.
      const holders = await emailHolders(user.pending_email, req.user.id);
      if (holders.confirmed || holders.fresh) {
        return res.status(409).json({ error: "This email is already in use.", code: "email_taken" });
      }
      await releaseUnverifiedEmail(holders.staleIds);
      update.email = user.pending_email;
      update.pending_email = null;
    }
    let saved = await supabase.from("users").update(update).eq("id", req.user.id);
    if (saved.error && isMissingColumnError(saved.error) && update.pending_email === null) {
      delete update.pending_email;
      saved = await supabase.from("users").update(update).eq("id", req.user.id);
    }
    if (saved.error) {
      // Never answer "verified" when nothing was saved (users_email_uidx race).
      if (saved.error.code === "23505" || /duplicate|unique/i.test(String(saved.error.message || ""))) {
        return res.status(409).json({ error: "This email is already in use.", code: "email_taken" });
      }
      console.error("[AUTH] email/verify save failed:", saved.error.message || saved.error);
      return res.status(500).json({ error: "Internal server error." });
    }

    return res.json({ message: "Email verified.", emailVerified: true, twoFactorEnabled: Boolean(user?.two_factor_enabled) });
  } catch (err) {
    console.error("[AUTH] email/verify error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

// ─── Two-factor authentication ──────────────────────────────────────

router.post("/2fa/enable", requireAuth, async (req, res) => {
  try {
    const { data: user } = await supabase
      .from("users")
      .select("email, email_confirmed_at")
      .eq("id", req.user.id)
      .maybeSingle();
    if (!user?.email || !user.email_confirmed_at) {
      return res.status(400).json({ error: "Verify your email before enabling two-factor authentication." });
    }
    await supabase.from("users").update({ two_factor_enabled: true }).eq("id", req.user.id);
    return res.json({ message: "Two-factor authentication enabled.", twoFactorEnabled: true });
  } catch (err) {
    console.error("[AUTH] 2fa/enable error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

router.post("/2fa/disable", requireAuth, async (req, res) => {
  try {
    const { password } = req.body ?? {};
    const acctKey = `2fadisable:acct:${req.user.id}`;
    const LIMIT = { max: 10 };
    if (guard(res, null, acctKey, LIMIT)) return;
    const { data: user } = await supabase
      .from("users")
      .select("id, password_hash, email, email_confirmed_at, reauthentication_token, reauthentication_sent_at")
      .eq("id", req.user.id)
      .maybeSingle();
    if (!user) return res.status(404).json({ error: "User not found." });

    // The authenticator app is turned off with its own code (POST /2fa/totp/disable);
    // flipping only two_factor_enabled here left it on while /me said "off".
    const totpRow = await twoFactor.loadTotp(user.id).catch(() => null);
    if (totpRow?.totp_enabled_at) {
      return res.status(409).json({ error: "Turn off the authenticator app first.", code: "totp_on" });
    }

    if (user.password_hash) {
      if (typeof password !== "string" || !(await bcrypt.compare(password, user.password_hash))) {
        recordFailure(acctKey, LIMIT);
        return res.status(401).json({ error: "Incorrect password." });
      }
    } else if (user.email && user.email_confirmed_at) {
      // Google / Apple account: a session alone must not turn the second factor off.
      // The code comes from POST /email/reauth (sent to the verified address).
      const code = String(req.body?.code || "").trim();
      if (!code) {
        return res.status(428).json({ error: "Enter the code we sent to your email.", code: "reauth_required" });
      }
      const verdict = await judgeCode({
        userId: user.id,
        purpose: "email_reauth",
        code,
        storedHash: user.reauthentication_token,
        sentAtIso: user.reauthentication_sent_at,
      });
      if (!verdict.ok) {
        recordFailure(acctKey, LIMIT);
        if (verdict.reason === "too_many_attempts") return res.status(429).json(await codeLockedBody(user.id, "email_reauth"));
        return res.status(401).json({ error: "Incorrect code." });
      }
      await supabase.from("users").update({ reauthentication_token: null, reauthentication_sent_at: null }).eq("id", user.id);
    }

    await supabase.from("users").update({ two_factor_enabled: false }).eq("id", req.user.id);
    return res.json({ message: "Two-factor authentication disabled.", twoFactorEnabled: false });
  } catch (err) {
    console.error("[AUTH] 2fa/disable error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

// ─── Username change (password-confirmed) ───────────────────────────

const USERNAME_CHANGE_MAX_FAILS = 5;
const USERNAME_CHANGE_WINDOW_MS = 15 * 60 * 1000;
const usernameChangeFails = new Map(); // userId -> { count, firstAt }

function usernameChangeLocked(userId) {
  const entry = usernameChangeFails.get(userId);
  if (!entry) return false;
  if (Date.now() - entry.firstAt > USERNAME_CHANGE_WINDOW_MS) {
    usernameChangeFails.delete(userId);
    return false;
  }
  return entry.count >= USERNAME_CHANGE_MAX_FAILS;
}

function noteUsernameChangeFail(userId) {
  const now = Date.now();
  const entry = usernameChangeFails.get(userId);
  if (!entry || now - entry.firstAt > USERNAME_CHANGE_WINDOW_MS) {
    usernameChangeFails.set(userId, { count: 1, firstAt: now });
  } else {
    entry.count += 1;
  }
}

const HEARD_ABOUT_ANSWERS = new Set([...HEARD_ABOUT_KEYS, "skipped"]);
const INTERNAL_ERROR = "Internal server error.";

/**
 * POST /api/auth/heard-about { answer } → { ok, stored }
 * The optional "How did you hear about us?" question shown once after sign-up. The
 * first answer (or "skipped") is kept; later calls change nothing. A database without
 * users.heard_about (20261111_signup_measurement.sql) answers ok with stored: false.
 */
router.post("/heard-about", requireAuth, async (req, res) => {
  try {
    const answer = String(req.body?.answer || "").trim().toLowerCase();
    if (!HEARD_ABOUT_ANSWERS.has(answer)) return res.status(400).json({ error: "invalid_answer" });
    const { data, error } = await supabase
      .from("users")
      .update({ heard_about: answer, heard_about_at: new Date().toISOString() })
      .eq("id", req.user.id)
      .is("heard_about", null)
      .select("id");
    if (error && isMissingColumnError(error)) return res.json({ ok: true, stored: false });
    if (error) throw error;
    return res.json({ ok: true, stored: Array.isArray(data) && data.length > 0 });
  } catch (err) {
    console.error("[AUTH] heard-about error:", err?.message || err);
    return res.status(500).json({ error: INTERNAL_ERROR });
  }
});

/**
 * GET /api/auth/username/check?username=foo → { available, error?, suggestions? }
 * Public (sign-up username step, before an account exists). Rate limited per IP.
 */
// ─── Uyarlanan kart (growth 1B): email-first sign-in / sign-up ──────────

const identifyBurst = burstLimit({ name: "identify", limit: 60 });
// Server texts are English; the apps translate them (serverMessage + api.<locale>.js).
const CARD_ERR = Object.freeze({
  internal: "Internal server error.",
  email: "Enter a valid email address.",
  badInput: "Invalid request body.",
  range: "Could not check right now.",
});
const IDENTIFY_OPTS = { windowMs: adaptive.IDENTIFY_WINDOW_MS, max: adaptive.IDENTIFY_MAX };

/**
 * POST /auth/identify { email | username, surface?, visitorKey? } -> { status: "new" |
 * "registered", emailHint?, registrationClosed? }. Decides which card the identifier gets.
 * Email: registered means the same as POST /register's email_taken (a verified holder or one
 * still inside its first day). Username (the field had no "@"): registered when an account
 * has that name, the same match POST /login uses; "new" means no such account (the card asks
 * for an email to sign up) and never carries emailHint, so a name does not reveal its email.
 * Both share one limit per address and the human check after IDENTIFY_STEPUP lookups.
 */
router.post("/identify", identifyBurst, async (req, res) => {
  try {
    res.set("Cache-Control", "no-store");
    const ip = clientIp(req);
    const key = `identify:ip:${ip}`;
    if (guard(res, key, null, IDENTIFY_OPTS)) {
      securityEvents.note("ip_blocked", { req, reason: "identify", detail: { scope: "identify" } });
      return;
    }
    // Both fields are parsed unconditionally (each helper returns null for a missing value);
    // byName only picks which parsed value answers. Both paths pass the same limit, human
    // check and access gate below.
    const byName = req.body?.email == null && req.body?.username != null;
    const parsedEmail = adaptive.normalizeEmail(req.body?.email);
    const parsedName = adaptive.cleanLoginName(req.body?.username);
    const email = byName ? null : parsedEmail;
    const name = byName ? parsedName : null;
    if (byName && !name) return res.status(400).json({ error: CARD_ERR.badInput, code: "USERNAME_INVALID" });
    if (!byName && !email) return res.status(400).json({ error: CARD_ERR.email, code: "EMAIL_INVALID" });
    if (recentCount(key, { windowMs: adaptive.IDENTIFY_WINDOW_MS }) >= adaptive.IDENTIFY_STEPUP) {
      if (await turnstile.rejectUnlessHuman(req, res, { action: "register", ip })) return;
    }
    recordFailure(key, IDENTIFY_OPTS);
    if (await accessGate(req, res, { action: "register" })) return;
    let registered = false;
    if (byName) {
      registered = await usernameTaken(name);
    } else {
      const holders = await emailHolders(email, null);
      registered = Boolean(holders.confirmed || holders.fresh);
    }
    const surface = adaptive.cleanSurface(req.body?.surface);
    if (registered) {
      void recordAnalyticsEvent({ visitorKey: req.body?.visitorKey || "", event: "identifier_routed", props: surface ? { source: surface } : {} });
      return res.json(byName ? { status: "registered" } : { status: "registered", emailHint: adaptive.maskEmail(email) });
    }
    if (byName) return res.json({ status: "new" });
    const closed = platformPolicy.checkRegistration({ config: systemConfig });
    return res.json({ status: "new", ...(closed.ok ? {} : { registrationClosed: true }) });
  } catch (err) {
    console.error("[AUTH] identify error:", err?.message || err);
    return res.status(500).json({ error: CARD_ERR.internal });
  }
});

const breachRanges = adaptive.createRangeCache();
const RANGE_OPTS = { windowMs: 60 * 1000, max: 90 };

/**
 * GET /auth/password/range/:prefix -> text/plain "SUFFIX:COUNT" lines. The card hashes the
 * password on the device and sends only the first 5 hex characters of the SHA-1 (the same
 * k-anonymity range lookup the server runs on submit). 503 when the list cannot be reached:
 * the card then says it could not check, and the submit check fails open as before.
 */
router.get("/password/range/:prefix", async (req, res) => {
  try {
    const ip = clientIp(req);
    if (guard(res, `pwrange:ip:${ip}`, null, RANGE_OPTS)) return;
    recordFailure(`pwrange:ip:${ip}`, RANGE_OPTS);
    const prefix = adaptive.cleanPrefix(req.params.prefix);
    if (!prefix) return res.status(400).json({ error: CARD_ERR.badInput, code: "BAD_PREFIX" });
    res.set("Cache-Control", "private, max-age=600");
    res.type("text/plain");
    if (String(process.env.PASSWORD_HIBP || "1") === "0") return res.send("");
    const r = await breachRanges.get(prefix);
    if (!r.ok) {
      res.set("Cache-Control", "no-store");
      return res.status(503).json({ error: CARD_ERR.range, code: "RANGE_UNAVAILABLE" });
    }
    return res.send(r.body);
  } catch (err) {
    console.error("[AUTH] password range error:", err?.message || err);
    return res.status(500).json({ error: CARD_ERR.internal });
  }
});

/**
 * POST /auth/username/ideas { candidates: string[] } -> { free: string[] } (in the given
 * order). The card builds the ideas from the email on the device; the server only says which
 * are free and pass the username rules. Shares the live username check's limit.
 */
router.post("/username/ideas", async (req, res) => {
  try {
    res.set("Cache-Control", "no-store");
    const ip = clientIp(req);
    const opts = { windowMs: 60 * 1000, max: 60 };
    if (guard(res, `usercheck:ip:${ip}`, null, opts)) return;
    recordFailure(`usercheck:ip:${ip}`, opts);
    const ideas = adaptive.cleanIdeas(req.body?.candidates).filter((c) => !validateUsername(c) && !isProtectedAccountUsername(c));
    const free = [];
    for (const c of ideas) {
      if (!(await usernameTaken(c))) free.push(c);
    }
    return res.json({ free });
  } catch (err) {
    console.error("[AUTH] username ideas error:", err?.message || err);
    return res.status(500).json({ error: CARD_ERR.internal });
  }
});

router.get("/username/check", async (req, res) => {
  try {
    const ip = clientIp(req);
    const opts = { windowMs: 60 * 1000, max: 60 };
    if (guard(res, `usercheck:ip:${ip}`, `usercheck:ip2:${ip}`, opts)) return;
    recordFailure(`usercheck:ip:${ip}`, opts);
    const candidate = String(req.query?.username || "").trim();
    const formatError = validateUsername(candidate);
    if (formatError) return res.json({ available: false, error: formatError });
    if (await usernameTaken(candidate)) {
      return res.json({ available: false, error: "Username is already taken.", suggestions: await usernameSuggestions(candidate) });
    }
    return res.json({ available: true });
  } catch (err) {
    console.error("[AUTH] username/check error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/** GET /api/auth/username/available?username=foo → { available, error? } (live check while typing). */
router.get("/username/available", requireAuth, async (req, res) => {
  try {
    const ip = clientIp(req);
    const opts = { windowMs: 60 * 1000, max: 120 };
    if (guard(res, `useravail:ip:${ip}`, `useravail:acct:${req.user.id}`, opts)) return;
    recordFailure(`useravail:ip:${ip}`, opts);
    recordFailure(`useravail:acct:${req.user.id}`, opts);
    const candidate = String(req.query?.username || "").trim();
    const formatError = validateUsername(candidate);
    if (formatError) return res.json({ available: false, error: formatError });
    const { data: taken, error } = await supabase
      .from("users")
      .select("id")
      .ilike("username", escapeLike(candidate))
      .neq("id", req.user.id)
      .limit(1);
    if (error) return res.status(500).json({ error: "Internal server error." });
    if (taken && taken.length) return res.json({ available: false, error: "Username is already taken." });
    return res.json({ available: true });
  } catch (err) {
    console.error("[AUTH] username/available error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

/** POST /api/auth/username { username, password } → { user, token } */
router.post("/username", requireAuth, async (req, res) => {
  try {
    const userId = req.user.id;
    const { username, password } = req.body ?? {};

    if (usernameChangeLocked(userId)) {
      return res.status(429).json({ error: "Too many wrong passwords. Try again in 15 minutes." });
    }

    const formatError = validateUsername(username);
    if (formatError) return res.status(400).json({ error: formatError });
    const nextUsername = username.trim();

    const { data: user, error: loadError } = await supabase
      .from("users")
      .select("id, username, password_hash, email, email_confirmed_at")
      .eq("id", userId)
      .maybeSingle();
    if (loadError || !user) return res.status(500).json({ error: "Internal server error." });

    if (isProtectedAccountUsername(user.username)) {
      return res.status(403).json({ error: "This account's username is tied to admin access and can't be changed." });
    }
    if (!user.password_hash) {
      return res.status(400).json({
        error: "Your account has no password yet. Set one with \"Forgot password\" on the sign-in page, then try again.",
        code: "PASSWORD_REQUIRED",
      });
    }
    if (typeof password !== "string" || !(await bcrypt.compare(password, user.password_hash))) {
      noteUsernameChangeFail(userId);
      return res.status(401).json({ error: "Incorrect password.", code: "WRONG_PASSWORD" });
    }
    usernameChangeFails.delete(userId);

    if (nextUsername === user.username) {
      return res.status(400).json({ error: "That's already your username." });
    }

    const caseOnly = nextUsername.toLowerCase() === String(user.username || "").toLowerCase();
    if (!caseOnly) {
      const { data: taken, error: takenError } = await supabase
        .from("users")
        .select("id")
        .ilike("username", escapeLike(nextUsername))
        .neq("id", userId)
        .limit(1);
      if (takenError) return res.status(500).json({ error: "Internal server error." });
      if (taken && taken.length) return res.status(409).json({ error: "Username is already taken." });
    }

    const { data: updated, error: updateError } = await supabase
      .from("users")
      .update({ username: nextUsername, updated_at: new Date().toISOString() })
      .eq("id", userId)
      .select()
      .single();
    if (updateError) {
      if (updateError.code === "23505") return res.status(409).json({ error: "Username is already taken." });
      console.error("[AUTH] username update error:", updateError);
      return res.status(500).json({ error: "Could not change username." });
    }

    const profile = cacheUserProfile(updated);
    const io = req.app.get("io");
    if (io) await broadcastUserProfileUpdate(io, userId).catch(() => {});

    // Fresh token so requests from this device carry the new name right away.
    const token = signToken({ id: userId, username: nextUsername, sid: req.user.sid || null });

    if (user.email && user.email_confirmed_at) {
      const lang = langFrom(req.headers["accept-language"]);
      sendEmail({
        to: user.email,
        subject: bt(lang, "security.usernameChangedSubject"),
        text: bt(lang, "security.usernameChangedBody", { from: user.username, to: nextUsername, support: SUPPORT_EMAIL }),
      }).catch(() => {});
    }

    return res.json({ user: toPublicUser(profile || updated, { relation: "self" }), token, previousUsername: user.username });
  } catch (err) {
    console.error("[AUTH] username change error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

// ─── Session management ─────────────────────────────────────────────

router.post("/logout", requireAuth, async (req, res) => {
  try {
    const sessionId = req.user?.sid;
    // This device stops getting the account's notifications before the session ends:
    // the APNs / VoIP / FCM tokens and web push endpoints the client sends (works
    // before migration 20261206g), then every push row this session registered.
    // A client that never got here is covered by lib/sessions.js on any later revoke.
    try {
      await require("../lib/pushSessionTokens").dropForLogout(req.user.id, sessionId, req.body);
    } catch (pushErr) {
      console.warn("[AUTH] /logout push cleanup failed:", pushErr?.message || pushErr);
    }
    if (sessionId) {
      await removeSession(req.user.id, sessionId, { pushHandled: true });
      revokedSessionIds.add(sessionId);
      disconnectSocketsForSession(req, req.user.id, sessionId);
    }
    return res.json({ message: "Logged out." });
  } catch (err) {
    console.error("[AUTH] /logout error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

// POST /api/auth/account/delete — close the account now, anonymize after the
// grace period (App Store Guideline 5.1.1(v)). Password accounts confirm with
// their password; Google/Apple-only accounts confirm by typing their username.
/**
 * Set date of birth once (accounts created before the age gate, or Google sign-ups).
 * Under 13 is stored too so the client can lock the account; it can't be changed afterwards.
 */
router.post("/birth-date", requireAuth, async (req, res) => {
  try {
    const birthDate = ageGate.parseBirthDate(req.body?.birthDate);
    const age = birthDate ? ageGate.ageFromBirthDate(birthDate) : null;
    if (!birthDate || age == null || age < 0 || age > 120) {
      return res.status(400).json({ error: "Enter a valid date of birth.", code: "birth_date_invalid" });
    }
    const { data: row, error: readErr } = await supabase
      .from("users")
      .select("birth_date")
      .eq("id", req.user.id)
      .maybeSingle();
    if (readErr || !row) return res.status(500).json({ error: "Internal server error." });
    if (row.birth_date) {
      return res.status(409).json({ error: "Your date of birth is already set.", code: "birth_date_locked", birthDate: row.birth_date });
    }
    const { error: updErr } = await supabase
      .from("users")
      .update({ birth_date: birthDate })
      .eq("id", req.user.id)
      .is("birth_date", null);
    if (updErr) return res.status(500).json({ error: "Could not save your date of birth." });
    ageGate.forgetBirthDateCache(req.user.id);
    const group = ageGate.ageGroup(age);
    if (group === "child") {
      let sessionIds = [];
      try {
        const result = await accountDeletion.requestDeletion(req.user.id, { via: "age_gate" });
        sessionIds = result?.sessionIds || [];
        ageGate.noteChildClosure(req.user.id);
      } catch (closeErr) {
        console.error("[AUTH] under-13 birth-date closure failed:", closeErr?.message || closeErr);
      }
      const ids = new Set([...(sessionIds || []), req.user.sid].filter(Boolean));
      ids.forEach((sid) => {
        revokedSessionIds.add(sid);
        disconnectSocketsForSession(req, req.user.id, sid);
      });
      return res.status(403).json({
        error: ageGate.CHILD_ACCOUNT_ERROR,
        code: "under_age",
        birthDate,
        deletionStarted: true,
      });
    }
    return res.json({ birthDate, ageGroup: group });
  } catch (err) {
    console.error("[AUTH] birth-date:", err?.message || err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

router.post("/account/delete", requireAuth, async (req, res) => {
  try {
    const { password, confirmUsername } = req.body ?? {};
    const { data: user, error } = await supabase
      .from("users")
      .select("id, username, password_hash, deleted_at, apple_refresh_token")
      .eq("id", req.user.id)
      .maybeSingle();
    if (error || !user || user.deleted_at) return res.status(404).json({ error: "User not found" });

    if (user.password_hash) {
      if (typeof password !== "string" || !password) {
        return res.status(400).json({ error: "Enter your password to delete your account.", code: "password_required" });
      }
      // A stolen session must not be able to guess the password here without limit.
      const acctKey = `acctdelete:acct:${user.id}`;
      if (guard(res, null, acctKey, { max: 10 })) return;
      const ok = await bcrypt.compare(password, user.password_hash);
      if (!ok) {
        recordFailure(acctKey, { max: 10 });
        return res.status(401).json({ error: "Wrong password.", code: "wrong_password" });
      }
    } else if (String(confirmUsername || "").trim().toLowerCase() !== String(user.username).toLowerCase()) {
      return res.status(400).json({ error: "Type your username to confirm.", code: "confirm_username" });
    }

    // App Review: deleting an account also revokes its Sign in with Apple grant.
    const result = await accountDeletion.closeAccountNow(user);
    const ids = new Set([...(result.sessionIds || []), req.user.sid].filter(Boolean));
    ids.forEach((sid) => {
      revokedSessionIds.add(sid);
      disconnectSocketsForSession(req, user.id, sid);
    });
    return res.json({
      message: "Account closed. It will be permanently deleted after the grace period unless you sign in again.",
      graceDays: accountDeletion.GRACE_DAYS,
      purgeAfter: result.purgeAfter,
    });
  } catch (err) {
    console.error("[AUTH] /account/delete error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

router.get("/sessions", requireAuth, async (req, res) => {
  try {
    const sessions = await listSessions(req.user.id);
    return res.json({
      sessions: sessions.map(({ deviceHash: _deviceHash, ...s }) => ({ ...s, current: s.id === req.user.sid })),
    });
  } catch (err) {
    console.error("[AUTH] /sessions error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

router.post("/sessions/:sessionId/revoke", requireAuth, async (req, res) => {
  try {
    const { sessionId } = req.params;
    if (sessionId === req.user.sid) {
      return res.status(400).json({ error: "Use logout to end your current session." });
    }
    const acctKey = `sessrevoke:acct:${req.user.id}`;
    if (guard(res, null, acctKey, { max: 60 })) return;
    recordFailure(acctKey, { max: 60 });
    // Only this account's own sessions: an unknown id used to land in the global
    // revoked set (unbounded, and able to end a foreign session whose id leaked).
    const current = await listSessions(req.user.id);
    if (!current.some((s) => s && s.id === sessionId)) {
      return res.status(404).json({ error: "Session not found.", sessions: current.map(({ deviceHash: _d, ...s }) => ({ ...s, current: s.id === req.user.sid })) });
    }
    const sessions = await removeSession(req.user.id, sessionId);
    revokedSessionIds.add(sessionId);
    disconnectSocketsForSession(req, req.user.id, sessionId);
    return res.json({ message: "Session ended.", sessions });
  } catch (err) {
    console.error("[AUTH] session revoke error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

router.post("/sessions/revoke-others", requireAuth, async (req, res) => {
  try {
    const { removed, sessions } = await removeOtherSessions(req.user.id, req.user.sid);
    removed.forEach((id) => {
      revokedSessionIds.add(id);
      disconnectSocketsForSession(req, req.user.id, id);
    });
    return res.json({ message: "Other sessions ended.", sessions, revokedCount: removed.length });
  } catch (err) {
    console.error("[AUTH] revoke-others error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

async function rejectIfChildAccount(req, res, user) {
  const age = user?.birth_date ? ageGate.ageFromBirthDate(user.birth_date) : null;
  if (age == null || age >= ageGate.MIN_AGE) return false;
  let sessionIds = [];
  try {
    const result = await accountDeletion.requestDeletion(user.id, { via: "age_gate" });
    sessionIds = result?.sessionIds || [];
    ageGate.noteChildClosure(user.id);
  } catch (err) {
    console.error("[AUTH] under-13 closure failed:", err?.message || err);
  }
  for (const sid of sessionIds) {
    revokedSessionIds.add(sid);
    disconnectSocketsForSession(req, user.id, sid);
  }
  res.status(403).json({
    error: ageGate.CHILD_ACCOUNT_ERROR,
    code: "under_age",
    deletionStarted: true,
  });
  return true;
}

function disconnectSocketsForSession(req, userId, sessionId) {
  try {
    const io = req.app.get("io");
    if (!io) return;
    for (const [, sock] of io.sockets.sockets) {
      if (sock.user?.id === userId && sock.user?.sid === sessionId) {
        sock.emit("session:revoked", { sessionId });
        sock.disconnect(true);
      }
    }
  } catch (err) {
    console.warn("[AUTH] disconnectSocketsForSession failed:", err?.message);
  }
}

const PASSWORD_RESET_COOLDOWN_MS = 60 * 1000;
const SUPPORT_CONTACT = SUPPORT_EMAIL;

async function findUserForPasswordReset(usernameOrEmail) {
  const raw = String(usernameOrEmail || "").trim();
  if (!raw) return null;
  const looksEmail = raw.includes("@");
  if (looksEmail) {
    const email = raw.toLowerCase();
    if (!EMAIL_RE.test(email)) return null;
    const { data } = await supabase
      .from("users")
      .select("id, username, email, email_confirmed_at, password_hash, password_reset_token, password_reset_sent_at, auth_provider, language")
      .ilike("email", escapeLike(email))
      .maybeSingle();
    return data || null;
  }
  // Usernames keep their case ("Ahmet"); sign-in matches them case-insensitively, so
  // the reset lookup does too (an exact match on the lowercased input missed every
  // username with a capital letter, and the generic answer hid it).
  const { data } = await supabase
    .from("users")
    .select("id, username, email, email_confirmed_at, password_hash, password_reset_token, password_reset_sent_at, auth_provider")
    .ilike("username", escapeLike(raw))
    .limit(1);
  return (Array.isArray(data) ? data[0] : data) || null;
}

async function sendPasswordResetCode(user, req) {
  // Locked after five wrong codes: a new code would be refused too, so none is sent.
  if (user?.id && (await codeLockMinutes(user.id, "password_reset").catch(() => 0))) {
    return { status: "locked", body: await codeLockedBody(user.id, "password_reset") };
  }
  if (!user?.email) {
    return {
      status: "no_email",
      supportEmail: SUPPORT_CONTACT,
      ...apiText("message", "This account has no email on file. Contact {support} to recover access.", { support: SUPPORT_CONTACT }),
    };
  }

  if (user.password_reset_sent_at && isCodeFresh(user.password_reset_sent_at)) {
    const sentAt = new Date(user.password_reset_sent_at).getTime();
    if (Date.now() - sentAt < PASSWORD_RESET_COOLDOWN_MS) {
      return {
        status: "cooldown",
        emailHint: maskEmail(user.email),
        message: "A code was just sent. Wait a minute before requesting another.",
      };
    }
  }

  let result;
  try {
    result = await issueAndSendCode({
      userId: user.id,
      email: user.email,
      username: user.username,
      purpose: "password_reset",
      lang: langFrom(req?.headers?.["accept-language"]),
      column: "password_reset_token",
      sentAtColumn: "password_reset_sent_at",
      footer:
        "Use this 6-digit code in Descall to choose a new password. If you did not ask to reset your password, you can ignore this email — your account stays secure.",
    });
  } catch (err) {
    console.error("[AUTH] password reset email failed:", err?.message || err);
    return {
      status: "send_failed",
      message: "Could not send the reset email. Please try again shortly.",
      supportEmail: SUPPORT_CONTACT,
    };
  }

  if (result.skipped) {
    return {
      status: "misconfigured",
      message: "Email delivery is not configured on the server. Contact support.",
      supportEmail: SUPPORT_CONTACT,
    };
  }
  if (!result.sent) {
    return {
      status: "send_failed",
      message: "Could not send the reset email. Please try again shortly.",
      supportEmail: SUPPORT_CONTACT,
    };
  }

  return {
    status: "sent",
    emailHint: maskEmail(user.email),
    message: "We sent a 6-digit code to your email.",
  };
}

async function applyPasswordReset({ user, code, newPassword }) {
  const checked = await checkNewPassword(newPassword);
  if (checked.error) return { ok: false, status: 400, error: checked.error, code: checked.code };

  const cleanCode = String(code || "").trim();
  if (!/^\d{6}$/.test(cleanCode)) {
    return { ok: false, status: 400, error: "Enter the 6-digit code from your email." };
  }

  const verdict = await judgeCode({
    userId: user.id,
    purpose: "password_reset",
    code: cleanCode,
    storedHash: user.password_reset_token,
    sentAtIso: user.password_reset_sent_at,
  });

  if (!verdict.ok) {
    if (verdict.reason === "too_many_attempts") {
      const body = await codeLockedBody(user.id, "password_reset");
      return { ok: false, status: 429, error: body.error, code: verdict.reason, body };
    }
    const map = {
      no_pending_code: "No active reset code. Request a new one.",
      expired: "This code expired. Request a new one.",
      invalid_code: "Incorrect code.",
    };
    return { ok: false, status: 400, error: map[verdict.reason] || "Incorrect code.", code: verdict.reason };
  }

  const password_hash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
  const { error } = await supabase
    .from("users")
    .update({
      password_hash,
      password_reset_token: null,
      password_reset_sent_at: null,
      // Ensure password auth works after reset (Google-linked accounts included)
      auth_provider: user.auth_provider === "google" ? "google" : user.auth_provider || "password",
    })
    .eq("id", user.id);

  if (error) {
    console.error("[AUTH] password reset update failed:", error.message);
    return { ok: false, status: 500, error: "Could not update password." };
  }
  // A password the person chose ends an admin-set temporary one (lib/forcedPasswordChange.js).
  await forcedPasswordChange.clear(user.id);

  return { ok: true };
}

// ─── Password reset (public forgot + authenticated settings) ─────────

const GENERIC_RESET_BODY = { status: "sent", message: GENERIC_RESET_MESSAGE };

router.post("/password/forgot", async (req, res) => {
  try {
    const ip = clientIp(req);
    if (guard(res, `pwreset:ip:${ip}`, null, { max: 20 })) return;
    recordFailure(`pwreset:ip:${ip}`, { max: 20 });
    const usernameOrEmail = String(req.body?.usernameOrEmail || req.body?.email || req.body?.username || "").trim();
    if (!usernameOrEmail) {
      return res.status(400).json({ error: "Enter your username or email." });
    }
    // Every reset email needs the human check (lib/turnstile.js).
    if (await turnstile.rejectUnlessHuman(req, res, { action: "password_reset", ip })) return;

    const user = await findUserForPasswordReset(usernameOrEmail);
    if (user?.email && user.email_confirmed_at) {
      const outcome = await sendPasswordResetCode(user, req);
      if (outcome.status === "send_failed" || outcome.status === "misconfigured") {
        console.error("[AUTH] password/forgot send failed");
      }
    }
    return res.json(GENERIC_RESET_BODY);
  } catch (err) {
    console.error("[AUTH] password/forgot error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

const GENERIC_RESET_FAIL = "Could not reset the password. Check the code and try again.";

router.post("/password/reset", async (req, res) => {
  try {
    const ip = clientIp(req);
    if (guard(res, `pwconfirm:ip:${ip}`, null, { max: 30 })) return;
    // Step-up after three wrong codes from this address (lib/turnstile.js).
    if (turnstile.passwordResetNeedsCheck({ ip }) && (await turnstile.rejectUnlessHuman(req, res, { action: "password_reset", ip }))) return;
    const usernameOrEmail = String(req.body?.usernameOrEmail || req.body?.email || req.body?.username || "").trim();
    const code = req.body?.code;
    const newPassword = req.body?.newPassword || req.body?.password;
    if (!usernameOrEmail) {
      return res.status(400).json({ error: "Enter your username or email." });
    }

    const user = await findUserForPasswordReset(usernameOrEmail);
    if (!user || !user.email_confirmed_at || !user.password_reset_token) {
      recordFailure(`pwconfirm:ip:${ip}`, { max: 30 });
      return res.status(400).json({ error: GENERIC_RESET_FAIL });
    }

    const result = await applyPasswordReset({ user, code, newPassword });
    if (!result.ok) {
      recordFailure(`pwconfirm:ip:${ip}`, { max: 30 });
      if (result.code === "weak_password" || result.code === "pwned") {
        return res.status(result.status).json({ error: result.error, code: result.code });
      }
      return res.status(400).json({ error: GENERIC_RESET_FAIL });
    }
    await dropSessions(req, user.id, null);
    await notifyAccountChange(user, "password", req).catch(() => {});
    return res.json({ message: "Password updated. You can sign in with your new password." });
  } catch (err) {
    console.error("[AUTH] password/reset error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

router.post("/password/request", requireAuth, async (req, res) => {
  try {
    const ip = clientIp(req);
    if (guard(res, `pwreq:ip:${ip}`, `pwreq:acct:${req.user.id}`, { max: 10 })) return;
    recordFailure(`pwreq:ip:${ip}`, { max: 10 });
    recordFailure(`pwreq:acct:${req.user.id}`, { max: 10 });
    const { data: user } = await supabase
      .from("users")
      .select("id, username, email, email_confirmed_at, password_hash, password_reset_token, password_reset_sent_at, auth_provider")
      .eq("id", req.user.id)
      .maybeSingle();

    if (!user) return res.status(404).json({ error: "User not found." });

    if (!user.email || !user.email_confirmed_at) {
      return res.json({
        status: "no_email",
        supportEmail: SUPPORT_CONTACT,
        message: "A password can't be reset without a verified email. Verify your email first.",
      });
    }

    const outcome = await sendPasswordResetCode(user, req);
    if (outcome.status === "locked") return res.status(429).json(outcome.body);
    if (outcome.status === "send_failed" || outcome.status === "misconfigured") {
      return res.status(503).json(outcome);
    }
    return res.json(outcome);
  } catch (err) {
    console.error("[AUTH] password/request error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

router.post("/password/confirm", requireAuth, async (req, res) => {
  try {
    const ip = clientIp(req);
    if (guard(res, `pwconfirm:ip:${ip}`, `pwconfirm:acct:${req.user.id}`, { max: 20 })) return;
    const code = req.body?.code;
    const newPassword = req.body?.newPassword || req.body?.password;
    const currentPassword = req.body?.currentPassword;
    const { data: user } = await supabase
      .from("users")
      .select("id, username, email, email_confirmed_at, password_hash, password_reset_token, password_reset_sent_at, auth_provider")
      .eq("id", req.user.id)
      .maybeSingle();

    if (!user) return res.status(404).json({ error: "User not found." });
    if (!user.email_confirmed_at) {
      return res.status(400).json({
        error: "A password can't be reset without a verified email. Verify your email first.",
      });
    }
    if (user.password_hash) {
      if (typeof currentPassword !== "string" || !currentPassword) {
        return res.status(400).json({ error: PASSWORD_CHANGE_NEEDS_CURRENT });
      }
      const match = await bcrypt.compare(currentPassword, user.password_hash);
      if (!match) {
        recordFailure(`pwconfirm:ip:${ip}`, { max: 20 });
        recordFailure(`pwconfirm:acct:${req.user.id}`, { max: 20 });
        return res.status(401).json({ error: "Incorrect password." });
      }
    }

    const result = await applyPasswordReset({ user, code, newPassword });
    if (!result.ok) {
      recordFailure(`pwconfirm:ip:${ip}`, { max: 20 });
      recordFailure(`pwconfirm:acct:${req.user.id}`, { max: 20 });
      if (result.body) return res.status(result.status).json(result.body);
      return res.status(result.status).json({ error: result.error, code: result.code || null });
    }
    await dropSessions(req, user.id, req.user.sid);
    await notifyAccountChange(user, "password", req).catch(() => {});
    return res.json({ message: "Password updated successfully." });
  } catch (err) {
    console.error("[AUTH] password/confirm error:", err);
    return res.status(500).json({ error: "Internal server error." });
  }
});

// Authenticator app (3.2.0): /2fa/status, /2fa/totp/*, /2fa/recovery/regenerate.
router.use(require("./twoFactor"));
// Ayarlar v4 Hesabım + Güvenlik: /security/* (routes/accountSecurity.js).
router.use(require("./accountSecurity"));
// Ban screen (ticket-scoped) and access-ban appeals (CONTRACT sections 3 and 4).
router.use(require("./authBan"));

module.exports = router;
// Passkey sign-in (routes/passkeys.js) runs the same gates as /login and /2fa/verify-login.
/** Passkey center: end these sessions now (revocation list + live sockets). */
function revokeSessionIds(req, userId, ids) {
  for (const sid of ids || []) {
    revokedSessionIds.add(sid);
    disconnectSocketsForSession(req, userId, sid);
  }
}

/**
 * E-mail code step-up for routes outside this file (routes/dataExport.js, routes/authBan.js):
 * the code of purpose "email_reauth" (POST /email/reauth, or POST /ban/reauth-code for a
 * ban ticket), five wrong codes lock the purpose for the hour.
 */
module.exports.reauthKit = {
  judgeCode,
  codeLockedBody,
  rejectIfCodeLocked,
  issueAndSendCode,
  maskEmail,
  langFrom,
};

module.exports.passkeyKit = {
  revokeSessionIds,
  afterSignIn,
  rejectIfBanned,
  rejectIfChildAccount,
  accessGate,
  secondFactorGate,
  hasSecondFactor,
  authUserPayload,
  resolveEquippedExtra,
  judgeCode,
  codeLockedBody,
  USER_BAN_COLS,
};
