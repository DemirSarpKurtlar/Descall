// Linux/macOS selftest for ios/App/App/DescallNativeCallLogic.swift.
// Run from frontend/: node scripts/swift-selftest.mjs
import Foundation

var failures = 0
func check(_ cond: Bool, _ msg: String, line: Int = #line) {
    if !cond { failures += 1; print("FAIL line \(line): \(msg)") }
}
typealias L = DescallNativeCallLogic

// Engine.IO / Socket.IO framing
check(L.parse("0{\"sid\":\"x\",\"pingInterval\":12000,\"pingTimeout\":10000}") == .open(pingIntervalMs: 12000), "open packet")
check(L.parse("2") == .ping, "ping")
check(L.parse("1") == .disconnect, "close")
check(L.parse("41") == .disconnect, "sio disconnect")
check(L.parse("40{\"sid\":\"abc\"}") == .connected, "connect ack")
check(L.parse("44{\"message\":\"Authentication required\"}") == .connectError("Authentication required"), "connect error")
if case let .event(name, payload) = L.parse("42[\"call:offer\",{\"callUuid\":\"u1\",\"offer\":{\"type\":\"offer\",\"sdp\":\"v=0\"}}]") {
    check(name == "call:offer", "event name")
    let obj = L.jsonObject(payload) as? [String: Any]
    check((obj?["callUuid"] as? String) == "u1", "event payload")
    check(L.offerSdp(obj?["offer"]) == "v=0", "offer sdp")
} else { check(false, "event parse") }
if case let .event(name, _) = L.parse("4217[\"call:ended\",{\"fromUserId\":\"a\"}]") { check(name == "call:ended", "event with ack id") } else { check(false, "ack event") }
check(L.parse("42not json") == .other, "bad event")
check(L.parse("") == .other, "empty")
let frame = L.eventFrame("call:answer", ["toUserId": "a"]) ?? ""
check(frame.hasPrefix("42[\"call:answer\","), "event frame")
check(L.connectFrame(auth: ["token": "t"]) == "40{\"token\":\"t\"}", "connect frame")
check(L.socketURL(apiBase: "https://des-call.onrender.com")?.absoluteString == "wss://des-call.onrender.com/socket.io/?EIO=4&transport=websocket", "socket url")
check(L.socketURL(apiBase: "http://localhost:3000")?.absoluteString == "ws://localhost:3000/socket.io/?EIO=4&transport=websocket", "local socket url")
check(L.apiBase(statusUrl: "https://des-call-staging.onrender.com/api/calls/voip-status") == "https://des-call-staging.onrender.com", "api base from status url")
check(L.apiBase(statusUrl: "http://evil.example/x") == L.productionApiBase, "http status url rejected")
check(L.apiBase(statusUrl: "") == L.productionApiBase, "empty status url")

// ICE config
let ice = """
{"iceServers":[{"urls":"stun:stun.l.google.com:19302"},{"urls":["turn:turn.cloudflare.com:3478?transport=udp","turns:turn.cloudflare.com:443?transport=tcp","https://bad"],"username":"u","credential":"c"},{"urls":[]}],"turnConfigured":true}
""".data(using: .utf8)!
let servers = L.iceServers(fromJSON: ice)
check(servers.count == 2, "ice server count \(servers.count)")
check(servers[1].urls == ["turn:turn.cloudflare.com:3478?transport=udp", "turns:turn.cloudflare.com:443?transport=tcp"], "turn urls filtered")
check(servers[1].username == "u" && servers[1].credential == "c", "credentials kept")
check(L.hasTurn(servers), "has turn")
check(!L.hasTurn(L.defaultIceServers), "default has no turn")
check(L.iceFetchTimeout >= 10, "ice-config timeout covers a radio waking up")
check(L.turnRetryDelays.count >= 2 && L.turnRetryDelays.allSatisfy { $0 > 0 }, "TURN is retried in the background")
check(L.iceServers(fromJSON: Data("nope".utf8)).isEmpty, "bad json")
// 2.11.2: short-lived per-user TURN, cache honours ttlSeconds (half, capped, >= 60 s)
check(L.iceCacheValidity(fromJSON: Data("{\"ttlSeconds\":14400}".utf8), fallback: 5400) == 5400, "ttl 4h capped at 90 min")
check(L.iceCacheValidity(fromJSON: Data("{\"ttlSeconds\":3600}".utf8), fallback: 5400) == 1800, "ttl 1h -> 30 min")
check(L.iceCacheValidity(fromJSON: Data("{\"ttlSeconds\":30}".utf8), fallback: 5400) == 60, "floor 60 s")
check(L.iceCacheValidity(fromJSON: nil, fallback: 5400) == 5400, "no ttl -> fallback")
let t0 = Date(timeIntervalSince1970: 1_000_000)
check(L.iceCacheUsable(cachedAt: t0, validFor: 60, now: t0.addingTimeInterval(59)), "cache usable")
check(!L.iceCacheUsable(cachedAt: t0, validFor: 60, now: t0.addingTimeInterval(61)), "cache expired")

// Opus tuning
let sdp = "v=0\r\nm=audio 9 UDP/TLS/RTP/SAVPF 111 0\r\na=rtpmap:111 opus/48000/2\r\na=fmtp:111 minptime=10;useinbandfec=1;stereo=1\r\na=rtpmap:0 PCMU/8000\r\n"
let tuned = L.tuneOpusSdp(sdp)
check(tuned.contains("a=fmtp:111 minptime=10;useinbandfec=1;stereo=0;ptime=20;maxplaybackrate=48000;sprop-maxcapturerate=48000;usedtx=1;sprop-stereo=0;maxaveragebitrate=48000;cbr=0"), "opus fmtp merged: \(tuned)")
check(tuned.contains("\r\n") && !tuned.contains("\n\n"), "line endings kept")
let noFmtp = "v=0\nm=audio 9 RTP 111\na=rtpmap:111 opus/48000/2\na=rtcp-fb:111 transport-cc\n"
let tuned2 = L.tuneOpusSdp(noFmtp)
check(tuned2.contains("a=rtpmap:111 opus/48000/2\na=fmtp:111 minptime=10;ptime=20;maxplaybackrate=48000;sprop-maxcapturerate=48000;useinbandfec=1;usedtx=1;stereo=0;sprop-stereo=0;maxaveragebitrate=48000;cbr=0"), "fmtp inserted after rtpmap")
check(L.tuneOpusSdp("v=0\nm=audio 9 RTP 0\na=rtpmap:0 PCMU/8000\n") == "v=0\nm=audio 9 RTP 0\na=rtpmap:0 PCMU/8000\n", "no opus untouched")

// Candidates
let c = L.remoteCandidate(["candidate": "candidate:1 1 udp 1 1.2.3.4 5 typ relay", "sdpMid": "0", "sdpMLineIndex": 0])
check(c == L.RemoteCandidate(sdp: "candidate:1 1 udp 1 1.2.3.4 5 typ relay", sdpMid: "0", sdpMLineIndex: 0), "remote candidate")
check(L.remoteCandidate(["candidate": ""]) == nil, "empty candidate (end of candidates) ignored")
let payload = L.candidatePayload(sdp: "candidate:x", sdpMid: nil, sdpMLineIndex: 1)
check(payload["sdpMid"] is NSNull && (payload["sdpMLineIndex"] as? Int) == 1, "candidate payload")
check(L.jsonString(payload) != nil, "candidate payload is JSON")

// Timeline
var tl = L.Timeline(start: 100)
tl.mark("push", at: 100)
tl.mark("answered", at: 101.5)
tl.mark("firstAudio", at: 102.25)
tl.mark("answered", at: 109) // first mark wins
check(tl.ms("answered") == 1500, "answered ms")
check(tl.answerToAudioMs == 750, "answer → audio")
check(tl.summary == "push=0 answered=1500 firstAudio=2250", "summary \(tl.summary)")
check((tl.dictionary["answerToAudioMs"] as? Int) == 750, "dictionary")

// Telemetry (3.0.0 A0): aggregate tags only, no ids
let tel = L.telemetry(tl, video: false, result: L.telemetryResult(tl, failure: nil), turn: true)
// 27 Nov 2026: remote candidate count and local replays ride along.
let telIce = L.telemetry(tl, video: false, result: "connect-timeout", turn: true, remoteIce: 0, iceReplay: 2)
check((telIce["remoteIce"] as? Int) == 0, "remoteIce 0 kept (the failure signal)")
check((telIce["iceReplay"] as? Int) == 2, "iceReplay count")
check(L.telemetry(tl, video: false, result: "done", turn: true, remoteIce: 5, iceReplay: 0)["iceReplay"] == nil, "no replay key when none")
check(L.shouldReplayLocalIce(answerSent: true, iceConnected: false, gathered: 3, replays: 0), "replay while checking")
check(!L.shouldReplayLocalIce(answerSent: false, iceConnected: false, gathered: 3, replays: 0), "not before the answer")
check(!L.shouldReplayLocalIce(answerSent: true, iceConnected: true, gathered: 3, replays: 0), "not once connected")
check(!L.shouldReplayLocalIce(answerSent: true, iceConnected: false, gathered: 0, replays: 0), "nothing gathered")
check(!L.shouldReplayLocalIce(answerSent: true, iceConnected: false, gathered: 3, replays: 3), "budget")
check(L.iceNudgeDelays.allSatisfy { $0 > 0 && $0 < 30 }, "nudges before the 30 s connect timeout")

// Audio route plan (27 Nov 2026: earpiece choice did nothing)
let dts = L.defaultToSpeakerOption
let bt: UInt = 0x4 | 0x20 // allowBluetooth | allowBluetoothA2DP
check(L.routePlan(choice: "receiver", outputs: ["speaker"], categoryOptions: bt | dts, nativeEngine: true) == L.RoutePlan(override: "none", defaultToSpeaker: false), "receiver clears defaultToSpeaker (native)")
check(L.routePlan(choice: "receiver", outputs: ["speaker"], categoryOptions: bt | dts, nativeEngine: false) == L.RoutePlan(override: "none", defaultToSpeaker: false), "receiver clears defaultToSpeaker (WebKit)")
check(L.routePlan(choice: "receiver", outputs: ["speaker"], categoryOptions: bt, nativeEngine: false) == L.RoutePlan(override: "none", defaultToSpeaker: nil), "receiver without the option: drop the override")
check(L.routePlan(choice: "receiver", outputs: ["receiver"], categoryOptions: bt, nativeEngine: true) == L.RoutePlan(override: "keep", defaultToSpeaker: nil), "already on the receiver")
check(L.routePlan(choice: "speaker", outputs: ["receiver"], categoryOptions: bt, nativeEngine: true) == L.RoutePlan(override: "speaker", defaultToSpeaker: true), "speaker (native) restores the option")
check(L.routePlan(choice: "speaker", outputs: ["receiver"], categoryOptions: bt, nativeEngine: false) == L.RoutePlan(override: "speaker", defaultToSpeaker: nil), "speaker (WebKit) only overrides the port")
check(L.routePlan(choice: "speaker", outputs: ["speaker"], categoryOptions: bt | dts, nativeEngine: true) == L.RoutePlan(override: "keep", defaultToSpeaker: nil), "already on the speaker")
check(L.routePlan(choice: "system", outputs: ["speaker"], categoryOptions: bt | dts, nativeEngine: true) == L.RoutePlan(override: "none", defaultToSpeaker: nil), "back to AirPods")
check(L.routePlan(choice: "system", outputs: ["bluetooth"], categoryOptions: bt, nativeEngine: false) == L.RoutePlan(override: "keep", defaultToSpeaker: nil), "on Bluetooth")
check(L.categoryOptions(bt | dts, defaultToSpeaker: false) == bt, "clear option")
check(L.categoryOptions(bt, defaultToSpeaker: true) == bt | dts, "set option")
check(L.selectedRoute(outputs: ["speaker"], currentInputUid: nil) == "speaker", "selected speaker")
check(L.selectedRoute(outputs: ["receiver"], currentInputUid: nil) == "receiver", "selected receiver")
check(L.selectedRoute(outputs: ["bluetooth"], currentInputUid: "BT-1") == "input:BT-1", "selected bluetooth input")
check(L.selectedRoute(outputs: ["airplay"], currentInputUid: nil) == "system", "selected output-only route")
check(L.selectedRoute(outputs: [], currentInputUid: nil) == "", "no route")
check(L.restoredChoice(remembered: "receiver", endedAt: 100, now: 150) == "receiver", "reconnect keeps the earpiece")
check(L.restoredChoice(remembered: "receiver", endedAt: 100, now: 400) == nil, "a later call starts fresh")
check(L.restoredChoice(remembered: "input:x", endedAt: 100, now: 110) == nil, "device choices are not restored")
check(L.restoredChoice(remembered: nil, endedAt: 100, now: 110) == nil, "nothing remembered")
check((tel["path"] as? String) == "native" && (tel["entry"] as? String) == "callkit" && (tel["push"] as? String) == "voip", "telemetry tags")
check((tel["result"] as? String) == "done" && (tel["callType"] as? String) == "voice" && (tel["turn"] as? Bool) == true, "telemetry result")
check((tel["answerToAudioMs"] as? Int) == 750 && tel["callerId"] == nil && tel["uuid"] == nil, "telemetry marks, no ids")
check(L.telemetryResult(L.Timeline(start: 0), failure: nil) == "no-audio", "no audio result")
check(L.telemetryResult(tl, failure: "lost") == "lost", "failure result")
check(L.mediaVerified(sent: 20, received: 9, baseSent: 10, baseReceived: 5), "media verified both rising")
check(!L.mediaVerified(sent: 20, received: 5, baseSent: 10, baseReceived: 5), "inbound frozen not verified")
check(!L.mediaVerified(sent: 10, received: 9, baseSent: 10, baseReceived: 5), "outbound frozen not verified")
var pending: [[String: Any]] = []
for i in 0..<12 { pending = L.appendPending(pending, ["n": i]) }
check(pending.count == 10 && (pending.first?["n"] as? Int) == 2, "pending queue capped at 10")

// Backoff
check(L.reconnectDelay(attempt: 0) == 0.5 && L.reconnectDelay(attempt: 99) == 8, "backoff")

// Lock-screen answer route (4.2.5)
check(L.answerRoute(fromJs: false, appState: "background", protectedDataAvailable: false, nativeReady: true) == .native, "locked + ready = native")
check(L.answerRoute(fromJs: false, appState: "inactive", protectedDataAvailable: false, nativeReady: true) == .native, "locked but inactive = native")
check(L.answerRoute(fromJs: false, appState: "background", protectedDataAvailable: true, nativeReady: false) == .awaitUnlock, "hidden without native = unlock hint")
check(L.answerRoute(fromJs: false, appState: "inactive", protectedDataAvailable: true, nativeReady: true) == .webApp, "ring over the open app = web app")
check(L.answerRoute(fromJs: true, appState: "background", protectedDataAvailable: false, nativeReady: true) == .webApp, "js answer stays js")
check(L.sessionIsStale(sessionUuid: "AAA", sessionEnded: false, liveCallUuids: ["bbb"]), "leftover session is stale")
check(!L.sessionIsStale(sessionUuid: "AAA", sessionEnded: false, liveCallUuids: ["aaa", "bbb"]), "live call session kept")
check(!L.sessionIsStale(sessionUuid: "AAA", sessionEnded: true, liveCallUuids: []), "ended session not stale")

if failures > 0 { print("NativeCallLogic selftest: \(failures) failure(s)"); exit(1) }
print("NativeCallLogic selftest ok")
