/**
 * Aramayı devret (call-handoff draft A "Cihaz değiştir", docs/design/call-handoff/draft-a.*,
 * built screens built-*.webp). Render only: the state lives in useCall's `handoff`
 * (hooks/useCallHandoff.js) and in lib/callHandoffStore.js (away / moving lines).
 *
 *   HandoffDockButton  desktop call dock pill + "Aramayı başka cihaza taşı" popover
 *   HandoffMovingCard  holder: "iPhone'da onay bekleniyor" / "iPhone'a geçiliyor" centre card
 *   HandoffAskSheet    target: full screen "Bu aramayı burada sürdür" (like an incoming call)
 *   HandoffReceived    target: "Bilgisayardan alındı" capsule for 3 s
 *   HandoffMoveSheet   phone call screen: Daha fazla > "Aramayı taşı" sheet
 *   HandoffAwayStrip   DM chat: "Elif ile araman iPhone'unda sürüyor" + "Buraya geri al" / "Bitir"
 *   HandoffPanelLine   bottom-left panel: "iPhone'da aramada · Elif · 12:31" + "Buraya al"
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import OverlayPortal from "../../ui/OverlayPortal.jsx";
import {
  AppWindow,
  ArrowLeft,
  ArrowRight,
  ArrowRightLeft,
  Check,
  CheckCircle,
  ChevronRight,
  Headphones,
  Info,
  Monitor,
  PhoneCall,
  PhoneOff,
  Smartphone,
  Tablet,
  X,
} from "../../ui/Icon.jsx";
import { Avatar } from "../../ui/Avatar";
import CallTimer from "../../call/CallTimer";
import { useCallTimer } from "../../../hooks/useCallTimer";
import { useLocale, useT } from "../../../context/LocaleContext";
import useModalFocus from "../../../hooks/useModalFocus";
import { resolveDisplayName } from "../../../lib/userProfile";
import { getUser } from "../../../lib/storage";
import { formatRelativeTime } from "../../../i18n/format.js";
import {
  capFirst,
  defaultPick,
  devVars,
  deviceIcon,
  deviceKindOf,
  deviceLive,
  deviceSub,
  deviceTitle,
  kindVars,
  selfDevice,
} from "../../../lib/callHandoff";
import { hangupHandoffCall, pullHandoffCall, useHandoffState } from "../../../lib/callHandoffStore";
import { isDesktopShell } from "../../../lib/desktopShell.js";
import "../../../styles/call-handoff.css";

function DeviceGlyph({ device, size = 20 }) {
  const icon = deviceIcon(device);
  if (icon === "phone") return <Smartphone size={size} />;
  if (icon === "tablet") return <Tablet size={size} />;
  if (icon === "desktop") return <Monitor size={size} />;
  return <AppWindow size={size} />;
}

/** This device ("bu bilgisayar"), the way the server names the others. */
export function thisDevice() {
  if (typeof navigator === "undefined") return { os: "other", client: "browser", kind: "browser" };
  const cap = typeof window !== "undefined" ? window.Capacitor : null;
  const platform = cap?.getPlatform?.() || "";
  return selfDevice({
    userAgent: navigator.userAgent,
    desktopShell: isDesktopShell(),
    nativeIos: platform === "ios",
    nativeAndroid: platform === "android",
    phoneLayout: typeof window !== "undefined" ? Math.min(window.innerWidth, window.innerHeight) < 600 : true,
  });
}

/** Re-renders each second with the call clock ("12:04") passed to render(). */
function Ticking({ startedAt, render }) {
  const time = useCallTimer(startedAt) || "0:00";
  return render(time);
}

function useAgo() {
  const { locale } = useLocale();
  return useCallback((at) => formatRelativeTime(at, locale), [locale]);
}

function useCap() {
  const { locale } = useLocale();
  return useCallback((s) => capFirst(s, locale), [locale]);
}

function ownerName() {
  const me = getUser() || {};
  return resolveDisplayName(me) || me.username || "";
}

function peerName(peer, t) {
  return (peer && (resolveDisplayName(peer) || peer.username)) || t("User");
}

/* ---------------------------------------------------------------- device list */

function useDeviceList(open, handoff) {
  const [state, setState] = useState({ loading: false, devices: [], picked: null });
  useEffect(() => {
    if (!open || !handoff?.listDevices) return undefined;
    let live = true;
    setState((s) => ({ ...s, loading: true }));
    handoff.listDevices().then((res) => {
      if (!live) return;
      const devices = res?.devices || [];
      setState({ loading: false, devices, picked: defaultPick(devices) });
    });
    return () => {
      live = false;
    };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  return [state, (picked) => setState((s) => ({ ...s, picked }))];
}

function DeviceRows({ list, onPick, onMove, variant = "pop" }) {
  const t = useT();
  const ago = useAgo();
  const owner = ownerName();
  if (list.loading && !list.devices.length) return <div className="chd-empty">{t("chd.pop.loading")}</div>;
  if (!list.devices.length) return <div className="chd-empty">{t("chd.pop.empty")}</div>;
  return list.devices.map((d) => {
    const on = list.picked === d.id;
    const live = deviceLive(d);
    return (
      <div
        key={d.id}
        role="option"
        aria-selected={on}
        tabIndex={-1}
        data-testid="chd-device"
        className={`chd-dev${on ? " is-on" : ""}${d.sleeping ? " is-sleep" : ""}`}
        onClick={() => onPick(d.id)}
      >
        <span className={`chd-dev-ic${variant === "sheet" && !live ? " is-mut" : ""}`}><DeviceGlyph device={d} size={variant === "sheet" ? 19 : 20} /></span>
        <div className="chd-dev-t">
          <div className="chd-dev-name">{deviceTitle(t, d, owner)}</div>
          <div className="chd-dev-sub">
            {live ? <i className="chd-live" aria-hidden="true" /> : null}
            {variant === "sheet" && !d.sleeping && d.client !== "descall" ? ago(d.lastActiveAt || Date.now()) : deviceSub(t, d, { relative: ago })}
          </div>
        </div>
        <button
          type="button"
          className={`chd-btn sm${on ? "" : " ghost"}`}
          data-testid="chd-move"
          onClick={(e) => {
            e.stopPropagation();
            onMove(d);
          }}
        >
          {on && variant === "pop" ? <ArrowRight size={15} /> : null}
          {t("chd.move")}
        </button>
      </div>
    );
  });
}

/* ---------------------------------------------------------------- desktop dock */

export function HandoffDockButton({ call }) {
  const t = useT();
  const handoff = call?.handoff;
  const btnRef = useRef(null);
  const popRef = useRef(null);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState(null);
  const [list, setPicked] = useDeviceList(open, handoff);
  const busy = Boolean(handoff?.out);
  const peer = call?.peer;

  const place = useCallback(() => {
    const el = btnRef.current;
    if (!el || typeof window === "undefined") return;
    const r = el.getBoundingClientRect();
    const width = Math.min(400, window.innerWidth - 24);
    const left = Math.max(12, Math.min(r.left - 53, window.innerWidth - width - 12));
    setPos({ left, bottom: Math.max(12, window.innerHeight - r.top + 12), width });
  }, []);

  useLayoutEffect(() => {
    if (!open) return undefined;
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open, place]);

  useEffect(() => {
    if (busy) setOpen(false);
  }, [busy]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        setOpen(false);
        btnRef.current?.focus();
      }
    };
    const onDown = (e) => {
      if (popRef.current?.contains(e.target) || btnRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onDown, true);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onDown, true);
    };
  }, [open]);

  const picked = list.devices.find((d) => d.id === list.picked) || list.devices[0] || null;
  const self = thisDevice();
  const cap = useCap();
  const move = async (device) => {
    const ok = await handoff?.startHandoff?.(device);
    if (ok) setOpen(false);
  };

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className={`chd-dock${open ? " is-on" : ""}`}
        data-testid="chd-dock"
        aria-haspopup="listbox"
        aria-expanded={open}
        disabled={busy}
        onClick={() => setOpen((v) => !v)}
      >
        <ArrowRightLeft size={19} />
        <span>{t("chd.dock")}</span>
      </button>
      {open && pos ? (
        <OverlayPortal>
          <div
            ref={popRef}
            className="chd-pop"
            role="dialog"
            aria-label={t("chd.pop.title")}
            data-testid="chd-pop"
            style={{ left: pos.left, bottom: pos.bottom, width: pos.width }}
          >
            <div className="chd-pop-head">
              <div className="chd-pop-title">{t("chd.pop.title")}</div>
              <div className="chd-pop-sub">{t("chd.pop.sub", { name: peerName(peer, t) })}</div>
            </div>
            <div role="listbox" aria-label={t("chd.pop.title")}>
              <DeviceRows list={list} onPick={setPicked} onMove={move} />
            </div>
            {list.devices.length ? (
              <div className="chd-note">
                <Info size={16} />
                <span>{cap(t("chd.pop.note", { ...kindVars(t, picked, "target"), ...kindVars(t, self, "here") }))}</span>
              </div>
            ) : null}
          </div>
        </OverlayPortal>
      ) : null}
    </>
  );
}

/* ---------------------------------------------------------------- holder card */

export function HandoffMovingCard({ call }) {
  const t = useT();
  const cap = useCap();
  const out = call?.handoff?.out;
  const cardRef = useRef(null);
  if (!out) return null;
  const device = out.device || {};
  const self = thisDevice();
  const linked = out.phase === "linked";
  const asking = out.phase === "asking";
  const vars = { ...devVars(t, device), ...kindVars(t, device, "target"), ...kindVars(t, self, "here") };
  return (
    <div className="chd-move-wrap" data-testid="chd-moving" data-phase={out.phase}>
      <div ref={cardRef} className={`chd-move${linked ? " is-linked" : ""}`} role="status" aria-live="polite">
        <div className="chd-move-flow" aria-hidden="true">
          <span className="chd-move-tile"><DeviceGlyph device={self} size={26} /></span>
          <div className={`chd-move-line${asking ? " is-wait" : ""}`}><i /></div>
          <span className="chd-move-tile is-target"><DeviceGlyph device={device} size={26} /></span>
        </div>
        <div className="chd-move-title">{cap(t(asking ? "chd.waiting.title" : "chd.moving.title", vars))}</div>
        <div className="chd-move-body">
          {cap(t(asking ? "chd.waiting.body" : linked ? "chd.moving.bodyLinked" : "chd.moving.body", vars))}
        </div>
        {asking ? (
          <div className="chd-move-acts">
            <button type="button" className="chd-btn sm ghost" data-testid="chd-cancel" onClick={() => call.handoff.cancelHandoff?.()}>
              {t("chd.waiting.cancel")}
            </button>
          </div>
        ) : (
          <div className="chd-move-tags">
            <span className={`chd-tag${linked ? " ok" : " warn"}`}>
              {linked ? <Check size={11} weight="bold" /> : null}
              {t(linked ? "chd.moving.tagLinked" : "chd.moving.tagLinking", vars)}
            </span>
            <span className="chd-tag mut">{t("chd.moving.tagLeaving", vars)}</span>
          </div>
        )}
      </div>
    </div>
  );
}

/** Subtitle of the call pill while a move runs ("iPhone'a geçiliyor"), else null. Not a hook. */
export function handoffSubtitleText(t, call) {
  const out = call?.handoff?.out;
  if (!out) return null;
  const lang = typeof document !== "undefined" ? document.documentElement.lang || "en" : "en";
  return capFirst(t(out.phase === "asking" ? "chd.waiting.title" : "chd.moving.title", devVars(t, out.device || {})), lang);
}

/* ---------------------------------------------------------------- target ask */

export function HandoffAskSheet({ handoff, outputLabel = "" }) {
  const t = useT();
  const cap = useCap();
  const inc = handoff?.incoming;
  const ref = useRef(null);
  // Focus the sheet itself (no ring on a button the person did not reach by keyboard).
  useModalFocus(Boolean(inc), ref, { allowTextFocus: false, initialFocus: ref });
  useEffect(() => {
    if (!inc) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape" && inc.phase === "ask") handoff.declineIncomingHandoff?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [inc, handoff]);
  if (!inc || inc.pull) return null;
  const from = inc.from || { kind: "desktop", os: "windows", client: "descall" };
  const linking = inc.phase === "linking";
  return (
    <OverlayPortal>
      <div ref={ref} tabIndex={-1} className="chd-ask" role="dialog" aria-modal="true" aria-label={t("chd.ask.label")} data-testid="chd-ask">
        <div className="chd-ask-bg" aria-hidden="true" />
        <div className="chd-ask-top">
          <div className="chd-ask-from">
            <DeviceGlyph device={from} size={18} />
            <span className={`chd-dots${linking ? " is-run" : ""}`} aria-hidden="true"><i /><i /><i /></span>
            <DeviceGlyph device={thisDevice()} size={18} />
            <span>{cap(t("chd.ask.from", kindVars(t, from, "from")))}</span>
          </div>
          <div className="chd-ask-av">
            <Avatar user={inc.peer} size={150} animate="none" frame={false} />
          </div>
          <div className="chd-ask-name">{peerName(inc.peer, t)}</div>
          <div className="chd-ask-q">{linking ? t("chd.ask.linking") : t("chd.ask.title")}</div>
          <div className="chd-ask-chips">
            <span className="chd-chip">
              <PhoneCall size={16} className="chd-ok-ink" />
              <Ticking startedAt={inc.connectedAt} render={(time) => t("chd.ask.inCall", { time })} />
            </span>
            {outputLabel ? (
              <span className="chd-chip">
                <Headphones size={16} />
                {outputLabel}
              </span>
            ) : null}
          </div>
        </div>
        <div className="chd-ask-acts">
          <div className="chd-ask-act">
            <button type="button" className="chd-round" data-testid="chd-decline" aria-label={t("chd.ask.decline")} onClick={() => handoff.declineIncomingHandoff?.()}>
              <X size={30} />
            </button>
            <div className="chd-ask-lbl">{t("chd.ask.decline")}</div>
          </div>
          <div className="chd-ask-act">
            <button
              type="button"
              className="chd-round is-ok"
              data-testid="chd-accept"
              aria-label={t("chd.ask.accept")}
              disabled={linking}
              onClick={() => handoff.acceptIncomingHandoff?.()}
            >
              <PhoneCall size={32} weight="fill" />
            </button>
            <div className="chd-ask-lbl is-ok">{t("chd.ask.accept")}</div>
          </div>
        </div>
      </div>
    </OverlayPortal>
  );
}

/* ---------------------------------------------------------------- target capsule */

export function HandoffReceived({ handoff, active }) {
  const t = useT();
  const cap = useCap();
  const rec = handoff?.received;
  if (!rec || !active) return null;
  const from = rec.from || { kind: "desktop", os: "windows", client: "descall" };
  return (
    <OverlayPortal>
      <div className="chd-received" role="status" data-testid="chd-received">
        <CheckCircle size={19} />
        {cap(t("chd.received", kindVars(t, from, "from")))}
      </div>
    </OverlayPortal>
  );
}

/* ---------------------------------------------------------------- phone sheet */

export function HandoffMoveSheet({ call, open, onClose, onOutput }) {
  const t = useT();
  const handoff = call?.handoff;
  const ref = useRef(null);
  const [list, setPicked] = useDeviceList(open, handoff);
  useModalFocus(open, ref, { allowTextFocus: false });
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);
  if (!open) return null;
  const output = call?.audioOutputDevices?.find?.((d) => d.deviceId === call?.selectedAudioOutput)?.label || call?.iosAudioRoute?.label || t("Default");
  return (
    <OverlayPortal>
      <div className="chd-sheet-scrim" onClick={onClose} data-testid="chd-sheet-scrim" />
      <div ref={ref} className="chd-sheet" role="dialog" aria-modal="true" aria-label={t("chd.sheet.title")} data-testid="chd-sheet">
        <div className="chd-grab" aria-hidden="true" />
        <div className="chd-sheet-title">{t("chd.sheet.title")}</div>
        <div className="chd-sheet-sub">{t("chd.sheet.sub", { name: peerName(call?.peer, t) })}</div>
        <div className="chd-grp" role="listbox" aria-label={t("chd.sheet.title")}>
          <DeviceRows
            list={list}
            variant="sheet"
            onPick={setPicked}
            onMove={async (d) => {
              const ok = await handoff?.startHandoff?.(d);
              if (ok) onClose?.();
            }}
          />
        </div>
        {onOutput ? (
          <div className="chd-grp">
            <button type="button" className="chd-gi" onClick={() => { onClose?.(); onOutput(); }}>
              <span className="chd-gi-ic"><Headphones size={18} /></span>
              <span className="chd-gi-t">
                {t("chd.sheet.output")}
                <small>{output}</small>
              </span>
              <ChevronRight size={18} className="chd-gi-end" />
            </button>
          </div>
        ) : null}
      </div>
    </OverlayPortal>
  );
}

/* ---------------------------------------------------------------- away surfaces */

export function HandoffAwayStrip({ peerId }) {
  const t = useT();
  const cap = useCap();
  const { away } = useHandoffState();
  if (!away || (peerId != null && String(away.peerId) !== String(peerId))) return null;
  const vars = { ...devVars(t, away.device), ...kindVars(t, thisDevice(), "here"), name: peerName(away.peer, t) };
  return (
    <div className="chd-away" data-testid="chd-away" role="status">
      <span className="chd-away-ic"><DeviceGlyph device={away.device} size={20} /></span>
      <div className="chd-away-t">
        <div className="chd-away-title">{cap(t("chd.away.title", vars))}</div>
        <div className="chd-away-sub">
          <Ticking startedAt={away.connectedAt} render={(time) => t("chd.away.sub", { ...vars, time })} />
        </div>
      </div>
      <button type="button" className="chd-btn sm okb" data-testid="chd-pull" disabled={away.pulling} onClick={() => pullHandoffCall()}>
        <ArrowLeft size={15} />
        {away.pulling ? t("chd.away.pulling") : t("chd.away.pull")}
      </button>
      <button type="button" className="chd-btn sm dghost" data-testid="chd-away-end" onClick={() => hangupHandoffCall()}>
        <PhoneOff size={15} />
        {t("chd.away.end")}
      </button>
    </div>
  );
}

/** Bottom-left panel line. "away" when the call runs on another device, "moving" while it moves. */
export function HandoffPanelLine({ className = "" }) {
  const t = useT();
  const cap = useCap();
  const { away, moving } = useHandoffState();
  if (moving) {
    const vars = { ...devVars(t, moving.device), name: peerName(moving.peer || null, t) };
    return (
      <div className={`chd-pl is-moving ${className}`.trim()} data-testid="chd-panel-moving">
        <span className="chd-pl-ic"><ArrowRightLeft size={16} /></span>
        <div className="chd-pl-t">
          <b>{t("chd.panel.moving")}</b>
          <small>{t("chd.panel.movingSub", vars)}</small>
        </div>
      </div>
    );
  }
  if (!away) return null;
  const vars = devVars(t, away.device);
  return (
    <div className={`chd-pl ${className}`.trim()} data-testid="chd-panel-away">
      <span className="chd-pl-ic"><DeviceGlyph device={away.device} size={16} /></span>
      <div className="chd-pl-t">
        <b>{cap(t("chd.panel.away", vars))}</b>
        <small>
          {peerName(away.peer, t)}
          <CallTimer startedAt={away.connectedAt} prefix=" · " />
        </small>
      </div>
      <button type="button" className="chd-btn xs okb" data-testid="chd-panel-pull" disabled={away.pulling} onClick={() => pullHandoffCall()}>
        <ArrowLeft size={14} />
        {t("chd.panel.pull")}
      </button>
    </div>
  );
}

/** DM row sub-line: "iPhone'da aramada · 12:31" while that DM's call runs on another device. */
export function HandoffRowLine({ peerId }) {
  const t = useT();
  const cap = useCap();
  const { away } = useHandoffState();
  if (!away || String(away.peerId) !== String(peerId)) return null;
  return (
    <span className="chd-row" data-testid="chd-row">
      <DeviceGlyph device={away.device} size={13} />
      {cap(t("chd.panel.away", devVars(t, away.device)))}
      <CallTimer startedAt={away.connectedAt} prefix=" · " />
    </span>
  );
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

