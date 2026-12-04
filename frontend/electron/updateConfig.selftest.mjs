import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  UPDATER_CACHE_DIR_NAME,
  buildFallbackUpdateConfig,
  ensureUpdateConfig,
  guardDownloadPromise,
} from "./updateConfig.cjs";

const electronDir = path.dirname(fileURLToPath(import.meta.url));
const FEED = "https://github.com/DemirSarpKurtlar/Descall/releases/latest/download/";

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "descall-update-config-"));
}

function parseFlatYaml(text) {
  const out = {};
  for (const line of text.split("\n")) {
    const m = /^([A-Za-z]+):\s*(.*)$/.exec(line);
    if (!m) continue;
    out[m[1]] = m[2].startsWith('"') ? JSON.parse(m[2]) : m[2];
  }
  return out;
}

test("installed app-update.yml is used as is", () => {
  const res = tmpDir();
  const user = tmpDir();
  fs.writeFileSync(path.join(res, "app-update.yml"), "provider: github\n");
  const out = ensureUpdateConfig({ resourcesPath: res, userDataPath: user, feedUrl: FEED, fs });
  assert.deepEqual(out, { path: path.join(res, "app-update.yml"), fallback: false });
  assert.equal(fs.existsSync(path.join(user, "app-update.yml")), false, "nothing written");
});

test("missing app-update.yml: the same keys electron-builder writes go to userData", () => {
  const res = tmpDir();
  const user = path.join(tmpDir(), "Descall");
  const out = ensureUpdateConfig({ resourcesPath: res, userDataPath: user, feedUrl: FEED, fs });
  assert.equal(out.fallback, true);
  assert.equal(out.path, path.join(user, "app-update.yml"));
  const cfg = parseFlatYaml(fs.readFileSync(out.path, "utf8"));
  assert.equal(cfg.provider, "generic");
  assert.equal(cfg.url, FEED);
  assert.equal(cfg.channel, "latest");
  // AppUpdater.getOrCreateDownloadHelper reads this key: it is the ENOENT in the reports.
  assert.equal(cfg.updaterCacheDirName, UPDATER_CACHE_DIR_NAME);
  assert.equal(UPDATER_CACHE_DIR_NAME, "descall-updater");
  // Second start: same content, no rewrite needed, same answer.
  const mtime = fs.statSync(out.path).mtimeMs;
  const again = ensureUpdateConfig({ resourcesPath: res, userDataPath: user, feedUrl: FEED, fs });
  assert.deepEqual(again, out);
  assert.equal(fs.statSync(out.path).mtimeMs, mtime);
});

test("a write failure answers null instead of throwing", () => {
  const failing = {
    existsSync: () => false,
    readFileSync: () => { throw new Error("ENOENT"); },
    mkdirSync: () => { throw new Error("EACCES"); },
    writeFileSync: () => { throw new Error("EACCES"); },
  };
  const out = ensureUpdateConfig({ resourcesPath: "C:\\Program Files\\Descall\\resources", userDataPath: "C:\\x", feedUrl: FEED, fs: failing });
  assert.equal(out.path, null);
  assert.equal(out.fallback, true);
  assert.match(out.error, /EACCES/);
  assert.equal(ensureUpdateConfig({ resourcesPath: "", userDataPath: "", feedUrl: FEED, fs: failing }).path, null);
});

test("the feed URL is quoted (no YAML injection through the URL)", () => {
  const text = buildFallbackUpdateConfig('https://x/\nprovider: evil "q"');
  const cfg = parseFlatYaml(text);
  assert.equal(cfg.provider, "generic");
  assert.equal(cfg.url, 'https://x/\nprovider: evil "q"');
});

test("a rejected auto-download promise is never an unhandled rejection", async () => {
  const seen = [];
  const onUnhandled = (reason) => seen.push(reason);
  process.on("unhandledRejection", onUnhandled);
  try {
    const errors = [];
    const err = Object.assign(new Error("ENOENT: no such file or directory, open 'app-update.yml'"), { code: "ENOENT" });
    const result = { updateInfo: { version: "9.9.9" }, downloadPromise: Promise.reject(err) };
    assert.equal(guardDownloadPromise(result, (e) => errors.push(e)), result);
    assert.equal(guardDownloadPromise(null), null);
    assert.deepEqual(guardDownloadPromise({ downloadPromise: null }), { downloadPromise: null });
    // A throwing logger does not turn into a new unhandled rejection either.
    guardDownloadPromise({ downloadPromise: Promise.reject(new Error("x")) }, () => { throw new Error("log"); });
    await new Promise((r) => setTimeout(r, 30));
    assert.deepEqual(errors, [err]);
    assert.deepEqual(seen, []);
  } finally {
    process.off("unhandledRejection", onUnhandled);
  }
});

test("main.cjs wires both fixes", () => {
  const main = fs.readFileSync(path.join(electronDir, "main.cjs"), "utf8");
  assert.match(main, /require\('\.\/updateConfig\.cjs'\)/);
  assert.match(main, /autoUpdater\.updateConfigPath = cfg\.path/);
  const check = main.slice(main.indexOf("function checkForAppUpdates("));
  const body = check.slice(0, check.indexOf("\nfunction "));
  assert.match(body, /guardDownloadPromise\(result,/);
  // Exactly one checkForUpdates call site, and it is the guarded one.
  assert.equal(main.split("autoUpdater.checkForUpdates(").length - 1, 1);
  assert.ok(body.includes("autoUpdater.checkForUpdates("));
});
