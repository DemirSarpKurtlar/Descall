// Peer factory config (voice reliability pass, 28 Nov 2026).
// Run from frontend/: node src/lib/webrtcPeerFactory.selftest.mjs
import assert from "node:assert/strict";

const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };

const built = [];
let refuseNext = 0;
globalThis.RTCPeerConnection = class {
  constructor(config) {
    if (refuseNext > 0) {
      refuseNext -= 1;
      const err = new Error("ICE server parsing failed");
      err.name = "SyntaxError";
      throw err;
    }
    this.config = config;
    this.signalingState = "stable";
    this.connectionState = "new";
    built.push(config);
  }
  setConfiguration() {}
  getConfiguration() { return this.config; }
  addEventListener() {}
  close() {}
};

const { createPeerConnection } = await import("./webrtcPeerFactory.js");

// 1. No candidate pool: with iceCandidatePoolSize 2 Chromium ignores ICE
//    restarts (same ufrag in createOffer({ iceRestart }) and after
//    restartIce()), so every link recovery healed nothing.
createPeerConnection({ iceServers: [{ urls: "stun:s.example:3478" }] });
assert.equal(built[0].iceCandidatePoolSize, 0);
assert.equal(built[0].bundlePolicy, "max-bundle");

// 2. Malformed entries never reach the engine.
createPeerConnection({
  iceServers: [
    { urls: ["turn:t.example:443?transport=tcp&transport=udp", "turns:t.example:443?transport=tcp"], username: "u", credential: "c" },
    { urls: "turn:nocreds.example:3478" },
  ],
});
assert.deepEqual(built[1].iceServers, [{ urls: ["turns:t.example:443?transport=tcp"], username: "u", credential: "c" }]);

// 3. An engine that still refuses the list gets a call without TURN, not no call.
refuseNext = 1;
const pc = createPeerConnection({ iceServers: [{ urls: "turn:t.example:3478", username: "u", credential: "c" }] });
assert.ok(pc, "a peer connection exists");
assert.equal(built.at(-1).iceServers.every((s) => [].concat(s.urls).every((u) => /^stun:/.test(u))), true);

// 4. Diagnostics relay mode still applies.
localStorage.setItem("descall:ice-relay", "1");
createPeerConnection({ iceServers: [{ urls: "turn:t.example:3478", username: "u", credential: "c" }] });
assert.equal(built.at(-1).iceTransportPolicy, "relay");

console.log("webrtcPeerFactory.selftest ok");
