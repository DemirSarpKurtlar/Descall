/**
 * The Descall Yılın story (draft A "Gece Işıkları"): a full-window layer (OverlayPortal) with
 * the 393 x 852 stage. Phone = the stage fills the screen (scaled to fit, the aurora of the
 * slide around it); desktop / tablet = the stage as a 9:16 card in the middle with the slide's
 * aurora blurred around it (draft deskNote). Keys: Space pause, arrows back / next, Esc close.
 * The share sheet is its own layer above the player (YearShareSheet, OverlayPortal), placed over the
 * stage at the same scale like the draft's in-phone sheet; the player is inert while it is open.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import OverlayPortal from "../ui/OverlayPortal.jsx";
import useModalFocus from "../../hooks/useModalFocus";
import { useLocale } from "../../context/LocaleContext";
import { buildDeck, cardScene, PALETTES } from "../../lib/yearRecap/model.js";
import { loadYearFonts } from "../../lib/yearRecap/yearFonts.js";
import { qrMatrix, storyInviteUrl } from "../../lib/storyShare.js";
import { isPhoneLayout, titlebarHeight } from "../../lib/stories/layout.js";
import { createYearPlayer, STAGE_H, STAGE_W } from "./yearEngine.js";
import YearShareSheet from "./YearShareSheet.jsx";
import "../../styles/descall-year.css";

function prefersReducedMotion() {
  if (typeof window === "undefined") return false;
  if (document.documentElement.classList.contains("reduce-motion")) return true;
  return Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
}

function useFit(phone) {
  const calc = () => {
    if (typeof window === "undefined") return 1;
    const w = window.innerWidth;
    const h = window.innerHeight - titlebarHeight();
    if (phone) return Math.min(w / STAGE_W, h / STAGE_H);
    return Math.max(0.5, Math.min(1.2, (h - 48) / STAGE_H, (w - 80) / STAGE_W));
  };
  const [k, setK] = useState(calc);
  useEffect(() => {
    const on = () => setK(calc());
    on();
    window.addEventListener("resize", on);
    return () => window.removeEventListener("resize", on);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phone]);
  return k;
}

export default function YearPlayer({ view, me, onClose, startAt = 0 }) {
  const { t, locale } = useLocale();
  const [phone] = useState(isPhoneLayout);
  const k = useFit(phone);
  const screenRef = useRef(null);
  const frameRef = useRef(null);
  const rootRef = useRef(null);
  const playerRef = useRef(null);
  const [ready, setReady] = useState(false);
  const [slideKey, setSlideKey] = useState("intro");
  const [sheet, setSheet] = useState(false);
  const [showNames, setShowNames] = useState(true);
  const [showServers, setShowServers] = useState(false);

  const meName = me?.displayName || me?.display_name || me?.username || "";
  const meAvatar = me?.avatarUrl || me?.avatar_url || null;
  const deck = useMemo(() => {
    const d = buildDeck(view, { t, locale });
    if (!d) return null;
    return { ...d, meName, meAvatar };
  }, [view, t, locale, meName, meAvatar]);
  const invite = useMemo(() => storyInviteUrl(view?.username || me?.username), [view?.username, me?.username]);
  const sceneFor = useCallback((names, servers) => {
    const s = cardScene(deck, { t, showNames: names, showServers: servers, inviteUrl: invite.url });
    if (!s) return null;
    return { ...s, qr: qrMatrix(invite.url), invite: { url: invite.url, label: invite.display } };
  }, [deck, t, invite]);
  const scene = useMemo(() => sceneFor(showNames, showServers), [sceneFor, showNames, showServers]);
  const sceneRef = useRef(scene);
  sceneRef.current = scene;

  useEffect(() => {
    let off = false;
    loadYearFonts().finally(() => {
      if (!off) setReady(true);
    });
    return () => {
      off = true;
    };
  }, []);

  useEffect(() => {
    if (!ready || !deck || !screenRef.current) return undefined;
    const p = createYearPlayer(screenRef.current, {
      deck,
      t,
      reduced: prefersReducedMotion(),
      scene: () => sceneFor(true, false),
      onClose: () => onClose?.(),
      onShare: () => setSheet(true),
      onSlide: (_, key) => setSlideKey(key),
    });
    playerRef.current = p;
    if (startAt) p.seek(startAt, 0);
    if (typeof window !== "undefined") window.__descallYear = p;
    return () => {
      p.destroy();
      playerRef.current = null;
      if (typeof window !== "undefined" && window.__descallYear === p) delete window.__descallYear;
    };
    // The deck is built once per open; toggles of the share sheet never restart the story.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, deck]);

  useEffect(() => {
    playerRef.current?.pause(sheet);
    // The sheet's buttons leave the page when it closes: give the keys (Esc, Space, arrows) back
    // to the story, otherwise focus falls to <body> and Esc no longer closes it.
    if (!sheet) rootRef.current?.focus({ preventScroll: true });
  }, [sheet]);

  // Focus moves to the story on open, Tab stays inside, the page behind is inert, and focus goes
  // back to the opener on close. The share sheet runs its own trap above this one.
  useModalFocus(true, rootRef, { initialFocus: rootRef });

  const onKey = (e) => {
    const p = playerRef.current;
    if (e.key === "Escape") {
      e.preventDefault();
      if (sheet) setSheet(false);
      else onClose?.();
      return;
    }
    if (sheet || !p) return;
    if (e.key === " " || e.key === "Spacebar") {
      if (e.target?.closest?.("button")) return;
      e.preventDefault();
      p.toggle();
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      p.next();
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      p.prev();
    }
  };

  const pal = PALETTES[slideKey] || PALETTES.intro;
  return (
    <OverlayPortal>
      <div
        ref={rootRef}
        className={`dyr dyr-ov${phone ? " is-phone" : " is-desk"}`}
        role="dialog"
        aria-modal="true"
        aria-label={t("dyr.playerLabel", { year: view?.year || 2026 })}
        tabIndex={-1}
        onKeyDown={onKey}
        data-testid="dyr-player"
        style={{ top: titlebarHeight() ? `${titlebarHeight()}px` : undefined }}
      >
        <div className="dyr-amb" aria-hidden="true" style={{ background: pal[3] }}>
          <i style={{ "--c": pal[0] }} />
          <i style={{ "--c": pal[1] }} />
          <i style={{ "--c": pal[2] }} />
        </div>
        {!deck ? (
          <div className="dyr-state" role="alert">
            <span>{t("dyr.failed")}</span>
            <button type="button" onClick={() => onClose?.()}>{t("dyr.close")}</button>
          </div>
        ) : (
          <div ref={frameRef} className="dyr-frame" style={{ width: STAGE_W * k, height: STAGE_H * k, borderRadius: phone ? 0 : 28 * k }}>
            <div ref={screenRef} className="scr" style={{ transform: `scale(${k})`, transformOrigin: "0 0", borderRadius: phone ? 0 : 28 }} data-testid="dyr-screen" />
            {!ready ? <div className="dyr-state" style={{ position: "absolute", inset: 0, justifyContent: "center" }}>{t("dyr.loading")}</div> : null}
          </div>
        )}
        {sheet && deck ? (
          <YearShareSheet
            scene={scene}
            deck={deck}
            showNames={showNames}
            showServers={showServers}
            onNames={setShowNames}
            onServers={setShowServers}
            inviteLabel={invite.display}
            hasServers={Boolean(deck?.servers?.top)}
            onClose={() => setSheet(false)}
            onLeave={() => onClose?.()}
            frameRef={frameRef}
            k={k}
            phone={phone}
          />
        ) : null}
      </div>
    </OverlayPortal>
  );
}
