import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { X } from "../ui/Icon.jsx";
import { useT } from "../../context/LocaleContext";
import useEscapeClose from "../../hooks/useEscapeClose";
import { leaveBlocked } from "../../lib/unsavedGuard";
import RolesPage from "./roles/RolesPage";

/**
 * Roles (roles v2, Dec 2026): the page lives in `roles/RolesPage.jsx` (draft A + B's search and
 * counters). `embedded` (server menu v2) = the Roller page of the Server Settings desk; the
 * stand-alone form keeps a window of its own for any caller outside the desk. Every permission
 * name and description comes from `lib/permissionCatalog.js` (`rperm.p.<KEY>`).
 */
export default function ServerRolesModal({ server, onClose, onRolesChanged, embedded = false }) {
  const t = useT();
  const close = () => {
    if (leaveBlocked("close")) return;
    onClose?.();
  };
  useEscapeClose(close, { enabled: !embedded });

  const card = (
    <motion.div
      className={`server-modal server-roles-modal is-v2${embedded ? " is-embedded" : ""}`}
      initial={embedded ? false : { scale: 0.94, opacity: 0 }}
      animate={{ scale: 1, opacity: 1 }}
      exit={{ scale: 0.94, opacity: 0 }}
      onClick={(e) => e.stopPropagation()}
    >
      {embedded ? null : (
        <div className="server-roles-header">
          <h3>{t("Roles")}</h3>
          <button type="button" className="icon-btn" onClick={close} title={t("Close")} aria-label={t("Close")}>
            <X size={18} />
          </button>
        </div>
      )}
      <RolesPage server={server} onRolesChanged={onRolesChanged} />
    </motion.div>
  );

  if (embedded) return card;
  if (typeof document === "undefined") return null;
  return createPortal(
    <motion.div className="server-modal-overlay" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={close}>
      {card}
    </motion.div>,
    document.body
  );
}
