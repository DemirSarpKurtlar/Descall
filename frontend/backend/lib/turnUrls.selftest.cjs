"use strict";

const assert = require("node:assert/strict");
const { expandTurnUrls, isValidIceUrl, liveKitEndpoints } = require("./turnUrls");

const expanded = expandTurnUrls("turns:turn.descall.com:443");
assert.deepEqual(expanded, [
  "turn:turn.descall.com:443?transport=udp",
  "turns:turn.descall.com:443",
]);
assert.deepEqual(expandTurnUrls("turn:turn.descall.com:3478"), ["turn:turn.descall.com:3478"]);

// Voice reliability pass (28 Nov 2026): a TLS URL that names its transport is
// kept as-is. It used to become "turn:h:443?transport=tcp&transport=udp",
// which makes Chromium's RTCPeerConnection constructor throw.
assert.deepEqual(expandTurnUrls("turns:turn.descall.com:443?transport=tcp"), ["turns:turn.descall.com:443?transport=tcp"]);
assert.deepEqual(
  expandTurnUrls([
    "turn:turn.descall.com:3478?transport=udp",
    "turn:turn.descall.com:3478?transport=tcp",
    "turns:turn.descall.com:443?transport=tcp",
  ]),
  [
    "turn:turn.descall.com:3478?transport=udp",
    "turn:turn.descall.com:3478?transport=tcp",
    "turns:turn.descall.com:443?transport=tcp",
  ]
);
for (const url of expandTurnUrls(["turns:a.example:443?transport=tcp", "turns:b.example", "turn:c.example:80?transport=tcp"])) {
  assert.equal(isValidIceUrl(url), true, url);
  assert.equal((url.match(/transport=/g) || []).length <= 1, true, url);
}
// Garbage never reaches a client.
assert.deepEqual(expandTurnUrls(["turn:h:443?transport=tcp&transport=udp", "http://x", "", "turn:ok.example:3478"]), ["turn:ok.example:3478"]);
assert.equal(isValidIceUrl("stun:stun.l.google.com:19302"), true);
assert.equal(isValidIceUrl("stun:stun.l.google.com:19302?transport=udp"), false);
assert.equal(isValidIceUrl("turn:[2001:db8::1]:3478?transport=udp"), true);

process.env.LIVEKIT_URL = "wss://eu.example";
process.env.LIVEKIT_URLS = "wss://us.example, wss://eu.example";
assert.deepEqual(liveKitEndpoints(), ["wss://eu.example", "wss://us.example"]);
delete process.env.LIVEKIT_URLS;

console.log("turnUrls.selftest: ok");
