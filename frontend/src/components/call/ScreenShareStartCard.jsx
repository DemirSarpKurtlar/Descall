import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import OverlayPortal from "../ui/OverlayPortal.jsx";
import { AlertCircle, MonitorUp, RotateCcw } from "../ui/Icon.jsx";
import { useT } from "../../context/LocaleContext";
import {
  dismissScreenStart,
  getScreenStartState,
  retryScreenStart,
  subscribeScreenStart,
} from "../../lib/screenShareStart.js";
import "../../styles/screen-share-start.css";

/**
 * The screen share start card (Dec 2026, owner pick "12 s, then Tekrar dene"): one small
 * frosted card at the bottom centre while a start prepares (step, seconds, a bar that fills
 * over the 12 s budget, once) and, when it fails, why + "Tekrar dene" / "Kapat". Mounted
 * once in App; DM, group and server voice starts all drive it through lib/screenShareStart.js.
 * Nothing shows while the user is still choosing a window in the picker.
 */
const STEP_KEYS = {
  capture: "sss.step.capture",
  prepare: "sss.step.prepare",
  publish: "sss.step.publish",
};
const REASON_KEYS = {
  timeout: "sss.reason.timeout",
  unsupported: "sss.reason.unsupported",
  notreadable: "sss.reason.notreadable",
  failed: "sss.reason.failed",
};

function useStartState() {
  return useSyncExternalStore(subscribeScreenStart, getScreenStartState, getScreenStartState);
}

/** Whole seconds since `startedAt`, ticking once a second only while the card prepares. */
function useElapsed(active, startedAt) {
  const [, force] = useState(0);
  useEffect(() => {
    if (!active) return undefined;
    const id = setInterval(() => force((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [active, startedAt]);
  if (!active || !startedAt) return 0;
  return Math.max(0, Math.floor((Date.now() - startedAt) / 1000));
}

export default function ScreenShareStartCard() {
  const t = useT();
  const s = useStartState();
  const preparing = s.phase === "preparing" || s.phase === "publishing";
  const failed = s.phase === "failed";
  const elapsed = useElapsed(preparing, s.startedAt);
  const retryRef = useRef(null);
  // The bar follows the budget second by second (1 s linear transitions, none with Reduce
  // Motion); it never loops and stops short of the end until the share is out.
  const budget = s.budgetMs || 12000;
  const barWidth = s.phase === "publishing" ? 0.97 : Math.min(0.96, (elapsed + 1) / (budget / 1000));

  // The failure card takes focus on its main action only when the user is not typing.
  useEffect(() => {
    if (!failed) return;
    const active = typeof document !== "undefined" ? document.activeElement : null;
    const typing = active && (active.tagName === "INPUT" || active.tagName === "TEXTAREA" || active.isContentEditable);
    if (!typing) retryRef.current?.focus({ preventScroll: true });
  }, [failed, s.id]);

  useEffect(() => {
    if (!failed) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") dismissScreenStart(s.id);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [failed, s.id]);

  if (!preparing && !failed) return null;

  const title = failed ? t("sss.failedTitle") : t("sss.preparingTitle");
  const line = failed ? t(REASON_KEYS[s.reason] || REASON_KEYS.failed) : t(STEP_KEYS[s.step] || STEP_KEYS.capture);

  return (
    <OverlayPortal>
      <div
        className={`sss-card${failed ? " is-failed" : " is-preparing"}`}
        role={failed ? "alert" : "status"}
        aria-live={failed ? "assertive" : "polite"}
        data-phase={s.phase}
        data-kind={s.kind || ""}
      >
        <div className="sss-row">
          <span className="sss-icon" aria-hidden="true">
            {failed ? <AlertCircle size={20} weight="fill" /> : <MonitorUp size={20} />}
          </span>
          <div className="sss-text">
            <div className="sss-title">{title}</div>
            <div className="sss-line">{line}</div>
          </div>
          {preparing ? (
            <span className="sss-secs" aria-hidden="true">
              {t("sss.seconds", { n: elapsed })}
            </span>
          ) : null}
        </div>
        {preparing ? (
          <div className="sss-bar" aria-hidden="true">
            <span
              className="sss-bar-fill"
              style={{ transform: `scaleX(${barWidth})` }}
            />
          </div>
        ) : (
          <div className="sss-actions">
            <button type="button" className="sss-btn sss-btn-ghost" onClick={() => dismissScreenStart(s.id)}>
              {t("sss.dismiss")}
            </button>
            {typeof s.retry === "function" ? (
              <button type="button" ref={retryRef} className="sss-btn sss-btn-primary" onClick={() => retryScreenStart(s.id)}>
                <RotateCcw size={16} />
                {t("sss.retry")}
              </button>
            ) : null}
          </div>
        )}
      </div>
    </OverlayPortal>
  );
}
