// Voice latency (Dec 2026): Chromium's MediaStreamAudioSourceNode FIFO keeps any
// delay a burst or a clock drift put in it (e2e/voice-latency: one 150 ms
// hiccup upstream = +95 ms for the rest of the call). The send chain
// (noiseSuppression.js) and the boost / 3D Ses receive graph (voiceGain.js)
// swap in a fresh source node in a quiet moment, at most every 20 s.
// Run from frontend/: node src/lib/streamSourceDrain.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  QUIET_LINEAR, SOURCE_DRAIN, createSourceDrain, frameLevelsOf, framesAreQuiet,
} from "./streamSourceDrain.js";

// 1. Quiet = every 20 ms frame under -50 dBFS; nothing measured is never quiet.
assert.equal(framesAreQuiet([]), false);
assert.equal(framesAreQuiet(null), false);
assert.equal(framesAreQuiet([0, 1e-4, 1e-3]), true, "-60 dBFS pauses are quiet");
assert.equal(framesAreQuiet([1e-4, 0.01, 1e-4]), false, "one -40 dBFS frame (a syllable) is not");
assert.equal(framesAreQuiet([NaN]), false);
assert.ok(Math.abs(20 * Math.log10(QUIET_LINEAR) - SOURCE_DRAIN.quietDbfs) < 1e-9);
{
  const buf = new Float32Array(960 * 3);
  buf.fill(0.5, 960, 1920);
  const f = frameLevelsOf(buf, 960);
  assert.equal(f.length, 3);
  assert.equal(f[0], 0);
  assert.ok(Math.abs(f[1] - 0.5) < 1e-6);
}

// 2. Timing: first drain >= firstAfterMs after start, only after quietMs of quiet,
//    then at most one per everyMs; speech resets the quiet clock.
{
  let t = 0;
  let quiet = true;
  let drains = 0;
  const d = createSourceDrain({ now: () => t, isQuiet: () => quiet, drain: () => { drains += 1; } });
  const run = (untilMs, step = 350) => { while (t + step <= untilMs) { t += step; d.tick(); } };
  run(SOURCE_DRAIN.firstAfterMs - 400);
  assert.equal(drains, 0, "nothing in the first seconds");
  run(SOURCE_DRAIN.firstAfterMs + SOURCE_DRAIN.quietMs + 400);
  assert.equal(drains, 1, "first quiet moment after start");
  run(t + SOURCE_DRAIN.everyMs - 1000);
  assert.equal(drains, 1, "not again within everyMs");
  // Talking through the moment it would be due: no drain while speaking.
  quiet = false;
  run(t + 5000);
  assert.equal(drains, 1, "never while the path carries speech");
  quiet = true;
  t += 350; d.tick();
  assert.equal(drains, 2, "the first quiet meter window after speech (already overdue)");
  // With a longer quietMs, quiet ticks must add up to it.
  {
    let t2 = 0;
    let n = 0;
    const d2 = createSourceDrain({ now: () => t2, isQuiet: () => true, drain: () => { n += 1; }, quietMs: 700, firstAfterMs: 0 });
    t2 += 350; d2.tick();
    t2 += 350; d2.tick();
    assert.equal(n, 0, "350 ms of a 700 ms quiet requirement");
    t2 += 350; d2.tick();
    assert.equal(n, 1, "700 ms reached");
  }
  assert.equal(d.count, 2);
}
{
  // A drain that could not swap (returns false) is retried on the next quiet tick.
  let t = 0;
  let ok = false;
  let calls = 0;
  const d = createSourceDrain({ now: () => t, isQuiet: () => true, drain: () => { calls += 1; return ok; } });
  for (let i = 0; i < 20; i += 1) { t += 350; d.tick(); }
  assert.ok(calls > 1, "retried");
  assert.equal(d.count, 0);
  ok = true;
  t += 350; d.tick();
  assert.equal(d.count, 1);
  // isQuiet throwing = not quiet.
  const e = createSourceDrain({ now: () => t, isQuiet: () => { throw new Error("x"); }, drain: () => true });
  t += 60000;
  assert.equal(e.tick(), false);
}

// 3. Wiring: both voice paths use it, swap the source node and stop with the session.
const read = (f) => readFileSync(new URL(f, import.meta.url), "utf8");
{
  const ns = read("./noiseSuppression.js");
  assert.match(ns, /armSourceDrain\(activeSession\)/, "send chain arms the drain");
  assert.match(ns, /createMediaStreamSource\(session\.rawStream\)/, "fresh node for the same capture");
  assert.match(ns, /session\.tail = linkVoiceChain\(g\)/, "rewired through linkVoiceChain (meters, monitor kept)");
  assert.match(ns, /function teardownGraph\(session\) \{\s*stopSourceDrain\(session\)/, "raw fallback stops it");
  assert.match(ns, /stopSourceDrain\(activeSession\);\s*try \{\s*activeSession\.watchdog\?\.stop\(\)/, "dispose stops it");
  assert.match(ns, /framesAreQuiet\(out\.frames\(\)\)/, "quiet = processed output");
}
{
  const vg = read("./voiceGain.js");
  assert.match(vg, /attachDrain\(el, graph\)/, "receive graphs arm the drain");
  assert.match(vg, /syncStreamSource\(el, graph, true\)/, "drain = forced new source node");
  assert.match(vg, /if \(playbackVolumeLocked\(\)\) return;/, "iPhone / iPad WebKit graphs keep their source");
  assert.match(vg, /stopDrainTimer\(\)/, "timer stops with the last graph");
  assert.match(vg, /if \(graph\.meter\) source\.connect\(graph\.meter\)/, "the quiet meter follows the source");
  // Voice playback contexts ask for the lowest output buffer.
  assert.doesNotMatch(vg, /new AC\(\)\s*;?\s*\n\s*const (source|unregisterSink)/, "no bare new AC() for a voice graph");
  assert.match(vg, /new AC\(\{ latencyHint: "interactive" \}\)/);
}

console.log("streamSourceDrain selftest ok");
