/**
 * Ortak beyaz tahta on the call stage (draft A "Sahnede tahta").
 *
 *   <WhiteboardStage>        board on the stage, people in a 210 px strip on the right
 *                            (phone: a row of square tiles above the board); with a screen
 *                            share the stage splits in two (share left, board right) with a
 *                            draggable divider.
 *   <WhiteboardDockButton>   "Tahta" in the bottom control bar ("YENİ" until first use,
 *                            T opens it while the call screen is up).
 *   <WhiteboardInviteHost>   App: "Ayşe tahta açtı · Katıl" toast.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useT } from "../../context/LocaleContext";
import { Chalkboard, Download, Redo2, Send, Share2, Trash2, X } from "../ui/Icon.jsx";
import { Avatar } from "../ui/Avatar";
import WhiteboardBoard, { usePaperBoard } from "./WhiteboardBoard.jsx";
import { WhiteboardSendDialog, WhiteboardSheet, saveBoardPng, sendWithToasts, shareBoardPng } from "./WhiteboardShare.jsx";
import {
  amLastViewer,
  getWhiteboardSnapshot,
  leaveBoard,
  localOp,
  onWhiteboardInvite,
  openBoard,
  useWhiteboard,
  whiteboardMeId,
  whiteboardSocket,
} from "../../lib/whiteboard/session.js";
import { showToast } from "../../lib/toastBus.js";

const SEEN_KEY = "descall:wb:seen";
const closeRequests = new Set();

/** The dock button asks the stage to close (the stage owns the last-viewer dialog). */
export function requestWhiteboardClose() {
  if (closeRequests.size) {
    for (const fn of closeRequests) fn();
    return;
  }
  void leaveBoard();
}

function readSeen() {
  try {
    return localStorage.getItem(SEEN_KEY) === "1";
  } catch {
    return true;
  }
}

function markSeen() {
  try {
    localStorage.setItem(SEEN_KEY, "1");
  } catch {
    /* private mode */
  }
}

export async function openWhiteboard(t) {
  markSeen();
  const res = await openBoard();
  if (!res?.ok && res?.code !== "NO_CALL") showToast(t ? t("wb.errOpen") : "", "error");
  return res;
}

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

  useEffect(() => {
    closeRequests.add(close);
    return () => closeRequests.delete(close);
  }, [close]);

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

/**
 * "Tahta" in the control bar. `variant`: "dock" (server voice dock button) or "circle"
 * (DM / group call bar). T opens the board while this button is on screen.
 */
export function WhiteboardDockButton({ className = "", size = 44, iconSize = 18, variant = "dock", disabled = false }) {
  const t = useT();
  const wb = useWhiteboard();
  const [seen, setSeen] = useState(readSeen);
  const on = Boolean(wb.viewing);
  const ready = Boolean(wb.scope);
  const toggle = useCallback(() => {
    if (!ready) return;
    setSeen(true);
    if (getWhiteboardSnapshot().viewing) requestWhiteboardClose();
    else void openWhiteboard(t);
  }, [ready, t]);

  useEffect(() => {
    if (!ready || disabled) return undefined;
    const onKey = (e) => {
      if (e.repeat || e.ctrlKey || e.metaKey || e.altKey || String(e.key).toLowerCase() !== "t") return;
      const el = e.target;
      const tag = el?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el?.isContentEditable) return;
      if (getWhiteboardSnapshot().viewing) return;
      e.preventDefault();
      setSeen(true);
      void openWhiteboard(t);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [ready, disabled, t]);

  const label = on ? t("wb.close") : t("wb.dockShortcut");
  const live = !on && wb.open; // someone else has it open: join
  return (
    <button
      type="button"
      className={`wb-dock-btn is-${variant}${on ? " is-on" : ""}${live ? " is-live" : ""} ${className}`.trim()}
      style={variant === "circle" ? { width: size, height: size } : undefined}
      onClick={toggle}
      disabled={disabled || !ready}
      aria-pressed={on}
      aria-label={label}
      title={label}
      data-testid="wb-dock"
    >
      <Chalkboard size={iconSize} weight={on ? "fill" : "regular"} />
      {!seen && !on ? <span className="wb-new" aria-hidden>{t("wb.dockNew")}</span> : null}
    </button>
  );
}

/** App: one toast when someone else opens a board in this device's call. */
export function WhiteboardInviteHost({ nameOf }) {
  const t = useT();
  const nameRef = useRef(nameOf);
  nameRef.current = nameOf;
  useEffect(
    () =>
      onWhiteboardInvite(({ meta }) => {
        const by = meta?.startedBy;
        if (!by || String(by.id) === String(whiteboardMeId())) return;
        const name = nameRef.current?.(by.id) || by.name || "";
        showToast(name ? t("wb.invite", { name }) : t("wb.inviteSomeone"), "info", {
          subtitle: t("wb.inviteSub"),
          actionLabel: t("wb.join"),
          onOpen: () => void openWhiteboard(t),
        });
      }),
    [t]
  );
  return null;
}

function TileVideo({ stream }) {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (el.srcObject !== stream) el.srcObject = stream || null;
    el.play?.().catch(() => {});
  }, [stream]);
  return <video ref={ref} className="wb-pt-video" autoPlay muted playsInline aria-hidden />;
}

/** DM / group call people in the strip (draft .vt): avatar, name tag, "SEN", camera when on. */
export function WhiteboardPersonTile({ person, you = false, youLabel = "", speaking = false }) {
  const video = person?.hasVideo && person?.stream ? person.stream : null;
  return (
    <div className={`wb-pt${speaking ? " is-speaking" : ""}${video ? " has-video" : ""}`} data-testid="wb-person">
      {video ? <TileVideo stream={video} /> : (
        <span className="wb-pt-av">
          <Avatar size={54} name={person?.name} imageUrl={person?.avatarUrl} user={person?.user} animate={false} />
        </span>
      )}
      <span className="wb-pt-tag">
        <span className="wb-pt-name">{person?.name}</span>
        {you ? <span className="wb-pt-you">{youLabel}</span> : null}
      </span>
    </div>
  );
}
