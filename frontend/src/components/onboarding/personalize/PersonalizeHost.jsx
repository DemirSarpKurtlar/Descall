/**
 * Opens "Deneyimini kişiselleştir" (PersonalizeFlow) by itself once per account, and whenever
 * Ayarlar › Gizlilik › İlgi alanların asks for it (window event `descall:open-personalize`).
 * Mounted by OnboardingProvider.
 *
 * By itself (the server decides, GET .auto / .autoKind):
 *   new     first 24 h after sign-up, never answered: opens as soon as the app is calm
 *   legacy  an older account that never saw it (owner ask, 17 Dec 2026): after
 *           LEGACY_DELAY_MS of a calm app the small invite card comes first (owner pick
 *           draft D, 18 Dec 2026, PersonalizeInvite): "Başla" opens the flow, "Şimdi değil"
 *           brings the card back once, 7 days later (the server keeps the date), then never
 * Calm = no call (ringing included), no other dialog, window visible, not typing
 * (calmToOpen). Before opening, POST /claim marks it on the server, so another device or tab
 * never opens it again; claimed:false = someone else already showed it. Once the server
 * says "not pending" this browser stops asking (settledKey in localStorage: "1" = never, a
 * time = ask again after it, settleValue / isSettled).
 * An older backend (no autoKind in the answer, no /claim) keeps the old behaviour: the flow
 * opens directly, once per session.
 */
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { claimPersonalize, getPersonalize, personalizeInvite } from "../../../api/interestServers";
import { autoSeenKey, calmToOpen, isSettled, OTHER_DIALOG_SELECTOR, settledKey, settleValue, CHANGED_EVENT, LEGACY_DELAY_MS, OPEN_EVENT } from "../../../lib/interestServers";
import { getVoiceBusy, subscribeVoiceBusy } from "../../../lib/voiceBusy";

const PersonalizeFlow = lazy(() => import("./PersonalizeFlow"));
const PersonalizeInvite = lazy(() => import("./PersonalizeInvite"));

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
function setFlag(kind, key, value = "1") {
  try {
    store(kind)?.setItem(key, value);
  } catch {
    /* private mode */
  }
}
function settled(meId) {
  try {
    return isSettled(store("local")?.getItem(settledKey(meId)));
  } catch {
    return false;
  }
}

function appIsCalm() {
  if (typeof document === "undefined") return false;
  const a = document.activeElement;
  const typing = Boolean(a && (a.tagName === "TEXTAREA" || a.isContentEditable || (a.tagName === "INPUT" && a.type === "text")) && String(a.value ?? a.textContent ?? "").trim());
  return calmToOpen({
    voiceBusy: getVoiceBusy(),
    hidden: document.visibilityState === "hidden",
    modalOpen: Boolean(document.querySelector(OTHER_DIALOG_SELECTOR)),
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

/** `legacyDelayMs`: test seam (e2e harness), the calm wait before an older account's invite. */
export default function PersonalizeHost({ meId, ready, inWindow, isMobile, onJoined, onHome, onClosed, legacyDelayMs = LEGACY_DELAY_MS }) {
  const [open, setOpen] = useState(null); // GET answer while open
  const [invite, setInvite] = useState(null); // GET answer while the invite card shows
  const asked = useRef(false);

  // Automatic: once per account (claimed on the server), checked once per browser session.
  useEffect(() => {
    if (!meId || !ready || asked.current) return undefined;
    if (flag("session", autoSeenKey(meId)) || settled(meId)) return undefined;
    asked.current = true;
    const ctl = new AbortController();
    (async () => {
      try {
        const res = await getPersonalize({ suggestions: false });
        if (ctl.signal.aborted || !res?.ready) return;
        if (!res.auto) {
          // Answered, skipped, cleared, or the invite card waits for its date.
          if (res.status && res.status !== "pending") setFlag("local", settledKey(meId), settleValue(res.inviteNextAt));
          return;
        }
        if (!res.available) return;
        setFlag("session", autoSeenKey(meId));
        const legacy = res.autoKind === "legacy";
        const calm = await waitForCalm(legacy ? legacyDelayMs : 0, ctl.signal);
        if (!calm) return;
        // Older backend: no claim route; it only ever says auto for a brand-new account.
        if (!("autoKind" in res)) {
          setOpen({ ...res, status: "pending" });
          return;
        }
        const claim = await claimPersonalize();
        if (ctl.signal.aborted) return;
        setFlag("local", settledKey(meId), settleValue(claim?.nextAt));
        if (!claim?.claimed) return;
        if (claim.invite ?? legacy) setInvite({ ...res, status: "pending" });
        else setOpen({ ...res, status: "pending" });
      } catch {
        /* never blocks the app; the next session asks again */
      }
    })();
    return () => ctl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meId, ready]);

  const startFromInvite = useCallback(() => {
    const res = invite;
    setInvite(null);
    if (!res) return;
    setFlag("local", settledKey(meId), "1");
    personalizeInvite("start").catch(() => null);
    setOpen(res);
  }, [invite, meId]);

  const laterFromInvite = useCallback(() => {
    setInvite(null);
    personalizeInvite("later")
      .then((r) => setFlag("local", settledKey(meId), settleValue(r?.nextAt)))
      .catch(() => null);
  }, [meId]);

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

  if (invite && !open) {
    return (
      <Suspense fallback={null}>
        <PersonalizeInvite isMobile={isMobile} onStart={startFromInvite} onLater={laterFromInvite} />
      </Suspense>
    );
  }
  if (!open) return null;
  return (
    <Suspense fallback={null}>
      <PersonalizeFlow initial={open} isMobile={isMobile} firstWeek={Boolean(inWindow)} onClose={close} onJoined={onJoined} onHome={onHome} />
    </Suspense>
  );
}
