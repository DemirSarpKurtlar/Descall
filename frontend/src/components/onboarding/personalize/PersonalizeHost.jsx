/**
 * Opens "Deneyimini kişiselleştir" (PersonalizeFlow) by itself once per account, and whenever
 * Ayarlar › Gizlilik › İlgi alanların asks for it (window event `descall:open-personalize`).
 * Mounted by OnboardingProvider.
 *
 * By itself (the server decides, GET .auto / .autoKind):
 *   new     first 24 h after sign-up, never answered: opens as soon as the app is calm
 *   legacy  an older account that never saw it (owner ask, 17 Dec 2026): opens after
 *           LEGACY_DELAY_MS of a calm app
 * Calm = no call (ringing included), no other dialog, window visible, not typing
 * (calmToOpen). Before opening, POST /claim marks it on the server, so another device or tab
 * never opens it again; claimed:false = someone else already showed it. Once the server
 * says "not pending" this browser stops asking (settledKey in localStorage).
 */
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { claimPersonalize, getPersonalize } from "../../../api/interestServers";
import { autoSeenKey, calmToOpen, settledKey, CHANGED_EVENT, LEGACY_DELAY_MS, OPEN_EVENT } from "../../../lib/interestServers";
import { getVoiceBusy, subscribeVoiceBusy } from "../../../lib/voiceBusy";

const PersonalizeFlow = lazy(() => import("./PersonalizeFlow"));

function store(kind) {
  try {
    return kind === "local" ? window.localStorage : window.sessionStorage;
  } catch {
    return null;
  }
}
function flag(kind, key) {
  try {
    return store(kind)?.getItem(key) === "1";
  } catch {
    return false;
  }
}
function setFlag(kind, key) {
  try {
    store(kind)?.setItem(key, "1");
  } catch {
    /* private mode */
  }
}

function appIsCalm() {
  if (typeof document === "undefined") return false;
  const a = document.activeElement;
  const typing = Boolean(a && (a.tagName === "TEXTAREA" || a.isContentEditable || (a.tagName === "INPUT" && a.type === "text")) && String(a.value ?? a.textContent ?? "").trim());
  return calmToOpen({
    voiceBusy: getVoiceBusy(),
    hidden: document.visibilityState === "hidden",
    modalOpen: Boolean(document.querySelector('[aria-modal="true"], [role="alertdialog"]')),
    typing,
  });
}

/** Resolves once the app has been calm for `ms` in a row (checked every 2 s); never while in a call. */
function waitForCalm(ms, signal) {
  return new Promise((resolve) => {
    let calmSince = 0;
    let timer = 0;
    const tick = () => {
      if (signal.aborted) return;
      if (appIsCalm()) {
        if (!calmSince) calmSince = Date.now();
        if (Date.now() - calmSince >= ms) {
          off();
          resolve(true);
          return;
        }
      } else calmSince = 0;
      timer = window.setTimeout(tick, 2000);
    };
    // A call starting resets the clock at once.
    const off = subscribeVoiceBusy((busy) => {
      if (busy) calmSince = 0;
    });
    signal.addEventListener("abort", () => {
      window.clearTimeout(timer);
      off();
      resolve(false);
    });
    tick();
  });
}

export default function PersonalizeHost({ meId, ready, inWindow, isMobile, onJoined, onHome, onClosed }) {
  const [open, setOpen] = useState(null); // GET answer while open
  const asked = useRef(false);

  // Automatic: once per account (claimed on the server), checked once per browser session.
  useEffect(() => {
    if (!meId || !ready || asked.current) return undefined;
    if (flag("session", autoSeenKey(meId)) || flag("local", settledKey(meId))) return undefined;
    asked.current = true;
    const ctl = new AbortController();
    (async () => {
      try {
        const res = await getPersonalize({ suggestions: false });
        if (ctl.signal.aborted || !res?.ready) return;
        if (res.status && res.status !== "pending") {
          setFlag("local", settledKey(meId));
          return;
        }
        if (!res.auto || !res.available) return;
        setFlag("session", autoSeenKey(meId));
        const calm = await waitForCalm(res.autoKind === "legacy" ? LEGACY_DELAY_MS : 0, ctl.signal);
        if (!calm) return;
        const claim = await claimPersonalize();
        if (ctl.signal.aborted) return;
        setFlag("local", settledKey(meId));
        if (claim?.claimed) setOpen({ ...res, status: "pending" });
      } catch {
        /* never blocks the app; the next session asks again */
      }
    })();
    return () => ctl.abort();
  }, [meId, ready]);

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
      <PersonalizeFlow initial={open} isMobile={isMobile} firstWeek={Boolean(inWindow)} onClose={close} onJoined={onJoined} onHome={onHome} />
    </Suspense>
  );
}
