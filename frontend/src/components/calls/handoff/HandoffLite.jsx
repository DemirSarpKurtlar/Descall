/**
 * Aramayı devret: the eager side of the call-handoff UI. The UI itself (dock popover, cards,
 * sheets, strips) is the lazy CallHandoff.jsx; the wrappers here only mount it when there is
 * something to show, and the call screen preloads it during a DM call (preloadCallHandoff),
 * so it is in before anyone opens it. The dock pill draws the same button while it loads.
 */
import { Suspense, useCallback } from "react";
import { ArrowRightLeft, Smartphone, Tablet } from "../../ui/Icon.jsx";
import { useLocale, useT } from "../../../context/LocaleContext";
import { capFirst, devVars, kindVars } from "../../../lib/callHandoff";
import { useHandoffState } from "../../../lib/callHandoffStore";
import { preloadableLazy } from "../../../lib/preloadableLazy";
import "../../../styles/call-handoff-lite.css";

const load = () => import("./CallHandoff.jsx");
const pick = (name) => preloadableLazy(() => load().then((m) => ({ default: m[name] })));
const DockChunk = pick("HandoffDockButton");
const MovingChunk = pick("HandoffMovingCard");
const SheetChunk = pick("HandoffMoveSheet");
const AwayChunk = pick("HandoffAwayStrip");
const PanelChunk = pick("HandoffPanelLine");
const RowChunk = pick("HandoffRowLine");
const ALL = [DockChunk, MovingChunk, SheetChunk, AwayChunk, PanelChunk, RowChunk];

/** Fetch the handoff UI chunk (a DM call is on screen, a handoff state arrived). */
export function preloadCallHandoff() {
  return Promise.all(ALL.map((c) => c.preload())).catch(() => {});
}

function useCap() {
  const { locale } = useLocale();
  return useCallback((s) => capFirst(s, locale), [locale]);
}

/** Subtitle of the call pill while a move runs ("iPhone'a geçiliyor"), else null. Not a hook. */
export function handoffSubtitleText(t, call) {
  const out = call?.handoff?.out;
  if (!out) return null;
  const lang = typeof document !== "undefined" ? document.documentElement.lang || "en" : "en";
  return capFirst(t(out.phase === "asking" ? "chd.waiting.title" : "chd.moving.title", devVars(t, out.device || {})), lang);
}

/** Small device mark by the other person's name after they moved the call ("Telefondan bağlı"). */
export function HandoffPeerMark({ kind }) {
  const t = useT();
  const cap = useCap();
  if (!kind || kind === "desktop" || kind === "browser") return null;
  const label = cap(t("chd.peerMark", kindVars(t, kind === "tablet" ? "tablet" : "phone", "from")));
  return (
    <span className="chd-peer-mark" title={label} aria-label={label} role="img" data-testid="chd-peer-mark">
      {kind === "tablet" ? <Tablet size={13} /> : <Smartphone size={13} />}
    </span>
  );
}

/** The dock pill as CallHandoff.jsx draws it (closed), shown while its chunk loads. */
function DockPill({ call }) {
  const t = useT();
  return (
    <button
      type="button"
      className="chd-dock"
      data-testid="chd-dock"
      aria-haspopup="listbox"
      aria-expanded={false}
      disabled={Boolean(call?.handoff?.out)}
      onClick={() => void preloadCallHandoff()}
    >
      <ArrowRightLeft size={19} />
      <span>{t("chd.dock")}</span>
    </button>
  );
}

export function HandoffDockButton(props) {
  return (
    <Suspense fallback={<DockPill call={props.call} />}>
      <DockChunk {...props} />
    </Suspense>
  );
}

export function HandoffMovingCard(props) {
  if (!props.call?.handoff?.out) return null;
  return (
    <Suspense fallback={null}>
      <MovingChunk {...props} />
    </Suspense>
  );
}

export function HandoffMoveSheet(props) {
  if (!props.open) return null;
  return (
    <Suspense fallback={null}>
      <SheetChunk {...props} />
    </Suspense>
  );
}

export function HandoffAwayStrip(props) {
  const { away } = useHandoffState();
  if (!away) return null;
  return (
    <Suspense fallback={null}>
      <AwayChunk {...props} />
    </Suspense>
  );
}

export function HandoffPanelLine(props) {
  const { away, moving } = useHandoffState();
  if (!away && !moving) return null;
  return (
    <Suspense fallback={null}>
      <PanelChunk {...props} />
    </Suspense>
  );
}

export function HandoffRowLine(props) {
  const { away } = useHandoffState();
  if (!away) return null;
  return (
    <Suspense fallback={null}>
      <RowChunk {...props} />
    </Suspense>
  );
}
