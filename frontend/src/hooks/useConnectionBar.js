import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import { connectionBarStore as store } from "../lib/connectionBar/store.js";
import { decodeWire } from "../lib/connectionBar/model.js";

const subscribe = (fn) => store.subscribe(fn);
const getVersion = () => store.version();

/** Re-render when the connection bar store changes; returns the store. */
export function useConnectionBarVersion() {
  useSyncExternalStore(subscribe, getVersion, getVersion);
  return store;
}

/**
 * One person's view (draft A tag / row / card). `self` = my own summary. `inCall` defaults
 * to "a call is being measured" (no bars at all for a room I only look at); `seatNet` = the
 * wire summary from the server voice channel state, used when nothing live is known.
 */
export function useNetView(userId, { self = false, inCall, seatNet = null } = {}) {
  useSyncExternalStore(subscribe, getVersion, getVersion);
  if (self) return store.selfView();
  const live = store.view(userId, { inCall: inCall ?? Boolean(store.session()) });
  if (live && live.source !== "none") return live;
  const seat = seatNet ? decodeWire(seatNet) : null;
  if (seat?.level) return { state: seat.level, source: "seat", rtt: seat.rtt ?? null, loss: seat.loss ?? null, jitter: seat.jitter ?? null, relay: seat.relay ?? null, audio: null, history: [] };
  return live;
}

export function useNetCard() {
  useSyncExternalStore(subscribe, getVersion, getVersion);
  const open = useCallback((info) => store.openCard(info), []);
  const close = useCallback(() => store.closeCard(), []);
  return { card: store.card(), open, close };
}

/** iPhone glass shell or a phone-width window: no ms in the tag, the card is a sheet. */
export function isPhoneLayout() {
  if (typeof window === "undefined") return false;
  if (document.documentElement.classList.contains("glass-ui")) return true;
  return Boolean(window.matchMedia?.("(max-width: 768px)")?.matches);
}

export function usePhoneLayout() {
  const [phone, setPhone] = useState(isPhoneLayout);
  useEffect(() => {
    const mq = window.matchMedia?.("(max-width: 768px)");
    if (!mq) return undefined;
    const on = () => setPhone(isPhoneLayout());
    mq.addEventListener?.("change", on);
    return () => mq.removeEventListener?.("change", on);
  }, []);
  return phone;
}

export { store as connectionBarStore };
