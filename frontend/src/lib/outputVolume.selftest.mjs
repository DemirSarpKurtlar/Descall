// Speaker volume (Settings > Ses ve Görüntü > Hoparlör ses düzeyi): stored per device and
// applied on top of each person's level to every remote-audio element (lib/voiceGain.js),
// live elements included. Also the "Ayna görüntü" preference (lib/cameraFacing.js).
// Run: node frontend/src/lib/outputVolume.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
};
class FakeNode {
  constructor(kind) {
    this.kind = kind;
    this.gain = { value: 1 };
    for (const p of ["threshold", "knee", "ratio", "attack", "release"]) this[p] = { value: null };
  }
  connect(n) { return n; }
}
class FakeAudioContext {
  constructor() { this.state = "running"; this.destination = new FakeNode("destination"); }
  createMediaElementSource() { return new FakeNode("source"); }
  createGain() { return new FakeNode("gain"); }
  createDynamicsCompressor() { return new FakeNode("compressor"); }
  resume() { return Promise.resolve(); }
  close() { this.state = "closed"; return Promise.resolve(); }
}
const events = [];
globalThis.window = {
  AudioContext: FakeAudioContext,
  addEventListener() {},
  dispatchEvent: (e) => events.push(e),
};
globalThis.CustomEvent = class { constructor(type, init) { this.type = type; this.detail = init?.detail; } };

const ov = await import("./outputVolume.js");
const { applyPlaybackGain, releasePlaybackGain, __playbackGraph } = await import("./voiceGain.js");
const { __resetSinkRegistry } = await import("./callAudioDevices.js");
__resetSinkRegistry(() => {});

// Storage and clamping.
assert.equal(ov.readOutputVolume(), 100, "default 100 %");
assert.equal(ov.clampOutputVolume(-3), 0);
assert.equal(ov.clampOutputVolume(140), 100);
assert.equal(ov.clampOutputVolume("55.4"), 55);
assert.equal(ov.clampOutputVolume("nope"), 100);
assert.equal(ov.clampOutputVolume(null), 100);
assert.equal(ov.effectivePlaybackGain(1, 0.8), 0.8);
assert.equal(ov.effectivePlaybackGain(1.5, 0.5), 0.75);
assert.equal(ov.effectivePlaybackGain(3, 1), 2, "per-person boost stays capped");
assert.equal(ov.effectivePlaybackGain(1, 7), 1, "master never boosts");

// Elements play at level x master; a master change reaches the live ones.
const el = () => ({ volume: 1, isConnected: true, srcObject: {} });
const a = el();
const b = el();
assert.equal(applyPlaybackGain(a, 1), 1, "returns the requested level");
assert.equal(a.volume, 1, "100 % master = old behaviour");
applyPlaybackGain(b, 1.6);
assert.equal(__playbackGraph(b).gain.gain.value, 1.6);

let heard = null;
const off = ov.subscribeOutputVolume((v) => { heard = v; });
assert.equal(ov.writeOutputVolume(50), 50);
assert.equal(heard, 50);
assert.equal(localStorage.getItem(ov.OUTPUT_VOLUME_KEY), "50");
assert.equal(events.at(-1).type, ov.OUTPUT_VOLUME_EVENT);
assert.equal(ov.outputGainFactor(), 0.5);
assert.equal(a.volume, 0.5, "live element follows the master");
assert.equal(__playbackGraph(b).gain.gain.value, 0.8, "boosted element: 1.6 x 0.5");
// A new element joins at the current master.
const c = el();
applyPlaybackGain(c, 0.6);
assert.equal(c.volume, 0.3);
// Mute / deafen stays silent whatever the master.
applyPlaybackGain(a, 0);
assert.equal(a.volume, 0);
ov.writeOutputVolume(100);
assert.equal(a.volume, 0, "deafened element stays at 0");
assert.equal(c.volume, 0.6);
// Released elements are no longer touched.
releasePlaybackGain(c);
c.volume = 0.42;
ov.writeOutputVolume(20);
assert.equal(c.volume, 0.42);
// Gone from the page without release: pruned, not touched.
const d = el();
applyPlaybackGain(d, 1);
d.isConnected = false;
d.srcObject = null;
d.volume = 0.9;
ov.writeOutputVolume(30);
assert.equal(d.volume, 0.9);
off();
ov.writeOutputVolume(100);

// "Ayna görüntü": on by default, only ever narrows the front-camera rule.
const cf = await import("./cameraFacing.js");
assert.equal(cf.readMirrorPreference(), true);
assert.equal(cf.mirrorLocalPreview(true), true);
let seen = null;
const offMirror = cf.subscribeMirrorPreference((v) => { seen = v; });
assert.equal(cf.writeMirrorPreference(false), false);
assert.equal(seen, false);
assert.equal(localStorage.getItem(cf.MIRROR_PREF_KEY), "0");
assert.equal(cf.readMirrorPreference(), false);
assert.equal(cf.mirrorLocalPreview(true), false, "off: front preview not mirrored");
assert.equal(cf.mirrorLocalPreview(false, true), false, "back camera never mirrored");
const back = { kind: "video", label: "Back Camera", getSettings: () => ({}) };
const front = { kind: "video", label: "FaceTime HD Camera", getSettings: () => ({}) };
assert.equal(cf.mirrorLocalPreview(cf.shouldMirrorLocal(back), true), false);
assert.equal(cf.mirrorLocalPreview(cf.shouldMirrorLocal(front), true), true);
cf.writeMirrorPreference(true);
offMirror();

// Call previews read the live choice (DM / group tiles and server voice tiles).
const here = dirname(fileURLToPath(import.meta.url));
const read = (p) => readFileSync(join(here, p), "utf8");
const overlay = read("../components/CallOverlay.jsx");
assert.match(overlay, /const mirrorPref = useCameraMirrorPref\(\);/);
assert.match(overlay, /transform: isLocal && mirrorLocalPreview\(mirror, mirrorPref\) \? "scaleX\(-1\)" : undefined/);
const svp = read("../components/servers/ServerVoicePanel.jsx");
assert.match(svp, /mirrorLocalPreview\(shouldMirrorLocal\(streamCameraTrack\(cameraStream\)\), mirrorPref\)/);

console.log("outputVolume.selftest: ok");
