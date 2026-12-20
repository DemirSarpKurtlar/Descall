/**
 * Story composer audience (close-friends draft A "Instagram gibi", screen 2,
 * docs/design/close-friends/draft-a.*).
 *
 *   <CloseAudienceStep />  desktop: the 1060 x 720 window shown when "Paylaş" is pressed. Left the
 *                          story in a 342 x 608 frame (green 3 px frame + "Yakın arkadaşlar" pill
 *                          while close friends is picked; Aa / sticker / pencil go back to the
 *                          editor), right "Kimler görsün?": Herkes / Yakın arkadaşlar cards,
 *                          "Listeyi düzenle" + "Son seçimin hatırlanır.", Yanıtlara izin ver,
 *                          Süre 24 saat, Vazgeç / Paylaş (brand) or "Yakın arkadaşlarla paylaş" (green).
 *   <CloseShareBar />      phone: the Instagram bar "Hikâyen" (white pill + own photo) /
 *                          "Yakın arkadaşlar" (green pill) / white arrow (opens <CloseAudienceSheet />).
 *   <CloseAudienceSheet /> phone: the same right side as a bottom sheet.
 *
 * Only rendered once GET /api/close-friends answered ready (before the migration the composer
 * keeps its single "Paylaş", exactly as before).
 */
import { useEffect, useRef, useState } from "react";
import { useLocale } from "../../context/LocaleContext";
import Avatar from "../ui/Avatar.jsx";
import OverlayPortal from "../ui/OverlayPortal.jsx";
import useModalFocus from "../../hooks/useModalFocus";
import { resolveDisplayName } from "../../lib/userProfile";
import { STACK_SIZE } from "../../lib/closeFriends/model";
import { cachedCloseFriendsManage, loadCloseFriendsManage, openCloseFriends, useCloseFriends } from "../../lib/closeFriends/store";
import { getStorySettings, saveStorySettings } from "../../api/stories";
import { CfArrow, CfPencil, CfSticker, CfText, CfUsers, StarFill } from "./cfIcons.jsx";
import { ClosePill } from "./CloseFriendBits.jsx";
import "../../styles/close-friends.css";

/** Faces on the close-friends card (the list, first 4) and the replies switch, loaded on open. */
function useAudienceData(open) {
  const cf = useCloseFriends();
  const [faces, setFaces] = useState(() => (cachedCloseFriendsManage()?.list || []).slice(0, STACK_SIZE));
  const [replies, setReplies] = useState(null); // null = not loaded
  useEffect(() => {
    if (!open) return undefined;
    let live = true;
    loadCloseFriendsManage()
      .then((r) => {
        if (live) setFaces((r.list || []).slice(0, STACK_SIZE));
      })
      .catch(() => {});
    getStorySettings()
      .then((r) => {
        if (live && r?.ready !== false) setReplies(r?.replies === "off" ? "off" : "friends");
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [open]);
  // The list changed (window closed with "Bitti"): follow it.
  useEffect(() => {
    const m = cachedCloseFriendsManage();
    if (m) setFaces((m.list || []).filter((p) => cf.ids.includes(String(p.id).toLowerCase())).slice(0, STACK_SIZE));
  }, [cf.ids]);
  const toggleReplies = () => {
    if (replies == null) return;
    const next = replies === "off" ? "friends" : "off";
    setReplies(next);
    saveStorySettings({ replies: next }).catch(() => setReplies(replies));
  };
  return { cf, faces, replies, toggleReplies };
}

function AudienceSide({ audience, setAudience, data, onCancel, onShare, canShare, t, sheet = false }) {
  const { cf, faces, replies, toggleReplies } = data;
  const close = audience === "close";
  const pickClose = () => {
    if (!cf.count) {
      openCloseFriends({ tab: "suggest" });
      return;
    }
    setAudience("close");
  };
  return (
    <div className={`clf-sd${sheet ? " is-sheet" : ""}`}>
      <h2 id="clf-aud-title">{t("clf.aud.title")}</h2>
      <div className="clf-auds" role="radiogroup" aria-labelledby="clf-aud-title">
        <button type="button" role="radio" aria-checked={!close} className={`clf-aud${!close ? " on" : ""}`} onClick={(e) => { e.currentTarget.focus({ preventScroll: true }); setAudience("all"); }} data-testid="clf-aud-all">
          <span className={`clf-radio${!close ? " on" : ""}`} aria-hidden="true" />
          <span className="clf-tile" aria-hidden="true"><CfUsers size={18} /></span>
          <span className="clf-aud-t">
            <b>{t("clf.aud.all")}</b>
            <small>{t("clf.aud.allSub", { n: cf.friendIds.length })}</small>
          </span>
        </button>
        <button type="button" role="radio" aria-checked={close} className={`clf-aud${close ? " on g" : ""}`} onClick={(e) => { e.currentTarget.focus({ preventScroll: true }); pickClose(); }} data-testid="clf-aud-close">
          <span className={`clf-radio${close ? " on g" : ""}`} aria-hidden="true" />
          <span className="clf-gtile" aria-hidden="true"><StarFill size={18} /></span>
          <span className="clf-aud-t">
            <b>{t("clf.aud.close")}</b>
            <small>{cf.count ? t("clf.aud.closeSub", { n: cf.count }) : t("clf.aud.closeEmpty")}</small>
          </span>
          {faces.length ? (
            <span className="clf-stk" aria-hidden="true">
              {faces.map((p) => (
                <Avatar key={p.id} user={p} name={resolveDisplayName(p) || p.username} imageUrl={p.avatarUrl || null} size={28} frame={false} animate="never" />
              ))}
            </span>
          ) : null}
        </button>
      </div>
      <div className="clf-aud-row">
        <button type="button" className="clf-btn sm ghost" onClick={() => openCloseFriends()} data-testid="clf-aud-edit">
          <CfPencil size={14} />
          {t("clf.aud.edit")}
        </button>
        <span className="clf-dim">{t("clf.aud.remember")}</span>
      </div>
      <div className="clf-card">
        <div className="clf-lrow">
          <span className="clf-lrow-t">
            <b>{t("clf.aud.replies")}</b>
            <small>{t("clf.aud.repliesSub")}</small>
          </span>
          <button
            type="button"
            role="switch"
            aria-checked={replies !== "off"}
            aria-label={t("clf.aud.replies")}
            className={`clf-tog${replies !== "off" ? " on" : ""}`}
            onClick={toggleReplies}
            disabled={replies == null}
            data-testid="clf-aud-replies"
          />
        </div>
        <div className="clf-lrow">
          <span className="clf-lrow-t">
            <b>{t("clf.aud.duration")}</b>
            <small>{t("clf.aud.durationSub")}</small>
          </span>
          <span className="clf-chip-n">{t("clf.aud.hours")}</span>
        </div>
      </div>
      <div className="clf-foot">
        <button type="button" className="clf-btn ghost lg" onClick={onCancel} data-testid="clf-aud-cancel">{t("clf.aud.cancel")}</button>
        <i className="clf-grow" />
        <button type="button" className={`clf-btn lg ${close ? "grn" : "pri"}`} onClick={() => onShare(audience)} disabled={!canShare} data-testid="clf-aud-share">
          {close ? <StarFill size={16} /> : null}
          {close ? t("clf.aud.shareClose") : t("clf.aud.shareAll")}
        </button>
      </div>
    </div>
  );
}

export function CloseAudienceStep({ canvas, canvasRef, audience, setAudience, onCancel, onShare, canShare, onTool }) {
  const { t } = useLocale();
  const rootRef = useRef(null);
  const data = useAudienceData(true);
  const close = audience === "close";
  useModalFocus(true, rootRef, { initialFocus: () => rootRef.current, allowTextFocus: false, textFallback: false });
  return (
    <div className="clf-step" data-testid="clf-aud-step">
      <div ref={rootRef} className="clf-cmpw clf-glass" role="dialog" aria-modal="true" aria-labelledby="clf-aud-title" tabIndex={-1}>
        <div className="clf-pv">
          <div ref={canvasRef} className={`clf-frame${close ? " g" : ""}`}>
            {canvas}
            <div className="clf-frame-ov">
              <div className="clf-frame-tp">
                {close ? <ClosePill size={12} /> : null}
                <span className="clf-frame-tools">
                  <button type="button" onClick={() => onTool("text")} aria-label={t("stoe.rail.text")}><CfText size={17} /></button>
                  <button type="button" onClick={() => onTool("stk")} aria-label={t("stoe.rail.stk")}><CfSticker size={17} /></button>
                  <button type="button" onClick={() => onTool("draw")} aria-label={t("stoe.rail.draw")}><CfPencil size={17} /></button>
                </span>
              </div>
            </div>
          </div>
        </div>
        <AudienceSide audience={audience} setAudience={setAudience} data={data} onCancel={onCancel} onShare={onShare} canShare={canShare} t={t} />
      </div>
    </div>
  );
}

export function CloseShareBar({ me, onAll, onCloseFriends, onMore, disabled }) {
  const { t } = useLocale();
  return (
    <div className="clf-pbar" data-testid="clf-pbar">
      <button type="button" className="clf-rb w" onClick={onAll} disabled={disabled} data-testid="clf-pbar-all">
        <Avatar user={me} name={resolveDisplayName(me) || me?.username} imageUrl={me?.avatarUrl || me?.avatar_url || null} size={32} frame={false} animate="never" />
        {t("clf.aud.mine")}
      </button>
      <button type="button" className="clf-rb g" onClick={onCloseFriends} disabled={disabled} data-testid="clf-pbar-close">
        <span className="clf-rb-ic" aria-hidden="true"><StarFill size={18} /></span>
        {t("clf.title")}
      </button>
      <button type="button" className="clf-go" onClick={onMore} disabled={disabled} aria-label={t("clf.aud.next")} data-testid="clf-pbar-more">
        <CfArrow size={22} weight="bold" />
      </button>
    </div>
  );
}

export function CloseAudienceSheet({ audience, setAudience, onCancel, onShare, canShare }) {
  const { t } = useLocale();
  const rootRef = useRef(null);
  const data = useAudienceData(true);
  useModalFocus(true, rootRef, { initialFocus: () => rootRef.current, allowTextFocus: false, textFallback: false });
  return (
    <OverlayPortal>
      <div className="clf-scrim is-phone clf-aud-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget) onCancel(); }}>
        <div ref={rootRef} className="clf-lm clf-glass is-phone clf-aud-sheet" role="dialog" aria-modal="true" aria-labelledby="clf-aud-title" tabIndex={-1} data-testid="clf-aud-sheet">
          <div className="clf-grab" aria-hidden="true" />
          <AudienceSide audience={audience} setAudience={setAudience} data={data} onCancel={onCancel} onShare={onShare} canShare={canShare} t={t} sheet />
        </div>
      </div>
    </OverlayPortal>
  );
}
