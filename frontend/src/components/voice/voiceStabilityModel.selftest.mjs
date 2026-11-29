// Voice stability layer helpers + its copy in all 7 locales (no emoji, same keys).
// Run from frontend/: node src/components/voice/voiceStabilityModel.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { browserTag, peerMutedIn, peerNameIn } from "./voiceStabilityModel.js";

assert.equal(browserTag("Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1"), "web-ios");
assert.equal(browserTag("Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 Version/18.0 Safari/605.1.15"), "web-safari");
assert.equal(browserTag("Mozilla/5.0 (Windows NT 10.0) Chrome/131.0 Safari/537.36 Edg/131.0"), "web-edge");
assert.equal(browserTag("Mozilla/5.0 (X11; Linux) Gecko/20100101 Firefox/133.0"), "web-firefox");
assert.equal(browserTag("Mozilla/5.0 (X11; Linux) Chrome/131.0 Safari/537.36"), "web-chrome");

const state = {
  serverVoice: { participants: [{ id: "1", username: "ayse", displayName: "Ayşe", muted: false }, { id: "2", username: "mert", muted: true }] },
  groupCall: { participants: [{ id: "3", username: "can", isMuted: false }, { id: "4", username: "elif", isDeafened: true }] },
  call: { peer: { id: "9", username: "deniz", displayName: "Deniz" }, remoteMuted: false },
};
assert.equal(peerMutedIn(state, "server", "1"), false);
assert.equal(peerMutedIn(state, "server", "2"), true);
assert.equal(peerMutedIn(state, "server", "404"), true, "unknown peer never flagged");
assert.equal(peerMutedIn(state, "group", "3"), false);
assert.equal(peerMutedIn(state, "group", "4"), true, "deafened");
assert.equal(peerMutedIn(state, "dm", "9"), false);
assert.equal(peerMutedIn({ ...state, call: { remoteMuted: true } }, "dm", "9"), true);
assert.equal(peerMutedIn(state, "screen", "1"), true, "screen audio is not checked");
assert.equal(peerNameIn(state, "server", "1"), "Ayşe");
assert.equal(peerNameIn(state, "group", "3"), "can");
assert.equal(peerNameIn(state, "dm", "9"), "Deniz");

// Locales: same keys in tr, en, de, es, fr, pt-BR, ru; registered; no emoji; {name} kept.
const LOCALES = ["tr", "en", "de", "es", "fr", "pt-BR", "ru"];
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{1F000}-\u{1F2FF}]/u;
let keys = null;
for (const loc of LOCALES) {
  const mod = await import(`../../i18n/locales/vstab.${loc}.js`);
  const pack = Object.values(mod)[0];
  const k = Object.keys(pack).sort();
  if (!keys) keys = k;
  assert.deepEqual(k, keys, `vstab.${loc} has the same keys`);
  for (const [key, value] of Object.entries(pack)) {
    assert.ok(typeof value === "string" && value.trim(), `${loc}.${key} filled`);
    assert.ok(!EMOJI.test(value), `${loc}.${key} has no emoji`);
    if (key.startsWith("peer") && key !== "peerHint") assert.match(value, /\{name\}/, `${loc}.${key} keeps {name}`);
  }
  const index = readFileSync(new URL(`../../i18n/locales/${loc}.js`, import.meta.url), "utf8");
  assert.match(index, /vstab"?: VSTAB_/, `${loc}.js registers vstab`);
}
const layer = readFileSync(new URL("./VoiceStabilityLayer.jsx", import.meta.url), "utf8");
for (const key of keys) {
  if (key === "regionLabel" || key === "someone") continue;
  assert.ok(layer.includes(`"vstab.${key}"`), `layer uses vstab.${key}`);
}
const css = readFileSync(new URL("./VoiceStabilityLayer.css", import.meta.url), "utf8");
assert.match(css, /#587af5/, "accent");
assert.match(css, /backdrop-filter: blur\(24px\)/, "heavy glass");

console.log("voiceStabilityModel selftest ok");
