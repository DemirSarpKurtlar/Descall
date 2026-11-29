// Per-peer inbound audio health (lib/peerAudioHealth.js): Chrome / Safari / Firefox
// getStats shapes, the 10 s zero-level / no-packet rule, mute and failed links.
// Run from frontend/: node src/lib/peerAudioHealth.selftest.mjs
import assert from "node:assert/strict";
import { createPeerSilenceTracker, intervalLevel, readInboundAudio, receiverTransportState, SILENT_MS } from "./peerAudioHealth.js";

const report = (...entries) => ({ forEach: (fn) => entries.forEach(fn) });

// 1. Chrome / Safari: inbound-rtp with kind, audioLevel and energy.
{
  const r = report(
    { type: "inbound-rtp", kind: "video", bytesReceived: 9e6 },
    { type: "inbound-rtp", kind: "audio", bytesReceived: 1000, packetsReceived: 50, audioLevel: 0.2, totalAudioEnergy: 1.0, totalSamplesDuration: 10 }
  );
  const a = readInboundAudio(r);
  assert.equal(a.bytes, 1000, "the audio entry, not the video one");
  assert.equal(a.level, 0.2);
  const b = { ...a, energy: 1.0 + 0.04 * 2, duration: 12, bytes: 2000 };
  assert.ok(Math.abs(intervalLevel(a, b) - 0.2) < 1e-9, "energy delta gives the interval RMS");
}

// 2. Firefox: `mediaType` instead of `kind`, no audioLevel / energy → SSRC level from the receiver.
{
  const r = report({ type: "inbound-rtp", mediaType: "audio", bytesReceived: 500, packetsReceived: 20 });
  const receiver = { getSynchronizationSources: () => [{ source: 1, audioLevel: 0.05 }] };
  const a = readInboundAudio(r, receiver);
  assert.equal(a.bytes, 500);
  assert.equal(a.level, 0.05);
  assert.equal(a.energy, null);
  // A receiver that throws on getSynchronizationSources is fine.
  assert.equal(readInboundAudio(r, { getSynchronizationSources() { throw new Error("x"); } }).level, null);
  assert.equal(readInboundAudio(report()), null);
}

// 3. Unmuted peer whose level stays at digital zero for 10 s while packets arrive → "silent".
{
  const tr = createPeerSilenceTracker();
  let at = 0;
  let bytes = 0;
  const step = (level) => {
    at += 2000;
    bytes += 400;
    return tr.sample("u1", { at, inbound: { bytes, packets: bytes / 20, level, energy: null, duration: null, hasStats: true } });
  };
  assert.equal(step(0), "wait", "first sample only records");
  const verdicts = [];
  for (let i = 0; i < 6; i++) verdicts.push(step(0));
  assert.equal(verdicts.at(-1), "silent");
  assert.ok(verdicts.slice(0, 3).every((v) => v === "ok"), "not before 10 s");
  assert.equal(step(0.01), "ok", "any signal clears it");
}

// 4. Quiet but live sender (soft-gate floor, comfort noise) is never flagged.
{
  const tr = createPeerSilenceTracker();
  let at = 0;
  let bytes = 0;
  let last = "";
  for (let i = 0; i < 20; i++) {
    at += 2000;
    bytes += 100;
    last = tr.sample("u2", { at, inbound: { bytes, level: 0.0008, energy: null, duration: null, hasStats: true } });
  }
  assert.equal(last, "ok");
}

// 4b. Our side does not play the track out (decoded level 0) but the sender's RTP level
//     says it speaks: not silent. Seen in Chromium e2e; real case: a paused element.
{
  const prev = { energy: 1, duration: 10, level: 0, ssrcLevel: 0.12 };
  const cur = { energy: 1, duration: 12, level: 0, ssrcLevel: 0.12 };
  assert.equal(intervalLevel(prev, cur), 0.12);
  assert.equal(intervalLevel(prev, { ...cur, ssrcLevel: null }), 0);
}

// 5. No packets for 10 s → "no_packets"; a muted peer is never flagged.
{
  const tr = createPeerSilenceTracker();
  const inbound = { bytes: 1000, level: 0.1, energy: null, duration: null, hasStats: true };
  let at = 0;
  tr.sample("u3", { at, inbound });
  let v = "";
  for (let i = 0; i < 6; i++) v = tr.sample("u3", { at: (at += 2000), inbound });
  assert.equal(v, "no_packets");
  for (let i = 0; i < 10; i++) v = tr.sample("u3", { at: (at += 2000), inbound, muted: true });
  assert.equal(v, "ok", "muted peers are expected to be silent");
  // No stats at all for 10 s.
  const t2 = createPeerSilenceTracker();
  t2.sample("u4", { at: 0, inbound: null });
  assert.equal(t2.sample("u4", { at: SILENT_MS, inbound: null }), "no_packets");
}

// 6. A failed link wins at once; retain() forgets peers that left.
{
  const tr = createPeerSilenceTracker();
  assert.equal(tr.sample("u5", { at: 0, inbound: null, connectionState: "failed" }), "failed");
  tr.sample("a", { at: 0 });
  tr.sample("b", { at: 0 });
  tr.retain(["a"]);
  assert.equal(tr.size(), 1);
  assert.equal(receiverTransportState({ transport: { state: "failed" } }), "failed");
  assert.equal(receiverTransportState({ transport: { iceTransport: { state: "connected" } } }), "connected");
  assert.equal(receiverTransportState(null), "");
}

console.log("peerAudioHealth selftest ok");
