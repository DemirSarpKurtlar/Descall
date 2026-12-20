/**
 * Doğrudan ses linki in the running app: the "Kanala geç?" prompt (a voice link opened while
 * the user sits in another voice channel), the room toast "Selin bağlantıyla katıldı" and the
 * "YENİ" mark next to that person's voice row.
 */
import { useEffect, useRef } from "react";
import { Link, Volume2 } from "../../ui/Icon.jsx";
import OverlayPortal from "../../ui/OverlayPortal.jsx";
import useModalFocus from "../../../hooks/useModalFocus";
import { useT, useLocale } from "../../../context/LocaleContext";
import { useToast } from "../../../context/ToastContext";
import { joinedToast } from "../../../lib/voiceLink.js";
import { trGenitive } from "../../../lib/trSuffix.js";
import { voiceLinkNewcomers } from "./voiceLinkRoom.js";
import "../../../styles/voice-link.css";

function SwitchPrompt({ prompt, onGo, onStay }) {
  const t = useT();
  const ref = useRef(null);
  useModalFocus(true, ref, { allowTextFocus: false, initialFocus: ref });
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onStay();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onStay]);
  return (
    <OverlayPortal>
      <div className="vlk-knock-wrap" role="presentation">
        <div ref={ref} tabIndex={-1} className="vlk-knock" role="alertdialog" aria-modal="false" aria-labelledby="vlk-knock-t" data-testid="vlk-switch">
          <div className="vlk-knock-h">
            <span className="vlk-knock-i">
              <Volume2 size={18} aria-hidden="true" />
            </span>
            <div>
              <b id="vlk-knock-t">{t("vlk.switchTitle", { channel: prompt.channel?.name || "" })}</b>
              <small>{t("vlk.switchSub", { other: prompt.other || "" })}</small>
            </div>
          </div>
          <div className="vlk-knock-btns">
            <button type="button" className="vlk-btn is-pri" onClick={onGo}>
              {t("vlk.switchGo")}
            </button>
            <button type="button" className="vlk-btn is-sec" onClick={onStay}>
              {t("vlk.switchStay")}
            </button>
          </div>
        </div>
      </div>
    </OverlayPortal>
  );
}

export default function VoiceLinkHost({ socket, serverVoice, meId, prompt, onSwitch, onStay }) {
  const t = useT();
  const { locale } = useLocale();
  const { toast } = useToast();
  const live = useRef({});
  live.current = { activeChannelId: serverVoice?.activeChannelId || null, meId, t, locale, toast };

  useEffect(() => {
    if (!socket?.on) return undefined;
    const on = (ev) => {
      const L = live.current;
      const row = joinedToast(ev, { activeChannelId: L.activeChannelId, meId: L.meId });
      if (!row) return;
      voiceLinkNewcomers.mark(ev.user.id);
      const inviter = row.inviter;
      L.toast(L.t("vlk.roomJoined", { name: row.name }), "info", {
        icon: Link,
        subtitle: inviter
          ? L.t("vlk.roomJoinedSub", { inviter, inviterGen: L.locale === "tr" ? trGenitive(inviter) : inviter })
          : undefined,
      });
    };
    socket.on("server:voice-link:joined", on);
    return () => socket.off?.("server:voice-link:joined", on);
  }, [socket]);

  return prompt ? <SwitchPrompt prompt={prompt} onGo={onSwitch} onStay={onStay} /> : null;
}
