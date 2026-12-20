/**
 * Share my own link summary with the call (draft A: everyone sees everyone's bars).
 * One timer every SHARE_TICK_MS while the call runs; it sends only on a level change,
 * a big ping change or the 10 s heartbeat (store.shareDue). When nothing on this device
 * measures me (alone in a mesh room), it pings the signalling socket (app:ping ack)
 * first. Stops when the call ends: the caller runs the returned stop().
 */
import { SHARE_TICK_MS } from "./model.js";

export function startQualityShare({ store, getSocket, emit, tickMs = SHARE_TICK_MS }) {
  let alive = true;
  const tick = () => {
    if (!alive) return;
    const socket = getSocket?.();
    if (!socket?.connected) return;
    const send = () => {
      if (!alive) return;
      const q = store.shareDue();
      if (q) {
        try {
          emit(socket, q);
        } catch {
          /* socket replaced mid-call: next tick */
        }
      }
    };
    if (!store.selfMeasured() && typeof socket.timeout === "function") {
      const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
      socket.timeout(4000).emit("app:ping", (err) => {
        if (!alive) return;
        if (!err) store.noteSocketRtt((typeof performance !== "undefined" ? performance.now() : Date.now()) - t0);
        send();
      });
      return;
    }
    send();
  };
  const first = setTimeout(tick, 1500);
  const id = setInterval(tick, tickMs);
  return () => {
    alive = false;
    clearTimeout(first);
    clearInterval(id);
  };
}

/** Is a peer connection between two working states (ICE restart in progress)? */
export function linkReconnecting(pc, everConnected) {
  if (!pc) return false;
  const ice = pc.iceConnectionState;
  const st = pc.connectionState;
  if (ice === "disconnected" || ice === "failed" || st === "disconnected" || st === "failed") return true;
  return Boolean(everConnected && (ice === "checking" || st === "connecting"));
}
