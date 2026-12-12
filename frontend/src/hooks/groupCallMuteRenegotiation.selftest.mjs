// A screen share must never change who hears whom (Dec 2026 report "ekran
// paylasinca ses gidiyo", Windows app 4.4.10).
//
// useGroupCall re-enabled EVERY local track after each answer it sent or
// received ("Ensure all local tracks are enabled"). A screen share
// renegotiates every link, so it ran once per peer. With noise suppression on,
// localStreamRef holds the processed track while the mic itself is the raw
// track inside the suppression session, and mute / push to talk switch both
// (setMicEnabled -> setNoiseSuppressedTrackEnabled). The blanket re-enable
// switched only the processed track on:
//   - push to talk: the next press saw "already enabled", returned early and
//     left the raw track off, so that press sent silence (nobody heard them);
//   - muted: the UI stayed muted, the first unmute click muted again;
//   - noise suppression off: the processed track IS the mic, so a muted
//     user's mic went live while the UI still said muted;
//   - camera off: the camera track came back on (also whenever someone
//     joined: setupPeerConnection enabled every non-audio track).
// Server voice and DM calls never did this. This test fails on the old code.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const read = (name) => readFileSync(join(here, name), "utf8");

// Any forEach over local tracks that switches them on without a kind guard.
const BLANKET_ENABLE = /getTracks\(\)\s*\.forEach\(\s*\(?\s*(\w+)\s*\)?\s*=>\s*\{?\s*\1\.enabled\s*=\s*true/g;

for (const file of ["useGroupCall.js", "useServerVoice.js", "useCall.js"]) {
  const src = read(file);
  const hits = src.match(BLANKET_ENABLE) || [];
  assert.equal(hits.length, 0,
    `${file}: local tracks must keep the user's mute / camera state; found ${hits.length} blanket "track.enabled = true" loop(s)`);
}

const group = read("useGroupCall.js");

// Negotiation handlers must not touch track.enabled at all.
for (const handler of ["const onAnswer = async", "const onOffer = async"]) {
  const start = group.indexOf(handler);
  assert.ok(start > 0, `useGroupCall.js: ${handler} not found`);
  const end = group.indexOf("\n    const on", start + handler.length);
  const body = group.slice(start, end > 0 ? end : start + 8000);
  assert.ok(!/\.enabled\s*=\s*true/.test(body),
    `useGroupCall.js: ${handler} must not switch local tracks on`);
}

// Setting up a link (someone joins) must not switch the camera back on either:
// it used to enable every non-audio track there.
{
  const start = group.indexOf("const setupPeerConnection = useCallback(");
  assert.ok(start > 0, "useGroupCall.js: setupPeerConnection not found");
  const body = group.slice(start, group.indexOf("pc.ontrack", start));
  assert.ok(!/\.enabled\s*=\s*true/.test(body),
    "useGroupCall.js: setupPeerConnection must not switch local tracks on (camera turned off came back when someone joined)");
}

// Only the user's own controls switch a local track on: toggleDeafen (restores
// a mute it made), toggleCamera, and setMicEnabled via its parameter.
{
  const allowed = ["const toggleDeafen = useCallback(", "const toggleCamera = useCallback("];
  const ranges = allowed.map((name) => {
    const s = group.indexOf(name);
    assert.ok(s > 0, `useGroupCall.js: ${name} not found`);
    return [s, group.indexOf("\n  }, [", s)];
  });
  const re = /\.enabled\s*=\s*true/g;
  let m;
  while ((m = re.exec(group))) {
    const ok = ranges.some(([s, e]) => m.index > s && m.index < e);
    const line = group.slice(0, m.index).split("\n").length;
    assert.ok(ok, `useGroupCall.js:${line}: "enabled = true" outside the user's own controls`);
  }
}

// setMicEnabled resyncs a drifted pair instead of returning early (same rule
// as useCall): a push-to-talk press always leaves the raw track matching.
const micStart = group.indexOf("const setMicEnabled = useCallback(");
assert.ok(micStart > 0, "useGroupCall.js: setMicEnabled not found");
const mic = group.slice(micStart, group.indexOf("}, []);", micStart));
assert.ok(!/track\.enabled\s*===\s*enabled\)\s*return/.test(mic),
  "useGroupCall.js: setMicEnabled must not return early when the processed track already matches");
const drift = mic.indexOf("if (track.enabled === enabled)");
assert.ok(drift > 0, "useGroupCall.js: setMicEnabled needs the drift branch");
const driftBody = mic.slice(drift, mic.indexOf("return;", drift));
assert.ok(driftBody.includes("setNoiseSuppressedTrackEnabled(enabled)"),
  "useGroupCall.js: the drift branch must resync the noise-suppression raw track");
assert.ok(driftBody.includes("setIsMuted(!enabled)"),
  "useGroupCall.js: the drift branch must resync the mute state");

console.log("groupCallMuteRenegotiation selftest: ok");
