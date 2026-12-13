// "Aramaya dön" (the minimised call bar, CallOverlay.jsx `.call-return-bar`) must be clickable
// in the desktop apps. 4.2.3 reports (Windows): after a screen share the call was minimised and
// the bar never brought the call screen back. The bar sat at top: 10px, inside the 40 px title
// bar, which is its own <body> layer at --z-titlebar and a window drag region: drawn through the
// transparent glass bar, every click landed on the title bar. Real-click e2e (desktop + web,
// DM watching / sharing / share ended while minimised, group call): e2e/callReturnBar.e2e.cjs.
//   node src/styles/callReturnBar.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (rel) => readFileSync(new URL(rel, import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const css = read("./mini-call-card.css");
const titlebar = read("./titlebar.css");

function block(source, selector) {
  const esc = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const m = new RegExp(`(?:^|[}\\s])${esc}\\s*\\{([^}]*)\\}`).exec(source);
  return m ? m[1] : null;
}
function prop(body, name) {
  const m = new RegExp(`(?:^|[;\\s])${name}\\s*:\\s*([^;]+);`).exec(body || "");
  return m ? m[1].trim() : null;
}
/** Resolves the small calc()s used for `top` with the title bar height and no safe area. */
function resolveTop(value, titlebarH) {
  const expr = value
    .replace(/^calc\((.*)\)$/s, "$1")
    .replace(/var\(--electron-titlebar-h(?:,\s*[^)]*)?\)/g, `${titlebarH}px`)
    .replace(/env\(safe-area-inset-top(?:,\s*[^)]*)?\)/g, "0px");
  assert.match(expr, /^[\d\s.px+]+$/, `unexpected top expression: ${value}`);
  return expr.split("+").reduce((sum, part) => sum + Number.parseFloat(part), 0);
}

// 1. The title bar: fixed at the top, above everything, a drag region, 40 px in the desktop apps.
const tb = block(titlebar, ".titlebar");
assert.ok(tb, ".titlebar rule");
assert.equal(prop(tb, "position"), "fixed");
assert.equal(prop(tb, "-webkit-app-region"), "drag");
const tbH = Number.parseFloat(/--electron-titlebar-h:\s*(\d+)px/.exec(block(titlebar, "body.electron-app") || "")?.[1]);
assert.equal(tbH, 40, "desktop title bar height");
const zTitlebar = 2147483000;
assert.match(prop(tb, "z-index"), /--z-titlebar/);

// 2. The bar sits below the title bar layer, so in the desktop apps it must sit below the bar too.
const base = block(css, ".call-return-bar");
assert.ok(base, ".call-return-bar rule");
assert.equal(prop(base, "position"), "fixed");
assert.ok(Number(prop(base, "z-index")) < zTitlebar, "the return bar is under the title bar layer");
const webTop = resolveTop(prop(base, "top"), 0);
assert.ok(webTop >= 0 && webTop < 40, "web / tablet: near the top edge");

const desk = block(css, "body.electron-app .call-return-bar");
assert.ok(desk, "body.electron-app .call-return-bar: the desktop apps move the bar below the title bar");
const deskTop = resolveTop(prop(desk, "top"), tbH);
assert.ok(deskTop >= tbH + 4, `desktop: bar top ${deskTop}px clears the ${tbH}px title bar`);
assert.match(prop(desk, "top"), /--electron-titlebar-h/, "follows the title bar token, not a fixed number");
assert.equal(prop(desk, "-webkit-app-region"), "no-drag", "never part of a window drag region");

// 3. The bar brings the call back: un-minimise first, then the call route.
const overlay = readFileSync(new URL("../components/CallOverlay.jsx", import.meta.url), "utf8");
const bar = /className=\{`call-return-bar[^`]*`\}[\s\S]{0,200}?onClick=\{\(\) => \{([^}]*)\}\}/.exec(overlay);
assert.ok(bar, "CallOverlay renders the return bar with a click handler");
assert.match(bar[1], /setMinimized\(false\)/, "the bar un-minimises the call");

// 4. The shared minimised flag (lib/callMinimize.js) notifies on every change, once.
const store = await import("../lib/callMinimize.js");
let calls = 0;
const off = store.subscribeCallMinimized(() => { calls += 1; });
store.setCallMinimized(true);
store.setCallMinimized(true);
assert.equal(store.getCallMinimized(), true);
store.setCallMinimized(false);
assert.equal(store.getCallMinimized(), false);
assert.equal(calls, 2, "one notification per change");
off();

// 5. New desktop navigation (html.desknav): the pill must not cover the main area's header
//    strip (chat header pills, Arkadaşlar tabs, the store search). The user + voice panel
//    registers an in-flow slot (lib/callReturnSlot.js) and the pill is portaled into it as
//    `.is-docked`: static, no transform, full width, never a drag region. Real-click e2e in the
//    Tauri emulation: e2e/deskNav/run.cjs `callreturn:*`.
assert.match(overlay, /useSyncExternalStore\(subscribeCallReturnSlot, getCallReturnSlot, getCallReturnSlot\)/, "CallOverlay follows the slot store");
assert.match(overlay, /returnSlot \? createPortal\(returnBar, returnSlot\) : returnBar/, "docked into the slot when there is one, the fixed pill otherwise");
assert.match(overlay, /returnSlot \? " is-docked" : ""/, "the docked pill is marked");
const uvp = readFileSync(new URL("../components/layout/UserVoicePanel.jsx", import.meta.url), "utf8");
const deskBranch = uvp.slice(uvp.indexOf("if (desk) {"), uvp.indexOf('key="classic"'));
assert.match(deskBranch, /ref=\{callReturnSlotRef\} className="uvp-return-slot"/, "only the desk panel offers the slot");
assert.doesNotMatch(uvp.slice(uvp.indexOf('key="classic"')), /callReturnSlotRef/, "the classic panel keeps the fixed pill");
const docked = block(css, ".call-return-bar.is-docked");
assert.ok(docked, ".call-return-bar.is-docked rule");
assert.equal(prop(docked, "position"), "static", "docked pill is in flow, it covers nothing");
assert.equal(prop(docked, "transform"), "none");
assert.equal(prop(docked, "width"), "100%");
assert.equal(prop(docked, "-webkit-app-region"), "no-drag");
assert.equal(prop(block(css, ".uvp-return-slot:empty"), "display"), "none", "an empty slot takes no room");

const slot = await import("../lib/callReturnSlot.js");
let slotCalls = 0;
const offSlot = slot.subscribeCallReturnSlot(() => { slotCalls += 1; });
const elA = { isConnected: true };
const elB = { isConnected: true };
assert.equal(slot.getCallReturnSlot(), null, "no slot until a desk panel mounts");
slot.callReturnSlotRef(elA);
slot.callReturnSlotRef(elA);
assert.equal(slot.getCallReturnSlot(), elA);
assert.equal(slotCalls, 1, "same element: no second notification");
// Panel re-mount: React detaches the old element before it attaches the new one.
slot.callReturnSlotRef(null);
assert.equal(slot.getCallReturnSlot(), null);
slot.callReturnSlotRef(elB);
assert.equal(slot.getCallReturnSlot(), elB);
elB.isConnected = false;
assert.equal(slot.getCallReturnSlot(), null, "a detached element is never used");
slot.releaseCallReturnSlot(elA);
assert.equal(slotCalls, 3, "releasing someone else's slot changes nothing");
slot.releaseCallReturnSlot(elB);
assert.equal(slotCalls, 4);
offSlot();

console.log("callReturnBar selftest OK");
