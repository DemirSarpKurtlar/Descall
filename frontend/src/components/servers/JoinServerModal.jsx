import { useState } from "react";
import { serverDisplayName } from "../../lib/serverL10n.js";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { Compass, LogIn } from "../ui/Icon.jsx";
import CloseButton from "../ui/CloseButton.jsx";
import KesfetPane from "./KesfetPane.jsx";
import { useT } from "../../context/LocaleContext";
import {
  previewServerInvite,
  joinServerByInvite,
  previewServerVanity,
  joinServerByVanity,
} from "../../api/servers";
import { isVanityServerInvite, vanitySlugFromInviteCode } from "../../lib/inviteLinks";
import { ServerIcon } from "./ServerIcon";
import { cssUrl } from "../../lib/cssUrl";
import useEscapeClose from "../../hooks/useEscapeClose";

/**
 * Join via invite code + browse public servers.
 */
export default function JoinServerModal({ onClose, onJoined }) {
  const t = useT();
  const [code, setCode] = useState("");
  const [preview, setPreview] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState("invite"); // invite | discover
  const [discoverBusy, setDiscoverBusy] = useState(false);
  useEscapeClose(onClose, { enabled: !busy && !discoverBusy });

  const normalizeCode = (raw) => {
    const s = String(raw || "").trim();
    const fromVanity = s.match(/\/s\/([a-z0-9][a-z0-9-]{2,31})/i);
    if (fromVanity) return `vanity:${fromVanity[1].toLowerCase()}`;
    const fromUrl = s.match(/\/servers\/join\/([A-Za-z0-9_-]+)/);
    if (fromUrl) return fromUrl[1];
    const fromInvite = s.match(/\/invite\/s\/([A-Za-z0-9_-]+)/);
    if (fromInvite) return fromInvite[1];
    return s.replace(/^@/, "").split("/").pop();
  };

  const fetchPreview = async (normalized) => {
    if (isVanityServerInvite(normalized)) {
      return previewServerVanity(vanitySlugFromInviteCode(normalized));
    }
    return previewServerInvite(normalized);
  };

  const fetchJoin = async (normalized) => {
    if (isVanityServerInvite(normalized)) {
      return joinServerByVanity(vanitySlugFromInviteCode(normalized));
    }
    return joinServerByInvite(normalized);
  };

  const lookUp = async (e) => {
    e?.preventDefault?.();
    const normalized = normalizeCode(code);
    if (!normalized) {
      setError(t("Invite code is required"));
      return;
    }
    setBusy(true);
    setError("");
    setPreview(null);
    try {
      const data = await fetchPreview(normalized);
      setPreview(data);
      setCode(normalized);
    } catch (err) {
      setError(err?.message || t("Invite invalid or expired."));
    } finally {
      setBusy(false);
    }
  };

  const joinInvite = async () => {
    const normalized = normalizeCode(code);
    if (!normalized) return;
    setBusy(true);
    setError("");
    try {
      const data = await fetchJoin(normalized);
      onJoined?.(data?.server);
      onClose?.();
    } catch (err) {
      setError(err?.message || t("Failed to join server"));
      setBusy(false);
    }
  };

  if (typeof document === "undefined") return null;

  return createPortal(
    <motion.div
      className="server-modal-overlay"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={() => { if (!busy && !discoverBusy) onClose?.(); }}
    >
      <motion.div
        className={`server-modal server-join-modal ksf-modal ${tab === "discover" ? "is-discover" : "is-invite"}`}
        initial={{ scale: 0.94, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.94, opacity: 0 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="ksf-mh">
          <h3>{t("Join Server")}</h3>
          <div className="ksf-seg" role="tablist">
            <button type="button" role="tab" aria-selected={tab === "invite"} className={tab === "invite" ? "on" : ""} onClick={() => setTab("invite")}>
              <LogIn size={14} />
              {t("Invite code")}
            </button>
            <button type="button" role="tab" aria-selected={tab === "discover"} className={tab === "discover" ? "on" : ""} onClick={() => setTab("discover")}>
              <Compass size={14} weight={tab === "discover" ? "fill" : "regular"} />
              {t("Explore")}
            </button>
          </div>
          <CloseButton className="ksf-close" onClick={onClose} disabled={busy || discoverBusy} />
        </div>

        {tab === "invite" ? (
          <div className="ksf-invite">
            <p className="server-modal-lead">
              {t("Enter an invite code to join an existing server.")}
            </p>
            <form onSubmit={lookUp}>
              <label className="server-field">
                <span>{t("Invite Code")}</span>
                <input
                  value={code}
                  onChange={(e) => {
                    setCode(e.target.value);
                    setPreview(null);
                  }}
                  placeholder={t("Enter invite code")}
                  autoFocus
                />
              </label>
              {preview?.server && (
                <div className="server-join-preview-card">
                  {(preview.server.splashUrl || preview.server.bannerUrl) && (
                    <div
                      className="server-join-splash"
                      style={{
                        backgroundImage: cssUrl(preview.server.splashUrl || preview.server.bannerUrl),
                      }}
                    />
                  )}
                  <div className="server-join-preview">
                    <ServerIcon server={preview.server} />
                    <div>
                      <strong>{serverDisplayName(preview.server)}</strong>
                      <span>
                        {t("{count} members", { count: preview.server.memberCount || 1 })}
                        {preview.server.isMember ? ` · ${t("Already a member")}` : ""}
                        {preview.server.communityEnabled ? ` · ${t("Community")}` : ""}
                      </span>
                      {preview.server.rulesText ? (
                        <p className="server-join-rules-excerpt">
                          {String(preview.server.rulesText).slice(0, 160)}
                          {preview.server.rulesText.length > 160 ? "…" : ""}
                        </p>
                      ) : null}
                    </div>
                  </div>
                </div>
              )}
              {error && <p className="server-modal-error">{error}</p>}
              <div className="server-modal-actions">
                <button type="button" className="server-ghost-btn" onClick={onClose} disabled={busy}>
                  {t("Cancel")}
                </button>
                {!preview ? (
                  <button type="submit" className="server-primary-btn" disabled={busy || !code.trim()}>
                    {busy ? t("Please wait...") : t("Join")}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="server-primary-btn"
                    disabled={busy}
                    onClick={joinInvite}
                  >
                    {busy
                      ? t("Please wait...")
                      : preview.server?.isMember
                        ? t("Open server")
                        : t("Join")}
                  </button>
                )}
              </div>
            </form>
          </div>
        ) : (
          <KesfetPane
            onJoined={(server) => {
              onJoined?.(server);
              onClose?.();
            }}
            onUseInvite={() => setTab("invite")}
            onBusyChange={setDiscoverBusy}
          />
        )}
      </motion.div>
    </motion.div>,
    document.body
  );
}
