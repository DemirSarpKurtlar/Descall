/**
 * Mounted once in App.jsx (lazy, signed in): opens the Günlük çark window on
 * openDailyWheel() (window event, buffered until this chunk loaded) and on the deep link
 * /?wheel=1 (the "Günlük çarkın hazır" push). Phone layout under 769 px.
 */
import { useEffect, useState } from "react";
import { OPEN_EVENT, takePendingWheelOpen } from "../../../lib/dailyWheelStore.js";
import DailyWheelDialog from "./DailyWheelDialog.jsx";

function isPhone() {
  try {
    return window.matchMedia("(max-width: 768px)").matches;
  } catch {
    return false;
  }
}

export default function DailyWheelHost({ me, onNavigate }) {
  const [open, setOpen] = useState(null);
  const [phone, setPhone] = useState(isPhone);

  useEffect(() => {
    const onOpen = (e) => {
      takePendingWheelOpen();
      setPhone(isPhone());
      setOpen({ tab: e?.detail?.tab || "odds", at: Date.now() });
    };
    window.addEventListener(OPEN_EVENT, onOpen);
    const pending = takePendingWheelOpen();
    if (pending) setOpen({ tab: pending.tab, at: Date.now() });
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.get("wheel") === "1") {
        url.searchParams.delete("wheel");
        window.history.replaceState(window.history.state, "", url.pathname + (url.search || "") + url.hash);
        setOpen({ tab: "odds", at: Date.now() });
      }
    } catch {
      /* no URL */
    }
    let mq = null;
    const onMq = () => setPhone(isPhone());
    try {
      mq = window.matchMedia("(max-width: 768px)");
      mq.addEventListener?.("change", onMq);
    } catch {
      mq = null;
    }
    return () => {
      window.removeEventListener(OPEN_EVENT, onOpen);
      mq?.removeEventListener?.("change", onMq);
    };
  }, []);

  if (!open) return null;
  return <DailyWheelDialog key={open.at} open phone={phone} initialTab={open.tab} me={me} onNavigate={onNavigate} onClose={() => setOpen(null)} />;
}
