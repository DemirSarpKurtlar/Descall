/**
 * Full-screen probe (no update restart under a game, Dec 2026).
 * Run: node frontend/electron/fullscreenProbe.selftest.mjs
 */
import { createRequire } from "node:module";
import assert from "node:assert/strict";

const require = createRequire(import.meta.url);
const P = require("./fullscreenProbe.cjs");

// QUNS states: busy, D3D full screen and presentation hold; the rest do not.
for (const s of [2, 3, 4]) assert.equal(P.isFullscreenState(s), true, `state ${s}`);
for (const s of [1, 5, 6, 7, 0, -1, null]) assert.equal(P.isFullscreenState(s), false, `state ${s}`);

assert.deepEqual(P.parseProbeOutput("QUNS:0:3\r\n"), { ok: true, state: 3 });
assert.deepEqual(P.parseProbeOutput("noise\nQUNS:0:5"), { ok: true, state: 5 });
assert.deepEqual(P.parseProbeOutput("QUNS:-2147467259:0"), { ok: false, state: null }); // E_FAIL
assert.deepEqual(P.parseProbeOutput(""), { ok: false, state: null });

// The script: shell32 P/Invoke without Add-Type (no csc.exe), hidden, no profile.
assert.match(P.PROBE_SCRIPT, /SHQueryUserNotificationState/);
assert.match(P.PROBE_SCRIPT, /shell32\.dll/);
assert.doesNotMatch(P.PROBE_SCRIPT, /Add-Type/);
assert.equal(Buffer.from(P.encodedCommand(), "base64").toString("utf16le"), P.PROBE_SCRIPT);
const args = P.probeArgs();
for (const a of ["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-EncodedCommand"]) assert.ok(args.includes(a), a);
assert.equal(P.powershellPath({ SystemRoot: "D:\\Win" }), "D:\\Win\\System32\\WindowsPowerShell\\v1.0\\powershell.exe");

// Off Windows: never spawns.
{
  let calls = 0;
  const probe = P.createFullscreenProbe({ platform: "linux", execFile: () => { calls += 1; } });
  assert.equal(probe.enabled, false);
  assert.equal(await probe.refresh(), false);
  assert.equal(probe.due(), false);
  assert.equal(calls, 0);
}

// Windows: cached for TTL_MS, one spawn in flight, priority lowered.
{
  let t = 1_000;
  let calls = 0;
  let answer = "QUNS:0:3";
  const lowered = [];
  const execFile = (file, argv, opts, cb) => {
    calls += 1;
    assert.match(file, /powershell\.exe$/);
    assert.equal(opts.windowsHide, true);
    setTimeout(() => cb(null, answer), 0);
    return { pid: 4242 };
  };
  const probe = P.createFullscreenProbe({ platform: "win32", execFile, lowerPriority: (pid) => lowered.push(pid), now: () => t, env: {} });
  assert.equal(probe.due(), true);
  const a = probe.refresh();
  const b = probe.refresh();
  assert.equal(a, b);
  assert.equal(await a, true);
  assert.equal(calls, 1);
  assert.deepEqual(lowered, [4242]);
  assert.equal(probe.peek().busy, true);
  assert.equal(probe.peek().fresh, true);
  assert.equal(probe.due(), false);
  t += P.TTL_MS;
  assert.equal(probe.due(), true);
  answer = "QUNS:0:5";
  assert.equal(await probe.refresh(), false);
  assert.equal(probe.peek().state, 5);
}

// Failures read as "not busy" (never hold updates forever) and rest after MAX_FAILURES.
{
  let t = 0;
  let calls = 0;
  const execFile = (_f, _a, _o, cb) => { calls += 1; setTimeout(() => cb(new Error("blocked")), 0); return {}; };
  const probe = P.createFullscreenProbe({ platform: "win32", execFile, now: () => t, env: {} });
  for (let i = 0; i < P.MAX_FAILURES; i += 1) {
    t += P.TTL_MS;
    assert.equal(await probe.refresh(), false);
  }
  assert.equal(calls, P.MAX_FAILURES);
  t += P.TTL_MS;
  assert.equal(probe.due(), false, "resting after repeated failures");
  t += P.REST_MS;
  assert.equal(probe.due(), true);
}

// A spawn that throws is a failure, not a crash.
{
  const probe = P.createFullscreenProbe({ platform: "win32", execFile: () => { throw new Error("ENOENT"); }, env: {} });
  assert.equal(await probe.refresh(), false);
}

console.log("fullscreenProbe.selftest.mjs: ok");
