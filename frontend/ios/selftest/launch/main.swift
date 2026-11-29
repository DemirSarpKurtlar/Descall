// Linux/macOS selftest for ios/App/App/DescallLaunchLogic.swift.
//   swiftc -o /tmp/ll App/App/DescallLaunchLogic.swift selftest/launch/main.swift && /tmp/ll
import Foundation

var failures = 0
func check(_ ok: Bool, _ what: String, line: Int = #line) {
    if !ok { failures += 1; print("FAIL line \(line): \(what)") }
}
typealias L = DescallLaunchLogic

// The raw values are AVFoundation's (AVAudioSession.Category.*.rawValue).
check(L.categoryAmbient == "AVAudioSessionCategoryAmbient", "ambient raw value")
check(L.categorySoloAmbient == "AVAudioSessionCategorySoloAmbient", "solo ambient raw value")
check(L.categoryPlayAndRecord == "AVAudioSessionCategoryPlayAndRecord", "play and record raw value")

// Idle (launch, splash video): the non-mixable system default becomes ambient.
check(L.idleAudio(currentCategory: L.categorySoloAmbient, callActive: false) == .ambient, "launch default -> ambient (PiP keeps playing)")
check(L.idleAudio(currentCategory: "", callActive: false) == .ambient, "unset category -> ambient")
check(L.idleAudio(currentCategory: L.categoryAmbient, callActive: false) == .keep, "already ambient")
// Never on top of a call or media the web app plays.
check(L.idleAudio(currentCategory: L.categoryPlayAndRecord, callActive: false) == .keep, "a CallKit call answered before launch keeps its category")
check(L.idleAudio(currentCategory: L.categorySoloAmbient, callActive: true) == .keep, "an active call: hands off")
check(L.idleAudio(currentCategory: L.categoryPlayback, callActive: false) == .keep, "WebKit media playback keeps its category")
check(L.idleAudio(currentCategory: "AVAudioSessionCategoryRecord", callActive: false) == .keep, "anything else is left alone")

// Splash: animated once per build, still on every other launch.
check(L.splashMode(reduceMotion: false, hasVideo: true, build: "4.2.3 (412)", lastAnimatedBuild: nil) == .animated, "first launch after install animates")
check(L.splashMode(reduceMotion: false, hasVideo: true, build: "4.2.3 (412)", lastAnimatedBuild: "4.2.2 (411)") == .animated, "first launch after an update animates")
check(L.splashMode(reduceMotion: false, hasVideo: true, build: "4.2.3 (412)", lastAnimatedBuild: "4.2.3 (412)") == .still, "warm start: still tile")
check(L.splashMode(reduceMotion: true, hasVideo: true, build: "4.2.3 (412)", lastAnimatedBuild: nil) == .still, "Reduce Motion: still")
check(L.splashMode(reduceMotion: false, hasVideo: false, build: "4.2.3 (412)", lastAnimatedBuild: nil) == .still, "no video asset: still")
check(L.splashMode(reduceMotion: false, hasVideo: true, build: "", lastAnimatedBuild: nil) == .still, "unknown build: still")

// Animation length: the 3.8 s one-shot at 2x, capped.
check(abs(L.animatedLength(oneShotSeconds: 3.8) - 1.9) < 0.001, "3.8 s plays in 1.9 s")
check(L.animatedLength(oneShotSeconds: 12) == L.animatedHoldCap, "long clips capped")
check(L.animatedLength(oneShotSeconds: 0) == 0 && L.animatedLength(oneShotSeconds: .nan) == 0, "bad duration -> 0")
check(L.animatedLength(oneShotSeconds: 3.8) <= 2.0, "never holds a painted app more than 2 s")

// When the splash may fade.
check(!L.shouldHide(elapsed: 0.3, appPainted: false, minimum: 0), "not before the app painted")
check(L.shouldHide(elapsed: 0.3, appPainted: true, minimum: 0), "still: right when the app painted")
check(!L.shouldHide(elapsed: 1.0, appPainted: true, minimum: 1.9), "animated: the morph finishes first")
check(L.shouldHide(elapsed: 1.9, appPainted: true, minimum: 1.9), "animated: then fades")
check(L.shouldHide(elapsed: L.fallback, appPainted: false, minimum: 1.9), "fallback when the page never paints")
check(!L.shouldHide(elapsed: L.fallback - 0.1, appPainted: false, minimum: 0), "not before the fallback")
check(L.fadeDuration <= 0.3 && L.pollInterval <= 0.1, "short fade, fast poll")
// Before: the 3.8 s one-shot always played to the end, then polled every 0.25 s, then a 0.35 s fade.
let before = 3.8 + 0.25 + 0.35
let warm = 0.0 + L.pollInterval + L.fadeDuration
check(warm < 0.5 && before - warm > 3.5, "warm start overhead \(warm) s (was at least \(before) s)")

if failures > 0 { print("launch logic selftest FAILED (\(failures))"); exit(1) }
print("launch logic selftest ok")
