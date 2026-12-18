import { useEffect, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { AlertCircle } from "./Icon.jsx";

/**
 * Discord's "Careful — you have unsaved changes!" bar (roles v2). Rises from the bottom of
 * its scroll area when `show`; every time `alertTick` grows (someone tried to leave), it
 * shakes once and turns red, and offers `onDiscard` so the user is never stuck.
 * Reduce Motion: fades only, no shake. No idle animation.
 */
export default function UnsavedChangesBar({
  show,
  text,
  sub,
  onReset,
  onSave,
  saving = false,
  saveDisabled = false,
  alertTick = 0,
  onDiscard,
  labels,
  className = "",
  testId = "unsaved-bar",
}) {
  const reduce = useReducedMotion();
  const [shakeKey, setShakeKey] = useState(0);
  const [alert, setAlert] = useState(false);
  // Red for a few seconds after each blocked leave, then calm again (no idle animation).
  useEffect(() => {
    if (!(alertTick > 0)) {
      setAlert(false);
      return undefined;
    }
    setShakeKey((k) => k + 1);
    setAlert(true);
    const id = setTimeout(() => setAlert(false), 3200);
    return () => clearTimeout(id);
  }, [alertTick]);
  return (
    <AnimatePresence>
      {show ? (
        <motion.div
          key="ubar"
          className={`ucb-wrap ${className}`.trim()}
          initial={reduce ? { opacity: 0 } : { opacity: 0, y: 24 }}
          animate={{ opacity: 1, y: 0 }}
          exit={reduce ? { opacity: 0 } : { opacity: 0, y: 24 }}
          transition={{ duration: 0.2, ease: [0.2, 0.8, 0.2, 1] }}
        >
          <div
            key={shakeKey}
            className={`ucb${alert ? " is-alert" : ""}${shakeKey && !reduce ? " is-shake" : ""}`}
            role="region"
            aria-live="polite"
            aria-label={text}
            data-testid={testId}
          >
            <span className="ucb-ic" aria-hidden="true"><AlertCircle size={20} weight="fill" /></span>
            <div className="ucb-tx">
              <b>{text}</b>
              {sub && !alert ? <span className="ucb-sub">{sub}</span> : null}
            </div>
            {alert && onDiscard ? (
              <button type="button" className="ucb-btn is-discard" onClick={onDiscard} disabled={saving} aria-label={labels?.discard} data-testid={`${testId}-discard`}>
                {labels?.discard}
              </button>
            ) : (
              <button type="button" className="ucb-btn is-ghost" onClick={onReset} disabled={saving} aria-label={labels?.reset} data-testid={`${testId}-reset`}>
                {labels?.reset}
              </button>
            )}
            <button type="button" className="ucb-btn is-save" onClick={onSave} disabled={saving || saveDisabled} aria-label={saving ? labels?.saving : labels?.save} data-testid={`${testId}-save`}>
              {saving ? labels?.saving : (
                <>
                  <span className="ucb-long">{labels?.save}</span>
                  <span className="ucb-short">{labels?.saveShort || labels?.save}</span>
                </>
              )}
            </button>
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
