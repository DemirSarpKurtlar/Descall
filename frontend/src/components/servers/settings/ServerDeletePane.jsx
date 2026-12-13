/**
 * Server Settings desk page "Sunucuyu sil" (owner rule, Dec 2026: every settings page opens
 * inside Server Settings, never as an extra window). Same check as the old confirm dialog
 * in ServersSidebar: the server name typed (Turkish-insensitive, lib/confirmFold.js) and the
 * account password when the account has one.
 */
import { useEffect, useRef, useState } from "react";
import { Trash2 } from "../../ui/Icon.jsx";
import { useT } from "../../../context/LocaleContext";
import { getOwnershipTransferInfo } from "../../../api/servers";
import { confirmMatches } from "../../../lib/confirmFold";

export default function ServerDeletePane({ server, onDelete, onCancel }) {
  const t = useT();
  const [value, setValue] = useState("");
  const [password, setPassword] = useState("");
  const [passwordRequired, setPasswordRequired] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const passwordRef = useRef(null);
  const serverName = server?.name || "";
  const match = confirmMatches(value, serverName);

  useEffect(() => {
    if (!server?.id) return undefined;
    let alive = true;
    getOwnershipTransferInfo(server.id)
      .then((r) => alive && setPasswordRequired(r?.passwordRequired !== false))
      .catch(() => {});
    return () => { alive = false; };
  }, [server?.id]);

  const canSubmit = match && (!passwordRequired || Boolean(password)) && !busy;
  const run = async (e) => {
    e?.preventDefault?.();
    if (!canSubmit) return;
    setBusy(true);
    setError("");
    try {
      await onDelete?.(value.trim(), passwordRequired ? password : undefined);
    } catch (err) {
      setError(err?.message || t("Something went wrong."));
      setBusy(false);
      if (passwordRequired) window.setTimeout(() => { passwordRef.current?.focus(); passwordRef.current?.select?.(); }, 0);
    }
  };

  return (
    <form className="smv2-delete" onSubmit={run} data-testid="smv2-delete-pane">
      <div className="smv2-delete-warn">
        <span className="smv2-delete-ic" aria-hidden="true"><Trash2 size={18} /></span>
        <p>{t("This will permanently delete {name} for everyone. Type the server name to confirm.", { name: serverName })}</p>
      </div>
      <label className="smv2-delete-field">
        <span>{t("Server name")}</span>
        <input value={value} onChange={(e) => setValue(e.target.value)} placeholder={serverName} title={serverName} autoComplete="off" spellCheck={false} />
      </label>
      {passwordRequired ? (
        <label className="smv2-delete-field">
          <span>{t("o3.password")}</span>
          <input ref={passwordRef} type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" aria-invalid={error ? true : undefined} />
        </label>
      ) : null}
      {error ? <p className="smv2-delete-error" role="alert">{error}</p> : null}
      <div className="smv2-delete-actions">
        <button type="button" className="smv2-delete-btn is-ghost" onClick={onCancel} disabled={busy}>{t("Never mind")}</button>
        <button type="submit" className="smv2-delete-btn is-danger" disabled={!canSubmit} data-testid="smv2-delete-confirm">
          {busy ? t("Please wait...") : t("Delete server")}
        </button>
      </div>
    </form>
  );
}
