/**
 * Microphone recovery in the browser (28 Nov 2026).
 *
 * captureMicWithFallback(acquire, constraints)
 *   A saved microphone that is gone (unplugged USB mic, Bluetooth headset off,
 *   a deviceId that changed after the browser cleared site data) makes
 *   getUserMedia with `deviceId: { exact }` fail with OverconstrainedError
 *   (Chrome / Edge / Safari) or NotFoundError (Firefox, older Safari). The
 *   server-voice and group-call microphone switch then gave up and kept the
 *   dead track. This retries once on the system default.
 *
 * createMicLossWatch({ getTrack, onLost, permissions })
 *   The track we send is the noise-suppression output (a WebAudio track): it
 *   never ends, even when the real capture under it does (headset unplugged,
 *   permission revoked in the address bar / System Settings). The watch
 *   listens on the RAW capture track for `ended`, and on the Permissions API
 *   (Chrome, Edge, Safari 16+, Firefox 131+; older Firefox throws for
 *   "microphone", which is fine) for a change to "denied". onLost({ reason })
 *   with reason "ended" | "revoked".
 */

const DEVICE_GONE = new Set(["OverconstrainedError", "NotFoundError"]);

function stripDeviceId(constraints = {}) {
  const audio = constraints.audio;
  if (!audio || typeof audio !== "object") return constraints;
  const { deviceId: _drop, ...rest } = audio;
  return { ...constraints, audio: Object.keys(rest).length ? rest : true };
}

export function hasExactDevice(constraints = {}) {
  const id = constraints?.audio?.deviceId;
  return Boolean(id && (typeof id === "string" || id.exact));
}

/** Resolves { stream, fellBack, error }. Throws only when the default capture fails too. */
export async function captureMicWithFallback(acquire, constraints = {}) {
  try {
    return { stream: await acquire(constraints), fellBack: false, error: null };
  } catch (err) {
    if (!hasExactDevice(constraints) || !DEVICE_GONE.has(err?.name)) throw err;
    const stream = await acquire(stripDeviceId(constraints));
    return { stream, fellBack: true, error: err.name };
  }
}

export function createMicLossWatch({
  getTrack,
  onLost,
  permissions = typeof navigator !== "undefined" ? navigator.permissions : null,
  log = (...args) => console.warn("[MicWatch]", ...args),
} = {}) {
  let watched = null;
  let onEnded = null;
  let status = null;
  let onStatus = null;
  let disposed = false;
  let lastState = "";

  function detachTrack() {
    if (watched && onEnded) {
      try {
        watched.removeEventListener?.("ended", onEnded);
      } catch {
        /* ignore */
      }
    }
    watched = null;
    onEnded = null;
  }

  /** Re-read the current raw track (call after every capture change). */
  function refresh() {
    if (disposed) return;
    const track = getTrack?.() || null;
    if (track === watched) return;
    detachTrack();
    if (!track) return;
    watched = track;
    onEnded = () => {
      if (disposed || watched !== track) return;
      log("capture track ended");
      onLost?.({ reason: "ended", track });
    };
    track.addEventListener?.("ended", onEnded);
    if (track.readyState === "ended") onEnded();
  }

  async function watchPermission() {
    if (!permissions?.query) return;
    try {
      status = await permissions.query({ name: "microphone" });
    } catch {
      status = null; // Firefox < 131: "microphone" is not a permission name there
      return;
    }
    if (disposed || !status) return;
    lastState = status.state;
    onStatus = () => {
      const next = status.state;
      const prev = lastState;
      lastState = next;
      if (next === "denied" && prev !== "denied") {
        log("microphone permission revoked");
        onLost?.({ reason: "revoked", track: watched });
      }
    };
    try {
      status.addEventListener?.("change", onStatus);
      if (!status.addEventListener) status.onchange = onStatus;
    } catch {
      /* ignore */
    }
  }

  void watchPermission();

  return {
    refresh,
    permissionState: () => (status ? status.state : ""),
    dispose() {
      disposed = true;
      detachTrack();
      try {
        status?.removeEventListener?.("change", onStatus);
        if (status && status.onchange === onStatus) status.onchange = null;
      } catch {
        /* ignore */
      }
    },
  };
}
