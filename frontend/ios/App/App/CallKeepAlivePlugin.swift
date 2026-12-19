import Foundation
import Capacitor
import AVFoundation

/// iOS counterpart of the Android CallKeepAlive foreground service.
///
/// Android keeps the WebView alive with a microphone/mediaPlayback foreground
/// service. iOS has no equivalent service. An active AVAudioSession in
/// .playAndRecord, plus the audio background mode, is what keeps an in-progress
/// WebRTC call running when the app is backgrounded.
///
/// DM calls with CallKit (DescallCallManager, since 2.9.133) skip this plugin:
/// CallKit activates the audio session for them. It is still used for group /
/// server voice, and for DM calls where CallKit isn't available (mainland China).
@objc(CallKeepAlivePlugin)
public class CallKeepAlivePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "CallKeepAlivePlugin"
    public let jsName = "CallKeepAlive"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
    ]

    private var sessionActive = false

    /// Wired headphones, Bluetooth, car, AirPlay, USB — leave those alone.
    private static func hasExternalAudio(_ session: AVAudioSession) -> Bool {
        let externalOut: [AVAudioSession.Port] = [
            .headphones, .bluetoothHFP, .bluetoothA2DP, .bluetoothLE, .carAudio, .airPlay, .usbAudio,
        ]
        if session.currentRoute.outputs.contains(where: { externalOut.contains($0.portType) }) { return true }
        let externalIn: [AVAudioSession.Port] = [.headsetMic, .bluetoothHFP, .bluetoothLE, .usbAudio, .carAudio]
        return session.availableInputs?.contains { externalIn.contains($0.portType) } ?? false
    }

    @objc func start(_ call: CAPPluginCall) {
        // preserveCategory (DM calls): when WebKit's getUserMedia already put the
        // session in .playAndRecord, leave its category/mode alone — re-setting it
        // mid-capture tears down WebKit's capture unit (silent microphone).
        let preserveCategory = call.getBool("preserveCategory") ?? false
        DispatchQueue.main.async {
            let session = AVAudioSession.sharedInstance()
            do {
                if !(preserveCategory && session.category == .playAndRecord) {
                    // playAndRecord + voiceChat + loudspeaker. Re-setting the
                    // category while WebKit is already capturing (preserveCategory)
                    // tears the audio unit down, so that path only overrides the port.
                    try session.setCategory(
                        .playAndRecord,
                        mode: .voiceChat,
                        options: [.allowBluetooth, .defaultToSpeaker]
                    )
                    AppDelegate.allowHapticsWhileRecording(session)
                }
                try session.setActive(true)
                if !Self.hasExternalAudio(session) {
                    try session.overrideOutputAudioPort(.speaker)
                }
                self.sessionActive = true
                call.resolve()
            } catch {
                call.reject("Failed to start call audio session: \(error.localizedDescription)")
            }
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.sessionActive else {
                call.resolve()
                return
            }
            do {
                try AVAudioSession.sharedInstance().setActive(false, options: [.notifyOthersOnDeactivation])
                self.sessionActive = false
                call.resolve()
            } catch {
                self.sessionActive = false
                call.reject("Failed to stop call audio session: \(error.localizedDescription)")
            }
        }
    }
}
