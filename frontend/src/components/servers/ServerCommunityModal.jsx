import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { useT } from "../../context/LocaleContext";
import { useToast } from "../../context/ToastContext";
import { updateServer } from "../../api/servers";
import { serverHasPermission } from "../../lib/serverPermissions";
import ServerDirectorySettings from "./ServerDirectorySettings";
import useEscapeClose from "../../hooks/useEscapeClose";
import { confirmAction } from "../../lib/glassConfirm.js";
import useModalFocus from "../../hooks/useModalFocus";

const VERIFICATION_LEVELS = [
  { value: "none", label: "None" },
  { value: "low", label: "Low" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
  { value: "highest", label: "Highest" },
];

/**
 * Community / discovery settings: rules screen, splash, verification.
 */
function CommunitySwitch({ label, on, disabled, onChange }) {
  return (
    <div className="server-community-option">
      <span className="server-community-option-label">{label}</span>
      <button
        type="button"
        role="switch"
        aria-checked={Boolean(on)}
        aria-label={label}
        disabled={disabled}
        className={`us-toggle${on ? " active" : ""}`}
        onClick={() => onChange(!on)}
      >
        <span className="us-toggle-knob" />
      </button>
    </div>
  );
}

/** `embedded` (server menu v2): a page of the Server Settings desk (no scrim, no Cancel, Escape and focus belong to the desk). */
export default function ServerCommunityModal({ server, onClose, onServerUpdated, onOpenPublicPage, embedded = false }) {
  const t = useT();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [communityEnabled, setCommunityEnabled] = useState(Boolean(server?.communityEnabled));
  const [rulesText, setRulesText] = useState(server?.rulesText || "");
  const [splashUrl, setSplashUrl] = useState(server?.splashUrl || "");
  const [verificationLevel, setVerificationLevel] = useState(server?.verificationLevel || "none");
  const [isPublic, setIsPublic] = useState(Boolean(server?.isPublic));
  const [vanitySlug, setVanitySlug] = useState(server?.vanitySlug || "");
  // Scrim click and Esc ask before dropping edits (they closed silently; Dec 2026 audit).
  const dirty = Boolean(server) && (
    communityEnabled !== Boolean(server.communityEnabled)
    || rulesText !== (server.rulesText || "")
    || splashUrl !== (server.splashUrl || "")
    || verificationLevel !== (server.verificationLevel || "none")
    || isPublic !== Boolean(server.isPublic)
    || vanitySlug !== (server.vanitySlug || "")
  );
  const requestClose = async () => {
    if (busy) return;
    if (dirty) {
      const ok = await confirmAction({ title: t("pubpage.unsaved"), message: "", confirmLabel: t("pubpage.discard"), cancelLabel: t("pubpage.disable.cancel"), danger: true });
      if (!ok) return;
    }
    onClose?.();
  };
  useEscapeClose(requestClose, { enabled: !embedded && !busy });
  // Focus moves in and Tab stays inside (it walked out into the rail; Dec 2026 audit).
  const dialogRef = useRef(null);
  useModalFocus(!embedded, dialogRef);

  const vanityPreviewUrl = vanitySlug
    ? `https://descall.com/s/${String(vanitySlug).toLowerCase()}`
    : "";

  useEffect(() => {
    setCommunityEnabled(Boolean(server?.communityEnabled));
    setRulesText(server?.rulesText || "");
    setSplashUrl(server?.splashUrl || "");
    setVerificationLevel(server?.verificationLevel || "none");
    setIsPublic(Boolean(server?.isPublic));
    setVanitySlug(server?.vanitySlug || "");
  }, [server?.id, server?.communityEnabled, server?.rulesText, server?.splashUrl, server?.verificationLevel, server?.isPublic, server?.vanitySlug]);

  const canManage = serverHasPermission(server, "MANAGE_GUILD");

  const save = async (e) => {
    e?.preventDefault?.();
    if (!server?.id || !canManage) return;
    setBusy(true);
    try {
      const data = await updateServer(server.id, {
        communityEnabled,
        rulesText: rulesText.trim() || null,
        splashUrl: splashUrl.trim() || null,
        verificationLevel,
        isPublic,
        vanitySlug: vanitySlug.trim() || null,
      });
      onServerUpdated?.(data?.server || {
        ...server,
        communityEnabled,
        rulesText: rulesText.trim() || null,
        splashUrl: splashUrl.trim() || null,
        verificationLevel,
        isPublic,
        vanitySlug: vanitySlug.trim() || null,
      });
      toast(t("Saved"), "success");
      if (!embedded) onClose?.();
    } catch (err) {
      toast(err?.message || t("Something went wrong."), "error");
    } finally {
      setBusy(false);
    }
  };

  if (typeof document === "undefined") return null;

  const card = (
      <motion.div
        ref={dialogRef}
        className={`server-modal server-community-modal${embedded ? " is-embedded" : ""}`}
        role={embedded ? undefined : "dialog"}
        aria-modal={embedded ? undefined : "true"}
        aria-labelledby="server-community-title"
        initial={embedded ? false : { scale: 0.94, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.94, opacity: 0 }}
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id="server-community-title">{t("Community & Discovery")}</h3>
        <p className="server-modal-lead">
          {t("Enable community features, public discovery, and a rules screen for new members.")}
        </p>
        <form onSubmit={save}>
          <div className="server-community-options" data-smv2-anchor="discovery">
            {/* Same switch as Settings (us-toggle), not a square checkbox. */}
            <CommunitySwitch
              label={t("Enable Community")}
              on={communityEnabled}
              disabled={!canManage || busy}
              onChange={setCommunityEnabled}
            />
            <CommunitySwitch
              label={t("List in public discovery")}
              on={isPublic}
              disabled={!canManage || busy}
              onChange={setIsPublic}
            />
          </div>
          <label className="server-field" data-smv2-anchor="verification">
            <span>{t("Verification level")}</span>
            <select
              value={verificationLevel}
              disabled={!canManage || busy}
              onChange={(e) => setVerificationLevel(e.target.value)}
            >
              {VERIFICATION_LEVELS.map((lvl) => (
                <option key={lvl.value} value={lvl.value}>
                  {t(lvl.label)}
                </option>
              ))}
            </select>
          </label>
          <label className="server-field" data-smv2-anchor="vanity">
            <span>{t("Custom invite link")}</span>
            <input
              value={vanitySlug}
              disabled={!canManage || busy}
              onChange={(e) =>
                setVanitySlug(
                  e.target.value
                    .toLowerCase()
                    .replace(/[^a-z0-9-]/g, "")
                    .slice(0, 32)
                )
              }
              placeholder={t("my-server")}
            />
            {vanityPreviewUrl ? (
              <p className="server-modal-sub">{vanityPreviewUrl}</p>
            ) : (
              <p className="server-modal-sub">{t("Custom link: descall.com/s/your-name")}</p>
            )}
          </label>
          <label className="server-field">
            <span>{t("Invite page image")}</span>
            <input
              value={splashUrl}
              disabled={!canManage || busy}
              onChange={(e) => setSplashUrl(e.target.value)}
              placeholder="https://"
            />
          </label>
          <label className="server-field" data-smv2-anchor="rules">
            <span>{t("Server rules")}</span>
            <textarea
              value={rulesText}
              disabled={!canManage || busy}
              onChange={(e) => setRulesText(e.target.value)}
              rows={7}
              maxLength={4000}
              placeholder={t("Members must accept these rules before chatting.")}
            />
          </label>
          <div className="server-modal-actions">
            {embedded ? null : (
            <button type="button" className="server-ghost-btn" onClick={onClose} disabled={busy}>
              {t("Cancel")}
            </button>
            )}
            <button type="submit" className="server-primary-btn" disabled={!canManage || busy}>
              {busy ? t("Please wait...") : t("Save")}
            </button>
          </div>
        </form>
        {/* Public web directory (item 8): its own opt-in and Save, owner / administrator only. */}
        <ServerDirectorySettings server={server} />
        {/* Public server page "Google'da göster" (UI-BRIEF draft A): opens the control desk. */}
        {onOpenPublicPage && (server?.isOwner || serverHasPermission(server, "ADMINISTRATOR")) ? (
          <div className="server-community-option server-public-page-entry">
            <span className="server-community-option-label">
              <b>{t("pubpage.entry.title")}</b>
              <small style={{ display: "block", opacity: 0.7 }}>{t("pubpage.entry.sub")}</small>
            </span>
            <button type="button" className="server-primary-btn" onClick={onOpenPublicPage} data-testid="open-public-page">
              {t("pubpage.entry.open")}
            </button>
          </div>
        ) : null}
      </motion.div>
  );

  if (embedded) return card;

  return createPortal(
    <motion.div
      className="server-modal-overlay"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={requestClose}
    >
      {card}
    </motion.div>,
    document.body
  );
}
