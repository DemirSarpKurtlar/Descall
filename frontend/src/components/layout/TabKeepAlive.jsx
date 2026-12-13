/**
 * One kept-alive phone tab page (lib/tabKeepAlive.js).
 *
 * Active: `display: contents`, so the page is laid out exactly as if the
 * wrapper were not there (the phone shell styles use descendant selectors).
 * Hidden: `display: none` (no layout, no paint, out of the a11y tree and of
 * hit tests) and frozen: it keeps returning the element of its last active
 * render, so React bails out of the whole subtree while it is hidden (the
 * same element object = no re-render on every App update). Its own state and
 * effects keep running, like a UITabBarController child that is off screen.
 */
import { useRef } from "react";

const SHOWN = Object.freeze({ display: "contents" });
const HIDDEN = Object.freeze({ display: "none" });

export default function TabKeepAlive({ pane, active, children }) {
  const last = useRef(children);
  if (active) last.current = children;
  return (
    <div
      className="tab-keepalive"
      data-tab-page={pane}
      data-active={active ? "true" : "false"}
      aria-hidden={active ? undefined : "true"}
      style={active ? SHOWN : HIDDEN}
    >
      {last.current}
    </div>
  );
}
