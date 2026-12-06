"use strict";

/**
 * DescallSetup manifest, mounted at /api/desktop/setup (public, no auth: the installer has
 * no session). GET /:platform/manifest.json and /:platform/manifest.json.minisig, see
 * lib/desktopSetupManifest.js.
 */

const express = require("express");
const { createSetupFeed, answerSetup } = require("../lib/desktopSetupManifest");

function createRouter({ feed = createSetupFeed() } = {}) {
  const router = express.Router();
  router.get("/:platform/:file", async (req, res) => {
    const out = await answerSetup(feed, req.params).catch(() => ({ status: 503 }));
    if (out.status === 200) {
      // Short: the manifest and its signature move together when a release is promoted.
      res.set("Cache-Control", "public, max-age=60");
      res.set("Content-Type", out.type);
      return res.status(200).send(out.body);
    }
    res.set("Cache-Control", "no-store");
    return res.status(out.status).end();
  });
  return router;
}

module.exports = createRouter();
module.exports.createRouter = createRouter;
