/**
 * Push-to-talk held in the window, then the window loses focus (Alt+Tab, a click into a game
 * or another app while the key is down): the keyup goes to the other app, so the call never
 * heard "up" and the microphone stayed open until the next press (a hot mic). Seen on the
 * Tauri desktop app, where the in-call mini card and capsules make switching away mid-call
 * common; the same gap was in Electron and on the web.
 *
 * The guard tracks the in-window key and sends one "up" when the window blurs or the page
 * is hidden while it is held. Descall+ global push-to-talk ("global" events from the shell's
 * keyboard hook) reports the real key state from any window, so once it is seen the guard
 * leaves the release to it (otherwise holding the key while clicking into a game would cut
 * the mic that global push-to-talk exists to keep open).
 *
 * Release delay (Settings > Ses ve Görüntü > Bas-konuş > Bırakma gecikmesi, voiceProfile
 * pttReleaseDelayMs): after the key is let go the "up" waits that long, so the end of a
 * sentence is not cut. Pressing again inside the delay keeps the mic open (the pending "up"
 * is dropped); losing focus or disposing the guard sends a pending "up" at once.
 */
export function createPttFocusGuard(dispatch, options = {}) {
  const releaseDelayMs = typeof options.releaseDelayMs === "function" ? options.releaseDelayMs : () => 0;
  const setTimer = options.setTimer || ((fn, ms) => setTimeout(fn, ms));
  const clearTimer = options.clearTimer || ((id) => clearTimeout(id));
  let held = false;
  let globalSeen = false;
  let pending = null;

  const cancelPending = () => {
    if (pending === null) return false;
    clearTimer(pending);
    pending = null;
    return true;
  };

  return {
    /** An in-window PTT key event (keydown / keyup that matched the accelerator). */
    key(down) {
      held = Boolean(down);
      cancelPending();
      if (held) {
        dispatch({ down: true });
        return;
      }
      let delay = 0;
      try {
        delay = Math.max(0, Math.min(1000, Number(releaseDelayMs()) || 0));
      } catch {
        delay = 0;
      }
      if (delay <= 0) {
        dispatch({ down: false });
        return;
      }
      pending = setTimer(() => {
        pending = null;
        dispatch({ down: false });
      }, delay);
    },
    /** Any descall:ptt event; global ones mean the shell's hook owns the key state. */
    observe(detail) {
      if (detail && detail.source === "global") globalSeen = true;
    },
    /** window blur / page hidden. Returns true when it released the microphone. */
    lostFocus() {
      if (cancelPending()) {
        dispatch({ down: false });
        return true;
      }
      if (!held) return false;
      held = false;
      if (globalSeen) return false;
      dispatch({ down: false, source: "focus-lost" });
      return true;
    },
    /** The listener goes away: never leave a delayed release behind. */
    dispose() {
      if (cancelPending()) dispatch({ down: false });
    },
    get held() {
      return held;
    },
    get releasePending() {
      return pending !== null;
    },
  };
}
