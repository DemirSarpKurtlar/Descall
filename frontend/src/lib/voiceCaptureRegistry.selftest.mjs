/**
 * Run: node frontend/src/lib/voiceCaptureRegistry.selftest.mjs
 * Opening Settings during a call must not cut the call's microphone
 * (feedback: "ayarlara girdigimde sesim bir daha arkadaslarima gitmiyor",
 * iOS 3.7.43, every time). Covers the registry rules and that UserPanel and
 * the call paths use them.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as registry from "./voiceCaptureRegistry.js";
import {
  _resetVoiceCaptures,
  hasLiveVoiceCapture,
  isNativeIosShell,
  liveVoiceCaptureTrack,
  micTestPlan,
  registerVoiceCapture,
  shouldProbeMicForLabels,
} from "./voiceCaptureRegistry.js";

const track = (readyState = "live") => ({ kind: "audio", readyState });
const stream = (...tracks) => ({ getAudioTracks: () => tracks });

// Registry: live tracks are remembered, ended ones drop out.
_resetVoiceCaptures();
assert.equal(hasLiveVoiceCapture(), false);
const t1 = track();
registerVoiceCapture(stream(t1));
assert.equal(liveVoiceCaptureTrack(), t1);
t1.readyState = "ended";
assert.equal(hasLiveVoiceCapture(), false, "ended capture is not live");
registerVoiceCapture(stream(track("ended")));
assert.equal(hasLiveVoiceCapture(), false, "already ended tracks are ignored");
registerVoiceCapture(null);
registerVoiceCapture({});
assert.equal(hasLiveVoiceCapture(), false);

// Label probe: never in the iOS app, never during a call, not when labels are readable.
const noLabels = [{ kind: "audioinput", label: "" }, { kind: "audiooutput", label: "" }];
const labels = [{ kind: "audioinput", label: "Built-in Microphone" }];
assert.equal(shouldProbeMicForLabels({ devices: noLabels }), true);
assert.equal(shouldProbeMicForLabels({ devices: noLabels, nativeIos: true }), false);
assert.equal(shouldProbeMicForLabels({ devices: noLabels, liveCapture: true }), false);
assert.equal(shouldProbeMicForLabels({ devices: labels }), false);
assert.equal(shouldProbeMicForLabels(), true);

// Mic test: during a call it meters a clone and never owns the shared session.
assert.deepEqual(micTestPlan({ callTrack: track() }), { mode: "clone", ownsSession: false });
assert.deepEqual(micTestPlan({ callTrack: track("ended") }), { mode: "acquire", ownsSession: true });
assert.deepEqual(micTestPlan(), { mode: "acquire", ownsSession: true });

// iOS shell detection.
const cap = (platform, native = true) => ({ Capacitor: { isNativePlatform: () => native, getPlatform: () => platform } });
assert.equal(isNativeIosShell(cap("ios")), true);
assert.equal(isNativeIosShell(cap("android")), false);
assert.equal(isNativeIosShell(cap("ios", false)), false);
assert.equal(isNativeIosShell({}), false);
assert.equal(isNativeIosShell(null), false);

// Wiring: the bugs were in these call sites.
const here = dirname(fileURLToPath(import.meta.url));
const read = (p) => readFileSync(join(here, p), "utf8");
// Settings > Ses ve Görüntü moved to components/settings/v4/VoiceTab.jsx (Settings v4).
const panel = read("../components/settings/v4/VoiceTab.jsx");
const stopBody = panel.slice(panel.indexOf("const stopMicTest = useCallback"), panel.indexOf("// Hear yourself"));
assert.ok(stopBody.length > 0, "stopMicTest found");
assert.match(
  stopBody,
  /if \(!hadTest \|\| !ownsSession\) return;[\s\S]*releaseTestSession\(ns, \{ ownsSession, testSession, testRaw \}\)/,
  "stopMicTest releases only the session the test opened"
);
const releaseBody = panel.slice(panel.indexOf("function releaseTestSession("), panel.indexOf("export default function VoiceTab("));
assert.match(
  releaseBody,
  /micTestRelease\(\{[\s\S]*activeSession: ns\.getNoiseSuppressionSessionId\(\)[\s\S]*\}\);\s*if \(plan\.disposeSession\) ns\.disposeNoiseSuppressionSession/,
  "the session is disposed only when micTestRelease says it is still the test's"
);
// disposeNoiseSuppressionSession appears once in the voice tab: inside releaseTestSession.
assert.equal(panel.split("disposeNoiseSuppressionSession(").length - 1, 1, "no other dispose of the shared session in the voice tab");
const refreshBody = panel.slice(panel.indexOf("const refreshDevices = useCallback"), panel.indexOf("const startMicTest = useCallback"));
assert.match(refreshBody, /shouldProbeMicForLabels\(\{[\s\S]*nativeIos: isNativeIosShell\(\)[\s\S]*liveCapture: hasLiveVoiceCapture\(\)/, "label probe is guarded");
const gumBeforeGuard = refreshBody.indexOf("getUserMedia({ audio: true })") < refreshBody.indexOf("shouldProbeMicForLabels(");
assert.equal(gumBeforeGuard, false, "no unguarded capture before the probe check");
const startBody = panel.slice(panel.indexOf("const startMicTest = useCallback"), panel.indexOf("const stopMicTest = useCallback"));
assert.match(startBody, /micTestPlan\(\{ callTrack \}\)/);
assert.match(startBody, /callTrack\.clone\(\)/);
assert.match(startBody, /voiceCapture: false/, "the mic test's own capture is not registered as a call");

assert.match(startBody, /micTestInterrupted\(\{[\s\S]*testSession: micTestSessionRef\.current[\s\S]*activeSession: getNoiseSuppressionSessionId\(\)[\s\S]*callCapture: liveVoiceCaptureTrack\(\)/, "the test ends when a call takes the mic");

const ns = read("noiseSuppression.js");
assert.match(ns, /registerVoiceCapture\(raw\)/, "call captures are registered");
// Every capture noiseSuppression opens is known to the registry: a call capture
// (acquireVoiceMicStream) or the raw fallback's re-capture of it.
const fallbackBody = ns.slice(ns.indexOf("export async function fallbackToRawMic"), ns.indexOf("async function reacquireProcessedRawTrack"));
assert.match(fallbackBody, /replaceVoiceCapture\(oldRaw, rawTrack\)[\s\S]*oldRaw\.stop\(\)/, "the raw fallback's re-capture replaces the call capture before the old one stops");
assert.match(ns, /id: \+\+sessionSeq/, "every noise suppression session has its own id");
const useCall = read("../hooks/useCall.js");
assert.match(useCall, /getUserMedia: async \(constraints\) => \{[\s\S]{0,200}registerVoiceCapture\(fresh\)/, "iOS mic refresh tracks are registered");

const kit = read("../premium/ui/PremiumAudioKit.jsx");
const kitHook = kit.slice(kit.indexOf("export function useMicTestStream"), kit.indexOf("export function useAudioDevices"));
assert.ok(kitHook.indexOf("liveVoiceCaptureTrack()") > -1 && kitHook.indexOf("liveVoiceCaptureTrack()") < kitHook.indexOf(".getUserMedia("), "Descall+ meters reuse the call track before capturing");

// Dec 2026 (Windows desktop 4.7.1, "Ayarlar'a girdiğimde ses gidiyor"): a mic test started
// while idle owns session 1; a call joined behind Settings replaces it with session 2;
// closing Settings must not dispose session 2 (the call went silent).
assert.equal(typeof registry.micTestRelease, "function", "micTestRelease exists");
assert.equal(typeof registry.micTestInterrupted, "function", "micTestInterrupted exists");
assert.equal(typeof registry.replaceVoiceCapture, "function", "replaceVoiceCapture exists");
{
  const { micTestRelease, micTestInterrupted, replaceVoiceCapture } = registry;
  const testRaw = track();
  const callRaw = track();
  // Still the test's own session: dispose it (it stops its raw capture too).
  assert.deepEqual(micTestRelease({ ownsSession: true, testSession: 1, activeSession: 1, testRaw, activeRaw: testRaw }), { disposeSession: true, stopTracks: [] });
  // A call's session took its place: leave it alone, stop only the orphaned test capture.
  assert.deepEqual(micTestRelease({ ownsSession: true, testSession: 1, activeSession: 2, testRaw, activeRaw: callRaw }), { disposeSession: false, stopTracks: [testRaw] });
  // The call ended meanwhile too: nothing to dispose.
  assert.deepEqual(micTestRelease({ ownsSession: true, testSession: 1, activeSession: null, testRaw, activeRaw: null }), { disposeSession: false, stopTracks: [testRaw] });
  // Clone mode (in a call): never disposes, never stops the call's capture.
  assert.deepEqual(micTestRelease({ ownsSession: false, testSession: null, activeSession: 2, testRaw: null, activeRaw: callRaw }), { disposeSession: false, stopTracks: [] });
  // Suppression off (no session): the test's stream tracks are stopped by the caller.
  assert.deepEqual(micTestRelease({ ownsSession: true, testSession: null, activeSession: 2, testRaw: track("ended"), activeRaw: callRaw }), { disposeSession: false, stopTracks: [] });
  assert.deepEqual(micTestRelease({ ownsSession: true, testSession: null, activeSession: null, testRaw, activeRaw: null }), { disposeSession: false, stopTracks: [testRaw] });
  // Never the call's raw track, even if handed in by mistake.
  assert.deepEqual(micTestRelease({ ownsSession: true, testSession: 1, activeSession: 2, testRaw: callRaw, activeRaw: callRaw }), { disposeSession: false, stopTracks: [] });
  assert.deepEqual(micTestRelease(), { disposeSession: false, stopTracks: [] });

  assert.equal(micTestInterrupted({ ownsSession: true, testSession: 1, activeSession: 1, callCapture: null }), false, "own session, no call");
  assert.equal(micTestInterrupted({ ownsSession: true, testSession: 1, activeSession: 2, callCapture: null }), true, "a call replaced the session");
  assert.equal(micTestInterrupted({ ownsSession: true, testSession: 1, activeSession: null, callCapture: null }), true, "the session is gone");
  assert.equal(micTestInterrupted({ ownsSession: true, testSession: null, activeSession: null, callCapture: track() }), true, "a call captures (suppression off)");
  assert.equal(micTestInterrupted({ ownsSession: true, testSession: null, activeSession: null, callCapture: track("ended") }), false);
  assert.equal(micTestInterrupted({ ownsSession: false, testSession: null, activeSession: 2, callCapture: track() }), false, "clone mode runs during the call");

  // Raw fallback re-capture: the registry keeps knowing the call's capture.
  _resetVoiceCaptures();
  const oldRaw = track();
  registerVoiceCapture(stream(oldRaw));
  const fresh = track();
  replaceVoiceCapture(oldRaw, fresh);
  oldRaw.readyState = "ended";
  assert.equal(liveVoiceCaptureTrack(), fresh, "the re-capture is the call capture");
  // Only a known call capture can be replaced (the mic test's capture is not one).
  _resetVoiceCaptures();
  replaceVoiceCapture(track(), track());
  assert.equal(hasLiveVoiceCapture(), false);
  _resetVoiceCaptures();
}

console.log("voiceCaptureRegistry selftest ok");
