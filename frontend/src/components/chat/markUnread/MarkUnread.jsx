/**
 * "Okunmadı olarak işaretle" (owner pick draft A "Çizgi taşınır", docs/design/mark-unread/).
 * Small pieces shared by the message list: the context a bubble reads to offer the action,
 * the top pill shown while the open chat is marked ("4 yeni mesaj · 20:41’den beri ·
 * Okundu işaretle") and the "Alt + tık" hint of the desktop menus. Rules in lib/unreadMarks.js,
 * store in lib/unreadMarksStore.js, styles in styles/mark-unread.css (`mku-`).
 */
import { createContext, useContext } from "react";
import { ArrowUp, Checks, EnvelopeSimple } from "../../ui/Icon.jsx";
import { useLocale } from "../../../context/LocaleContext";
import { formatTime } from "../../../i18n/format.js";
import { trLocativeTime } from "../../../lib/trSuffix.js";
import { isMarkableId } from "../../../lib/unreadMarks.js";

/** { mark(message) } from MessageList; null where marking is not offered. */
export const MarkUnreadContext = createContext(null);

export function useMarkUnread(message) {
  const ctx = useContext(MarkUnreadContext);
  if (!ctx?.mark || !message || message.failed || message.pending || !isMarkableId(message.id)) return null;
  return () => ctx.mark(message);
}

/** "since 20:41" in the UI language; Turkish gets its ablative ("20:41’den beri"). */
export function sinceLabel(t, locale, at) {
  if (!at) return "";
  const ms = Date.parse(at);
  if (!Number.isFinite(ms)) return "";
  const time = formatTime(ms, locale);
  const abl = `${trLocativeTime(time)}n`.replace(/'/g, "\u2019");
  return t("mku.pillSince", { time, timeAbl: abl });
}

/** Top pill while the open chat is marked: jump to the line, or mark it read. */
export function MarkUnreadPill({ count, since, onJump, onRead, t }) {
  const { locale } = useLocale();
  const sub = sinceLabel(t, locale, since);
  return (
    <div className="mku-pill" role="status" data-testid="mku-pill">
      <button type="button" className="mku-pill-jump" onClick={onJump}>
        <ArrowUp size={15} aria-hidden="true" />
        <span className="mku-pill-count">{t("mku.pillCount", { n: count })}</span>
        {sub ? <small className="mku-pill-since">{sub}</small> : null}
      </button>
      <button type="button" className="mku-pill-read" data-testid="mku-pill-read" onClick={onRead}>
        <Checks size={15} aria-hidden="true" />
        {t("mku.pillRead")}
      </button>
    </div>
  );
}

/** Right side of the desktop menu row: "Alt + tık". */
export function MarkUnreadHint({ t }) {
  return (
    <span className="mku-hint" aria-hidden="true">
      <kbd className="mku-kbd">{t("mku.alt")}</kbd>
      {t("mku.click")}
    </span>
  );
}

export function MarkUnreadIcon({ size = 16 }) {
  return <EnvelopeSimple size={size} aria-hidden="true" />;
}
