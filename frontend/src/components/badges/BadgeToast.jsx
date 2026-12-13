// Badge actions ("Facebook takıldı · Geri al"). Since the toast redesign (draft A
// "Cam kart") they are ordinary cards in the shared stack (context/ToastContext.jsx):
// the badge art leads the card, "Geri al" / the brand action sit inside it.
// showBadgeToast keeps its old shape so every caller is unchanged.
import { SpecialBadgeIcon } from "./specialBadgeArt.jsx";
import { dismissToast, showToast } from "../../lib/toastBus.js";
import { t as tRuntime } from "../../i18n/runtime.js";

let currentId = null;

/** Show a toast. { id?, level?, text, undo?, tone?: "err" | "ok", action?: { label, run } } */
export function showBadgeToast(toast) {
  if (!toast) return;
  if (currentId) dismissToast(currentId);
  const text = String(toast.text || "");
  // "Başlık · açıklama" reads as a title and a second line on the card.
  const cut = text.indexOf(" · ");
  const title = cut > 0 ? text.slice(0, cut) : text;
  const subtitle = cut > 0 ? text.slice(cut + 3) : null;
  const meta = {
    className: "is-badge",
    subtitle,
    leading: toast.id ? <SpecialBadgeIcon id={toast.id} size={30} level={toast.level || 0} /> : null,
  };
  if (toast.action) {
    meta.actionLabel = toast.action.label;
    meta.onOpen = () => toast.action.run();
    meta.actionVariant = "solid";
    meta.duration = 8000;
  } else if (toast.undo) {
    meta.actionLabel = tRuntime("badges.undo");
    meta.onOpen = () => toast.undo();
    meta.action = "undo";
    meta.actionVariant = "solid";
  }
  currentId = showToast(title, toast.tone === "err" ? "error" : "success", meta);
}

export function dismissBadgeToast() {
  if (currentId) dismissToast(currentId);
  currentId = null;
}

/** Kept for the host mount; the shared stack draws the cards. */
export function BadgeToast() {
  return null;
}
