/**
 * "Kanalı sil" pane of the channel settings window (TempCreatorSettings): the same question as
 * ConfirmDeleteChannelDialog, drawn inside the window so a tab press never closes the window
 * and opens a separate dialog (owner report, Dec 2026). Cancel goes back to the previous tab.
 */
import { useState } from "react";
import { useT } from "../../../context/LocaleContext";
import { channelDisplayName } from "../../../lib/serverL10n.js";
import { Trash2, X } from "../../ui/Icon.jsx";

export default function ChannelDeletePane({ channel, onConfirm, onCancel, onClose }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const isCategory = channel?.type === "category";
  const title = isCategory ? t("Delete category") : t("Delete channel");
  const message = isCategory
    ? t("Delete {name}? Channels inside stay, but leave this category.", { name: channelDisplayName(channel) })
    : t("Delete #{name}? This cannot be undone.", { name: channelDisplayName(channel) });

  const run = async () => {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await onConfirm?.();
    } catch (err) {
      setError(err?.message || t("Something went wrong."));
      setBusy(false);
    }
  };

  return (
    <div className="tvr-pane-del" data-testid="channel-delete-pane">
      <div className="tvr-whead">
        <div className="tvr-grow">
          <h2 className="tvr-wtitle">{title}</h2>
        </div>
        <button type="button" className="tvr-btn is-ghost is-icon is-sm" aria-label={t("Close")} onClick={onClose}><X size={16} /></button>
      </div>
      <div className="tvr-wbody is-single">
        <div className="tvr-col">
          <div className="tvr-del-card" role="group" aria-label={title}>
            <span className="tvr-del-ic" aria-hidden="true"><Trash2 size={20} /></span>
            <p className="tvr-del-msg">{message}</p>
          </div>
          {error ? <p className="tvr-error" role="alert">{error}</p> : null}
        </div>
      </div>
      <div className="tvr-wfoot">
        <span className="tvr-foot-note" />
        <button type="button" className="tvr-btn is-ghost" onClick={onCancel} disabled={busy}>{t("Cancel")}</button>
        <button type="button" className="tvr-btn is-danger" onClick={run} disabled={busy}>{busy ? t("Please wait...") : title}</button>
      </div>
    </div>
  );
}
