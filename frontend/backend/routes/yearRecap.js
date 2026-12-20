"use strict";

/**
 * Descall Yılın (draft A "Gece Işıkları", docs/design/descall-year/), signed in, under /api/year:
 *   GET  /                 -> { ready, available, recap: null } or the owner view (lib/yearRecap/model.js ownerView)
 *   POST /seen             the player was opened (ring + notice card stop asking)
 *   POST /dismiss          the entry banner was closed
 *   POST /shared           the card was shared (a friend may now see their own line, GET /about)
 *   GET  /about/:userId    the one line about the caller in a friend's shared recap, else 404
 *   GET  /prefs, PUT /prefs { hideMe }  "Arkadaşlarımın Yılın'ında görünme"
 *
 * Errors: { ok: false, error, code }: not_ready / db_busy (503), not_found (404), not_available
 * (404, outside 15 Dec - 31 Jan), bad_request (400), rate_limited (429).
 * Never returns message text: summaries are numbers, times, ids and emoji.
 */

const express = require("express");
const { requireAuth } = require("../middleware/auth");
const year = require("../lib/yearRecap");
const M = require("../lib/yearRecap/model");

const router = express.Router();

const limits = {
  read: M.createLimiter({ windowMs: 60_000, max: 60 }),
  write: M.createLimiter({ windowMs: 60_000, max: 30 }),
  about: M.createLimiter({ windowMs: 60_000, max: 60 }),
};

function limited(name) {
  return (req, res, next) => {
    if (!limits[name].take(String(req.user?.id || req.ip))) {
      res.set("Retry-After", "30");
      return res.status(429).json({ ok: false, error: "rate_limited", code: "rate_limited" });
    }
    return next();
  };
}

function fail(res, e, label) {
  const status = Number(e?.status) || 500;
  let code = e?.code ? String(e.code) : "failed";
  if (status >= 500 && !["not_ready", "db_busy"].includes(code)) {
    console.error(`[yearRecap] ${label} failed:`, e?.cause?.message || e?.message || e);
    code = "failed";
  }
  if (code === "db_busy") res.set("Retry-After", "5");
  return res.status(status).json({ ok: false, error: code, code });
}

router.use(requireAuth);
router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

router.get("/", limited("read"), async (req, res) => {
  try {
    res.json(await year.view(req.user.id));
  } catch (e) {
    fail(res, e, "view");
  }
});

for (const field of ["seen", "dismiss", "shared"]) {
  router.post(`/${field}`, limited("write"), async (req, res) => {
    try {
      res.json(await year.mark(req.user.id, field === "dismiss" ? "dismissed" : field));
    } catch (e) {
      fail(res, e, field);
    }
  });
}

router.get("/about/:userId", limited("about"), async (req, res) => {
  try {
    res.json({ ok: true, ...(await year.about(req.user.id, String(req.params.userId))) });
  } catch (e) {
    fail(res, e, "about");
  }
});

router.get("/prefs", limited("read"), async (req, res) => {
  try {
    res.json(await year.prefs(req.user.id));
  } catch (e) {
    fail(res, e, "prefs");
  }
});

router.put("/prefs", limited("write"), express.json({ limit: "2kb" }), async (req, res) => {
  try {
    res.json(await year.setPrefs(req.user.id, { hideMe: req.body?.hideMe }));
  } catch (e) {
    fail(res, e, "prefs");
  }
});

module.exports = router;
