import { useEffect, useState } from "react";

/**
 * The keyboard layout map (KeyboardEvent.code -> printed character) from
 * navigator.keyboard.getLayoutMap, so push-to-talk / shortcut key caps show the key the user
 * sees ("Ö" for the Comma key of a Turkish keyboard). null where the shell does not have it
 * (Firefox, Safari) or while `enabled` is false. Reloads on a layout change. Reads only the
 * layout table, never a key press.
 */
export default function useKeyboardLayout(enabled = true) {
  const [layout, setLayout] = useState(null);
  useEffect(() => {
    if (!enabled) return undefined;
    const kb = typeof navigator !== "undefined" ? navigator.keyboard : null;
    if (!kb || typeof kb.getLayoutMap !== "function") return undefined;
    let live = true;
    const load = () => {
      try {
        kb.getLayoutMap().then((m) => { if (live) setLayout(m); }).catch(() => {});
      } catch {
        /* not allowed in this frame */
      }
    };
    load();
    kb.addEventListener?.("layoutchange", load);
    return () => {
      live = false;
      kb.removeEventListener?.("layoutchange", load);
    };
  }, [enabled]);
  return layout;
}
