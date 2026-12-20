// Settings > Ses ve Görüntü pure parts (lib/voiceTabModel.js) and the page wiring.
// Run: node frontend/src/lib/voiceTabModel.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  METER_FLOOR_DB,
  METER_SEGMENTS,
  acceleratorCaps,
  accelTokenCode,
  bufferRms,
  dbLabelValue,
  dbToFraction,
  deviceStatus,
  differsFromDefaults,
  frameRateValue,
  iosRouteIcon,
  isAboveThreshold,
  meterSegments,
  noiseStatus,
  processingFootKey,
  pttCodeLabel,
  resolutionLabel,
  rmsToDb,
  selectedDeviceName,
  shortDeviceId,
  thresholdFraction,
  voiceTabDefaults,
} from "./voiceTabModel.js";
import { defaultVoiceProfile, speakingThreshold } from "./voiceProfile.js";

// dB maths.
assert.equal(rmsToDb(0), METER_FLOOR_DB);
assert.equal(rmsToDb(-1), METER_FLOOR_DB);
assert.equal(rmsToDb(1), 0);
assert.equal(Math.round(rmsToDb(0.1)), -20);
assert.equal(dbToFraction(METER_FLOOR_DB), 0);
assert.equal(dbToFraction(0), 1);
assert.equal(dbToFraction(-30), 0.5);
assert.equal(dbToFraction("x"), 0);
assert.equal(dbLabelValue(-18.4), -18);
assert.equal(dbLabelValue(-99), METER_FLOOR_DB);
assert.equal(dbLabelValue(NaN), METER_FLOOR_DB);
assert.equal(bufferRms(new Float32Array([0.5, -0.5, 0.5, -0.5])), 0.5);
assert.equal(bufferRms(null), 0);

// Segments: dark above the level, green, then yellow, then red near the top.
{
  const none = meterSegments(0);
  assert.equal(none.length, METER_SEGMENTS);
  assert.ok(none.every((s) => s === ""));
  const full = meterSegments(1);
  assert.equal(full.filter((s) => s.startsWith("on")).length, METER_SEGMENTS);
  assert.equal(full[0], "on");
  assert.equal(full.at(-1), "on r");
  assert.ok(full.includes("on y"));
  const half = meterSegments(0.5, 10);
  assert.deepEqual(half, ["on", "on", "on", "on", "on", "", "", "", "", ""]);
  assert.equal(meterSegments(2, 4).length, 4, "clamped");
}

// The threshold line moves left (quieter speech counts) as sensitivity goes up.
{
  const lo = thresholdFraction(0);
  const mid = thresholdFraction(45);
  const hi = thresholdFraction(100);
  assert.ok(lo > mid && mid > hi, `${lo} > ${mid} > ${hi}`);
  assert.ok(mid > 0 && mid < 1);
  assert.equal(isAboveThreshold(speakingThreshold(45) + 0.001, 45), true);
  assert.equal(isAboveThreshold(speakingThreshold(45) - 0.001, 45), false);
}

// Devices.
{
  const mics = [
    { deviceId: "default", label: "Default - Razer Seiren Mini", kind: "audioinput" },
    { deviceId: "abc123def", label: "Razer Seiren Mini", kind: "audioinput" },
    { deviceId: "zzz999", label: "", kind: "audioinput" },
  ];
  const opts = { systemDefault: "Sistem varsayılanı", notConnected: "Kayıtlı cihaz (bağlı değil)", fallback: (d) => `Mikrofon ${shortDeviceId(d.deviceId)}` };
  assert.equal(selectedDeviceName("", mics, opts), "Razer Seiren Mini", "default shows the real name");
  assert.equal(selectedDeviceName("abc123def", mics, opts), "Razer Seiren Mini");
  assert.equal(selectedDeviceName("zzz999", mics, opts), "Mikrofon zzz999");
  assert.equal(selectedDeviceName("gone", mics, opts), "Kayıtlı cihaz (bağlı değil)");
  assert.equal(selectedDeviceName("", [], opts), "Sistem varsayılanı");
  assert.equal(selectedDeviceName("", [{ deviceId: "cam1", label: "Logitech C920 HD" }], opts), "Logitech C920 HD", "cameras have no default entry");
  assert.equal(deviceStatus("", mics), "ready");
  assert.equal(deviceStatus("abc123def", mics), "ready");
  assert.equal(deviceStatus("gone", mics), "missing");
  assert.equal(deviceStatus("", []), "none");
  assert.equal(shortDeviceId("a-b_c.d/e*fgh"), "abcdef");
  assert.equal(shortDeviceId(""), "1");
}

// Camera labels.
assert.equal(resolutionLabel({ width: 1280, height: 720 }), "720p");
assert.equal(resolutionLabel({ width: 720, height: 1280 }), "720p", "portrait phone camera");
assert.equal(resolutionLabel({}), "");
assert.equal(frameRateValue({ frameRate: 29.97 }), 30);
assert.equal(frameRateValue({}), 0);

// Noise status and the tile footer.
assert.equal(noiseStatus({ mode: "off" }), "off");
assert.equal(noiseStatus({ mode: "on" }), "on");
assert.equal(noiseStatus({ mode: "strong", fallback: "processed-silent", sessionActive: true }), "raw");
assert.equal(noiseStatus({ mode: "strong", fallback: "processed-silent", sessionActive: false }), "on", "an old fallback with no session is not shown");
assert.equal(processingFootKey({}), "s4v.footEchoAgc");
assert.equal(processingFootKey({ echoCancellation: false }), "s4v.footAgc");
assert.equal(processingFootKey({ autoGainControl: false }), "s4v.footEcho");
assert.equal(processingFootKey({ echoCancellation: false, autoGainControl: false }), "s4v.footNone");

// Key caps.
assert.deepEqual(acceleratorCaps("mod+shift+m"), ["Ctrl", "Shift", "M"]);
assert.deepEqual(acceleratorCaps("mod+shift+m", { mac: true }), ["Cmd", "Shift", "M"]);
assert.deepEqual(acceleratorCaps("mod+shift+space", { spaceLabel: "Boşluk" }), ["Ctrl", "Shift", "Boşluk"]);
assert.deepEqual(acceleratorCaps("alt+shift+m"), ["Alt", "Shift", "M"]);
assert.deepEqual(acceleratorCaps("nope"), ["Ctrl", "Shift", "M"], "unknown falls back to the default");
assert.deepEqual(acceleratorCaps("KeyV"), ["V"]);
assert.deepEqual(acceleratorCaps("mod+alt+Digit4", { mac: true }), ["Cmd", "Option", "4"]);
assert.deepEqual(acceleratorCaps("CapsLock"), ["Caps Lock"]);
assert.deepEqual(acceleratorCaps("AltLeft"), ["L Alt"]);
assert.deepEqual(acceleratorCaps("mod+ShiftRight"), ["Ctrl", "R Shift"]);
assert.deepEqual(acceleratorCaps("Mouse4"), ["Mouse 4"]);
assert.deepEqual(acceleratorCaps("Numpad0"), ["Num 0"]);
assert.deepEqual(acceleratorCaps("Backquote"), ["`"]);
assert.deepEqual(acceleratorCaps("F13"), ["F13"]);
assert.deepEqual(acceleratorCaps("Space", { spaceLabel: "Boşluk" }), ["Boşluk"]);

// Localised names and the user's keyboard layout (a Turkish Q keyboard: Comma = "ö",
// Period = "ç", Quote = "i", KeyI = "ı", IntlBackslash = "<").
{
  const names = { left: "Sol {key}", right: "Sağ {key}", mouse3: "Fare orta tuşu", mouse4: "Fare geri tuşu", mouse5: "Fare ileri tuşu", menu: "Menü tuşu" };
  const trq = new Map([["Comma", "ö"], ["Period", "ç"], ["Quote", "i"], ["KeyI", "ı"], ["IntlBackslash", "<"], ["Semicolon", "ş"], ["BracketLeft", "ğ"], ["BracketRight", "ü"], ["KeyV", "v"]]);
  assert.deepEqual(acceleratorCaps("Comma", { layout: trq }), ["Ö"]);
  assert.deepEqual(acceleratorCaps("Period", { layout: trq }), ["Ç"]);
  assert.deepEqual(acceleratorCaps("Quote", { layout: trq }), ["İ"], "Turkish capital dotted I");
  assert.deepEqual(acceleratorCaps("KeyI", { layout: trq }), ["I"]);
  assert.deepEqual(acceleratorCaps("IntlBackslash", { layout: trq }), ["<"]);
  assert.deepEqual(acceleratorCaps("mod+Semicolon", { layout: trq }), ["Ctrl", "Ş"]);
  assert.deepEqual(acceleratorCaps("Comma"), [","], "no layout: the US character");
  assert.deepEqual(acceleratorCaps("AltRight", { names }), ["Sağ Alt"]);
  assert.deepEqual(acceleratorCaps("ControlLeft", { names }), ["Sol Ctrl"]);
  assert.deepEqual(acceleratorCaps("Mouse4", { names }), ["Fare geri tuşu"]);
  assert.deepEqual(acceleratorCaps("Mouse3", { names }), ["Fare orta tuşu"]);
  assert.deepEqual(acceleratorCaps("ContextMenu", { names }), ["Menü tuşu"]);
  assert.deepEqual(acceleratorCaps("F13", { layout: trq }), ["F13"], "layout only for printing keys");
  assert.equal(pttCodeLabel("NumpadEnter"), "Num Enter");
  assert.equal(pttCodeLabel("Comma", { layout: new Map([["Comma", " "]]) }), ",", "a blank layout entry is ignored");
  // Descall+ accelerator keys read through the same names.
  assert.equal(accelTokenCode("RAlt"), "AltRight");
  assert.equal(accelTokenCode("LControl"), "ControlLeft");
  assert.equal(accelTokenCode("num5"), "Numpad5");
  assert.equal(accelTokenCode("numenter"), "NumpadEnter");
  assert.equal(accelTokenCode("M"), "KeyM");
  assert.equal(accelTokenCode("7"), "Digit7");
  assert.equal(accelTokenCode(","), "Comma");
  assert.equal(accelTokenCode("Up"), "ArrowUp");
  assert.equal(accelTokenCode("IntlBackslash"), "IntlBackslash");
  assert.equal(pttCodeLabel(accelTokenCode("RAlt"), { names }), "Sağ Alt");
}

// Defaults ("Varsayılanlara dön").
{
  const d = voiceTabDefaults();
  assert.deepEqual(d.profile, defaultVoiceProfile());
  assert.equal(d.profile.pttReleaseDelayMs, 0);
  assert.equal(d.audioIn, "");
  assert.equal(d.audioOut, "");
  assert.equal(d.videoIn, "");
  assert.equal(d.outputVolume, 100);
  assert.equal(d.mirror, true);
  assert.deepEqual(d.joinSounds, { enabled: true, volume: 0.6 });
  assert.equal(d.msgSounds, true);
  assert.equal(d.callSounds, true);
  assert.equal(d.iosOutput, "");
  assert.equal(differsFromDefaults(d), false);
  assert.equal(differsFromDefaults({ ...d, outputVolume: 80 }), true);
  assert.equal(differsFromDefaults({ ...d, profile: { ...d.profile, noiseMode: "strong" } }), true);
  assert.equal(differsFromDefaults({ ...d, audioIn: "abc" }), true);
  assert.equal(differsFromDefaults({ ...d, msgSounds: false }), true);
}

// iPhone output icons.
assert.equal(iosRouteIcon(""), "auto");
assert.equal(iosRouteIcon("receiver", "receiver"), "earpiece");
assert.equal(iosRouteIcon("speaker", "speaker"), "speaker");
assert.equal(iosRouteIcon("input:abc", "bluetoothHFP"), "bluetooth");
assert.equal(iosRouteIcon("input:abc", "headset"), "headset");

// Page wiring (components/settings/v4/VoiceTab.jsx).
const here = dirname(fileURLToPath(import.meta.url));
const read = (p) => readFileSync(join(here, p), "utf8");
const tab = read("../components/settings/v4/VoiceTab.jsx");
assert.match(tab, /import "\.\.\/\.\.\/\.\.\/styles\/settings-v4-voice\.css";/);
assert.match(tab, /confirmAction\(\{\s*title: t\("s4v\.resetTitle"\)/, "reset asks first, through the glass confirm");
assert.match(tab, /if \(!ok\) return;/);
for (const call of ["patchVoice(d.profile)", "setSelectedAudioIn(d.audioIn)", "setSelectedAudioOut(d.audioOut)", "setSelectedVideoIn(d.videoIn)", "writeOutputVolume(d.outputVolume)", "writeMirrorPreference(d.mirror)", "writeJoinSoundPrefs(d.joinSounds)", "onMsgSounds(d.msgSounds)", "onCallSounds(d.callSounds)"]) {
  assert.ok(tab.includes(call), `reset: ${call}`);
}
assert.match(tab, /el\.setSinkId\(selectedAudioOut\)/, "test sound plays on the chosen speaker");
assert.match(tab, /showPtt = Boolean\(desktopApp\)/, "push to talk on the desktop app only");
assert.match(tab, /messages=\{\{ unknown: t\("s4v\.pttCantUse"\), click: t\("s4v\.pttNoClick"\) \}\}/, "the recorder says why a key or click cannot be used");
assert.match(tab, /data-testid="s4v-ptt-key-default"/, "back to the default key");
assert.match(tab, /useKeyboardLayout\(/, "caps follow the keyboard layout");
assert.match(tab, /IOS_NATIVE \? \(\s*<div className="s4v-fld">[\s\S]{0,200}callOutput/, "iPhone app: output picker instead of the speaker select");
assert.ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(tab), "no emoji in the page");
const css = read("../styles/settings-v4-voice.css");
assert.ok(!/font-size:\s*\d/.test(css), "type scale tokens only");
assert.match(css, /html\.a11y-solid \.s4v/);
assert.match(css, /prefers-reduced-transparency: reduce/);
assert.match(css, /prefers-reduced-motion: reduce/);
assert.match(css, /html\[data-theme="light"\] \.s4v \{/);
assert.match(css, /container-type: inline-size/);
assert.match(css, /grid-template-columns: auto minmax\(0, 1fr\) auto;/, "rows keep the switch on the right");

console.log("voiceTabModel.selftest: ok");
