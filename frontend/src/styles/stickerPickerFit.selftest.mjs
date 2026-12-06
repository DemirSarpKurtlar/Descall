// Composer emoji / sticker popover fits the phone (owner report, Dec 2026, iPhone app,
// #ekip-sohbet): the sticker grid's right column was cut off. The grid used
// `repeat(4, 1fr)`; a 1fr track never shrinks below its min-content and WebKit sizes an
// <img> of a viewBox-only SVG (lib/descallStickers.js data: URIs) at its 300 px default
// there, so each column grew to ~80 px and the fourth one ran past the popover.
// Rendered check (WebKit + Chromium, 375 / 390 px, iPhone UA, html.glass-ui): every
// sticker button ends inside .emoji-picker-body.
//   node src/styles/stickerPickerFit.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const phase4 = read("./messaging-phase4.css");
const glassChat = read("./glass/chat.css");

function block(source, selector) {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = new RegExp(`(?:^|[}\\s])${esc}\\s*\\{([^}]*)\\}`).exec(source);
  return m ? m[1] : null;
}
function prop(body, name) {
  const m = new RegExp(`(?:^|[;\\s{])${name}\\s*:\\s*([^;]+);`).exec(body || "");
  return m ? m[1].trim() : null;
}

// 1. Sticker grid tracks may shrink (minmax(0, 1fr)), never a bare 1fr / auto track.
const grid = block(phase4, ".ds-sticker-grid");
assert.ok(grid, ".ds-sticker-grid rule");
const cols = prop(grid, "grid-template-columns");
assert.match(cols, /^repeat\(\s*4\s*,\s*minmax\(\s*0\s*,\s*1fr\s*\)\s*\)$/, `sticker columns must be minmax(0, 1fr), got ${cols}`);
assert.equal(prop(grid, "min-width"), "0");

// 2. Buttons and their art never force the track wider.
const btn = block(phase4, ".ds-sticker-btn");
assert.ok(btn, ".ds-sticker-btn rule");
assert.equal(prop(btn, "min-width"), "0");
const img = block(phase4, ".ds-sticker-btn img");
assert.ok(img, ".ds-sticker-btn img rule");
assert.equal(prop(img, "max-width"), "100%");
assert.equal(prop(img, "min-width"), "0");

// 3. Phone (glass-ui) popover: clamped to the capsule row and the viewport, no sideways scroll.
const pop = block(glassChat, "html.glass-ui .app-root.g-shell .emoji-picker");
assert.ok(pop, "glass-ui .emoji-picker rule");
assert.match(prop(pop, "width") || "", /^min\(\s*320px\s*,\s*calc\(100% - 32px\)\s*\)$/, "popover width clamps to the composer row");
const maxW = prop(pop, "max-width") || "";
assert.match(maxW, /100vw/, "popover max-width is bounded by the viewport");
assert.match(maxW, /safe-area-inset-left/, "max-width leaves the left safe area");
assert.match(maxW, /safe-area-inset-right/, "max-width leaves the right safe area");
const body = block(glassChat, "html.glass-ui .app-root.g-shell .emoji-picker-body");
assert.ok(body, "glass-ui .emoji-picker-body rule");
assert.equal(prop(body, "overflow-x"), "hidden");

console.log("stickerPickerFit selftest: OK");
