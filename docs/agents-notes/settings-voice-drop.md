# Settings cut the call's voice (Dec 2026, Windows desktop 4.7.1)

User report (feedback, Sesli arama): "Ayarlar'a girdiğimde ses gitme hatasını tekrar yaşadım,
güncelleme ile düzelmişti ama tekrar yaşadım."

## History

- `40e57bca` (#435, 22 Nov 2026, iOS 3.7.43): `lib/voiceCaptureRegistry.js`. During a call the
  voice tab no longer opens a label-probe capture, the mic test meters a clone of the call track,
  and closing Settings disposes the noise suppression session only when the test opened it.
- `e7ff4c52` (4.2.4) moved the voice tab to `components/settings/v4/VoiceTab.jsx`; the guards came
  along unchanged. No later commit removed them.

## What was still broken

"The test opened it" was decided once, at start, and the dispose then hit whatever session was
active at stop time (`disposeNoiseSuppressionSession` has no owner check):

1. Settings > Ses ve Görüntü, Mikrofonu test et while idle: the test owns session 1.
2. A call takes the microphone behind Settings (join a voice channel, answer a call, a DM / group
   call connects): `wrapInto` disposes session 1 (`stopRaw: false`) and opens session 2 for the call.
3. Leaving the voice tab or closing Settings runs `stopMicTest`: `ownsSession` is still true, so it
   disposed the active session = the call's session 2 with `stopRaw: true`. The call's sender keeps
   a live, enabled track that carries silence: the others stop hearing you until you rejoin.

The test's own raw capture (session 1's) was also left running next to the call.

Second gap: the noise suppression raw fallback re-captures the mic (`reacquireProcessedRawTrack`)
and stopped the old track; the new one was never registered, so after a fallback the registry said
"no call is capturing" (Descall+ meters and the label probe would open a second capture).

## Fix

- `noiseSuppression.js`: every session has an id (`getNoiseSuppressionSessionId`); the fallback's
  re-capture replaces the call capture in the registry (`replaceVoiceCapture`).
- `voiceCaptureRegistry.js`: `micTestRelease` (dispose only the test's own session while it is still
  active, else stop only the test's orphaned raw capture, never the call's), `micTestInterrupted`
  (a test that opened its own capture ends as soon as a call capture appears or its session is gone).
- `VoiceTab.jsx`: remembers the test's session id + raw track, releases through `releaseTestSession`,
  and the meter loop ends the test when a call takes the microphone.

## Tests

- `node src/lib/voiceCaptureRegistry.selftest.mjs` (fails on the old code).
- e2e `node e2e/settingsVoiceDrop/run.cjs --dist=dist-e2e --scenario=test-then-join`: old build =
  "peer decodes no voice from me" after closing Settings + "idle mic test kept running next to the
  call"; fixed build ok. `--scenario=walk` (default) with `--mode=server|dm|group` and
  `--shell=web|tauri`: the full Settings walk during a call keeps voice in both directions (it
  passed before the fix too: a plain open / close in a call never touched the call).
