/**
 * The 09:00 anniversary notice inside the app (draft A screen 1, top right): socket
 * `friend:anniversary` (lib/friendAnniversary/notify.js on the server) -> one glass card per friend,
 * "Sohbeti aç" opens the DM, "Sonra" closes it. A push covers the app being closed.
 * No message text is ever shown here.
 */
import { useCallback, useEffect, useMemo } from "react";
import { useLocale } from "../../context/LocaleContext";
import OverlayPortal from "../ui/OverlayPortal.jsx";
import { formatTime } from "../../i18n/format";
import { directPath } from "../../lib/appRoutes";
import { dismissAnniversaryNotice, useAnniversaries } from "../../lib/friendAnniversaryStore";
import { resolveDisplayName } from "../../lib/userProfile";
import { FanPair } from "./AnniversaryParts.jsx";

/** The Descall tile of the draft's notice header (public/brand/descall-mark.svg geometry). */
function MarkTile({ size = 14 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 1024 1024" aria-hidden="true" focusable="false">
      <rect width="1024" height="1024" rx="230" fill="#393C4D" />
      <path transform="translate(87.07 87.07) scale(8.5)" fill="#587AF5" d="M67.58 62.5A27.25 27.25 0 1 1 37.5 32.42A5.75 5.75 0 0 1 38.76 43.85A15.75 15.75 0 1 0 56.15 61.24A5.75 5.75 0 0 1 67.58 62.5ZM32.42 37.5A27.25 27.25 0 1 1 62.5 67.58A5.75 5.75 0 0 1 61.24 56.15A15.75 15.75 0 1 0 43.85 38.76A5.75 5.75 0 0 1 32.42 37.5ZM44.25 50a5.75 5.75 0 1 0 11.5 0a5.75 5.75 0 1 0 -11.5 0Z" />
    </svg>
  );
}

export function noticeCopy({ t, notice, peerName }) {
  if (!notice) return null;
  return {
    title: t("fan.noticeTitle", { name: peerName, n: notice.n }),
    body: t("fan.noticeBody", { n: notice.n }),
  };
}

export default function AnniversaryNoticeHost({ friends = [], me, onNavigate }) {
  const { t, locale } = useLocale();
  const snap = useAnniversaries();
  const notice = snap.notices.find((n) => n.kind === "year") || null;
  const peer = useMemo(() => (notice ? (friends || []).find((f) => f && String(f.id) === String(notice.peerId)) || null : null), [friends, notice]);
  const close = useCallback(() => {
    if (notice) dismissAnniversaryNotice(notice.id);
  }, [notice]);
  const open = useCallback(() => {
    if (!notice) return;
    dismissAnniversaryNotice(notice.id);
    if (peer?.username) onNavigate?.(directPath(peer));
  }, [notice, peer, onNavigate]);
  useEffect(() => {
    if (!notice) return undefined;
    const onKey = (e) => { if (e.key === "Escape") close(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [notice, close]);
  // A friend that is no longer in the list (unfriended since the morning) gets no card.
  useEffect(() => {
    if (notice && friends?.length && !peer) dismissAnniversaryNotice(notice.id);
  }, [notice, peer, friends]);
  if (!notice || !peer) return null;
  const copy = noticeCopy({ t, notice, peerName: resolveDisplayName(peer) || peer.username || "" });
  const at = formatTime(notice.at || Date.now(), locale, { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Istanbul" });
  return (
    <OverlayPortal>
      <div className="fan fan-ntf" role="status" aria-live="polite" data-testid="fan-notice">
        <div className="fan-ntf-hd">
          <MarkTile size={14} />
          <span>{`DESCALL · ${at}`}</span>
        </div>
        <div className="fan-ntf-bd">
          <FanPair me={me} peer={peer} size={34} />
          <div>
            <b>{copy.title}</b>
            <small>{copy.body}</small>
          </div>
        </div>
        <div className="fan-ntf-ac">
          <button type="button" className="fan-btn is-gold is-sm" onClick={open}>{t("fan.openChat")}</button>
          <button type="button" className="fan-btn is-sm" onClick={close}>{t("fan.later")}</button>
        </div>
      </div>
    </OverlayPortal>
  );
}
