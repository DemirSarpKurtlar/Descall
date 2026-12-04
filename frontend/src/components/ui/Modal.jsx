import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion } from "framer-motion";
import { useT } from "../../context/LocaleContext";
import CloseButton from "./CloseButton.jsx";
import useModalFocus from "../../hooks/useModalFocus";

export default function Modal({ open, onClose, title, children, wide, className = "", focusOptions }) {
  const t = useT();
  const cardRef = useRef(null);
  // Tab stays in the dialog, the page behind is inert, focus returns to the opener (WCAG 2.4.3).
  // focusOptions: extra useModalFocus options (admin dialogs pass lib/focusPolicy ADMIN_MODAL_FOCUS).
  useModalFocus(open, cardRef, focusOptions);
  useEffect(() => {
    if (!open) return;
    const h = (e) => e.key === "Escape" && onClose?.();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [open, onClose]);

  const cardClass = ["modal-card", wide ? "modal-wide" : "", className].filter(Boolean).join(" ");

  if (typeof document === "undefined") return null;

  return createPortal(
    <AnimatePresence mode="wait">
      {open && (
        <motion.div
          className="modal-backdrop"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={() => onClose?.()}
        >
          <motion.div
            ref={cardRef}
            className={cardClass}
            role="dialog"
            aria-modal="true"
            initial={{ opacity: 0, y: 24, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 16, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 380, damping: 30 }}
            onClick={(e) => e.stopPropagation()}
          >
            {title && (
              <header className="modal-header">
                <h2>{title}</h2>
                <CloseButton onClick={onClose} label={t("Close")} />
              </header>
            )}
            <div className="modal-body">{children}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>,
    document.body
  );
}
