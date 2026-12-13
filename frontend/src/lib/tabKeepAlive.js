/**
 * Phone bottom tabs keep their list page mounted (iOS UITabBarController keeps
 * every visited tab's view controller alive).
 *
 * Before (4.4.11) every tab switch unmounted the list page and mounted the
 * next one: ServersSidebar, ActivitySidebar and ServerSidebar (chat / groups /
 * friends / calls share one) were swapped by `activeView`, so each tap built
 * thousands of DOM nodes again (avatars, previews, profanity / markdown passes),
 * re-ran the first-show row stagger and the forced layout of the list motion,
 * and refetched what the page loads on mount. Now a visited page stays mounted
 * but `display: none` and frozen (its last props, see TabKeepAlive.jsx), and
 * coming back is a style flip.
 *
 * Pure decisions only (no DOM, no React), tested in tabKeepAlive.selftest.mjs.
 */

/** The list pages of the shell. chat / groups / friends / calls are one ServerSidebar. */
export const TAB_PANES = Object.freeze(["lists", "servers", "activity"]);

/** Which shell page a view shows. */
export function tabPaneOf(view) {
  if (view === "servers") return "servers";
  if (view === "activity") return "activity";
  return "lists";
}

/**
 * Next set of mounted panes, in the order they were first shown.
 *   prev      panes mounted now (array)
 *   active    pane on screen after this render
 *   keep      false = only the active pane stays (desktop, tablet layout, or
 *             an overlay was open at the switch: a hidden page must not keep
 *             a portaled sheet / menu on screen over the new tab)
 *   max       how many pages may stay mounted (the active one included)
 * The order never changes for a pane that stays mounted: React renders them
 * as keyed siblings, and reordering would MOVE a whole kept page in the DOM
 * (detach + reattach = a full restyle and relayout of thousands of rows, the
 * very cost this avoids). Over `max`, the oldest hidden pane goes.
 * Returns the same array object when nothing changed (a React-friendly no-op).
 */
export function nextMountedPanes(prev, active, { keep = true, max = TAB_PANES.length } = {}) {
  return nextMounted(prev, active, { keep, max, known: TAB_PANES, fallback: "lists" });
}

/** Same rule for any set of keys (the list sections inside ServerSidebar). */
export function nextMounted(prev, active, { keep = true, max = 4, known = null, fallback = null } = {}) {
  const ok = (k) => typeof k === "string" && k !== "" && (!known || known.includes(k));
  const list = Array.isArray(prev) ? prev.filter(ok) : [];
  const key = ok(active) ? active : fallback;
  if (!ok(key)) return Array.isArray(prev) && prev.length === 0 ? prev : [];
  let next;
  if (!keep) next = [key];
  else {
    next = list.includes(key) ? list.slice() : [...list, key];
    const cap = Math.max(1, Math.floor(Number(max) || 1));
    while (next.length > cap) next.splice(next.findIndex((k) => k !== key), 1);
  }
  if (Array.isArray(prev) && prev.length === next.length && prev.every((k, i) => k === next[i])) return prev;
  return next;
}

/** The list section ServerSidebar shows for a view (chat and dms share one). */
export const LIST_SECTIONS = Object.freeze(["chat", "groups", "friends", "calls"]);
export function listSectionOf(view) {
  if (view === "dms") return "chat";
  return LIST_SECTIONS.includes(view) ? view : null;
}

/**
 * Overlays that a hidden page could be holding open through a portal
 * (sheets, dialogs, menus). When one is on screen at a tab switch the old
 * page is unmounted as before instead of being kept.
 */
export const OPEN_OVERLAY_SELECTOR =
  '[aria-modal="true"], [role="dialog"]:not([aria-modal="false"]), [role="alertdialog"], [role="menu"]';

/**
 * True when such an overlay is rendered (has a box) in `doc`. Overlays are
 * portaled to <body> (AGENTS.md "Overlays"), so only body's other children
 * are searched: the app root holds ~20k elements on the phone and a whole
 * document querySelectorAll was ~14 ms of every tab switch at 4x CPU. A
 * dialog rendered in place inside a page is hidden together with that page.
 */
export function overlayOnScreen(doc = typeof document !== "undefined" ? document : null) {
  if (!doc?.querySelectorAll) return false;
  const hit = (el) => Boolean(el?.getClientRects?.().length);
  try {
    const kids = doc.body?.children;
    if (!kids) {
      for (const el of doc.querySelectorAll(OPEN_OVERLAY_SELECTOR)) if (hit(el)) return true;
      return false;
    }
    for (const top of kids) {
      if (top.id === "root") continue;
      if (top.matches?.(OPEN_OVERLAY_SELECTOR) && hit(top)) return true;
      for (const el of top.querySelectorAll?.(OPEN_OVERLAY_SELECTOR) || []) if (hit(el)) return true;
    }
  } catch {
    return false;
  }
  return false;
}
