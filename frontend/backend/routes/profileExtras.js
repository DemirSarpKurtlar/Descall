"use strict";

/**
 * Settings v4 "Profil" (draft A), the owner's own profile extras. Mounted at /api/me/profile.
 *
 *   GET  /                 → { ready, visibility, links, customStatusExpiresAt, profileUrl }
 *   PUT  /                 { visibility?, links?, customStatusExpiresAt? } → same shape
 *                          400 { error: <code> } bad input, 503 { error: "not_ready" } before the migration
 *   GET  /views            → { ready, days[7], total, fromFriends, previous, change } (counts only)
 *   POST /links/verify     { url } → { verified, reason?, links } (rel="me" back to descall.com/r/<you>)
 *
 * Changing links or visibility re-broadcasts the profile (user:profile:updated) so open
 * profile cards follow at once; a new status timer is swept by lib/statusExpiry.js.
 */

const express = require("express");
const { requireAuth } = require("../middleware/auth");
const { recordFailure, rejectIfLimited } = require("../lib/rateLimit");
const extras = require("../lib/profileExtras");
const privacy = require("../lib/profilePrivacy");
const views = require("../lib/profileViews");
const verify = require("../lib/profileLinkVerify");

const MIN = 60 * 1000;

function shape(entry, username) {
  const e = entry || {};
  return {
    ready: privacy.isReady(),
    visibility: extras.normalizeVisibility(e.visibility),
    links: extras.publicLinks(e.links || []),
    customStatusExpiresAt: e.expiresAt || null,
    profileUrl: verify.profileUrl(username),
  };
}

async function broadcast(req) {
  try {
    const io = req.app.get("io");
    if (!io) return;
    const { broadcastUserProfileUpdate } = require("../lib/userProfile");
    await broadcastUserProfileUpdate(io, req.user.id);
  } catch (err) {
    console.warn("[profile-extras] broadcast failed:", err?.message || err);
  }
}

/** Express router; `deps` lets tests inject the page fetcher for rel="me" checks. */
function createProfileExtrasRouter({ fetchPage = null } = {}) {
  const router = express.Router();

  router.get("/", requireAuth, async (req, res) => {
    if (rejectIfLimited(res, [recordFailure(`p4:get:${req.user.id}`, { windowMs: MIN, max: 60 })])) return;
    const entry = await privacy.get(req.user.id, { force: true });
    return res.json(shape(entry, req.user.username));
  });

  router.put("/", requireAuth, async (req, res) => {
    if (rejectIfLimited(res, [recordFailure(`p4:put:${req.user.id}`, { windowMs: MIN, max: 20 })])) return;
    const body = req.body && typeof req.body === "object" ? req.body : {};
    const patch = {};
    const current = await privacy.get(req.user.id, { force: true });
    if ("visibility" in body) {
      const v = extras.parseVisibilityInput(body.visibility);
      if (!v.ok) return res.status(400).json({ error: v.error });
      patch.visibility = v.value;
    }
    if ("links" in body) {
      const l = extras.parseLinksInput(body.links, current?.links || []);
      if (!l.ok) return res.status(400).json({ error: l.error });
      patch.links = l.value;
    }
    if ("customStatusExpiresAt" in body) {
      const x = extras.parseStatusExpiry(body.customStatusExpiresAt);
      if (!x.ok) return res.status(400).json({ error: x.error });
      patch.expiresAt = x.value;
    }
    if (!Object.keys(patch).length) return res.json(shape(current, req.user.username));
    const out = await privacy.save(req.user.id, patch);
    if (!out.ok) return res.status(out.error === "not_ready" ? 503 : 500).json({ error: out.error });
    await broadcast(req);
    return res.json(shape(out.entry, req.user.username));
  });

  router.get("/views", requireAuth, async (req, res) => {
    if (rejectIfLimited(res, [recordFailure(`p4:views:${req.user.id}`, { windowMs: MIN, max: 30 })])) return;
    const out = await views.summary(req.user.id);
    if (out.error) return res.status(500).json({ ready: true, error: out.error });
    res.set("Cache-Control", "private, no-store");
    return res.json(out);
  });

  router.post("/links/verify", requireAuth, async (req, res) => {
    // Every check fetches a page: 10 per 10 minutes per account.
    if (rejectIfLimited(res, [recordFailure(`p4:verify:${req.user.id}`, { windowMs: 10 * MIN, max: 10 })])) return;
    const parsed = extras.parseLink(req.body?.url);
    if (!parsed.ok) return res.status(400).json({ error: parsed.error });
    const entry = await privacy.get(req.user.id, { force: true });
    if (!entry || !(entry.links || []).some((l) => l.url === parsed.url)) return res.status(404).json({ error: "link_not_found" });
    if (!privacy.isReady()) return res.status(503).json({ error: "not_ready" });
    const result = await verify.verifyLink(parsed.url, req.user.username, { fetchPage });
    if (!result.verified) {
      // A link that no longer points back loses its mark.
      const stale = entry.links.find((l) => l.url === parsed.url && l.verifiedAt);
      let next = entry;
      if (stale) {
        const saved = await privacy.save(req.user.id, { links: entry.links.map((l) => (l.url === parsed.url ? { url: l.url } : l)) });
        if (saved.ok) {
          next = saved.entry;
          await broadcast(req);
        }
      }
      return res.json({ verified: false, reason: result.reason, ...shape(next, req.user.username) });
    }
    const saved = await privacy.markLinkVerified(req.user.id, parsed.url);
    if (!saved.ok) return res.status(saved.error === "not_ready" ? 503 : 500).json({ error: saved.error });
    await broadcast(req);
    return res.json({ verified: true, ...shape(saved.entry, req.user.username) });
  });

  return router;
}

const router = createProfileExtrasRouter();
router.createProfileExtrasRouter = createProfileExtrasRouter;
module.exports = router;
