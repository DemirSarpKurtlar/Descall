/**
 * Ortak beyaz tahta: the parts of the call screens that are on screen before the board is
 * open. Eager (App chunk); the board itself is the lazy WhiteboardStage.jsx.
 *
 *   <WhiteboardDockButton>   "Tahta" in the bottom control bar ("YENİ" until first use,
 *                            T opens it while the call screen is up). While it is on screen
 *                            the board chunk is fetched in the background, so opening the
 *                            board never waits for the network.
 *   <WhiteboardInviteHost>   App: "Ayşe tahta açtı · Katıl" toast.
 *   <WhiteboardPersonTile>   DM / group call people in the board's strip.
 *   <LazyWhiteboardStage>    the board on the stage (lazy, see WhiteboardStage.jsx).
 */
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useT } from "../../context/LocaleContext";
import { Chalkboard } from "../ui/Icon.jsx";
import { Avatar } from "../ui/Avatar";
import { preloadableLazy } from "../../lib/preloadableLazy";
import { idlePreload } from "../../lib/idlePreload.js";
import {
  getWhiteboardSnapshot,
  leaveBoard,
  onWhiteboardInvite,
  openBoard,
  useWhiteboard,
  whiteboardMeId,
} from "../../lib/whiteboard/session.js";
import { showToast } from "../../lib/toastBus.js";

const WhiteboardStageChunk = preloadableLazy(() => import("./WhiteboardStage.jsx"));

/** Fetch the board chunk ahead of time (dock button on screen, a board opened by someone). */
export function preloadWhiteboard() {
  return WhiteboardStageChunk.preload().catch(() => {});
}

/**
 * The board on the stage. Until its chunk is in (normally already preloaded by the dock
 * button) an empty box of the same size holds the stage, so nothing jumps.
 */
export function LazyWhiteboardStage(props) {
  return (
    <Suspense fallback={<div className={`wb-stage-wait${props.phone ? " is-phone" : ""}`} aria-busy="true" data-testid="wb-stage-wait" />}>
      <WhiteboardStageChunk {...props} />
    </Suspense>
  );
}

const SEEN_KEY = "descall:wb:seen";
const closeRequests = new Set();

/** The open stage registers its close (it owns the last-viewer dialog). */
export function registerWhiteboardClose(fn) {
  closeRequests.add(fn);
  return () => closeRequests.delete(fn);
}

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

  // Idle-time fetch of the board chunk: the click on "Tahta" then opens it at once.
  useEffect(() => (ready ? idlePreload(preloadWhiteboard) : undefined), [ready]);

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
        void preloadWhiteboard();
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
