// Microphone device fallback and loss watch (lib/micRecovery.js).
// Before: switching to (or re-capturing) a saved microphone that is gone failed with
// OverconstrainedError / NotFoundError in server voice and group calls, and the dead
// capture kept sending silence. A revoked permission or an unplugged headset under the
// noise-suppression track (which never ends itself) went unnoticed.
// Run from frontend/: node src/lib/micRecovery.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { captureMicWithFallback, createMicLossWatch, hasExactDevice } from "./micRecovery.js";

const err = (name) => Object.assign(new Error(name), { name });

// 1. Saved device gone (Chrome / Safari: OverconstrainedError) → default device.
{
  const calls = [];
  const acquire = async (c) => {
    calls.push(c);
    if (c.audio?.deviceId?.exact) throw err("OverconstrainedError");
    return { id: "default-stream" };
  };
  const res = await captureMicWithFallback(acquire, { audio: { deviceId: { exact: "usb-1" }, echoCancellation: { ideal: true } }, video: false });
  assert.equal(res.fellBack, true);
  assert.equal(res.error, "OverconstrainedError");
  assert.equal(res.stream.id, "default-stream");
  assert.equal(calls.length, 2);
  assert.equal(calls[1].audio.deviceId, undefined, "retry without the device id");
  assert.deepEqual(calls[1].audio.echoCancellation, { ideal: true }, "other constraints kept");
}

// 2. Firefox: NotFoundError for a gone device → default too. audio becomes `true` when nothing is left.
{
  const acquire = async (c) => {
    if (c.audio?.deviceId) throw err("NotFoundError");
    return { audio: c.audio };
  };
  const res = await captureMicWithFallback(acquire, { audio: { deviceId: { exact: "bt" } } });
  assert.equal(res.fellBack, true);
  assert.equal(res.stream.audio, true);
}

// 3. Permission denied is not a device problem: rethrown, no second prompt.
{
  let n = 0;
  const acquire = async () => {
    n += 1;
    throw err("NotAllowedError");
  };
  await assert.rejects(captureMicWithFallback(acquire, { audio: { deviceId: { exact: "x" } } }), { name: "NotAllowedError" });
  assert.equal(n, 1);
  // No saved device: nothing to fall back to.
  await assert.rejects(
    captureMicWithFallback(async () => { throw err("OverconstrainedError"); }, { audio: {} }),
    { name: "OverconstrainedError" }
  );
  assert.equal(hasExactDevice({ audio: { deviceId: "abc" } }), true);
  assert.equal(hasExactDevice({ video: false }), false);
}

// 4. Loss watch: the raw capture ends (headset unplugged / permission revoked in Chrome).
function track(id) {
  const l = new Map();
  return {
    id,
    readyState: "live",
    addEventListener: (t, fn) => l.set(t, fn),
    removeEventListener: (t) => l.delete(t),
    end() {
      this.readyState = "ended";
      l.get("ended")?.();
    },
    listeners: () => l.size,
  };
}
{
  let current = track("raw-1");
  const lost = [];
  const w = createMicLossWatch({ getTrack: () => current, onLost: (e) => lost.push(e.reason), permissions: null, log: () => {} });
  w.refresh();
  current.end();
  assert.deepEqual(lost, ["ended"]);
  // A new capture replaces it: the old listener goes, the new one is watched.
  const old = current;
  current = track("raw-2");
  w.refresh();
  assert.equal(old.listeners(), 0);
  old.end();
  assert.deepEqual(lost, ["ended"], "the replaced track does not count");
  w.dispose();
  current.end();
  assert.deepEqual(lost, ["ended"], "nothing after dispose");
}

// 5. Permissions API: granted → denied mid-call = revoked. Firefox without "microphone": no crash.
{
  const status = { state: "granted", ...(() => { const l = new Set(); return { addEventListener: (t, fn) => l.add(fn), removeEventListener: (t, fn) => l.delete(fn), fire: () => l.forEach((fn) => fn()) }; })() };
  const lost = [];
  const w = createMicLossWatch({
    getTrack: () => null,
    onLost: (e) => lost.push(e.reason),
    permissions: { query: async () => status },
    log: () => {},
  });
  await new Promise((r) => setTimeout(r, 0));
  status.state = "denied";
  status.fire();
  assert.deepEqual(lost, ["revoked"]);
  assert.equal(w.permissionState(), "denied");
  status.fire();
  assert.deepEqual(lost, ["revoked"], "reported once per change");
  w.dispose();

  const ff = createMicLossWatch({ getTrack: () => null, onLost: () => lost.push("x"), permissions: { query: async () => { throw new TypeError("not a permission name"); } }, log: () => {} });
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(ff.permissionState(), "");
  ff.dispose();
}

// 6. Wiring: server voice and group call switch through the fallback.
const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
for (const hook of ["../hooks/useServerVoice.js", "../hooks/useGroupCall.js"]) {
  const src = read(hook);
  const body = src.slice(src.indexOf("const setAudioInput = useCallback"), src.indexOf("setAudioInputRef.current = setAudioInput;"));
  assert.match(body, /await captureMicWithFallback\(/, `${hook}: setAudioInput falls back to the default microphone`);
  assert.match(body, /if \(fellBack\) \{/, `${hook}: the gone device is forgotten`);
}
const layer = read("../components/voice/VoiceStabilityLayer.jsx");
assert.match(layer, /createMicLossWatch\(\{/, "the in-call layer watches the raw capture");
assert.match(layer, /getNoiseSuppressionRawTrack\(\)/);

console.log("micRecovery selftest ok");
