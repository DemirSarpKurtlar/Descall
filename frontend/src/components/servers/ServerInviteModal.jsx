import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { motion } from "framer-motion";
import { Link2, Copy, Check, Trash2, RefreshCw, Globe } from "../ui/Icon.jsx";
import { useT } from "../../context/LocaleContext";
import { serverDisplayName } from "../../lib/serverL10n.js";
import { formatDate } from "../../i18n/format.js";
import { getLocale } from "../../i18n/runtime.js";
import { toPublicShareUrl } from "../../lib/referral";
import { useToast } from "../../context/ToastContext";
import { copyText } from "../../lib/copyText";
import {
  createServerInvite,
  listServerInvites,
  revokeServerInvite,
  updateServer,
} from "../../api/servers";
import { BlockListSkeleton } from "../ui/Skeleton";
import { S3Toggle } from "../settings/SettingsV3";
import useEscapeClose from "../../hooks/useEscapeClose";
import { confirmAction } from "../../lib/glassConfirm";

const AGE_OPTIONS = [
  { value: 60 * 60, labelKey: "1 hour" },
  { value: 60 * 60 * 24, labelKey: "1 day" },
  { value: 60 * 60 * 24 * 7, labelKey: "7 days" },
  { value: 0, labelKey: "Never" },
];

/**
 * Create / copy / revoke invites + optional public listing toggle (owner).
 */
/** `embedded` (server menu v2): the Davetler page of the Server Settings desk (no scrim, no close). */
export default function ServerInviteModal({ server, onClose, onServerUpdated, embedded = false }) {
  const t = useT();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const [invites, setInvites] = useState([]);
  const [loading, setLoading] = useState(true);
  const [maxAgeSeconds, setMaxAgeSeconds] = useState(60 * 60 * 24 * 7);
  const [maxUses, setMaxUses] = useState("");
  const [temporary, setTemporary] = useState(false);
  const [latestUrl, setLatestUrl] = useState("");
  const [copied, setCopied] = useState(false);
  const [isPublic, setIsPublic] = useState(Boolean(server?.isPublic));
  useEscapeClose(onClose, { enabled: !embedded });

  const canInvite = Boolean(
    server?.isOwner ||
      server?.myPermissions?.flags?.CREATE_INSTANT_INVITE ||
      server?.myPermissions?.flags?.ADMINISTRATOR
  );

  // A refresh keeps the list on screen (the skeleton only for the first load).
  const load = async ({ silent = false } = {}) => {
    if (!server?.id || !canInvite) {
      setLoading(false);
      return;
    }
    if (!silent) setLoading(true);
    try {
      const data = await listServerInvites(server.id);
      setInvites(data?.invites || []);
    } catch (err) {
      toast(err?.message || t("Something went wrong."), "error");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setIsPublic(Boolean(server?.isPublic));
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [server?.id]);

  const createInvite = async () => {
    if (!server?.id) return;
    setBusy(true);
    try {
      const data = await createServerInvite(server.id, {
        maxAgeSeconds: Number(maxAgeSeconds) || 0,
        maxUses: maxUses === "" ? null : Number(maxUses),
        temporary,
      });
      const invite = data?.invite;
      if (invite?.url) {
        setLatestUrl(toPublicShareUrl(invite.url));
        setInvites((prev) => [invite, ...prev.filter((i) => i.code !== invite.code)]);
        if (await copyText(toPublicShareUrl(invite.url))) {
          setCopied("latest");
          setTimeout(() => setCopied(false), 1600);
          toast(t("Invite copied"), "success");
        } else {
          toast(t("Invite created"), "success");
        }
      }
    } catch (err) {
      toast(err?.message || t("Something went wrong."), "error");
    } finally {
      setBusy(false);
    }
  };

  // `copied` names what was copied: a list row no longer flips the link box's button.
  const copy = async (text, key = "latest") => {
    if (await copyText(text)) {
      setCopied(key);
      setTimeout(() => setCopied((c) => (c === key ? false : c)), 1600);
      toast(t("Copied"), "success");
    } else {
      toast(t("Could not copy to clipboard"), "error");
    }
  };

  const revoke = async (code) => {
    if (!server?.id || busy) return;
    const ok = await confirmAction({ title: t("Revoke link"), message: code, confirmLabel: t("Revoke"), cancelLabel: t("Cancel"), danger: true });
    if (!ok) return;
    setBusy(true);
    try {
      await revokeServerInvite(server.id, code);
      setInvites((prev) => prev.filter((i) => i.code !== code));
      if (latestUrl.includes(code)) setLatestUrl("");
      toast(t("Invite revoked"), "success");
    } catch (err) {
      toast(err?.message || t("Something went wrong."), "error");
    } finally {
      setBusy(false);
    }
  };

  // Same rule as PATCH /servers/:id: owner or ADMINISTRATOR (the toggle was owner-only).
  const canTogglePublic = Boolean(server?.isOwner || server?.myPermissions?.flags?.ADMINISTRATOR);
  const togglePublic = async () => {
    if (!canTogglePublic || !server?.id || busy) return;
    const next = !isPublic;
    // Listing the server for everyone is asked first; making it private again is not.
    if (next) {
      const ok = await confirmAction({ title: t("List in public discovery"), message: serverDisplayName(server) || "", confirmLabel: t("Confirm"), cancelLabel: t("Cancel") });
      if (!ok) return;
    }
    setBusy(true);
    try {
      const data = await updateServer(server.id, { isPublic: next });
      setIsPublic(next);
      onServerUpdated?.(data?.server || { ...server, isPublic: next });
      toast(next ? t("Server is now public") : t("Server is now private"), "success");
    } catch (err) {
      toast(err?.message || t("Something went wrong."), "error");
    } finally {
      setBusy(false);
    }
  };

  if (typeof document === "undefined") return null;

  const card = (
      <motion.div
        className={`server-modal server-invite-modal${embedded ? " is-embedded" : ""}`}
        initial={embedded ? false : { scale: 0.94, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        exit={{ scale: 0.94, opacity: 0 }}
        onClick={(e) => e.stopPropagation()}
      >
        <h3>{t("Invite people")}</h3>
        <p className="server-modal-lead">
          {t("Share a link so friends can join {name}.", { name: serverDisplayName(server) || t("this server") })}
        </p>

        {canInvite ? (
          <>
            <div className="server-invite-row">
              <label className="server-field">
                <span>{t("Expire after")}</span>
                <select
                  value={maxAgeSeconds}
                  onChange={(e) => setMaxAgeSeconds(Number(e.target.value))}
                >
                  {AGE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {t(opt.labelKey)}
                    </option>
                  ))}
                </select>
              </label>
              <label className="server-field">
                <span>{t("Max uses")}</span>
                <input
                  type="number"
                  min={0}
                  step={1}
                  inputMode="numeric"
                  placeholder={t("Unlimited")}
                  value={maxUses}
                  onChange={(e) => setMaxUses(String(e.target.value).replace(/[^0-9]/g, "").slice(0, 6))}
                />
              </label>
            </div>

            <div className="server-toggle-row">
              <span>{t("Temporary membership")}</span>
              <S3Toggle
                checked={temporary}
                disabled={busy}
                onChange={(next) => setTemporary(next)}
                label={t("Temporary membership")}
              />
            </div>

            <button
              type="button"
              className="server-primary-btn server-invite-create"
              disabled={busy}
              onClick={createInvite}
            >
              <Link2 size={16} />
              {busy ? t("Please wait...") : t("Generate invite")}
            </button>

            {latestUrl && (
              <div className="server-invite-link-box">
                <input readOnly value={latestUrl} onFocus={(e) => e.target.select()} />
                <button type="button" className="server-ghost-btn" onClick={() => copy(latestUrl)}>
                  {copied === "latest" ? <Check size={16} /> : <Copy size={16} />}
                  {copied === "latest" ? t("Copied") : t("Copy")}
                </button>
              </div>
            )}

            <div className="server-invite-list-head">
              <span>{t("Active invites")}</span>
              <button type="button" className="icon-btn" onClick={() => load({ silent: true })} title={t("Refresh")} aria-label={t("Refresh")}>
                <RefreshCw size={14} />
              </button>
            </div>
            <div className="server-invite-list">
              {loading ? (
                <BlockListSkeleton count={4} label={t("Loading…")} />
              ) : invites.length === 0 ? (
                <p className="server-empty-hint">{t("No active invites")}</p>
              ) : (
                invites.map((inv) => (
                  <div key={inv.code} className="server-invite-item">
                    <div className="server-invite-item-meta">
                      <code>{inv.code}</code>
                      <span>
                        {inv.uses || 0}
                        {inv.maxUses != null ? ` / ${inv.maxUses}` : ""} {t("counts.uses", { n: inv.maxUses ?? inv.uses ?? 0 })}
                        {inv.expiresAt
                          ? ` · ${t("expires {date}", { date: formatDate(inv.expiresAt, getLocale(), { dateStyle: "medium", timeStyle: "short" }) })}`
                          : ` · ${t("Never expires")}`}
                      </span>
                    </div>
                    <div className="server-invite-item-actions">
                      <button type="button" className="icon-btn" onClick={() => copy(toPublicShareUrl(inv.url) || inv.code, inv.code)} aria-label={t("Copy")}>
                        {copied === inv.code ? <Check size={14} /> : <Copy size={14} />}
                      </button>
                      <button type="button" className="icon-btn danger" onClick={() => revoke(inv.code)} disabled={busy} aria-label={t("Revoke")}>
                        <Trash2 size={14} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </>
        ) : (
          <p className="server-empty-hint">{t("You don't have permission to create invites.")}</p>
        )}

        {canTogglePublic && (
          <div className="server-public-toggle server-toggle-row is-card">
            <Globe size={16} aria-hidden="true" />
            <span>{t("List in public discovery")}</span>
            <S3Toggle checked={isPublic} disabled={busy} onChange={() => togglePublic()} label={t("List in public discovery")} />
          </div>
        )}

        {embedded ? null : (
        <div className="server-modal-actions">
          <button type="button" className="server-ghost-btn" onClick={onClose}>
            {t("Close")}
          </button>
        </div>
        )}
      </motion.div>
  );

  if (embedded) return card;

  return createPortal(
    <motion.div
      className="server-modal-overlay"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      onClick={onClose}
    >
      {card}
    </motion.div>,
    document.body
  );
}
