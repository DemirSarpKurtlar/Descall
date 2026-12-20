import assert from "node:assert/strict";
import {
  audioBitrateForQuality,
  clampGain,
  jitterBufferTargetSeconds,
  jitterBufferTargetMs,
  isPushToTalkRelease,
  isTextEntryTarget,
  isValidPttBinding,
  matchPushToTalkEvent,
  parsePttBinding,
  pttBindingFromKeyEvent,
  pttBindingFromMouseEvent,
  pttBindingTypesText,
  pttUnusableKeyReason,
  pttUnusableMouseReason,
  opusFmtp,
  opusOptionsForSenders,
  micRecapturePlan,
  networkQualityTooltipKey,
  shouldRecaptureMic,
  softCueVolume,
  speakingThreshold,
  tuneOpusSdp,
} from "./voiceProfile.js";

assert.equal(audioBitrateForQuality("excellent"), 64_000);
assert.equal(audioBitrateForQuality("good"), 48_000);
assert.equal(audioBitrateForQuality("fair"), 32_000);
assert.equal(audioBitrateForQuality("poor"), 24_000);
assert.equal(audioBitrateForQuality("good", { music: true }), 96_000);
const voiceOnly = opusOptionsForSenders([{ track: { kind: "audio", contentHint: "speech" } }]);
assert.equal(voiceOnly.dtx, true);
assert.equal(voiceOnly.stereo, false);
// calls-05: voice goes out as RED (each frame twice), so the Opus cap is 32 kb/s.
assert.equal(voiceOnly.maxAverageBitrate, 32_000);
const withShare = opusOptionsForSenders([
  { track: { kind: "audio", contentHint: "speech" } },
  { track: { kind: "audio", contentHint: "", __descallRole: "screen-audio" } },
]);
assert.equal(withShare.dtx, false);
assert.equal(withShare.stereo, true);
assert.equal(withShare.maxAverageBitrate, 128_000);

assert.equal(jitterBufferTargetSeconds("good"), null, "healthy link: browser default, no 50 ms floor");
assert.equal(jitterBufferTargetSeconds("fair"), 0.1);
assert.equal(jitterBufferTargetSeconds("poor"), 0.16);

assert.ok(speakingThreshold(100) < speakingThreshold(0));
assert.ok(speakingThreshold(45) > 0.022 && speakingThreshold(45) < 0.036);
assert.ok(speakingThreshold(100) >= 0.008, "max sensitivity must stay above the noise floor");

assert.equal(clampGain(3), 2);
assert.equal(clampGain(-1), 0);
assert.equal(clampGain(1.5), 1.5);

const fmtp = opusFmtp({ maxAverageBitrate: 48000, stereo: false, dtx: true, fec: true });
assert.match(fmtp, /useinbandfec=1/);
assert.match(fmtp, /usedtx=1/);
assert.match(fmtp, /maxaveragebitrate=48000/);
assert.match(fmtp, /stereo=0/);

const sdp = [
  "v=0",
  "m=audio 9 UDP/TLS/RTP/SAVPF 111",
  "a=rtpmap:111 opus/48000/2",
  "a=fmtp:111 minptime=10;useinbandfec=1",
].join("\r\n");
const tuned = tuneOpusSdp(sdp, { maxAverageBitrate: 48000, dtx: true, fec: true, stereo: false });
assert.match(tuned, /a=fmtp:111 .*usedtx=1/);
assert.match(tuned, /useinbandfec=1/);
assert.equal(tuneOpusSdp("v=0\r\n"), "v=0\r\n");

assert.equal(shouldRecaptureMic({ currentDeviceId: "a", inputIds: ["b"], preferredId: "" }), "current-missing");
assert.equal(shouldRecaptureMic({ currentDeviceId: "a", inputIds: ["a"], preferredId: "gone" }), "preferred-missing");
assert.equal(
  shouldRecaptureMic({ currentDeviceId: "a", inputIds: ["a", "b"], preferredId: "", addedLabels: ["AirPods Pro"] }),
  "headset-added"
);
assert.equal(shouldRecaptureMic({ currentDeviceId: "a", inputIds: ["a"], preferredId: "" }), null);
assert.equal(
  micRecapturePlan({
    previousIds: [],
    inputs: [{ deviceId: "mic", label: "Mic" }, { deviceId: "buds", label: "AirPods" }],
    currentDeviceId: "mic",
    preferredId: "",
  }).reason,
  null
);
assert.equal(
  micRecapturePlan({
    previousIds: ["mic"],
    inputs: [{ deviceId: "mic", label: "Mic" }, { deviceId: "buds", label: "AirPods" }],
    currentDeviceId: "mic",
    preferredId: "",
  }).deviceId,
  "buds"
);
assert.equal(networkQualityTooltipKey("fair"), "Connection is medium. Voice bitrate is reduced.");
assert.equal(networkQualityTooltipKey("excellent"), "Connection is good");
assert.equal(networkQualityTooltipKey("lost"), "Connection is poor. Extra redundancy is on to ride out packet loss.");

assert.equal(matchPushToTalkEvent({ code: "KeyM", shiftKey: true, ctrlKey: true }, "mod+shift+m"), true);
assert.equal(matchPushToTalkEvent({ code: "KeyM", shiftKey: true, ctrlKey: true, repeat: true }, "mod+shift+m"), false);
assert.equal(matchPushToTalkEvent({ code: "KeyM", shiftKey: false, ctrlKey: true }, "mod+shift+m"), false);

// 4.6.x: any key, combination or mouse middle / side button (was three fixed combinations).
for (const id of ["mod+shift+m", "mod+shift+space", "alt+shift+m", "KeyV", "CapsLock", "F13", "mod+KeyB", "alt+shift+Digit4", "AltLeft", "ControlRight", "mod+ShiftLeft", "Numpad0", "Backquote", "Mouse3", "Mouse4", "Mouse5"]) {
  assert.ok(isValidPttBinding(id), `valid: ${id}`);
}
for (const id of ["", "Escape", "mod+Escape", "shift+mod+KeyV", "mod+mod+KeyV", "ctrl+KeyV", "shift+ShiftLeft", "Mouse1", "Mouse0", "mod+Mouse4", "keyv", "KeyV+mod", null, 42, "x".repeat(80)]) {
  assert.equal(isValidPttBinding(id), false, `invalid: ${String(id).slice(0, 20)}`);
}
assert.deepEqual(parsePttBinding("mod+shift+m"), { code: "KeyM", mod: true, alt: false, shift: true, mouse: 0 });
assert.deepEqual(parsePttBinding("Mouse4"), { code: "Mouse4", mod: false, alt: false, shift: false, mouse: 3 });

// Recording.
assert.equal(pttBindingFromKeyEvent({ code: "KeyV" }), "KeyV");
assert.equal(pttBindingFromKeyEvent({ code: "KeyB", ctrlKey: true }), "mod+KeyB");
assert.equal(pttBindingFromKeyEvent({ code: "KeyB", metaKey: true, shiftKey: true, altKey: true }), "mod+alt+shift+KeyB");
assert.equal(pttBindingFromKeyEvent({ code: "AltLeft", altKey: false }), "AltLeft", "a modifier alone binds itself");
assert.equal(pttBindingFromKeyEvent({ code: "ShiftLeft", ctrlKey: true, shiftKey: true }), "mod+ShiftLeft");
assert.equal(pttBindingFromKeyEvent({ code: "Escape" }), null);
assert.equal(pttBindingFromKeyEvent({ code: "" }), null);
assert.equal(pttBindingFromMouseEvent({ button: 3 }), "Mouse4");
assert.equal(pttBindingFromMouseEvent({ button: 4 }), "Mouse5");
assert.equal(pttBindingFromMouseEvent({ button: 1 }), "Mouse3");
assert.equal(pttBindingFromMouseEvent({ button: 0 }), null, "left click is never a binding");
assert.equal(pttBindingFromMouseEvent({ button: 2 }), null, "right click is never a binding");

// Matching.
assert.equal(matchPushToTalkEvent({ type: "keydown", code: "KeyV" }, "KeyV"), true);
assert.equal(matchPushToTalkEvent({ type: "keydown", code: "KeyV", ctrlKey: true }, "KeyV"), false, "Ctrl+V is paste, not V");
assert.equal(matchPushToTalkEvent({ type: "keydown", code: "KeyB", ctrlKey: true }, "mod+KeyB"), true);
assert.equal(matchPushToTalkEvent({ type: "keydown", code: "KeyB", metaKey: true }, "mod+KeyB"), true, "Cmd on a Mac");
assert.equal(matchPushToTalkEvent({ type: "keydown", code: "AltLeft", altKey: true }, "AltLeft"), true, "own modifier flag ignored");
assert.equal(matchPushToTalkEvent({ type: "keydown", code: "AltRight", altKey: true }, "AltLeft"), false);
assert.equal(matchPushToTalkEvent({ type: "keydown", code: "ShiftLeft", shiftKey: true, ctrlKey: true }, "mod+ShiftLeft"), true);
assert.equal(matchPushToTalkEvent({ type: "keydown", code: "CapsLock" }, "CapsLock"), true);
assert.equal(matchPushToTalkEvent({ type: "keydown", code: "CapsLock", repeat: true }, "CapsLock"), false);
assert.equal(matchPushToTalkEvent({ type: "mousedown", button: 3 }, "Mouse4"), true);
assert.equal(matchPushToTalkEvent({ type: "mousedown", button: 4 }, "Mouse4"), false);
assert.equal(matchPushToTalkEvent({ type: "keydown", code: "Mouse4" }, "Mouse4"), false);
assert.equal(matchPushToTalkEvent({ type: "keydown", code: "KeyM", ctrlKey: true, shiftKey: true }, "mod+shift+KeyM"), true);

// AltGr (right Alt on Turkish / German / most EU layouts): Windows reports Ctrl with it.
assert.equal(pttBindingFromKeyEvent({ code: "AltRight", ctrlKey: true, altKey: true }), "AltRight", "AltGr records as itself, no Ctrl");
assert.equal(pttBindingFromKeyEvent({ code: "AltRight", shiftKey: true }), "shift+AltRight");
assert.equal(matchPushToTalkEvent({ type: "keydown", code: "AltRight", ctrlKey: true, altKey: true }, "AltRight"), true, "AltGr talks although Ctrl shows as held");
assert.equal(matchPushToTalkEvent({ type: "keydown", code: "AltRight", ctrlKey: true, altKey: true }, "mod+AltRight"), true, "old 4.6.1 recording reads as AltRight");
assert.ok(isValidPttBinding("mod+AltRight"));
assert.deepEqual(parsePttBinding("mod+AltRight"), { code: "AltRight", mod: false, alt: false, shift: false, mouse: 0 });
// A key bound alone keeps talking with another modifier held (Shift to run, Ctrl ...).
assert.equal(matchPushToTalkEvent({ type: "keydown", code: "CapsLock", shiftKey: true, ctrlKey: true }, "CapsLock"), true);
assert.equal(matchPushToTalkEvent({ type: "keydown", code: "F13", altKey: true }, "F13"), true);
assert.equal(matchPushToTalkEvent({ type: "keydown", code: "KeyV", shiftKey: true }, "KeyV"), true, "Shift held to run");
assert.equal(matchPushToTalkEvent({ type: "keydown", code: "KeyC", ctrlKey: true }, "KeyC"), false, "Ctrl+C keeps copying");
assert.equal(matchPushToTalkEvent({ type: "keydown", code: "AltLeft", altKey: true, shiftKey: true }, "AltLeft"), true);
assert.equal(matchPushToTalkEvent({ type: "keydown", code: "KeyM", ctrlKey: true }, "mod+shift+m"), false, "a combination stays exact");
assert.equal(matchPushToTalkEvent({ type: "keydown", code: "KeyB", ctrlKey: true, shiftKey: true }, "mod+KeyB"), false);
// Turkish keyboard keys are physical codes: "ö" = Comma, "ç" = Period, "<" = IntlBackslash.
for (const code of ["Comma", "Period", "BracketLeft", "BracketRight", "Semicolon", "Quote", "IntlBackslash", "Backslash", "Minus", "Equal", "F24", "NumpadEnter", "Pause", "ScrollLock", "ContextMenu", "MediaPlayPause", "AudioVolumeMute", "Insert", "PrintScreen", "MetaLeft", "OSRight"]) {
  assert.equal(pttBindingFromKeyEvent({ code }), code, `records ${code}`);
  assert.equal(matchPushToTalkEvent({ type: "keydown", code }, code), true, `matches ${code}`);
}
// The recorder's honest messages.
assert.equal(pttUnusableKeyReason({ code: "Escape", key: "Escape" }), "cancel");
assert.equal(pttUnusableKeyReason({ code: "", key: "Unidentified" }), "unknown", "a key without a physical code (Fn ...)");
assert.equal(pttUnusableKeyReason({ code: "Unidentified" }), "unknown");
assert.equal(pttUnusableKeyReason({ code: "KeyV" }), "");
assert.equal(pttUnusableKeyReason({ code: "ShiftLeft", shiftKey: true }), "", "a modifier waits for its release");
assert.equal(pttUnusableMouseReason({ button: 0 }), "click");
assert.equal(pttUnusableMouseReason({ button: 2 }), "click");
assert.equal(pttUnusableMouseReason({ button: 3 }), "");

// Release.
assert.equal(isPushToTalkRelease({ type: "keyup", code: "KeyV" }, "KeyV"), true);
assert.equal(isPushToTalkRelease({ type: "keyup", code: "KeyX", key: "Control" }, "mod+KeyB"), true, "modifier let go first");
assert.equal(isPushToTalkRelease({ type: "keyup", code: "ControlLeft", key: "Control" }, "KeyV"), false);
assert.equal(isPushToTalkRelease({ type: "keyup", code: "AltLeft", key: "Alt" }, "AltLeft"), true);
assert.equal(isPushToTalkRelease({ type: "mouseup", button: 3 }, "Mouse4"), true);
assert.equal(isPushToTalkRelease({ type: "mouseup", button: 0 }, "Mouse4"), false);
assert.equal(isPushToTalkRelease({ type: "keyup", code: "KeyM", key: "m" }, "mod+shift+m"), true);

// Typing keys are left to text fields.
assert.equal(pttBindingTypesText("KeyV"), true);
assert.equal(pttBindingTypesText("Space"), true);
assert.equal(pttBindingTypesText("shift+KeyV"), true);
assert.equal(pttBindingTypesText("mod+KeyV"), false);
assert.equal(pttBindingTypesText("alt+KeyV"), false);
assert.equal(pttBindingTypesText("CapsLock"), false);
assert.equal(pttBindingTypesText("F13"), false);
assert.equal(pttBindingTypesText("AltLeft"), false);
assert.equal(pttBindingTypesText("Mouse4"), false);
assert.equal(isTextEntryTarget({ tagName: "INPUT", type: "text" }), true);
assert.equal(isTextEntryTarget({ tagName: "INPUT", type: "checkbox" }), false);
assert.equal(isTextEntryTarget({ tagName: "TEXTAREA" }), true);
assert.equal(isTextEntryTarget({ tagName: "DIV", isContentEditable: true }), true);
assert.equal(isTextEntryTarget({ tagName: "BUTTON" }), false);
assert.equal(isTextEntryTarget(null), false);

assert.equal(softCueVolume(1), 0.55);
assert.ok(softCueVolume(0.2) < 0.2);

console.log("voiceProfile.selftest: ok");

// 2.13.8 call quality: fullband 20 ms Opus, ms jitter targets only on lossy links.
assert.match(fmtp, /maxplaybackrate=48000/);
assert.match(fmtp, /sprop-maxcapturerate=48000/);
assert.match(fmtp, /ptime=20/);
assert.equal(jitterBufferTargetMs("good"), null);
assert.equal(jitterBufferTargetMs("excellent"), null);
assert.equal(jitterBufferTargetMs("fair"), 80);
assert.equal(jitterBufferTargetMs("poor"), 120);
assert.equal(audioBitrateForQuality("excellent", { music: true }), 128_000);
