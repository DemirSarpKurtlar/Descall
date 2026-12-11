// Guards the speaking-ring flicker fix (2.9.14x) and remote state badges.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const read = (rel) => readFileSync(fileURLToPath(new URL(rel, import.meta.url)), "utf8");

const voiceCss = read("../../styles/voice-speaking.css");
const polishCss = read("../../styles/ui-polish.css");
const serversCss = read("../../styles/servers.css");
const rings = read("./SpeakingRings.jsx");
const dmSlot = read("./DmRemoteParticipantSlot.jsx");
const overlay = read("../CallOverlay.jsx");
const avatar = read("../ui/Avatar.jsx");
const sidebar = read("../servers/ServersSidebar.jsx");
const panel = read("../servers/ServerVoicePanel.jsx");
const useCall = read("../../hooks/useCall.js");
const useGroupCall = read("../../hooks/useGroupCall.js");
const useServerVoice = read("../../hooks/useServerVoice.js");

const keyframes = (css, name) => {
  const i = css.indexOf(`@keyframes ${name}`);
  assert.ok(i >= 0, `missing @keyframes ${name}`);
  let depth = 0;
  for (let j = css.indexOf("{", i); j < css.length; j += 1) {
    if (css[j] === "{") depth += 1;
    if (css[j] === "}" && --depth === 0) return css.slice(i, j + 1);
  }
  throw new Error(`unterminated @keyframes ${name}`);
};

// 1. Speaking must never change `animation` on avatar-only tiles: that re-ran
//    the one-shot join pop (opacity 0 -> 1) whenever speech ended = black blink.
for (const css of [voiceCss, polishCss]) {
  const m = css.match(/\.participant-tile--avatar-only\.is-speaking\s*\{([^}]*)\}/g) || [];
  for (const rule of m) assert.doesNotMatch(rule, /animation\s*:/, rule);
}
assert.match(polishCss, /\.participant-tile\.is-speaking:not\(\.participant-tile--avatar-only\)/);

// 2. "Taslak 1" (owner pick, Dec 2026): nothing scales, shakes or loops while
//    someone speaks. No keyframes or transforms on the speaking layers; the voice
//    level only drives opacity; the avatar itself never bounces.
for (const [name, css] of [["voice-speaking.css", voiceCss], ["servers.css", serversCss]]) {
  assert.doesNotMatch(css, /@keyframes (speakingRings|server-voice-speak-ring|server-voice-eq)/, `${name}: no speaking keyframes`);
}
const ringBlock = (sel) => {
  const i = voiceCss.indexOf(`${sel} {`);
  assert.ok(i >= 0, `missing ${sel}`);
  return voiceCss.slice(i, voiceCss.indexOf("}", i));
};
for (const sel of [".speaking-rings-ring", ".speaking-rings-glow"]) {
  const block = ringBlock(sel);
  assert.doesNotMatch(block, /scale|transform|animation/, `${sel} must not move`);
  assert.match(block, /opacity:\s*calc\([^)]*--speak-level/, `${sel}: level drives opacity`);
}
const glassCall = read("../../styles/glass/call.css");
assert.doesNotMatch(glassCall, /scale\(calc\(1 \+ var\(--speak-level/, "iPhone ring must not grow with the voice");
assert.doesNotMatch(read("../../styles/mini-call-card.css"), /scale\(calc\(1 \+ var\(--mcc-level/, "mini card ring must not grow");
assert.doesNotMatch(avatar, /scale: \[null, 1\.1/, "the avatar must not bounce while speaking");

// 3. Rings are always mounted; speaking toggles a class (fast fade in, slow out).
assert.match(rings, /speaking-rings\$\{speaking \? " is-active" : ""\}/);
assert.match(voiceCss, /\.speaking-rings\s*\{[^}]*transition:\s*opacity 0\.35s/);
assert.match(voiceCss, /\.speaking-rings\.is-active\s*\{[^}]*transition-duration:\s*0\.07s/);
assert.doesNotMatch(dmSlot, /\{isSpeaking && \(\s*<>\s*<span[\s\S]*?speaking-ring/, "DM rings must not mount on speaking");
assert.match(dmSlot, /<SpeakingRings speaking=\{isSpeaking\}/);
assert.match(dmSlot, /g-speak-ring/);
assert.match(overlay, /<SpeakingRings speaking=\{isSpeaking\} level=\{level\} \/>/);
assert.match(panel, /<SpeakingRings speaking=\{speaking\} level=\{vad\.level\} \/>/);

// 4. Off-edge hold against VAD flapping everywhere the ring renders.
for (const [name, src] of [["DM slot", dmSlot], ["ParticipantTile", overlay], ["sidebar", sidebar], ["voice panel", panel]]) {
  assert.match(src, /useHeldSpeaking\(/, `${name} must hold the speaking off-edge`);
}

// 5. Voice avatars keep one root element type (no div <-> motion.div remount).
assert.match(avatar, /const speakingCapable = animate === "speaking";/);
assert.match(avatar, /speakingCapable \|\| isSpeaking \? motion\.div : "div"/);

// 6. Remote mute / deafen / camera badges: state is broadcast with deafen,
//    re-requested on join / reconnect, and rendered on every tile.
assert.match(useCall, /deafened: peerDeafened/);
assert.match(useCall, /requestState: true/);
assert.match(useCall, /remoteDeafened,/);
assert.match(useGroupCall, /deafened, requestState \}\) => \{/);
assert.match(useGroupCall, /participants: participantsWithMedia,/);
assert.match(useServerVoice, /deafened: next,/);
assert.match(dmSlot, /<ParticipantStateIcons[\s\S]*?deafened=\{isDeafened\}/);
assert.match(overlay, /isDeafened=\{Boolean\(call\?\.remoteDeafened\)\}/);
assert.match(overlay, /deafened: Boolean\(p\.isDeafened\)/);

console.log("speakingIndicator selftest ok");
