/**
 * Regression checks for real WebRTC connection-diagnostics parsing/classification.
 * Run: node frontend/src/lib/connectionStats.selftest.mjs
 */
import { classifyAudioJitterQuality, classifyConnectionQuality, sampleConnectionStats } from "./connectionStats.js";
import { jitterBufferTargetMs } from "./voiceProfile.js";

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

assert(classifyConnectionQuality({}) === null, "no data -> unknown");
assert(classifyConnectionQuality({ rttMs: 40, packetLossPct: 0, jitterMs: 5 }) === "excellent", "clean link is excellent");
assert(classifyConnectionQuality({ rttMs: 150, packetLossPct: 1.5, jitterMs: 20 }) === "good", "moderate link is good");
assert(classifyConnectionQuality({ rttMs: 260, packetLossPct: 4, jitterMs: 35 }) === "fair", "degraded link is fair");
assert(classifyConnectionQuality({ rttMs: 500, packetLossPct: 10, jitterMs: 80 }) === "poor", "bad link is poor");

function makeStatsReport(entries) {
  return { forEach: (cb) => entries.forEach(cb) };
}

function makePc(entries) {
  return { getStats: async () => makeStatsReport(entries) };
}

const pc1 = makePc([
  { type: "candidate-pair", state: "succeeded", currentRoundTripTime: 0.08 },
  { type: "inbound-rtp", isRemote: false, kind: "video", bytesReceived: 100000, packetsLost: 2, packetsReceived: 998, jitter: 0.01, timestamp: 1000 },
]);

const first = await sampleConnectionStats(pc1, null);
assert(first.rttMs === 80, "first sample RTT rounds to 80ms");
assert(first.jitterMs === 10, "first sample jitter rounds to 10ms");
assert(first.packetLossPct !== null, "first sample computes lifetime loss when no previous sample");
assert(first.bitrateKbps === null, "no bitrate without a previous timestamp");

const pc2 = makePc([
  { type: "candidate-pair", state: "succeeded", currentRoundTripTime: 0.08 },
  { type: "inbound-rtp", isRemote: false, kind: "video", bytesReceived: 100000 + 25000, packetsLost: 2, packetsReceived: 998 + 200, jitter: 0.01, timestamp: 2000 },
]);
const second = await sampleConnectionStats(pc2, first.sample);
assert(second.bitrateKbps === 200, "delta bytes/time yields 200kbps over a 1000ms/25000B window");
assert(second.packetLossPct === 0, "no new losses in the delta window");

assert((await sampleConnectionStats(null, null)) === null, "missing pc returns null");
assert((await sampleConnectionStats({}, null)) === null, "pc without getStats returns null");

// Voice latency (Dec 2026): the receiver jitter buffer follows the VOICE stream only.
assert(classifyAudioJitterQuality({}) === null, "no audio stats -> null (browser default)");
assert(classifyAudioJitterQuality({ packetLossPct: 0, jitterMs: 4 }) === "excellent", "clean voice");
assert(classifyAudioJitterQuality({ packetLossPct: 5, jitterMs: 4 }) === "fair", "lossy voice still deepens the buffer");
assert(classifyAudioJitterQuality({ packetLossPct: 0, jitterMs: 70 }) === "poor", "jittery voice still deepens the buffer");
{
  // Far TURN relay (RTT 300 ms) + a screen share whose video jitter is 45 ms; the voice is clean.
  const entries = (k) => [
    { type: "candidate-pair", state: "succeeded", currentRoundTripTime: 0.3 },
    { type: "inbound-rtp", isRemote: false, kind: "audio", bytesReceived: 4000 * k, packetsLost: 0, packetsReceived: 50 * k, jitter: 0.004, timestamp: 1000 * k },
    { type: "inbound-rtp", isRemote: false, kind: "video", bytesReceived: 300000 * k, packetsLost: 3 * k, packetsReceived: 400 * k, jitter: 0.045, timestamp: 1000 * k },
  ];
  const a = await sampleConnectionStats(makePc(entries(1)), null);
  const b = await sampleConnectionStats(makePc(entries(2)), a.sample);
  assert(b.quality === "fair", `link bucket (UI, encoder) still says fair: ${b.quality}`);
  assert(b.jitterQuality === "excellent", `voice jitter bucket ignores RTT and video: ${b.jitterQuality}`);
  assert(jitterBufferTargetMs(b.jitterQuality) === null, "no 80 ms floor under a clean voice");
  assert(jitterBufferTargetMs(b.quality) === 80, "what the old code applied");
}
{
  // Lossy voice: 6 of 56 voice packets lost in the window -> fair -> 80 ms.
  const e1 = [{ type: "inbound-rtp", isRemote: false, kind: "audio", packetsLost: 0, packetsReceived: 100, jitter: 0.01, bytesReceived: 1, timestamp: 1 }];
  const e2 = [{ type: "inbound-rtp", isRemote: false, kind: "audio", packetsLost: 6, packetsReceived: 150, jitter: 0.01, bytesReceived: 2, timestamp: 2 }];
  const a = await sampleConnectionStats(makePc(e1), null);
  const b = await sampleConnectionStats(makePc(e2), a.sample);
  assert(b.jitterQuality === "poor" || b.jitterQuality === "fair", `lossy voice deepens the buffer: ${b.jitterQuality}`);
  assert(jitterBufferTargetMs(b.jitterQuality) >= 80, "deeper target on a lossy voice stream");
}
{
  // Video-only inbound (no voice from this peer yet): no jitter decision.
  const r = await sampleConnectionStats(pc1, null);
  assert(r.jitterQuality === null, "no audio inbound -> null");
}
// The hooks feed jitterQuality, never the link bucket, to the receiver jitter buffer.
{
  const { readFileSync } = await import("node:fs");
  const read = (f) => readFileSync(new URL(f, import.meta.url), "utf8");
  for (const f of ["../hooks/useServerVoice.js", "../hooks/useGroupCall.js"]) {
    const src = read(f);
    assert(/applyAdaptiveJitterBuffer\(pc, result\.jitterQuality/.test(src), `${f}: jitter target from jitterQuality`);
    assert(/tuneAudioReceiver\(receiver, result\.jitterQuality\)/.test(src), `${f}: receiver tuning from jitterQuality`);
    assert(!/applyAdaptiveJitterBuffer\([^)]*\.quality\b/.test(src) && !/tuneAudioReceiver\([^)]*\.quality\)/.test(src), `${f}: no link bucket on the jitter buffer`);
  }
  const call = read("../hooks/useCall.js");
  assert(/applyAdaptiveJitterBuffer\(pc, networkStats\.jitterQuality/.test(call), "useCall: jitter target from jitterQuality");
  assert(/tuneAudioReceiver\(receiver, networkStats\.jitterQuality\)/.test(call), "useCall: receiver tuning from jitterQuality");
}

console.log("connectionStats.selftest.mjs: ok");

// Connection bar: the selected pair decides the path (relay / direct) and the RTT.
{
  const relayPc = makePc([
    { id: "T", type: "transport", selectedCandidatePairId: "CP2" },
    { id: "CP1", type: "candidate-pair", state: "succeeded", currentRoundTripTime: 0.02, localCandidateId: "L1", remoteCandidateId: "R1" },
    { id: "CP2", type: "candidate-pair", state: "succeeded", currentRoundTripTime: 0.412, localCandidateId: "L2", remoteCandidateId: "R1" },
    { id: "L1", type: "local-candidate", candidateType: "host" },
    { id: "L2", type: "local-candidate", candidateType: "relay" },
    { id: "R1", type: "remote-candidate", candidateType: "srflx" },
  ]);
  const r = await sampleConnectionStats(relayPc, null);
  if (r.relay !== true) throw new Error("selected relay pair -> relay true");
  if (r.rttMs !== 412) throw new Error("RTT from the selected pair");
  const direct = await sampleConnectionStats(makePc([
    { id: "CP", type: "candidate-pair", state: "succeeded", nominated: true, currentRoundTripTime: 0.038, localCandidateId: "L", remoteCandidateId: "R" },
    { id: "L", type: "local-candidate", candidateType: "srflx" },
    { id: "R", type: "remote-candidate", candidateType: "host" },
  ]), null);
  if (direct.relay !== false) throw new Error("nominated srflx/host -> direct");
  const none = await sampleConnectionStats(makePc([{ type: "candidate-pair", state: "succeeded", currentRoundTripTime: 0.05 }]), null);
  if (none.relay !== null) throw new Error("no candidate types -> unknown");
  console.log("connection bar path checks: ok");
}
