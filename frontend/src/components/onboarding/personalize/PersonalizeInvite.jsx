/**
 * "Deneyimini kişiselleştir" invite card for older accounts (owner pick draft D, 18 Dec 2026,
 * descall-report/toplu-surum/03-karsilama-ve-deneyim/png/D-davet-*.png): before the full-screen
 * flow, a small card asks "Descall'u sana göre ayarlayalım mı?". Desktop: centred card over the
 * shared overlay scrim (`.isv-inv-scrim` in the overlay.css lists, `.isv-inv` in the frost.css
 * lists); phone: bottom sheet. "Başla" opens the flow, "Şimdi değil" / X / Escape / a tap on
 * the scrim close it (PersonalizeHost tells the server; it may come back once, 7 days later).
 * Opened only by PersonalizeHost under its calm rules. Strings `isv.invite.*`.
 */
import { useEffect, useRef } from "react";
import OverlayPortal from "../../ui/OverlayPortal";
import useModalFocus from "../../../hooks/useModalFocus";
import { useT } from "../../../context/LocaleContext";
import { ArrowRight, Check, Clock, Compass, Gamepad2, GraduationCap, HandWaving, Sparkle, UsersThree, X } from "../../ui/Icon";

/** The five tiles: people, games, meeting, discovering, studying (the flow's first answers). */
const TILES = [
  ["people", UsersThree],
  ["games", Gamepad2],
  ["meet", HandWaving],
  ["discover", Compass],
  ["study", GraduationCap],
];

export default function PersonalizeInvite({ isMobile = false, onStart, onLater }) {
  const t = useT();
  const rootRef = useRef(null);
  useModalFocus(true, rootRef, { allowTextFocus: false, initialFocus: () => rootRef.current?.querySelector("#isv-inv-title") });

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onLater?.();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onLater]);

  return (
    <OverlayPortal>
      <div
        className={`isv-inv-scrim${isMobile ? " is-phone" : ""}`}
        data-testid="isv-invite"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) onLater?.();
        }}
      >
        <div ref={rootRef} className={`isv-inv${isMobile ? " is-sheet" : ""}`} role="dialog" aria-modal="true" aria-labelledby="isv-inv-title" aria-describedby="isv-inv-body">
          {isMobile ? (
            <span className="isv-inv-grab" aria-hidden="true" />
          ) : (
            <button type="button" className="isv-inv-x" onClick={() => onLater?.()} aria-label={t("isv.invite.close")}>
              <X size={15} />
            </button>
          )}
          <span className="isv-inv-new">
            <Sparkle size={12} weight="fill" aria-hidden="true" />
            {t("isv.invite.badge")}
          </span>
          <h2 id="isv-inv-title" tabIndex={-1}>{t("isv.invite.title")}</h2>
          <p id="isv-inv-body">{t("isv.invite.body")}</p>
          <div className="isv-inv-tiles" aria-hidden="true">
            {TILES.map(([key, Glyph]) => (
              <span key={key} className={`isv-inv-tile is-${key}`}>
                <Glyph size={24} />
              </span>
            ))}
          </div>
          <div className="isv-inv-meta">
            <span>
              <Clock size={14} aria-hidden="true" />
              {t("isv.invite.time")}
            </span>
            <span>
              <Check size={14} aria-hidden="true" />
              {t("isv.invite.skipAny")}
            </span>
          </div>
          <div className="isv-inv-btns">
            <button type="button" className="isv-btn isv-btn-primary isv-inv-start" onClick={() => onStart?.()} data-testid="isv-invite-start">
              <ArrowRight size={16} aria-hidden="true" />
              {t("isv.invite.start")}
            </button>
            <button type="button" className="isv-btn isv-btn-ghost isv-inv-later" onClick={() => onLater?.()} data-testid="isv-invite-later">
              {t("isv.invite.later")}
            </button>
          </div>
          <p className="isv-inv-foot">{t("isv.invite.foot")}</p>
        </div>
      </div>
    </OverlayPortal>
  );
}
