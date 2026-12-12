// Token broker with fake Electron objects (docs/desktop/token-isolation.md).
// Run from frontend/: node electron/tokenBroker.selftest.mjs
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const require = createRequire(import.meta.url);
const { createTokenBroker, STATE_FILE } = require("./tokenBroker.cjs");
const { RETIRE_GRACE_MS, API_URL_PATTERNS, isTokenHandle } = require("./tokenHandle.cjs");
const { appOrigins } = require("./appTrust.cjs");

// Fake test token, built from parts so secret scanners do not read it as a real one.
const JWT = ["eyJhbGciOiJIUzI1NiJ9", "eyJzdWIiOiJ1LTEiLCJzaWQiOiJzLTEifQ", "c2lnbmF0dXJlLWJ5dGVz"].join(".");
// Fake test token, built from parts so secret scanners do not read it as a real one.
const JWT2 = ["eyJhbGciOiJIUzI1NiJ9", "eyJzdWIiOiJ1LTIiLCJzaWQiOiJzLTIifQ", "b3RoZXItc2lnbmF0dXJl"].join(".");
const APP = appOrigins({ isDev: false });

// Fake async safeStorage: "encrypts" by prefixing, so a plain-text file is detectable.
const safeStorage = {
  isAsyncEncryptionAvailable: async () => true,
  encryptStringAsync: async (s) => Buffer.from(`enc:${s}`, "utf8"),
  decryptStringAsync: async (buf) => {
    const s = Buffer.from(buf).toString("utf8");
    if (!s.startsWith("enc:")) throw new Error("not encrypted");
    return { result: s.slice(4), shouldReEncrypt: false };
  },
};

function fakeSession({ throwOnInstall = false } = {}) {
  const ses = {
    listener: null,
    filter: null,
    webRequest: {
      onBeforeSendHeaders(filter, listener) {
        if (throwOnInstall) throw new Error("no webRequest");
        ses.filter = filter;
        ses.listener = listener;
      },
    },
  };
  return ses;
}

function send(ses, details) {
  return new Promise((resolve) => {
    const r = ses.listener({ initiatorOrigin: "descall://app", requestHeaders: {}, ...details }, resolve);
    assert.equal(r, undefined);
  });
}

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "descall-token-broker-"));
try {
  const mainFile = path.join(tmp, "auth-token.bin");
  const acctFile = path.join(tmp, "acct-token.bin");
  const mainSes = fakeSession();
  const acctSes = fakeSession();
  const brokenSes = fakeSession({ throwOnInstall: true });
  const files = new Map([[mainSes, mainFile], [acctSes, acctFile], [brokenSes, mainFile]]);
  let clock = 1_000_000;
  const make = (version = "4.4.9") =>
    createTokenBroker({ fs, safeStorage, userDataDir: tmp, appVersion: version, appOrigins: APP, fileForSession: (s) => files.get(s) || null, now: () => clock });

  // An existing token written by the old code keeps working: nobody is signed out.
  fs.writeFileSync(mainFile, await safeStorage.encryptStringAsync(JWT));
  const b = make();
  assert.equal(b.handleMode(mainSes), false, "before install: raw");
  assert.equal(await b.get(mainFile, mainSes), JWT, "no hook yet = the token, exactly as before");
  assert.equal(b.install(mainSes), true);
  assert.equal(b.install(mainSes), true, "install is idempotent");
  assert.deepEqual(mainSes.filter, { urls: [...API_URL_PATTERNS] });
  assert.equal(b.install(acctSes), true);
  assert.equal(b.install(brokenSes), false, "a hook that cannot be installed = raw tokens");
  assert.equal(await b.get(mainFile, brokenSes), JWT, "raw on a session without the hook");

  const h = await b.get(mainFile, mainSes);
  assert.ok(isTokenHandle(h), "the page gets a handle");
  assert.equal(await b.get(mainFile, mainSes), h, "stable across reads");
  assert.equal(await b.get(acctFile, acctSes), null, "no token file, no handle");

  // The hook swaps it in for the app, never for anyone else.
  let res = await send(mainSes, { url: "https://des-call.onrender.com/auth/me", requestHeaders: { Authorization: `Bearer ${h}` } });
  assert.equal(res.requestHeaders.Authorization, `Bearer ${JWT}`);
  res = await send(mainSes, { url: "https://des-call.onrender.com/auth/me", initiatorOrigin: "null", requestHeaders: { Authorization: `Bearer ${h}` } });
  assert.equal(res.requestHeaders.Authorization, undefined, "data: page / foreign frame: stripped");
  res = await send(acctSes, { url: "https://des-call.onrender.com/auth/me", requestHeaders: { Authorization: `Bearer ${h}` } });
  assert.equal(res.requestHeaders.Authorization, undefined, "another partition cannot use it");
  res = await send(mainSes, { url: "https://example.com/", requestHeaders: { Authorization: `Bearer ${h}` } });
  assert.deepEqual(res, {}, "not an API origin: untouched");
  res = await send(mainSes, { url: `wss://des-call.onrender.com/socket.io/?EIO=4&transport=websocket&dh=${h}` });
  assert.equal(res.requestHeaders.Authorization, `Bearer ${JWT}`, "socket handshake gets the header");

  // Once a request resolved, the page cannot switch back to raw tokens.
  assert.equal(b.reportUnresolved(mainFile, mainSes), false);
  assert.equal(fs.existsSync(path.join(tmp, STATE_FILE)), false);

  // Sign in again (new JWT): new handle, the earlier one follows the current token.
  assert.equal(await b.set(mainFile, JWT2), true);
  assert.equal(Buffer.from(fs.readFileSync(mainFile)).toString("utf8"), `enc:${JWT2}`, "stored encrypted");
  const h2 = await b.get(mainFile, mainSes);
  assert.ok(isTokenHandle(h2) && h2 !== h);
  res = await send(mainSes, { url: "https://pc.descall.com/api/x", requestHeaders: { Authorization: `Bearer ${h}` } });
  assert.equal(res.requestHeaders.Authorization, `Bearer ${JWT2}`);
  // The page writing its handle back (setToken(getToken())) changes nothing.
  assert.equal(await b.set(mainFile, h2), true);
  assert.equal(Buffer.from(fs.readFileSync(mainFile)).toString("utf8"), `enc:${JWT2}`, "a handle is never stored");

  // Another process (or the old code) replaced the file: picked up on the next read.
  clock += 10;
  fs.writeFileSync(mainFile, await safeStorage.encryptStringAsync(JWT));
  const future = new Date(Date.now() + 60_000);
  fs.utimesSync(mainFile, future, future);
  const h3 = await b.get(mainFile, mainSes);
  assert.ok(h3 !== h2);
  res = await send(mainSes, { url: "https://des-call.onrender.com/x", requestHeaders: { Authorization: `Bearer ${h3}` } });
  assert.equal(res.requestHeaders.Authorization, `Bearer ${JWT}`);

  // Sign out: file gone, handle keeps working for the grace (logout keepalive), then dead.
  assert.equal(b.clear(mainFile), true);
  assert.equal(fs.existsSync(mainFile), false);
  assert.equal(await b.get(mainFile, mainSes), null);
  res = await send(mainSes, { url: "https://des-call.onrender.com/auth/logout", requestHeaders: { Authorization: `Bearer ${h3}` } });
  assert.equal(res.requestHeaders.Authorization, `Bearer ${JWT}`);
  clock += RETIRE_GRACE_MS + 1;
  res = await send(mainSes, { url: "https://des-call.onrender.com/auth/me", requestHeaders: { Authorization: `Bearer ${h3}` } });
  assert.equal(res.requestHeaders.Authorization, undefined);
  assert.equal(b.clear(mainFile), true, "clear twice is fine");

  // Cold vault: a request racing the page's first read waits for one read of the file.
  fs.writeFileSync(acctFile, await safeStorage.encryptStringAsync(JWT2));
  const cold = make();
  const coldSes = fakeSession();
  files.set(coldSes, acctFile);
  cold.install(coldSes);
  res = await send(coldSes, { url: "https://des-call.onrender.com/x", requestHeaders: { Authorization: "Bearer dsh1.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" } });
  assert.equal(res.requestHeaders.Authorization, undefined, "a handle of an earlier run is never valid");
  const hc = await cold.get(acctFile, coldSes);
  assert.ok(isTokenHandle(hc));

  // Fallback: the server got a handle before the hook ever resolved one (hook silently
  // not running). Raw tokens for this app version, persisted; the next version retries.
  fs.writeFileSync(mainFile, await safeStorage.encryptStringAsync(JWT));
  const fb = make("4.4.9");
  const fbSes = fakeSession();
  files.set(fbSes, mainFile);
  fb.install(fbSes);
  assert.ok(isTokenHandle(await fb.get(mainFile, fbSes)));
  assert.equal(fb.reportUnresolved(mainFile, brokenSes), false, "a session already on raw tokens cannot report");
  assert.equal(fb.reportUnresolved(mainFile, fbSes), true);
  assert.equal(fb.isOff(), true);
  assert.equal(await fb.get(mainFile, fbSes), JWT, "switched off: the token, as before");
  assert.equal(fb.reportUnresolved(mainFile, fbSes), false, "already off");
  const state = JSON.parse(fs.readFileSync(path.join(tmp, STATE_FILE), "utf8"));
  assert.equal(state.off, true);
  assert.equal(state.version, "4.4.9");
  const again = make("4.4.9");
  const againSes = fakeSession();
  files.set(againSes, mainFile);
  again.install(againSes);
  assert.equal(again.isOff(), true, "still off after a restart of the same version");
  assert.equal(await again.get(mainFile, againSes), JWT);
  const next = make("4.4.10");
  const nextSes = fakeSession();
  files.set(nextSes, mainFile);
  next.install(nextSes);
  assert.equal(next.isOff(), false, "the next version tries handles again");
  assert.ok(isTokenHandle(await next.get(mainFile, nextSes)));
  // A broken state file never turns isolation off.
  fs.writeFileSync(path.join(tmp, STATE_FILE), "{not json");
  assert.equal(make("4.4.9").isOff(), false);
} finally {
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log("tokenBroker.selftest: ok");
