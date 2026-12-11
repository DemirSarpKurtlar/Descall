/**
 * Right-click (context) menu placement, shared by every pointer-opened menu.
 *
 * Rule (owner, Nov 2026): the menu's top-left corner sits at the pointer. When it would
 * run past the right / bottom edge it opens to the pointer's left / above it; when it
 * still does not fit it is clamped inside the window with an 8 px margin, and a menu
 * taller than the window gets `maxHeight` and scrolls inside itself.
 *
 * Keyboard opening (context-menu key, Shift+F10) has no pointer: the menu hangs under the
 * focused element and flips above it (`anchorRect`).
 *
 * The pure math (`placeContextMenu`) is tested in contextMenuPlacement.selftest.mjs; the
 * DOM half (`contextMenuAnchor`, `positionContextMenu`) measures the real menu.
 */
import { isContextMenuKey } from "./menuKeys.js";

export const CONTEXT_MENU_MARGIN = 8;

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

export function placeContextMenu({
  x = 0,
  y = 0,
  width = 0,
  height = 0,
  viewportWidth = 0,
  viewportHeight = 0,
  margin = CONTEXT_MENU_MARGIN,
  anchorRect = null,
} = {}) {
  const vw = Math.max(0, num(viewportWidth));
  const vh = Math.max(0, num(viewportHeight));
  const w = Math.max(0, num(width));
  const maxHeight = Math.max(0, vh - margin * 2);
  const h = Math.min(Math.max(0, num(height)), maxHeight);
  // Keyboard: below the element's left edge; a flip goes above the element, not over it.
  const px = anchorRect ? num(anchorRect.left) : num(x);
  const py = anchorRect ? num(anchorRect.bottom) : num(y);
  const pyAbove = anchorRect ? num(anchorRect.top) : py;

  let left = px;
  let flippedX = false;
  if (left + w > vw - margin) {
    left = px - w;
    flippedX = true;
  }
  left = Math.max(margin, Math.min(left, vw - w - margin));

  let top = py;
  let flipped = false;
  if (top + h > vh - margin) {
    const roomBelow = vh - margin - py;
    const roomAbove = pyAbove - margin;
    if (roomAbove >= h || roomAbove > roomBelow) {
      top = pyAbove - h;
      flipped = true;
    }
  }
  top = Math.max(margin, Math.min(top, vh - h - margin));
  return {
    left: Math.round(left),
    top: Math.round(top),
    maxHeight: Math.round(maxHeight),
    flipped,
    flippedX,
    origin: `${flippedX ? "right" : "left"} ${flipped ? "bottom" : "top"}`,
  };
}

/**
 * Side submenu (Discord-style "Sessize al ›"): beside the parent menu, its first row
 * level with the hovered row. Opens to the right of the menu; when it would run past the
 * right edge it opens on the left; clamped inside the window as a last resort. Taller than
 * the window → `maxHeight` (scrolls). `menuRect` / `rowRect` are viewport rects.
 */
export function placeSubmenu({
  menuRect,
  rowRect,
  width = 0,
  height = 0,
  viewportWidth = 0,
  viewportHeight = 0,
  margin = CONTEXT_MENU_MARGIN,
  overlap = 4,
  padTop = 6,
} = {}) {
  const vw = Math.max(0, num(viewportWidth));
  const vh = Math.max(0, num(viewportHeight));
  const w = Math.max(0, num(width));
  const maxHeight = Math.max(0, vh - margin * 2);
  const h = Math.min(Math.max(0, num(height)), maxHeight);
  const mLeft = num(menuRect?.left);
  const mRight = menuRect?.right != null ? num(menuRect.right) : mLeft + num(menuRect?.width);
  let left = mRight - overlap;
  let side = "right";
  if (left + w > vw - margin) {
    const leftSide = mLeft + overlap - w;
    if (leftSide >= margin || mLeft - margin > vw - margin - mRight) {
      left = leftSide;
      side = "left";
    }
  }
  left = Math.max(margin, Math.min(left, vw - w - margin));
  let top = num(rowRect?.top) - padTop;
  if (top + h > vh - margin) top = vh - margin - h;
  top = Math.max(margin, top);
  return {
    left: Math.round(left),
    top: Math.round(top),
    maxHeight: Math.round(maxHeight),
    side,
    origin: `${side === "left" ? "right" : "left"} top`,
  };
}

/* ── Keyboard detection ─────────────────────────────────────────────────── */

let lastMenuKeyAt = -Infinity;
const now = () => (typeof performance !== "undefined" && performance.now ? performance.now() : Date.now());

if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
  // Capture phase: runs before the browser turns the key into a `contextmenu` event.
  window.addEventListener(
    "keydown",
    (e) => {
      if (isContextMenuKey(e)) lastMenuKeyAt = now();
    },
    true
  );
}

/** True when a menu-opening event came from the keyboard (menu key, Shift+F10, Enter on a button). */
export function isKeyboardMenuEvent(e) {
  if (!e) return false;
  const n = e.nativeEvent || e;
  const type = e.type || n.type;
  if (type === "keydown" || type === "keyup" || type === "keypress") return true;
  if (type === "click") return num(n.detail) === 0 && num(n.clientX) === 0 && num(n.clientY) === 0;
  if (type === "contextmenu") {
    if (now() - lastMenuKeyAt < 800) return true;
    // Pointer Events: a keyboard-fired contextmenu has no pointer type.
    if (n.pointerType === "") return true;
    return num(n.clientX) === 0 && num(n.clientY) === 0 && num(n.screenX) === 0 && num(n.screenY) === 0;
  }
  return false;
}

function isTouchEvent(e) {
  const n = e?.nativeEvent || e;
  return n?.pointerType === "touch" || n?.pointerType === "pen" || String(n?.type || "").startsWith("touch");
}

function plainRect(r) {
  if (!r) return null;
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
}

/**
 * Where a menu opened by `e` belongs: `{ x, y, rect, keyboard }`.
 * Pointer → its clientX/clientY. Keyboard → the focused element (`el`, else the event's
 * currentTarget, else document.activeElement) as `rect`. `touch: "rect"` keeps a finger
 * tap anchored under the row instead of under the finger.
 */
export function contextMenuAnchor(e, el = null, { touch = "point" } = {}) {
  const keyboard = isKeyboardMenuEvent(e);
  const n = e?.nativeEvent || e;
  const useRect = keyboard || (touch === "rect" && isTouchEvent(e)) || !Number.isFinite(Number(n?.clientX));
  if (!useRect) return { x: num(n.clientX), y: num(n.clientY), rect: null, keyboard: false };
  const target = el || e?.currentTarget || (typeof document !== "undefined" ? document.activeElement : null);
  const rect = plainRect(target?.getBoundingClientRect?.());
  if (!rect) return { x: num(n?.clientX), y: num(n?.clientY), rect: null, keyboard };
  return { x: rect.left, y: rect.bottom, rect, keyboard };
}

/** `{ x, y, rect }` for menus that keep the point in their own state (rect only from the keyboard). */
export function contextMenuPoint(e, el = null) {
  if (!e) return { x: 0, y: 0, rect: null };
  const a = contextMenuAnchor(e, el);
  return { x: a.x, y: a.y, rect: a.rect };
}

/** Anchor for a menu opened from an element (kebab button, long-press row): hangs under it. */
export function elementMenuAnchor(el) {
  const rect = plainRect(el?.getBoundingClientRect?.());
  return rect ? { x: rect.left, y: rect.bottom, rect, keyboard: false } : null;
}

/* ── DOM placement ──────────────────────────────────────────────────────── */

/**
 * Viewport position of the box that `position: fixed` resolves against. Normally the
 * window (0, 0); an ancestor with a transform, filter, backdrop-filter, perspective,
 * contain: paint/layout or will-change: transform becomes the containing block instead
 * and a menu rendered inside it lands off by that ancestor's offset.
 */
export function fixedContainingBlockOrigin(el, win = typeof window !== "undefined" ? window : null) {
  if (!el || !win?.getComputedStyle) return { x: 0, y: 0 };
  const root = el.ownerDocument?.documentElement;
  for (let p = el.parentElement; p && p !== root; p = p.parentElement) {
    const cs = win.getComputedStyle(p);
    const backdrop = cs.backdropFilter || cs.webkitBackdropFilter || "none";
    const contain = String(cs.contain || "");
    const willChange = String(cs.willChange || "");
    if (
      (cs.transform && cs.transform !== "none") ||
      (cs.translate && cs.translate !== "none") ||
      (cs.scale && cs.scale !== "none") ||
      (cs.rotate && cs.rotate !== "none") ||
      (cs.filter && cs.filter !== "none") ||
      backdrop !== "none" ||
      (cs.perspective && cs.perspective !== "none") ||
      /paint|layout|strict|content/.test(contain) ||
      /transform|filter|perspective/.test(willChange)
    ) {
      const r = p.getBoundingClientRect();
      return { x: r.left + (p.clientLeft || 0) - (p.scrollLeft || 0), y: r.top + (p.clientTop || 0) - (p.scrollTop || 0) };
    }
  }
  return { x: 0, y: 0 };
}

/**
 * Measure `el` (a `position: fixed` menu) and move it to its place for `anchor`
 * ({x, y, rect?}). Writes left / top / max-height inline and returns the placement.
 */
export function positionContextMenu(el, anchor, { margin = CONTEXT_MENU_MARGIN, setOrigin = false, win = typeof window !== "undefined" ? window : null } = {}) {
  if (!el || !anchor || !win) return null;
  const vw = win.innerWidth;
  const vh = win.innerHeight;
  const s = el.style;
  // Measure unconstrained by the right edge (a fixed box near it shrinks to fit).
  s.left = "0px";
  s.top = "0px";
  s.right = "auto";
  s.bottom = "auto";
  s.maxHeight = `${Math.max(0, vh - margin * 2)}px`;
  if (win.getComputedStyle(el).overflowY === "visible") s.overflowY = "auto";
  const p = placeContextMenu({
    x: anchor.x,
    y: anchor.y,
    anchorRect: anchor.rect || null,
    width: el.offsetWidth,
    height: el.offsetHeight,
    viewportWidth: vw,
    viewportHeight: vh,
    margin,
  });
  const o = fixedContainingBlockOrigin(el, win);
  s.left = `${p.left - o.x}px`;
  s.top = `${p.top - o.y}px`;
  s.maxHeight = `${p.maxHeight}px`;
  if (setOrigin) s.transformOrigin = p.origin;
  return p;
}
