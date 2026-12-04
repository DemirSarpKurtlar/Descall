import { useEffect, useRef } from "react";
import { useLocale } from "../../context/LocaleContext";
import OverlayPortal from "../ui/OverlayPortal";
import { X } from "../ui/Icon.jsx";
import "../../styles/dm-streak-surfaces.css";

/**
 * Shared shell of the streak card, the restore screen and the milestone celebration: a portal
 * to document.body (overlay rule), the one window scrim (.modal-backdrop, styles/overlay.css),
 * a heavy opaque glass card centred on desktop and a bottom sheet on phones. Esc and a click on
 * the scrim close it; focus moves into the card and back to the opener on close.
 */
export default function StreakSheet({ open = true, onClose, label, className = "", children, portal = true, closeLabel }) {
  const { t } = useLocale();
  const cardRef = useRef(null);
  useEffect(() => {
    if (!open) return undefined;
    const back = typeof document !== "undefined" ? document.activeElement : null;
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose?.();
      }
    };
    window.addEventListener("keydown", onKey, true);
    const id = requestAnimationFrame(() => cardRef.current?.focus?.({ preventScroll: true }));
    return () => {
      window.removeEventListener("keydown", onKey, true);
      cancelAnimationFrame(id);
      try {
        back?.focus?.({ preventScroll: true });
      } catch {
        /* ignore */
      }
    };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <OverlayPortal disabled={!portal}>
      <div className="modal-backdrop dms-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
        <div ref={cardRef} className={`dms-sheet ${className}`} role="dialog" aria-modal="true" aria-label={label} tabIndex={-1}>
          <button type="button" className="dms-sheet-x" onClick={onClose} aria-label={closeLabel || t("dms.card.close")} title={closeLabel || t("dms.card.close")}>
            <X size={16} />
          </button>
          <div className="dms-sheet-body">{children}</div>
        </div>
      </div>
    </OverlayPortal>
  );
}
