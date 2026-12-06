// Run: node src/styles/glass-desktop/voiceRoomLayout.selftest.mjs
// Desktop server voice room under html.glass-desktop (owner report, Dec 2026):
//   1. text channel with the members list docked -> voice room: the leaving list became a
//      row UNDER the main panel (position: relative in a column flex shell), so the room
//      filled ~72 % of the height over a darker slab with a hard edge;
//   2. camera / screen share tiles: white 1 px seams flickering on the left / right edge
//      (bright glass + white inset rings painted under a fractional-width video layer);
//   3. a lighter strip along the main panel's left edge (the slot's inner sheen).
// Browser check: e2e/voiceRoomLayout.e2e.cjs (geometry per frame, edge pixels over time).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const shell = read("./shell.css");
const calls = read("./calls.css");
const surfaces = read("./server-surfaces.css");
const layout = read("../app-layout.css");
const mobile = read("../mobile.css");

const strip = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");
/** Declarations of the rule whose selector list is exactly `selector` (comments removed). */
function rule(css, selector) {
  const src = strip(css);
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = src.match(new RegExp(`(^|\\})\\s*${esc}\\s*\\{([^}]*)\\}`, "m"));
  assert.ok(m, `missing rule: ${selector}`);
  return m[2];
}
const has = (decls, re, what) => assert.match(decls, re, what);
const indexOfRule = (css, selector) => strip(css).indexOf(`${selector} {`);

// ---- 1. Undocked members panel is an overlay, never a flow row under the main panel.
{
  // The glass rim / sheen rule still makes every members panel relative ...
  has(rule(shell, "html.glass-desktop .nav-rail,\nhtml.glass-desktop .sidebar-secondary,\nhtml.glass-desktop .app-main-slot,\nhtml.glass-desktop .members-panel"), /position:\s*relative/);
  // ... so the undocked one (exit fade after the shell left the row layout) is put back out of flow.
  const sel = "html.glass-desktop .chat-panel-shell:not(.is-members-docked) > .members-panel";
  const d = rule(shell, sel);
  has(d, /position:\s*absolute/, "undocked members panel must be absolute");
  has(d, /top:\s*0/);
  has(d, /right:\s*0/);
  has(d, /bottom:\s*0/);
  assert.doesNotMatch(d, /!important/, "the phone sheet (mobile.css, fixed !important) must keep winning");
  assert.ok(indexOfRule(shell, sel) > indexOfRule(shell, "html.glass-desktop .members-panel > *"), "overlay rule comes after the rim / sheen rules");
  has(mobile, /\.members-panel \{\s*position: fixed !important;/);
  // The docked row itself is unchanged.
  has(rule(layout, ".chat-panel-shell.is-members-docked"), /flex-direction:\s*row/);
  has(rule(layout, ".chat-panel-shell.is-members-docked > .members-panel"), /position:\s*relative/);
  // Base layout: undocked shell is a column (that is why a relative panel stacked under the panel).
  has(rule(layout, ".chat-panel-shell"), /flex-direction:\s*column/);
}

// ---- 3. No lit sheen strip along the room's left edge.
{
  const d = rule(shell, "html.glass-desktop .app-main-slot:has(.server-voice-room)::after");
  has(d, /content:\s*none/);
  // The sheen it drops is the inset white glow offset to the left / top.
  has(shell, /inset 10px 12px 24px -16px rgba\(255, 255, 255, 0\.22\)/);
}

// ---- 2. Video tiles: nothing bright under the video, video over the edges, ring on top.
{
  const tileSel = "html.glass-desktop .main-panel .server-voice-tile.has-video";
  const tile = rule(calls, tileSel);
  has(tile, /background:\s*#090a0c/, "dark opaque base under the video");
  has(tile, /backdrop-filter:\s*none/);
  has(tile, /isolation:\s*isolate/);
  assert.doesNotMatch(tile, /inset/, "no inset (under-video) rings on a video tile");
  // Must come after the a11y-solid / gd-lite tile background, which has the same specificity.
  assert.ok(indexOfRule(calls, tileSel) > strip(calls).indexOf("html.glass-desktop.gd-lite:not(.electron-app) .main-panel .server-voice-tile { background: var(--gd-solid-heavy); }"),
    "video tile rule must follow the solid-tile background rule");
  assert.doesNotMatch(rule(calls, `${tileSel}.is-speaking`), /inset/);

  const vid = rule(calls, `${tileSel} > .server-voice-tile-video`);
  has(vid, /inset:\s*-1px/);
  has(vid, /width:\s*calc\(100% \+ 2px\)/);
  has(vid, /height:\s*calc\(100% \+ 2px\)/);
  has(rule(calls, `${tileSel} > .tile-video-layer.is-shown`), /will-change:\s*auto/);

  const ring = rule(calls, `${tileSel}::after`);
  has(ring, /content:\s*""/);
  has(ring, /z-index:\s*1/);
  has(ring, /pointer-events:\s*none/);
  has(ring, /inset 0 0 0 1px rgba\(0, 0, 0, 0\.24\)/, "dark edge ring over the video");
  assert.doesNotMatch(ring, /rgba\(255, 255, 255/, "nothing light on a video edge");
  has(rule(calls, `${tileSel}.is-speaking::after`), /inset 0 0 0 3px var\(--speaking\)/);

  // Screen share card.
  const card = rule(surfaces, "html.glass-desktop .main-panel .server-voice-screen::after");
  has(card, /z-index:\s*1/);
  has(card, /pointer-events:\s*none/);
  has(card, /inset 0 0 0 1px rgba\(0, 0, 0, 0\.24\)/, "dark edge ring over the shared screen");
  assert.doesNotMatch(card, /rgba\(255, 255, 255/, "nothing light on a video edge");
  assert.doesNotMatch(rule(surfaces, "html.glass-desktop .main-panel .server-voice-screen"), /inset/);
  const sv = rule(surfaces, "html.glass-desktop .main-panel .server-voice-screen > .server-voice-screen-video");
  has(sv, /width:\s*calc\(100% \+ 2px\)/);
  has(sv, /height:\s*calc\(100% \+ 2px\)/);
  has(sv, /margin:\s*-1px/);
  has(sv, /transform:\s*none/);
  has(sv, /will-change:\s*auto/);
}

// ---- Idle CPU rule (3.7.15): nothing here may add an infinite animation at rest.
for (const [name, css] of [["shell.css", shell], ["calls.css", calls], ["server-surfaces.css", surfaces]]) {
  assert.doesNotMatch(strip(css), /animation[^;{}]*\binfinite\b/, `${name}: no infinite animation`);
}

console.log("voiceRoomLayout.selftest ok");
