/**
 * Opus settings per audio m-line (codec audit, Dec 2026, "ses kalitesi çok kötü").
 *
 * The Opus fmtp parameters of a description describe what its AUTHOR wants to
 * RECEIVE (RFC 7587 section 7.1; libwebrtc builds the send codec from the
 * REMOTE description): `usedtx`, `stereo`, `maxaveragebitrate` in my answer
 * decide how the other side encodes what it sends to me. The old munging put
 * one fmtp on every audio m-line and picked it from MY OWN senders, so:
 *   - a friend's screen / tab audio came to me as 32 kb/s mono with DTX (my
 *     answer had no music sender, so it asked for voice on every m-line):
 *     music and game audio in a share sounded thin, and quiet passages were
 *     cut by DTX;
 *   - while I shared, my offer asked the other side to send its MICROPHONE as
 *     128 kb/s stereo without DTX (the music settings leaked onto the mic m-line).
 * Now every audio m-line gets the settings of what it carries:
 *   - the voice line (the transceiver of the mic, else the first audio m-line):
 *     VOICE_OPUS;
 *   - a screen-audio line (my screen-audio sender, or any other audio m-line:
 *     the only extra audio transceivers this app creates are the dedicated
 *     screen-audio senders, lib/screenShareIdentity.js addDedicatedSender):
 *     MUSIC_OPUS.
 * Every description goes through commitLocalDescription (webrtcPeerFactory.js),
 * first offers, answers, renegotiations, ICE restarts and re-sent offers alike,
 * so the settings never fall back to browser defaults on a re-offer.
 *
 * Voice keeps the same settings as before (DTX on, FEC on, mono, 32 kb/s).
 * DTX off was measured with e2e/voice-codec (12 s speech-like signal, 3 seeds,
 * room floor -58 / -78 dBFS, clean and 10 % loss + 40 ms jitter): it was no
 * better (concealment 1.5-3 % with DTX vs ~4.3 % without, word-tail error
 * 2.6-7.3 dB vs 7.0-9.8 dB, +2-6 kb/s), so it is not changed here.
 */
import { audioBitrateForQuality, opusFmtp } from "./voiceProfile.js";

/**
 * Voice m-line. Voice links prefer RED (preferVoiceCodecs), each frame is sent
 * twice, so 32 kb/s Opus is ~50 kb/s on the wire; the adaptive audio profile
 * (adaptiveBitrate.js) raises the sender cap to 48-64 kb/s on good links.
 */
export const VOICE_OPUS = Object.freeze({
  maxAverageBitrate: 32_000,
  stereo: false,
  dtx: true,
  fec: true,
});

/** Screen / tab / game audio: stereo, no DTX (quiet passages are content). */
export const MUSIC_OPUS = Object.freeze({
  maxAverageBitrate: audioBitrateForQuality("excellent", { music: true }),
  stereo: true,
  dtx: false,
  fec: true,
});

/** A local track that carries screen / tab / app audio, not a microphone. */
export function isMusicTrack(track) {
  if (!track || track.kind !== "audio") return false;
  if (track.__descallRole === "screen-audio") return true;
  return track.contentHint === "music";
}

/**
 * Which negotiated audio mids carry voice and which carry music, read from the
 * peer connection. Brand-new transceivers have no mid until the description is
 * set; tuneOpusSdpPlan's fallback rule covers them.
 */
export function opusPlanForPeer(pc) {
  const voiceMids = new Set();
  const musicMids = new Set();
  let transceivers = [];
  try {
    transceivers = pc?.getTransceivers?.() || [];
  } catch {
    transceivers = [];
  }
  for (const t of transceivers) {
    const mid = t?.mid;
    if (mid == null) continue;
    const track = t.sender?.track || null;
    if (!track || track.kind !== "audio") continue;
    if (isMusicTrack(track)) musicMids.add(String(mid));
    else voiceMids.add(String(mid));
  }
  return { voice: VOICE_OPUS, music: MUSIC_OPUS, voiceMids, musicMids };
}

/**
 * Role of each audio m-section, in SDP order: "voice" | "music".
 * Known mids win; otherwise the first audio m-section is the voice line and
 * every later one is screen audio.
 */
export function audioSectionRoles(mids, { voiceMids = new Set(), musicMids = new Set() } = {}) {
  let voiceSeen = false;
  return mids.map((mid) => {
    const key = mid == null ? null : String(mid);
    let role;
    if (key != null && musicMids.has(key)) role = "music";
    else if (key != null && voiceMids.has(key)) role = "voice";
    else if (!voiceSeen && voiceMids.size === 0) role = "voice";
    else role = "music";
    if (role === "voice") voiceSeen = true;
    return role;
  });
}

function rewriteSection(lines, fmtpLine) {
  const opusPts = new Set();
  for (const line of lines) {
    const match = line.match(/^a=rtpmap:(\d+)\s+opus\/48000/i);
    if (match) opusPts.add(match[1]);
  }
  if (!opusPts.size) return lines;
  const hasFmtp = new Set();
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const fmtp = line.match(/^a=fmtp:(\d+)\s+/);
    if (fmtp && opusPts.has(fmtp[1])) {
      out.push(`a=fmtp:${fmtp[1]} ${fmtpLine}`);
      hasFmtp.add(fmtp[1]);
      continue;
    }
    out.push(line);
    const rtp = line.match(/^a=rtpmap:(\d+)\s+opus\/48000/i);
    if (rtp && !hasFmtp.has(rtp[1])) {
      const later = lines.slice(i + 1).some((candidate) => candidate.startsWith(`a=fmtp:${rtp[1]} `));
      if (!later) {
        out.push(`a=fmtp:${rtp[1]} ${fmtpLine}`);
        hasFmtp.add(rtp[1]);
      }
    }
  }
  return out;
}

/**
 * Rewrite the Opus fmtp of every audio m-section with the settings of its role.
 * `plan` = { voice, music, voiceMids, musicMids } (opusPlanForPeer). Sections
 * that are not audio, and SDPs without Opus, come back untouched.
 */
export function tuneOpusSdpPlan(sdp, plan = {}) {
  if (typeof sdp !== "string" || !/opus\/48000/i.test(sdp)) return sdp;
  const nl = sdp.includes("\r\n") ? "\r\n" : "\n";
  const lines = sdp.split(/\r\n|\n/);
  const sections = [];
  let current = { kind: null, lines: [] };
  for (const line of lines) {
    if (line.startsWith("m=")) {
      sections.push(current);
      current = { kind: line.slice(2).split(" ")[0], lines: [line] };
    } else {
      current.lines.push(line);
    }
  }
  sections.push(current);
  const audio = sections.filter((s) => s.kind === "audio");
  const mids = audio.map((s) => {
    const line = s.lines.find((l) => l.startsWith("a=mid:"));
    return line ? line.slice(6).trim() : null;
  });
  const roles = audioSectionRoles(mids, plan);
  const voiceFmtp = opusFmtp(plan.voice || VOICE_OPUS);
  const musicFmtp = opusFmtp(plan.music || MUSIC_OPUS);
  audio.forEach((section, index) => {
    section.lines = rewriteSection(section.lines, roles[index] === "music" ? musicFmtp : voiceFmtp);
  });
  return sections.flatMap((s) => s.lines).join(nl);
}

/** The description to set locally: commitLocalDescription's one entry point. */
export function tuneLocalDescriptionSdp(pc, sdp) {
  return tuneOpusSdpPlan(sdp, opusPlanForPeer(pc));
}
