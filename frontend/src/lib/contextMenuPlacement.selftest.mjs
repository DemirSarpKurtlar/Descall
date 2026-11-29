import assert from "node:assert/strict";
import { placeContextMenu, isKeyboardMenuEvent, contextMenuAnchor, contextMenuPoint, fixedContainingBlockOrigin, positionContextMenu } from "./contextMenuPlacement.js";

const inside = (p, w, h, vw, vh, m = 8) => p.left >= m && p.top >= m && p.left + w <= vw - m && p.top + Math.min(h, p.maxHeight) <= vh - m;

// Fits below the pointer: opens at the pointer.
let p = placeContextMenu({ x: 100, y: 100, width: 240, height: 300, viewportWidth: 1280, viewportHeight: 800 });
assert.deepEqual([p.left, p.top, p.flipped], [100, 100, false]);

// Owner report: 1280x800, right-click low on the stage, menu 480 px with the move list.
p = placeContextMenu({ x: 470, y: 560, width: 240, height: 480, viewportWidth: 1280, viewportHeight: 800 });
assert.equal(p.flipped, true);
assert.ok(inside(p, 240, 480, 1280, 800), JSON.stringify(p));

// 1440x900 remote tile, 596 px tall: still fully on screen.
p = placeContextMenu({ x: 700, y: 480, width: 240, height: 596, viewportWidth: 1440, viewportHeight: 900 });
assert.ok(inside(p, 240, 596, 1440, 900), JSON.stringify(p));

// Taller than the viewport: capped with maxHeight (the menu scrolls).
p = placeContextMenu({ x: 10, y: 300, width: 240, height: 1200, viewportWidth: 1024, viewportHeight: 600 });
assert.equal(p.maxHeight, 584);
assert.equal(p.top, 8);

// Right edge: opens to the left of the pointer.
p = placeContextMenu({ x: 1270, y: 50, width: 240, height: 200, viewportWidth: 1280, viewportHeight: 800 });
assert.equal(p.left, 1030);

// Every pointer position on a short window keeps the menu inside.
for (let y = 0; y <= 700; y += 25) {
  for (const x of [0, 400, 1100, 1280]) {
    const q = placeContextMenu({ x, y, width: 250, height: 520, viewportWidth: 1280, viewportHeight: 700 });
    assert.ok(inside(q, 250, 520, 1280, 700), `${x},${y} ${JSON.stringify(q)}`);
  }
}

// ── Owner rule (Nov 2026): top-left at the pointer; flip left / up; clamp with 8 px. ──
// Exhaustive grid over two window sizes and three menu sizes.
for (const [vw, vh] of [[1440, 900], [900, 600]]) {
  for (const [w, h] of [[220, 180], [260, 420], [240, 900]]) {
    for (let x = 0; x <= vw; x += 30) {
      for (let y = 0; y <= vh; y += 30) {
        const q = placeContextMenu({ x, y, width: w, height: h, viewportWidth: vw, viewportHeight: vh });
        const hh = Math.min(h, q.maxHeight);
        assert.ok(inside(q, w, h, vw, vh), `inside ${vw}x${vh} ${w}x${h} @${x},${y} ${JSON.stringify(q)}`);
        if (x >= 8 && x + w <= vw - 8) assert.equal(q.left, x, `left at pointer @${x},${y}`);
        else if (x - w >= 8 && x <= vw - 8) assert.equal(q.left + w, x, `flipped left @${x},${y}`);
        if (y >= 8 && y + hh <= vh - 8) assert.equal(q.top, y, `top at pointer @${x},${y}`);
        else if (y - hh >= 8 && y <= vh - 8) assert.equal(q.top + hh, y, `flipped up @${x},${y}`);
        assert.equal(q.flippedX, !(x + w <= vw - 8));
      }
    }
  }
}

// Corners of a 1440x900 window with a 240x320 menu.
const corner = (x, y) => placeContextMenu({ x, y, width: 240, height: 320, viewportWidth: 1440, viewportHeight: 900 });
assert.deepEqual([corner(12, 12).left, corner(12, 12).top, corner(12, 12).origin], [12, 12, "left top"]);
assert.deepEqual([corner(1430, 12).left, corner(1430, 12).top, corner(1430, 12).origin], [1190, 12, "right top"]);
assert.deepEqual([corner(12, 890).left, corner(12, 890).top, corner(12, 890).origin], [12, 570, "left bottom"]);
assert.deepEqual([corner(1430, 890).left, corner(1430, 890).top], [1190, 570]);
assert.deepEqual([corner(720, 450).left, corner(720, 450).top], [720, 450]);
// Pointer outside the window (a stale or negative point) still lands inside.
p = placeContextMenu({ x: -50, y: 5000, width: 240, height: 320, viewportWidth: 1440, viewportHeight: 900 });
assert.ok(inside(p, 240, 320, 1440, 900), JSON.stringify(p));
// Menu wider than the window: pinned to the left margin.
p = placeContextMenu({ x: 300, y: 100, width: 1000, height: 200, viewportWidth: 900, viewportHeight: 600 });
assert.equal(p.left, 8);
// Garbage in: numbers out.
p = placeContextMenu({ x: "abc", y: undefined, width: null, height: NaN, viewportWidth: 800, viewportHeight: 600 });
assert.deepEqual([p.left, p.top], [8, 8]);

// ── Keyboard: anchored to the focused element ─────────────────────────────
const row = { left: 100, top: 300, right: 340, bottom: 340 };
p = placeContextMenu({ anchorRect: row, width: 200, height: 150, viewportWidth: 1440, viewportHeight: 900 });
assert.deepEqual([p.left, p.top, p.flipped], [100, 340, false], "under the row, left edges aligned");
const low = { left: 100, top: 820, right: 340, bottom: 860 };
p = placeContextMenu({ anchorRect: low, width: 200, height: 150, viewportWidth: 1440, viewportHeight: 900 });
assert.deepEqual([p.top, p.flipped], [670, true], "flipped above the row, not over it");

// ── Event helpers ─────────────────────────────────────────────────────────
const el = { getBoundingClientRect: () => ({ left: 40, top: 200, right: 280, bottom: 236, width: 240, height: 36 }) };
const mouse = { type: "contextmenu", clientX: 512, clientY: 333, screenX: 600, screenY: 400, nativeEvent: { type: "contextmenu", pointerType: "mouse", clientX: 512, clientY: 333, screenX: 600, screenY: 400 }, currentTarget: el };
assert.equal(isKeyboardMenuEvent(mouse), false);
assert.deepEqual(contextMenuAnchor(mouse), { x: 512, y: 333, rect: null, keyboard: false });
const keyCtx = { type: "contextmenu", nativeEvent: { type: "contextmenu", pointerType: "", clientX: 60, clientY: 230, screenX: 1, screenY: 1 }, currentTarget: el };
assert.equal(isKeyboardMenuEvent(keyCtx), true, "a contextmenu with no pointer type is the keyboard");
let a = contextMenuAnchor(keyCtx);
assert.deepEqual([a.x, a.y, a.keyboard, a.rect.top], [40, 236, true, 200]);
const zero = { type: "contextmenu", nativeEvent: { type: "contextmenu", clientX: 0, clientY: 0, screenX: 0, screenY: 0 }, currentTarget: el };
assert.equal(isKeyboardMenuEvent(zero), true, "WebKit: a keyboard contextmenu at 0,0");
assert.equal(isKeyboardMenuEvent({ type: "keydown", key: "ContextMenu" }), true);
assert.equal(isKeyboardMenuEvent({ type: "click", nativeEvent: { type: "click", detail: 0, clientX: 0, clientY: 0 } }), true, "Enter on a button");
assert.equal(isKeyboardMenuEvent({ type: "click", nativeEvent: { type: "click", detail: 1, clientX: 30, clientY: 40 } }), false);
const touch = { type: "click", nativeEvent: { type: "click", pointerType: "touch", detail: 1, clientX: 90, clientY: 210 }, currentTarget: el };
assert.deepEqual(contextMenuAnchor(touch).rect, null, "touch default: at the finger");
assert.equal(contextMenuAnchor(touch, null, { touch: "rect" }).rect.bottom, 236, "touch: 'rect' keeps the row anchor");
assert.deepEqual(contextMenuPoint(mouse), { x: 512, y: 333, rect: null });
assert.deepEqual(contextMenuPoint(null), { x: 0, y: 0, rect: null });

// ── DOM: containing block + positioning ───────────────────────────────────
const styleOf = (map) => (node) => ({ transform: "none", filter: "none", backdropFilter: "none", perspective: "none", contain: "none", willChange: "auto", overflowY: "visible", ...(map.get(node) || {}) });
const docEl = {};
const glassPanel = { parentElement: null, getBoundingClientRect: () => ({ left: 300, top: 120 }), clientLeft: 1, clientTop: 1, scrollLeft: 0, scrollTop: 0 };
const body = { parentElement: docEl };
glassPanel.parentElement = body;
const menuEl = { parentElement: glassPanel, ownerDocument: { documentElement: docEl }, style: {}, offsetWidth: 220, offsetHeight: 300 };
const styles = new Map([[glassPanel, { backdropFilter: "blur(24px)" }]]);
const win = { innerWidth: 1440, innerHeight: 900, getComputedStyle: styleOf(styles) };
assert.deepEqual(fixedContainingBlockOrigin(menuEl, win), { x: 301, y: 121 }, "backdrop-filter ancestor is the containing block");
p = positionContextMenu(menuEl, { x: 1400, y: 880 }, { win });
assert.deepEqual([p.left, p.top], [1180, 580]);
assert.equal(menuEl.style.left, `${1180 - 301}px`, "left compensates for the transformed ancestor");
assert.equal(menuEl.style.top, `${580 - 121}px`);
assert.equal(menuEl.style.maxHeight, "884px");
assert.equal(menuEl.style.overflowY, "auto");
styles.clear();
assert.deepEqual(fixedContainingBlockOrigin(menuEl, win), { x: 0, y: 0 }, "plain ancestors: the window");
p = positionContextMenu(menuEl, { x: 0, y: 0, rect: { left: 50, top: 860, bottom: 890 } }, { win, setOrigin: true });
assert.deepEqual([p.left, p.top, menuEl.style.transformOrigin], [50, 560, "left bottom"]);

console.log("contextMenuPlacement selftest ok");
