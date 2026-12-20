"use strict";

/**
 * descall.com footer form "Product updates" (src/site/components/EmailCapture.jsx):
 *   POST /api/marketing/waitlist  store a double opt-in and mail the confirmation link
 *   GET  /api/marketing/confirm   the link in that mail
 *
 * Bots used the form to make our sender mail strangers (Dec 2026). Order of checks:
 * per-IP limit -> honeypot (ok, nothing stored) -> address -> Turnstile (action
 * "waitlist", no token = refused, lib/turnstile.js gateStrict) -> one confirmation per
 * address per day and a global hourly cap (lib/waitlistGuard.js, over a cap = ok, nothing
 * stored) -> store + mail. The owner is told only when an address CONFIRMS
 * (WAITLIST_NOTIFY_TO), never on a submit. Full addresses are never logged.
 */

const express = require("express");
const marketingOptIn = require("../lib/marketingOptIn");
const turnstile = require("../lib/turnstile");
const guard = require("../lib/waitlistGuard");
const { claimWaitlistNotify } = require("../lib/waitlistNotify");
const { recordFailure, rejectIfLimited } = require("../lib/rateLimit");
const { clientIp } = require("../lib/sessions");
const { apiError } = require("../lib/apiError");

const CONSENT_TEXT = "Get occasional release notes — no spam, unsubscribe anytime.";
const HUMAN_CHECK_MESSAGE = "Complete the security check to continue.";

const router = express.Router();

function humanCheckRefusal(outcome) {
  const code = outcome === "missing" ? "turnstile_required" : "turnstile_failed";
  // errorKey is the phrase the form shows (site catalogs, 7 locales).
  return { ...apiError(HUMAN_CHECK_MESSAGE, null, { code, turnstile: { action: "waitlist", retry: true } }), errorKey: HUMAN_CHECK_MESSAGE };
}

function notifyOwnerOfConfirm({ email, source }) {
  if (!email || !claimWaitlistNotify(email)) return;
  setImmediate(() => {
    try {
      const { sendEmail } = require("../lib/mailer");
      Promise.resolve(
        sendEmail({
          to: process.env.WAITLIST_NOTIFY_TO || "contact@descall.com",
          subject: `Descall waitlist confirmed: ${email}`,
          text: `An address confirmed product updates\nEmail: ${email}\nSource: ${source || "unknown"}\n`,
        })
      ).catch(() => {});
    } catch {
      /* mailer optional */
    }
  });
}

router.post("/waitlist", async (req, res) => {
  try {
    const ip = clientIp(req);
    if (rejectIfLimited(res, [recordFailure(`waitlist:${ip}`, { windowMs: 60 * 60 * 1000, max: 8 })])) return;
    const body = req.body && typeof req.body === "object" ? req.body : {};
    if (guard.honeypotFilled(body)) {
      console.info("[marketing] waitlist honeypot filled; ignored");
      return res.json({ ok: true });
    }
    const rawEmail = typeof body.email === "string" ? body.email.slice(0, 320) : "";
    const email = rawEmail.trim().toLowerCase();
    if (!guard.isEmailAddress(email)) {
      return res.status(400).json(apiError("Invalid email"));
    }
    const check = await turnstile.gateStrict(req, { action: "waitlist", ip });
    if (!check.ok) return res.status(400).json(humanCheckRefusal(check.outcome));

    const claimedAt = Date.now();
    const claim = guard.claimConfirmSend(email, claimedAt);
    if (!claim.ok) {
      console.info(claim.reason === "global" ? "[marketing] waitlist confirmation capped (global)" : "[marketing] waitlist confirmation capped (address)");
      return res.json({ ok: true });
    }
    const result = await marketingOptIn.subscribe({
      email,
      source: String(body.source || "unknown").slice(0, 64),
      path: String(body.path || "").slice(0, 128),
      locale: String(body.locale || "en").slice(0, 16),
      consentText: CONSENT_TEXT,
    });
    // The global budget counts mails actually sent.
    if (!result?.sent) guard.releaseGlobalSlot(claimedAt);
    return res.json({ ok: true });
  } catch (e) {
    if (e?.status === 400) return res.status(400).json(apiError("Invalid email"));
    console.error("[marketing] waitlist failed:", e?.message || e);
    return res.status(500).json(apiError("Could not save that request."));
  }
});

router.get("/confirm", async (req, res) => {
  const result = await marketingOptIn.confirmByToken(req.query?.token);
  const copy = marketingOptIn.copyFor(result.locale);
  const page = result.ok ? copy.pageConfirm : copy.pageGone;
  if (result.ok) notifyOwnerOfConfirm(result);
  res.status(result.ok ? 200 : 404).type("html").send(marketingOptIn.pageHtml("Descall", page, copy.lang));
});

module.exports = router;
module.exports.HUMAN_CHECK_MESSAGE = HUMAN_CHECK_MESSAGE;
