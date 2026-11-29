import { useEffect, useState } from "react";
import { MotionConfig } from "framer-motion";

/**
 * Framer Motion follows "reduce motion" everywhere: the system setting (reducedMotion
 * "user") and the in-app switch (Settings > Appearance, html.reduce-motion), which forces
 * it on. Transform and layout animations are skipped; opacity fades stay. CSS animations
 * are handled by the global rules in styles/settings-v3.css.
 */
const inAppReduced = () => typeof document !== "undefined" && document.documentElement.classList.contains("reduce-motion");

export default function ReducedMotionConfig({ children }) {
  const [forced, setForced] = useState(inAppReduced);
  useEffect(() => {
    if (typeof MutationObserver === "undefined") return undefined;
    const root = document.documentElement;
    const obs = new MutationObserver(() => setForced(root.classList.contains("reduce-motion")));
    obs.observe(root, { attributes: true, attributeFilter: ["class"] });
    return () => obs.disconnect();
  }, []);
  return <MotionConfig reducedMotion={forced ? "always" : "user"}>{children}</MotionConfig>;
}
