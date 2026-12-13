import { useEffect, useState } from "react";
import { DESK_NAV_CLASS } from "../lib/deskNav.js";

function read() {
  try {
    return document.documentElement.classList.contains(DESK_NAV_CLASS);
  } catch {
    return false;
  }
}

/**
 * True while the new desktop navigation (draft A) is on, read from html.desknav, which
 * AppLayout's useDeskNav keeps in step. For components AppLayout does not hand the switch
 * to (the bottom-left user + voice panel): one source of truth, no second decision.
 */
export default function useDeskNavActive() {
  const [on, setOn] = useState(read);
  useEffect(() => {
    if (typeof MutationObserver === "undefined") return undefined;
    const html = document.documentElement;
    setOn(html.classList.contains(DESK_NAV_CLASS));
    const mo = new MutationObserver(() => setOn(html.classList.contains(DESK_NAV_CLASS)));
    mo.observe(html, { attributes: true, attributeFilter: ["class"] });
    return () => mo.disconnect();
  }, []);
  return on;
}
