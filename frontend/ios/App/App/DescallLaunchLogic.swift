import Foundation

/// Launch decisions with no UIKit / AVFoundation in them, so the Linux selftest
/// (selftest/launch/main.swift) can run them:
///   - the audio session category while the app is idle (launch, splash video),
///   - how the launch splash plays and when it may fade into the web app.
///
/// 29 Nov 2026 (owner's report): opening Descall paused a video playing in
/// Picture in Picture. The launch splash played its (silent) MP4 with AVPlayer
/// while the shared session still had the system default category, SoloAmbient,
/// which is not mixable: starting playback activated it and interrupted the
/// other app. The same report: the morphing logo held the sign-in screen back
/// for the whole 3.8 s one-shot on every launch.
enum DescallLaunchLogic {

    // MARK: - Audio session while idle

    /// AVAudioSession.Category raw values (the selftest has no AVFoundation).
    static let categoryAmbient = "AVAudioSessionCategoryAmbient"
    static let categorySoloAmbient = "AVAudioSessionCategorySoloAmbient"
    static let categoryPlayback = "AVAudioSessionCategoryPlayback"
    static let categoryPlayAndRecord = "AVAudioSessionCategoryPlayAndRecord"

    enum IdleAudio: Equatable {
        /// Leave the session as it is (a call, or media the web app is playing, owns it).
        case keep
        /// Set .ambient (mixes with other apps, never interrupts them). No activation.
        case ambient
    }

    /// The category to use while nothing in Descall needs audio: at launch and
    /// right before the splash video starts. Only the system default (or an
    /// unset category) is replaced; .playAndRecord (a CallKit call answered on
    /// the lock screen before the app opened) and .playback (WebKit playing
    /// media) are never touched. The voice categories are set later, only when
    /// a call or a voice channel starts (DescallCallManager, CallKeepAlivePlugin,
    /// WebKit's getUserMedia), and those deactivate with
    /// .notifyOthersOnDeactivation when it ends.
    static func idleAudio(currentCategory: String, callActive: Bool) -> IdleAudio {
        if callActive { return .keep }
        switch currentCategory {
        case categorySoloAmbient, "": return .ambient
        default: return .keep
        }
    }

    // MARK: - Launch splash

    enum SplashMode: Equatable {
        /// The one-shot logo animation (sped up), then the loop if the web app is not up yet.
        case animated
        /// The finished logo tile, still. Fades as soon as the web app painted.
        case still
    }

    /// The animation plays once per installed build (first launch after an
    /// install or an update). Every other launch is a warm start for the user:
    /// the still tile, gone as soon as the app has painted. Reduce Motion or a
    /// missing video: always still.
    static func splashMode(reduceMotion: Bool, hasVideo: Bool, build: String, lastAnimatedBuild: String?) -> SplashMode {
        if reduceMotion || !hasVideo { return .still }
        if build.isEmpty { return .still }
        return lastAnimatedBuild == build ? .still : .animated
    }

    /// One-shot playback rate: the 3.8 s Konsept 2 morph plays in 1.9 s.
    static let animationRate: Float = 2.0
    /// Longest the animated splash may hold a painted app.
    static let animatedHoldCap: TimeInterval = 2.0
    /// Cross-fade into the app.
    static let fadeDuration: TimeInterval = 0.25
    /// How often the native side checks whether the web app painted (the web
    /// page also posts a message, this is the fallback).
    static let pollInterval: TimeInterval = 0.1
    /// Never leave the splash up longer than this (page load stalled or failed).
    static let fallback: TimeInterval = 8

    /// Seconds the animated one-shot is on screen at `animationRate`.
    static func animatedLength(oneShotSeconds: Double) -> TimeInterval {
        guard oneShotSeconds.isFinite, oneShotSeconds > 0 else { return 0 }
        return min(animatedHoldCap, oneShotSeconds / Double(animationRate))
    }

    /// May the splash fade out now? `minimum` is `animatedLength` for the
    /// animated mode and 0 for the still one.
    static func shouldHide(elapsed: TimeInterval, appPainted: Bool, minimum: TimeInterval) -> Bool {
        if elapsed >= fallback { return true }
        guard appPainted else { return false }
        return elapsed >= max(0, minimum)
    }
}
