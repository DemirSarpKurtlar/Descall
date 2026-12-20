"use strict";

/**
 * Doğum günü (lib/birthdays), signed in. Before supabase/migrations/20261219h_birthday.sql every
 * GET answers { ready: false } and every write 503 { code: "not_ready" }.
 *
 *   GET  /api/birthdays                 -> feed { ready, day, settings, me, friends: [...] }
 *   GET  /api/birthdays/settings        -> { ready, settings: { visibility, showYear, asked }, date }
 *   PUT  /api/birthdays/settings        -> { visibility?: "friends" | "none", showYear?: boolean }
 *   PUT  /api/birthdays/mute/:userId    -> { muted: boolean } (no morning notice for that friend)
 *   GET  /api/birthdays/mine            -> the birthday person's incoming celebrations today
 *   GET  /api/birthdays/:userId/today   -> the in-DM card (404 unless a friend's visible birthday today)
 *   POST /api/birthdays/:userId/card    -> sends the Kutlama kartı DM (409 already_sent)
 */

const express = require("express");
const { requireAuth } = require("../middleware/auth");
const birthdays = require("../lib/birthdays");
const { edgePublicBase } = require("../lib/edgeConfig");

const router = express.Router();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function attach(req) {
  try {
    require("../lib/reengage/io").setIo(req.app.get("io"));
  } catch {
    /* optional */
  }
}

function base(req) {
  return edgePublicBase() || `${req.protocol}://${req.get("host")}`;
}

function fail(res, e, label) {
  const status = e?.status || 500;
  if (status >= 500 && e?.code !== "not_ready" && e?.code !== "db_busy") console.error(`[birthdays] ${label} failed:`, e?.message || e);
  const code = status >= 500 && !["not_ready", "db_busy"].includes(e?.code) ? "failed" : e?.code || "failed";
  return res.status(status).json({ ok: false, error: code, code });
}

const hits = new Map();
function limited(key, max, now = Date.now()) {
  const list = (hits.get(key) || []).filter((t) => now - t < 60_000);
  list.push(now);
  hits.set(key, list);
  if (hits.size > 20000) hits.delete(hits.keys().next().value);
  return list.length > max;
}

router.get("/", requireAuth, async (req, res) => {
  res.set("Cache-Control", "no-store");
  if (limited(`feed:${req.user.id}`, 60)) return res.status(429).json({ ok: false, code: "rate_limited" });
  try {
    res.json(await birthdays.feed(req.user.id));
  } catch (e) {
    if (e?.code === "not_ready") return res.json({ ready: false });
    fail(res, e, "feed");
  }
});

router.get("/settings", requireAuth, async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    res.json(await birthdays.getSettings(req.user.id));
  } catch (e) {
    if (e?.code === "not_ready") return res.json({ ready: false });
    fail(res, e, "settings");
  }
});

router.put("/settings", requireAuth, async (req, res) => {
  attach(req);
  if (limited(`write:${req.user.id}`, 30)) return res.status(429).json({ ok: false, code: "rate_limited" });
  try {
    res.json({ ok: true, settings: await birthdays.saveSettings(req.user.id, req.body || {}) });
  } catch (e) {
    fail(res, e, "save settings");
  }
});

router.put("/mute/:userId", requireAuth, async (req, res) => {
  if (!UUID.test(String(req.params.userId))) return res.status(404).json({ ok: false, code: "not_found" });
  if (typeof req.body?.muted !== "boolean") return res.status(400).json({ ok: false, code: "bad_muted" });
  if (limited(`write:${req.user.id}`, 30)) return res.status(429).json({ ok: false, code: "rate_limited" });
  try {
    res.json({ ok: true, ...(await birthdays.mute(req.user.id, req.params.userId, req.body.muted)) });
  } catch (e) {
    fail(res, e, "mute");
  }
});

router.get("/mine", requireAuth, async (req, res) => {
  res.set("Cache-Control", "no-store");
  try {
    res.json(await birthdays.mine(req.user.id, { base: base(req) }));
  } catch (e) {
    if (e?.code === "not_ready") return res.json({ ready: false });
    fail(res, e, "mine");
  }
});

router.get("/:userId/today", requireAuth, async (req, res) => {
  res.set("Cache-Control", "no-store");
  if (!UUID.test(String(req.params.userId))) return res.status(404).json({ ok: false, code: "not_found" });
  if (limited(`today:${req.user.id}`, 60)) return res.status(429).json({ ok: false, code: "rate_limited" });
  try {
    res.json(await birthdays.today(req.user.id, req.params.userId, { base: base(req) }));
  } catch (e) {
    fail(res, e, "today");
  }
});

router.post("/:userId/card", requireAuth, async (req, res) => {
  attach(req);
  if (!UUID.test(String(req.params.userId))) return res.status(404).json({ ok: false, code: "not_found" });
  if (limited(`card:${req.user.id}`, 10)) return res.status(429).json({ ok: false, code: "rate_limited" });
  try {
    res.status(201).json({ ok: true, ...(await birthdays.sendCard(req.user.id, req.params.userId)) });
  } catch (e) {
    fail(res, e, "card");
  }
});

function __resetLimitsForTests() {
  hits.clear();
}

router.__resetLimitsForTests = __resetLimitsForTests;
module.exports = router;
