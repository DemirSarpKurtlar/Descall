/**
 * The page around the sign-up card (growth 1B), desktop and phone:
 *   desktop (Electron, Tauri, web app, wide)  live ribbon on top, the card in the middle with
 *                                             the logo and "N people are here", server
 *                                             snippets either side (from 1180 px)
 *   phone (iOS / Android app, up to 768 px)   draft B "centered card, balanced rhythm": logo,
 *                                             title, card and legal line as one block centered
 *                                             vertically; a bottom strip with the language
 *                                             picker and "N people are here right now" (the
 *                                             last known count at once, its place held until
 *                                             the first one arrives). The sign-in step keeps
 *                                             the head ("Welcome back"); the other steps use a
 *                                             compact top bar (logo, Descall, "N here").
 *                                             Keyboard open: the page is the visible area
 *                                             above the keyboard, the top bar over it and the
 *                                             card anchored on the keyboard (is-kb).
 * `children` is the card (AdaptiveAuthCard); `compact` and `phone` are set on phones.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale, useT } from "../../../context/localeContextInstance";
import { ChevronDown, Globe } from "../../ui/Icon.jsx";
import { useLiveSnippetsState } from "./useLiveSnippets.js";
import { phoneKeyboardLayout } from "./phoneKeyboardLayout.js";
import { nativeKeyboardState, subscribeNativeKeyboard } from "../../../hooks/useMobileKeyboard.js";
import { LiveRibbon, liveSides, HerePill } from "./LiveSnippets.jsx";
import "../../../styles/adaptive-auth.css";

function Logo({ className }) {
  return (
    <span className={className}>
      <img src={`${import.meta.env?.BASE_URL || "/"}brand/descall-appicon-rounded.svg`} alt="" width={64} height={64} />
    </span>
  );
}

/**
 * "Devam ederek Kullanım Koşulları ve Gizlilik Politikası'nı kabul edersin." with the two names
 * as buttons. The sentence is translated whole; the names go in through marker characters
 * (works with the app and the marketing translators alike).
 */
export function LegalLine({ t, onOpenLegal }) {
  const text = t("By continuing you accept the {terms} and the {privacy}.", { terms: "\u0001", privacy: "\u0002" });
  const parts = String(text).split(/(\u0001|\u0002)/);
  return (
    <p className="asu-legal">
      {parts.map((part, i) =>
        part === "\u0001" ? (
          <button key={i} type="button" onClick={() => onOpenLegal?.("terms")}>
            {t("Terms of Service")}
          </button>
        ) : part === "\u0002" ? (
          <button key={i} type="button" onClick={() => onOpenLegal?.("privacy")}>
            {t("Privacy Policy")}
          </button>
        ) : (
          part
        )
      )}
    </p>
  );
}

/**
 * The phone strip's language picker: a pill (globe, language, chevron) over a native select,
 * so the phone's own picker opens (wheel on iOS, list on Android).
 */
export function LanguagePill() {
  const t = useT();
  const { locale, setLocale, locales } = useLocale();
  const list = Array.isArray(locales) && locales.length ? locales : [{ id: locale, nativeLabel: locale }];
  const current = list.find((l) => l.id === locale) || list[0];
  return (
    <label className="asu-lang">
      <Globe size={16} aria-hidden="true" />
      <span>{current?.nativeLabel || current?.id}</span>
      <ChevronDown size={14} aria-hidden="true" />
      <select value={current?.id || locale} onChange={(e) => setLocale?.(e.target.value)} aria-label={t("Language")}>
        {list.map((l) => (
          <option key={l.id} value={l.id}>
            {l.nativeLabel || l.id}
          </option>
        ))}
      </select>
    </label>
  );
}

const KB_CLOSED = Object.freeze({ open: false, height: 0, top: 0, tight: false });

/**
 * Phone keyboard: while a field in the page has the keyboard up the page is fixed to the
 * visible area (--asu-vvh, --asu-vvtop) and gets .is-kb, so the card sits right on the
 * keyboard with no empty band and nothing jumps after the keyboard settled; .is-kb-tight on
 * short screens. Returns the layout (phoneKeyboardLayout); React renders the classes, so a
 * step change with the keyboard up keeps them. A field that is still below the keyboard
 * (long sign-up form) is brought into view inside the page, without a smooth scroll.
 */
function usePhoneKeyboard(ref, enabled) {
  const [kb, setKb] = useState(KB_CLOSED);
  useEffect(() => {
    const el = ref.current;
    const vv = typeof window !== "undefined" ? window.visualViewport : null;
    if (!enabled || !el) return undefined;
    let raf = 0;
    let rest = { w: 0, h: 0, layout: 0 };
    let last = KB_CLOSED;
    const timers = new Set();
    const field = () => {
      const a = document.activeElement;
      return a && el.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) ? a : null;
    };
    const reveal = () => {
      const a = field();
      const r = a?.getBoundingClientRect();
      if (r && (r.bottom > last.top + last.height - 8 || r.top < last.top)) a.scrollIntoView({ block: "nearest" });
    };
    const apply = () => {
      const innerHeight = window.innerHeight || 0;
      const vvHeight = vv ? vv.height : innerHeight;
      const w = Math.round(vv ? vv.width : window.innerWidth || 0);
      const editing = Boolean(field());
      const native = nativeKeyboardState();
      if (rest.w !== w) rest = { w, h: 0, layout: 0 };
      if (!editing && !native.inset) {
        rest.h = Math.max(rest.h, Math.round(vvHeight));
        rest.layout = Math.max(rest.layout, Math.round(innerHeight));
      }
      const next = phoneKeyboardLayout({
        editing,
        innerHeight,
        vvHeight,
        offsetTop: vv ? vv.offsetTop : 0,
        nativeInset: native.inset,
        nativeViewHeight: native.viewHeight,
        rest,
      });
      const changed = next.open !== last.open || next.height !== last.height || next.top !== last.top || next.tight !== last.tight;
      const closing = last.open && !next.open;
      if (changed) {
        last = next.open ? next : KB_CLOSED;
        setKb(last);
      }
      // iOS pans the document to chase the field; the page is pinned to the visible area.
      if ((next.open || closing) && (window.scrollY || document.documentElement.scrollTop)) window.scrollTo(0, 0);
      if (closing) el.scrollTop = 0;
      // After React applied the layout: a field still under the keyboard comes into view.
      if (next.open) requestAnimationFrame(reveal);
    };
    const schedule = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(apply);
    };
    const later = (ms) => {
      const id = window.setTimeout(() => {
        timers.delete(id);
        schedule();
      }, ms);
      timers.add(id);
    };
    // Blur: let the visual viewport settle first, so the layout does not snap back early.
    const onFocusOut = () => {
      later(60);
      later(300);
    };
    el.addEventListener("focusin", schedule);
    el.addEventListener("focusout", onFocusOut);
    vv?.addEventListener("resize", schedule);
    vv?.addEventListener("scroll", schedule);
    window.addEventListener("resize", schedule);
    const offNative = subscribeNativeKeyboard(schedule);
    apply();
    return () => {
      cancelAnimationFrame(raf);
      timers.forEach((id) => window.clearTimeout(id));
      el.removeEventListener("focusin", schedule);
      el.removeEventListener("focusout", onFocusOut);
      vv?.removeEventListener("resize", schedule);
      vv?.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      offNative();
      setKb(KB_CLOSED);
    };
  }, [ref, enabled]);
  return kb;
}

export default function AdaptiveAuthShell({ phone = false, desktopShell = false, renderCard, onOpenLegal, footer = null }) {
  const t = useT();
  // Phone: ask right after the first paint (its place is already held), not 400 ms later.
  const [live, liveFailed] = useLiveSnippetsState({ delayMs: phone ? 0 : 400 });
  // Phone strip: hold the counter's place until the first count (or a failed load).
  const reserveHere = phone && !liveFailed;
  // No count and none coming (failed, or nobody online): the picker alone, centred.
  const hereSolo = !(Number(live?.platform?.online) > 0) && !(reserveHere && !live);
  const [step, setStep] = useState("start");
  const onStepChange = useCallback((s) => setStep(s), []);
  const [leftCol, rightCol] = phone ? [null, null] : liveSides(live, t);
  // Draft B: the start and the sign-in step keep the logo head; the rest use the top bar.
  const compactHead = phone && step !== "start" && step !== "login";
  const signIn = phone && step === "login";
  const pageRef = useRef(null);
  const kb = usePhoneKeyboard(pageRef, phone);

  return (
    <main
      ref={pageRef}
      className={`asu-root asu-page${phone ? " is-phone" : ""}${compactHead ? " is-compact" : ""}${kb.open ? " is-kb" : ""}${kb.open && kb.tight ? " is-kb-tight" : ""}${desktopShell ? " is-desktop-shell" : ""}`}
      style={kb.open ? { "--asu-vvh": `${kb.height}px`, "--asu-vvtop": `${kb.top}px` } : undefined}
      data-asu-step={step}
    >
      {phone ? null : <LiveRibbon data={live} />}
      <div className="asu-body">
        {leftCol}
        {phone ? (
          <div className="asu-ptop">
            <Logo className="asu-ptop-logo" />
            <b>Descall</b>
            <span className="asu-sp" />
            <HerePill data={live} short reserve={reserveHere} />
          </div>
        ) : null}
        <div className="asu-center">
          {phone ? null : (
            <div className="asu-ptop">
              <Logo className="asu-ptop-logo" />
              <b>Descall</b>
              <span className="asu-sp" />
              <HerePill data={live} short />
            </div>
          )}
          <header className="asu-head">
            <Logo className="asu-head-logo" />
            <h1>{signIn ? t("Welcome back") : t("Welcome to Descall")}</h1>
            <p>{signIn ? t("We recognized your account, no need to type it again.") : t("Voice, video and text chat. Free.")}</p>
            {phone ? null : <HerePill data={live} withJoined={!leftCol && !rightCol} />}
          </header>
          {renderCard({ onStepChange, compact: phone, phone })}
          {footer || <LegalLine t={t} onOpenLegal={onOpenLegal} />}
        </div>
        {phone ? (
          <div className={`asu-pfoot${hereSolo ? " is-solo" : ""}`}>
            <LanguagePill />
            <HerePill data={live} reserve={reserveHere} />
          </div>
        ) : null}
        {rightCol}
      </div>
    </main>
  );
}
