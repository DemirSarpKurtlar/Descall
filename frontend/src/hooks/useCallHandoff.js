/**
 * Aramayı devret (call-handoff draft A "Cihaz değiştir"): the signalling of a DM call move,
 * used inside useCall. The media work that needs useCall's own refs (adopting the call on the
 * new device, swapping the peer link, releasing the old device) is passed in as callbacks.
 *
 * Order of a move (never two microphones on the wire, the other side hears no gap):
 *   holder  call:handoff:start           -> target asks "Bu aramayı burada sürdür"
 *   target  accept -> mic captured, held off its sender, new link built with the peer
 *   peer    builds the second link (it is the offerer), keeps the old one playing
 *   target  link connected -> call:handoff:linked
 *   all     call:handoff:done: the peer swaps links, the target puts its mic on the sender,
 *           the old holder mutes its sender, fades the remote audio out (0.4 s) and leaves
 *           quietly (no call:end, no sound, no summary card); it shows "Buraya geri al".
 * Decline, a 30 s silence or a link that never connects (20 s) keeps the call where it was.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { createPeerConnection, attachLocalTracks, safeClosePeer, commitLocalDescription } from "../lib/webrtcPeerFactory";
import { ensureIceServersForCall } from "../lib/iceConfig";
import { describeRtcTrackEvent } from "../lib/screenShareIdentity";
import audioManager from "../lib/audioManager";
import { t as tRuntime } from "../i18n/runtime";
import {
  HANDOFF_ASK_MS,
  HANDOFF_LINK_MS,
  HANDOFF_RECEIVED_MS,
  awayFromDone,
  devVars,
  doneRole,
  endedToast,
  incomingFromPush,
  outReducer,
} from "../lib/callHandoff";
import {
  clearHandoffAway,
  patchHandoffAway,
  registerHandoffActions,
  setHandoffAway,
  setHandoffMoving,
} from "../lib/callHandoffStore";

const ACK_MS = 8000;

function stopStream(stream) {
  try {
    stream?.getTracks?.().forEach((t) => t.stop());
  } catch {
    /* already stopped */
  }
}

export default function useCallHandoff(ctx) {
  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;
  const { socket } = ctx;

  const [out, setOutState] = useState(null);
  const outRef = useRef(null);
  const outTimerRef = useRef(null);
  const [incoming, setIncomingState] = useState(null);
  const incomingRef = useRef(null);
  const incomingTimerRef = useRef(null);
  const [received, setReceived] = useState(null);
  const receivedTimerRef = useRef(null);
  // Peer side: the other person's device kind after a move ("phone" -> small phone mark).
  const [remoteDevice, setRemoteDevice] = useState(null);
  const takeRef = useRef(null);
  const linkRef = useRef(null);

  const sock = () => ctxRef.current.socketRef?.current || null;
  const say = (key, vars) => tRuntime(key, vars);
  const toast = (key, vars, kind = "info") => ctxRef.current.toast?.(say(key, vars), kind);

  const ask = (event, payload, ms = ACK_MS) =>
    new Promise((resolve) => {
      const s = sock();
      if (!s?.connected) {
        resolve({ ok: false, code: "offline" });
        return;
      }
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        resolve({ ok: false, code: "timeout" });
      }, ms);
      s.emit(event, payload, (res) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(res && typeof res === "object" ? res : { ok: false });
      });
    });

  const dispatchOut = (action) => {
    const next = outReducer(outRef.current, action);
    outRef.current = next;
    setOutState(next);
    return next;
  };

  const setIncoming = (next) => {
    incomingRef.current = next;
    setIncomingState(next);
    if (!next || next.phase !== "ask") audioManager.stop("incomingCall");
  };

  /* ---------------- holder ---------------- */

  const finishOut = (reason, showToast) => {
    const o = outRef.current;
    clearTimeout(outTimerRef.current);
    outTimerRef.current = null;
    if (!o) return;
    dispatchOut({ type: "ended", hid: o.hid });
    setHandoffMoving(null);
    if (showToast) toast(endedToast(reason), devVars(say, o.device));
  };

  const cancelOut = (reason = "cancelled") => {
    const o = outRef.current;
    const peerId = ctxRef.current.peerRef.current?.id;
    if (!o) return;
    if (peerId) sock()?.emit("call:handoff:cancel", { hid: o.hid, peerId, reason });
    finishOut(reason, reason !== "cancelled");
  };

  const armOut = (ms, reason) => {
    clearTimeout(outTimerRef.current);
    outTimerRef.current = setTimeout(() => {
      outTimerRef.current = null;
      if (outRef.current && outRef.current.phase !== "linked") cancelOut(reason);
    }, ms);
  };

  const listDevices = useCallback(async () => {
    const peerId = ctxRef.current.peerRef.current?.id;
    if (!peerId || ctxRef.current.modeRef.current !== "active") return { ok: false, devices: [] };
    const res = await ask("call:handoff:devices", { peerId });
    return res?.ok ? { ok: true, devices: Array.isArray(res.devices) ? res.devices : [] } : { ok: false, devices: [] };
  }, []);

  const startHandoff = useCallback(async (device) => {
    const c = ctxRef.current;
    const peerId = c.peerRef.current?.id;
    if (!device?.id || !peerId || c.modeRef.current !== "active" || outRef.current) return false;
    const res = await ask("call:handoff:start", {
      peerId,
      target: device.id,
      connectedAt: c.getDurationStartedAt?.() || null,
      callType: c.callTypeRef.current || "voice",
    });
    if (!res?.ok) {
      toast(res?.code === "device_gone" ? "chd.toast.gone" : "chd.toast.failed", undefined, "error");
      return false;
    }
    dispatchOut({ type: "start", hid: res.hid, device, at: Date.now() });
    armOut(HANDOFF_ASK_MS + 1500, "timeout");
    return true;
  }, []);

  const cancelHandoff = useCallback(() => cancelOut("cancelled"), []);

  /* ---------------- target ---------------- */

  const failTake = (take, { notify = true, cancel = true } = {}) => {
    if (!take) return;
    clearTimeout(take.timer);
    if (cancel && take.peer?.id) sock()?.emit("call:handoff:cancel", { hid: take.hid, peerId: take.peer.id, reason: "failed" });
    if (take.pc) safeClosePeer(take.pc);
    stopStream(take.stream);
    if (takeRef.current === take) takeRef.current = null;
    if (incomingRef.current?.hid === take.hid) setIncoming(null);
    if (take.pull) patchHandoffAway({ pulling: false });
    if (notify) toast("chd.toast.takeFailed", undefined, "error");
  };

  const answerTake = async (take) => {
    const pc = take.pc;
    if (!pc || !take.offer || take.answered) return;
    take.answered = true;
    try {
      await pc.setRemoteDescription(take.offer);
      for (const c of take.pendingIce.splice(0)) await pc.addIceCandidate(c).catch(() => {});
      const answer = await pc.createAnswer();
      await commitLocalDescription(pc, answer);
      sock()?.emit("call:handoff:answer", { hid: take.hid, toUserId: take.peer.id, answer: pc.localDescription });
    } catch (err) {
      console.warn("[Handoff] answer failed:", err?.name || err?.message || err);
      if (takeRef.current === take) failTake(take);
    }
  };

  const takeCall = async (info) => {
    const c = ctxRef.current;
    if (!info?.hid || !info?.ticket) return false;
    if (c.modeRef.current) {
      toast("chd.toast.busy", undefined, "info");
      return false;
    }
    if (takeRef.current) failTake(takeRef.current, { notify: false });
    const take = {
      hid: info.hid,
      ticket: info.ticket,
      peer: info.peer || null,
      connectedAt: Number(info.connectedAt) || Date.now(),
      from: info.from || null,
      pull: Boolean(info.pull),
      pc: null,
      stream: null,
      sender: null,
      micTrack: null,
      collected: [],
      pendingIce: [],
      offer: null,
      answered: false,
      linked: false,
      timer: null,
    };
    takeRef.current = take;
    clearTimeout(incomingTimerRef.current);
    setIncoming({ ...info, phase: "linking" });
    const acc = await ask("call:handoff:accept", { ticket: info.ticket });
    if (takeRef.current !== take) return false;
    if (!acc?.ok) {
      failTake(take, { cancel: false });
      return false;
    }
    if (acc.peer?.id) take.peer = { ...(take.peer || {}), ...acc.peer };
    if (acc.connectedAt) take.connectedAt = Number(acc.connectedAt) || take.connectedAt;
    if (!take.peer?.id) {
      failTake(take, { cancel: false });
      return false;
    }
    take.timer = setTimeout(() => {
      if (takeRef.current === take) failTake(take);
    }, HANDOFF_LINK_MS);
    let stream = null;
    let iceServers;
    try {
      [stream, iceServers] = await Promise.all([
        c.acquireCallMicStream("voice"),
        ensureIceServersForCall().catch(() => undefined),
      ]);
    } catch (err) {
      console.warn("[Handoff] microphone failed:", err?.name || err?.message || err);
      if (takeRef.current === take) failTake(take);
      return false;
    }
    if (takeRef.current !== take) {
      stopStream(stream);
      return false;
    }
    take.stream = stream;
    const pc = createPeerConnection(iceServers ? { iceServers } : {});
    take.pc = pc;
    attachLocalTracks(pc, stream);
    // The microphone stays off the wire until the old device has let go.
    take.sender = pc.getSenders().find((s) => s.track?.kind === "audio") || null;
    take.micTrack = take.sender?.track || null;
    if (take.sender) await take.sender.replaceTrack(null).catch(() => {});
    pc.ontrack = (e) => {
      if (e.track) take.collected.push(describeRtcTrackEvent(e));
    };
    pc.onicecandidate = (e) => {
      if (e.candidate) sock()?.emit("call:handoff:ice", { hid: take.hid, toUserId: take.peer.id, candidate: e.candidate });
    };
    pc.onconnectionstatechange = () => {
      if (takeRef.current !== take) return;
      if (pc.connectionState === "connected" && !take.linked) {
        take.linked = true;
        void ask("call:handoff:linked", { ticket: take.ticket }).then((res) => {
          if (!res?.ok && takeRef.current === take) failTake(take);
        });
      } else if (pc.connectionState === "failed") {
        failTake(take);
      }
    };
    if (take.offer) await answerTake(take);
    return true;
  };

  const adoptTake = async (take) => {
    clearTimeout(take.timer);
    takeRef.current = null;
    if (take.sender && take.micTrack) await take.sender.replaceTrack(take.micTrack).catch(() => {});
    ctxRef.current.adoptHandedCall({
      pc: take.pc,
      stream: take.stream,
      peer: take.peer,
      connectedAt: take.connectedAt,
      collected: take.collected,
    });
    clearHandoffAway(take.peer?.id);
    setIncoming(null);
    clearTimeout(receivedTimerRef.current);
    setReceived({ at: Date.now(), from: take.from || null });
    receivedTimerRef.current = setTimeout(() => setReceived(null), HANDOFF_RECEIVED_MS);
  };

  const acceptIncomingHandoff = useCallback(() => {
    const inc = incomingRef.current;
    if (!inc || inc.phase !== "ask") return Promise.resolve(false);
    return takeCall(inc);
  }, []);

  const declineIncomingHandoff = useCallback(() => {
    const inc = incomingRef.current;
    if (!inc) return;
    clearTimeout(incomingTimerRef.current);
    if (takeRef.current?.hid === inc.hid) failTake(takeRef.current, { notify: false });
    else sock()?.emit("call:handoff:decline", { ticket: inc.ticket });
    setIncoming(null);
  }, []);

  // The iPhone / iPad lock-screen notice opened the app (nativePush -> descall:notification-click):
  // the socket of a sleeping app never got call:handoff:incoming, the push carries the ticket.
  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    const onClick = (event) => {
      const d = event?.detail?.data && typeof event.detail.data === "object" ? { ...event.detail.data, action: event.detail.action } : event?.detail || {};
      const inc = incomingFromPush(d);
      if (!inc || incomingRef.current?.hid === inc.hid || takeRef.current?.hid === inc.hid) return;
      if (ctxRef.current.modeRef.current || takeRef.current) return;
      if (inc.act === "decline") {
        const send = () => sock()?.emit("call:handoff:decline", { ticket: inc.ticket });
        if (sock()?.connected) send();
        else sock()?.once?.("connect", send);
        return;
      }
      setIncoming({ ...inc, phase: "ask" });
      clearTimeout(incomingTimerRef.current);
      incomingTimerRef.current = setTimeout(() => {
        if (incomingRef.current?.hid === inc.hid && incomingRef.current.phase === "ask") setIncoming(null);
      }, HANDOFF_ASK_MS);
      if (inc.act === "take") {
        // Wait for the socket of the app that just woke up, then take it like "Burada sürdür".
        const go = () => {
          if (incomingRef.current?.hid === inc.hid && incomingRef.current.phase === "ask") void takeCall(incomingRef.current);
        };
        if (sock()?.connected) go();
        else sock()?.once?.("connect", go);
      } else {
        audioManager.play("incomingCall", { loop: true });
      }
    };
    window.addEventListener("descall:notification-click", onClick);
    return () => window.removeEventListener("descall:notification-click", onClick);
  }, []);

  /* ---------------- peer ---------------- */

  const closeLink = () => {
    const link = linkRef.current;
    if (!link) return;
    clearTimeout(link.timer);
    if (link.pc) safeClosePeer(link.pc);
    linkRef.current = null;
  };

  const startLink = async ({ hid, fromUserId }) => {
    const c = ctxRef.current;
    if (c.modeRef.current !== "active" || String(c.peerRef.current?.id || "") !== String(fromUserId || "")) return;
    closeLink();
    const link = { hid, peerId: fromUserId, pc: null, collected: [], pendingIce: [], timer: null };
    linkRef.current = link;
    link.timer = setTimeout(() => {
      if (linkRef.current === link) closeLink();
    }, HANDOFF_LINK_MS + 5000);
    const iceServers = await ensureIceServersForCall().catch(() => undefined);
    if (linkRef.current !== link) return;
    const pc = createPeerConnection(iceServers ? { iceServers } : {});
    link.pc = pc;
    attachLocalTracks(pc, c.localStreamRef.current);
    pc.ontrack = (e) => {
      if (e.track) link.collected.push(describeRtcTrackEvent(e));
    };
    pc.onicecandidate = (e) => {
      if (e.candidate) sock()?.emit("call:handoff:ice", { hid, toUserId: fromUserId, candidate: e.candidate });
    };
    try {
      const offer = await pc.createOffer();
      if (linkRef.current !== link) return;
      await commitLocalDescription(pc, offer);
      sock()?.emit("call:handoff:offer", { hid, toUserId: fromUserId, offer: pc.localDescription });
    } catch (err) {
      console.warn("[Handoff] offer failed:", err?.name || err?.message || err);
      closeLink();
    }
  };

  /* ---------------- events ---------------- */

  useEffect(() => {
    if (!socket) return undefined;
    const c = () => ctxRef.current;

    const onIncoming = (p = {}) => {
      if (!p.hid || !p.ticket) return;
      if (c().modeRef.current || takeRef.current) {
        socket.emit("call:handoff:decline", { ticket: p.ticket });
        return;
      }
      setIncoming({ ...p, phase: "ask" });
      audioManager.play("incomingCall", { loop: true });
      clearTimeout(incomingTimerRef.current);
      incomingTimerRef.current = setTimeout(() => {
        if (incomingRef.current?.hid === p.hid && incomingRef.current.phase === "ask") setIncoming(null);
      }, HANDOFF_ASK_MS + 2000);
    };

    const onState = (p = {}) => {
      const o = outRef.current;
      if (!o || o.hid !== p.hid || p.state !== "accepted") return;
      if (p.targetSocketId && p.targetSocketId === socket.id) return;
      dispatchOut({ type: "accepted", hid: p.hid });
      setHandoffMoving({ peerId: String(p.peerId || c().peerRef.current?.id || ""), peer: c().peerRef.current || null, device: o.device });
      armOut(HANDOFF_LINK_MS + 2000, "link_timeout");
    };

    const onEnded = (p = {}) => {
      if (outRef.current?.hid === p.hid) finishOut(p.reason, true);
      const take = takeRef.current;
      if (take?.hid === p.hid) failTake(take, { cancel: false, notify: p.reason !== "declined" });
      else if (incomingRef.current?.hid === p.hid) setIncoming(null);
      if (linkRef.current?.hid === p.hid) closeLink();
    };

    const onRequest = (p = {}) => {
      if (p.hid && p.fromUserId) void startLink(p);
    };

    const onOffer = (p = {}) => {
      const take = takeRef.current;
      if (!take || take.hid !== p.hid || !p.offer) return;
      take.offer = p.offer;
      void answerTake(take);
    };

    const onAnswer = async (p = {}) => {
      const link = linkRef.current;
      if (!link || link.hid !== p.hid || !link.pc || !p.answer) return;
      try {
        await link.pc.setRemoteDescription(p.answer);
        for (const cand of link.pendingIce.splice(0)) await link.pc.addIceCandidate(cand).catch(() => {});
      } catch (err) {
        console.warn("[Handoff] answer rejected:", err?.name || err?.message || err);
        closeLink();
      }
    };

    const onIce = (p = {}) => {
      if (!p.candidate) return;
      const take = takeRef.current;
      const link = linkRef.current;
      const pc = take?.hid === p.hid ? take.pc : link?.hid === p.hid ? link.pc : null;
      const queue = take?.hid === p.hid ? take.pendingIce : link?.hid === p.hid ? link.pendingIce : null;
      if (!queue) return;
      if (!pc || !pc.remoteDescription) {
        queue.push(p.candidate);
        return;
      }
      pc.addIceCandidate(p.candidate).catch(() => {});
    };

    const onDone = (p = {}) => {
      // The other person's view: swap to the new link, nothing else changes.
      if (p.fromUserId && !p.targetSocketId) {
        const link = linkRef.current;
        if (!link || link.hid !== p.hid || !link.pc) return;
        clearTimeout(link.timer);
        linkRef.current = null;
        const swapped = c().swapPeerLink({ pc: link.pc, collected: link.collected });
        if (swapped) setRemoteDevice(p.deviceKind || null);
        return;
      }
      const holdingPeerId = c().modeRef.current === "active" ? c().peerRef.current?.id : null;
      const role = doneRole({ targetSocketId: p.targetSocketId, mySocketId: socket.id, holdingPeerId, peerId: p.peerId });
      if (role === "adopt") {
        const take = takeRef.current;
        if (take && take.hid === p.hid) void adoptTake(take);
        return;
      }
      if (role === "release") {
        clearTimeout(outTimerRef.current);
        outTimerRef.current = null;
        if (outRef.current?.hid === p.hid) dispatchOut({ type: "done", hid: p.hid });
        c().releaseHandedCall(() => {
          dispatchOut({ type: "reset" });
          setHandoffMoving(null);
        });
      }
      setHandoffAway(awayFromDone(p));
    };

    const onHangup = (p = {}) => {
      if (c().modeRef.current === "active" && String(c().peerRef.current?.id || "") === String(p.peerId || "")) {
        c().endCallRef.current?.(p.peerId);
      }
    };

    const onAwayEnded = (p = {}) => clearHandoffAway(p.peerId);
    const onCallEnded = (p = {}) => {
      if (p.fromUserId) clearHandoffAway(p.fromUserId);
    };

    socket.on("call:handoff:incoming", onIncoming);
    socket.on("call:handoff:state", onState);
    socket.on("call:handoff:ended", onEnded);
    socket.on("call:handoff:request", onRequest);
    socket.on("call:handoff:offer", onOffer);
    socket.on("call:handoff:answer", onAnswer);
    socket.on("call:handoff:ice", onIce);
    socket.on("call:handoff:done", onDone);
    socket.on("call:handoff:hangup", onHangup);
    socket.on("call:handoff:away-ended", onAwayEnded);
    socket.on("call:ended", onCallEnded);
    return () => {
      socket.off("call:handoff:incoming", onIncoming);
      socket.off("call:handoff:state", onState);
      socket.off("call:handoff:ended", onEnded);
      socket.off("call:handoff:request", onRequest);
      socket.off("call:handoff:offer", onOffer);
      socket.off("call:handoff:answer", onAnswer);
      socket.off("call:handoff:ice", onIce);
      socket.off("call:handoff:done", onDone);
      socket.off("call:handoff:hangup", onHangup);
      socket.off("call:handoff:away-ended", onAwayEnded);
      socket.off("call:ended", onCallEnded);
    };
  }, [socket]);

  // "Buraya geri al" / "Bitir" from the away strip, the panel and the DM row.
  useEffect(() => registerHandoffActions({
    pull: async (away) => {
      const res = await ask("call:handoff:start", { peerId: away.peerId, pull: true });
      if (!res?.ok) {
        toast("chd.toast.takeFailed", undefined, "error");
        return false;
      }
      return takeCall({
        hid: res.hid,
        ticket: res.ticket,
        peer: away.peer,
        callType: "voice",
        connectedAt: res.connectedAt || away.connectedAt,
        from: away.device,
        pull: true,
      });
    },
    hangup: (away) => {
      sock()?.emit("call:handoff:hangup", { peerId: away.peerId });
      clearHandoffAway(away.peerId);
    },
  }), []);

  // A call that ends here drops any move in flight and the peer mark.
  const mode = ctx.mode;
  useEffect(() => {
    if (mode === "active") return;
    if (outRef.current && outRef.current.phase !== "linked") finishOut("cancelled", false);
    closeLink();
    setRemoteDevice(null);
  }, [mode]);

  useEffect(() => () => {
    clearTimeout(outTimerRef.current);
    clearTimeout(incomingTimerRef.current);
    clearTimeout(receivedTimerRef.current);
    closeLink();
    if (takeRef.current) failTake(takeRef.current, { notify: false });
  }, []);

  return {
    out,
    incoming,
    received,
    remoteDevice,
    listDevices,
    startHandoff,
    cancelHandoff,
    acceptIncomingHandoff,
    declineIncomingHandoff,
  };
}
