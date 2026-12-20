"use strict";
const assert = require("node:assert/strict");
const { liveKitEnabled, liveKitDisabled } = require("./liveKitSwitch");

const full = { LIVEKIT_URL: "wss://x", LIVEKIT_API_KEY: "k", LIVEKIT_API_SECRET: "s" };
assert.equal(liveKitEnabled(full), true);
assert.equal(liveKitEnabled({ ...full, LIVEKIT_URL: "" }), false);
for (const v of ["1", "true", "TRUE", " on ", "yes"]) {
  assert.equal(liveKitDisabled({ LIVEKIT_DISABLED: v }), true, v);
  assert.equal(liveKitEnabled({ ...full, LIVEKIT_DISABLED: v }), false, v);
}
for (const v of ["", "0", "false", "off", "no"]) assert.equal(liveKitEnabled({ ...full, LIVEKIT_DISABLED: v }), true, v);

// Both copies of the check go through the switch.
const fs = require("node:fs");
const path = require("node:path");
for (const f of ["../routes/webrtc.js", "./serverVoiceEnforce.js"]) {
  const src = fs.readFileSync(path.join(__dirname, f), "utf8");
  assert.match(src, /function isLiveKitConfigured\(\) \{\s*return liveKitEnabled\(\);/, f);
}
console.log("liveKitSwitch selftest ok");
