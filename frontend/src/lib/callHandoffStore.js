/**
 * Aramayı devret: the "this call runs on another device of mine" state (away strip in the DM,
 * the bottom-left panel line, the DM row) and the actions those surfaces call back into the
 * call hook (pull = "Buraya geri al", hang up = "Bitir"). Small external store, no React import
 * at module level beyond the hook helper, so the chat and the panels read it without pulling
 * the call code in.
 *
 *   away: null | { peerId, peer, device, connectedAt, since, pulling }
 *   moving: null | { peerId, device }   (holder side, "Aktarılıyor · <name> ile arama · iPhone'a")
 */
import { useSyncExternalStore } from "react";

let state = { away: null, moving: null };
const listeners = new Set();
let actions = { pull: null, hangup: null };

function emit() {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      /* a broken listener must not stop the others */
    }
  }
}

export function getHandoffState() {
  return state;
}

export function subscribeHandoff(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function setHandoffAway(away) {
  if (state.away === away) return;
  state = { ...state, away: away || null };
  emit();
}

export function patchHandoffAway(patch) {
  if (!state.away) return;
  state = { ...state, away: { ...state.away, ...patch } };
  emit();
}

/** Clears the away state, only for that peer when one is given. */
export function clearHandoffAway(peerId = null) {
  if (!state.away) return;
  if (peerId != null && String(state.away.peerId) !== String(peerId)) return;
  state = { ...state, away: null };
  emit();
}

export function setHandoffMoving(moving) {
  if (state.moving === moving) return;
  state = { ...state, moving: moving || null };
  emit();
}

export function registerHandoffActions(next) {
  actions = { ...actions, ...(next || {}) };
  return () => {
    actions = { pull: null, hangup: null };
  };
}

export function pullHandoffCall() {
  const a = state.away;
  if (!a || a.pulling || typeof actions.pull !== "function") return false;
  patchHandoffAway({ pulling: true });
  Promise.resolve(actions.pull(a)).then(
    (ok) => {
      if (!ok) patchHandoffAway({ pulling: false });
    },
    () => patchHandoffAway({ pulling: false })
  );
  return true;
}

export function hangupHandoffCall() {
  const a = state.away;
  if (!a || typeof actions.hangup !== "function") return false;
  actions.hangup(a);
  return true;
}

export function useHandoffState() {
  return useSyncExternalStore(subscribeHandoff, getHandoffState, getHandoffState);
}

/** The away state when it is about this peer (DM strip, DM row), else null. */
export function useHandoffAway(peerId = null) {
  const s = useHandoffState();
  if (!s.away) return null;
  if (peerId != null && String(s.away.peerId) !== String(peerId)) return null;
  return s.away;
}

/** Test hook: back to the empty state. */
export function resetHandoffStore() {
  state = { away: null, moving: null };
  actions = { pull: null, hangup: null };
  emit();
}
