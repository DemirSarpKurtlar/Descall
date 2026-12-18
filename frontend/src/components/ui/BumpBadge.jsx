import { useEffect, useRef } from "react";

/**
 * A count badge (server indicators, Discord draft A) that grows once for 0.15 s when its
 * number changes: never when it first shows, never under Reduce Motion (system or
 * html.reduce-motion), and no idle animation (AGENTS.md: no infinite animations when idle).
 * `value` is the shown text ("3", "99+"); the caller gives the accessible text elsewhere.
 */
export default function BumpBadge({ className, value }) {
  const ref = useRef(null);
  const prev = useRef(value);
  useEffect(() => {
    if (prev.current === value) return;
    const had = prev.current;
    prev.current = value;
    const el = ref.current;
    if (!el || !had || typeof el.animate !== "function") return;
    if (document.documentElement.classList.contains("reduce-motion")) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) return;
    el.animate([{ transform: "scale(1)" }, { transform: "scale(1.18)" }, { transform: "scale(1)" }], { duration: 150, easing: "ease-out" });
  }, [value]);
  return (
    <span ref={ref} className={className} aria-hidden="true">
      {value}
    </span>
  );
}
