/**
 * + menu › Oyun başlat: the 2x2 game tiles next to the + button. In a group / channel a
 * 2-player game asks "open to all" or "pick a person" (the person is then typed as @name).
 * Lazy chunk, rendered through <LazyGamePicker> (GameMenus.jsx).
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import OverlayPortal from "../../ui/OverlayPortal";
import { Globe, UserPlus } from "../../ui/Icon";
import { useLocale } from "../../../context/LocaleContext";
import { KINDS, META } from "../../../lib/chatGames/model";
import { GameTile } from "./GameTile";
import { useMenuMotion } from "./GameMenus";

function optSub(t, kind) {
  const m = META[kind];
  const people = m.min === m.max ? t("cgm.players", { n: m.min }) : t("cgm.playersRange", { min: m.min, max: m.max });
  return `${people} · ${t("cgm.minutes", { n: m.minutes })}`;
}

export default function GamePicker({ anchorRef, scope, onStart, onPickPerson, onClose, glass }) {
  const { t } = useLocale();
  const motionProps = useMenuMotion();
  const ref = useRef(null);
  const [pos, setPos] = useState(null);
  const [sel, setSel] = useState(0);
  const [twoStep, setTwoStep] = useState(null);

  useLayoutEffect(() => {
    const place = () => {
      const r = anchorRef?.current?.getBoundingClientRect?.();
      const w = ref.current?.offsetWidth || 420;
      if (!r) {
        setPos({ left: 12, bottom: 96 });
        return;
      }
      setPos({
        left: Math.round(Math.max(8, Math.min(r.left, window.innerWidth - w - 8))),
        bottom: Math.round(Math.max(8, window.innerHeight - r.top + 8)),
      });
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [anchorRef]);

  useEffect(() => {
    const id = requestAnimationFrame(() => ref.current?.querySelector(".cgm-opt")?.focus({ preventScroll: true }));
    const onDown = (e) => {
      if (ref.current && !ref.current.contains(e.target) && !anchorRef?.current?.contains(e.target)) onClose();
    };
    const onKey = (e) => {
      if (e.key === "Escape" && !ref.current?.contains(e.target)) onClose();
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown, { passive: true });
    document.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(id);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("touchstart", onDown);
    };
  }, [anchorRef, onClose]);

  const pick = (kind) => {
    if (scope !== "dm" && META[kind].max === 2) {
      setTwoStep(kind);
      return;
    }
    onStart(kind);
  };

  const onKeyDown = (e) => {
    if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      if (twoStep) setTwoStep(null);
      else onClose();
      return;
    }
    if (twoStep) return;
    const step = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: 2, ArrowUp: -2 }[e.key];
    if (step) {
      e.preventDefault();
      const next = (sel + step + KINDS.length) % KINDS.length;
      setSel(next);
      ref.current?.querySelectorAll(".cgm-opt")[next]?.focus({ preventScroll: true });
    }
  };

  return (
    <OverlayPortal>
      <motion.div
        ref={ref}
        className={`cgm-pickpop${glass ? " is-glass" : ""}`}
        style={pos ? { left: pos.left, bottom: pos.bottom } : { visibility: "hidden" }}
        role="dialog"
        aria-label={t("cgm.pickAria")}
        onKeyDown={onKeyDown}
        data-testid="cgm-picker"
        {...motionProps}
      >
        {twoStep ? (
          <div className="cgm-two">
            <div className="cgm-two-hd">
              <GameTile kind={twoStep} size="s" />
              <b>{t(`cgm.kind.${twoStep}`)}</b>
            </div>
            <button type="button" className="cgm-two-it" onClick={() => onStart(twoStep)} data-testid="cgm-public">
              <Globe aria-hidden="true" />
              <span>
                <b>{t("cgm.public")}</b>
                <small>{t("cgm.openInvite")}</small>
              </span>
            </button>
            <button type="button" className="cgm-two-it" onClick={() => onPickPerson(twoStep)} data-testid="cgm-person">
              <UserPlus aria-hidden="true" />
              <span>
                <b>{t("cgm.pickPerson")}</b>
                <small>{t("cgm.slash.person")}</small>
              </span>
            </button>
          </div>
        ) : (
          <>
            <div className="cgm-gpick">
              {KINDS.map((kind, i) => (
                <button
                  key={kind}
                  type="button"
                  className={`cgm-opt${i === sel ? " is-on" : ""}`}
                  onClick={() => pick(kind)}
                  onFocus={() => setSel(i)}
                  onMouseEnter={() => setSel(i)}
                  tabIndex={i === sel ? 0 : -1}
                  data-kind={kind}
                >
                  <GameTile kind={kind} size="s" />
                  <span>
                    <b>{t(`cgm.kind.${kind}`)}</b>
                    <small>{optSub(t, kind)}</small>
                  </span>
                </button>
              ))}
            </div>
            <div className="cgm-pick-cap">{scope === "dm" ? t("cgm.pickDm") : t("cgm.pickGroup")}</div>
          </>
        )}
      </motion.div>
    </OverlayPortal>
  );
}
