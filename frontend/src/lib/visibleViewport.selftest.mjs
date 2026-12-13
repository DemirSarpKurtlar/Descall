// node src/lib/visibleViewport.selftest.mjs
import assert from "node:assert/strict";
import { visibleArea, bottomClearance } from "./visibleViewport.js";
import { liftLayout, menuHeight, reactBarWidth } from "./glassMessageMenu.js";
import { liftMenuPlacement } from "./liftMenuPlacement.js";

// iPhone 15: 390 x 844, keyboard 336 pt, keyboard top at 508.
const H = 844;
const KB = 336;
const KB_TOP = H - KB;

// No keyboard: the whole window, home indicator kept clear.
let a = visibleArea({ innerHeight: H, vvHeight: H });
assert.deepEqual(a, { top: 0, bottom: H, height: H, keyboard: false });
assert.equal(bottomClearance(a), 34);

// iPhone app, older WebKit: full-height layout AND visual viewport, only the
// Swift overlap says where the keys are (the menu used to go behind them).
a = visibleArea({ innerHeight: H, vvHeight: H, nativeInset: KB, nativeViewHeight: H });
assert.equal(a.bottom, KB_TOP);
assert.equal(a.keyboard, true);
assert.equal(bottomClearance(a), 8);

// iOS 26 (resizes-content): layout and visual viewport end at the keys; the
// overlap is already outside the layout, never taken off twice.
a = visibleArea({ innerHeight: KB_TOP, vvHeight: KB_TOP, nativeInset: KB, nativeViewHeight: H });
assert.equal(a.bottom, KB_TOP);
assert.equal(a.height, KB_TOP);

// Safari: visual viewport shrinks, layout does not, no Swift at all.
a = visibleArea({ innerHeight: H, vvHeight: KB_TOP });
assert.equal(a.bottom, KB_TOP);
assert.equal(a.keyboard, true);

// Panned page (iOS scrolled the document to the field): top follows.
a = visibleArea({ innerHeight: H, vvHeight: KB_TOP, vvOffsetTop: 40 });
assert.deepEqual([a.top, a.bottom], [40, 40 + KB_TOP]);
// Same pan in the app with a full-height visual viewport + overlap.
a = visibleArea({ innerHeight: H, vvHeight: H, vvOffsetTop: 40, nativeInset: KB, nativeViewHeight: H });
assert.deepEqual([a.top, a.bottom], [40, 40 + KB_TOP]);

// Report before the first height: the layout stands in for the frame.
a = visibleArea({ innerHeight: H, vvHeight: H, nativeInset: KB });
assert.equal(a.bottom, KB_TOP);

// A Safari toolbar change (< 120 px) is not a keyboard.
a = visibleArea({ innerHeight: H, vvHeight: H - 60 });
assert.equal(a.keyboard, false);

// ── Message long-press with the keyboard up ──────────────────────────────
// Newest bubble right above the composer (composer on the keys at 448..500).
const area = visibleArea({ innerHeight: H, vvHeight: H, nativeInset: KB, nativeViewHeight: H });
const menuH = menuHeight({ rows: 6, separators: 1 });
const base = { vw: 390, isOwn: false, barW: reactBarWidth(6), menuH, viewTop: area.top, vh: area.height, safeBottom: bottomClearance(area) };
let l = liftLayout({ ...base, rect: { left: 12, top: 380, width: 220, height: 44 } });
assert.ok(l.menuTop + menuH <= KB_TOP, `menu ends above the keyboard (${l.menuTop + menuH} <= ${KB_TOP})`);
assert.ok(l.barTop >= 62, `bar below the status bar (${l.barTop})`);
// Bar + bubble + menu do not fit around the bubble where it is, but they fit
// the visible area: the copy slides up the least distance (never the menu
// drawn over the bubble).
assert.equal(l.placement, "shifted");
assert.ok(l.dy < 0, `copy slides up (${l.dy})`);
{
  const top = 380 + l.dy;
  const grow = (44 * (l.liftScale - 1)) / 2;
  assert.ok(l.barTop + 56 <= top - grow + 0.5, "bar above the shifted copy");
  assert.ok(l.menuTop >= top + 44 + grow - 0.5, "menu below the shifted copy");
  assert.ok(l.menuTop + menuH <= KB_TOP - 8 + 0.5, "menu above the keys");
  assert.ok(l.barTop >= 62, "bar under the status bar");
  assert.equal(l.barFromBelow, true);
  assert.equal(l.menuFromAbove, true);
}
// The old call (full window height) put the menu behind the keys: the case
// this file guards.
const old = liftLayout({ ...base, vh: H, safeBottom: 34, rect: { left: 12, top: 380, width: 220, height: 44 } });
assert.ok(old.menuTop + menuH > KB_TOP, "full-height layout would cross the keyboard");

// Bubble high up: bar above, menu below, menu still above the keys.
const menu4 = menuHeight({ rows: 4, separators: 1 });
l = liftLayout({ ...base, menuH: menu4, rect: { left: 12, top: 150, width: 220, height: 44 } });
assert.equal(l.placement, "bar-above-menu-below");
assert.ok(l.menuTop + menu4 <= KB_TOP);

// Very tall bubble with the keyboard up: clamped inside the visible area.
l = liftLayout({ ...base, rect: { left: 12, top: 70, width: 300, height: 430 } });
assert.equal(l.placement, "clamped");
assert.ok(l.menuTop + menuH <= KB_TOP - 8 + 0.5, `clamped menu above the keys (${l.menuTop + menuH})`);
assert.ok(l.barTop >= 62);

// ── Hub long-press menu (servers / folders) with the keyboard up ─────────
const row = { x: 16, y: 300, width: 358, height: 64 };
let p = liftMenuPlacement({ rect: row, W: 390, H: area.bottom, h: 420, insetTop: 47, insetBottom: 0 });
const end = p.top + (p.maxH || 420);
assert.ok(end <= KB_TOP - 8 + 0.5, `hub menu ends above the keys (${end})`);
assert.ok(end <= row.y - 10 || p.top >= row.y + row.height + 10, "never covers the lifted row");
// Without the keyboard the same row has the menu below it.
p = liftMenuPlacement({ rect: row, W: 390, H, h: 420, insetTop: 47, insetBottom: 34 });
assert.equal(p.top, row.y + row.height + 10);

console.log("visibleViewport.selftest ok");
