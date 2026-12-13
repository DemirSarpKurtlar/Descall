import { useEffect, useRef } from "react";
import { showToast } from "../lib/toastBus.js";

/**
 * For sections that keep their own `toast` state object (admin panels): each new
 * object is shown once as a card in the shared stack (draft A "Cam kart",
 * context/ToastContext.jsx). `build(toast)` returns `{ message, type, meta }`.
 * The section's own timer may clear its state; the card keeps its own lifetime.
 */
export default function useToastBridge(toast, build) {
  const last = useRef(null);
  const buildRef = useRef(build);
  buildRef.current = build;
  useEffect(() => {
    if (!toast || toast === last.current) return;
    last.current = toast;
    const out = buildRef.current(toast);
    if (out && out.message) showToast(out.message, out.type || "success", out.meta || null);
  }, [toast]);
}

/** "ok" | "err" | "error" | "warn" | "info" → a shared toast kind. */
export function toneKind(tone) {
  if (tone === "err" || tone === "error" || tone === "bad" || tone === "danger") return "error";
  if (tone === "warn" || tone === "warning") return "warning";
  if (tone === "info") return "info";
  return "success";
}
