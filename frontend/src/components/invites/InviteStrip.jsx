/**
 * Davet şeridi (owner pick draft B, Dec 2026, docs/design/invite-moments/): a thin glass strip
 * that asks for an invite at the two moments people need one (lib/inviteStrip.js):
 *  - moment "voice_alone": alone in a server voice room for 20 s -> personal invite link
 *    (descall.com/r/<you>, Davet Merkezi's link, the one that pays the invite reward);
 *  - moment "new_server": a server with fewer than 3 members you can invite to -> a server
 *    invite link (reuses a listed one, else creates a 7-day one on the first press).
 * X hides it until the next local day. Never covers the voice dock or the composer.
 * Desktop chat: ChatPanel renders it as a row of the panel under the floating header, never
 * inside the scrolling list (owner report Dec 2026: an empty channel scrolled it under the
 * header pills). The strip is its own size container (invites.css): narrow strips drop the
 * link chip, then the subline and the WhatsApp label, then put the buttons on a second row.
 * Analytics: onboarding_invite_strip_shown once per mount, onboarding_invite_shared with
 * slot voice_alone / new_server and channel copy / wa / qr / other.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Copy, Check, MessageCircle, QrCode, Share2, UserPlus, X } from "../ui/Icon.jsx";
import { useT } from "../../context/LocaleContext";
import { useToast } from "../../context/ToastContext";
import { useMobile } from "../../hooks/useMobile.js";
import { copyText } from "../../lib/copyText";
import { inviteShortUrl, whatsappShareUrl } from "../../lib/inviteShare.js";
import { toPublicShareUrl } from "../../lib/referral.js";
import { STRIP_INVITE_MAX_AGE_S, displayLink, rememberDismiss, usableInvite } from "../../lib/inviteStrip.js";
import { createServerInvite, listServerInvites } from "../../api/servers";
import { sendOnboardingEvent } from "../../api/onboarding.js";
import { openInviteCenter } from "./InviteCenterHost.jsx";
import { serverDisplayName } from "../../lib/serverL10n.js";
import "../../styles/invites.css";

function store() {
  try {
    return typeof localStorage !== "undefined" ? localStorage : null;
  } catch {
    return null;
  }
}

function openUrl(url) {
  try {
    window.open(url, "_blank", "noopener,noreferrer");
  } catch {
    /* the shell may block it */
  }
}

export default function InviteStrip({ moment, me, server = null, onDismiss }) {
  const t = useT();
  const { toast } = useToast();
  const { isMobile } = useMobile();
  const voice = moment === "voice_alone";
  const [serverUrl, setServerUrl] = useState("");
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const shownRef = useRef(false);

  useEffect(() => {
    if (shownRef.current) return;
    shownRef.current = true;
    void sendOnboardingEvent("onboarding_invite_strip_shown", { slot: moment });
  }, [moment]);

  // New server: show a link that already exists; creating one waits for a press.
  useEffect(() => {
    if (voice || !server?.id) return undefined;
    let live = true;
    listServerInvites(server.id)
      .then((d) => {
        const inv = usableInvite(d?.invites);
        if (live && inv) setServerUrl(toPublicShareUrl(inv.url));
      })
      .catch(() => null);
    return () => {
      live = false;
    };
  }, [voice, server?.id]);

  const linkFor = useCallback(
    async (channel) => {
      if (voice) return inviteShortUrl(me?.username, channel === "copy" ? "link" : channel);
      if (serverUrl) return serverUrl;
      if (!server?.id) return "";
      setBusy(true);
      try {
        const d = await createServerInvite(server.id, { maxAgeSeconds: STRIP_INVITE_MAX_AGE_S, maxUses: null, temporary: false });
        const url = d?.invite?.url ? toPublicShareUrl(d.invite.url) : "";
        if (url) setServerUrl(url);
        return url;
      } catch {
        toast(t("istrip.makeFailed"), "error");
        return "";
      } finally {
        setBusy(false);
      }
    },
    [voice, me?.username, serverUrl, server?.id, toast, t]
  );

  const shareText = voice ? t("dvt.share.message") : t("istrip.serverMessage", { server: serverDisplayName(server) || "Descall" });

  const share = async (channel) => {
    if (busy) return;
    if (channel === "qr" && voice) {
      openInviteCenter();
      void sendOnboardingEvent("onboarding_invite_shared", { slot: moment, channel: "qr" });
      return;
    }
    const url = await linkFor(channel);
    if (!url) return;
    void sendOnboardingEvent("onboarding_invite_shared", { slot: moment, channel });
    if (channel === "wa") {
      openUrl(whatsappShareUrl(shareText, url));
      return;
    }
    if (channel === "other" && typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({ title: t("dvt.share.title"), text: shareText, url });
        return;
      } catch (err) {
        if (err?.name === "AbortError") return;
      }
    }
    if (await copyText(channel === "copy" ? url : `${shareText} ${url}`)) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
      toast(t("istrip.copied"), "success");
    } else toast(t("istrip.copyFailed"), "error");
  };

  const dismiss = () => {
    rememberDismiss(store(), moment, { scope: voice ? "" : String(server?.id || "") });
    onDismiss?.();
  };

  const title = voice ? t("istrip.voiceTitle") : t("istrip.serverTitle");
  const sub = voice ? t("istrip.voiceSub") : t("istrip.serverSub");
  const shown = voice ? displayLink(inviteShortUrl(me?.username)) : serverUrl ? displayLink(serverUrl) : t("istrip.makeHint");

  return (
    <section className={`istrip dvt-gl${isMobile ? " is-phone" : ""}`} role="region" aria-label={title} data-moment={moment}>
      <div className="istrip-row">
      <span className="istrip-ic" aria-hidden="true">
        <UserPlus size={18} />
      </span>
      <div className="istrip-text">
        <p className="istrip-title">{title}</p>
        <p className="istrip-sub">{sub}</p>
      </div>
      {isMobile ? null : (
        <span className="istrip-link" title={shown}>
          {shown}
        </span>
      )}
      <div className="istrip-acts">
        {isMobile ? (
          <button type="button" className="dvt-btn p" onClick={() => void share("other")} disabled={busy}>
            <Share2 size={15} aria-hidden="true" />
            {t("istrip.invite")}
          </button>
        ) : (
          <button type="button" className="dvt-btn p" onClick={() => void share("copy")} disabled={busy}>
            {copied ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
            {copied ? t("istrip.copiedShort") : t("istrip.copy")}
          </button>
        )}
        <button type="button" className="dvt-btn istrip-wa" onClick={() => void share("wa")} disabled={busy} aria-label={t("istrip.whatsapp")} title={t("istrip.whatsapp")}>
          <MessageCircle size={15} aria-hidden="true" />
          {isMobile ? null : <span className="istrip-btn-label">{t("istrip.whatsapp")}</span>}
        </button>
        {voice ? (
          <button type="button" className="dvt-btn" onClick={() => void share("qr")} aria-label={t("istrip.qr")} title={t("istrip.qr")}>
            <QrCode size={15} aria-hidden="true" />
          </button>
        ) : isMobile ? null : (
          <button type="button" className="dvt-btn" onClick={() => void share("other")} disabled={busy} aria-label={t("istrip.more")} title={t("istrip.more")}>
            <Share2 size={15} aria-hidden="true" />
          </button>
        )}
      </div>
      <button type="button" className="istrip-x" onClick={dismiss} aria-label={t("istrip.close")} title={t("istrip.close")}>
        <X size={16} />
      </button>
      </div>
    </section>
  );
}
