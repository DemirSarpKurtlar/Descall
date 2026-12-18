/**
 * "Dikkat — kaydedilmemiş değişiklikler var!" (roles v2, Discord): a page with unsaved edits
 * registers a guard; whoever is about to leave it (Server Settings desk: another page, close,
 * Esc; the role list: another role) asks `leaveBlocked()` first. A guard returns true to
 * block, and is expected to make its bar say so (shake + red + "Değişiklikleri at").
 * Pure module state, no React: the desk and the page are siblings in the tree.
 */
const guards = new Set();

export function addLeaveGuard(fn) {
  if (typeof fn !== "function") return () => {};
  guards.add(fn);
  return () => guards.delete(fn);
}

/** True when any registered guard blocks leaving (every guard is asked, so each bar reacts). */
export function leaveBlocked(reason = "leave") {
  let blocked = false;
  for (const g of [...guards]) {
    try {
      if (g(reason)) blocked = true;
    } catch {
      /* a broken guard never traps the user */
    }
  }
  return blocked;
}

export function activeGuardCount() {
  return guards.size;
}
