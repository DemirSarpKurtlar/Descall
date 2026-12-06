# Voice messages: current flow, problems, three drafts

Owner report: "when I stop the recording it immediately tries to send the voice message." Confirmed in code: there is no stop-without-send path. Drafts A, B and C (static mockups, `draft-*.html` / `draft-*.png`, index `drafts.html`) all add a review step. No shipping code was changed.

## Current flow (frontend/src/components/chat/MessageComposer.jsx)

Same component for DMs, groups and server channels, on desktop / Electron glass, web and the iPhone glass shell. Recording UI has no glass rules: `styles/app-layout.css:2569-2595` (red tint, pulsing dot), `styles/ui-polish.css:1910-1924`, `styles/messages.css:636`.

1. **Start = tap.** The mic button (`:2071-2088`) calls `startRecording` (`:1354`), blocked only when the channel lacks `SEND_VOICE_MESSAGES` (`canVoiceHere`, `:172`).
2. **Capture.** `getUserMedia({ audio: { echoCancellation, noiseSuppression, channelCount: 1 } })` (`:1357`). Errors go through `lib/voiceMicError.js`: a denied mic gets `voiceMicErrorToast` with retry (iOS: open Settings), others get `voiceMicErrorCopy` or "Could not access the microphone." (`:1365-1377`).
3. **Recorder.** `pickRecorderMime()` (`lib/voiceMessage.js:24`: AAC/MP4 first, then WebM/Opus), `recorder.start(250)` (`:1457`). Live waveform: AudioContext analyser + `requestAnimationFrame` → `setWaveBars` (`:1318-1340`). Timer: `setInterval` 1 s → `recordingTime` (`:1462-1478`).
4. **UI while recording.** The field is replaced by `.recording-bar` (dot, 24 bars, `m:ss`, `:2014-2023`). The mic becomes a red `StopCircle` labelled "Stop Recording" / "Kaydı Durdur" (`:2067-2070`).
5. **Stop = send.** `stopRecording` (`:1493-1512`) calls `rec.stop()`. `recorder.onstop` (`:1391-1448`) builds the blob, uploads it with `uploadChatFile` (POST `/api/media/upload`, `purpose=message`, XHR progress + abort, `lib/chatUpload.js:41`) and calls `onSend({ type: "media", mediaType: "voice", duration, text: "__voice__:N" })` right away (`:1426-1436`).
6. **Max length.** 120 s: the timer stops the recorder, which also **sends** (`:1466-1475`).
7. **Cancel.** There is no cancel control. The only discard is a chat switch (`resetStagedForChatSwitch`, `:232-238`, `discardRecordingRef`).
8. **Upload UI.** The shared upload chip (`:1685-1716`) shows `%` and an X (`cancelUpload`, `:1201`). Failure shows a 6 s auto-hiding error (`showUploadError`, `:239-244`).
9. **Server.** `backend/routes/media.js:279-287` → `lib/voiceTranscode.js` (ffmpeg to AAC-LC M4A, falls back to the original). Duration is whatever the client wrote in `__voice__:N`.
10. **Playback.** `VoiceMessagePlayer.jsx` (play / pause / seek, `/voice-compat` fallback for old WebM).

## Problems found

| # | Problem | Where |
|---|---------|-------|
| 1 | **Stop sends at once.** No preview, no way to listen first. The button says "Kaydı Durdur" but it sends. | `MessageComposer.jsx:1493-1512`, `:1391-1436`, `:2067-2070` |
| 2 | **No cancel while recording.** The bar has only a dot, the waveform and the timer. No trash button, no Esc. The only way out is to switch chats. | `:2014-2023`, `:232-238` |
| 3 | **2-minute limit sends without warning,** and it does so from inside a `setRecordingTime` updater (a side effect inside a React state updater). | `:1463-1477` |
| 4 | **A double tap starts two recorders.** `isRecording` is set only after `await getUserMedia` (`:1357` → `:1459`), so the mic button stays live. A second tap overwrites `mediaRecorderRef`. The first recorder keeps the mic open and can upload and send on its own. | `:1354-1460`, `:2071-2080` |
| 5 | **No cleanup on unmount.** Nothing stops the recorder, stream tracks, interval or AudioContext when the composer unmounts mid-recording. Only a chat switch is handled. | `:184-200` (refs), `:232-238` |
| 6 | **Accidental taps send.** A 0.3 s tap sends a "0:01" note. The only check is `blob.size === 0`, and the minimum duration is forced to 1. | `:1404-1408` |
| 7 | **Duration comes from 1 s interval ticks.** It rounds down and counts low when timers are throttled (hidden tab, iOS background). The server trusts the client's `__voice__:N` and never probes the file. | `:1408`, `:1462-1467`, `lib/voiceMessage.js:5-8` |
| 8 | **A failed upload loses the recording.** The blob lives only in the `onstop` closure. The error auto-hides after 6 s. There is no retry and no local copy. Cancelling the upload also deletes the take. | `:1438-1441`, `:239-244`, `:1201-1206` |
| 9 | **A chat switch during upload drops the note silently** after the file already reached the server (the upload is orphaned). | `:1425` |
| 10 | **The mic ignores `uploading` and slowmode** (`canSend` checks them, the mic does not). A second note can start while the first uploads. Its `uploadAbortRef` / chip replaces the first one (`:1411`). Slowmode channels refuse the note only after the person recorded it. | `:1539-1541` vs `:2071-2080` |
| 11 | **The reply target is frozen at record start.** `onstop` uses the `withReply` closure from the render that started recording. Changing or clearing the reply while recording sends the old one. | `:1426`, deps `:1489` |
| 12 | **The live waveform re-renders the whole 2,134-line composer 60 times a second** (`setWaveBars` per rAF). | `:1330-1337` |
| 13 | **The waveform AudioContext can stay suspended.** It is created after the await, outside the user gesture, and never `resume()`d, so it can stay flat on iOS / Safari. | `:1320` |
| 14 | **`recorder.onerror` leaves `mediaRecorderRef` set,** drops the collected chunks and gives no way to keep what was recorded. | `:1449-1455` |
| 15 | **The sent bubble's waveform is fake** (`waveformFromSeed(url)`: random bars, not the audio). There is no playback speed. | `VoiceMessagePlayer.jsx:102`, `lib/voiceMessage.js:48` |
| 16 | **No pause / resume, no trim, no keyboard shortcuts.** The timer is not announced (no `aria-live`). | `:2014-2023` |
| 17 | **The recording bar is not themed** (generic red slab, no glass-desktop / iPhone glass rule). Its pulse dot runs `infinite` for the whole recording. | `styles/app-layout.css:2569-2595` |

## The three drafts

All three keep the existing parts: upload path (`uploadChatFile`, server M4A transcode), the mic error flow (`voiceMicError`), the permission gate (`SEND_VOICE_MESSAGES`), and capture only on a user action (`micStartup.selftest`). All three also share these fixes:

- **Stop never sends.**
- **Explicit cancel / delete.**
- **The mic is locked** while starting, uploading or in slowmode (fixes 4, 10).
- **Duration** comes from `performance.now()` plus the decoded length, with a minimum length so accidental taps send nothing (fixes 6, 7).
- **The blob is kept** (memory plus IndexedDB per chat) until the server confirms, with "Tekrar dene" (fixes 8, 9, 14).
- **The waveform** is drawn outside React state (canvas or ref), and the peaks are saved for the sent bubble (fixes 12, 15).
- **The reply** is read at send time (fixes 11).
- **Cleanup on unmount** (fix 5).
- **Limit raised to 5:00,** with a visible "/ 5:00" and a pause, not a send, at the limit (fix 3).

| | A · Dokun, kaydet, dinle, gönder | B · Basılı tut, kilitle, bırakınca dinle | C · Kayıt paneli: duraklat, kırp, taslak |
|---|---|---|---|
| Start | Tap mic | Hold mic (a short tap only shows a hint); Ctrl+M = locked recording on desktop | Tap mic / Ctrl+M opens a glass panel (an iPhone bottom sheet) |
| While recording | Bar in the field: Sil, timer / 5:00, live wave, Durdur, Gönder; Esc / Space / Enter | Slide left = cancel, slide up = lock; locked bar: Sil, Duraklat, Bitir, Gönder | Big timer, limit bar, live wave, mic picker, Sil / Duraklat / Bitir |
| Stop | Turns the same bar into a preview: play, scrub, 0:04 / 0:12, Devam et (append), Sil, Gönder | Release or Bitir opens a preview card: play, scrub, speed, Sil, Yeniden kaydet, Gönder | Paused: listen, Devam et. Bitir: trim handles, speed, Sıfırla, Sona ekle, Taslak, Gönder · 0:17 |
| Sending | Optimistic bubble in the list with a progress ring and X; the field is free at once | Progress row in the field with İptal | Progress inside the panel; "Arka plana al" |
| Failure | Bubble: Gönderilemedi, Tekrar dene, Sil, "Kayıt bu cihazda saklandı", auto retry when online | Error card: Tekrar dene, Dinle, Sil | Panel: Tekrar dene, Taslak olarak sakla |
| Sent bubble | Real waveform, speed chip, duration | Same, plus an unheard dot | Same, plus a "Sesli taslak" chip that waits in the chat like text drafts |
| Best for | Fastest change, closest to today; WhatsApp-like on desktop and phone | Phone-first gesture people already know; one hand | Longer, considered notes; most control, most new code (pause needs MediaRecorder pause / resume, trim needs decode + re-encode or server-side ffmpeg `-ss/-to`) |
| Fixes | 1, 2, 3, 6, 8, 16 (no trim) | 1, 2, 3, 6, 8, 16 (pause) | 1, 2, 3, 6, 8, 16 (pause + trim) |
