/**
 * Discord-style right-click menu (Dec 2026, owner: server list menu "daha büyük ve
 * detaylı"). One component for every pointer-opened list menu that wants rows with
 * icons, sections, side submenus and full keyboard support:
 *
 *   <ContextMenu anchor={{ x, y, rect }} items={[...]} header={node} onClose={fn} />
 *
 * items: "-" (separator) or
 *   { id, label, icon: IconComponent, hint?, danger?, accent?, tone?: "green", disabled?,
 *     checked?: boolean (radio row), submenu?: items, onSelect?, keepOpen? }
 *
 * - Opens at the pointer and stays in the window (useContextMenuPlacement); a keyboard
 *   opening (`anchor.rect`) hangs under the row and highlights the first item.
 * - Submenus open beside the menu on hover / click / ArrowRight (lib placeSubmenu);
 *   on touch or a narrow window (`swap`) the submenu replaces the list in place with a
 *   back row instead.
 * - Keys: Up / Down / Home / End move, Enter / Space pick, Right opens a submenu,
 *   Left / Escape go back, Escape / Tab close.
 * - Renders in document.body (overlay rule), scale + fade from the pointer, opacity
 *   only under reduced motion (styles/context-menu.css).
 */
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import useContextMenuPlacement from "../../hooks/useContextMenuPlacement";
import { placeSubmenu } from "../../lib/contextMenuPlacement";
import { rowHighlight } from "../../lib/contextMenuHover.js";
import { Check, ChevronLeft, ChevronRight } from "./Icon.jsx";
import "../../styles/context-menu.css";

const HOVER_OPEN_MS = 90;
const HOVER_CLOSE_MS = 260;
// Crossing another submenu row on the way to an open submenu must not swap it at once.
const HOVER_SWITCH_MS = 180;

const selectable = (it) => it && it !== "-" && !it.disabled;

function step(list, from, dir) {
  const n = list.length;
  if (!n) return -1;
  for (let k = 1; k <= n; k += 1) {
    const i = (((from + dir * k) % n) + n) % n;
    if (selectable(list[i])) return i;
  }
  return -1;
}
const firstIndex = (list) => step(list, -1, 1);
const lastIndex = (list) => step(list, list.length, -1);

/** Swap submenus in place on touch screens and windows too narrow for two columns. */
function preferSwap() {
  if (typeof window === "undefined") return false;
  try {
    if (window.innerWidth < 560) return true;
    return Boolean(window.matchMedia?.("(hover: none) and (pointer: coarse)").matches);
  } catch {
    return false;
  }
}

function Row({ item, active, open, onEnter, onClick, rowRef, back = false }) {
  // mouseenter, plus the first move after a keyboard step moved the highlight away.
  const onMove = () => {
    if (!active) onEnter();
  };
  const Icon = item.icon;
  const radio = typeof item.checked === "boolean";
  const cls = [
    "ctxm-item",
    item.danger && "is-danger",
    item.accent && "is-accent",
    item.tone === "green" && "is-green",
    item.disabled && "is-disabled",
    active && "is-active",
    open && "is-open",
    back && "is-back",
  ].filter(Boolean).join(" ");
  return (
    <button
      ref={rowRef}
      type="button"
      tabIndex={-1}
      className={cls}
      role={radio ? "menuitemradio" : "menuitem"}
      aria-checked={radio ? item.checked : undefined}
      aria-disabled={item.disabled ? true : undefined}
      aria-haspopup={item.submenu ? "menu" : undefined}
      aria-expanded={item.submenu ? Boolean(open) : undefined}
      data-ctxm-id={item.id}
      onMouseEnter={onEnter}
      onMouseMove={onMove}
      onClick={onClick}
    >
      <span className="ctxm-ic" aria-hidden="true">
        {back ? <ChevronLeft size={16} /> : Icon ? <Icon size={17} /> : null}
      </span>
      <span className="ctxm-label">{item.label}</span>
      {item.hint ? <span className="ctxm-hint">{item.hint}</span> : null}
      {item.submenu && !back ? (
        <span className="ctxm-end" aria-hidden="true"><ChevronRight size={14} /></span>
      ) : radio && item.checked ? (
        <span className="ctxm-end" aria-hidden="true"><Check size={15} weight="bold" /></span>
      ) : null}
    </button>
  );
}

export default function ContextMenu({ anchor, items = [], header = null, onClose, ariaLabel = "", className = "", swap: swapProp }) {
  const rootRef = useRef(null);
  const subRef = useRef(null);
  const rowRefs = useRef([]);
  const subRowRefs = useRef([]);
  const timers = useRef({ open: 0, close: 0 });
  const keyboardOpen = anchor?.keyboard ?? Boolean(anchor?.rect);
  const [swap] = useState(() => (swapProp == null ? preferSwap() : Boolean(swapProp)));
  const [active, setActive] = useState(() => (keyboardOpen ? firstIndex(items) : -1));
  const [sub, setSub] = useState(null); // { index, active, keyboard }
  const [swapped, setSwapped] = useState(null); // root index shown in place (swap mode)

  const subItems = sub != null ? items[sub.index]?.submenu || [] : [];
  const swapItems = swapped != null ? items[swapped]?.submenu || [] : null;
  // In swap mode the list is [back, ...submenu]; index 0 = back.
  const shown = swapItems ? [{ id: "__back", label: items[swapped]?.label, back: true }, ...swapItems] : items;

  useContextMenuPlacement(rootRef, anchor, { setOrigin: true, deps: [swapped] });

  const clearTimers = () => {
    clearTimeout(timers.current.open);
    clearTimeout(timers.current.close);
  };
  useEffect(() => () => clearTimers(), []);

  const close = useCallback(() => {
    clearTimers();
    onClose?.();
  }, [onClose]);

  /* Focus: the menu takes focus so keys reach it; restored to the row afterwards. */
  useEffect(() => {
    if (typeof document === "undefined") return undefined;
    const back = document.activeElement;
    const el = rootRef.current;
    el?.focus({ preventScroll: true });
    return () => {
      const now = document.activeElement;
      if (now && now !== document.body && !el?.contains(now) && !subRef.current?.contains(now)) return;
      if (keyboardOpen && back && back !== document.body && back.isConnected) back.focus?.({ preventScroll: true });
    };
    // Mount only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* Keyboard highlight follows DOM focus (screen readers announce the row). */
  useEffect(() => {
    if (sub) return;
    const el = active >= 0 ? rowRefs.current[active] : null;
    if (el && document.activeElement !== el) {
      el.focus({ preventScroll: true });
      // A menu capped to the window scrolls: keep the keyboard row in view.
      el.scrollIntoView?.({ block: "nearest" });
    }
  }, [active, sub, swapped]);
  useEffect(() => {
    if (!sub || sub.active < 0) return;
    const el = subRowRefs.current[sub.active];
    if (el && document.activeElement !== el) {
      el.focus({ preventScroll: true });
      el.scrollIntoView?.({ block: "nearest" });
    }
  }, [sub]);

  /* Close on a press outside, scroll outside, resize and window blur. */
  useEffect(() => {
    const inside = (t) => rootRef.current?.contains(t) || subRef.current?.contains(t);
    const onDown = (e) => {
      if (!inside(e.target)) close();
    };
    const onScroll = (e) => {
      if (!inside(e.target)) close();
    };
    // Escape while focus is elsewhere (e.g. after a click outside the window).
    const onKey = (e) => {
      if (e.key === "Escape" && !inside(document.activeElement)) close();
    };
    document.addEventListener("keydown", onKey);
    // pointerdown, not mousedown: a touch long-press that opened the menu can be followed
    // by a compatibility mousedown on the row when the finger lifts.
    document.addEventListener("pointerdown", onDown, true);
    document.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", close);
    window.addEventListener("blur", close);
    return () => {
      document.removeEventListener("pointerdown", onDown, true);
      document.removeEventListener("scroll", onScroll, true);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", close);
      window.removeEventListener("blur", close);
    };
  }, [close]);

  /* Side submenu placement, before paint. */
  useLayoutEffect(() => {
    const el = subRef.current;
    const menu = rootRef.current;
    const row = sub ? rowRefs.current[sub.index] : null;
    if (!el || !menu || !row || typeof window === "undefined") return;
    const s = el.style;
    s.left = "0px";
    s.top = "0px";
    s.maxHeight = `${Math.max(0, window.innerHeight - 16)}px`;
    const p = placeSubmenu({
      menuRect: menu.getBoundingClientRect(),
      rowRect: row.getBoundingClientRect(),
      width: el.offsetWidth,
      height: el.offsetHeight,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
    });
    s.left = `${p.left}px`;
    s.top = `${p.top}px`;
    s.maxHeight = `${p.maxHeight}px`;
    s.transformOrigin = p.origin;
  }, [sub?.index, subItems.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const openSub = (index, { keyboard = false } = {}) => {
    clearTimers();
    const list = items[index]?.submenu || [];
    if (swap) {
      setSub(null);
      setSwapped(index);
      setActive(keyboard ? step([{ back: true }, ...list], 0, 1) : -1);
      return;
    }
    setActive(index);
    setSub({ index, active: keyboard ? firstIndex(list) : -1, keyboard });
  };
  const closeSub = ({ focusParent = true } = {}) => {
    clearTimers();
    if (swapped != null) {
      const idx = swapped;
      setSwapped(null);
      setActive(focusParent ? idx : -1);
      return;
    }
    if (!sub) return;
    const idx = sub.index;
    setSub(null);
    if (focusParent) {
      setActive(idx);
      requestAnimationFrame(() => rowRefs.current[idx]?.focus({ preventScroll: true }));
    }
  };

  const pick = (item) => {
    if (!item || item.disabled) return;
    if (!item.keepOpen) close();
    item.onSelect?.(item);
  };

  /* Root rows. */
  const onRootEnter = (i) => {
    const item = shown[i];
    if (active !== i) setActive(i);
    if (swapItems) return;
    clearTimeout(timers.current.open);
    if (item?.submenu && !item.disabled) {
      clearTimeout(timers.current.close);
      if (sub?.index === i) return;
      timers.current.open = setTimeout(() => openSub(i), sub ? HOVER_SWITCH_MS : HOVER_OPEN_MS);
      return;
    } else if (sub) {
      clearTimeout(timers.current.close);
      timers.current.close = setTimeout(() => setSub(null), HOVER_CLOSE_MS);
    }
  };
  const onRootClick = (i, e) => {
    const item = shown[i];
    if (!item) return;
    if (item.back) {
      closeSub();
      return;
    }
    if (item.disabled) return;
    if (!swapItems && item.submenu) {
      const keyboard = e?.detail === 0;
      if (sub?.index === i && !keyboard) closeSub({ focusParent: true });
      else openSub(i, { keyboard });
      return;
    }
    pick(item);
  };

  const onKeyDown = (e, level) => {
    const inSub = level === "sub";
    const list = inSub ? subItems : shown;
    const cur = inSub ? sub?.active ?? -1 : active;
    const move = (to) => {
      e.preventDefault();
      if (to < 0) return;
      if (inSub) setSub((s) => (s ? { ...s, active: to } : s));
      else {
        setActive(to);
        if (sub) setSub(null);
      }
    };
    switch (e.key) {
      case "ArrowDown":
        return move(step(list, cur, 1));
      case "ArrowUp":
        return move(step(list, cur < 0 ? list.length : cur, -1));
      case "Home":
        return move(firstIndex(list));
      case "End":
        return move(lastIndex(list));
      case "ArrowRight": {
        if (inSub) return e.preventDefault();
        const item = list[cur];
        e.preventDefault();
        if (item?.submenu && !item.disabled && !swapItems) openSub(cur, { keyboard: true });
        return undefined;
      }
      case "ArrowLeft":
        if (inSub || swapItems) {
          e.preventDefault();
          closeSub();
        }
        return undefined;
      case "Enter":
      case " ": {
        e.preventDefault();
        const item = list[cur];
        if (!item) return undefined;
        if (inSub) return pick(item);
        if (item.back) return closeSub();
        if (item.submenu && !swapItems) return openSub(cur, { keyboard: true });
        if (item.submenu) return undefined;
        return pick(item);
      }
      case "Escape":
        e.preventDefault();
        e.stopPropagation();
        if (inSub || swapItems) closeSub();
        else close();
        return undefined;
      case "Tab":
        e.preventDefault();
        close();
        return undefined;
      default:
        return undefined;
    }
  };

  if (typeof document === "undefined") return null;

  rowRefs.current = [];
  subRowRefs.current = [];
  const renderRows = (list, refs, { isActive, isOpen, onEnter, onClick }) =>
    list.map((item, i) => {
      if (item === "-") return <div key={`sep-${i}`} className="ctxm-sep" role="separator" />;
      if (!item) return null;
      return (
        <Row
          key={item.id || i}
          item={item}
          back={Boolean(item.back)}
          active={isActive(i)}
          open={isOpen(i)}
          rowRef={(el) => { refs[i] = el; }}
          onEnter={() => onEnter(i)}
          onClick={(e) => onClick(i, e)}
        />
      );
    });

  return createPortal(
    <Fragment>
      <div
        ref={rootRef}
        className={`ctxm${className ? ` ${className}` : ""}`}
        role="menu"
        aria-label={ariaLabel || undefined}
        tabIndex={-1}
        onKeyDown={(e) => onKeyDown(e, "root")}
        onContextMenu={(e) => e.preventDefault()}
        onMouseLeave={() => {
          if (!sub) setActive(-1);
        }}
      >
        {header && !swapItems ? <div className="ctxm-head">{header}</div> : null}
        {renderRows(shown, rowRefs.current, {
          isActive: (i) => rowHighlight(i, active, sub?.index ?? null).active,
          isOpen: (i) => rowHighlight(i, active, sub?.index ?? null).open,
          onEnter: onRootEnter,
          onClick: onRootClick,
        })}
      </div>
      {sub && subItems.length ? (
        <div
          ref={subRef}
          className="ctxm is-sub"
          role="menu"
          aria-label={items[sub.index]?.label || undefined}
          tabIndex={-1}
          onKeyDown={(e) => onKeyDown(e, "sub")}
          onContextMenu={(e) => e.preventDefault()}
          onMouseEnter={() => {
            clearTimeout(timers.current.close);
            if (sub) setActive(sub.index);
          }}
        >
          {renderRows(subItems, subRowRefs.current, {
            isActive: (i) => i === sub.active,
            isOpen: () => false,
            onEnter: (i) => {
              clearTimeout(timers.current.close);
              if (sub.active !== i) setSub((s) => (s ? { ...s, active: i } : s));
            },
            onClick: (i) => pick(subItems[i]),
          })}
        </div>
      ) : null}
    </Fragment>,
    document.body
  );
}
