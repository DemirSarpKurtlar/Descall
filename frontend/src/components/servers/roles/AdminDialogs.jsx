/* Roles v2 · Yönetici on (confirm, draft A-3) and off (what happens to the other switches). */
import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { motion, useReducedMotion } from "framer-motion";
import { Check, Crown } from "../../ui/Icon.jsx";
import useEscapeClose from "../../../hooks/useEscapeClose";
import useModalFocus from "../../../hooks/useModalFocus";

function Dialog({ onCancel, children, label, testId }) {
  const reduce = useReducedMotion();
  const ref = useRef(null);
  useEscapeClose(onCancel);
  useModalFocus(true, ref);
  if (typeof document === "undefined") return null;
  return createPortal(
    <motion.div className="server-modal-overlay rv2-dlg-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.15 }} onClick={onCancel}>
      <motion.div
        ref={ref}
        className="rv2-dlg"
        role="alertdialog"
        aria-modal="true"
        aria-label={label}
        data-testid={testId}
        initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.94 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.18, ease: [0.2, 0.8, 0.2, 1] }}
        onClick={(e) => e.stopPropagation()}
      >
        {children}
      </motion.div>
    </motion.div>,
    document.body
  );
}

export function AdminOnDialog({ t, roleName, memberCount, onCancel, onConfirm }) {
  const title = t("rperm.ui.adminOnTitle", { role: roleName });
  return (
    <Dialog onCancel={onCancel} label={title} testId="admin-on-dialog">
      <span className="rv2-dlg-ic" aria-hidden="true"><Crown size={24} weight="fill" /></span>
      <h3>{title}</h3>
      <p>{memberCount > 0 ? t("rperm.ui.adminOnLead", { n: memberCount }) : t("rperm.ui.adminOnLeadNone")}</p>
      <ul className="rv2-dlg-list">
        {["adminB1", "adminB2", "adminB3"].map((k) => (
          <li key={k}><Check size={16} weight="bold" aria-hidden="true" />{t(`rperm.ui.${k}`)}</li>
        ))}
      </ul>
      <p className="rv2-dlg-note">{t("rperm.ui.adminOnNoteSave")}</p>
      <div className="rv2-dlg-acts">
        <button type="button" className="rv2-btn is-ghost" onClick={onCancel}>{t("rperm.ui.cancel")}</button>
        <button type="button" className="rv2-btn is-red" onClick={onConfirm} autoFocus data-testid="admin-on-confirm">
          <Crown size={15} weight="fill" aria-hidden="true" />{t("rperm.ui.adminGive")}
        </button>
      </div>
    </Dialog>
  );
}

export function AdminOffDialog({ t, roleName, keepCount, onCancel, onConfirm }) {
  const [mode, setMode] = useState("clear");
  const title = t("rperm.ui.adminOffTitle");
  const opt = (id, label, sub) => (
    <label className={`rv2-choice${mode === id ? " is-on" : ""}`}>
      <input type="radio" name="rv2-admin-off" value={id} checked={mode === id} onChange={() => setMode(id)} data-testid={`admin-off-${id}`} />
      <span className="rv2-choice-dot" aria-hidden="true" />
      <span><b>{label}</b><small>{sub}</small></span>
    </label>
  );
  return (
    <Dialog onCancel={onCancel} label={title} testId="admin-off-dialog">
      <span className="rv2-dlg-ic" aria-hidden="true"><Crown size={24} weight="fill" /></span>
      <h3>{title}</h3>
      <p>{t("rperm.ui.adminOffLead", { role: roleName })}</p>
      <div className="rv2-choices" role="radiogroup" aria-label={t("rperm.ui.adminOffLead", { role: roleName })}>
        {opt("clear", t("rperm.ui.adminOffClear"), t("rperm.ui.adminOffClearSub"))}
        {opt("keep", t("rperm.ui.adminOffKeep"), t("rperm.ui.adminOffKeepSub", { n: keepCount }))}
      </div>
      <div className="rv2-dlg-acts">
        <button type="button" className="rv2-btn is-ghost" onClick={onCancel}>{t("rperm.ui.cancel")}</button>
        <button type="button" className="rv2-btn is-primary" onClick={() => onConfirm(mode)} data-testid="admin-off-confirm">{t("rperm.ui.adminOff")}</button>
      </div>
    </Dialog>
  );
}
