/**
 * Pure parts of Settings > Ses ve Görüntü (components/settings/v4/VoiceTab.jsx):
 * level meter maths, the threshold line, status tiles, key caps, camera labels
 * and what "Varsayılanlara dön" resets. No DOM, no storage: selftest in
 * voiceTabModel.selftest.mjs.
 */
import { defaultVoiceProfile, parsePttBinding, speakingThreshold } from "./voiceProfile.js";
import { DEFAULT_OUTPUT_VOLUME } from "./outputVolume.js";
import { DEFAULT_JOIN_SOUND_PREFS } from "./joinSoundPrefs.js";

export const METER_SEGMENTS = 32;
export const METER_SEGMENTS_SMALL = 18;
export const METER_FLOOR_DB = -60;

/** RMS (0..1) -> dBFS, never below the meter floor. */
export function rmsToDb(rms) {
  const n = Number(rms);
  if (!Number.isFinite(n) || n <= 0) return METER_FLOOR_DB;
  return Math.max(METER_FLOOR_DB, Math.min(0, 20 * Math.log10(n)));
}

/** dBFS -> 0..1 along the meter (floor .. 0 dB). */
export function dbToFraction(db) {
  const n = Number(db);
  if (!Number.isFinite(n)) return 0;
  return Math.max(0, Math.min(1, (n - METER_FLOOR_DB) / -METER_FLOOR_DB));
}

/** RMS of a float time-domain buffer. */
export function bufferRms(samples) {
  if (!samples || !samples.length) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i += 1) sum += samples[i] * samples[i];
  return Math.sqrt(sum / samples.length);
}

/**
 * Segment states for a level (0..1): "" (dark), "on" (green), "on y" (loud, yellow-green)
 * and "on r" (near clipping).
 */
export function meterSegments(fraction, count = METER_SEGMENTS) {
  const n = Math.max(1, Math.round(count));
  const lit = Math.round(Math.max(0, Math.min(1, Number(fraction) || 0)) * n);
  const out = [];
  for (let i = 0; i < n; i += 1) {
    if (i >= lit) out.push("");
    else if (i >= Math.floor(n * 0.92)) out.push("on r");
    else if (i >= Math.floor(n * 0.75)) out.push("on y");
    else out.push("on");
  }
  return out;
}

/** Where the "you are speaking" line sits on the meter for a sensitivity (0..100). */
export function thresholdFraction(sensitivity) {
  return dbToFraction(rmsToDb(speakingThreshold(sensitivity)));
}

/** Whole dB for the "-18 dB" label (the floor reads as the floor). */
export function dbLabelValue(db) {
  const n = Math.round(Number(db));
  return Number.isFinite(n) ? Math.max(METER_FLOOR_DB, Math.min(0, n)) : METER_FLOOR_DB;
}

/** Above the speaking threshold right now? */
export function isAboveThreshold(rms, sensitivity) {
  return Number(rms) > speakingThreshold(sensitivity);
}

/** "ready" (listed or system default), "missing" (saved id not plugged in), "none" (no device at all). */
export function deviceStatus(selectedId, devices) {
  const list = Array.isArray(devices) ? devices : [];
  if (!list.length) return "none";
  if (!selectedId || selectedId === "default") return "ready";
  return list.some((d) => d?.deviceId === selectedId) ? "ready" : "missing";
}

/** Label of the chosen device ("" = system default). `fallback(kind, id)` names unlabeled ones. */
export function selectedDeviceName(selectedId, devices, { systemDefault = "", notConnected = "", fallback } = {}) {
  const list = Array.isArray(devices) ? devices : [];
  if (!selectedId) {
    // The system default: browsers list it as "default" with its real name ("Default - Razer ...").
    // Cameras (and Firefox) have no "default" entry: the first device is the one used.
    const def = list.find((d) => d?.deviceId === "default") || list[0] || null;
    const label = def?.label ? String(def.label).replace(/^(Default|Varsayılan)\s*[-:]\s*/i, "") : "";
    return label || systemDefault;
  }
  const hit = list.find((d) => d?.deviceId === selectedId);
  if (!hit) return notConnected || systemDefault;
  return hit.label || (typeof fallback === "function" ? fallback(hit) : "") || systemDefault;
}

/** Short id for an unlabeled device ("Microphone 3fa1c2"). */
export function shortDeviceId(deviceId) {
  return String(deviceId || "").replace(/[^a-z0-9]/gi, "").slice(0, 6) || "1";
}

/** "720p" / "1080p" / "480p" from a camera track's settings, else "". */
export function resolutionLabel(settings) {
  const w = Number(settings?.width) || 0;
  const h = Number(settings?.height) || 0;
  const short = Math.min(w, h) || h || w;
  if (!short) return "";
  return `${Math.round(short)}p`;
}

export function frameRateValue(settings) {
  const f = Number(settings?.frameRate);
  return Number.isFinite(f) && f > 0 ? Math.round(f) : 0;
}

/** Which "footer" line the noise tile shows: echo + AGC state. */
export function processingFootKey(profile) {
  const echo = profile?.echoCancellation !== false;
  const agc = profile?.autoGainControl !== false;
  if (echo && agc) return "s4v.footEchoAgc";
  if (echo) return "s4v.footEcho";
  if (agc) return "s4v.footAgc";
  return "s4v.footNone";
}

/**
 * The noise suppression chip: "off" when the mode is off, "raw" while a live session
 * fell back to the plain microphone, else "on".
 */
export function noiseStatus({ mode, fallback = null, sessionActive = false } = {}) {
  if (mode === "off") return "off";
  if (sessionActive && fallback) return "raw";
  return "on";
}

export const NOISE_MODES = Object.freeze(["off", "on", "strong"]);

const PTT_CODE_LABELS = Object.freeze({
  Backquote: "`", Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]", Backslash: "\\",
  IntlBackslash: "<", Semicolon: ";", Quote: "'", Comma: ",", Period: ".", Slash: "/",
  ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→",
  CapsLock: "Caps Lock", ScrollLock: "Scroll Lock", NumLock: "Num Lock", PrintScreen: "Print Screen",
  PageUp: "Page Up", PageDown: "Page Down", ContextMenu: "Menu", Backspace: "Backspace",
  NumpadDecimal: "Num .", NumpadAdd: "Num +", NumpadSubtract: "Num -", NumpadMultiply: "Num *",
  NumpadDivide: "Num /", NumpadEnter: "Num Enter",
});

/** One key cap for a KeyboardEvent.code ("KeyV" -> "V", "ShiftLeft" -> "L Shift", "Mouse4" -> "Mouse 4"). */
export function pttCodeLabel(code, { mac = false, spaceLabel = "Space" } = {}) {
  const c = String(code || "");
  if (c === "Space") return spaceLabel;
  if (/^Key[A-Z]$/.test(c)) return c.slice(3);
  if (/^Digit[0-9]$/.test(c)) return c.slice(5);
  if (/^Numpad[0-9]$/.test(c)) return `Num ${c.slice(6)}`;
  if (/^Mouse[345]$/.test(c)) return `Mouse ${c.slice(5)}`;
  const side = /(Left|Right)$/.exec(c);
  if (side && /^(Shift|Control|Alt|Meta|OS)(Left|Right)$/.test(c)) {
    const base = c.slice(0, -side[1].length);
    const name = base === "Control" ? (mac ? "Control" : "Ctrl") : base === "Alt" ? (mac ? "Option" : "Alt") : base === "Shift" ? "Shift" : mac ? "Cmd" : "Win";
    return `${side[1] === "Left" ? "L" : "R"} ${name}`;
  }
  return PTT_CODE_LABELS[c] || c;
}

/** Key caps of a push-to-talk binding, e.g. ["Ctrl", "Shift", "M"] (Cmd on a Mac). */
export function acceleratorCaps(acceleratorId, { mac = false, spaceLabel = "Space" } = {}) {
  const spec = parsePttBinding(acceleratorId) || parsePttBinding(defaultVoiceProfile().pttAccelerator);
  const caps = [];
  if (spec.mod) caps.push(mac ? "Cmd" : "Ctrl");
  if (spec.alt) caps.push(mac ? "Option" : "Alt");
  if (spec.shift) caps.push("Shift");
  caps.push(pttCodeLabel(spec.code, { mac, spaceLabel }));
  return caps;
}

/** Everything "Varsayılanlara dön" puts back (devices = system default). */
export function voiceTabDefaults() {
  return {
    profile: defaultVoiceProfile(),
    audioIn: "",
    audioOut: "",
    videoIn: "",
    outputVolume: DEFAULT_OUTPUT_VOLUME,
    mirror: true,
    joinSounds: { ...DEFAULT_JOIN_SOUND_PREFS },
    msgSounds: true,
    callSounds: true,
    iosOutput: "",
    hearYourself: false,
  };
}

/** Is anything on the page different from the defaults? (enables the button) */
export function differsFromDefaults(state) {
  const d = voiceTabDefaults();
  const s = state || {};
  const p = s.profile || {};
  for (const [k, v] of Object.entries(d.profile)) if (p[k] !== undefined && p[k] !== v) return true;
  if ((s.audioIn || "") !== d.audioIn || (s.audioOut || "") !== d.audioOut || (s.videoIn || "") !== d.videoIn) return true;
  if (s.outputVolume !== undefined && s.outputVolume !== d.outputVolume) return true;
  if (s.mirror !== undefined && s.mirror !== d.mirror) return true;
  if (s.joinSounds && (s.joinSounds.enabled !== d.joinSounds.enabled || s.joinSounds.volume !== d.joinSounds.volume)) return true;
  if (s.msgSounds === false || s.callSounds === false) return true;
  if (s.iosOutput) return true;
  return false;
}

/** iPhone output segment icon kind from a native route / pref id. */
export function iosRouteIcon(id, kind = "") {
  const k = String(kind || id || "");
  if (!id) return "auto";
  if (k === "receiver") return "earpiece";
  if (k === "speaker") return "speaker";
  if (/bluetooth|airpod|hfp|a2dp|ble/i.test(k)) return "bluetooth";
  return "headset";
}
