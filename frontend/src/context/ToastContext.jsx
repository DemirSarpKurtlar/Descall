import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { CheckCircle2, AlertTriangle, Info, XCircle, X } from "../components/ui/Icon.jsx";
import { Avatar } from "../components/ui/Avatar";
import StatusBadge from "../components/ui/StatusBadge";
import { nativeToastSupported, showPresenceCapsule } from "../lib/nativeToast.js";
import { getLocale, t as tRuntime } from "../i18n/runtime.js";
import { serverMessage } from "../i18n/serverText.js";
import { SPRINGS, framerSpring } from "../lib/fluid/springs";
import "../styles/presence-toast.css";

// Motion phase 3: a toast slides in from below with the everyday spring, the
// others glide to their new place (layout, transform only) when one leaves,
// and a dismissed toast slides out to the right. Reduce motion leaves only the
// fades (ReducedMotionConfig).
const TOAST_SPRING = framerSpring(SPRINGS.default);
const TOAST_IN = { opacity: 0, y: 16, scale: 0.96 };
const TOAST_SHOWN = { opacity: 1, y: 0, scale: 1 };
const TOAST_OUT = { opacity: 0, x: 40, transition: { duration: 0.2, ease: [0.4, 0, 1, 1] } };

const ToastContext = createContext(null);

const ICONS = {
  info: Info,
  success: CheckCircle2,
  error: XCircle,
  warning: AlertTriangle,
};

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);

  const dismiss = useCallback((id) => {
    setToasts((prev) => (prev || []).filter((x) => x.id !== id));
  }, []);

  const pushWeb = useCallback((message, t, meta) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
    setToasts((prev) => [...prev, { id, message, type: t, meta }]);
    const duration = meta && Object.prototype.hasOwnProperty.call(meta, "duration")
      ? meta.duration
      : (t === "presence" ? 4500 : 4000);
    if (duration && duration > 0) {
      setTimeout(() => {
        setToasts((prev) => (prev || []).filter((x) => x.id !== id));
      }, duration);
    }
  }, []);

  const push = useCallback((rawMessage, type = "info", meta = null) => {
    // Raw server text (an English phrase, or a { error, errorKey, errorVars } body)
    // still reaches the viewer in their language; already-translated text passes through.
    const message =
      rawMessage && typeof rawMessage === "object" && !Array.isArray(rawMessage) && !rawMessage.$$typeof
        ? serverMessage(rawMessage, rawMessage.errorKey || rawMessage.error ? "error" : "message")
        : type !== "presence" && typeof rawMessage === "string"
          ? tRuntime(rawMessage)
          : rawMessage;
    const allowed = ["info", "success", "error", "warning", "presence"];
    const t = allowed.includes(type) ? type : "info";
    // 3.0.0 (#07): on iOS a friend coming online is the native glass capsule;
    // the web card is only the fallback (older builds, plugin missing).
    if (t === "presence" && nativeToastSupported()) {
      showPresenceCapsule({ name: meta?.name || message, user: meta?.user || null, locale: getLocale() })
        .then((shown) => { if (!shown) pushWeb(message, t, meta); })
        .catch(() => pushWeb(message, t, meta));
      return;
    }
    pushWeb(message, t, meta);
  }, [pushWeb]);

  // Stable value: every toast shown / dismissed must not re-render each consumer
  // (every message bubble reads useToast()).
  const api = useMemo(() => ({ toast: push }), [push]);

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

  return (
    <ToastContext.Provider value={api}>
      {children}
      {/* Friend came online (3.1.2): its own stack, top right under the chat
          header pills, in the theme's glass (styles/presence-toast.css). */}
      <div className="presence-toasts" aria-live="polite">
        <AnimatePresence initial={false}>
          {toasts.filter((t) => t.type === "presence").map((t) => {
            const user = t.meta?.user || null;
            const name = t.meta?.name || t.message;
            const open = t.meta?.onOpen;
            return (
              <motion.div
                key={t.id}
                layout
                className={`presence-toast${open ? " is-actionable" : ""}`}
                initial={{ opacity: 0, y: -8, scale: 0.97 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.98, transition: { duration: 0.16 } }}
                transition={{ type: "spring", stiffness: 520, damping: 34 }}
              >
                <button
                  type="button"
                  className="presence-toast-main"
                  disabled={!open}
                  onClick={() => { dismiss(t.id); open?.(); }}
                >
                  <span className="presence-toast-av">
                    <Avatar name={name} size={32} user={user} animate="always" />
                    <StatusBadge status="online" />
                  </span>
                  <span className="presence-toast-copy">
                    <b>{name}</b>
                    <span>{t.meta?.subtitle || tRuntime("Online")}</span>
                  </span>
                </button>
                <button type="button" className="presence-toast-x" aria-label={t.meta?.dismissLabel || tRuntime("Dismiss")} onClick={() => dismiss(t.id)}>
                  <X size={13} />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
      <div className="toast-stack" aria-live="polite">
        <AnimatePresence mode="popLayout">
          {toasts.filter((t) => t.type !== "presence").map((t) => {
            const Icon = t.meta?.icon || ICONS[t.type] || Info;
            return (
              <motion.div
                key={t.id}
                layout="position"
                className={`toast-item toast-${t.type}${t.meta?.onOpen ? " is-actionable" : ""}`}
                initial={TOAST_IN}
                animate={TOAST_SHOWN}
                exit={TOAST_OUT}
                transition={TOAST_SPRING}
              >
                <Icon size={18} className="toast-icon" aria-hidden />
                {t.meta?.onOpen && t.meta?.actionLabel ? (
                  // UI audit #66: a toast with a named action ("İzin ver") shows it as a button.
                  <>
                    <div className="toast-body">{t.message}</div>
                    <button
                      type="button"
                      className="toast-action"
                      onClick={() => { dismiss(t.id); t.meta.onOpen(); }}
                    >
                      {t.meta.actionLabel}
                    </button>
                  </>
                ) : t.meta?.onOpen ? (
                  // 3.7.14: a toast with an action (feedback reply) opens it on click.
                  <button
                    type="button"
                    className="toast-body toast-open"
                    onClick={() => { dismiss(t.id); t.meta.onOpen(); }}
                  >
                    {t.message}
                  </button>
                ) : (
                  <div className="toast-body">{t.message}</div>
                )}
                <button
                  type="button"
                  className="toast-dismiss"
                  aria-label={tRuntime("Dismiss")}
                  onClick={() => dismiss(t.id)}
                >
                  <X size={14} />
                </button>
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) return { toast: () => {} };
  return ctx;
}
