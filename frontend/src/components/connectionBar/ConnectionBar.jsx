/**
 * Connection bar, owner pick draft A "Kutucuk rozeti" (docs/design/connection-bar/draft-a.html):
 * four signal bars on every name tag (ms on Orta / Zayıf, on hover otherwise), a thin red
 * tile edge + "Zayıf bağlantı" chip on a weak link, bars in the voice channel list with a
 * glass tip, and a click / tap on the tag opens the detail card (ConnectionCardHost).
 * Each piece is its own small component so a store change never re-renders a whole tile.
 */
import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Loader2 as CircleNotch, WifiOff as WifiSlash } from "../ui/Icon.jsx";
import OverlayPortal from "../ui/OverlayPortal.jsx";
import { useLocale, useT } from "../../context/LocaleContext";
import { formatNumber } from "../../i18n/format.js";
import { useNetView, usePhoneLayout, connectionBarStore } from "../../hooks/useConnectionBar.js";
import { BAR_HEIGHTS, LEVEL_KEYS, barsFor, isWeak, levelFromStats, showMsInTag, tipParts, toneFor } from "../../lib/connectionBar/model.js";

export function SignalBars({ state = "measuring", size = "sm", className = "" }) {
  const heights = BAR_HEIGHTS[size] || BAR_HEIGHTS.sm;
  const on = barsFor(state);
  return (
    <span className={`cbar-sig t-${toneFor(state)}${className ? ` ${className}` : ""}`} style={{ height: heights[3] }} aria-hidden="true">
      {heights.map((h, i) => (
        <i key={i} className={i < on ? "on" : undefined} style={{ height: h }} />
      ))}
    </span>
  );
}

export function formatLoss(loss, locale) {
  return formatNumber((Number(loss) || 0) / 100, locale, { style: "percent", maximumFractionDigits: 1 });
}

/** "Ayşe · 38 ms · Doğrudan" / "Kerem · 236 ms · %2 kayıp". */
export function tipText(view, name, t, locale) {
  const parts = tipParts(view);
  if (!parts) return view?.state ? `${name} · ${t(LEVEL_KEYS[view.state] || "cbar.lvl.measuring")}` : name;
  const out = [name];
  if (parts.rtt != null) out.push(t("cbar.ms", { ms: parts.rtt }));
  if (parts.loss != null) out.push(t("cbar.lossTip", { loss: formatLoss(parts.loss, locale) }));
  else if (parts.path) out.push(t(`cbar.path.${parts.path}`));
  return out.join(" · ");
}

export function levelLabel(view, t) {
  return t(LEVEL_KEYS[view?.state] || "cbar.lvl.measuring");
}

function tileRectOf(el) {
  const tile = el?.closest?.(".server-voice-tile, .participant-tile, .cbar-anchor") || el;
  const tag = el?.closest?.(".server-voice-tile-meta, .participant-tile-identity, .participant-tile-label, .cbar-tagwrap") || el;
  const r = tile?.getBoundingClientRect?.();
  const g = tag?.getBoundingClientRect?.();
  if (!r) return null;
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height, tagBottom: g?.bottom ?? r.bottom, tagTop: g?.top ?? r.top };
}

/**
 * The bars on a name tag (draft .chipsig): bars + ms (Orta / Zayıf), spinner + "Yeniden
 * bağlanıyor" while the link restarts. A button: opens the detail card.
 * `phone` = iPhone layout (never the ms in the tag, the card opens as a sheet).
 */
export const NetChip = memo(function NetChip({ userId, self = false, name = "", user = null, seatNet = null, phone: phoneProp, alwaysMs = false, className = "" }) {
  const t = useT();
  const phoneAuto = usePhoneLayout();
  const phone = phoneProp ?? phoneAuto;
  const { locale } = useLocale();
  const view = useNetView(userId, { self, seatNet });
  const ref = useRef(null);
  const open = useCallback(
    (event) => {
      event.preventDefault();
      event.stopPropagation();
      connectionBarStore.openCard({ userId: self ? null : userId, self, name, user, seatNet, anchor: tileRectOf(ref.current) });
    },
    [self, userId, name, user, seatNet]
  );
  if (!view) return null;
  const state = view.state;
  const reconnecting = state === "reconnecting";
  const msAlways = alwaysMs || (!phone && showMsInTag(state));
  const hasMs = view.rtt != null && !reconnecting && state !== "measuring";
  const label = self ? t("cbar.cardTitleSelf") : t("cbar.openCard", { name });
  return (
    <button
      ref={ref}
      type="button"
      className={`cbar-chip t-${toneFor(state)}${msAlways ? " is-ms" : ""}${className ? ` ${className}` : ""}`}
      onClick={open}
      aria-label={`${label}. ${reconnecting ? t("cbar.reconnecting") : t("cbar.levelAria", { level: levelLabel(view, t) })}`}
      title={reconnecting ? undefined : tipText(view, name || t("cbar.connection"), t, locale)}
      data-cbar-state={state}
    >
      {reconnecting ? (
        <>
          <CircleNotch size={13} className="cbar-spin" aria-hidden="true" />
          <span className="cbar-ms is-plain">{t("cbar.reconnecting")}</span>
        </>
      ) : (
        <>
          <SignalBars state={state} />
          {hasMs ? <span className={`cbar-ms c-${toneFor(state)}`}>{t("cbar.ms", { ms: view.rtt })}</span> : null}
        </>
      )}
    </button>
  );
});

/** Weak link: thin red edge over the tile + the "Zayıf bağlantı" chip top right. */
export const NetTileExtras = memo(function NetTileExtras({ userId, self = false, seatNet = null, phone: phoneProp }) {
  const t = useT();
  const phoneAuto = usePhoneLayout();
  const phone = phoneProp ?? phoneAuto;
  const view = useNetView(userId, { self, seatNet });
  if (!view || !isWeak(view.state)) return null;
  return (
    <>
      <span className="cbar-edge" aria-hidden="true" />
      <span className={`cbar-badchip${phone ? " is-phone" : ""}`}>
        <WifiSlash size={phone ? 13 : 14} aria-hidden="true" />
        {phone ? t("cbar.weakShort") : t("cbar.weak")}
      </span>
    </>
  );
});

/** Channel list row: small bars at the right end, glass tip on hover / focus. */
export function NetRowBars({ userId, self = false, inCall = false, seatNet = null, name = "" }) {
  const t = useT();
  const { locale } = useLocale();
  // In the call my own row is my live summary; outside it, the seat summary like everyone's.
  const view = useNetView(userId, { self: self && inCall, inCall, seatNet });
  const ref = useRef(null);
  const [tip, setTip] = useState(null);
  const show = () => {
    const r = ref.current?.closest?.(".server-voice-user, .dnav-vu, .vm, .cbar-rowwrap")?.getBoundingClientRect?.() || ref.current?.getBoundingClientRect?.();
    if (r) setTip({ left: r.right + 10, top: r.top + r.height / 2 });
  };
  const hide = () => setTip(null);
  // The whole row shows the tip (on hover the row's "more" button sits over the bars).
  const hasView = Boolean(view);
  useEffect(() => {
    const row = ref.current?.closest?.(".server-voice-user, .dnav-vu, .vm, .cbar-rowwrap");
    if (!row) return undefined;
    row.addEventListener("mouseenter", show);
    row.addEventListener("mouseleave", hide);
    return () => {
      row.removeEventListener("mouseenter", show);
      row.removeEventListener("mouseleave", hide);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasView]);
  if (!view) return null;
  const text = tipText(view, name, t, locale);
  return (
    <span
      ref={ref}
      className="cbar-rowbars"
      onFocus={show}
      onBlur={hide}
      role="img"
      aria-label={text}
      data-cbar-state={view.state}
    >
      {view.state === "reconnecting" ? <CircleNotch size={12} className="cbar-spin" aria-hidden="true" /> : <SignalBars state={view.state} />}
      {tip ? <RowTip pos={tip} view={view} text={text} /> : null}
    </span>
  );
}

function RowTip({ pos, view, text }) {
  const ref = useRef(null);
  const [left, setLeft] = useState(pos.left);
  useLayoutEffect(() => {
    const w = ref.current?.offsetWidth || 0;
    const max = (typeof window !== "undefined" ? window.innerWidth : 9999) - 8;
    setLeft(Math.min(pos.left, Math.max(8, max - w)));
  }, [pos.left]);
  return (
    <OverlayPortal>
      <span ref={ref} className="cbar-tip is-left" style={{ left, top: pos.top }} role="tooltip">
        {view.state === "reconnecting" ? null : <SignalBars state={view.state} />}
        {text}
      </span>
    </OverlayPortal>
  );
}

/**
 * My own link in the bottom-left voice panel (draft .uvp-top): 13 px bars from my live
 * summary, the socket ping until a link reports; a click opens my own detail card.
 * Returns { node, rtt } so the panel can keep printing "· 28 ms" with the same number.
 */
export function useSelfSignal({ ping = null, connecting = false } = {}) {
  const view = useNetView(null, { self: true });
  let state = "measuring";
  let rtt = ping;
  if (connecting) state = "measuring";
  else if (view?.state === "reconnecting") state = "reconnecting";
  else if (view && view.state !== "measuring") {
    state = view.state;
    rtt = view.rtt ?? ping;
  } else if (ping != null) state = levelFromStats({ rttMs: ping }) || "measuring";
  return { state, rtt };
}

export function SelfSignalButton({ state, rtt = null, className = "", name = "", user = null, size = "md" }) {
  const t = useT();
  const ref = useRef(null);
  const open = (event) => {
    event.preventDefault();
    event.stopPropagation();
    const r = ref.current?.closest?.(".uvp, .uvp-dvrow")?.getBoundingClientRect?.() || ref.current?.getBoundingClientRect?.();
    connectionBarStore.openCard({ userId: null, self: true, name, user, anchor: r ? { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height, tagTop: r.top, tagBottom: r.top } : null });
  };
  const label = `${t("cbar.cardTitleSelf")}. ${t("cbar.levelAria", { level: t(LEVEL_KEYS[state] || "cbar.lvl.measuring") })}`;
  return (
    <button ref={ref} type="button" className={`cbar-selfbtn${className ? ` ${className}` : ""}`} onClick={open} aria-label={label} title={rtt != null ? t("cbar.ms", { ms: rtt }) : undefined} data-cbar-state={state}>
      {state === "reconnecting" ? <CircleNotch size={13} className="cbar-spin" aria-hidden="true" /> : <SignalBars state={state} size={size} />}
    </button>
  );
}
