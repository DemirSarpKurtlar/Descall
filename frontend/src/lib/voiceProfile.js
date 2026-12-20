/**
 * Voice capture and playback preferences shared by DM calls, group calls,
 * and server voice. Stored on this device only.
 */

const PROFILE_KEY = "descall:voiceProfile";
const LEGACY_NS_KEY = "descall:noiseSuppressionEnabled";
const VOLUME_KEY = "descall:participantVolumes";
const MUTE_KEY = "descall:localMute";

/**
 * Push-to-talk binding (voiceProfile.pttAccelerator). Until 4.6.x only these three fixed
 * combinations existed (a dropdown), and anything else was thrown away on read and write, so
 * users could not pick the key they wanted. They stay valid as the old ids; every other
 * binding is recorded in Settings > Ses ve Görüntü > Bas-konuş tuşu:
 *   "<mods>+<code>"  mods = any of mod (Ctrl or Cmd), alt, shift, in that order;
 *                    code = KeyboardEvent.code (physical key: "KeyV", "CapsLock", "F13",
 *                    "AltLeft", "Numpad0", "Backquote" ...), e.g. "KeyV", "mod+KeyB".
 *   "Mouse3" | "Mouse4" | "Mouse5"  middle / back / forward mouse button.
 * Escape is never a binding (it cancels recording).
 *
 * Right Alt is AltGr on Turkish, German and most European layouts, and Windows reports it with
 * Ctrl held (a fake left Ctrl goes down first), so "AltRight" never records or checks Ctrl:
 * "mod+AltRight" (recorded by 4.6.1 - 4.8.x) reads as "AltRight", and a bound "AltRight"
 * fires whether Ctrl shows as held or not.
 */
export const PTT_ACCELERATORS = [
  { id: "mod+shift+m", label: "Ctrl/Cmd+Shift+M", code: "KeyM", shift: true, mod: true },
  { id: "mod+shift+space", label: "Ctrl/Cmd+Shift+Space", code: "Space", shift: true, mod: true },
  { id: "alt+shift+m", label: "Alt+Shift+M", code: "KeyM", shift: true, alt: true },
];

/** Browser MouseEvent.button -> binding (0 left and 2 right are never bindable). */
export const PTT_MOUSE_BUTTONS = Object.freeze({ 1: "Mouse3", 3: "Mouse4", 4: "Mouse5" });
const MOUSE_BUTTON_OF = Object.freeze({ Mouse3: 1, Mouse4: 3, Mouse5: 4 });
const PTT_MOD_ORDER = ["mod", "alt", "shift"];
const PTT_CODE_RE = /^[A-Z][A-Za-z0-9]{1,30}$/;
const PTT_NEVER = new Set(["Escape", "Unidentified"]);

/** Which modifier flag a modifier key itself sets ("ShiftLeft" -> "shift"), else "". */
export function pttModifierOfCode(code) {
  const c = String(code || "");
  if (c === "ShiftLeft" || c === "ShiftRight") return "shift";
  if (c === "AltLeft" || c === "AltRight") return "alt";
  if (c === "ControlLeft" || c === "ControlRight" || c === "MetaLeft" || c === "MetaRight" || c === "OSLeft" || c === "OSRight") return "mod";
  return "";
}

/** Binding id -> { code, mod, alt, shift, mouse } or null when it is not a binding. */
export function parsePttBinding(id) {
  if (typeof id !== "string" || !id || id.length > 64) return null;
  const legacy = PTT_ACCELERATORS.find((item) => item.id === id);
  if (legacy) return { code: legacy.code, mod: Boolean(legacy.mod), alt: Boolean(legacy.alt), shift: Boolean(legacy.shift), mouse: 0 };
  if (Object.prototype.hasOwnProperty.call(MOUSE_BUTTON_OF, id)) {
    return { code: id, mod: false, alt: false, shift: false, mouse: MOUSE_BUTTON_OF[id] };
  }
  const parts = id.split("+");
  const code = parts.pop();
  if (!PTT_CODE_RE.test(code) || PTT_NEVER.has(code) || /^Mouse/.test(code)) return null;
  const spec = { code, mod: false, alt: false, shift: false, mouse: 0 };
  let last = -1;
  for (const part of parts) {
    const at = PTT_MOD_ORDER.indexOf(part);
    if (at <= last) return null; // unknown, repeated or out of order
    last = at;
    spec[part] = true;
  }
  // A modifier key never also lists its own flag ("shift+ShiftLeft" is just "ShiftLeft").
  const own = pttModifierOfCode(code);
  if (own && spec[own]) return null;
  if (code === "AltRight") spec.mod = false; // AltGr: Ctrl comes with it (see above)
  return spec;
}

export function isValidPttBinding(id) {
  return parsePttBinding(id) !== null;
}

/**
 * Binding recorded from a key press: the pressed physical key plus the modifiers held with
 * it. A modifier pressed alone binds that modifier key ("AltLeft"). Escape is null.
 */
export function pttBindingFromKeyEvent(event) {
  const code = String(event?.code || "");
  if (!PTT_CODE_RE.test(code) || PTT_NEVER.has(code)) return null;
  const own = pttModifierOfCode(code);
  const held = {
    mod: Boolean(event.ctrlKey || event.metaKey),
    alt: Boolean(event.altKey),
    shift: Boolean(event.shiftKey),
  };
  if (own) held[own] = false;
  if (code === "AltRight") held.mod = false; // AltGr reports Ctrl too
  const mods = PTT_MOD_ORDER.filter((m) => held[m]);
  const id = [...mods, code].join("+");
  return isValidPttBinding(id) ? id : null;
}

/** Binding recorded from a mouse button (middle / back / forward), else null. */
export function pttBindingFromMouseEvent(event) {
  return PTT_MOUSE_BUTTONS[event?.button] || null;
}

/**
 * Why a key press cannot be recorded, for the recorder's message: "cancel" (Escape),
 * "unknown" (the browser gives no physical key code: some Fn / vendor / IME keys) or ""
 * when it records. Mouse: "click" for the left / right button (they would make the whole
 * app unusable), "" for the bindable ones.
 */
export function pttUnusableKeyReason(event) {
  const code = String(event?.code || "");
  if (code === "Escape" || event?.key === "Escape") return "cancel";
  if (pttModifierOfCode(code)) return "";
  if (!PTT_CODE_RE.test(code) || PTT_NEVER.has(code)) return "unknown";
  return pttBindingFromKeyEvent(event) ? "" : "unknown";
}

export function pttUnusableMouseReason(event) {
  return event?.button === 0 || event?.button === 2 ? "click" : "";
}

const TEXT_CODE_RE = /^(Key[A-Z]|Digit[0-9]|Numpad[0-9]|NumpadDecimal|NumpadAdd|NumpadSubtract|NumpadMultiply|NumpadDivide|NumpadEnter|Space|Enter|Tab|Backspace|Delete|Backquote|Minus|Equal|BracketLeft|BracketRight|Backslash|IntlBackslash|IntlRo|IntlYen|Semicolon|Quote|Comma|Period|Slash|Arrow(Up|Down|Left|Right)|Home|End)$/;

/**
 * Does the binding type or move the caret in a text field (a plain letter, digit, Space,
 * arrow ...)? Those are not taken over while the focus is in a text field, so a "V" binding
 * still lets you write "v" in the chat. Ctrl / Cmd / Alt combinations always work.
 */
export function pttBindingTypesText(id) {
  const spec = parsePttBinding(id);
  if (!spec || spec.mouse || spec.mod || spec.alt) return false;
  return TEXT_CODE_RE.test(spec.code);
}

/** input / textarea / select / contenteditable (where typing goes). */
export function isTextEntryTarget(target) {
  if (!target || typeof target !== "object") return false;
  if (target.isContentEditable) return true;
  const tag = String(target.tagName || "").toUpperCase();
  if (tag === "TEXTAREA" || tag === "SELECT") return true;
  if (tag !== "INPUT") return false;
  const type = String(target.type || "text").toLowerCase();
  return !["checkbox", "radio", "button", "submit", "reset", "range", "color", "file", "image"].includes(type);
}

export const SOFT_CUE_TYPES = new Set([
  "userJoin",
  "userLeave",
  "channelJoin",
  "channelLeave",
  "mute",
  "unmute",
]);

export function defaultVoiceProfile() {
  return {
    noiseMode: "on",
    echoCancellation: true,
    autoGainControl: true,
    inputSensitivity: 45,
    pushToTalk: false,
    pttAccelerator: "mod+shift+m",
    // Push-to-talk "Bırakma gecikmesi": the mic stays open this long after the key is let go.
    pttReleaseDelayMs: 0,
  };
}

export const PTT_RELEASE_DELAY_MAX_MS = 1000;

/** 0..1000 ms in 10 ms steps; anything unreadable is 0 (release at once). */
export function clampReleaseDelay(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(PTT_RELEASE_DELAY_MAX_MS, Math.round(n / 10) * 10));
}

function storage() {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

function normalizeMode(value) {
  return value === "off" || value === "strong" ? value : "on";
}

export function readVoiceProfile() {
  const base = defaultVoiceProfile();
  const store = storage();
  if (!store) return base;
  try {
    const raw = store.getItem(PROFILE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return {
        ...base,
        ...parsed,
        noiseMode: normalizeMode(parsed?.noiseMode),
        echoCancellation: parsed?.echoCancellation !== false,
        autoGainControl: parsed?.autoGainControl !== false,
        inputSensitivity: clampSensitivity(parsed?.inputSensitivity),
        pushToTalk: Boolean(parsed?.pushToTalk),
        pttReleaseDelayMs: clampReleaseDelay(parsed?.pttReleaseDelayMs),
        pttAccelerator: isValidPttBinding(parsed?.pttAccelerator) ? parsed.pttAccelerator : base.pttAccelerator,
      };
    }
  } catch {
    /* fall through to the legacy boolean */
  }
  const legacy = store.getItem(LEGACY_NS_KEY);
  if (legacy === "0" || legacy === "false") base.noiseMode = "off";
  return base;
}

export function writeVoiceProfile(patch) {
  const next = { ...readVoiceProfile(), ...patch };
  next.noiseMode = normalizeMode(next.noiseMode);
  next.inputSensitivity = clampSensitivity(next.inputSensitivity);
  next.echoCancellation = next.echoCancellation !== false;
  next.autoGainControl = next.autoGainControl !== false;
  next.pushToTalk = Boolean(next.pushToTalk);
  next.pttReleaseDelayMs = clampReleaseDelay(next.pttReleaseDelayMs);
  if (!isValidPttBinding(next.pttAccelerator)) {
    next.pttAccelerator = defaultVoiceProfile().pttAccelerator;
  }
  const store = storage();
  try {
    store?.setItem(PROFILE_KEY, JSON.stringify(next));
    store?.setItem(LEGACY_NS_KEY, next.noiseMode === "off" ? "0" : "1");
  } catch {
    /* private mode */
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("descall:voice-profile", { detail: next }));
  }
  return next;
}

export function clampSensitivity(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 45;
  return Math.max(0, Math.min(100, Math.round(n)));
}

/**
 * Higher sensitivity opens the speaking gate on quieter speech.
 * Default (45) ≈ 0.030 RMS: normal speech on a laptop / phone mic after AGC
 * sits around 0.03–0.15, so the old 0.046 default missed quiet talkers and
 * made the ring flicker on and off mid-sentence.
 */
export function speakingThreshold(sensitivity = readVoiceProfile().inputSensitivity) {
  const s = clampSensitivity(sensitivity);
  return 0.045 - (s / 100) * 0.034;
}

export function audioBitrateForQuality(quality, { music = false } = {}) {
  if (music) {
    if (quality === "poor") return 48_000;
    if (quality === "fair") return 64_000;
    if (quality === "excellent") return 128_000;
    return 96_000;
  }
  if (quality === "excellent") return 64_000;
  if (quality === "fair") return 32_000;
  if (quality === "poor" || quality === "failed") return 24_000;
  return 48_000;
}

/**
 * RTCRtpReceiver.jitterBufferTarget is in milliseconds. null = browser default
 * (lowest delay) on a healthy link; a deeper target only once the link is
 * losing packets / jittery. Bench (10-20% loss, 40-70 ms jitter): 100-120 ms
 * cut concealed audio by ~25% vs the default.
 */
export function jitterBufferTargetMs(quality) {
  if (quality === "poor" || quality === "failed") return 120;
  if (quality === "fair") return 80;
  return null;
}

/**
 * Seconds, for engines that only have playoutDelayHint. null (browser default,
 * lowest delay) on a healthy link like jitterBufferTargetMs: the old 0.05 put a
 * 50 ms floor under every voice on a clean link.
 */
export function jitterBufferTargetSeconds(quality) {
  if (quality === "poor" || quality === "failed") return 0.16;
  if (quality === "fair") return 0.1;
  return null;
}

/**
 * `pipeline`: our WebAudio suppressor will process this capture. Only then is
 * the browser's own noise suppression turned off (no muddy double-NS); a
 * capture sent as is (native iOS, raw-mic fallback, no AudioWorklet) keeps it.
 */
export function captureConstraints(prefs = readVoiceProfile(), deviceId, { pipeline = true } = {}) {
  const neural = prefs.noiseMode !== "off";
  const browserNs = neural && !pipeline;
  const audio = {
    echoCancellation: { ideal: prefs.echoCancellation !== false },
    noiseSuppression: { ideal: browserNs },
    autoGainControl: { ideal: prefs.autoGainControl !== false },
    channelCount: { ideal: 1 },
    sampleRate: { ideal: 48000 },
    latency: { ideal: 0.01 },
    googEchoCancellation: prefs.echoCancellation !== false,
    googAutoGainControl: prefs.autoGainControl !== false,
    googNoiseSuppression: browserNs,
    googHighpassFilter: true,
  };
  if (!neural) {
    audio.noiseSuppression = { ideal: false };
    audio.googNoiseSuppression = false;
  }
  if (deviceId) audio.deviceId = { exact: deviceId };
  return audio;
}

// 3.7.27: the gate sits after the neural suppressor, which already removes
// steady noise. -52 / -62 dB kept quiet mics (laptop arrays, low OS input
// level) closed for whole sentences, the other side heard nothing. The
// thresholds are lower now and the mic failsafe (micFailsafe.js) switches to
// the raw mic if the processed output still stays silent while you talk.
// Polish 3.9.x (calls-03): it is a soft gate now (softGateWorklet.js). Closed
// means a floor (-30 / -40 dB), never digital zero; the gain glides with a
// 5 ms attack and a 120 / 150 ms release, and the hold is longer so pauses
// between words never close it.
export function gateSettings(mode) {
  if (mode === "strong") {
    return { openThreshold: -50, closeThreshold: -60, holdMs: 300, attackMs: 5, releaseMs: 150, floorDb: -40 };
  }
  return { openThreshold: -60, closeThreshold: -70, holdMs: 250, attackMs: 5, releaseMs: 120, floorDb: -30 };
}

export function agcCompressorSettings() {
  return { threshold: -30, knee: 12, ratio: 2.2, attack: 0.012, release: 0.28 };
}

export function clampGain(volume) {
  const n = Number(volume);
  if (!Number.isFinite(n)) return 1;
  return Math.max(0, Math.min(2, n));
}

export function readParticipantGain(userId) {
  if (userId == null) return null;
  const store = storage();
  if (!store) return null;
  try {
    const map = JSON.parse(store.getItem(VOLUME_KEY) || "{}");
    if (!Object.prototype.hasOwnProperty.call(map, String(userId))) return null;
    return clampGain(map[String(userId)]);
  } catch {
    return null;
  }
}

export function writeParticipantGain(userId, gain) {
  if (userId == null) return;
  const store = storage();
  if (!store) return;
  try {
    const map = JSON.parse(store.getItem(VOLUME_KEY) || "{}");
    map[String(userId)] = clampGain(gain);
    store.setItem(VOLUME_KEY, JSON.stringify(map));
  } catch {
    /* ignore */
  }
}

export function readLocalMute() {
  const store = storage();
  if (!store) return false;
  return store.getItem(MUTE_KEY) === "1";
}

export function writeLocalMute(muted) {
  try {
    storage()?.setItem(MUTE_KEY, muted ? "1" : "0");
  } catch {
    /* ignore */
  }
}

export function applyStoredMute(stream) {
  if (!stream || !readLocalMute()) return stream;
  stream.getAudioTracks?.().forEach((track) => {
    track.enabled = false;
  });
  return stream;
}

/** Persisted mute, or push-to-talk, starts the call silent until the user talks. */
export function primeCapturedMic(stream) {
  const muted = Boolean(readVoiceProfile().pushToTalk) || readLocalMute();
  stream?.getAudioTracks?.().forEach((track) => {
    track.enabled = !muted;
  });
  return muted;
}

const HEADSET_LABEL = /airpod|headphone|headset|bluetooth|buds|earbud/i;

export function nextMicDeviceId(reason, inputs, preferredId = "") {
  const list = inputs || [];
  if (reason === "headset-added") {
    const hit = list.find((device) => HEADSET_LABEL.test(device?.label || ""));
    return hit?.deviceId || "";
  }
  if (preferredId && list.some((device) => device?.deviceId === preferredId)) return preferredId;
  return "";
}

/**
 * First snapshot only records the device list. Later changes recapture when
 * the live mic disappeared or a headset showed up on the system default.
 */
export function micRecapturePlan({
  previousIds = [],
  inputs = [],
  currentDeviceId = "",
  preferredId = "",
} = {}) {
  const inputIds = inputs.map((device) => device?.deviceId).filter(Boolean);
  const firstSnapshot = previousIds.length === 0;
  const addedLabels = firstSnapshot
    ? []
    : inputs
        .filter((device) => device?.deviceId && !previousIds.includes(device.deviceId))
        .map((device) => device.label);
  const reason = shouldRecaptureMic({ currentDeviceId, inputIds, preferredId, addedLabels });
  if (!reason) return { reason: null, deviceId: preferredId || "" };
  return { reason, deviceId: nextMicDeviceId(reason, inputs, preferredId) };
}

export function participantVolumePercent(liveGain, userId) {
  const remembered = liveGain != null ? liveGain : readParticipantGain(userId);
  const gain = remembered == null ? 1 : remembered;
  return Math.round(clampGain(gain) * 100);
}

export function networkQualityBucket(quality) {
  const q = String(quality || "").toLowerCase();
  if (q === "excellent" || q === "good") return "good";
  if (q === "fair" || q === "medium") return "medium";
  if (q === "poor" || q === "failed" || q === "lost" || q === "weak") return "poor";
  return "";
}

export function networkQualityTooltipKey(quality) {
  const bucket = networkQualityBucket(quality);
  if (bucket === "good") return "Connection is good";
  if (bucket === "medium") return "Connection is medium. Voice bitrate is reduced.";
  if (bucket === "poor") return "Connection is poor. Extra redundancy is on to ride out packet loss.";
  return "";
}

/**
 * current-missing: headphones unplugged.
 * preferred-missing: the saved device is gone.
 * headset-added: a new headset appeared while following the system default.
 */
export function shouldRecaptureMic({ currentDeviceId = "", inputIds = [], preferredId = "", addedLabels = [] } = {}) {
  const ids = inputIds.filter(Boolean);
  if (preferredId && !ids.includes(preferredId)) return "preferred-missing";
  if (currentDeviceId && !ids.includes(currentDeviceId)) return "current-missing";
  if (!preferredId && addedLabels.some((label) => /airpod|headphone|headset|bluetooth|buds|earbud/i.test(String(label || "")))) {
    return "headset-added";
  }
  return null;
}

export function matchPushToTalkEvent(event, acceleratorId) {
  const spec = parsePttBinding(acceleratorId);
  if (!spec || !event || event.repeat) return false;
  if (spec.mouse) {
    const type = String(event.type || "");
    return (type === "mousedown" || type === "mouseup") && event.button === spec.mouse;
  }
  if (event.code !== spec.code) return false;
  // A key bound on its own also talks while another modifier is held for something else
  // (Shift to run in a game, Ctrl on Caps Lock ...): only a combination asks for its exact
  // modifiers, so Ctrl+M never fires for Ctrl+Shift+M. A typing key (V, Space ...) only
  // takes an extra Shift, so Ctrl+C / Ctrl+V keep copying and pasting.
  if (!spec.mod && !spec.alt && !spec.shift) {
    if (!TEXT_CODE_RE.test(spec.code)) return true;
    return !event.ctrlKey && !event.metaKey && !event.altKey;
  }
  const own = pttModifierOfCode(spec.code);
  if (own !== "shift" && Boolean(event.shiftKey) !== spec.shift) return false;
  if (own !== "alt" && Boolean(event.altKey) !== spec.alt) return false;
  if (own !== "mod" && spec.code !== "AltRight" && Boolean(event.metaKey || event.ctrlKey) !== spec.mod) return false;
  return true;
}

/**
 * Release that ends a held push-to-talk binding: the main key (or mouse button), or one of
 * the modifiers the combination needs. matchPushToTalkEvent wants the exact combination, so
 * a keyup of M after Shift or Ctrl was already let go never matched and the microphone
 * stayed open until the next press (releasing a modifier a few ms before the letter is
 * common).
 */
export function isPushToTalkRelease(event, acceleratorId) {
  const spec = parsePttBinding(acceleratorId);
  if (!spec || !event) return false;
  if (spec.mouse) return event.type === "mouseup" && event.button === spec.mouse;
  if (event.type !== "keyup") return false;
  if (event.code === spec.code) return true;
  const key = String(event.key || "");
  if (spec.shift && key === "Shift") return true;
  if (spec.alt && key === "Alt") return true;
  if (spec.mod && (key === "Control" || key === "Meta")) return true;
  return false;
}

export function softCueVolume(base) {
  const n = Number(base);
  const v = Number.isFinite(n) ? n : 1;
  return Math.max(0, Math.min(1, v * 0.55));
}

function mergeFmtp(existing, desired) {
  const map = new Map();
  for (const part of String(existing || "").split(";")) {
    if (!part.trim()) continue;
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    map.set(part.slice(0, idx).trim(), part.slice(idx + 1).trim());
  }
  for (const [key, value] of Object.entries(desired)) map.set(key, value);
  return [...map.entries()].map(([key, value]) => `${key}=${value}`).join(";");
}

export function opusFmtp(options = {}) {
  const bitrate = Number(options.maxAverageBitrate) || 48_000;
  const stereo = Boolean(options.stereo);
  return mergeFmtp("", {
    minptime: "10",
    ptime: "20",
    maxplaybackrate: "48000",
    "sprop-maxcapturerate": "48000",
    useinbandfec: options.fec === false ? "0" : "1",
    usedtx: options.dtx === false ? "0" : "1",
    stereo: stereo ? "1" : "0",
    "sprop-stereo": stereo ? "1" : "0",
    maxaveragebitrate: String(bitrate),
    cbr: "0",
  });
}

/** Rewrite Opus fmtp so voice offers ask for FEC, DTX, 48 kHz and a bitrate cap. */
export function tuneOpusSdp(sdp, options = {}) {
  if (typeof sdp !== "string" || !/opus\/48000/i.test(sdp)) return sdp;
  const nl = sdp.includes("\r\n") ? "\r\n" : "\n";
  const lines = sdp.split(/\r\n|\n/);
  const opusPts = new Set();
  for (const line of lines) {
    const match = line.match(/^a=rtpmap:(\d+)\s+opus\/48000/i);
    if (match) opusPts.add(match[1]);
  }
  if (!opusPts.size) return sdp;
  const fmtpLine = opusFmtp(options);
  const hasFmtp = new Set();
  const out = [];
  for (const line of lines) {
    const fmtp = line.match(/^a=fmtp:(\d+)\s+/);
    if (fmtp && opusPts.has(fmtp[1])) {
      out.push(`a=fmtp:${fmtp[1]} ${fmtpLine}`);
      hasFmtp.add(fmtp[1]);
      continue;
    }
    out.push(line);
    const rtp = line.match(/^a=rtpmap:(\d+)\s+opus\/48000/i);
    if (rtp && !hasFmtp.has(rtp[1])) {
      const later = lines.some((candidate) => candidate.startsWith(`a=fmtp:${rtp[1]} `));
      if (!later) {
        out.push(`a=fmtp:${rtp[1]} ${fmtpLine}`);
        hasFmtp.add(rtp[1]);
      }
    }
  }
  return out.join(nl);
}

/**
 * Voice Opus cap on the wire (calls-05). Voice links prefer RED
 * (preferVoiceCodecs), which carries every frame twice: at the old 48 kb/s cap
 * one voice stream measured ~72 kb/s, ~145 kb/s upstream in a 3-person mesh,
 * itself a source of loss on weak uplinks. Speech Opus at 32 kb/s is close to
 * transparent; with RED that is ~50 kb/s per stream.
 */
export const VOICE_RED_OPUS_BITRATE = 32_000;

export function opusOptionsForSenders(senders) {
  const music = (senders || []).some((sender) => {
    const track = sender?.track;
    if (track?.kind !== "audio") return false;
    // Screen/tab audio is tagged music (and descall-screen-audio). Voice DTX
    // and mono on that m-line drop system audio the remote cannot turn back up.
    if (track.contentHint === "music") return true;
    return track.__descallRole === "screen-audio";
  });
  return {
    maxAverageBitrate: music ? audioBitrateForQuality("excellent", { music }) : VOICE_RED_OPUS_BITRATE,
    stereo: music,
    dtx: !music,
    fec: true,
  };
}

export function liveKitRoomOptions(prefs = readVoiceProfile()) {
  return {
    adaptiveStream: true,
    dynacast: true,
    audioCaptureDefaults: {
      echoCancellation: prefs.echoCancellation !== false,
      noiseSuppression: false,
      autoGainControl: prefs.autoGainControl !== false,
      channelCount: 1,
      sampleRate: 48000,
    },
    publishDefaults: {
      dtx: true,
      red: true,
      forceStereo: false,
      audioPreset: { maxBitrate: 48_000 },
    },
  };
}

export function liveKitMicPublishOptions(source) {
  return {
    source,
    dtx: true,
    red: true,
    forceStereo: false,
    audioPreset: { maxBitrate: audioBitrateForQuality("good") },
  };
}

// 3.0.0 (C1): the winner is remembered for a while so the next join skips the
// probe, and the first endpoint that answers wins (no waiting for the slowest).
export const LIVEKIT_PICK_TTL_MS = 10 * 60 * 1000;
let liveKitPick = null; // { key, url, at }

export function _resetLiveKitPickForTests() {
  liveKitPick = null;
}

export async function pickFastestLiveKitUrl(urls, { fetchImpl, now = () => Date.now(), timeoutMs = 700, onProbe } = {}) {
  const list = [...new Set((urls || []).map((url) => String(url || "").trim()).filter(Boolean))];
  if (list.length <= 1) return list[0] || "";
  const key = list.join("|");
  if (liveKitPick && liveKitPick.key === key && now() - liveKitPick.at < LIVEKIT_PICK_TTL_MS) return liveKitPick.url;
  const probe = fetchImpl || (typeof fetch === "function" ? fetch : null);
  if (!probe) return list[0];
  onProbe?.();
  const winner = await new Promise((resolve) => {
    let left = list.length;
    const timers = [];
    const done = (url) => {
      timers.forEach((t) => clearTimeout(t));
      resolve(url);
    };
    for (const url of list) {
      const httpUrl = url.replace(/^ws/i, "http");
      const ctrl = typeof AbortController !== "undefined" ? new AbortController() : null;
      timers.push(setTimeout(() => ctrl?.abort(), timeoutMs));
      Promise.resolve()
        .then(() => probe(httpUrl, { method: "GET", mode: "no-cors", signal: ctrl?.signal }))
        .then(
          () => done(url),
          () => {
            left -= 1;
            if (left === 0) done("");
          }
        );
    }
  });
  if (winner) liveKitPick = { key, url: winner, at: now() };
  return winner || list[0];
}

export function claimVoiceAudioSession() {
  try {
    const session = typeof navigator !== "undefined" ? navigator.audioSession : null;
    if (session && "type" in session) session.type = "play-and-record";
  } catch {
    /* browsers without the audio session API keep the default */
  }
}

/**
 * Audio session type after a voice session (call, group call, voice channel) ended:
 * WebKit's own choice again ("auto"). Left on "play-and-record", every later message
 * sound started the voice category (non-mixable: another app's audio or Picture in
 * Picture video paused, and the earpiece route). Anything else is not ours to change.
 */
export function audioSessionTypeAfterVoice(current) {
  return current === "play-and-record" ? "auto" : null;
}

export function releaseVoiceAudioSession() {
  try {
    const session = typeof navigator !== "undefined" ? navigator.audioSession : null;
    if (!session || !("type" in session)) return;
    const next = audioSessionTypeAfterVoice(session.type);
    if (next) session.type = next;
  } catch {
    /* browsers without the audio session API keep the default */
  }
}

/**
 * Receiver jitter buffer for the link quality. jitterBufferTarget is in
 * MILLISECONDS (null = browser default); the old playoutDelayHint is in
 * seconds. This used to write the seconds value (0.05-0.16) into
 * jitterBufferTarget, i.e. 0.16 ms, right after applyAdaptiveJitterBuffer
 * had set 80-120 ms on the same receivers: on a lossy group / server voice
 * link the deeper buffer was undone on every stats tick (choppy audio).
 */
export function tuneAudioReceiver(receiver, quality = "good") {
  if (!receiver) return;
  if ("jitterBufferTarget" in receiver) {
    try {
      receiver.jitterBufferTarget = jitterBufferTargetMs(quality);
    } catch {
      /* out of range on some builds: keep the browser default */
    }
    return;
  }
  try {
    if (typeof receiver.playoutDelayHint === "number" || "playoutDelayHint" in receiver) {
      receiver.playoutDelayHint = jitterBufferTargetSeconds(quality);
    }
  } catch {
    /* older browsers ignore the hint */
  }
}

export function preferVoiceCodecs(transceiver) {
  if (!transceiver || typeof RTCRtpSender === "undefined" || !RTCRtpSender.getCapabilities) return;
  try {
    const caps = RTCRtpSender.getCapabilities("audio");
    if (!caps?.codecs?.length || typeof transceiver.setCodecPreferences !== "function") return;
    const rank = (codec) => {
      const mime = String(codec?.mimeType || "").toLowerCase();
      if (mime === "audio/red") return 0;
      if (mime === "audio/opus") return 1;
      return 2;
    };
    transceiver.setCodecPreferences([...caps.codecs].sort((a, b) => rank(a) - rank(b)));
  } catch {
    /* setCodecPreferences throws if the list is not a subset on some browsers */
  }
}
