/**
 * Perfect negotiation helpers for mesh group calls.
 * When two peers both createOffer (e.g. simultaneous screen shares),
 * one offer would otherwise fail with InvalidStateError and the new
 * video track never attaches → black screen for the second sharer.
 */

export function isPolitePeer(localUserId, remoteUserId) {
  return String(localUserId || "") < String(remoteUserId || "");
}

/**
 * Apply a remote SDP offer, resolving glare when we also have a local offer in flight.
 * `rolledBack`: our own offer gave way (rolled back, or superseded while it was
 * still being created): the caller sends what it carried again after answering.
 * Only "have-local-offer" can be rolled back: while we are still inside
 * createOffer the pc is "stable", and a rollback there throws (Dec 2026: the
 * whole apply rejected and the other side never got an answer).
 * @returns {{ accepted: boolean, rolledBack: boolean }}
 */
export async function applyRemoteOffer(pc, offer, { polite, makingOffer }) {
  if (!pc || !offer) return { accepted: false, rolledBack: false };

  const desc =
    offer instanceof RTCSessionDescription
      ? offer
      : new RTCSessionDescription(offer);

  const state = pc.signalingState;
  const collision = Boolean(makingOffer) || state !== "stable";

  if (collision) {
    if (!polite) {
      // Impolite peer keeps its own offer; remote side will roll back / answer later.
      return { accepted: false, rolledBack: false };
    }
    if (state === "stable") {
      // Our offer is not set yet: take theirs; ours then fails to commit.
      await pc.setRemoteDescription(desc);
      return { accepted: true, rolledBack: Boolean(makingOffer) };
    }
    await Promise.all([
      pc.setLocalDescription({ type: "rollback" }),
      pc.setRemoteDescription(desc),
    ]);
    return { accepted: true, rolledBack: state === "have-local-offer" || Boolean(makingOffer) };
  }

  await pc.setRemoteDescription(desc);
  return { accepted: true, rolledBack: false };
}

/** Chain track.onunmute without clobbering an existing handler. */
export function chainTrackUnmute(track, handler) {
  if (!track || typeof handler !== "function") return;
  const prev = track.onunmute;
  track.onunmute = (ev) => {
    try {
      if (typeof prev === "function") prev.call(track, ev);
    } catch {
      /* ignore */
    }
    handler(ev);
  };
}
