/**
 * Phone connection pill (lib/connectionPill.js): a glass capsule that says
 * "You're offline" / "Reconnecting…" once the link has been down for a moment
 * and "Back online" briefly after it returns. Phone layout from AppLayout; on
 * desktop / web ChatPanel puts it above the composer (className "in-composer");
 * styles/connection-pill.css places it above the tab bar on the lists and
 * under the header inside a conversation.
 */
import { useEffect, useRef, useState } from "react";
import { WifiOff, RefreshCw, Check } from "../ui/Icon.jsx";
import { useT } from "../../context/LocaleContext";
import { CONNECTION_PILL_TEXT, connectionPillKind, nextConnectionPill } from "../../lib/connectionPill.js";
import "../../styles/connection-pill.css";

function readOnline() {
  try {
    return typeof navigator === "undefined" || navigator.onLine !== false;
  } catch {
    return true;
  }
}

const ICONS = { offline: WifiOff, reconnecting: RefreshCw, back: Check };

export default function ConnectionPill({ connected = false, className = "" }) {
  const t = useT();
  const [online, setOnline] = useState(readOnline);
  const everConnected = useRef(false);
  if (connected) everConnected.current = true;

  useEffect(() => {
    const sync = () => setOnline(readOnline());
    window.addEventListener("online", sync);
    window.addEventListener("offline", sync);
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  const kind = connectionPillKind({ online, connected, everConnected: everConnected.current });
  const [shown, setShown] = useState(null);
  const [tick, setTick] = useState(0);
  const downSince = useRef(0);
  const backSince = useRef(0);

  useEffect(() => {
    const now = Date.now();
    if (kind) {
      if (!downSince.current) downSince.current = now;
    } else {
      downSince.current = 0;
    }
    const next = nextConnectionPill({
      shown,
      kind,
      downForMs: downSince.current ? now - downSince.current : 0,
      sinceBackMs: backSince.current ? now - backSince.current : 0,
    });
    if (next.shown === "back" && shown !== "back") backSince.current = now;
    if (next.shown !== "back") backSince.current = 0;
    if (next.shown !== shown) setShown(next.shown);
    if (next.wait == null) return undefined;
    const id = window.setTimeout(() => setTick((n) => n + 1), Math.max(0, next.wait));
    return () => window.clearTimeout(id);
  }, [kind, shown, tick]);

  // Keep the last label through the fade-out.
  const [label, setLabel] = useState(null);
  useEffect(() => {
    if (shown) setLabel(shown);
  }, [shown]);

  const view = shown || label;
  const Icon = view ? ICONS[view] : null;
  return (
    <div
      className={`conn-pill${className ? ` ${className}` : ""}${shown ? " is-on" : ""}${view ? ` is-${view}` : ""}`}
      role="status"
      aria-live="polite"
      aria-hidden={shown ? undefined : "true"}
      data-conn={shown || "none"}
    >
      {view ? (
        <>
          <span className="conn-pill-icon" aria-hidden="true">
            <Icon size={14} strokeWidth={2.2} />
          </span>
          <span className="conn-pill-text">{t(CONNECTION_PILL_TEXT[view])}</span>
        </>
      ) : null}
    </div>
  );
}
