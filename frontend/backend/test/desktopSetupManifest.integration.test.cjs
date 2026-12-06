"use strict";
// DescallSetup manifest (/api/desktop/setup/win-x64/manifest.json + .minisig): the default URL
// compiled into descall-setup layout.rs answered 404 before this route existed.
const assert = require("assert");
const fs = require("fs");
const http = require("http");
const path = require("path");
const express = require("express");
const { createSetupFeed, answerSetup, validSetupManifest, validMinisig } = require("../lib/desktopSetupManifest");
const { createRouter } = require("../routes/desktopSetupManifest");

const H = "a".repeat(64);
function manifestText(version, base = `https://github.com/DemirSarpKurtlar/Descall/releases/download/desktop-v${version}/`) {
  return JSON.stringify({
    product: "Descall",
    version,
    arch: "x64",
    minWindowsBuild: 19041,
    payload: { file: `Descall-${version}-x64.zip`, sha256: H, size: 10, partSize: 10, parts: [H] },
    mirrors: [{ base: "https://cdn.example/desktop/", label: { en: "CDN" } }, { base, label: { en: "GitHub" } }],
    notes: [{ en: "n" }],
  }, null, 1);
}
const SIG = "untrusted comment: signature from descall release key\nRUTX\ntrusted comment: timestamp:0\tfile:manifest.json\nIU7o\n";

function fakeFetch(files) {
  const calls = [];
  const fn = async (url) => {
    calls.push(url);
    const name = url.split("/").pop();
    const step = typeof files === "function" ? files(name) : files[name];
    if (step instanceof Error) throw step;
    if (!step) return { ok: false, status: 404, text: async () => "Not Found" };
    return { ok: true, status: 200, text: async () => step };
  };
  fn.calls = calls;
  return fn;
}
const quiet = { warn() {} };

async function request(app, p) {
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const { port } = server.address();
  try {
    const res = await fetch(`http://127.0.0.1:${port}${p}`);
    return { status: res.status, text: await res.text(), type: res.headers.get("content-type"), cache: res.headers.get("cache-control") };
  } finally {
    await new Promise((r) => server.close(r));
  }
}

(async () => {
  // shape: product, semver, sha256 parts, a GitHub mirror on desktop-v<version>
  assert.ok(validSetupManifest(manifestText("4.2.0")));
  assert.strictEqual(validSetupManifest(manifestText("4.2.0", "https://github.com/x/y/releases/download/desktop-v4.1.0/")), null, "mirror on another release");
  assert.strictEqual(validSetupManifest(manifestText("4.2.0", "https://github.com/x/y/releases/download/v4.2.0/")), null, "Electron tag");
  assert.strictEqual(validSetupManifest("<html>"), null);
  assert.strictEqual(validSetupManifest(JSON.stringify({ product: "Descall", version: "4.2.0" })), null);
  // the setup's own test fixture (CDN mirror only, no release tag) is not a published release
  const fixture = fs.readFileSync(path.join(__dirname, "..", "..", "..", "desktop", "crates", "descall-setup", "tests", "fixtures", "manifest.json"), "utf8");
  assert.strictEqual(validSetupManifest(fixture), null);
  assert.ok(validMinisig(fs.readFileSync(path.join(__dirname, "..", "..", "..", "desktop", "crates", "descall-setup", "tests", "fixtures", "manifest.json.minisig"), "utf8")));
  assert.ok(!validMinisig("garbage"));

  // bytes are served unchanged (the setup verifies the signature over them), as one pair
  let t = 0;
  const now = () => t;
  const man = manifestText("4.2.0");
  let f = fakeFetch({ "manifest.json": man, "manifest.json.minisig": SIG });
  let feed = createSetupFeed({ fetchImpl: f, now, log: quiet });
  let out = await answerSetup(feed, { platform: "win-x64", file: "manifest.json" });
  assert.strictEqual(out.status, 200);
  assert.strictEqual(out.body, man);
  out = await answerSetup(feed, { platform: "win-x64", file: "manifest.json.minisig" });
  assert.strictEqual(out.body, SIG);
  assert.strictEqual(f.calls.length, 2, "one fetch of both files, cached together");
  assert.ok(f.calls.every((u) => u.includes("/releases/download/desktop-latest/")));
  assert.strictEqual((await answerSetup(feed, { platform: "mac-arm64", file: "manifest.json" })).status, 404);
  assert.strictEqual((await answerSetup(feed, { platform: "win-x64", file: "latest.json" })).status, 404);

  // a missing signature never serves a lone manifest
  feed = createSetupFeed({ fetchImpl: fakeFetch({ "manifest.json": man }), now, log: quiet });
  assert.strictEqual((await answerSetup(feed, { platform: "win-x64", file: "manifest.json" })).status, 503);

  // GitHub down after a good pair: the last pair stays (both halves) for a day
  let down = false;
  f = fakeFetch((name) => (down ? new Error("ETIMEDOUT") : name === "manifest.json" ? man : SIG));
  feed = createSetupFeed({ fetchImpl: f, now, log: quiet });
  t = 0;
  assert.strictEqual((await answerSetup(feed, { platform: "win-x64", file: "manifest.json" })).status, 200);
  down = true;
  t = 6 * 60 * 1000;
  assert.strictEqual((await answerSetup(feed, { platform: "win-x64", file: "manifest.json.minisig" })).body, SIG);
  t = 25 * 60 * 60 * 1000;
  assert.strictEqual((await answerSetup(feed, { platform: "win-x64", file: "manifest.json" })).status, 503);

  // HTTP: the exact URLs descall-setup builds (manifest_url() and "<url>.minisig")
  const app = express();
  app.use("/api/desktop/setup", createRouter({ feed: createSetupFeed({ fetchImpl: fakeFetch({ "manifest.json": man, "manifest.json.minisig": SIG }), now, log: quiet }) }));
  let r = await request(app, "/api/desktop/setup/win-x64/manifest.json");
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.text, man);
  assert.ok(r.type.startsWith("application/json"));
  r = await request(app, "/api/desktop/setup/win-x64/manifest.json.minisig");
  assert.strictEqual(r.status, 200);
  assert.strictEqual(r.text, SIG);
  const broken = express();
  broken.use("/api/desktop/setup", createRouter({ feed: createSetupFeed({ fetchImpl: fakeFetch({}), now, log: quiet }) }));
  r = await request(broken, "/api/desktop/setup/win-x64/manifest.json");
  assert.strictEqual(r.status, 503);
  assert.strictEqual(r.cache, "no-store");

  // server.js mounts it where layout.rs points; Electron's routes are untouched
  const server = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
  assert.ok(server.includes('app.use("/api/desktop/setup", require("./routes/desktopSetupManifest"))'));
  const layout = fs.readFileSync(path.join(__dirname, "..", "..", "..", "desktop", "crates", "descall-setup", "src", "layout.rs"), "utf8");
  assert.ok(layout.includes("https://api.descall.com/api/desktop/setup/win-x64/manifest.json"));

  console.log("desktopSetupManifest.integration: ok");
})().catch((e) => { console.error(e); process.exit(1); });
