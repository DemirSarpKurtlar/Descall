/**
 * Voice note draft A "Dokun, kaydet, dinle, gönder" (Dec 2026): the bar's state
 * machine, the outbox, the audio math, and the wiring that the 17 problems of
 * docs/design/voice-message/current-flow.md asked for.
 * Run: node frontend/src/lib/voiceRecorderModel.selftest.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  VOICE_MAX_MS, VOICE_WARN_MS, VOICE_MIN_MS, VOICE_PEAK_BARS,
  initialVoiceState, voiceReducer, switchChat, elapsedMs, segmentsMs, isVoiceActive,
  formatClock, durationSeconds, micBlockReason, canContinue,
  newOutboxItem, outboxReducer, shouldAutoRetry, OUTBOX_MAX_AUTO_RETRIES, voiceMessagePayload, voiceTarget,
} from "./voiceRecorderModel.js";
import {
  peaksFromSamples, peaksFromLevels, sanitizePeaks, concatSamples, encodeWav, peaksKeyOf,
} from "./voiceAudio.js";

const R = voiceReducer;
const OK = { allowed: true };
const seg = (ms, decoded = true, id = `s${ms}`) => ({ id, ms, decoded });

/** idle -> tap -> granted at t0 */
function recordingAt(t0 = 1000, key = "dm:1") {
  let s = initialVoiceState(key);
  s = R(s, { type: "tap", ctx: OK });
  return R(s, { type: "granted", seq: s.seq, at: t0 });
}

// ── Basics ──────────────────────────────────────────────────────────────
assert.equal(VOICE_MAX_MS, 300000);
assert.equal(VOICE_WARN_MS, 270000);
assert.equal(VOICE_MIN_MS, 1000);
assert.equal(formatClock(0), "0:00");
assert.equal(formatClock(7400), "0:07");
assert.equal(formatClock(300000), "5:00");
assert.equal(formatClock(-5), "0:00");
assert.equal(durationSeconds(400), 1);
assert.equal(durationSeconds(12400), 12);
assert.equal(durationSeconds(12600), 13);
assert.equal(durationSeconds(999999), 300);

// ── Start: tap, double tap, gates ───────────────────────────────────────
{
  const idle = initialVoiceState("dm:1");
  const s1 = R(idle, { type: "tap", ctx: OK });
  assert.equal(s1.phase, "starting");
  assert.equal(s1.seq, 1);
  // Double tap while getUserMedia is pending: the same object (the engine starts nothing).
  assert.equal(R(s1, { type: "tap", ctx: OK }), s1);
  // A late grant of an older request is ignored.
  assert.equal(R(s1, { type: "granted", seq: 0, at: 5 }), s1);
  const s2 = R(s1, { type: "granted", seq: 1, at: 1000 });
  assert.equal(s2.phase, "recording");
  assert.equal(R(s2, { type: "tap", ctx: OK }), s2, "a tap while recording starts nothing");
  assert.ok(isVoiceActive(s2));

  // Gates: the mic respects an upload in progress, slowmode, permission, editing.
  for (const [ctx, why] of [
    [{ allowed: false }, "noPermission"],
    [{ allowed: true, uploading: true }, "uploading"],
    [{ allowed: true, slowmode: true }, "slowmode"],
    [{ allowed: true, editing: true }, "editing"],
    [{ allowed: true, disabled: true }, "disabled"],
  ]) {
    assert.equal(micBlockReason(ctx), why);
    const b = R(idle, { type: "tap", ctx });
    assert.equal(b.phase, "idle");
    assert.equal(b.notice, why);
  }
  assert.equal(micBlockReason(OK), null);

  // A refused microphone goes back to idle (no take), the engine shows the toast.
  const f = R(s1, { type: "micFailed", seq: 1 });
  assert.equal(f.phase, "idle");
}

// ── Stop never sends; preview; send is explicit ─────────────────────────
{
  let s = recordingAt(1000);
  assert.equal(elapsedMs(s, 8000), 7000);
  s = R(s, { type: "stop", at: 8000 });
  assert.equal(s.phase, "stopping");
  assert.equal(s.pendingSend, false);
  s = R(s, { type: "segment", seg: seg(7000) });
  assert.equal(s.phase, "preview", "Durdur stops into the preview");
  assert.ok(!s.autoSend, "stopping never sends");
  assert.equal(segmentsMs(s), 7000);
  assert.ok(canContinue(s));
  // Send from the preview: explicit.
  const sent = R(s, { type: "send", ctx: {} });
  assert.equal(sent.phase, "idle");
  assert.equal(sent.notice, "sent");
  // Send while slowmode is active: stays in the preview.
  const slow = R(s, { type: "send", ctx: { slowmode: true } });
  assert.equal(slow.phase, "preview");
  assert.equal(slow.notice, "slowmode");
  // Gönder while recording stops first, then sends (one explicit tap).
  let r = recordingAt(0);
  r = R(r, { type: "send", at: 4000 });
  assert.equal(r.phase, "stopping");
  assert.equal(r.pendingSend, true);
  r = R(r, { type: "segment", seg: seg(4000) });
  assert.equal(r.phase, "preview");
  assert.equal(r.autoSend, true, "the engine sends after the last data arrived");
}

// ── Delete / cancel while recording ─────────────────────────────────────
{
  const s = recordingAt(0);
  const d = R(s, { type: "delete" });
  assert.equal(d.phase, "idle");
  assert.equal(d.notice, "deleted");
  assert.equal(d.seq, s.seq + 1, "a late segment of the deleted take is ignored");
  assert.equal(R(d, { type: "segment", seg: seg(3000) }), d);
  // Deleting the preview too.
  let p = R(R(recordingAt(0), { type: "stop", at: 3000 }), { type: "segment", seg: seg(3000) });
  p = R(p, { type: "delete" });
  assert.equal(p.phase, "idle");
  assert.equal(p.segments.length, 0);
  // Stop before the mic answered: back to idle, nothing recorded.
  const st = R(R(initialVoiceState(), { type: "tap", ctx: OK }), { type: "stop", at: 10 });
  assert.equal(st.phase, "idle");
}

// ── Minimum length ──────────────────────────────────────────────────────
{
  let s = R(recordingAt(0), { type: "stop", at: 600 });
  s = R(s, { type: "segment", seg: seg(600) });
  assert.equal(s.phase, "idle");
  assert.equal(s.notice, "tooShort", "under one second is dropped with a hint");
  // A take that produced no data at all.
  let e = R(recordingAt(0), { type: "stop", at: 4000 });
  e = R(e, { type: "segment", seg: null });
  assert.equal(e.notice, "tooShort");
}

// ── Limit: warn at 4:30, stop into the preview at 5:00, never send ─────
{
  let s = recordingAt(0);
  assert.equal(R(s, { type: "tick", at: 100000 }), s);
  s = R(s, { type: "tick", at: VOICE_WARN_MS });
  assert.equal(s.notice, "limitSoon");
  assert.equal(s.warned, true);
  const again = R({ ...s, notice: null }, { type: "tick", at: VOICE_WARN_MS + 1000 });
  assert.equal(again.notice, null, "the warning is given once");
  s = R(s, { type: "tick", at: VOICE_MAX_MS + 40 });
  assert.equal(s.phase, "stopping");
  assert.equal(s.stopReason, "limit");
  assert.equal(s.pendingSend, false);
  // The recorder delivers a little more than the limit (late timer): clamped.
  s = R(s, { type: "segment", seg: seg(VOICE_MAX_MS + 700) });
  assert.equal(s.phase, "preview");
  assert.equal(s.notice, "limitReached");
  assert.ok(!s.autoSend, "the limit never sends by itself");
  assert.equal(segmentsMs(s), VOICE_MAX_MS);
  assert.equal(canContinue(s), false);
  assert.equal(R(s, { type: "continue", ctx: OK }).notice, "limitReached");
}

// ── Devam et: append a segment, limit counts all of them ───────────────
{
  let s = R(R(recordingAt(0), { type: "stop", at: 200000 }), { type: "segment", seg: seg(200000, true, "a") });
  s = R(s, { type: "continue", ctx: OK });
  assert.equal(s.phase, "starting");
  s = R(s, { type: "granted", seq: s.seq, at: 500000 });
  assert.equal(elapsedMs(s, 560000), 260000);
  // Warn and limit include the first segment.
  s = R(s, { type: "tick", at: 500000 + 70000 });
  assert.equal(s.notice, "limitSoon");
  s = R(s, { type: "tick", at: 500000 + 100000 });
  assert.equal(s.stopReason, "limit");
  s = R(s, { type: "segment", seg: seg(100500, true, "b") });
  assert.equal(s.segments.length, 2);
  assert.equal(segmentsMs(s), VOICE_MAX_MS);
  // A take that could not be decoded cannot be joined.
  const undecoded = R(R(recordingAt(0), { type: "stop", at: 5000 }), { type: "segment", seg: seg(5000, false) });
  assert.equal(canContinue(undecoded), false);
  assert.equal(R(undecoded, { type: "continue", ctx: OK }).notice, "cannotContinue");
  // Continue refused by the mic: back to the same preview.
  let c = R(R(R(recordingAt(0), { type: "stop", at: 5000 }), { type: "segment", seg: seg(5000) }), { type: "continue", ctx: OK });
  c = R(c, { type: "micFailed", seq: c.seq });
  assert.equal(c.phase, "preview");
  assert.equal(c.segments.length, 1);
}

// ── Recorder error keeps what was recorded ─────────────────────────────
{
  let s = R(recordingAt(0), { type: "recorderError", at: 9000 });
  assert.equal(s.phase, "stopping");
  s = R(s, { type: "segment", seg: seg(9000) });
  assert.equal(s.phase, "preview");
  assert.equal(s.notice, "recorderFailed");
  assert.ok(!s.autoSend);
  // Error with a pending send: kept, not sent.
  let p = R(recordingAt(0), { type: "send", at: 3000 });
  p = R(p, { type: "recorderError", at: 3000 });
  p = R(p, { type: "segment", seg: seg(3000) });
  assert.equal(p.phase, "preview");
  assert.ok(!p.autoSend);
}

// ── Chat switch: the take stays with its own chat ──────────────────────
{
  const rec = recordingAt(0, "dm:1");
  const { stash, next } = switchChat(rec, "group:9", null);
  assert.equal(stash.phase, "stopping", "a running take is stopped and kept");
  assert.equal(stash.convKey, "dm:1");
  assert.equal(next.phase, "idle");
  assert.equal(next.convKey, "group:9");
  // Coming back restores the preview of that chat (after its segment arrived).
  const kept = R(stash, { type: "segment", seg: seg(4000) });
  assert.equal(kept.phase, "preview");
  const back = switchChat(next, "dm:1", kept);
  assert.equal(back.next.phase, "preview");
  assert.equal(back.next.convKey, "dm:1");
  assert.equal(back.stash, null, "an idle bar leaves nothing behind");
  // A preview is kept unchanged (no notice, no send).
  const pv = { ...kept, notice: "limitReached", autoSend: true };
  const sw = switchChat(pv, "channel:3", null);
  assert.equal(sw.stash.phase, "preview");
  assert.equal(sw.stash.notice, null);
  assert.equal(sw.stash.autoSend, false, "switching chats never sends");
  // A tap that is still waiting for the mic leaves nothing (the engine drops the stream).
  const starting = R(initialVoiceState("dm:1"), { type: "tap", ctx: OK });
  assert.equal(switchChat(starting, "dm:2").stash, null);
  // Devam et still waiting for the mic: the takes so far stay as that chat's preview.
  const cont = R(kept, { type: "continue", ctx: OK });
  assert.equal(cont.phase, "starting");
  const sc = switchChat(cont, "dm:2");
  assert.equal(sc.stash.phase, "preview");
  assert.equal(sc.stash.segments.length, 1);
}

// ── Outbox: upload, progress, failure, retry, one upload per note ──────
{
  let it = newOutboxItem({ id: "n1", convKey: "dm:1", target: { kind: "dm", id: "1" }, ms: 12400, mime: "audio/webm;codecs=opus", peaks: [0.2, 0.5] });
  assert.equal(it.status, "queued");
  it = outboxReducer(it, { type: "start" });
  assert.equal(it.status, "uploading");
  assert.equal(it.attempts, 1);
  assert.equal(outboxReducer(it, { type: "start" }), it, "a second start while uploading is a no-op");
  it = outboxReducer(it, { type: "progress", progress: 0.64 });
  assert.equal(it.progress, 0.64);
  assert.equal(outboxReducer(it, { type: "progress", progress: 0.3 }).progress, 0.64, "progress never goes back");
  it = outboxReducer(it, { type: "fail", code: "FAILED", offline: true });
  assert.equal(it.status, "failed");
  assert.equal(it.offline, true);
  assert.ok(shouldAutoRetry(it, true));
  assert.ok(!shouldAutoRetry(it, false), "no retry while offline");
  it = outboxReducer(it, { type: "start", auto: true });
  assert.equal(it.attempts, 2);
  assert.equal(it.autoRetries, 1);
  it = outboxReducer(it, { type: "uploaded", upload: { url: "https://x/media/a.webm", mimeType: "audio/mp4", size: 900 } });
  assert.equal(it.upload.url, "https://x/media/a.webm");
  it = outboxReducer(it, { type: "done" });
  assert.equal(it.status, "sent");
  assert.equal(outboxReducer(it, { type: "start" }), it, "a sent note is never uploaded again");
  // Auto retry stops after a few tries, and never for a file the server refuses.
  const many = { ...outboxReducer(outboxReducer(newOutboxItem({ id: "n2" }), { type: "start" }), { type: "fail" }), autoRetries: OUTBOX_MAX_AUTO_RETRIES };
  assert.ok(!shouldAutoRetry(many, true));
  const big = outboxReducer(outboxReducer(newOutboxItem({ id: "n3" }), { type: "start" }), { type: "fail", code: "TOO_LARGE" });
  assert.ok(!shouldAutoRetry(big, true));
  // Cancel keeps the note (cancelled), interrupted after a reload is a failure with retry.
  const can = outboxReducer(outboxReducer(newOutboxItem({ id: "n4" }), { type: "start" }), { type: "cancel" });
  assert.equal(can.status, "cancelled");
  assert.ok(!shouldAutoRetry(can, true), "never retried after a cancel");
  assert.equal(outboxReducer(outboxReducer(can, { type: "start" }), { type: "progress", progress: 0.5 }).progress, 0.5, "Tekrar dene after a cancel uploads again");
  const intr = outboxReducer(newOutboxItem({ id: "n5" }), { type: "interrupted" });
  assert.equal(intr.status, "failed");
  assert.equal(intr.error, "INTERRUPTED");

  // The payload App.jsx sends: canonical duration, the chat it was recorded in, the reply read at send time.
  const pay = voiceMessagePayload({ ...it, replyMeta: { id: "m9" } }, it.upload);
  assert.equal(pay.mediaType, "voice");
  assert.equal(pay.duration, 12);
  assert.equal(pay.text, "__voice__:12");
  assert.equal(pay.mimeType, "audio/mp4");
  assert.deepEqual(pay.target, { kind: "dm", id: "1" });
  assert.deepEqual(pay.replyTo, { id: "m9" });
  assert.equal(voiceMessagePayload(newOutboxItem({ id: "x", ms: 400, mime: "audio/wav" }), { url: "u" }).originalName, "voice.wav");
  assert.deepEqual(voiceTarget({ dmUserId: 5 }), { kind: "dm", id: "5" });
  assert.deepEqual(voiceTarget({ groupId: "g" }), { kind: "group", id: "g" });
  assert.deepEqual(voiceTarget({ channelId: "c", serverId: "s" }), { kind: "channel", id: "c", serverId: "s" });
  assert.equal(voiceTarget({ channelId: "c" }), null);
}

// ── Audio math: real peaks, WAV, cache key ─────────────────────────────
{
  const n = 4800;
  const samples = new Float32Array(n);
  for (let i = 0; i < n; i += 1) samples[i] = i < n / 2 ? 0.05 * Math.sin(i) : 0.8 * Math.sin(i);
  const peaks = peaksFromSamples(samples, VOICE_PEAK_BARS);
  assert.equal(peaks.length, VOICE_PEAK_BARS);
  assert.ok(peaks.every((v) => v >= 0.08 && v <= 1));
  assert.ok(peaks[VOICE_PEAK_BARS - 1] > peaks[0], "the loud half reads louder");
  assert.equal(Math.max(...peaks), 1);
  assert.deepEqual(peaksFromSamples(new Float32Array(0), 4), [0.08, 0.08, 0.08, 0.08]);
  const lv = peaksFromLevels([0, 0.1, 0.4, 0.9, 0.2], 3);
  assert.equal(lv.length, 3);
  assert.equal(sanitizePeaks([1, 2]), null);
  assert.deepEqual(sanitizePeaks([0.5, 2, -1, "x"]), [0.5, 1, 0, 0]);
  const joined = concatSamples([new Float32Array([0.1, 0.2]), null, new Float32Array([0.3])]);
  assert.equal(joined.length, 3);
  assert.ok(Math.abs(joined[2] - 0.3) < 1e-6);
  const wav = new DataView(encodeWav(new Float32Array([0, 1, -1]), 24000));
  const tag = (o) => String.fromCharCode(...[0, 1, 2, 3].map((i) => wav.getUint8(o + i)));
  assert.equal(tag(0), "RIFF");
  assert.equal(tag(8), "WAVE");
  assert.equal(tag(36), "data");
  assert.equal(wav.getUint32(24, true), 24000);
  assert.equal(wav.getUint16(22, true), 1);
  assert.equal(wav.getUint32(40, true), 6);
  assert.equal(wav.getInt16(46, true), 32767);
  assert.equal(wav.getInt16(48, true), -32768);
  // The same stored file under a re-signed URL, a ref and the M4A copy shares its peaks.
  assert.equal(peaksKeyOf("https://h/storage/v1/object/sign/media-private/u/1733-ab.webm?token=1"), "1733-ab.webm");
  assert.equal(peaksKeyOf("https://h/x/1733-ab.webm.m4a?token=2"), "1733-ab.webm");
  assert.equal(peaksKeyOf("1733-ab.m4a"), "1733-ab.m4a");
  assert.equal(peaksKeyOf(""), "");
}

// ── Wiring (source checks) ──────────────────────────────────────────────
{
  const src = join(dirname(fileURLToPath(import.meta.url)), "..");
  const read = (p) => readFileSync(join(src, p), "utf8");
  const stripComments = (t) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
  const composer = stripComments(read("components/chat/MessageComposer.jsx"));
  assert.ok(!/new MediaRecorder|getUserMedia|AudioContext/.test(composer), "the composer has no recorder of its own");
  assert.ok(/<VoiceRecorderBar/.test(composer), "the composer renders the bar");
  assert.ok(/getReply: \(\) =>/.test(composer), "the reply is read when Gönder is tapped");
  const hook = read("hooks/useVoiceRecorder.js");
  assert.ok(/performance\.now\(\)/.test(hook), "durations come from real timestamps");
  assert.ok(!/setState\([^)]*=>[^)]*onSend/.test(hook), "never sends from a state updater");
  // A double tap returns the same "starting" state; only a new seq may capture (e2e found 2 captures).
  assert.equal((hook.match(/next\.phase !== "starting" \|\| next\.seq === before\.seq/g) || []).length, 2, "start / continueRecording capture only for a new seq");
  assert.ok(/ctx\.close\(\)/.test(hook) && /getTracks\?\.\(\)\.forEach\(\(tr\) => tr\.stop\(\)\)/.test(hook), "context closed and tracks stopped");
  assert.match(hook, /return \(\) => \{\s*park\(\);/, "unmount parks the take and frees the hardware");
  assert.match(hook, /const park = useCallback\(\(\) => \{[\s\S]*?takeRef\.current = newTake\(\);[\s\S]*?releaseStream\(live\.stream\);[\s\S]*?stopMeters\(\);\s*closeContext\(\);/, "park: stash first, then stop the mic, meters and context");
  const app = read("App.jsx");
  assert.ok(/const voiceTgt = isMediaObject && msg\.target/.test(app), "App.jsx sends a note to the chat it was recorded in");
  const list = read("components/chat/MessageList.jsx");
  assert.ok(/<VoiceOutbox convKey=\{voiceOutboxKey\}/.test(list), "the outbox is drawn in its own chat");
  const player = read("components/chat/VoiceMessagePlayer.jsx");
  assert.ok(!/waveformFromSeed/.test(player), "sent notes never show a made-up waveform");
  assert.ok(/VOICE_RATES = \[1, 1\.5, 2\]/.test(player), "speed chip 1x / 1.5x / 2x");
  const css = read("styles/voice-recorder.css");
  assert.ok(!/infinite/.test(css.replace(/\.vrec-dot\.is-live \{[^}]*\}/, "")), "only the live recording dot loops");
  for (const f of ["styles/app-layout.css", "styles/ui-polish.css", "styles/messages.css"]) {
    assert.ok(!/recording-bar|recording-pulse|composer-waveform|recordingPulse/.test(read(f)), `${f}: the old red slab is gone`);
  }
}

console.log("voiceRecorderModel.selftest.mjs: ok");
