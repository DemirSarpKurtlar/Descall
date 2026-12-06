// node src/lib/voiceChain.selftest.mjs — the voice chain wiring shared by the
// live mic (noiseSuppression.js) and the offline harness
// (e2e/voice-crackle/quiet.js): stages in order, meters on the right taps, and
// a stage can be swapped or dropped mid-call without losing a meter or the
// Descall+ monitor.
import assert from "node:assert/strict";
import { chainStages, createCompressor, createHighpass, linkVoiceChain } from "./voiceChain.js";

function fakeNode(name) {
  return {
    name,
    out: new Set(),
    connect(n) { this.out.add(n); return n; },
    disconnect() { this.out.clear(); },
  };
}
const names = (n) => [...n.out].map((x) => x.name).sort();

function graph(extra = {}) {
  return {
    source: fakeNode("source"),
    inputGain: null,
    highpass: fakeNode("highpass"),
    suppressor: fakeNode("gtcrn"),
    gate: fakeNode("gate"),
    compressor: fakeNode("compressor"),
    destination: fakeNode("destination"),
    meters: { raw: fakeNode("m.raw"), suppressed: fakeNode("m.suppressed"), gated: fakeNode("m.gated"), out: fakeNode("m.out") },
    monitor: null,
    ...extra,
  };
}

// Full chain: source → highpass → suppressor → gate → compressor → destination.
{
  const g = graph();
  const tail = linkVoiceChain(g);
  assert.equal(tail, g.compressor);
  assert.deepEqual(chainStages(g).map((n) => n.name), ["highpass", "gtcrn", "gate", "compressor"]);
  assert.deepEqual(names(g.source), ["highpass", "m.raw"], "raw meter = the mic itself");
  assert.deepEqual(names(g.highpass), ["gtcrn"]);
  assert.deepEqual(names(g.suppressor), ["gate", "m.suppressed"]);
  assert.deepEqual(names(g.gate), ["compressor", "m.gated"]);
  assert.deepEqual(names(g.compressor), ["destination", "m.out"], "out meter = what is sent");
}

// Descall+ gain first, monitor off the tail.
{
  const g = graph({ inputGain: fakeNode("gain"), monitor: fakeNode("monitor") });
  linkVoiceChain(g);
  assert.deepEqual(names(g.source), ["gain", "m.raw"]);
  assert.deepEqual(names(g.inputGain), ["highpass"]);
  assert.deepEqual(names(g.compressor), ["destination", "m.out", "monitor"]);
}

// Engine step-down in place: the new suppressor takes the old one's taps.
{
  const g = graph({ monitor: fakeNode("monitor") });
  linkVoiceChain(g);
  const old = g.suppressor;
  g.suppressor = fakeNode("rnnoise");
  old.disconnect();
  linkVoiceChain(g);
  assert.deepEqual(names(g.highpass), ["rnnoise"]);
  assert.deepEqual(names(g.suppressor), ["gate", "m.suppressed"]);
  assert.deepEqual(names(old), [], "old suppressor out of the path");
  assert.deepEqual(names(g.compressor), ["destination", "m.out", "monitor"], "monitor kept");
}

// Down to DSP (no suppressor) and a dead gate taken out: highpass → compressor.
{
  const g = graph();
  linkVoiceChain(g);
  g.suppressor = null;
  g.gate = null;
  const tail = linkVoiceChain(g);
  assert.equal(tail, g.compressor);
  assert.deepEqual(names(g.highpass), ["compressor"]);
  assert.deepEqual(names(g.compressor), ["destination", "m.out"]);
}

// No compressor (AGC off): the gate is the tail and feeds the out meter.
{
  const g = graph({ compressor: null });
  const tail = linkVoiceChain(g);
  assert.equal(tail, g.gate);
  assert.deepEqual(names(g.gate), ["destination", "m.gated", "m.out"]);
}

// Relinking twice is idempotent (no doubled edges).
{
  const g = graph();
  linkVoiceChain(g);
  linkVoiceChain(g);
  assert.deepEqual(names(g.source), ["highpass", "m.raw"]);
}

// Node factories.
{
  const param = () => ({ value: 0 });
  const ctx = {
    createBiquadFilter: () => ({ type: "", frequency: param(), Q: param() }),
    createDynamicsCompressor: () => ({ threshold: param(), knee: param(), ratio: param(), attack: param(), release: param() }),
  };
  const hp = createHighpass(ctx);
  assert.equal(hp.type, "highpass");
  assert.equal(hp.frequency.value, 80);
  assert.equal(createCompressor(ctx, null), null);
  const c = createCompressor(ctx, { threshold: -30, knee: 12, ratio: 2.2, attack: 0.003, release: 0.25 });
  assert.equal(c.threshold.value, -30);
  assert.equal(c.ratio.value, 2.2);
}

console.log("voiceChain.selftest ok");
