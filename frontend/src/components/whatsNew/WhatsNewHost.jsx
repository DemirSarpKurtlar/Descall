/*
 * Tauri only (App.jsx mounts this lazily when isTauriShell()). After an update it opens
 * WhatsNewDialog with the new version and every skipped version; Settings > Desktop app >
 * Release notes opens it with WN_OPEN_EVENT. Rules and storage keys: lib/whatsNew.js.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import WhatsNewDialog from "./WhatsNewDialog.jsx";
import { WHATS_NEW_NOTES } from "../../whatsNew/notes.js";
import { WN_LEGACY_SEEN_KEY, WN_OPEN_EVENT, WN_SEEN_KEY, bootDecision, parseVersion } from "../../lib/whatsNew.js";
import pkg from "../../../package.json";

/** First open waits for the window to be visible and the boot to settle. */
const SHOW_DELAY_MS = 1500;

function read(key) {
  try {
    return localStorage.getItem(key) || "";
  } catch {
    return "";
  }
}

function write(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* private mode / quota: the dialog may show once more, nothing breaks */
  }
}

async function appVersion() {
  try {
    const v = await window.electronAPI?.getVersion?.();
    if (parseVersion(v)) return String(v).replace(/^v/i, "");
  } catch {
    /* fall through */
  }
  const boot = window.__DESCALL_BOOT__?.version;
  if (parseVersion(boot)) return String(boot).replace(/^v/i, "");
  return String(pkg?.version || "");
}

export default function WhatsNewHost() {
  const [state, setState] = useState(null); // { mode, from, to, current, initial, markSeen }
  const versionRef = useRef("");

  useEffect(() => {
    let cancelled = false;
    let timer = null;
    let onVisible = null;
    (async () => {
      const current = await appVersion();
      if (cancelled) return;
      versionRef.current = current;
      const d = bootDecision({ seen: read(WN_SEEN_KEY), legacy: read(WN_LEGACY_SEEN_KEY), current, notes: WHATS_NEW_NOTES });
      if (!d.show) {
        if (d.markSeen) write(WN_SEEN_KEY, d.markSeen);
        return;
      }
      const open = () => {
        if (cancelled) return;
        setState((prev) => prev || { mode: "update", from: d.from, to: d.to, current, initial: d.to, markSeen: d.markSeen });
      };
      const arm = () => {
        timer = setTimeout(open, SHOW_DELAY_MS);
      };
      if (typeof document !== "undefined" && document.hidden) {
        onVisible = () => {
          if (document.hidden) return;
          document.removeEventListener("visibilitychange", onVisible);
          onVisible = null;
          arm();
        };
        document.addEventListener("visibilitychange", onVisible);
      } else arm();
    })();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      if (onVisible) document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  useEffect(() => {
    const onOpen = (e) => {
      const current = versionRef.current || String(pkg?.version || "");
      setState({ mode: "browse", current, initial: e?.detail?.version || null, markSeen: null });
    };
    window.addEventListener(WN_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(WN_OPEN_EVENT, onOpen);
  }, []);

  const close = useCallback(() => {
    setState((prev) => {
      if (prev?.markSeen) write(WN_SEEN_KEY, prev.markSeen);
      return null;
    });
  }, []);

  if (!state) return null;
  return (
    <WhatsNewDialog
      open
      notes={WHATS_NEW_NOTES}
      mode={state.mode}
      from={state.from}
      to={state.to}
      current={state.current}
      initial={state.initial}
      onClose={close}
    />
  );
}
