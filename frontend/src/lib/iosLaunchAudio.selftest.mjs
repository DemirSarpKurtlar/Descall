// iPhone (29 Nov 2026 owner's report): opening Descall paused another app's Picture in Picture
// video, and the launch splash held the sign-in screen for its whole animation.
//   - Native: the idle category is .ambient (DescallLaunchLogic.idleAudio, tested in Swift by
//     ios/selftest/launch/main.swift), set at launch and again right before the splash video.
//   - Web: a finished voice session gives the audio session type back to WebKit ("auto"), so
//     later message sounds do not start the non-mixable voice category.
// node src/lib/iosLaunchAudio.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const ios = join(here, "..", "..", "ios", "App", "App");
const read = (f) => readFileSync(join(ios, f), "utf8");

// ── web: voice claim and release ───────────────────────────────────────────
const fakeSession = { type: "auto" };
globalThis.navigator ??= {};
Object.defineProperty(globalThis.navigator, "audioSession", { value: fakeSession, configurable: true });
const { audioSessionTypeAfterVoice, claimVoiceAudioSession, releaseVoiceAudioSession } = await import("./voiceProfile.js");
assert.equal(audioSessionTypeAfterVoice("play-and-record"), "auto");
for (const other of ["auto", "ambient", "playback", "transient", "transient-solo", undefined, null]) {
  assert.equal(audioSessionTypeAfterVoice(other), null, `${other}: not ours to change`);
}
claimVoiceAudioSession();
assert.equal(fakeSession.type, "play-and-record", "a call claims the voice type before getUserMedia");
releaseVoiceAudioSession();
assert.equal(fakeSession.type, "auto", "and gives it back when the call ends");
fakeSession.type = "playback";
releaseVoiceAudioSession();
assert.equal(fakeSession.type, "playback", "media playback type left alone");
Object.defineProperty(globalThis.navigator, "audioSession", { value: undefined, configurable: true });
assert.doesNotThrow(() => releaseVoiceAudioSession(), "browsers without the API");

const wake = readFileSync(join(here, "callWakeLock.js"), "utf8");
assert.match(wake.slice(wake.indexOf("export function releaseCallWakeLock")), /releaseVoiceAudioSession\(\)/, "call end releases the voice type");
const ns = readFileSync(join(here, "noiseSuppression.js"), "utf8");
const dispose = ns.slice(ns.indexOf("export function disposeNoiseSuppressionSession"), ns.indexOf("/** Sync mute flag"));
assert.match(dispose, /if \(stopRaw && rawStream\) \{[\s\S]*releaseVoiceAudioSession\(\);[\s\S]*\}/, "microphone off releases the voice type");
const am = readFileSync(join(here, "audioManager.js"), "utf8");
assert.match(am, /lazy = isNativeAndroid\(\) \|\| isNativeIOS\(\)/, "iOS app: sounds load on first play, not during the first paint");

// ── native: idle audio at launch and before the splash video ───────────────
const app = read("AppDelegate.swift");
const launch = app.slice(app.indexOf("didFinishLaunchingWithOptions"));
assert.ok(launch.indexOf("Self.useIdleAudioSession()") >= 0 && launch.indexOf("Self.useIdleAudioSession()") < launch.indexOf("DescallCallManager.shared.start()"), "idle category before anything else at launch");
assert.match(app, /DescallLaunchLogic\.idleAudio\(currentCategory: session\.category\.rawValue, callActive: callActive\) == \.ambient/, "the pure decision is what AppDelegate applies");
assert.match(app, /try session\.setCategory\(\.ambient, mode: \.default, options: \[\]\)/, "ambient, no activation");
assert.doesNotMatch(app, /setActive\(true/, "launch never activates the session");
const bridge = read("DescallBridgeViewController.swift");
const show = bridge.slice(bridge.indexOf("private func showLaunchOverlay"), bridge.indexOf("func webAppDidPaint"));
assert.ok(show.indexOf("AppDelegate.useIdleAudioSession()") >= 0 && show.indexOf("AppDelegate.useIdleAudioSession()") < show.indexOf("splash.start(mode: mode)"), "idle category again right before the splash video plays");
assert.match(bridge, /player\.isMuted = true[\s\S]*playImmediately\(atRate: DescallLaunchLogic\.animationRate\)/, "silent one-shot at the faster rate");
assert.match(bridge, /DescallLaunchLogic\.splashMode\(/, "animation only on the first launch of a build");
assert.match(bridge, /DescallLaunchLogic\.shouldHide\(/, "fades as soon as the app painted");
assert.doesNotMatch(bridge, /onOneShotFinished/, "no longer waits for the whole one-shot");
// Calls still deactivate with notifyOthersOnDeactivation when they end.
assert.match(read("CallKeepAlivePlugin.swift"), /setActive\(false, options: \[\.notifyOthersOnDeactivation\]\)/);
// The pure Swift file is in the app target and has its selftest.
const pbx = readFileSync(join(ios, "..", "App.xcodeproj", "project.pbxproj"), "utf8");
assert.match(pbx, /DescallLaunchLogic\.swift in Sources \*\/ = \{isa = PBXBuildFile/);
assert.ok(readFileSync(join(here, "..", "..", "ios", "selftest", "launch", "main.swift"), "utf8").includes("DescallLaunchLogic"));
const logic = read("DescallLaunchLogic.swift");
assert.doesNotMatch(logic, /^import (UIKit|AVFoundation)/m, "pure: Foundation only");

console.log("iosLaunchAudio selftest ok");
