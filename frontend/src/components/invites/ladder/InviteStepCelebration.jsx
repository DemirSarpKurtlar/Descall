/**
 * Davet merdiveni: a step passed (socket invites:milestone). The badge-celebration stage
 * (styles/badge-celebration.css: scrim, wash, rays, chip, title, buttons) with the step's
 * DesCoin and new cosmetics; "Hemen tak" equips them through the shop (POST /api/shop/equip).
 * Finite motion, still under Reduce Motion; Esc / outside click / Sonra close it.
 */
import { useEffect, useRef, useState } from "react";
import { useT } from "../../../context/LocaleContext";
import { useToast } from "../../../context/ToastContext";
import useModalFocus from "../../../hooks/useModalFocus.js";
import { equipShopItem } from "../../../api/shop.js";
import OverlayPortal from "../../ui/OverlayPortal.jsx";
import { Trophy, X } from "../../ui/Icon.jsx";
import { inviteArtUrl } from "../format.js";
import "../../../styles/badge-celebration.css";
import "../../../styles/invite-ladder.css";

function reducedMotion() {
  try {
    return Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches) || document.documentElement.classList.contains("reduce-motion");
  } catch {
    return false;
  }
}

export default function InviteStepCelebration({ cel, onClose, onOpenLadder = null, equip = equipShopItem }) {
  const t = useT();
  const { toast } = useToast();
  const rootRef = useRef(null);
  const [busy, setBusy] = useState(false);
  const [still] = useState(reducedMotion);
  useModalFocus(true, rootRef, { initialFocus: rootRef });

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  if (!cel) return null;
  const names = cel.items.map((it) => it.name).filter(Boolean).join(" · ");

  const wear = async () => {
    if (busy) return;
    setBusy(true);
    try {
      for (const it of cel.items) await equip(it.category, it.id);
      toast(t("ivl.cel.worn"), "success");
      onClose?.();
    } catch {
      toast(t("ivl.cel.wearFail"), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <OverlayPortal>
      <div className="bcel-root ivl-cel" data-testid="invite-step-celebration">
        <div className="bcel-scrim" onClick={onClose} aria-hidden="true" />
        <div className="bcel-wash" aria-hidden="true" />
        <div ref={rootRef} className={`bcel${still ? " is-still" : ""}`} role="dialog" aria-modal="true" aria-labelledby="ivl-cel-title" tabIndex={-1}>
          <div className="bcel-rays" aria-hidden="true" style={{ "--bcel-ray-y": "150px" }} />
          <div className="bcel-bloom" aria-hidden="true" style={{ "--bcel-ray-y": "150px" }} />
          <button type="button" className="bcel-close" onClick={onClose} aria-label={t("ivl.cel.close")}><X size={18} aria-hidden="true" /></button>
          <div className="ivl-cel-step" aria-hidden="true">
            <span className="ivl-cel-n">{cel.at}</span>
          </div>
          {cel.items.length ? (
            <div className="ivl-cel-items">
              {cel.items.map((it) => (
                <span key={it.id} className={`ivl-cel-item is-${it.key || "item"}`}>
                  {it.key ? <img src={inviteArtUrl(it.key)} alt="" loading="eager" draggable={false} /> : null}
                  <b>{it.name}</b>
                </span>
              ))}
            </div>
          ) : null}
          <div className="bcel-hero">
            <span className="bcel-chip is-plain"><Trophy size={14} aria-hidden="true" />{t("ivl.cel.chip")}</span>
            <h2 className="bcel-title" id="ivl-cel-title">{t("ivl.cel.title", { n: cel.at })}</h2>
            {cel.amount > 0 ? <div className="bcel-why"><i className="ivl-coin" aria-hidden="true" />{t("ivl.cel.coin", { amount: cel.amount })}</div> : null}
            {names ? <div className="bcel-fine">{t("ivl.cel.items", { names })}</div> : null}
          </div>
          <div className="bcel-cta">
            {cel.wearable ? (
              <button type="button" className="bcel-btn is-lg" onClick={() => void wear()} disabled={busy} data-testid="ivl-cel-wear">{t("ivl.cel.wear")}</button>
            ) : null}
            {onOpenLadder ? (
              <button type="button" className={`bcel-btn is-lg${cel.wearable ? " is-ghost" : ""}`} onClick={() => { onClose?.(); onOpenLadder(); }}>{t("ivl.cel.open")}</button>
            ) : null}
            <button type="button" className="bcel-btn is-lg is-ghost" onClick={onClose} data-testid="ivl-cel-later">{t("ivl.cel.later")}</button>
          </div>
        </div>
      </div>
    </OverlayPortal>
  );
}
