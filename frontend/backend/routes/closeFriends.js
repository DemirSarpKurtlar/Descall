"use strict";

/**
 * Yakın arkadaşlar listesi (owner pick draft A "Instagram gibi", docs/design/close-friends/),
 * signed in, under /api/close-friends. Every answer is about the caller's own list only:
 *   GET    /                 -> { ready, max, ids, count, friendIds }
 *   GET    /manage           -> { ready, max, list, friends, suggestions } (the list window)
 *   PUT    /                 { ids } the whole list ("Bitti") -> { ok, ids, count }
 *   PUT    /:userId          add one accepted friend (hover card, right click) -> { ok, ids, onList }
 *   DELETE /:userId          remove one -> { ok, ids, onList }
 * Errors: { ok: false, error: <code>, code: <code> }: not_ready (503), bad_id / bad_ids /
 * not_friends (400), too_many (409, limit), rate_limited (429), db_busy (503).
 */

const express = require("express");
const { requireAuth } = require("../middleware/auth");
const closeFriends = require("../lib/closeFriends");
const { createLimiter } = require("../lib/stories/model");

const router = express.Router();

const limits = {
  read: createLimiter({ windowMs: 60_000, max: 120 }),
  write: createLimiter({ windowMs: 60_000, max: 60 }),
};

function limited(name) {
  return (req, res, next) => {
    if (limits[name].hit(String(req.user?.id || req.ip))) {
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
    console.error(`[closeFriends] ${label} failed:`, e?.cause?.message || e?.message || e);
    code = "failed";
  }
  if (code === "db_busy") res.set("Retry-After", "5");
  const body = { ok: false, error: code, code };
  if (e?.limit) body.limit = e.limit;
  return res.status(status).json(body);
}

router.use(requireAuth);
router.use((req, res, next) => {
  res.set("Cache-Control", "no-store");
  next();
});

router.get("/", limited("read"), async (req, res) => {
  try {
    res.json(await closeFriends.status(req.user.id));
  } catch (e) {
    fail(res, e, "status");
  }
});

router.get("/manage", limited("read"), async (req, res) => {
  try {
    res.json(await closeFriends.manage(req.user.id));
  } catch (e) {
    fail(res, e, "manage");
  }
});

router.put("/", express.json({ limit: "16kb" }), limited("write"), async (req, res) => {
  try {
    res.json(await closeFriends.setList(req.user.id, req.body?.ids));
  } catch (e) {
    fail(res, e, "save");
  }
});

router.put("/:userId", limited("write"), async (req, res) => {
  try {
    res.json(await closeFriends.add(req.user.id, String(req.params.userId)));
  } catch (e) {
    fail(res, e, "add");
  }
});

router.delete("/:userId", limited("write"), async (req, res) => {
  try {
    res.json(await closeFriends.remove(req.user.id, String(req.params.userId)));
  } catch (e) {
    fail(res, e, "remove");
  }
});

/** Tests: forget the per-user request counts. */
router.__resetLimitsForTests = () => {
  for (const l of Object.values(limits)) l.clear();
};

module.exports = router;
