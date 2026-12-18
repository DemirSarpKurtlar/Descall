/**
 * Gizli Geçit (#71, hidden badge): the Konami code on a keyboard (↑ ↑ ↓ ↓ ← → ← → B A) or 7 quick
 * taps on a Descall logo (`[data-descall-logo]`: the title bar, the rail, Ayarlar › Lisanslar).
 * The server decides (POST /api/special-badges/me/secret); nothing is shown here, the badge's own
 * "Rozet kazandın" popup is the answer. Pure steppers + one hook mounted by App when signed in.
 */
import { useEffect } from "react";
import { sendSpecialBadgeSecret } from "../api/specialBadges";

import { KONAMI, LOGO_TAPS, konamiStep, logoTap } from "./badgeSecretKeys.js";

export { KONAMI, LOGO_TAPS, konamiStep, logoTap };

function editable(el) {
  if (!el) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
}

export function useBadgeSecrets(enabled) {
  useEffect(() => {
    if (!enabled || typeof window === "undefined") return undefined;
    let pos = 0;
    let taps = null;
    let sent = false;
    const fire = (code) => {
      if (sent) return;
      sent = true;
      sendSpecialBadgeSecret(code).catch(() => {}).finally(() => { setTimeout(() => { sent = false; }, 10_000); });
    };
    const onKey = (e) => {
      if (e.repeat || editable(e.target)) { pos = 0; return; }
      pos = konamiStep(pos, e.key);
      if (pos === KONAMI.length) { pos = 0; fire("konami"); }
    };
    const onTap = (e) => {
      const hit = e.target?.closest?.("[data-descall-logo]");
      if (!hit) { taps = null; return; }
      taps = logoTap(taps, Date.now());
      if (taps.n >= LOGO_TAPS) { taps = null; fire("logo7"); }
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerup", onTap, { capture: true, passive: true });
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerup", onTap, { capture: true, passive: true });
    };
  }, [enabled]);
}
