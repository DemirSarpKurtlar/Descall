"use strict";

/**
 * KVKK veri dışa aktarma, account owner side (3.6.0), mounted at /api/me and /me.
 *   POST /data-export { password?, code?, emailCode? } → the JSON file (attachment)
 * Identity is confirmed again before anything is built: the password when the
 * account has one, otherwise the authenticator code when it uses one, otherwise
 * the e-mail code from POST /api/auth/email/reauth (security audit 29 Nov 2026: a
 * Google / Apple account without the authenticator app exported with the session
 * alone). No password, no authenticator and no verified e-mail: 403
 * reauth_unavailable. At most 3 exports per account per day. Built by lib/dataExport.js.
 */

const express = require("express");
const bcrypt = require("bcryptjs");
const supabase = require("../db/supabase");
const { requireAuth } = require("../middleware/auth");
const { recordFailure, peek, rejectIfLimited } = require("../lib/rateLimit");
const twoFactor = require("../lib/twoFactorService");
const { buildExport } = require("../lib/dataExport");
const { requestLang } = require("../lib/i18n");
const { apiError } = require("../lib/apiError");

const router = express.Router();
const DAY = 24 * 60 * 60 * 1000;
const EXPORTS = { windowMs: DAY, max: 3 };
const WRONG = { windowMs: 15 * 60 * 1000, max: 8 };

router.post("/data-export", requireAuth, async (req, res) => {
  const id = req.user.id;
  if (rejectIfLimited(res, [peek(`export:${id}`, EXPORTS), peek(`export:wrong:${id}`, WRONG)])) return;
  try {
    const { data: user } = await supabase
      .from("users")
      .select("id, password_hash, email, email_confirmed_at, reauthentication_token, reauthentication_sent_at")
      .eq("id", id)
      .maybeSingle();
    if (!user) return res.status(404).json({ error: "User not found." });
    if (user.password_hash) {
      const ok = typeof req.body?.password === "string" && (await bcrypt.compare(req.body.password, user.password_hash));
      if (!ok) {
        recordFailure(`export:wrong:${id}`, WRONG);
        return res.status(401).json({ error: "Wrong password.", code: "bad_password" });
      }
    } else {
      const row = await twoFactor.loadTotp(id).catch(() => null);
      if (row?.totp_enabled_at) {
        const v = await twoFactor.verifySecondFactor(id, req.body?.code, { allowRecovery: false, row });
        if (!v.ok) {
          recordFailure(`export:wrong:${id}`, WRONG);
          return res.status(401).json({ error: "Wrong code.", code: "bad_code" });
        }
      } else if (user.email && user.email_confirmed_at) {
        const code = String(req.body?.emailCode || "").trim();
        if (!code) {
          return res.status(428).json(apiError("Enter the code we sent to your email.", null, { code: "reauth_required", method: "email" }));
        }
        const kit = require("./auth").reauthKit;
        const verdict = await kit.judgeCode({
          userId: id,
          purpose: "email_reauth",
          code,
          storedHash: user.reauthentication_token,
          sentAtIso: user.reauthentication_sent_at,
        });
        if (!verdict.ok) {
          recordFailure(`export:wrong:${id}`, WRONG);
          if (verdict.reason === "too_many_attempts") return res.status(429).json(await kit.codeLockedBody(id, "email_reauth"));
          return res.status(401).json(apiError("Incorrect code.", null, { code: "bad_code" }));
        }
        // Single use.
        await supabase.from("users").update({ reauthentication_token: null, reauthentication_sent_at: null }).eq("id", id);
      } else {
        return res.status(403).json(apiError("Set a password or verify your email first, then download your data.", null, { code: "reauth_unavailable" }));
      }
    }
    recordFailure(`export:${id}`, EXPORTS);
    const { filename, data } = await buildExport(id, { requestedBy: "self", lang: requestLang(req, "tr") });
    // KVKK talepleri log (fire-and-forget).
    require("../lib/privacyRequests").noteExport({ userId: id, by: "self", username: req.user.username || null });
    res.set("Cache-Control", "no-store");
    res.set("Content-Disposition", `attachment; filename="${filename}"`);
    return res.json(data);
  } catch (err) {
    console.error("[data-export]", err?.message || err);
    return res.status(err?.status || 500).json({ error: err?.status === 404 ? err.message : "Your data could not be prepared. Try again in a bit." });
  }
});

module.exports = router;
