/**
 * Ortak beyaz tahta on the call stage (draft A "Sahnede tahta").
 *
 *   <WhiteboardStage>        board on the stage, people in a 210 px strip on the right
 *                            (phone: a row of square tiles above the board); with a screen
 *                            share the stage splits in two (share left, board right) with a
 *                            draggable divider.
 *
 * Lazy chunk (with whiteboard.css): the call screens render it through
 * <LazyWhiteboardStage> from WhiteboardDock.jsx, which also holds the dock button, the
 * invite toast and the person tiles (eager).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useT } from "../../context/LocaleContext";
import { Download, Redo2, Send, Share2, Trash2, X } from "../ui/Icon.jsx";
import WhiteboardBoard, { usePaperBoard } from "./WhiteboardBoard.jsx";
import { WhiteboardSendDialog, WhiteboardSheet, saveBoardPng, sendWithToasts, shareBoardPng } from "./WhiteboardShare.jsx";
import {
  amLastViewer,
  getWhiteboardSnapshot,
  leaveBoard,
  localOp,
  useWhiteboard,
  whiteboardSocket,
} from "../../lib/whiteboard/session.js";
import { registerWhiteboardClose } from "./WhiteboardDock.jsx";
import "../../styles/whiteboard.css";

/** Split fraction of the share pane, 0.25 .. 0.75 (draft: half and half). */
export function clampSplit(v) {
  const n = Number(v);
  if (!Number.isFinite(n)) return 0.5;
  return Math.min(0.75, Math.max(0.25, n));
}

export default function WhiteboardStage({ people = [], phone = false, film = null, share = null, targets = [] }) {
  const t = useT();
  const wb = useWhiteboard();
  const paper = usePaperBoard();
  const [dialog, setDialog] = useState(null); // "send" | "close" | "share" | "more" | "lastClose"
  const [split, setSplit] = useState(0.5);
  const mainRef = useRef(null);
  const drag = useRef(null);
  const socket = whiteboardSocket();

  const close = useCallback(() => {
    const snap = getWhiteboardSnapshot();
    if (amLastViewer() && snap.board.items.size) setDialog(phone ? "lastClose" : "close");
    else void leaveBoard();
  }, [phone]);

  useEffect(() => registerWhiteboardClose(close), [close]);

  const items = wb.board.items;
  const onDividerDown = (e) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    drag.current = e.pointerId;
  };
  const onDividerMove = (e) => {
    if (drag.current !== e.pointerId || !mainRef.current) return;
    const r = mainRef.current.getBoundingClientRect();
    if (r.width > 0) setSplit(clampSplit((e.clientX - r.left) / r.width));
  };
  const onDividerUp = () => {
    drag.current = null;
  };

  const sendFirst = targets[0] || null;
  const leaveNow = () => {
    setDialog(null);
    void leaveBoard();
  };

  return (
    <div className={`wb-stage${share ? " has-share" : ""}${phone ? " is-phone" : ""}`} data-testid="wb-stage">
      {phone && film ? <div className="wb-film is-row" aria-label={t("wb.people")} role="group">{film}</div> : null}
      <div ref={mainRef} className="wb-main" style={share ? { "--wb-split": `${split * 100}%` } : undefined}>
        {share ? (
          <>
            <div className="wb-share-pane">{share}</div>
            <div
              className="wb-divider"
              role="separator"
              aria-orientation="vertical"
              aria-label={t("wb.divider")}
              aria-valuemin={25}
              aria-valuemax={75}
              aria-valuenow={Math.round(split * 100)}
              tabIndex={0}
              onPointerDown={onDividerDown}
              onPointerMove={onDividerMove}
              onPointerUp={onDividerUp}
              onPointerCancel={onDividerUp}
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft") setSplit((v) => clampSplit(v - 0.05));
                else if (e.key === "ArrowRight") setSplit((v) => clampSplit(v + 0.05));
              }}
            >
              <i aria-hidden />
            </div>
          </>
        ) : null}
        <div className="wb-board-pane">
          <WhiteboardBoard
            people={people}
            phone={phone}
            onSend={() => setDialog(phone ? "share" : "send")}
            onSave={() => void saveBoardPng({ items, paper, t })}
            onClose={close}
            onMore={() => setDialog("more")}
          />
        </div>
      </div>
      {!phone && film ? <div className="wb-film" aria-label={t("wb.people")} role="group">{film}</div> : null}

      <WhiteboardSendDialog
        open={dialog === "send" || dialog === "close"}
        closing={dialog === "close"}
        onClose={() => setDialog(null)}
        items={items}
        paper={paper}
        targets={targets}
        socket={socket}
        onSent={() => {
          const wasClosing = dialog === "close";
          setDialog(null);
          if (wasClosing) void leaveBoard();
        }}
      />
      <WhiteboardSheet
        open={dialog === "share"}
        onClose={() => setDialog(null)}
        title={t("wb.shareTitle")}
        preview
        items={items}
        paper={paper}
        rows={[
          {
            id: "send",
            icon: <Send size={18} />,
            label: t("wb.send"),
            aside: sendFirst ? `${sendFirst.prefix || ""}${sendFirst.label}` : "",
            disabled: !sendFirst,
            onClick: async () => {
              setDialog(null);
              await sendWithToasts({ items, paper, target: sendFirst, socket, t });
            },
          },
          { id: "save", icon: <Download size={18} />, label: t("wb.savePhotos"), onClick: () => { setDialog(null); void saveBoardPng({ items, paper, t }); } },
          { id: "other", icon: <Share2 size={18} />, label: t("wb.other"), onClick: () => { setDialog(null); void shareBoardPng({ items, paper, t }); } },
        ]}
      />
      <WhiteboardSheet
        open={dialog === "more"}
        onClose={() => setDialog(null)}
        title={t("wb.title")}
        rows={[
          { id: "redo", icon: <Redo2 size={18} />, label: t("wb.redo"), disabled: !(wb.hist?.r > 0), onClick: () => { setDialog(null); localOp({ t: "redo" }); } },
          { id: "clear", icon: <Trash2 size={18} />, label: t("wb.clear"), disabled: !items.size, onClick: () => { setDialog(null); localOp({ t: "clear" }); } },
          { id: "close", icon: <X size={18} />, label: t("wb.close"), danger: true, onClick: () => { setDialog(null); close(); } },
        ]}
      />
      <WhiteboardSheet
        open={dialog === "lastClose"}
        onClose={() => setDialog(null)}
        title={t("wb.closeTitle")}
        body={t("wb.closeBody")}
        preview
        items={items}
        paper={paper}
        rows={[
          {
            id: "sendclose",
            icon: <Send size={18} />,
            label: t("wb.closeSend"),
            aside: sendFirst ? `${sendFirst.prefix || ""}${sendFirst.label}` : "",
            disabled: !sendFirst,
            onClick: async () => {
              setDialog(null);
              if (await sendWithToasts({ items, paper, target: sendFirst, socket, t })) void leaveBoard();
            },
          },
          { id: "closewithout", icon: <X size={18} />, label: t("wb.closeWithout"), danger: true, onClick: leaveNow },
        ]}
      />
    </div>
  );
}

