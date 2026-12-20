"use strict";

/**
 * Guards for the public descall.com footer form (POST /api/marketing/waitlist), which
 * mails a confirmation link to whatever address it is given. Bots used it to send our
 * mail to strangers ("subscription bombing"), so on top of the Turnstile check:
 *
 *   honeypot     a hidden field no person fills; a filled one is answered ok, nothing
 *                is stored or mailed
 *   per address  at most one confirmation mail per address per 24 hours
 *   global       at most WAITLIST_CONFIRM_PER_HOUR (30) confirmation mails per rolling
 *                hour across all addresses (per process)
 *
 * Over a cap the route stores nothing new and still answers { ok: true }, so the form
 * gives a bot nothing to learn from. Addresses are kept as keyed hashes in memory, never
 * as text, and never logged.
 */

const crypto = require("crypto");

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const HONEYPOT_FIELD = "website";
const MAX_KEYS = 20000;

const lastSentByAddress = new Map(); // hash -> ms
let sentStamps = []; // ms of confirmation mails this hour

function globalPerHour(env = process.env) {
  const n = Number(env.WAITLIST_CONFIRM_PER_HOUR);
  if (!Number.isFinite(n) || n < 0) return 30;
  return Math.min(10000, Math.floor(n));
}

function addressKey(email) {
  const v = String(email || "").trim().toLowerCase();
  return crypto.createHash("sha256").update(`waitlist:${v}`).digest("hex").slice(0, 32);
}

/**
 * Linear address check (no backtracking regex on user input): length cap first, then one
 * "@" with a non-empty local part and a dotted domain, no whitespace.
 */
function isEmailAddress(raw) {
  const v = typeof raw === "string" ? raw : "";
  if (v.length < 3 || v.length > 254) return false;
  for (let i = 0; i < v.length; i += 1) {
    const c = v.charCodeAt(i);
    if (c <= 32 || c === 127) return false;
  }
  const at = v.indexOf("@");
  if (at < 1 || at !== v.lastIndexOf("@")) return false;
  const domain = v.slice(at + 1);
  const dot = domain.lastIndexOf(".");
  return dot > 0 && dot < domain.length - 1 && !domain.startsWith(".");
}

/** True when the hidden honeypot field carries anything. */
function honeypotFilled(body) {
  const v = body && typeof body === "object" ? body[HONEYPOT_FIELD] : undefined;
  if (v == null) return false;
  if (typeof v === "string") return v.trim().length > 0;
  return true;
}

function prune(now) {
  sentStamps = sentStamps.filter((t) => now - t < HOUR_MS);
  if (lastSentByAddress.size > MAX_KEYS) {
    for (const [k, t] of lastSentByAddress) if (now - t >= DAY_MS) lastSentByAddress.delete(k);
  }
}

/**
 * Take one confirmation mail for this address. Resolves { ok: true } and records it, or
 * { ok: false, reason: "address" | "global" } without recording anything.
 */
function claimConfirmSend(email, now = Date.now(), env = process.env) {
  prune(now);
  const key = addressKey(email);
  const prev = lastSentByAddress.get(key);
  if (prev != null && now - prev < DAY_MS) return { ok: false, reason: "address" };
  if (sentStamps.length >= globalPerHour(env)) return { ok: false, reason: "global" };
  lastSentByAddress.set(key, now);
  sentStamps.push(now);
  return { ok: true };
}

/**
 * Give the global slot of a claim back when no mail went out after all (already
 * confirmed, asked within a day, store down). The address stays held for the day.
 */
function releaseGlobalSlot(at) {
  const i = sentStamps.lastIndexOf(at);
  if (i >= 0) sentStamps.splice(i, 1);
}

/** "ada.lovelace@example.com" -> "a***@example.com" (logs only). */
function maskEmail(email) {
  const v = String(email || "").trim().toLowerCase();
  const at = v.lastIndexOf("@");
  if (at < 1) return "***";
  return `${v.slice(0, 1)}***@${v.slice(at + 1)}`;
}

function __resetForTests() {
  lastSentByAddress.clear();
  sentStamps = [];
}

module.exports = {
  DAY_MS,
  HOUR_MS,
  HONEYPOT_FIELD,
  globalPerHour,
  honeypotFilled,
  isEmailAddress,
  claimConfirmSend,
  releaseGlobalSlot,
  maskEmail,
  __resetForTests,
};
