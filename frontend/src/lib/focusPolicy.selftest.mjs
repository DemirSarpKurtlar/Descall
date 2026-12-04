// Run: node src/lib/focusPolicy.selftest.mjs
// Automatic focus never lands in a text field on touch devices (no on-screen keyboard
// when an admin page, thread or dialog opens); on a desktop with a mouse it may, but only
// for a field the person asked for.
import assert from "node:assert/strict";
import {
  isTouchLike,
  shouldAutoFocusText,
  autoFocusText,
  isTextEntry,
  mayAutoFocus,
  focusTextField,
  initialFocusTarget,
  focusInitial,
  ADMIN_MODAL_FOCUS,
} from "./focusPolicy.js";

function fakeWin({ coarse = false, hoverNone = false, touchPoints = 0, w = 1440, h = 900, native = false } = {}) {
  return {
    innerWidth: w,
    innerHeight: h,
    navigator: { maxTouchPoints: touchPoints },
    Capacitor: native ? { isNativePlatform: () => true } : undefined,
    matchMedia: (q) => ({
      matches: (q.includes("pointer: coarse") && coarse) || (q.includes("hover: none") && hoverNone),
    }),
  };
}

const desktop = fakeWin();
assert.equal(isTouchLike(desktop), false);
assert.equal(shouldAutoFocusText(desktop), true);
assert.equal(autoFocusText(desktop), true);
for (const touch of [
  fakeWin({ coarse: true }),
  fakeWin({ hoverNone: true }),
  fakeWin({ touchPoints: 5 }), // touch laptop / iPad with desktop UA
  fakeWin({ native: true }),
  fakeWin({ w: 390, h: 844 }), // phone-sized window
  fakeWin({ w: 1200, h: 480 }),
]) {
  assert.equal(isTouchLike(touch), true);
  assert.equal(shouldAutoFocusText(touch), false);
}
assert.equal(isTouchLike(null), typeof window === "undefined", "no window: never guess desktop");

function el(tag, attrs = {}) {
  const node = {
    tagName: tag.toUpperCase(),
    attrs: { ...attrs },
    focused: 0,
    selected: 0,
    getAttribute: (k) => (k in node.attrs ? node.attrs[k] : null),
    hasAttribute: (k) => k in node.attrs,
    setAttribute: (k, v) => {
      node.attrs[k] = String(v);
    },
    focus: () => {
      node.focused += 1;
    },
    select: () => {
      node.selected += 1;
    },
    isContentEditable: attrs.contenteditable === "true",
  };
  return node;
}

assert.equal(isTextEntry(el("textarea")), true);
assert.equal(isTextEntry(el("input")), true);
assert.equal(isTextEntry(el("input", { type: "search" })), true);
assert.equal(isTextEntry(el("input", { type: "number" })), true);
assert.equal(isTextEntry(el("input", { type: "checkbox" })), false);
assert.equal(isTextEntry(el("input", { type: "radio" })), false);
assert.equal(isTextEntry(el("button")), false);
assert.equal(isTextEntry(el("div", { contenteditable: "true" })), true);
assert.equal(isTextEntry(null), false);

const phone = fakeWin({ coarse: true, w: 390, h: 844 });
assert.equal(mayAutoFocus(el("button"), phone), true);
assert.equal(mayAutoFocus(el("textarea"), phone), false);
assert.equal(mayAutoFocus(el("textarea"), desktop), true);

const field = el("input");
assert.equal(focusTextField(field, { win: phone }), false);
assert.equal(field.focused, 0, "never the keyboard on a phone");
assert.equal(focusTextField(field, { win: desktop, select: true }), true);
assert.equal(field.focused, 1);
assert.equal(field.selected, 1);
assert.equal(focusTextField(null, { win: desktop }), false);

function root(children, auto = null) {
  const r = el("div");
  r.querySelector = (sel) => (sel === "[data-autofocus]" ? auto : null);
  r.querySelectorAll = () => children;
  return r;
}
const reason = el("textarea", { "data-autofocus": "" });
const closeBtn = el("button");
const search = el("input");
// Desktop: the field the dialog marked.
assert.equal(initialFocusTarget(root([reason, closeBtn], reason), { win: desktop }), reason);
// Phone: the dialog itself, never the field.
const r1 = root([reason, closeBtn], reason);
assert.equal(initialFocusTarget(r1, { win: phone }), r1);
// Menus: the first control that is not a text field on a phone.
assert.equal(initialFocusTarget(root([search, closeBtn]), { selector: null, fallbackFocusable: "button,input", win: phone }), closeBtn);
assert.equal(initialFocusTarget(root([search, closeBtn]), { selector: null, fallbackFocusable: "button,input", win: desktop }), search);
assert.equal(initialFocusTarget(null), null);

const r2 = root([reason], reason);
assert.equal(focusInitial(r2, { win: phone }), r2);
assert.equal(r2.attrs.tabindex, "-1", "the root becomes focusable");
assert.equal(r2.focused, 1);
assert.equal(reason.focused, 0);

assert.equal(ADMIN_MODAL_FOCUS.textFallback, false, "a drawer / thread never opens on its reply box");
assert.equal(typeof ADMIN_MODAL_FOCUS.allowTextFocus, "function");
assert.ok(Object.isFrozen(ADMIN_MODAL_FOCUS));

console.log("focusPolicy.selftest: ok");
