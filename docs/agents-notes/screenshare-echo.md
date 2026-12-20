# Screen share freeze / voice stutter / echo (Dec 2026)

Two reports in the feedback panel (18 Dec 2026, 22:39 and 22:41 UTC):

1. "ekran paylaşımında donma ve ses sekme var bir anda pingler yükseliyor ses sekmesinden konuşamıyoruz" (Electron 4.7.1, server voice).
2. "arkadaşlarla olan sunucumuzda ekran paylaşıyordum, sesler çakışıyor geri geliyor ve aşırı kasıyor" (Tauri 4.8.0, server voice).

Production server voice is mesh-only since #570 (`LIVEKIT_DISABLED=1`, LiveKit minutes used up). At the time of the reports (perf_events `voicejoin` kind) both rooms were still on the SFU.

## Root causes found in the code

1. **Mesh copies were not split over the uplink.** `screenMaxBitrate` capped a mesh copy only from 3 viewers on, so 2 viewers of the default 1080p30 share = 2 x 4.5 Mb/s on the sharer's home uplink. Every mesh link has its own congestion controller and pacer, so libwebrtc's audio-first pacing does not help across links: the voice packets of one link queue behind the video of the others (ping spike, voice stutter, "cannot talk"). Now the copies share the ceiling of one stream (`ceiling / n`, floor 500 kb/s).
2. **Existing copies were never re-capped.** Only the copy for a viewer who joined mid-share got the new count; the first copies kept their old rate, and a viewer leaving never gave the uplink back. `retuneMeshScreenSenders` (`lib/webrtcScreenShare.js`) re-caps every live copy on every join and leave (`useServerVoice` setupPc / cleanupPeer, `useGroupCall` late senders and every peer removal).
3. **N full-size encodes on the sharer's PC.** Every viewer is a separate encoder. 4 viewers of a 1080p game = 4 x 1080p encodes next to the game: CPU-bound freeze, and the voice (same process) stutters with it. With 3+ copies each copy is drawn smaller (`meshCopyMaxHeight`: 3 = 720p, 4 = 624p, 5 = 558p, floor 360p) so all copies together stay near 4/3 of one 1080p encode; applied with `scaleResolutionDownBy` per sender.
4. **Software AV1 picked on PCs that cannot afford it.** `av1EncodeAllowed` read `navigator.hardwareConcurrency` (logical threads) as cores, so a 4-core / 8-thread PC was treated as 8 cores and got software AV1 1080p30 for a game. Now threads / 2 = cores, and motion content halves the budget. The encoder CPU watcher cannot see a multi-threaded software encoder well, so the fallback came late or never.

## Echo ("sesler geri geliyor")

- Electron: display audio is `loopbackWithoutChrome` + `restrictOwnAudio`, never the whole-system mix; the legacy desktop audio path is not used when `selectDisplaySource` exists.
- Tauri native: WASAPI process loopback in EXCLUDE mode for the Descall.exe tree (WebView2 processes are children), helper gets the parent pid; `echo_guard` falls back to video only when it cannot exclude.
- Viewers have exactly one sink per sharer for share audio (`RemoteScreenAudioSink`) and one element per member for voice, so no path plays the same voice twice in mesh.
- Not provable here: EXCLUDE mode on Windows 10 builds before 20348 (Microsoft documents 20348 as the minimum; activation failure should drop to video only, not echo) and the CI echo bench runs without an audio device. The remaining likely cause is the sharer's setup: game / share audio on speakers is picked up by the microphone (the browser echo canceller only cancels what the page itself plays), so viewers hear it twice.

## If LiveKit is turned back on

With a quota-limited plan some members can end on SFU and some on mesh: SFU members ignore mesh offers (`onOffer` returns in SFU mode), so a mesh-fallback member is silent both ways, and each join tries the SFU twice (~6 s) first. Before re-enabling a limited plan: accept mesh offers from members who are not in the LiveKit room, close duplicate mesh links once a member shows up in the room, and remember a quota refusal for a few minutes so later joins go straight to mesh.

## Tests

`node src/lib/screenShareCodec.selftest.mjs` (needs `docs/premium/CONTRACT.md`), `node src/lib/webrtcScreenShare.selftest.mjs`, `screenShareEncoder`, `screenShareEcho`, `screenShareIdentity`, `serverVoiceRecovery`, `src/hooks/groupCallMuteRenegotiation.selftest.mjs`, `src/hooks/screenShareQualityRestart.selftest.mjs`; e2e `node e2e/screenShareAudio/shareFreeze.e2e.cjs --mode=group|server` (two browsers, one copy).
