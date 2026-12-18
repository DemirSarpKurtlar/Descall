// 3D Ses: geometry, presets, the stored layout and the voice graph (gain -> panner -> limiter).
// Run from frontend/: node src/lib/spatialVoice.selftest.mjs
import assert from "node:assert/strict";

const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
};

class Param {
  constructor(v = 0) {
    this.value = v;
    this.targets = [];
  }
  setValueAtTime(v) { this.value = v; }
  cancelScheduledValues() {}
  linearRampToValueAtTime(v, t) {
    this.targets.push([v, t]);
    this.value = v;
  }
}
class FakeNode {
  constructor(kind) {
    this.kind = kind;
    this.out = [];
    this.gain = new Param(1);
    for (const p of ["threshold", "knee", "ratio", "attack", "release"]) this[p] = new Param(0);
    if (kind === "panner") for (const p of ["positionX", "positionY", "positionZ"]) this[p] = new Param(0);
  }
  connect(node) {
    this.out.push(node);
    return node;
  }
  disconnect() {
    this.out = [];
  }
}
const contexts = [];
class FakeAudioContext {
  constructor() {
    this.state = "running";
    this.currentTime = 1;
    this.destination = new FakeNode("destination");
    this.listener = {};
    for (const p of ["positionX", "positionY", "positionZ", "forwardX", "forwardY", "forwardZ", "upX", "upY", "upZ"]) this.listener[p] = new Param(0);
    contexts.push(this);
  }
  createGain() { return new FakeNode("gain"); }
  createDynamicsCompressor() { return new FakeNode("compressor"); }
  createPanner() { return new FakeNode("panner"); }
  createMediaStreamSource() { return new FakeNode("source"); }
  addEventListener() {}
  removeEventListener() {}
  resume() { return Promise.resolve(); }
  close() { this.state = "closed"; return Promise.resolve(); }
}
class FakeStream {
  constructor(tracks) { this.tracks = tracks; }
  getAudioTracks() { return this.tracks; }
  addEventListener() {}
  removeEventListener() {}
}
globalThis.window = { AudioContext: FakeAudioContext, MediaStream: FakeStream };


const sv = await import("./spatialVoice.js");
const vg = await import("./voiceGain.js");
vg.__setPlaybackVolumeLocked(false);
sv.__setSpatialApi({ get: async () => ({ ready: false }), put: async () => ({ ready: false }) });

// ── geometry ──
{
  const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ~ ${b}`);
  const front = sv.toXYZ({ az: 0, h: 0, d: 2 });
  near(front.x, 0); near(front.z, 2);
  const right = sv.toXYZ({ az: 90, h: 1, d: 3 });
  near(right.x, 3); near(right.y, 1);
  // Web Audio: in front = -z, right = +x
  near(sv.toWebAudio({ az: 0, h: 0, d: 2 }).z, -2);
  near(sv.toWebAudio({ az: 90, h: 0, d: 2 }).x, 2);
  const f = sv.listenerForward(90);
  near(f.x, 1); near(f.z, 0);
  assert.equal(sv.volumePercent(1), 100);
  assert.equal(sv.volumePercent(2), 100);
  assert.equal(sv.volumePercent(4), 50);
  assert.equal(sv.volumePercent(5.2), 38);
  assert.equal(sv.directionKey(0), "front");
  assert.equal(sv.directionKey(-40), "frontLeft");
  assert.equal(sv.directionKey(90), "right");
  assert.equal(sv.directionKey(180), "back");
  assert.equal(sv.wrapDeg(190), -170);
  assert.equal(sv.wrapDeg(-190), 170);
  const back = sv.fromFloor(-2, 0, 1.4);
  assert.deepEqual(back, { az: -90, h: 1.4, d: 2 });
  assert.deepEqual(sv.normalizePosition({ az: 10, h: 9, d: 0.1 }), { az: 10, h: 2.5, d: 0.5 });
}

// ── presets ──
{
  const ids = ["a", "b", "c", "d", "e", "f"];
  const c = sv.presetPositions("circle", ids);
  assert.deepEqual(ids.map((id) => c[id].az), [30, 90, 150, -150, -90, -30]); // draft A frame 2
  assert.ok(ids.every((id) => c[id].d === 2 && c[id].h === 0));
  assert.deepEqual(sv.presetPositions("circle", ["solo"]).solo, { az: 0, h: 0, d: 2 });
  const arc = sv.presetPositions("arc", ["a", "b", "c"]);
  assert.deepEqual([arc.a.az, arc.b.az, arc.c.az], [-70, 0, 70]);
  const row = sv.presetPositions("row", ["a", "b", "c"]);
  assert.equal(row.b.az, 0);
  assert.ok(row.a.az < 0 && row.c.az > 0 && row.a.d > 2);
  assert.deepEqual(sv.presetPositions("free", ids), {});
}

// ── store ──
{
  sv.__setSpatialSupported(true);
  let calls = 0;
  const off = sv.subscribeSpatial(() => { calls += 1; });
  assert.equal(sv.getSpatialState().enabled, false);
  sv.setSpatialEnabled(true, ["u1", "u2"]);
  const s = sv.getSpatialState();
  assert.equal(s.enabled, true);
  assert.deepEqual(s.positions.u1, { az: 90, h: 0, d: 2 });
  assert.deepEqual(s.positions.u2, { az: -90, h: 0, d: 2 });
  assert.ok(calls >= 1);
  sv.setPosition("u1", { az: -40, h: 1.4, d: 2 });
  assert.equal(sv.getSpatialState().preset, "free");
  // a newcomer in "free" gets a circle slot, the others stay where they were put
  sv.ensurePositions(["u1", "u2", "u3"]);
  assert.deepEqual(sv.getSpatialState().positions.u1, { az: -40, h: 1.4, d: 2 });
  assert.ok(sv.getSpatialState().positions.u3);
  // persisted
  const saved = JSON.parse(mem.get(sv.STORAGE_KEY));
  assert.equal(saved.enabled, true);
  assert.deepEqual(saved.positions.u1, { az: -40, h: 1.4, d: 2 });
  sv.applyPreset("circle", ["u1", "u2"]);
  assert.equal(sv.getSpatialState().preset, "circle");
  assert.deepEqual(sv.getSpatialState().positions.u1, { az: 90, h: 0, d: 2 });
  sv.setYaw(200);
  assert.equal(sv.getSpatialState().yaw, -160);
  sv.setYaw(0);
  off();
  // unsupported platform: never active
  sv.__setSpatialSupported(false);
  assert.equal(sv.spatialActive(), false);
  sv.__setSpatialSupported(true);
  assert.equal(sv.spatialActive(), true);
}

// ── voice graph ──
{
  const track = { id: "t1", readyState: "live" };
  const el = {
    srcObject: new FakeStream([track]),
    volume: 1,
    muted: false,
    isConnected: true,
    addEventListener() {},
    removeEventListener() {},
  };
  sv.tagVoiceElement(el, "u1");
  vg.applyPlaybackGain(el, 1);
  let graph = vg.__playbackGraph(el);
  assert.ok(graph, "spatial on: even 100 % goes through the graph");
  assert.ok(graph.panner, "panner in the chain");
  assert.equal(graph.panner.panningModel, "HRTF");
  assert.equal(graph.panner.distanceModel, "inverse");
  assert.equal(graph.panner.refDistance, 2);
  assert.deepEqual(graph.gain.out, [graph.panner]);
  assert.deepEqual(graph.panner.out, [graph.limiter]);
  // u1 is at az 90 (circle) -> x = +2, z = 0
  assert.ok(Math.abs(graph.panner.positionX.value - 2) < 1e-9);
  assert.equal(el.muted, true, "element muted while the graph carries the voice");
  // a drag glides the panner (setTargetAtTime), no rebuild
  const panner = graph.panner;
  sv.setPosition("u1", { az: 0, h: 1, d: 4 });
  assert.equal(vg.__playbackGraph(el).panner, panner);
  assert.ok(panner.positionZ.targets.length > 0, "glide");
  assert.ok(Math.abs(panner.positionZ.value + 4) < 1e-9);
  assert.ok(Math.abs(panner.positionY.value - 1) < 1e-9);
  // head turn -> listener forward
  sv.setYaw(90);
  const ctx = graph.ctx;
  assert.ok(Math.abs(ctx.listener.forwardX.value - 1) < 1e-9);
  sv.setYaw(0);
  // untagged element (screen audio) stays plain
  const screen = { srcObject: new FakeStream([{ id: "s", readyState: "live" }]), volume: 1, muted: false, isConnected: true, addEventListener() {}, removeEventListener() {} };
  vg.applyPlaybackGain(screen, 1);
  assert.equal(vg.__playbackGraph(screen), null);
  assert.equal(screen.volume, 1);
  // deafen / mute for me: level 0 keeps the graph but silent
  vg.applyPlaybackGain(el, 0);
  assert.equal(vg.__playbackGraph(el).gain.gain.value, 0);
  vg.applyPlaybackGain(el, 1);
  // mode off: back to the plain element, our mute lifted
  sv.setSpatialEnabled(false);
  assert.equal(vg.__playbackGraph(el), null);
  assert.equal(el.muted, false);
  assert.equal(el.volume, 1);
  // boost above 100 % still uses the graph, without a panner
  vg.applyPlaybackGain(el, 1.5);
  graph = vg.__playbackGraph(el);
  assert.ok(graph && !graph.panner);
  assert.deepEqual(graph.gain.out, [graph.limiter]);
  // mode back on while boosted: panner joins the same graph
  sv.setSpatialEnabled(true, ["u1"]);
  assert.ok(vg.__playbackGraph(el).panner);
  vg.releasePlaybackGain(el);
  assert.equal(vg.__playbackGraph(el), null);
  vg.releasePlaybackGain(screen);
}

console.log("spatialVoice selftest ok");
