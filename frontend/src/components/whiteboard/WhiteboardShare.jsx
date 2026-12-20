/**
 * Ortak beyaz tahta: "Tahtayı sohbete gönder" (desktop dialog), "Tahtayı paylaş" (phone
 * sheet), the close confirmation for the last person on the board and the phone "..."
 * sheet. Everything renders through OverlayPortal; scrims are in styles/overlay.css,
 * cards in styles/frost.css.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useT } from "../../context/LocaleContext";
import OverlayPortal from "../ui/OverlayPortal.jsx";
import useModalFocus from "../../hooks/useModalFocus";
import { AtSign, ChevronDown, Download, Hash, Redo2, Send, Share2, Trash2, Users, X } from "../ui/Icon.jsx";
import { boardPreviewUrl, exportBoardPng } from "../../lib/whiteboard/render.js";
import { boardFileName, sendBoardToChat } from "../../lib/whiteboard/share.js";
import { saveImageFile } from "../../lib/saveImageFile.js";
import { shareFiles } from "../../lib/storyShareOut.js";
import { showToast } from "../../lib/toastBus.js";

function usePreview(open, items, paper) {
  return useMemo(() => {
    if (!open || typeof document === "undefined") return "";
    try {
      return boardPreviewUrl(items, { paper, width: 720 });
    } catch {
      return "";
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, paper]);
}

function useEscape(open, onClose) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onClose?.();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open, onClose]);
}

function TargetIcon({ kind, size = 15 }) {
  if (kind === "dm") return <AtSign size={size} />;
  if (kind === "group") return <Users size={size} />;
  return <Hash size={size} />;
}

/** Export + upload + send with the shared toasts. Resolves true when sent. */
export async function sendWithToasts({ items, paper, target, socket, t }) {
  if (!target) {
    showToast(t("wb.noTarget"), "error");
    return false;
  }
  try {
    await sendBoardToChat({ items, paper, target, socket });
    showToast(t("wb.sent"), "success", { subtitle: `${target.prefix || ""}${target.label}` });
    return true;
  } catch (err) {
    showToast(err?.code === "BLOCKED" ? t("wb.blocked") : t("wb.sendFailed"), "error");
    return false;
  }
}

export async function saveBoardPng({ items, paper, t }) {
  try {
    const blob = await exportBoardPng(items, { paper });
    const res = await saveImageFile(blob, boardFileName(), { title: t("wb.title") });
    if (res === "downloaded" || res === "shared") showToast(t("wb.saved"), "success");
    return true;
  } catch {
    showToast(t("wb.saveFailed"), "error");
    return false;
  }
}

export async function shareBoardPng({ items, paper, t }) {
  try {
    const blob = await exportBoardPng(items, { paper });
    const res = await shareFiles([{ blob, name: boardFileName() }], { title: t("wb.title") });
    if (res === "unsupported") return saveBoardPng({ items, paper, t });
    return res === "shared";
  } catch {
    showToast(t("wb.saveFailed"), "error");
    return false;
  }
}

/** Desktop: "Tahtayı sohbete gönder" (draft: preview, Nereye, Vazgeç / Gönder). */
export function WhiteboardSendDialog({ open, onClose, items, paper = false, targets = [], socket, onSent, closing = false }) {
  const t = useT();
  const ref = useRef(null);
  const [pick, setPick] = useState("");
  const [busy, setBusy] = useState(false);
  const preview = usePreview(open, items, paper);
  useModalFocus(open, ref, { allowTextFocus: false });
  useEscape(open && !busy, onClose);
  useEffect(() => {
    if (open) setPick(targets[0] ? `${targets[0].kind}:${targets[0].id}` : "");
  }, [open, targets]);
  if (!open) return null;
  const target = targets.find((x) => `${x.kind}:${x.id}` === pick) || targets[0] || null;
  const send = async () => {
    if (busy) return;
    setBusy(true);
    const ok = await sendWithToasts({ items, paper, target, socket, t });
    setBusy(false);
    if (ok) onSent?.();
  };
  return (
    <OverlayPortal>
      <div className="wb-scrim" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose?.(); }}>
        <div ref={ref} className="wb-dialog" role="dialog" aria-modal="true" aria-labelledby="wb-send-title" data-testid="wb-send-dialog">
          <div className="wb-dialog-head">
            <h2 id="wb-send-title">{closing ? t("wb.closeTitle") : t("wb.sendTitle")}</h2>
            <button type="button" className="wb-dialog-x" onClick={onClose} aria-label={t("wb.cancel")} disabled={busy}>
              <X size={16} />
            </button>
          </div>
          {closing ? <p className="wb-dialog-body">{t("wb.closeBody")}</p> : null}
          <div className={`wb-preview${paper ? " is-paper" : ""}`}>{preview ? <img src={preview} alt="" /> : null}</div>
          <label className="wb-label" htmlFor="wb-send-where">{t("wb.where")}</label>
          <div className="wb-field">
            <TargetIcon kind={target?.kind} />
            <span className="wb-field-text">{target ? target.label : t("wb.noTarget")}</span>
            <ChevronDown size={15} />
            <select
              id="wb-send-where"
              value={pick}
              onChange={(e) => setPick(e.target.value)}
              disabled={busy || targets.length < 2}
              data-testid="wb-send-where"
            >
              {targets.map((x) => (
                <option key={`${x.kind}:${x.id}`} value={`${x.kind}:${x.id}`}>
                  {`${x.prefix || ""}${x.label}`}
                </option>
              ))}
            </select>
          </div>
          <div className="wb-dialog-foot">
            {closing ? (
              <button type="button" className="wb-btn is-sec is-danger" onClick={() => onSent?.({ withoutSending: true })} disabled={busy} data-testid="wb-close-without">
                {t("wb.closeWithout")}
              </button>
            ) : null}
            <span className="wb-spacer" />
            <button type="button" className="wb-btn is-sec" onClick={onClose} disabled={busy}>
              {t("wb.cancel")}
            </button>
            <button type="button" className="wb-btn is-pri" onClick={send} disabled={busy || !target} aria-busy={busy || undefined} data-testid="wb-send-go">
              <Send size={15} />
              {busy ? t("wb.sending") : closing ? t("wb.closeSend") : t("wb.sendBtn")}
            </button>
          </div>
        </div>
      </div>
    </OverlayPortal>
  );
}

/**
 * Phone: "Tahtayı paylaş" (Sohbete gönder / Fotoğraflara kaydet / Diğer) or the "..."
 * sheet (Yinele / Temizle / Tahtayı kapat). `rows` = [{ id, icon, label, aside, danger, onClick }].
 */
export function WhiteboardSheet({ open, onClose, title, preview = false, items, paper = false, rows = [], body = "" }) {
  const t = useT();
  const ref = useRef(null);
  const img = usePreview(open && preview, items, paper);
  useModalFocus(open, ref, { allowTextFocus: false });
  useEscape(open, onClose);
  if (!open) return null;
  return (
    <OverlayPortal>
      <div className="wb-scrim is-sheet" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose?.(); }}>
        <div ref={ref} className="wb-sheet" role="dialog" aria-modal="true" aria-label={title} data-testid="wb-sheet">
          <i className="wb-grab" aria-hidden />
          <h2>{title}</h2>
          {body ? <p className="wb-dialog-body">{body}</p> : null}
          {preview ? <div className={`wb-preview is-sheet${paper ? " is-paper" : ""}`}>{img ? <img src={img} alt="" /> : null}</div> : null}
          <div className="wb-rows">
            {rows.map((row) => (
              <button
                key={row.id}
                type="button"
                className={`wb-row${row.danger ? " is-danger" : ""}`}
                onClick={row.onClick}
                disabled={row.disabled}
                data-testid={`wb-row-${row.id}`}
              >
                <span className="wb-row-ico">{row.icon}</span>
                <span className="wb-row-label">{row.label}</span>
                {row.aside ? <span className="wb-row-aside">{row.aside}</span> : null}
              </button>
            ))}
          </div>
          <button type="button" className="wb-btn is-sec is-wide" onClick={onClose}>
            {t("wb.cancel")}
          </button>
        </div>
      </div>
    </OverlayPortal>
  );
}

export const SheetIcons = { Send, Download, Share2, Redo2, Trash2, X };
