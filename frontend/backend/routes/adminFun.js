"use strict";

/**
 * Eğlence Köşesi (Yönetici Paneli page "fun", same gate as Genel Bakış, Dec 2026). Mounted inside routes/admin.js
 * (requireAdmin + 2FA + step-up on writes + section "overview" through the /overview rule, so
 * every admin can open it like Genel Bakış).
 *   GET /overview/fun          → aggregate numbers only (lib/adminFun/compose.js), shared caches
 *                                 of 60 s / 5 min (lib/adminFun/load.js). Streak pair names only
 *                                 with the "people" section; Render / PC race only for the owner.
 *   PUT /overview/fun/goal { goal } → owner only (403 OWNER_ONLY); system config key
 *                                 funSignupGoal through applySettingsChange (history + audit).
 */

const express = require("express");
const state = require("../runtime/sharedState");
const perms = require("../lib/adminPermissions");
const loader = require("../lib/adminFun/load");
const { compose } = require("../lib/adminFun/compose");
const M = require("../lib/adminFun/model");
const { apiError } = require("../lib/apiError");
const { applySettingsChange } = require("../lib/systemSettingsChange");

const router = express.Router();

async function isOwner(req) {
  const row = await perms.loadRow(req.user.id).catch(() => null);
  return perms.isOwner(req.user, row);
}

function canSee(req, section) {
  return !Array.isArray(req.adminSections) || req.adminSections.includes(section);
}

router.get("/overview/fun", async (req, res) => {
  try {
    const [{ fast, slow }, owner] = await Promise.all([loader.load(), isOwner(req)]);
    res.set("Cache-Control", "no-store");
    res.json(
      compose({
        fast,
        slow,
        goal: state.systemConfig?.funSignupGoal,
        canNames: canSee(req, "people"),
        isOwner: owner,
      })
    );
  } catch (err) {
    console.error("[admin-fun]", err?.message || err);
    res.status(500).json(apiError("Could not load the fun corner."));
  }
});

router.put("/overview/fun/goal", async (req, res) => {
  try {
    if (!(await isOwner(req))) {
      return res.status(403).json(apiError("Only the owner account can change the goal.", null, { code: "OWNER_ONLY" }));
    }
    const raw = Number(req.body?.goal);
    if (!Number.isInteger(raw) || raw < M.MIN_GOAL || raw > M.MAX_GOAL) {
      return res.status(400).json(apiError("The goal must be a whole number between {min} and {max}.", { min: M.MIN_GOAL, max: M.MAX_GOAL }, { code: "INVALID_GOAL" }));
    }
    const before = M.clampGoal(state.systemConfig?.funSignupGoal);
    const result = await applySettingsChange({
      patch: { funSignupGoal: raw },
      actor: req.user,
      reason: null,
      source: "system",
      action: "fun_signup_goal",
      title: "fun_signup_goal",
      meta: { before, after: raw },
      io: req.app?.get?.("io") || null,
    });
    res.json({ ok: true, goal: M.clampGoal(state.systemConfig?.funSignupGoal), persisted: result.persisted });
  } catch (err) {
    console.error("[admin-fun] goal", err?.message || err);
    res.status(500).json(apiError("Could not save the goal."));
  }
});

module.exports = router;
