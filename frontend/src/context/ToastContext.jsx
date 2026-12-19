import { createContext, forwardRef, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  AlertTriangle, CheckCircle2, Download, Info, MessageSquare, RefreshCw, Undo2, X, XCircle,
} from "../components/ui/Icon.jsx";
import { Avatar } from "../components/ui/Avatar";
import StatusBadge from "../components/ui/StatusBadge";
import { nativeToastSupported, showPresenceCapsule } from "../lib/nativeToast.js";
import { getLocale, t as tRuntime } from "../i18n/runtime.js";
import { serverMessage } from "../i18n/serverText.js";
import { framerSpring } from "../lib/fluid/springs";
import { registerToastHandlers } from "../lib/toastBus.js";
import { hapticForToast } from "../lib/fluid/haptics.js";
import {
  actionPlacement, actionVariant, createCountdown, enqueue, hasAction, layoutStack, normalizeKind,
  patchToast, progressValue, shouldRun, swipeDismisses, toastDuration, toastRole, toastSubtitle, toastTone,
  stackTopFor,
  stackDodge,
} from "../lib/toastModel.js";
import "../styles/toast-glass.css";

// Toasts, owner pick draft A "Cam kart" (docs/design/toasts/draft-a.*): one glass
// card for every kind, top right under the chat header pills (full width under
// the top buttons on phones), a coloured icon tile per kind, a thin time line
// that shrinks along the bottom edge (paused on hover / focus / background),
// at most 3 cards and "+N bildirim daha" for the rest. Rules: lib/toastModel.js.
// Motion: in from the right (24 px + scale .97, spring ζ 1 / 0.32 s), out to the
// right (32 px, 180 ms), the others glide (layout, transform only). Reduce
// motion = a 150 ms fade and a still time line.
const ENTER_SPRING = framerSpring({ dampingRatio: 1, response: 0.32 });
const LAYOUT_TWEEN = { duration: 0.22, ease: [0.2, 0.8, 0.2, 1] };
const FADE = { duration: 0.15, ease: "linear" };

const ToastContext = createContext(null);

const ICONS = {
  info: Info,
  success: CheckCircle2,
  error: XCircle,
  warning: AlertTriangle,
  progress: Download,
};
const ACTION_ICONS = { undo: Undo2, retry: RefreshCw, message: MessageSquare };

let idSeq = 0;
function newId() {
  idSeq += 1;
  return `t2-${Date.now().toString(36)}-${idSeq}`;
}

function isBackgrounded() {
  if (typeof document === "undefined") return false;
  if (document.visibilityState === "hidden") return true;
  return document.documentElement.classList.contains("app-backgrounded");
}

/** True while the window is minimised / hidden: no card counts down then. */
function useBackgrounded() {
  const [bg, setBg] = useState(isBackgrounded);
  useEffect(() => {
    if (typeof document === "undefined") return undefined;
    const sync = () => setBg(isBackgrounded());
    document.addEventListener("visibilitychange", sync);
    const mo = typeof MutationObserver !== "undefined" ? new MutationObserver(sync) : null;
    mo?.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => { document.removeEventListener("visibilitychange", sync); mo?.disconnect(); };
  }, []);
  return bg;
}

/** The in-app "Reduce motion" switch (html.reduce-motion) next to the system one. */
const hasAppReduceMotion = () => typeof document !== "undefined" && document.documentElement.classList.contains("reduce-motion");

function useAppReduceMotion() {
  const [on, setOn] = useState(hasAppReduceMotion);
  useEffect(() => {
    if (typeof MutationObserver === "undefined" || typeof document === "undefined") return undefined;
    const mo = new MutationObserver(() => setOn(hasAppReduceMotion()));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
    return () => mo.disconnect();
  }, []);
  return on;
}

function useMedia(query) {
  const get = () => (typeof window !== "undefined" && window.matchMedia ? window.matchMedia(query).matches : false);
  const [on, setOn] = useState(get);
  useEffect(() => {
    if (typeof window === "undefined" || !window.matchMedia) return undefined;
    const mq = window.matchMedia(query);
    const sync = () => setOn(mq.matches);
    sync();
    mq.addEventListener?.("change", sync);
    return () => mq.removeEventListener?.("change", sync);
  }, [query]);
  return on;
}

function translateMessage(rawMessage, type) {
  // Raw server text (an English phrase, or a { error, errorKey, errorVars } body)
  // still reaches the viewer in their language; already-translated text passes through.
  if (rawMessage && typeof rawMessage === "object" && !Array.isArray(rawMessage) && !rawMessage.$$typeof) {
    return serverMessage(rawMessage, rawMessage.errorKey || rawMessage.error ? "error" : "message");
  }
  if (type !== "presence" && typeof rawMessage === "string") return tRuntime(rawMessage);
  return rawMessage;
}

const ToastCard = forwardRef(function ToastCard({ item, slot, onDismiss, backgrounded, reduce, phone, coarse, remainingStore }, ref) {
  const { id, type, message, meta = {} } = item;
  const tone = toastTone(type, meta);
  const duration = toastDuration(type, meta);
  const subtitle = toastSubtitle(meta);
  const action = hasAction(meta);
  const placement = actionPlacement(meta, type);
  const variant = actionVariant(type, meta);
  const progress = type === "progress" ? progressValue(meta) : null;
  const multi = Boolean(subtitle) || (typeof message === "string" && message.length > 46);
  const clickable = !action && typeof meta.onOpen === "function";
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const lineRef = useRef(null);
  const countdownRef = useRef(null);
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;

  // One countdown per lifetime (`seq` changes when a duplicate refreshes the card or a
  // progress toast finishes). The remaining time survives being folded into "+N".
  // A layout effect on purpose, declared before the start / pause effect below: React
  // runs layout effects before passive ones, so with useEffect the start effect found no
  // countdown on mount (or the old, stopped one after a refresh) and the newest card
  // never counted down ("takılı bildirim", toastLifetime.selftest.mjs).
  useLayoutEffect(() => {
    const key = `${id}:${item.seq || 0}`;
    const left = remainingStore.get(key);
    const resume = left != null && left > 0 && left < duration;
    remainingStore.delete(key);
    const cd = createCountdown(resume ? left : duration, () => dismissRef.current(id));
    countdownRef.current = { cd, key, total: duration };
    return () => {
      const cur = countdownRef.current;
      if (cur && cur.key === key && !cur.cd.done) remainingStore.set(key, cur.cd.remaining);
      cur?.cd.stop();
    };
  }, [id, item.seq, duration, remainingStore]);

  const running = shouldRun({ visible: true, hovered, focused, backgrounded, duration });

  // Countdown + time line. The line is a transform transition (not a CSS animation),
  // so the idle / background animation pause never freezes it while the timer runs.
  // A card React moves in the DOM (a new toast on top, one folded into "+N") loses its
  // running transition and jumps to the end, so the line is re-laid from the timer on
  // every slot change, before paint.
  useLayoutEffect(() => {
    const cur = countdownRef.current;
    if (!cur) return;
    const line = lineRef.current;
    const frac = cur.total > 0 ? Math.max(0, Math.min(1, cur.cd.remaining / cur.total)) : 1;
    if (running) cur.cd.start(); else cur.cd.pause();
    if (!line) return;
    if (reduce || !(cur.total > 0)) {
      line.style.transition = "none";
      line.style.transform = "scaleX(1)";
      return;
    }
    line.style.transition = "none";
    line.style.transform = `scaleX(${frac})`;
    if (running) {
      // Commit the start value, then run to 0 over what is left.
      void line.getBoundingClientRect();
      line.style.transition = `transform ${Math.round(cur.cd.remaining)}ms linear`;
      line.style.transform = "scaleX(0)";
    }
  }, [running, reduce, item.seq, duration, slot]);

  const Icon = meta.icon || ICONS[type] || Info;
  const ActionIcon = meta.actionIcon || ACTION_ICONS[meta.action] || (type === "presence" ? MessageSquare : null);
  const closeLabel = meta.dismissLabel || tRuntime("toast2.close");
  const actionLabel = meta.actionLabel || (type === "presence" && typeof meta.onOpen === "function" ? tRuntime("toast2.message") : null);
  const showAction = Boolean(actionLabel && typeof meta.onOpen === "function");
  const run = () => { onDismiss(id); meta.onOpen?.(); };
  const role = toastRole(type);

  const actionBtn = showAction ? (
    <button
      type="button"
      className={`t2-act is-${variant}`}
      onClick={run}
    >
      {ActionIcon ? <ActionIcon size={15} aria-hidden /> : null}
      <span>{actionLabel}</span>
    </button>
  ) : null;

  const user = meta.user || null;
  const name = type === "presence" ? (meta.name || message) : null;
  const lead = meta.leading ? (
    <span className="t2-lead">{meta.leading}</span>
  ) : type === "presence" ? (
    <span className="t2-av">
      <Avatar name={name} size={34} user={user} animate="always" />
      <StatusBadge status="online" />
    </span>
  ) : (
    <span className="t2-ic" aria-hidden>
      <Icon size={19} />
    </span>
  );

  const title = type === "presence" ? name : message;
  const sub = type === "presence" ? (subtitle || tRuntime("Online")) : subtitle;

  const motionProps = reduce
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0, transition: FADE }, transition: FADE }
    : {
        initial: { opacity: 0, x: 24, scale: 0.97 },
        animate: { opacity: 1, x: 0, y: 0, scale: 1 },
        exit: phone
          ? { opacity: 0, y: -24, transition: { duration: 0.18, ease: [0.4, 0, 1, 1] } }
          : { opacity: 0, x: 32, transition: { duration: 0.18, ease: [0.4, 0, 1, 1] } },
        transition: { ...ENTER_SPRING, layout: LAYOUT_TWEEN },
        layout: "position",
      };
  const axis = phone ? "y" : "x";
  const dragProps = coarse && !reduce
    ? {
        drag: axis,
        dragSnapToOrigin: true,
        dragElastic: axis === "y" ? { top: 1, bottom: 0.1 } : { left: 0.1, right: 1 },
        dragConstraints: { left: 0, right: 0, top: 0, bottom: 0 },
        onDragEnd: (_e, info) => {
          if (swipeDismisses({ offset: info.offset[axis], velocity: info.velocity[axis], axis })) onDismiss(id);
        },
      }
    : {};

  return (
    <motion.div
      ref={ref}
      {...motionProps}
      {...dragProps}
      className={`t2 t2-k-${tone} t2-t-${normalizeKind(type)}${multi ? " is-multi" : ""}${clickable ? " is-clickable" : ""}${showAction && placement === "below" ? " has-act-below" : ""}${meta.className ? ` ${meta.className}` : ""}`}
      role={role}
      aria-live={role === "alert" ? "assertive" : "polite"}
      aria-atomic="true"
      data-toast-id={id}
      data-testid={meta.testId || undefined}
      data-kind={normalizeKind(type)}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false); }}
      onKeyDown={(e) => {
        if (e.key === "Escape") { e.stopPropagation(); e.preventDefault(); onDismiss(id); }
      }}
    >
      {lead}
      <span className="t2-txt">
        {clickable ? (
          <button type="button" className="t2-title t2-open" onClick={run}>{title}</button>
        ) : (
          <span className="t2-title">{title}</span>
        )}
        {sub ? <span className="t2-sub">{sub}</span> : null}
        {type === "progress" ? (
          <span
            className={`t2-prog${progress == null ? " is-indeterminate" : ""}`}
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={progress == null ? undefined : Math.round(progress * 100)}
          >
            <i style={progress == null ? undefined : { transform: `scaleX(${progress})` }} />
          </span>
        ) : null}
        {placement === "below" ? actionBtn : null}
      </span>
      {placement === "inline" ? actionBtn : null}
      <button type="button" className="t2-x" aria-label={closeLabel} onClick={() => onDismiss(id)}>
        <X size={15} aria-hidden />
      </button>
      {duration > 0 ? <span className="t2-time" ref={lineRef} aria-hidden /> : null}
    </motion.div>
  );
});

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const [expanded, setExpanded] = useState(false);
  const backgrounded = useBackgrounded();
  const systemReduce = useReducedMotion();
  const appReduce = useAppReduceMotion();
  const reduce = Boolean(systemReduce || appReduce);
  const phone = useMedia("(max-width: 600px)");
  const coarse = useMedia("(pointer: coarse)");
  const remainingStore = useMemo(() => new Map(), []);

  const dismiss = useCallback((id) => {
    setToasts((prev) => {
      const next = (prev || []).filter((x) => x.id !== id);
      return next.length === prev.length ? prev : next;
    });
  }, []);

  const pushWeb = useCallback((message, t, meta, id) => {
    const item = { id, message, type: t, meta: meta || {}, seq: 0, createdAt: Date.now() };
    let outId = id;
    setToasts((prev) => {
      const res = enqueue(prev, item);
      outId = res.id;
      return res.list;
    });
    return outId;
  }, []);

  const push = useCallback((rawMessage, type = "info", meta = null) => {
    const t = normalizeKind(type);
    const message = translateMessage(rawMessage, t);
    const id = meta?.id || newId();
    // iPhone / Android app: an error / warning / success toast ticks by its kind
    // (collapses with the screen's own outcome haptic; web and desktop never tick).
    hapticForToast(t);
    // 3.0.0 (#07): on iOS a friend coming online is the native glass capsule;
    // the web card is only the fallback (older builds, plugin missing).
    if (t === "presence" && nativeToastSupported()) {
      showPresenceCapsule({ name: meta?.name || message, user: meta?.user || null, locale: getLocale() })
        .then((shown) => { if (!shown) pushWeb(message, t, meta, id); })
        .catch(() => pushWeb(message, t, meta, id));
      return id;
    }
    return pushWeb(message, t, meta, id);
  }, [pushWeb]);

  const update = useCallback((id, patch) => {
    if (!id || !patch) return;
    const next = { ...patch };
    if (Object.prototype.hasOwnProperty.call(next, "message")) next.message = translateMessage(next.message, next.type || "info");
    setToasts((prev) => patchToast(prev, id, next));
  }, []);

  useEffect(() => registerToastHandlers({ show: push, update, dismiss }), [push, update, dismiss]);

  // Stable value: every toast shown / dismissed must not re-render each consumer
  // (every message bubble reads useToast()).
  const api = useMemo(() => ({ toast: push, update, dismiss }), [push, update, dismiss]);

  useEffect(() => {
    if (!import.meta.env.DEV) return undefined;
    const onQa = (event) => {
      const detail = event?.detail || {};
      if (!detail.message) return;
      push(detail.message, detail.type || "info", detail.meta || null);
    };
    window.addEventListener("descall:glass-qa-toast", onQa);
    return () => window.removeEventListener("descall:glass-qa-toast", onQa);
  }, [push]);

  // The stack sits 12 px under the chat header pills. A top banner (notification
  // permission) moves the app down, so the fixed CSS top would cover the pills:
  // measure them whenever toasts are shown and on resize.
  const stackRef = useRef(null);
  const hasToasts = toasts.length > 0;
  useLayoutEffect(() => {
    const el = stackRef.current;
    if (!el || !hasToasts || typeof window === "undefined") return undefined;
    const vis = (node) => {
      if (!node) return null;
      const r = node.getBoundingClientRect();
      return r.width > 0 && r.height > 0 ? r : null;
    };
    // Read the laid-out box right after clearing top / width: a transition (the global
    // reduce-motion 0.01ms one included) would hand back the previous width.
    el.style.setProperty("transition", "none", "important");
    const place = () => {
      el.style.top = "";
      el.style.width = "";
      const header = [...document.querySelectorAll(".main-panel .header-right")].map(vis).find(Boolean);
      const banner = vis(document.querySelector(".app-notif-banner"));
      const cssTop = parseFloat(getComputedStyle(el).top) || 84;
      const top = stackTopFor({
        headerBottom: header ? header.bottom : null,
        bannerBottom: banner ? banner.bottom : null,
        cssTop,
        viewport: window.innerHeight,
      });
      if (top != null) el.style.top = `${top}px`;
      // Never on an open dialog's own buttons: step beside it (or above it) when there is room.
      const dialog = [...document.querySelectorAll('[role="dialog"][aria-modal="true"], [role="alertdialog"][aria-modal="true"]')]
        .filter((d) => !el.contains(d))
        .map(vis)
        .filter(Boolean)
        .pop();
      if (!dialog) return;
      const box = el.getBoundingClientRect();
      const dodge = stackDodge({
        dialog,
        stack: { top: box.top, height: box.height, width: box.width, right: window.innerWidth - box.right },
        viewport: { w: window.innerWidth, h: window.innerHeight },
      });
      if (dodge?.width) el.style.width = `${dodge.width}px`;
      else if (dodge?.top != null) el.style.top = `${dodge.top}px`;
    };
    let timer = 0;
    // Dialogs open, animate in and change size (a form step to its done step) while a
    // toast is up: place again after the DOM settles.
    const later = (records) => {
      if (timer || (records && records.every((r) => el.contains(r.target)))) return;
      timer = window.setTimeout(() => { timer = 0; place(); }, 260);
    };
    place();
    window.addEventListener("resize", place);
    const mo = typeof MutationObserver === "function" ? new MutationObserver(later) : null;
    mo?.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["style", "class"] });
    return () => {
      window.removeEventListener("resize", place);
      window.clearTimeout(timer);
      timer = 0;
      mo?.disconnect();
    };
  }, [hasToasts, toasts.length]);

  const { visible, more } = layoutStack(toasts, { expanded });
  useEffect(() => {
    if (expanded && toasts.length <= 3) setExpanded(false);
  }, [expanded, toasts.length]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <section
        ref={stackRef}
        className={`t2-stack${expanded ? " is-expanded" : ""}`}
        aria-label={tRuntime("toast2.region")}
        data-count={toasts.length}
      >
        <AnimatePresence initial={false} mode="popLayout">
          {visible.map((item, index) => (
            <ToastCard
              key={item.id}
              item={item}
              slot={`${index}/${visible.length}`}
              onDismiss={dismiss}
              backgrounded={backgrounded}
              reduce={reduce}
              phone={phone}
              coarse={coarse}
              remainingStore={remainingStore}
            />
          ))}
          {more > 0 || expanded ? (
            <motion.button
              key="t2-more"
              type="button"
              layout={reduce ? false : "position"}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0, transition: FADE }}
              transition={reduce ? FADE : { duration: 0.18, layout: LAYOUT_TWEEN }}
              className="t2-more"
              aria-expanded={expanded}
              onClick={() => setExpanded((v) => !v)}
            >
              {expanded ? tRuntime("toast2.less") : tRuntime("toast2.more", { n: more })}
            </motion.button>
          ) : null}
        </AnimatePresence>
      </section>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) return { toast: () => {}, update: () => {}, dismiss: () => {} };
  return ctx;
}
