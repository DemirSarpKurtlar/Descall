/**
 * Operasyon confirm dialog: every change of the desktop migration console asks for a short
 * reason (it goes to İşlem kaydı with the change) and shows what is about to change. Opaque
 * card on the shared .atk-scrim, rendered through OverlayPortal into document.body (above
 * the 99998 admin shell, below the 2FA step-up prompt). Focus trap + inert page + focus
 * return from useModalFocus (ADMIN_MODAL_FOCUS: never opens the keyboard on a touch
 * device); Esc / scrim close unless busy.
 */
import { useEffect, useId, useRef, useState } from "react";
import OverlayPortal from "../../ui/OverlayPortal.jsx";
import useModalFocus from "../../../hooks/useModalFocus.js";
import { ADMIN_MODAL_FOCUS } from "../../../lib/focusPolicy.js";
import { useLocale } from "../../../context/LocaleContext";
import { AlertTriangle, X } from "../../ui/Icon.jsx";
import { errorKey, reasonOk } from "./opsModel.js";

export function ReasonDialog({ open, onClose, onConfirm, icon: Icon = AlertTriangle, tone = "blue", title, subtitle, confirmLabel, danger = false, rows = [], note = null, testId = "aops-dialog" }) {
  const { t } = useLocale();
  const titleId = useId();
  const reasonId = useId();
  const ref = useRef(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const busyRef = useRef(false);
  busyRef.current = busy;
  const closeRef = useRef(onClose);
  closeRef.current = onClose;

  useEffect(() => {
    if (open) {
      setReason("");
      setError(null);
      setBusy(false);
    }
  }, [open]);

  useModalFocus(open, ref, { ...ADMIN_MODAL_FOCUS, initialFocus: () => ref.current?.querySelector("[data-autofocus]") || null });

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key !== "Escape" || e.defaultPrevented || !ref.current) return;
      const all = document.querySelectorAll("[data-atk-modal]");
      if (all[all.length - 1] !== ref.current) return;
      if (document.activeElement && document.activeElement !== document.body && !ref.current.contains(document.activeElement)) return;
      e.stopPropagation();
      if (!busyRef.current) closeRef.current?.();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open]);

  if (!open) return null;
  const ok = reasonOk(reason);

  const submit = async (e) => {
    e?.preventDefault?.();
    if (!ok || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onConfirm(reason.trim().replace(/\s+/g, " "));
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  return (
    <OverlayPortal>
      <div className="atk-scrim aop-scrim" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose?.()}>
        <form ref={ref} data-atk-modal="" className="atk-dlg aop-dlg" style={{ "--atk-dlg-w": "520px" }} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1} data-testid={testId} onSubmit={submit}>
          <span className="atk-handle" aria-hidden="true" />
          <header className="atk-mh">
            <span className={`atk-mi is-${tone}`} aria-hidden="true">
              <Icon size={17} />
            </span>
            <div className="atk-mh-t">
              <h2 id={titleId}>{title}</h2>
              {subtitle ? <p>{subtitle}</p> : null}
            </div>
            <button type="button" className="atk-x" onClick={onClose} disabled={busy} aria-label={t("aops.close")}>
              <X size={16} />
            </button>
          </header>
          <div className="atk-mb">
            {rows.length ? (
              <dl className="aop-diff" data-testid={`${testId}-rows`}>
                {rows.map((r) => (
                  <div key={r.label} className="aop-diff-row">
                    <dt>{r.label}</dt>
                    <dd>
                      {r.from != null ? (
                        <>
                          <s>{r.from}</s>
                          <span aria-hidden="true" className="aop-arrow">
                            {"→"}
                          </span>
                        </>
                      ) : null}
                      <b>{r.to}</b>
                    </dd>
                  </div>
                ))}
              </dl>
            ) : null}
            {note ? <p className="atk-warnbox is-flat aop-note">{note}</p> : null}
            <div className="atk-field aop-reason">
              <label htmlFor={reasonId}>
                {t("aops.reason.label")}
                <em>{t("aops.reason.hint")}</em>
              </label>
              <textarea
                id={reasonId}
                className="atk-inp aop-textarea"
                value={reason}
                maxLength={300}
                rows={3}
                data-autofocus=""
                placeholder={t("aops.reason.placeholder")}
                onChange={(e) => setReason(e.target.value)}
                disabled={busy}
                data-testid={`${testId}-reason`}
              />
            </div>
            {error ? (
              <p className="atk-err" role="alert" data-testid={`${testId}-error`}>
                {t(errorKey(error))}
              </p>
            ) : null}
          </div>
          <footer className="atk-mf">
            <span className="atk-mf-sp aop-audit-note">{t("aops.reason.audited")}</span>
            <button type="button" className="atk-btn" onClick={onClose} disabled={busy}>
              {t("aops.cancel")}
            </button>
            <button type="submit" className={`atk-btn ${danger ? "is-dan is-solid" : "is-pri"}`} disabled={!ok || busy} data-testid={`${testId}-confirm`}>
              {busy ? t("aops.saving") : confirmLabel}
            </button>
          </footer>
        </form>
      </div>
    </OverlayPortal>
  );
}
