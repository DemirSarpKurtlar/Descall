/**
 * Opens "Deneyimini kişiselleştir" (PersonalizeFlow) by itself once for a new account
 * (server decides: `auto` = first 24 h after sign-up, never answered), and whenever
 * Ayarlar › Gizlilik › İlgi alanların asks for it (window event `descall:open-personalize`).
 * Mounted by OnboardingProvider. Old accounts never get a request from here unless they
 * open it themselves (the dashboard window `inWindow` gates the automatic check).
 */
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { getPersonalize } from "../../../api/interestServers";
import { autoSeenKey, CHANGED_EVENT, OPEN_EVENT } from "../../../lib/interestServers";

const PersonalizeFlow = lazy(() => import("./PersonalizeFlow"));

function seen(userId) {
  try {
    return window.sessionStorage.getItem(autoSeenKey(userId)) === "1";
  } catch {
    return false;
  }
}
function markSeen(userId) {
  try {
    window.sessionStorage.setItem(autoSeenKey(userId), "1");
  } catch {
    /* private mode */
  }
}

export default function PersonalizeHost({ meId, inWindow, isMobile, onJoined, onHome, onClosed }) {
  const [open, setOpen] = useState(null); // GET answer while open
  const asked = useRef(false);

  // Automatic: once per account and browser session, only inside the dashboard window.
  useEffect(() => {
    if (!meId || !inWindow || asked.current || seen(meId)) return undefined;
    asked.current = true;
    let alive = true;
    getPersonalize({ suggestions: false })
      .then((res) => {
        if (!alive || !res?.ready || !res.auto || !res.available) return;
        markSeen(meId);
        setOpen(res);
      })
      .catch(() => null);
    return () => {
      alive = false;
    };
  }, [meId, inWindow]);

  // From Settings.
  useEffect(() => {
    const onOpen = () => {
      getPersonalize({ suggestions: false })
        .then((res) => {
          if (res?.ready && res.available) setOpen(res);
        })
        .catch(() => null);
    };
    window.addEventListener(OPEN_EVENT, onOpen);
    return () => window.removeEventListener(OPEN_EVENT, onOpen);
  }, []);

  const close = useCallback(
    (result) => {
      setOpen(null);
      onClosed?.(result);
      try {
        window.dispatchEvent(new CustomEvent(CHANGED_EVENT));
      } catch {
        /* no window */
      }
    },
    [onClosed]
  );

  if (!open) return null;
  return (
    <Suspense fallback={null}>
      <PersonalizeFlow initial={open} isMobile={isMobile} onClose={close} onJoined={onJoined} onHome={onHome} />
    </Suspense>
  );
}
