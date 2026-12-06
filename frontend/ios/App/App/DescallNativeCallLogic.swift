import Foundation

/// Pure helpers for the native CallKit answer path (DescallNativeCall).
/// Foundation only, no UIKit / WebRTC, so it compiles and is unit-tested on
/// Linux too (scripts/swift-selftest: NativeCallLogicSelftest.swift).
enum DescallNativeCallLogic {

    // MARK: - Socket.IO v4 / Engine.IO v4 framing (websocket transport)

    enum Packet: Equatable {
        /// Engine.IO open: "0{...}" (ping interval in ms).
        case open(pingIntervalMs: Int)
        /// Socket.IO CONNECT ack for the default namespace: "40{...}".
        case connected
        /// Socket.IO CONNECT_ERROR: "44{"message":...}".
        case connectError(String)
        /// Engine.IO ping "2" (we answer "3").
        case ping
        /// Socket.IO EVENT: 42[name, payload] or 42<ackId>[name, payload].
        case event(name: String, payloadJSON: String)
        /// Engine.IO close "1" or Socket.IO DISCONNECT "41".
        case disconnect
        case other
    }

    static func parse(_ text: String) -> Packet {
        guard let first = text.first else { return .other }
        switch first {
        case "0":
            let json = String(text.dropFirst())
            let obj = jsonObject(json) as? [String: Any]
            let ms = (obj?["pingInterval"] as? NSNumber)?.intValue ?? 25_000
            return .open(pingIntervalMs: ms)
        case "1":
            return .disconnect
        case "2":
            return .ping
        case "4":
            let rest = text.dropFirst()
            guard let kind = rest.first else { return .other }
            switch kind {
            case "0": return .connected
            case "1": return .disconnect
            case "4":
                let obj = jsonObject(String(rest.dropFirst())) as? [String: Any]
                return .connectError((obj?["message"] as? String) ?? "connect_error")
            case "2":
                var body = rest.dropFirst()
                // Optional ack id (digits) before the JSON array.
                while let c = body.first, c.isNumber { body = body.dropFirst() }
                guard let array = jsonObject(String(body)) as? [Any],
                      let name = array.first as? String else { return .other }
                let payload: Any = array.count > 1 ? array[1] : [String: Any]()
                return .event(name: name, payloadJSON: jsonString(payload) ?? "{}")
            default:
                return .other
            }
        default:
            return .other
        }
    }

    static func connectFrame(auth: [String: Any]) -> String {
        "40" + (jsonString(auth) ?? "{}")
    }

    static func eventFrame(_ name: String, _ payload: [String: Any]) -> String? {
        guard let body = jsonString([name, payload]) else { return nil }
        return "42" + body
    }

    /// https://host[:port] → wss://host[:port]/socket.io/?EIO=4&transport=websocket
    static func socketURL(apiBase: String) -> URL? {
        guard var comps = URLComponents(string: apiBase), let scheme = comps.scheme?.lowercased() else { return nil }
        comps.scheme = scheme == "http" ? "ws" : "wss"
        comps.path = "/socket.io/"
        comps.queryItems = [URLQueryItem(name: "EIO", value: "4"), URLQueryItem(name: "transport", value: "websocket")]
        return comps.url
    }

    static let productionApiBase = "https://des-call.onrender.com"

    /// API origin from the VoIP push statusUrl (same backend that rang us),
    /// else production. Only https origins are accepted.
    static func apiBase(statusUrl: String) -> String {
        guard let url = URL(string: statusUrl), url.scheme?.lowercased() == "https", let host = url.host, !host.isEmpty else {
            return productionApiBase
        }
        if let port = url.port { return "https://\(host):\(port)" }
        return "https://\(host)"
    }

    // MARK: - ICE servers (/api/webrtc/ice-config)

    struct IceServer: Equatable {
        var urls: [String]
        var username: String?
        var credential: String?
    }

    static let defaultIceServers = [
        IceServer(urls: ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"], username: nil, credential: nil),
    ]

    static func iceServers(fromJSON data: Data) -> [IceServer] {
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let list = obj["iceServers"] as? [Any] else { return [] }
        var out: [IceServer] = []
        for entry in list {
            guard let dict = entry as? [String: Any] else { continue }
            var urls: [String] = []
            if let one = dict["urls"] as? String { urls = [one] }
            if let many = dict["urls"] as? [Any] { urls = many.compactMap { $0 as? String } }
            urls = urls.filter { u in
                let l = u.lowercased()
                return l.hasPrefix("stun:") || l.hasPrefix("turn:") || l.hasPrefix("turns:")
            }
            if urls.isEmpty { continue }
            out.append(IceServer(urls: urls, username: dict["username"] as? String, credential: dict["credential"] as? String))
        }
        return out
    }

    /// How long a fetched ICE list may be reused: half the server's ttlSeconds, capped at `fallback`,
    /// never below 60 s. Without a ttl (old server / error) the fallback applies.
    static func iceCacheValidity(fromJSON data: Data?, fallback: TimeInterval) -> TimeInterval {
        guard let data = data,
              let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let ttl = (obj["ttlSeconds"] as? NSNumber)?.doubleValue, ttl > 0 else { return fallback }
        return max(60, min(fallback, ttl / 2))
    }

    static func iceCacheUsable(cachedAt: Date, validFor: TimeInterval, now: Date) -> Bool {
        now.timeIntervalSince(cachedAt) < validFor
    }

    /// ice-config request timeout. A lock-screen answer wakes the radio; 6 s timed out in production.
    static let iceFetchTimeout: TimeInterval = 10
    /// Background TURN fetches after a first fetch without TURN (seconds after the previous try).
    static let turnRetryDelays: [TimeInterval] = [3, 8, 20]

    static func hasTurn(_ servers: [IceServer]) -> Bool {
        servers.contains { $0.urls.contains { $0.lowercased().hasPrefix("turn") } }
    }

    // MARK: - Opus (same voice profile as src/lib/voiceProfile.js opusFmtp)

    /// Mono fullband voice: in-band FEC on, DTX on, 48 kb/s average cap, VBR, 20 ms ptime (10 ms min), 48 kHz playback/capture.
    static let voiceOpusParams: [(String, String)] = [
        ("minptime", "10"),
        ("ptime", "20"),
        ("maxplaybackrate", "48000"),
        ("sprop-maxcapturerate", "48000"),
        ("useinbandfec", "1"),
        ("usedtx", "1"),
        ("stereo", "0"),
        ("sprop-stereo", "0"),
        ("maxaveragebitrate", "48000"),
        ("cbr", "0"),
    ]

    static func tuneOpusSdp(_ sdp: String) -> String {
        let nl = sdp.contains("\r\n") ? "\r\n" : "\n"
        let lines = sdp.components(separatedBy: nl)
        var opusPts = Set<String>()
        for line in lines {
            if let pt = payloadType(line, prefix: "a=rtpmap:"), line.lowercased().contains("opus/48000") { opusPts.insert(pt) }
        }
        if opusPts.isEmpty { return sdp }
        var out: [String] = []
        var hasFmtp = Set<String>()
        for (index, line) in lines.enumerated() {
            if let pt = payloadType(line, prefix: "a=fmtp:"), opusPts.contains(pt) {
                let existing = line.split(separator: " ", maxSplits: 1).dropFirst().first.map(String.init) ?? ""
                out.append("a=fmtp:\(pt) \(mergeFmtp(existing))")
                hasFmtp.insert(pt)
                continue
            }
            out.append(line)
            if let pt = payloadType(line, prefix: "a=rtpmap:"), opusPts.contains(pt), !hasFmtp.contains(pt) {
                let later = lines[(index + 1)...].contains { $0.hasPrefix("a=fmtp:\(pt) ") }
                if !later {
                    out.append("a=fmtp:\(pt) \(mergeFmtp(""))")
                    hasFmtp.insert(pt)
                }
            }
        }
        return out.joined(separator: nl)
    }

    private static func payloadType(_ line: String, prefix: String) -> String? {
        guard line.hasPrefix(prefix) else { return nil }
        let rest = line.dropFirst(prefix.count)
        let digits = rest.prefix { $0.isNumber }
        return digits.isEmpty ? nil : String(digits)
    }

    static func mergeFmtp(_ existing: String) -> String {
        var keys: [String] = []
        var map: [String: String] = [:]
        for part in existing.split(separator: ";") {
            let kv = part.split(separator: "=", maxSplits: 1).map { $0.trimmingCharacters(in: .whitespaces) }
            guard kv.count == 2, !kv[0].isEmpty else { continue }
            if map[kv[0]] == nil { keys.append(kv[0]) }
            map[kv[0]] = kv[1]
        }
        for (k, v) in voiceOpusParams {
            if map[k] == nil { keys.append(k) }
            map[k] = v
        }
        return keys.map { "\($0)=\(map[$0] ?? "")" }.joined(separator: ";")
    }

    // MARK: - Setup timeline (time-to-audio)

    /// Milestones since the VoIP push, in ms. Non-personal; logged and kept
    /// for diagnostics (UserDefaults "descall.nativeCallMetrics").
    struct Timeline {
        private(set) var start: TimeInterval
        private(set) var marks: [String: Int] = [:]
        private(set) var order: [String] = []

        init(start: TimeInterval) { self.start = start }

        mutating func mark(_ name: String, at now: TimeInterval) {
            guard marks[name] == nil else { return }
            marks[name] = max(0, Int(((now - start) * 1000).rounded()))
            order.append(name)
        }

        func ms(_ name: String) -> Int? { marks[name] }

        /// Answer → first remote audio packet: the wait the user hears.
        var answerToAudioMs: Int? {
            guard let a = marks["answered"], let b = marks["firstAudio"] else { return nil }
            return max(0, b - a)
        }

        var summary: String {
            order.map { "\($0)=\(marks[$0] ?? 0)" }.joined(separator: " ")
        }

        var dictionary: [String: Any] {
            var d: [String: Any] = [:]
            for (k, v) in marks { d[k] = v }
            if let x = answerToAudioMs { d["answerToAudioMs"] = x }
            return d
        }
    }

    // MARK: - Telemetry (3.0.0 A0)

    /// Aggregate `call:telemetry` payload for a natively answered call: the
    /// timeline marks plus fixed tags. No ids, names or uuids.
    static func telemetry(_ t: Timeline, video: Bool, result: String, turn: Bool, remoteIce: Int? = nil, iceReplay: Int? = nil) -> [String: Any] {
        var d = t.dictionary
        // 27 Nov 2026: caller candidates this phone received (0 = ICE could never connect).
        if let n = remoteIce { d["remoteIce"] = max(0, n) }
        if let n = iceReplay, n > 0 { d["iceReplay"] = n }
        d["kind"] = "dm"
        d["direction"] = "incoming"
        d["path"] = "native"
        d["entry"] = "callkit"
        d["push"] = "voip"
        d["platform"] = "ios-app"
        d["callType"] = video ? "video" : "voice"
        d["result"] = result
        d["turn"] = turn
        if let a = t.ms("answered"), let v = t.ms("mediaVerified") { d["mediaVerifiedMs"] = max(0, v - a) }
        return d
    }

    /// "done" once audio flowed, otherwise the failure reason (or "ended").
    static func telemetryResult(_ t: Timeline, failure: String?) -> String {
        if let failure = failure { return failure }
        return t.ms("firstAudio") != nil ? "done" : "no-audio"
    }

    /// 3.0.0 (C2): audio flows both ways once outbound packetsSent and inbound
    /// packetsReceived both rose above their first sample (a frozen non-zero
    /// counter is not flowing audio).
    static func mediaVerified(sent: Int, received: Int, baseSent: Int, baseReceived: Int) -> Bool {
        sent > baseSent && received > baseReceived
    }

    // MARK: - Audio output route plan (27 Nov 2026: "ahizeye geçmiyor")

    /// AVAudioSession.CategoryOptions.defaultToSpeaker.rawValue (kept as a raw
    /// bit so this file stays Foundation-only for the Linux selftest).
    static let defaultToSpeakerOption: UInt = 0x8

    /// What DescallAudioRouter must do for a choice.
    struct RoutePlan: Equatable {
        /// "speaker" (overrideOutputAudioPort(.speaker)), "none" (drop the
        /// override) or "keep".
        var override: String
        /// Set / clear .defaultToSpeaker on the session, nil = leave it.
        var defaultToSpeaker: Bool?
    }

    /// Root cause of the earpiece bug: every call session was configured with
    /// .defaultToSpeaker (CallKit answer, the native WebRTC engine, the keep-
    /// alive plugin; WebKit may set it too). With that option the session's
    /// default built-in route IS the loudspeaker, so the router's "receiver"
    /// (overrideOutputAudioPort(.none)) only removed an override and the audio
    /// stayed on the speaker. The receiver needs the option cleared.
    ///
    /// - choice: "receiver" | "speaker" | "system" | "input"
    /// - outputs: current route output kinds ("speaker", "receiver", "bluetooth", ...)
    /// - nativeEngine: the in-process WebRTC engine owns the session (its
    ///   configuration is re-applied by WebRTC, so speaker restores the option
    ///   there; the WebKit path never re-adds it, it only overrides the port).
    static func routePlan(choice: String, outputs: [String], categoryOptions: UInt, nativeEngine: Bool) -> RoutePlan {
        let hasDefaultToSpeaker = categoryOptions & defaultToSpeakerOption != 0
        let onSpeaker = outputs.contains("speaker")
        switch choice {
        case "speaker":
            return RoutePlan(
                override: onSpeaker ? "keep" : "speaker",
                defaultToSpeaker: nativeEngine && !hasDefaultToSpeaker ? true : nil
            )
        case "receiver":
            return RoutePlan(
                override: onSpeaker || hasDefaultToSpeaker ? "none" : "keep",
                defaultToSpeaker: hasDefaultToSpeaker ? false : nil
            )
        default: // "system", "input": a headset / Bluetooth / car route
            return RoutePlan(override: onSpeaker ? "none" : "keep", defaultToSpeaker: nil)
        }
    }

    static func categoryOptions(_ options: UInt, defaultToSpeaker on: Bool) -> UInt {
        on ? options | defaultToSpeakerOption : options & ~defaultToSpeakerOption
    }

    /// The route the user is actually hearing, for the UI ("selected").
    static func selectedRoute(outputs: [String], currentInputUid: String?) -> String {
        if outputs.contains("speaker") { return "speaker" }
        if outputs.contains("receiver") { return "receiver" }
        if let uid = currentInputUid, !uid.isEmpty { return "input:\(uid)" }
        if outputs.contains(where: { $0 != "speaker" && $0 != "receiver" }) { return "system" }
        return ""
    }

    /// A user choice made in the last `window` seconds before the call audio
    /// ended survives a quick begin again (LiveKit / socket reconnect,
    /// CallKit re-activation, a JS reload). Only built-in choices are kept.
    static func restoredChoice(remembered: String?, endedAt: TimeInterval?, now: TimeInterval, window: TimeInterval = 120) -> String? {
        guard let r = remembered, r == "receiver" || r == "speaker", let at = endedAt else { return nil }
        return now - at <= window && now >= at ? r : nil
    }

    // MARK: - Late-peer ICE (27 Nov 2026)

    /// Re-send our gathered candidates now? Only after our answer went out,
    /// while ICE is not up, within a small budget.
    static func shouldReplayLocalIce(answerSent: Bool, iceConnected: Bool, gathered: Int, replays: Int, maxReplays: Int = 3) -> Bool {
        answerSent && !iceConnected && gathered > 0 && replays < maxReplays
    }

    /// Seconds after the answer at which a still-unconnected engine asks the
    /// caller for its state again (the caller then re-sends its candidates).
    static let iceNudgeDelays: [TimeInterval] = [5, 12]

    /// Offline queue for summaries the native socket could not send (max 10).
    static func appendPending(_ list: [[String: Any]], _ item: [String: Any], max: Int = 10) -> [[String: Any]] {
        Array((list + [item]).suffix(max))
    }

    // MARK: - Signaling payloads

    static func candidatePayload(sdp: String, sdpMid: String?, sdpMLineIndex: Int32) -> [String: Any] {
        var c: [String: Any] = ["candidate": sdp, "sdpMLineIndex": Int(sdpMLineIndex)]
        c["sdpMid"] = sdpMid ?? NSNull()
        return c
    }

    struct RemoteCandidate: Equatable {
        var sdp: String
        var sdpMid: String?
        var sdpMLineIndex: Int32
    }

    static func remoteCandidate(_ value: Any?) -> RemoteCandidate? {
        guard let dict = value as? [String: Any], let sdp = dict["candidate"] as? String, !sdp.isEmpty else { return nil }
        let mid = dict["sdpMid"] as? String
        let index = (dict["sdpMLineIndex"] as? NSNumber)?.int32Value ?? 0
        return RemoteCandidate(sdp: sdp, sdpMid: mid, sdpMLineIndex: index)
    }

    /// {type, sdp} offer from call:offer.
    static func offerSdp(_ value: Any?) -> String? {
        guard let dict = value as? [String: Any], let sdp = dict["sdp"] as? String, !sdp.isEmpty else { return nil }
        let type = (dict["type"] as? String)?.lowercased() ?? "offer"
        return type == "offer" ? sdp : nil
    }

    // MARK: - JSON

    static func jsonObject(_ text: String) -> Any? {
        guard let data = text.data(using: .utf8), !data.isEmpty else { return nil }
        return try? JSONSerialization.jsonObject(with: data, options: [.fragmentsAllowed])
    }

    static func jsonString(_ value: Any) -> String? {
        guard JSONSerialization.isValidJSONObject(value),
              let data = try? JSONSerialization.data(withJSONObject: value) else { return nil }
        return String(data: data, encoding: .utf8)
    }

    // MARK: - Lock-screen answer (4.2.5)

    enum AnswerRoute: Equatable { case native, awaitUnlock, webApp }

    /// Who joins a call answered on the CallKit screen. `appState` is
    /// "active" / "inactive" / "background". A locked phone (protected data
    /// unavailable) counts as hidden even while the app reads "inactive":
    /// WKWebView cannot capture the microphone there either way.
    static func answerRoute(fromJs: Bool, appState: String, protectedDataAvailable: Bool, nativeReady: Bool) -> AnswerRoute {
        if fromJs { return .webApp }
        let hidden = appState == "background" || !protectedDataAvailable
        if !hidden { return .webApp }
        return nativeReady ? .native : .awaitUnlock
    }

    /// A native session whose call CallKit no longer has (ended while the app
    /// was suspended, or ended through the web app). It must not block the
    /// next ring: before 4.2.5 `prepare` refused every new call while such a
    /// session lingered, so each later lock-screen answer asked for an unlock.
    static func sessionIsStale(sessionUuid: String, sessionEnded: Bool, liveCallUuids: [String]) -> Bool {
        if sessionEnded { return false }
        let id = sessionUuid.lowercased()
        return !liveCallUuids.contains { $0.lowercased() == id }
    }

    // MARK: - Reconnect backoff

    static func reconnectDelay(attempt: Int) -> TimeInterval {
        let steps: [TimeInterval] = [0.5, 1, 2, 4, 8]
        return steps[min(max(0, attempt), steps.count - 1)]
    }
}
