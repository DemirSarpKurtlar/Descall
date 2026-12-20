/**
 * 4.2.1: nothing asks for the microphone before the user asks for it.
 *
 * A brand-new iOS user (4.1.4, no call yet) wrote "Mikrofona izin veriyorum".
 * The microphone may only be requested by an explicit action: starting or
 * answering a call, joining voice, recording a voice note, the voice settings
 * test, a screen share or a clip. This test pins every getUserMedia call site
 * to that list (a new one fails until it is reviewed here) and checks that the
 * start-up paths (boot, App shell, Başla panosu / onboarding, Descall+ audio
 * bridge) never capture.
 * Run: node frontend/src/lib/micStartup.selftest.mjs
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { shouldProbeMicForLabels } from "./voiceCaptureRegistry.js";

const src = join(dirname(fileURLToPath(import.meta.url)), "..");
const rel = (p) => relative(src, p).split("\\").join("/");

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(js|jsx|mjs)$/.test(name) && !/\.(selftest|test)\./.test(name)) out.push(p);
  }
  return out;
}

/** Source without comments (enough for call-site matching). */
function code(file) {
  return readFileSync(file, "utf8")
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
}

const CAPTURE = /getUserMedia\s*(\?\.)?\s*\(|getUserMedia:\s*async/;

// file -> the user action that captures there.
const ALLOWED = {
  "components/settings/v4/VoiceTab.jsx": "Settings > Voice: the mic test button, the camera preview button; device labels on the web only while the Voice tab is open",
  "hooks/useCall.js": "DM call: start / answer / camera / device switch",
  "hooks/useGroupCall.js": "group call: start / answer / join / camera / device switch",
  "hooks/useVoiceRecorder.js": "voice note (draft A): start() from the composer's Mic button / its retry, continueRecording() from Devam et",
  "hooks/useServerVoice.js": "server voice: join / unmute / camera / device switch",
  "lib/cameraFacing.js": "camera flip in a call (getUserMedia is injected)",
  "lib/iosCallMic.js": "iOS call microphone recovery during a call (injected)",
  "lib/noiseSuppression.js": "acquireVoiceMicStream, called by the call / voice hooks above",
  "lib/voiceMicError.js": "the toast's Allow button after a refused capture",
  "lib/webrtcScreenShare.js": "screen share (desktop capture)",
  "premium/gaming/instantClip.js": "Descall+ instant clip (desktop capture)",
  "premium/ui/PremiumAudioKit.jsx": "Descall+ noise gate test button (useMicTestStream)",
  "components/stories/useStoryCamera.js": "story composer: the Kamerayı aç / shutter / flip tap (the mic only when Video recording starts)",
  "components/servers/voiceLink/VoiceLinkLanding.jsx": "voice link card: the mic test row's tap (startMicTest)",
};

const files = walk(src);
const callers = files.filter((f) => CAPTURE.test(code(f))).map(rel).sort();
for (const f of callers) {
  assert.ok(ALLOWED[f], `${f} calls getUserMedia: add it to ALLOWED with the user action that triggers it, or remove the call`);
}
for (const f of Object.keys(ALLOWED)) {
  assert.ok(callers.includes(f), `${f} no longer captures: drop it from ALLOWED`);
}

// Start-up paths never capture, directly or through the voice helpers.
const STARTUP = [
  "main.jsx",
  "App.jsx",
  "i18n/boot.js",
  "premium/usePremiumAudioBridge.js",
  ...files.map(rel).filter((f) => f.startsWith("components/onboarding/")),
];
const STARTUP_CAPTURE = /getUserMedia|acquireVoiceMicStream|useMicTestStream|startMicTest|startRecording/;
for (const f of STARTUP) {
  assert.ok(!STARTUP_CAPTURE.test(code(join(src, f))), `${f} must not request the microphone at start-up`);
}
assert.ok(STARTUP.some((f) => f.startsWith("components/onboarding/")), "onboarding (Başla panosu) files are covered");

// Voice note: only the Mic button (and the toast's retry) starts a recording, and
// only Devam et adds to one. The composer never captures itself (useVoiceRecorder does).
const composer = code(join(src, "components/chat/MessageComposer.jsx"));
assert.ok(!CAPTURE.test(composer), "MessageComposer does not call getUserMedia itself");
const starts = composer.match(/startRecording(Ref\.current\?\.)?\(\)/g) || [];
assert.equal(starts.length, 2, "startRecording(): the Mic button's onClick and the Allow retry");
assert.match(composer, /onClick=\{\(\) => \{\s*if \(!canVoiceHere\) \{[\s\S]*?startRecording\(\);/, "the Mic button");
assert.equal((composer.match(/voice\.start\(/g) || []).length, 1, "voice.start(): only inside startRecording");
assert.equal((composer.match(/voice\.continueRecording\(/g) || []).length, 1, "voice.continueRecording(): only inside continueRecording");
assert.match(composer, /onContinue=\{continueRecording\}/, "Devam et is the only caller of continueRecording");
const recorder = code(join(src, "hooks/useVoiceRecorder.js"));
assert.equal((recorder.match(/getUserMedia\s*\(/g) || []).length, 1, "one capture: beginSegment");
assert.match(recorder, /const beginSegment = useCallback\(async \(seq\) => \{[\s\S]*?getUserMedia\(/, "getUserMedia lives in beginSegment");
assert.equal((recorder.match(/beginSegment\(/g) || []).length, 2, "beginSegment(): from start() and continueRecording() only");
assert.match(recorder, /const start = useCallback\(\(ctx\) => \{[\s\S]*?beginSegment\(next\.seq\)/);
assert.match(recorder, /const continueRecording = useCallback\(\(ctx\) => \{[\s\S]*?beginSegment\(next\.seq\)/);
assert.ok(!/useEffect\([^)]*beginSegment/.test(recorder), "no effect starts a capture");

// Voice settings (components/settings/v4/VoiceTab.jsx, rendered only for the "voice" case of
// UserPanel): devices are listed only while the tab is shown, the mic test only on its button,
// the camera only on the preview button; leaving the tab stops everything it started.
const userPanel = code(join(src, "components/layout/UserPanel.jsx"));
assert.ok(!CAPTURE.test(userPanel), "UserPanel no longer captures itself");
assert.match(userPanel, /case "voice":[\s\S]{0,400}<VoiceTab\s+active=\{showDetail\}/, "VoiceTab is the voice case, inactive on the phone menu");
const panel = code(join(src, "components/settings/v4/VoiceTab.jsx"));
assert.match(panel, /if \(!active\) \{\s*stopMicTest\(\);\s*stopCamera\(\);\s*stopTestSound\(\);\s*return undefined;\s*\}\s*refreshDevices\(\);/);
assert.match(panel, /useEffect\(\(\) => \(\) => \{\s*stopMicTest\(\);\s*stopCamera\(\);\s*stopTestSound\(\);\s*\}/, "unmount (tab change, Settings closed) stops every stream");
assert.equal((panel.match(/startMicTest\b/g) || []).length, 2, "startMicTest: defined once, used by its button only");
assert.match(panel, /onClick=\{startMicTest\}/);
const camStarts = panel.match(/startCamera\b/g) || [];
assert.equal(camStarts.length, 4, "startCamera: defined, its button, the device-switch restart and that effect's deps");
assert.match(panel, /onClick=\{startCamera\}/);
assert.match(panel, /if \(camStreamRef\.current\) void startCamera\(\);/, "a device switch restarts only a preview that is already on");
const gumSites = panel.match(/getUserMedia\s*\(/g) || [];
assert.equal(gumSites.length, 2, "two captures: the web label probe and the camera preview's ask()");
// The label probe never runs in the iOS app or during a call.
assert.equal(shouldProbeMicForLabels({ devices: [{ kind: "audioinput", label: "" }], nativeIos: true }), false);
assert.equal(shouldProbeMicForLabels({ devices: [{ kind: "audioinput", label: "" }], liveCapture: true }), false);
assert.equal(shouldProbeMicForLabels({ devices: [{ kind: "audioinput", label: "Mic" }] }), false);

// Descall+ noise gate: the test stream is off until its button turns it on.
const gate = code(join(src, "premium/settings/noise_gate.jsx"));
assert.match(gate, /const \[testing, setTesting\] = useState\(false\);\s*const \{ stream, error \} = useMicTestStream\(testing,/);

// iOS shell: the web view's media capture answer is the app's own (granted for the
// bundled page only, never a WebKit prompt), installed before the page can capture.
const ios = join(src, "..", "ios");
const bridgeVc = readFileSync(join(ios, "App", "App", "DescallBridgeViewController.swift"), "utf8");
assert.match(bridgeVc, /override open func viewDidLoad\(\) \{\s*super\.viewDidLoad\(\)\s*installMediaCapturePolicy\(\)/);
assert.match(bridgeVc, /webView\.uiDelegate = proxy/);
assert.match(bridgeVc, /decisionHandler\(decision == \.grant \? \.grant : \.deny\)/);
assert.ok(!/decisionHandler\(\.prompt\)/.test(bridgeVc), "never a second (WebKit) microphone prompt");
assert.match(bridgeVc, /override func forwardingTarget\(for aSelector: Selector!\) -> Any\?/, "everything else still reaches Capacitor's delegate");
const pbx = readFileSync(join(ios, "App", "App.xcodeproj", "project.pbxproj"), "utf8");
assert.equal(pbx.split("\n").filter((l) => l.includes("DescallMediaCaptureLogic.swift")).length, 4, "logic file is in the App target (build file, file ref, group, sources)");
const iosCi = readFileSync(join(src, "..", "..", ".github", "workflows", "ios-build-check.yml"), "utf8");
assert.match(iosCi, /App\/App\/DescallMediaCaptureLogic\.swift selftest\/mediacapture\/main\.swift/);
const display = readFileSync(join(ios, "App", "App", "DescallDisplayPlugin.swift"), "utf8");
for (const m of ["getMicrophonePermission", "openAppSettings"]) {
  assert.match(display, new RegExp(`CAPPluginMethod\\(name: "${m}"`), `DescallDisplay.${m} is exposed`);
}

{
  // Voice link card (voice-link draft A): one capture, inside startMicTest, which only the row's onClick calls.
  const landing = code(join(src, "components/servers/voiceLink/VoiceLinkLanding.jsx"));
  assert.equal((landing.match(/getUserMedia\s*\(/g) || []).length, 1, "voice link card: one capture");
  assert.match(landing, /const startMicTest = useCallback\(async \(\) => \{[\s\S]*?getUserMedia\(/, "voice link card: getUserMedia lives in startMicTest");
  assert.match(landing, /onClick=\{mic\.startMicTest\}/, "voice link card: the mic test starts from a tap");
  assert.doesNotMatch(landing, /useEffect\([^)]*startMicTest\(\)/, "voice link card: never captures from an effect");
}

console.log(`micStartup.selftest.mjs: ok (${callers.length} capture sites, ${STARTUP.length} start-up files)`);
