/**
 * The list column while the first-day plan is on (desktop, first-week draft A): one "Başla"
 * row with the plan's DesCoin, highlighted while the plan page is open; a click comes back to
 * it from a conversation. When the plan is hidden, a small "Başla panosunu aç" row brings it
 * back.
 */
import "../../styles/first-week.css";
import { useT } from "../../context/LocaleContext";
import { useOnboarding } from "./OnboardingContext";
import { Sparkles } from "../ui/Icon.jsx";

export default function StartSidebar({ homeActive = true, onHome }) {
  const t = useT();
  const o = useOnboarding();
  if (!o || !o.inWindow) return null;
  const d = o.data || {};
  if (!o.active) {
    if (!o.hidden) return null;
    return (
      <div className="fw fw-side">
        <button type="button" className="fw-nav" onClick={() => void o.setHidden(false)} data-testid="onb-reopen">
          <Sparkles size={20} aria-hidden="true" />
          <span className="fw-grow">{t("onb.side.reopen")}</span>
        </button>
      </div>
    );
  }
  const earned = Number(d.checklist?.earned) || 0;
  return (
    <div className="fw fw-side" data-testid="onb-sidebar">
      <button
        type="button"
        className={`fw-nav${homeActive ? " is-act" : ""}`}
        aria-current={homeActive ? "page" : undefined}
        onClick={() => (onHome ? onHome() : o.openHome?.())}
        data-testid="fw-nav-start"
      >
        <Sparkles size={20} aria-hidden="true" />
        <span className="fw-grow">{t("onb.title")}</span>
        <span className="fw-coin tnum">
          <i aria-hidden="true" />
          {earned}
        </span>
      </button>
    </div>
  );
}
