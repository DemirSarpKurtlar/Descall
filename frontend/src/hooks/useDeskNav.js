import { useEffect, useState } from "react";
import { isTauriShell } from "../lib/desktopShell.js";
import { GLASS_DESKTOP_CLASS } from "../lib/glassDesktop.js";
import { readDeviceLayout } from "../lib/deviceLayout.js";
import { DESK_NAV_CLASS, deskNavEnabled, readDeskNavOverride } from "../lib/deskNav.js";

function readGlassDesktop() {
  try {
    return document.documentElement.classList.contains(GLASS_DESKTOP_CLASS);
  } catch {
    return false;
  }
}

function readOverride() {
  try {
    return readDeskNavOverride(window.localStorage);
  } catch {
    return "";
  }
}

/**
 * The decision alone (no html.desknav class): App.jsx reads it to send /store to
 * /settings/shop where the desktop navigation is off.
 */
export function useDeskNavDecision(isMobile) {
  const [glassDesktop, setGlassDesktop] = useState(readGlassDesktop);
  const [tauri] = useState(() => isTauriShell());
  // iPad / Android tablet apps and touch tablets in the desktop layout (never changes at runtime).
  const [tablet] = useState(() => {
    try {
      return Boolean(readDeviceLayout().tablet);
    } catch {
      return false;
    }
  });
  const [override] = useState(readOverride);

  useEffect(() => {
    if (typeof MutationObserver === "undefined") return undefined;
    const html = document.documentElement;
    const mo = new MutationObserver(() => setGlassDesktop(html.classList.contains(GLASS_DESKTOP_CLASS)));
    mo.observe(html, { attributes: true, attributeFilter: ["class"] });
    return () => mo.disconnect();
  }, []);

  return deskNavEnabled({ tauri, tablet, isMobile: Boolean(isMobile), glassDesktop, override });
}

/**
 * True while the new desktop navigation (draft A) is on (lib/deskNav.js). Follows the
 * html.glass-desktop class live (the remote switch can flip it) and keeps html.desknav in
 * step so portaled surfaces can follow the layout too.
 */
export function useDeskNav(isMobile) {
  const on = useDeskNavDecision(isMobile);

  useEffect(() => {
    const html = document.documentElement;
    html.classList.toggle(DESK_NAV_CLASS, on);
    return () => html.classList.remove(DESK_NAV_CLASS);
  }, [on]);

  return on;
}
