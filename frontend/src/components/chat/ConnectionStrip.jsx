import { useEffect, useRef, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "framer-motion";
import { useT } from "../../context/LocaleContext";
import { CheckCircle2, RefreshCw, WifiOff } from "../ui/Icon.jsx";
import { connectionStripPhase, CONN_LOST_DELAY_MS, CONN_BACK_MS } from "../../lib/connectionStrip.js";

/**
 * A pill above the composer while the realtime connection is down: "No internet
 * connection" (the device is offline) or "Connection lost, reconnecting…", then
 * "Reconnected" for a moment. Short blips (under CONN_LOST_DELAY_MS) show
 * nothing, and the sign-in socket's first connect never shows it.
 */
export default function ConnectionStrip({ socket }) {
  const t = useT();
  const [phase, setPhase] = useState("ok");
  const [offline, setOffline] = useState(() => typeof navigator !== "undefined" && navigator.onLine === false);
  const lostTimer = useRef(0);
  const backTimer = useRef(0);
  const phaseRef = useRef("ok");
  const set = (next) => { phaseRef.current = next; setPhase(next); };

  useEffect(() => {
    if (!socket || typeof socket.on !== "function") return undefined;
    const clear = () => { clearTimeout(lostTimer.current); clearTimeout(backTimer.current); };
    const isUp = () => Boolean(socket.connected) && (typeof navigator === "undefined" || navigator.onLine !== false);
    const onDown = (reason) => {
      setOffline(typeof navigator !== "undefined" && navigator.onLine === false);
      // A sign-out closes the socket on purpose: nothing to tell.
      if (reason === "io client disconnect") return;
      clearTimeout(backTimer.current);
      clearTimeout(lostTimer.current);
      lostTimer.current = setTimeout(() => {
        const next = connectionStripPhase(phaseRef.current, { up: isUp() });
        if (next !== phaseRef.current) set(next);
      }, CONN_LOST_DELAY_MS);
    };
    const onUp = () => {
      setOffline(typeof navigator !== "undefined" && navigator.onLine === false);
      if (!isUp()) return;
      clearTimeout(lostTimer.current);
      const next = connectionStripPhase(phaseRef.current, { up: true });
      if (next === phaseRef.current) return;
      set(next);
      if (next === "back") {
        clearTimeout(backTimer.current);
        backTimer.current = setTimeout(() => set("ok"), CONN_BACK_MS);
      }
    };
    const onOffline = () => onDown("offline");
    socket.on("connect", onUp);
    socket.on("disconnect", onDown);
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onUp);
    if (!isUp()) onDown("initial");
    return () => {
      clear();
      socket.off?.("connect", onUp);
      socket.off?.("disconnect", onDown);
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onUp);
    };
  }, [socket]);

  const shown = phase !== "ok";
  const back = phase === "back";
  const Icon = back ? CheckCircle2 : offline ? WifiOff : RefreshCw;
  const label = back ? t("chatx.connBack") : offline ? t("chatx.connOffline") : t("chatx.connReconnecting");
  return (
    <MotionConfig reducedMotion="user">
    <AnimatePresence>
      {shown ? (
        <motion.div
          key="conn"
          className="chat-conn-bar"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: 6 }}
          transition={{ duration: 0.18, ease: [0.2, 0.9, 0.3, 1] }}
        >
          <div
            className={`chat-conn-pill${back ? " is-back" : offline ? " is-offline" : " is-reconnecting"}`}
            role="status"
            aria-live="polite"
            data-testid="chat-conn-strip"
            data-phase={back ? "back" : offline ? "offline" : "reconnecting"}
          >
            <Icon size={15} className={!back && !offline ? "chat-conn-spin" : undefined} aria-hidden="true" />
            <span>{label}</span>
          </div>
        </motion.div>
      ) : null}
    </AnimatePresence>
    </MotionConfig>
  );
}
