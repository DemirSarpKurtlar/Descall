// node src/site/modalViewport.selftest.mjs
// The phone sign-up sheet follows the visible screen while the keyboard is up (iOS Safari
// keeps the layout viewport, so fields and "Open my account" sat under the keys).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { coveredBox, isTypingField, followVisualViewport, COVER_MIN_PX } from "./modalViewport.js";

assert.equal(coveredBox(null, 844), null);
assert.equal(coveredBox({ height: 844, offsetTop: 0 }, 844), null, "nothing covers the window");
assert.equal(coveredBox({ height: 844 - COVER_MIN_PX + 1, offsetTop: 0 }, 844), null, "toolbar-sized changes are ignored");
assert.deepEqual(coveredBox({ height: 508.4, offsetTop: 120.6 }, 844), { top: 121, height: 508 }, "keyboard up: the visible box");
assert.deepEqual(coveredBox({ height: 500, offsetTop: -4 }, 844), { top: 0, height: 500 });

const el = (tagName, type) => ({ nodeType: 1, tagName, getAttribute: (k) => (k === "type" ? type : null) });
assert.equal(isTypingField(el("INPUT", "email")), true);
assert.equal(isTypingField(el("INPUT", null)), true);
assert.equal(isTypingField(el("INPUT", "checkbox")), false, "the terms box brings no keyboard");
assert.equal(isTypingField(el("SELECT")), false, "date of birth selects bring no keyboard");
assert.equal(isTypingField(el("TEXTAREA")), true);

// Fake window: keyboard opens, overlay moves over the visible part; closes, styles cleared.
const listeners = {};
const vv = { height: 844, offsetTop: 0, addEventListener: (k, f) => { listeners[k] = f; }, removeEventListener: (k) => { delete listeners[k]; } };
const field = { ...el("INPUT", "email"), scrolled: 0, scrollIntoView() { this.scrolled += 1; } };
const overlay = { style: {}, dataset: {}, contains: () => true, addEventListener() {}, removeEventListener() {} };
const win = {
  visualViewport: vv,
  innerHeight: 844,
  navigator: { maxTouchPoints: 5 },
  document: { activeElement: field },
  requestAnimationFrame: (f) => { f(); return 0; },
  setTimeout: (f) => f(),
};
const stop = followVisualViewport(overlay, win);
assert.equal(overlay.style.height, undefined, "no keyboard: stylesheet layout");
vv.height = 470;
vv.offsetTop = 200;
listeners.resize();
assert.equal(overlay.style.top, "200px");
assert.equal(overlay.style.height, "470px");
assert.equal(overlay.style.bottom, "auto");
assert.equal(field.scrolled, 1, "the focused field is scrolled into the visible box");
vv.height = 844;
vv.offsetTop = 0;
listeners.resize();
assert.equal(overlay.style.height, "");
assert.equal(overlay.dataset.kb, undefined);
stop();
assert.equal(Object.keys(listeners).length, 0, "listeners removed");

// Desktop (no touch): never installed.
const desk = { ...win, navigator: { maxTouchPoints: 0 }, matchMedia: () => ({ matches: false }) };
let added = 0;
followVisualViewport(overlay, { ...desk, visualViewport: { ...vv, addEventListener: () => { added += 1; } } });
assert.equal(added, 0);

// The modal uses it, and the phone sheet can scroll from its top (no flex-end overflow).
const modal = readFileSync(new URL("./MarketingAuthModal.jsx", import.meta.url), "utf8");
assert.match(modal, /followVisualViewport\(overlayRef\.current\)/);
const css = readFileSync(new URL("./glass-public-frames.css", import.meta.url), "utf8");
const phone = css.slice(css.indexOf("body.has-mkt .login-modal-overlay {", css.indexOf("@media (max-width: 600px)")));
assert.match(phone.slice(0, 200), /align-items: flex-start/);
assert.match(phone.slice(0, 600), /margin: auto 0 0/);
console.log("modalViewport selftest ok");
