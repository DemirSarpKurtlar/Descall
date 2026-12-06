// Opus fmtp per audio m-line (codec audit, Dec 2026).
// Run from frontend/: node src/lib/opusSdpPlan.selftest.mjs
import assert from "node:assert/strict";
import {
  MUSIC_OPUS,
  VOICE_OPUS,
  audioSectionRoles,
  isMusicTrack,
  opusPlanForPeer,
  tuneLocalDescriptionSdp,
  tuneOpusSdpPlan,
} from "./opusSdpPlan.js";

// 1. Voice: FEC on, DTX on, mono, 32 kb/s Opus (RED doubles it on the wire).
//    Music: stereo, no DTX (quiet passages of a share are content).
assert.equal(VOICE_OPUS.dtx, true);
assert.equal(VOICE_OPUS.fec, true);
assert.equal(VOICE_OPUS.stereo, false);
assert.equal(VOICE_OPUS.maxAverageBitrate, 32_000);
assert.equal(MUSIC_OPUS.dtx, false);
assert.equal(MUSIC_OPUS.stereo, true);
assert.equal(MUSIC_OPUS.maxAverageBitrate, 128_000);

assert.equal(isMusicTrack({ kind: "audio", contentHint: "music" }), true);
assert.equal(isMusicTrack({ kind: "audio", contentHint: "", __descallRole: "screen-audio" }), true);
assert.equal(isMusicTrack({ kind: "audio", contentHint: "speech" }), false);
assert.equal(isMusicTrack({ kind: "video", contentHint: "music" }), false);
assert.equal(isMusicTrack(null), false);

// 2. Roles: known mids win, else the first audio line is voice and later ones are screen audio.
assert.deepEqual(audioSectionRoles(["0"]), ["voice"]);
assert.deepEqual(audioSectionRoles(["0", "2"]), ["voice", "music"]);
assert.deepEqual(audioSectionRoles(["0", "2"], { voiceMids: new Set(["0"]), musicMids: new Set() }), ["voice", "music"]);
// My screen audio is the only audio sender (no mic): the next line is still voice.
assert.deepEqual(audioSectionRoles(["0", "1"], { voiceMids: new Set(), musicMids: new Set(["0"]) }), ["music", "voice"]);
// The mic line is known but not first (recycled m-line): it is still the voice line.
assert.deepEqual(audioSectionRoles(["3", "4"], { voiceMids: new Set(["4"]), musicMids: new Set() }), ["music", "voice"]);
// Brand-new sections have no mid yet.
assert.deepEqual(audioSectionRoles([null, null]), ["voice", "music"]);

// 3. One description with a mic line, a camera line and a screen-audio line.
const sdp = [
  "v=0",
  "o=- 1 2 IN IP4 127.0.0.1",
  "s=-",
  "t=0 0",
  "a=group:BUNDLE 0 1 2",
  "m=audio 9 UDP/TLS/RTP/SAVPF 63 111 0",
  "c=IN IP4 0.0.0.0",
  "a=mid:0",
  "a=sendrecv",
  "a=rtpmap:63 red/48000/2",
  "a=fmtp:63 111/111",
  "a=rtpmap:111 opus/48000/2",
  "a=rtcp-fb:111 transport-cc",
  "a=fmtp:111 minptime=10;useinbandfec=1",
  "a=rtpmap:0 PCMU/8000",
  "m=video 9 UDP/TLS/RTP/SAVPF 96",
  "a=mid:1",
  "a=rtpmap:96 VP8/90000",
  "m=audio 9 UDP/TLS/RTP/SAVPF 111",
  "a=mid:2",
  "a=recvonly",
  "a=rtpmap:111 opus/48000/2",
  "",
].join("\r\n");

const tuned = tuneOpusSdpPlan(sdp, { voice: VOICE_OPUS, music: MUSIC_OPUS, voiceMids: new Set(), musicMids: new Set() });
const sections = tuned.split(/\r\nm=/);
assert.equal(sections.length, 4);
const [, mic, video, share] = sections;
assert.match(mic, /a=fmtp:111 [^\r\n]*usedtx=1/);
assert.match(mic, /a=fmtp:111 [^\r\n]*stereo=0/);
assert.match(mic, /a=fmtp:111 [^\r\n]*useinbandfec=1/);
assert.match(mic, /a=fmtp:111 [^\r\n]*maxaveragebitrate=32000/);
assert.match(mic, /a=fmtp:63 111\/111/, "RED fmtp untouched");
assert.ok(!/a=fmtp:0 /.test(mic), "no fmtp invented for PCMU");
assert.equal(video, "video 9 UDP/TLS/RTP/SAVPF 96\r\na=mid:1\r\na=rtpmap:96 VP8/90000", "video section untouched");
// The remote's screen audio comes to me as stereo music without DTX (it used to be 32 kb/s mono voice).
assert.match(share, /a=rtpmap:111 opus\/48000\/2\r\na=fmtp:111 [^\r\n]*stereo=1/, "fmtp inserted right after the rtpmap");
assert.match(share, /usedtx=0/);
assert.match(share, /maxaveragebitrate=128000/);
assert.ok(tuned.endsWith("\r\n"), "line ending kept");
assert.equal((tuned.match(/a=fmtp:111 /g) || []).length, 2, "one opus fmtp per audio section");

// 4. Untouched input.
assert.equal(tuneOpusSdpPlan("v=0\r\n"), "v=0\r\n");
assert.equal(tuneOpusSdpPlan(undefined), undefined);
const noOpus = "v=0\nm=audio 9 RTP 0\na=rtpmap:0 PCMU/8000\n";
assert.equal(tuneOpusSdpPlan(noOpus), noOpus);

// 5. Read from the peer connection: my screen-audio sender is music, my mic is voice,
//    transceivers without a mid (not negotiated yet) are left to the order rule.
const pc = {
  getTransceivers: () => [
    { mid: "0", sender: { track: { kind: "audio", contentHint: "speech" } } },
    { mid: "1", sender: { track: { kind: "video" } } },
    { mid: "2", sender: { track: { kind: "audio", contentHint: "music", __descallRole: "screen-audio" } } },
    { mid: "3", sender: { track: null } },
    { mid: null, sender: { track: { kind: "audio" } } },
  ],
};
const plan = opusPlanForPeer(pc);
assert.deepEqual([...plan.voiceMids], ["0"]);
assert.deepEqual([...plan.musicMids], ["2"]);
assert.equal(plan.voice, VOICE_OPUS);
assert.equal(plan.music, MUSIC_OPUS);
assert.deepEqual(opusPlanForPeer(null), { voice: VOICE_OPUS, music: MUSIC_OPUS, voiceMids: new Set(), musicMids: new Set() });
assert.deepEqual(opusPlanForPeer({ getTransceivers: () => { throw new Error("closed"); } }).voiceMids, new Set());

// 6. While I share, my description no longer asks the other side to send its MIC as
//    128 kb/s stereo (the old single fmtp leaked the music settings onto every line).
const sharing = tuneLocalDescriptionSdp(pc, sdp.replace("a=mid:2\r\na=recvonly", "a=mid:2\r\na=sendonly"));
const [, micLine, , shareLine] = sharing.split(/\r\nm=/);
assert.match(micLine, /stereo=0/);
assert.match(micLine, /maxaveragebitrate=32000/);
assert.match(shareLine, /stereo=1/);

// 7. Re-tuning an already tuned description is stable (re-sent offers, rollbacks).
assert.equal(tuneOpusSdpPlan(tuned, { voiceMids: new Set(), musicMids: new Set() }), tuned);

console.log("opusSdpPlan.selftest ok");
