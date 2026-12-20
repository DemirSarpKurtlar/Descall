import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import audioManager from "../lib/audioManager";
import { playJoinCue } from "../lib/joinSounds";
import notificationService from "../lib/notificationService";
import { patchUserAvatar, pickEquippedCosmetics } from "../lib/userProfile";
import { getUser } from "../lib/storage";
import { subscribeNetworkChange } from "../lib/networkChange";
import { createCallRecovery } from "../lib/callConnectionMachine";
import {
  GROUP_SCREEN_DEFAULT_QUALITY,
  optimizeScreenShareSender,
  optimizeScreenShareTrack,
  resolveScreenCaptureSize,
  screenBitrateForPeerCount,
  retuneMeshScreenSenders,
  ensureScreenShareAudioTrack,
  isMobileScreenCapture,
  captureScreenShareStream,
  showElectronScreenPicker,
} from "../lib/webrtcScreenShare";
import { screenEncoderFor } from "../lib/screenShareEncoder";
import {
  addDedicatedSender,
  announcementFromSenders,
  classifyInboundMedia,
  collectScreenAudioTrackIds,
  describeRtcTrackEvent,
  dropScreenEntries,
  mergeScreenAnnouncement,
  partitionInbound,
  sanitizeScreenAnnouncement,
  stopDedicatedSender,
} from "../lib/screenShareIdentity";
import {
  applyRemoteOffer,
  chainTrackUnmute,
  isPolitePeer,
} from "../lib/webrtcNegotiation";
import { ensureIceServersForCall, preloadIceServers } from "../lib/iceConfig";
import { WATCHDOG_TICK_MS, linkAwaitsJoin, linkNegotiationStarted, linkWatchdogDecision, staleOfferPlan } from "../lib/meshLinkWatchdog";
import { createLinkFailureReporter, linkPlatformTag } from "../lib/linkFailureReport";
import { getLastVoiceDiagnostics } from "../lib/voiceDiagnostics";
import { voiceQualityFields } from "../lib/voiceQualityTelemetry";
import { createMeshIceLog } from "../lib/meshIceReplay";
import { createRemoteIceTally, flushPendingIce } from "../lib/meshRemoteIce";
import { planGroupResume, RESUME_ANSWER_WAIT_MS } from "../lib/groupCallResume";
import { useVoiceDiagSnapshot } from "./useVoiceDiagSnapshot";
import { createPeerConnection, attachLocalTracks, safeClosePeer, commitLocalDescription } from "../lib/webrtcPeerFactory";
import { applyPlaybackGain, releasePlaybackGain } from "../lib/voiceGain";
import { tagVoiceElement } from "../lib/spatialVoice.js";
import { playVoiceElement } from "../lib/voicePlayback";
import { captureMicWithFallback } from "../lib/micRecovery";
import {
  clampGain,
  micRecapturePlan,
  primeCapturedMic,
  readLocalMute,
  readParticipantGain,
  tuneAudioReceiver,
  writeLocalMute,
  writeParticipantGain,
} from "../lib/voiceProfile";
import { sampleConnectionStats } from "../lib/connectionStats";
import { connectionBarStore } from "../lib/connectionBar/store.js";
import { linkReconnecting, startQualityShare } from "../lib/connectionBar/share.js";
import { hapticCallConnected, resetCallHaptic } from "../lib/fluid/haptics";
import { applyAdaptiveVideoEncoding, applyAdaptiveAudioEncoding, applyAdaptiveJitterBuffer } from "../lib/adaptiveBitrate";
import { useToast } from "../context/ToastContext";
import { IOS_NATIVE } from "../lib/iosCallKit";
import {
  acquirePreferredMic,
  liveMicDeviceId,
  readAudioPrefs,
  registerSinkElement,
  setOutputSink,
  writeAudioPref,
} from "../lib/callAudioDevices";
import { t as tRuntime } from "../i18n/runtime";
import { acquireCallWakeLock, releaseCallWakeLock, pulseCallWakeLock } from "../lib/callWakeLock";
import { beginIosCallAudio, endIosCallAudio } from "../lib/iosAudioRoute";
import { useIosAudioRoute } from "./useIosAudioRoute";
import { startDesCoinHeartbeat } from "../lib/descoinHeartbeat";
import {
  acquireVoiceMicStream,
  disposeNoiseSuppressionSession,
  getNoiseSuppressionOutputTrack,
  MIC_FALLBACK_EVENT,
  getNoiseSuppressionRawTrack,
  preloadNoiseSuppression,
  setNoiseSuppressedTrackEnabled,
} from "../lib/noiseSuppression";
import { voiceMicErrorToast } from "../lib/voiceMicError";
import { createCallTelemetrySender } from "../lib/callTelemetry";
import { createGroupCallTelemetry } from "../lib/groupCallTelemetry";
import { createGroupRingback } from "../lib/groupRingback";
import {
  cameraVideoConstraints,
  captureFacingCamera,
  getPreferredFacing,
  nextFacing,
  setPreferredFacing,
  shouldMirrorLocal,
  streamCameraTrack,
  tagCameraTrack,
} from "../lib/cameraFacing";
import { beginScreenStart, dismissScreenStartFor } from "../lib/screenShareStart.js";

/**
 * Mic and ICE servers in parallel (voice reliability pass, 28 Nov 2026): every
 * link of the call is built from the ICE cache, and an expired cache (phone back
 * from the background, laptop after sleep) made them STUN-only, so people behind
 * carrier / campus NAT could not hear each other. Bounded: never delays the
 * call by more than 3 s, and a mic error still wins.
 */
async function withWarmIce(micPromise) {
  const ice = ensureIceServersForCall({ timeoutMs: 3000 }).catch(() => null);
  const stream = await micPromise;
  await ice;
  return stream;
}

/** Build / merge a group-call participant row, keeping shop cosmetics. */
function buildCallParticipant(user, extras = {}) {
  const id = user?.id || extras.id;
  if (!id) return null;
  return {
    id,
    username: user?.username || user?.displayName || extras.username || "Member",
    avatarUrl: user?.avatarUrl || user?.avatar_url || extras.avatarUrl || null,
    ...pickEquippedCosmetics(user),
    ...extras,
    id,
  };
}


export function useGroupCall(socket, currentUserId = null, callOccupancyRef = null) {
  const { toast } = useToast();
  const toastRef = useRef(toast);
  toastRef.current = toast;
  const [isInCall, setIsInCall] = useState(false);
  const [isInitiator, setIsInitiator] = useState(false);
  const [callType, setCallType] = useState(null);
  const [activeGroupId, setActiveGroupId] = useState(null);
  const [localStream, setLocalStream] = useState(null);
  const [screenStream, setScreenStream] = useState(null);
  const [isMuted, setIsMuted] = useState(readLocalMute);
  const [deafened, setDeafened] = useState(false);
  const deafenedRef = useRef(false);
  const mutedByDeafenRef = useRef(false);
  const acceptCueAtRef = useRef(0);
  // Whether this client started the current call (a phantom start that the
  // server answered with join-existing is dropped, see onJoinExisting).
  const isInitiatorRef = useRef(false);
  // Ringback while the members ring (lib/groupRingback.js): stops on accept,
  // when everyone declined / was busy, or after the ring time.
  const ringbackRef = useRef(null);
  if (!ringbackRef.current) {
    ringbackRef.current = createGroupRingback({
      play: () => audioManager.play("outgoingCall", { loop: true }),
      stop: () => audioManager.stop("outgoingCall"),
      onEnd: (reason) => {
        if (reason === "timeout") toastRef.current?.(tRuntime("No answer"), "info");
      },
    });
  }
  const [isCameraOn, setIsCameraOn] = useState(false);
  const [isScreenSharing, setIsScreenSharing] = useState(false);
  // A start is running (picker, capture, offers): a second press must not start a second
  // capture (Dec 2026, "tekrar ekran paylaş demem gerekiyor").
  const [screenStarting, setScreenStarting] = useState(false);
  const screenStartingRef = useRef(false);
  const startScreenShareRef = useRef(null);
  // Call timer: a stable start, never ticking here (components that show it
  // use useCallTimer, so the app does not re-render every second).
  const [durationStartedAt, setDurationStartedAt] = useState(null);
  const [participants, setParticipants] = useState([]);
  // userId -> { muted, cameraOn, deafened } from group:call:media-state.
  // Kept apart from `participants` so a state that arrives before the peer
  // is in our list (late join / reconnect) is not dropped.
  const [remoteMediaStates, setRemoteMediaStates] = useState({});
  const [incomingCall, setIncomingCall] = useState(null);
  const incomingCallRef = useRef(null);
  const activeGroupIdRef = useRef(null);
  // Group currently open in the chat UI (may differ from activeGroupIdRef,
  // which is only set while *this* client is actually in a call). Used to
  // re-sync the "ongoing call" banner on reconnect, see onConnect below.
  const viewingGroupIdRef = useRef(null);
  const pendingIceByUserRef = useRef(new Map()); // userId -> candidate[] before PC exists
  // Own candidates per link, re-sent after a socket outage (lib/meshIceReplay.js).
  const meshIceLogRef = useRef(null);
  if (!meshIceLogRef.current) meshIceLogRef.current = createMeshIceLog();
  // The other side's candidates each link really added (lib/meshRemoteIce.js):
  // getStats() forgets them once a link failed, the failure report must not.
  const remoteIceTallyRef = useRef(null);
  if (!remoteIceTallyRef.current) remoteIceTallyRef.current = createRemoteIceTally();
  /** Both sides' candidates of a link, for the failure report (counts only). */
  const linkEvidence = (userId, pc) => ({
    gathered: meshIceLogRef.current?.gathered(userId, pc) ?? null,
    remote: remoteIceTallyRef.current?.counts(userId, pc) ?? null,
  });
  const [activeCallBanner, setActiveCallBanner] = useState(null); // { groupId, initiatorId, initiatorUsername, callType, participantCount }
  const [callSummaries, setCallSummaries] = useState({}); // groupId -> summary[]
  // Audio device selection states
  const [audioInputDevices, setAudioInputDevices] = useState([]);
  const [audioOutputDevices, setAudioOutputDevices] = useState([]);
  const [videoInputDevices, setVideoInputDevices] = useState([]);
  const [selectedAudioInput, setSelectedAudioInput] = useState(() => (IOS_NATIVE ? "" : readAudioPrefs().input));
  const [selectedAudioOutput, setSelectedAudioOutput] = useState(() => (IOS_NATIVE ? "" : readAudioPrefs().output));
  const [selectedVideoInput, setSelectedVideoInput] = useState("");
  const videoInputIdRef = useRef("");
  const participantVolumeRef = useRef(new Map());
  const lastParticipantVolumeRef = useRef(new Map());
  
  // Screen sharing quality settings
  const [screenQuality, setScreenQuality] = useState(GROUP_SCREEN_DEFAULT_QUALITY);

  const socketRef = useRef(socket);
  const localStreamRef = useRef(null);
  const screenStreamRef = useRef(null);
  // Our share's mesh copies split one uplink: re-cap them whenever a viewer goes.
  const retuneShareCopies = () => {
    if (screenStreamRef.current) void retuneMeshScreenSenders([...pcMapRef.current.values()]);
  };
  const pcMapRef = useRef(new Map());
  const remoteStreamsRef = useRef(new Map());
  const remoteAudioRefs = useRef(new Map());
  const localVideoRef = useRef(null);
  const screenVideoRef = useRef(null);
  const myIdRef = useRef(null);
  const screenSenderRef = useRef(null);
  const screenAudioCtxRef = useRef(null);
  const intentionalScreenStopRef = useRef(false);
  const screenEndedInBackgroundRef = useRef(false);
  const isInCallRef = useRef(false);
  const groupNameRef = useRef("");
  const participantsRef = useRef([]);
  const callTypeRef = useRef(null);
  const incomingDedupeRef = useRef(new Map()); // groupId -> ts
  const screenQualityRef = useRef(screenQuality);
  const renegotiateWithPeerRef = useRef(null);
  const stopScreenShareRef = useRef(null);

  useEffect(() => {
    preloadIceServers().catch(() => {});
  }, []);

  useEffect(() => { socketRef.current = socket; }, [socket]);

  useEffect(() => {
    screenQualityRef.current = screenQuality;
  }, [screenQuality]);

  useEffect(() => {
    isInCallRef.current = isInCall;
  }, [isInCall]);

  useEffect(() => {
    participantsRef.current = participants;
  }, [participants]);

  // Keep the screen awake / tab exempt from background throttling for as
  // long as a group call is active, screen lock and aggressive tab
  // suspension are common causes of calls silently dropping on mobile.
  useEffect(() => {
    if (isInCall) {
      acquireCallWakeLock({ title: tRuntime("callui.media.groupTitle") });
      // Same loudspeaker route as DM calls (headphones / Bluetooth stay put).
      void beginIosCallAudio({ video: false, owner: "group" });
    } else {
      releaseCallWakeLock();
      void endIosCallAudio("group");
    }
  }, [isInCall]);
  // Native iOS output menu (Ahize / Hoparlör / Bluetooth) for group calls.
  const iosRouteHook = useIosAudioRoute(isInCall);

  // Resume media + ICE after background; explain screen-share death on return.
  useEffect(() => {
    if (!isInCall) return undefined;

    const resumeAfterBackground = () => {
      if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
      pulseCallWakeLock();
      if (screenEndedInBackgroundRef.current) {
        screenEndedInBackgroundRef.current = false;
        toast(
          tRuntime("Screen share ended while Descall was in the background."),
          "info"
        );
      }
      for (const peerData of pcMapRef.current.values()) {
        const pc = peerData?.pc;
        if (!pc) continue;
        const ice = pc.iceConnectionState;
        const conn = pc.connectionState;
        const unhealthy =
          ice === "disconnected" ||
          ice === "failed" ||
          conn === "disconnected" ||
          conn === "failed";
        if (!unhealthy) continue;
        try {
          pc.restartIce();
        } catch {
          /* ignore */
        }
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        pulseCallWakeLock();
        return;
      }
      resumeAfterBackground();
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pageshow", resumeAfterBackground);
    window.addEventListener("focus", resumeAfterBackground);
    const stopNetwork = subscribeNetworkChange(() => {
      // Wi-Fi ↔ cellular: every peer's candidate pair is gone; restart now
      // through each peer's recovery machine (offer + backoff + socket wait).
      for (const peerData of pcMapRef.current.values()) {
        const pc = peerData?.pc;
        if (!pc || pc.connectionState === "closed") continue;
        // A rung member who has not joined has no seat: an offer would be dropped.
        if (linkAwaitsJoin(peerData)) continue;
        if (peerData.recovery) peerData.recovery.networkChanged();
        else {
          try { pc.restartIce(); } catch { /* ignore */ }
        }
      }
    });
    return () => {
      stopNetwork();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pageshow", resumeAfterBackground);
      window.removeEventListener("focus", resumeAfterBackground);
    };
  }, [isInCall, toast]);

  // 3.0.0 (A0): one aggregate setup summary per group call (no ids).
  const groupTelemetryRef = useRef(null);
  // One report per failed peer link with its reason (no-relay, answer-timeout, ...).
  const linkReporterRef = useRef(null);
  if (!groupTelemetryRef.current) {
    const sender = createCallTelemetrySender({ getSocket: () => socketRef.current });
    groupTelemetryRef.current = createGroupCallTelemetry({
      send: (summary) => sender.send(summary),
      // Ses kalitesi splits by platform: web, electron, tauri, ios-app, android-app.
      context: () => ({ platform: IOS_NATIVE ? "ios-app" : linkPlatformTag() }),
    });
    linkReporterRef.current = createLinkFailureReporter({ send: (summary) => sender.send(summary), kind: "group" });
  }
  const groupTelemetry = groupTelemetryRef.current;
  const groupTelemetryPeers = useCallback(
    // Only links that negotiated: a rung member who never joined is not a failed link.
    () => Array.from(pcMapRef.current.entries())
      .filter(([, peerData]) => linkNegotiationStarted(peerData?.pc))
      .map(([key, peerData]) => [key, peerData?.pc]),
    []
  );

  const isScreenSharingRef = useRef(false);
  useEffect(() => {
    isScreenSharingRef.current = isScreenSharing;
  }, [isScreenSharing]);

  useEffect(() => {
    if (!isInCall || !activeGroupId) return undefined;
    return startDesCoinHeartbeat({
      getSocket: () => socketRef.current,
      getLocalStream: () => localStreamRef.current,
      isActive: () => isInCallRef.current,
      isScreenSharing: () => Boolean(isScreenSharingRef.current),
      getContext: () => ({ context: "group", groupId: activeGroupId }),
    });
  }, [isInCall, activeGroupId]);

  // Poll real per-peer WebRTC stats (RTT, packet loss, jitter) so each
  // participant tile can show an actionable network indicator instead of
  // only the binary connected/disconnected state.
  const peerStatsSamplesRef = useRef(new Map());
  const adaptiveQualityRef = useRef(new Map());
  useEffect(() => {
    if (!isInCall) {
      peerStatsSamplesRef.current.clear();
      adaptiveQualityRef.current.clear();
      return undefined;
    }
    let alive = true;
    const everConnected = new Set();
    const poll = async () => {
      const entries = Array.from(pcMapRef.current.entries());
      if (!entries.length) return;
      const results = await Promise.all(
        entries.map(async ([userId, peerData]) => {
          const pc = peerData?.pc;
          if (!pc || pc.connectionState === "closed") return null;
          const prev = peerStatsSamplesRef.current.get(userId) || null;
          if (pc.connectionState === "connected") everConnected.add(String(userId));
          connectionBarStore.setReconnecting(userId, linkReconnecting(pc, everConnected.has(String(userId))));
          const result = await sampleConnectionStats(pc, prev);
          if (!result) return null;
          peerStatsSamplesRef.current.set(userId, result.sample);
          connectionBarStore.noteLink(userId, connectionBarStore.fromStats(result));
          if (result.quality) {
            // Each mesh peer connection is independent, so adapt this
            // outbound video/audio to *that specific* peer's live quality
            // instead of a single global bucket for every participant.
            const senders = pc.getSenders();
            const videoSender = senders.find(
              (s) => s.track?.kind === "video" && s !== peerData.screenSender
            );
            const audioSender = senders.find(
              (s) => s.track?.kind === "audio" && s !== peerData.screenAudioSender
            );
            if (!adaptiveQualityRef.current.has(userId)) {
              adaptiveQualityRef.current.set(userId, {
                video: { current: null },
                audio: { current: null },
              });
            }
            const tracker = adaptiveQualityRef.current.get(userId);
            applyAdaptiveVideoEncoding(videoSender, result.quality, tracker.video);
            applyAdaptiveAudioEncoding(audioSender, result.quality, tracker.audio);
            if (!tracker.jitter) tracker.jitter = { current: null };
            // Voice stats only (no RTT, no video): connectionStats.js classifyAudioJitterQuality.
            applyAdaptiveJitterBuffer(pc, result.jitterQuality, tracker.jitter);
            const screenAudioIds = collectScreenAudioTrackIds(
              peerData.inbound,
              peerData.screenAnnouncement
            );
            for (const receiver of pc.getReceivers()) {
              if (receiver.track?.kind !== "audio") continue;
              if (screenAudioIds.has(receiver.track.id)) continue;
              tuneAudioReceiver(receiver, result.jitterQuality);
            }
          }
          return [userId, result.quality];
        })
      );
      if (!alive) return;
      const qualityByUser = new Map(results.filter(Boolean));
      if (!qualityByUser.size) return;
      setParticipants((prev) => {
        let changed = false;
        const next = prev.map((p) => {
          const quality = qualityByUser.get(p.id);
          if (!quality || p.connectionQuality === quality) return p;
          changed = true;
          return { ...p, connectionQuality: quality };
        });
        return changed ? next : prev;
      });
    };
    poll();
    const id = setInterval(poll, 3000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [isInCall]);

  // Connection bar (draft A): session per group call, my summary to the seated people,
  // theirs in, "Bağlantıyı yenile" = that peer's recovery (ICE restart).
  useEffect(() => {
    if (!isInCall || !activeGroupId) return undefined;
    const groupId = activeGroupId;
    connectionBarStore.begin("group", groupId, myIdRef.current);
    const stop = startQualityShare({
      store: connectionBarStore,
      getSocket: () => socketRef.current,
      emit: (s, q) => s.emit("group:call:quality", { groupId, q }),
    });
    const offRefresh = connectionBarStore.registerRefresh((userId) => {
      for (const [id, peerData] of pcMapRef.current.entries()) {
        if (userId && String(id) !== String(userId)) continue;
        if (peerData?.recovery) peerData.recovery.networkChanged();
        else {
          try {
            peerData?.pc?.restartIce?.();
          } catch {
            /* closed */
          }
        }
      }
    });
    return () => {
      stop();
      offRefresh();
      connectionBarStore.end("group", groupId);
    };
  }, [isInCall, activeGroupId]);

  useEffect(() => {
    if (!socket || !isInCall || !activeGroupId) return undefined;
    const groupId = activeGroupId;
    const onQuality = ({ groupId: g, fromUserId, q } = {}) => {
      if (String(g) !== String(groupId) || !fromUserId) return;
      connectionBarStore.noteReport(fromUserId, q);
    };
    socket.on("group:call:quality", onQuality);
    return () => socket.off("group:call:quality", onQuality);
  }, [socket, isInCall, activeGroupId]);

  // Voice diagnostic snapshot for call feedback (lib/voiceDiagnostics.js),
  // every 4 s in a group call, over every mesh link. Kept after hang-up, so a
  // "my voice cuts" report filed right after leaving still says why.
  // Mic failsafe (noiseSuppression.js) swapped every sender to the raw mic:
  // keep the mute button in step with the new track. The toast itself comes
  // from useCall's listener, which tells the user for every call type.
  useEffect(() => {
    if (!isInCall) return undefined;
    const onFallback = () => {
      const track = localStreamRef.current?.getAudioTracks?.()[0];
      if (track) setIsMuted(!track.enabled);
    };
    window.addEventListener(MIC_FALLBACK_EVENT, onFallback);
    return () => window.removeEventListener(MIC_FALLBACK_EVENT, onFallback);
  }, [isInCall]);

  useVoiceDiagSnapshot({
    active: isInCall,
    kind: "group",
    muted: isMuted,
    getPeers: () => Array.from(pcMapRef.current.values()).map((peerData) => peerData?.pc).filter(Boolean),
    getLocalTrack: () => getNoiseSuppressionOutputTrack() || localStreamRef.current?.getAudioTracks?.()[0] || null,
  });

  useEffect(() => {
    activeGroupIdRef.current = activeGroupId;
  }, [activeGroupId]);

  useEffect(() => {
    callTypeRef.current = callType;
  }, [callType]);

  useEffect(() => {
    if (currentUserId) {
      myIdRef.current = currentUserId;
      return;
    }
    const stored = getUser()?.id;
    if (stored) myIdRef.current = stored;
  }, [currentUserId]);

  // Cleanup on unmount - prevent resource leaks
  useEffect(() => {
    return () => {
      // Stop all local streams
      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach(track => track.stop());
      }
      if (screenStreamRef.current) {
        screenStreamRef.current.getTracks().forEach(track => track.stop());
      }
      
      // Close all peer connections
      pcMapRef.current.forEach(peerData => {
        peerData.recovery?.dispose();
        safeClosePeer(peerData.pc);
      });
      pcMapRef.current.clear();
      remoteIceTallyRef.current?.clear();
      
      // Clear remote streams
      remoteStreamsRef.current.forEach(stream => {
        stream.getTracks().forEach(track => track.stop());
      });
      remoteStreamsRef.current.clear();
      
      // Clear audio refs
      remoteAudioRefs.current.forEach(audio => {
        if (audio) {
          audio.srcObject = null;
        }
      });
      remoteAudioRefs.current.clear();
      
    };
  }, []);

  const selectedAudioInputRef = useRef("");
  const setAudioInputRef = useRef(null);
  const replacingMicRef = useRef(false);
  useEffect(() => {
    selectedAudioInputRef.current = selectedAudioInput;
  }, [selectedAudioInput]);

  useEffect(() => {
    if (!incomingCall) return;
    preloadIceServers().catch(() => {});
    preloadNoiseSuppression();
  }, [incomingCall]);

  // Empty selection follows the system default.
  useEffect(() => {
    let previousIds = [];
    const getDevices = async () => {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const inputs = devices.filter(d => d.kind === 'audioinput');
        const outputs = devices.filter(d => d.kind === 'audiooutput');
        const cameras = devices.filter(d => d.kind === 'videoinput');
        setAudioInputDevices(inputs);
        setAudioOutputDevices(outputs);
        setVideoInputDevices(cameras);
        const currentId = liveMicDeviceId(localStreamRef.current, getNoiseSuppressionRawTrack());
        const plan = micRecapturePlan({
          previousIds,
          inputs,
          currentDeviceId: currentId,
          preferredId: selectedAudioInputRef.current,
        });
        previousIds = inputs.map((device) => device.deviceId).filter(Boolean);
        if (isInCallRef.current && localStreamRef.current && plan.reason && !replacingMicRef.current) {
          void setAudioInputRef.current?.(plan.deviceId);
        }
      } catch (err) {
      }
    };
    // 3.6.1: some WebViews / insecure contexts have no navigator.mediaDevices
    // (or no EventTarget on it); that threw on mount and crashed the screen.
    const md = typeof navigator !== "undefined" ? navigator.mediaDevices : null;
    if (!md || typeof md.addEventListener !== "function") return undefined;
    getDevices();
    md.addEventListener('devicechange', getDevices);
    return () => md.removeEventListener('devicechange', getDevices);
  }, []);

  // Ses kalitesi: talk time of the group session (first moment in the call -> cleanup).
  const callStartedAtRef = useRef(null);
  useEffect(() => {
    if (!isInCall) return;
    setDurationStartedAt((prev) => prev ?? Date.now());
    if (callStartedAtRef.current == null) callStartedAtRef.current = Date.now();
  }, [isInCall]);

  const cleanup = useCallback(() => {
    // A failed share start of the call we leave: nothing left to retry.
    dismissScreenStartFor("group");
    const sessionTelemetry = groupTelemetryRef.current;
    if (sessionTelemetry) {
      const startedAt = callStartedAtRef.current;
      const sessionS = startedAt ? Math.round((Date.now() - startedAt) / 1000) : null;
      if (sessionS != null) sessionTelemetry.set("sessionS", sessionS);
      for (const [k, v] of Object.entries(voiceQualityFields(getLastVoiceDiagnostics(), { kind: "group", sessionS }))) sessionTelemetry.set(k, v);
      sessionTelemetry.finish("ended");
    }
    callStartedAtRef.current = null;
    setDurationStartedAt(null);

    pcMapRef.current.forEach((peerData) => {
      peerData.recovery?.dispose();
      safeClosePeer(peerData.pc);
    });
    pcMapRef.current.clear();
    remoteIceTallyRef.current?.clear();

    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    disposeNoiseSuppressionSession({ stopRaw: true });
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
    }

    if (localVideoRef.current) localVideoRef.current.srcObject = null;
    if (screenVideoRef.current) screenVideoRef.current.srcObject = null;
    
    // Stop all remote streams before clearing
    remoteStreamsRef.current.forEach((stream, userId) => {
      stream.getTracks().forEach(track => {
        track.stop();
        track.enabled = false;
      });
    });
    remoteStreamsRef.current.clear();
    
    // Properly cleanup remote audio elements
    remoteAudioRefs.current.forEach((audioEl, userId) => {
      try {
        audioEl.pause();
        audioEl.srcObject = null;
        audioEl.remove();
        releasePlaybackGain(audioEl);
      } catch (e) {
        console.warn(`[GroupCall] Error removing audio for ${userId}:`, e);
      }
    });
    remoteAudioRefs.current.clear();

    screenSenderRef.current = null;
    if (screenAudioCtxRef.current) {
      try { screenAudioCtxRef.current.close(); } catch { /* ignore */ }
      screenAudioCtxRef.current = null;
    }

    resetCallHaptic();
    setIsInCall(false);
    setIsInitiator(false);
    isInitiatorRef.current = false;
    setCallType(null);
    setActiveGroupId(null);
    setLocalStream(null);
    setScreenStream(null);
    setIsMuted(readLocalMute());
    setDeafened(false);
    deafenedRef.current = false;
    mutedByDeafenRef.current = false;
    setIsCameraOn(false);
    isScreenSharingRef.current = false;
    setIsScreenSharing(false);
    setParticipants([]);
    setRemoteMediaStates({});
    setIncomingCall(null);

    audioManager.stop("incomingCall");
    ringbackRef.current?.end("ended");
    audioManager.stop("outgoingCall");
  }, []);

  const setupPeerConnection = useCallback((pc, stream, userId, groupId) => {
    // Callers always call pcMapRef.current.set(userId, peerData) immediately
    // before invoking setupPeerConnection, so this is always the entry that
    // owns `pc`. If this peer later fully reconnects with a brand new
    // RTCPeerConnection, the old `pc` (and its handlers below) are closed
    // and discarded together, so this reference never goes stale in a way
    // that matters.
    const peerData = pcMapRef.current.get(userId);

    // Tracks keep the state the user chose: a camera turned off stays off when
    // someone joins (groupCallMuteRenegotiation.selftest).
    attachLocalTracks(pc, stream);

    pc.ontrack = (e) => {
      const track = e.track;
      // e.streams[0] may be undefined or empty during renegotiation, fall back to wrapping the track.
      const rawStream = e.streams?.[0];
      const incomingStream = (rawStream && rawStream.getTracks().length > 0)
        ? rawStream
        : new MediaStream([track]);

      const peerData = pcMapRef.current.get(userId);
      if (peerData) {
        const described = describeRtcTrackEvent(e);
        peerData.inbound = (peerData.inbound || []).filter(
          (entry) => entry.track && entry.track !== track && entry.track.readyState !== "ended"
        );
        peerData.inbound.push(described);
      }
      const role = classifyInboundMedia({
        kind: track.kind,
        streamId: rawStream?.id || null,
        mid: e.transceiver?.mid || null,
        displaySurface: track.getSettings?.().displaySurface,
        label: track.label,
        announcement: peerData?.screenAnnouncement || null,
      });
      const isScreenTrack = role === "screen";
      const isScreenAudioTrack = role === "screen-audio";
      if (track?.kind === "audio" && !isScreenAudioTrack) tuneAudioReceiver(e.receiver);

      if (track.kind === "audio" && !isScreenAudioTrack) {
        // Audio always belongs to the main participant stream
        remoteStreamsRef.current.set(userId, incomingStream);
        let audioEl = remoteAudioRefs.current.get(userId);
        if (!audioEl) {
          audioEl = document.createElement("audio");
          audioEl.autoplay = true;
          audioEl.muted = deafenedRef.current;
          audioEl.playsInline = true;
          audioEl.style.display = "none";
          document.body.appendChild(audioEl);
          remoteAudioRefs.current.set(userId, audioEl);
        }
        audioEl.srcObject = incomingStream;
        let storedVolume = participantVolumeRef.current.get(String(userId));
        if (storedVolume == null) {
          const remembered = readParticipantGain(userId);
          if (remembered != null) {
            storedVolume = remembered;
            participantVolumeRef.current.set(String(userId), remembered);
          }
        }
        audioEl.muted = deafenedRef.current;
        // 3D Ses: the element plays from this user's spot (lib/spatialVoice.js).
        tagVoiceElement(audioEl, userId);
        applyPlaybackGain(audioEl, deafenedRef.current ? 0 : (storedVolume == null ? 1 : storedVolume));
        // Autoplay guard: a refused play() shows "Sesi aç" and retries on the next tap.
        const voiceMeta = { source: "group", peerId: userId, receiver: e.receiver, getPc: () => pcMapRef.current.get(userId)?.pc || null };
        void playVoiceElement(audioEl, voiceMeta);
        chainTrackUnmute(track, () => {
          audioEl.srcObject = incomingStream;
          void playVoiceElement(audioEl, voiceMeta);
        });
      }

      if (isScreenAudioTrack) {
        // Merge into the peer's screen MediaStream. Clone to a NEW stream so
        // React rebinds the dedicated <audio> when audio arrives after video.
        // Do NOT clear expectScreenShare until video is attached, audio-first
        // clearing used to mis-route the later screen video track.
        const existingScreen = peerData?.screenStream || null;
        const tracks = [];
        const push = (t) => {
          if (!t || t.readyState === "ended" || tracks.includes(t)) return;
          tracks.push(t);
        };
        if (existingScreen) existingScreen.getTracks().forEach(push);
        if (incomingStream) incomingStream.getTracks().forEach(push);
        push(track);
        const mergedScreenStream = new MediaStream(tracks);
        if (peerData) {
          peerData.screenStream = mergedScreenStream;
        }
        const applyScreenAudio = () => {
          setParticipants((prev) => {
            if (userId === myIdRef.current) return prev;
            const exists = prev.find((p) => p.id === userId);
            if (exists) {
              if (
                exists.screenStream === mergedScreenStream &&
                (exists.screenStream?.getAudioTracks?.()?.length || 0) ===
                  mergedScreenStream.getAudioTracks().length
              ) {
                return prev;
              }
              return prev.map((p) => p.id === userId
                ? { ...p, screenStream: mergedScreenStream, isScreenSharing: true }
                : p
              );
            }
            const storedUser = pcMapRef.current.get(userId)?.fromUser;
            return [...prev, buildCallParticipant(storedUser, {
              id: userId,
              stream: null,
              screenStream: mergedScreenStream,
              hasVideo: false,
              hasAudio: false,
              isScreenSharing: true,
              username: storedUser?.username || storedUser?.displayName || "Member",
              avatarUrl: storedUser?.avatar_url || storedUser?.avatarUrl || null,
            })];
          });
        };
        applyScreenAudio();
        chainTrackUnmute(track, applyScreenAudio);
        return; // handled, don't fall through to the generic audio-participant branch below
      }

      if (isScreenTrack) {
        // Dedicated screen share stream, store separately on the participant.
        // Merge into any screen stream the (possibly earlier-arriving) screen
        // audio track already created, instead of replacing it and silently
        // dropping that audio track from the stream the UI renders.
        const existingScreen = peerData?.screenStream || null;
        let screenStream = incomingStream;
        if (existingScreen && existingScreen !== incomingStream) {
          try {
            const merged = new MediaStream([
              ...existingScreen.getTracks().filter((t) => t.readyState !== "ended"),
              ...incomingStream.getTracks().filter((t) => t.readyState !== "ended" && !existingScreen.getTracks().includes(t)),
            ]);
            if (!merged.getTracks().includes(track) && track.readyState !== "ended") merged.addTrack(track);
            screenStream = merged;
          } catch {
            screenStream = incomingStream;
          }
        } else if (existingScreen && existingScreen === incomingStream) {
          // Same object, clone so React notices new tracks.
          screenStream = new MediaStream(existingScreen.getTracks().filter((t) => t.readyState !== "ended"));
        }
        if (peerData) {
          peerData.expectScreenShare = false;
          peerData.screenStream = screenStream;
        }
        const applyScreenStream = () => {
          setParticipants((prev) => {
            if (userId === myIdRef.current) return prev;
            const exists = prev.find((p) => p.id === userId);
            // Avoid re-render thrash (black flashes / FPS drops) when stream is unchanged
            if (exists?.isScreenSharing && exists?.screenStream === screenStream) {
              return prev;
            }
            if (exists) {
              return prev.map((p) => p.id === userId
                ? { ...p, screenStream, isScreenSharing: true }
                : p
              );
            }
            const storedUser = pcMapRef.current.get(userId)?.fromUser;
            return [...prev, buildCallParticipant(storedUser, {
              id: userId,
              stream: null,
              screenStream,
              hasVideo: false,
              hasAudio: false,
              isScreenSharing: true,
              username: storedUser?.username || storedUser?.displayName || "Member",
              avatarUrl: storedUser?.avatar_url || storedUser?.avatarUrl || null,
            })];
          });
        };
        applyScreenStream();
        // Track may be muted until ICE/DTLS completes, re-apply on unmute
        // so the video element gets re-attached and stops showing black.
        chainTrackUnmute(track, applyScreenStream);
        return; // don't fall through to camera logic
      }

      if (track.kind === "video") {
        // Camera video track, merge into existing peer stream when possible
        const existingMain = remoteStreamsRef.current.get(userId);
        let cameraStream = incomingStream;
        if (existingMain && existingMain !== incomingStream) {
          try {
            if (!existingMain.getTracks().includes(track)) existingMain.addTrack(track);
            cameraStream = existingMain;
          } catch {
            cameraStream = incomingStream;
          }
        }
        remoteStreamsRef.current.set(userId, cameraStream);
        const applyCameraStream = () => {
          setParticipants((prev) => {
            if (userId === myIdRef.current) return prev;
            const exists = prev.find((p) => p.id === userId);
            // New MediaStream identity so React remounts/attaches <video> on voice→camera
            const nextStream = new MediaStream(cameraStream.getTracks());
            if (exists) {
              if (exists.hasVideo && exists.stream === nextStream) return prev;
              return prev.map((p) => p.id === userId
                ? { ...p, stream: nextStream, hasVideo: true }
                : p
              );
            }
            const storedUser = pcMapRef.current.get(userId)?.fromUser;
            return [...prev, buildCallParticipant(storedUser, {
              id: userId,
              stream: nextStream,
              screenStream: null,
              hasVideo: true,
              hasAudio: nextStream.getAudioTracks().length > 0,
              isScreenSharing: false,
              username: storedUser?.username || storedUser?.displayName || "Member",
              avatarUrl: storedUser?.avatar_url || storedUser?.avatarUrl || null,
            })];
          });
        };
        applyCameraStream();
        chainTrackUnmute(track, applyCameraStream);
      }

      // For audio-only participants, ensure they appear in the list
      if (track.kind === "audio") {
        setParticipants((prev) => {
          if (userId === myIdRef.current) return prev;
          if (prev.find((p) => p.id === userId)) {
            return prev.map((p) => p.id === userId ? { ...p, hasAudio: true } : p);
          }
          const storedUser = pcMapRef.current.get(userId)?.fromUser;
          return [...prev, buildCallParticipant(storedUser, {
            id: userId,
            stream: incomingStream,
            screenStream: null,
            hasVideo: false,
            hasAudio: true,
            isScreenSharing: false,
            username: storedUser?.username || storedUser?.displayName || "Member",
            avatarUrl: storedUser?.avatar_url || storedUser?.avatarUrl || null,
          })];
        });
      }
    };

    pc.onicecandidate = (e) => {
      if (!e.candidate) return;
      const sent = Boolean(socketRef.current?.connected);
      // Logged even when the socket is down: re-sent on reconnect, and a link that
      // lost one restarts ICE at once there (lib/meshIceReplay.js).
      meshIceLogRef.current?.add(userId, pc, e.candidate, { sent });
      if (sent) {
        socketRef.current.emit("group:call:ice", {
          groupId,
          toUserId: userId,
          candidate: e.candidate,
        });
      }
    };

    // Link recovery per peer (lib/callConnectionMachine.js). A peer with a
    // broken link keeps its tile — marked "reconnecting" (dim + spinner) —
    // while ICE restarts with backoff. The tile is removed only when the
    // server says the person left (group:call:left) or after the give-up
    // window, instead of the old 6 s / 12 s local removal that made people
    // vanish on a short Wi-Fi ↔ cellular handoff ("bir anda atıyor").
    const setPeerLinkState = (state) => {
      setParticipants((prev) => {
        let changed = false;
        const next = prev.map((p) => {
          if (p.id !== userId || p.connectionState === state) return p;
          changed = true;
          return { ...p, connectionState: state };
        });
        return changed ? next : prev;
      });
    };
    const removePeerLocally = () => {
      const current = pcMapRef.current.get(userId);
      if (!current || current.pc !== pc) return; // peer already replaced/removed
      current.recovery?.dispose();
      pcMapRef.current.delete(userId);
      retuneShareCopies();
      remoteStreamsRef.current.delete(userId);
      const audioEl = remoteAudioRefs.current.get(userId);
      if (audioEl) {
        try { audioEl.pause(); audioEl.srcObject = null; audioEl.remove(); } catch { /* ignore */ }
        releasePlaybackGain(audioEl);
        remoteAudioRefs.current.delete(userId);
      }
      try { pc.close(); } catch { /* ignore */ }
      setParticipants((prev) => prev.filter((p) => p.id !== userId));
    };
    peerData?.recovery?.dispose();
    const recovery = createCallRecovery({
      polite: isPolitePeer(myIdRef.current, userId),
      restart: () => {
        const current = pcMapRef.current.get(userId);
        if (!current || current.pc !== pc || pc.connectionState === "closed") return;
        renegotiateWithPeerRef.current?.(userId, current, { iceRestart: true })?.catch?.(() => {});
      },
      onStatus: (status) => {
        if (status === "reconnecting" || status === "lost") setPeerLinkState("reconnecting");
        else if (status === "connected") setPeerLinkState("connected");
        if (status === "lost") audioManager.play("disconnect");
      },
      onLost: () => removePeerLocally(),
    });
    recovery.socketChanged(Boolean(socketRef.current?.connected));
    if (peerData) peerData.recovery = recovery;

    // Negotiation timestamps for the link watchdog (lib/meshLinkWatchdog.js).
    pc.onsignalingstatechange = () => {
      const current = pcMapRef.current.get(userId);
      if (!current || current.pc !== pc) return;
      if (pc.signalingState === "have-local-offer") current.offeredAt = Date.now();
      else if (pc.signalingState === "stable") {
        current.offeredAt = null;
        if (pc.remoteDescription) current.negotiatedAt = Date.now();
      }
    };

    const onPcState = () => {
      if (pc.connectionState === "connected") linkReporterRef.current?.connected(userId);
      else if (pc.connectionState === "failed" || pc.iceConnectionState === "failed") {
        const current = pcMapRef.current.get(userId);
        if (current?.pc === pc) void linkReporterRef.current?.report(userId, pc, { trigger: "failed", since: current.negotiatedAt ?? null, ...linkEvidence(userId, pc) });
      }
      if (pc.connectionState === "closed") {
        recovery.dispose();
        const current = pcMapRef.current.get(userId);
        if (current && current.pc === pc) {
          pcMapRef.current.delete(userId);
          retuneShareCopies();
          remoteStreamsRef.current.delete(userId);
          setParticipants((prev) => prev.filter((p) => p.id !== userId));
        }
        return;
      }
      recovery.update({ connectionState: pc.connectionState, iceConnectionState: pc.iceConnectionState });
    };
    pc.oniceconnectionstatechange = onPcState;
    pc.onconnectionstatechange = onPcState;
  }, []);

  // Mesh link watchdog (voice reliability pass, 28 Nov 2026): an offer whose answer
  // never came, or a negotiated link whose ICE never left "checking" (lost
  // candidates), never reaches "failed", so the recovery never started and those
  // two people did not hear each other for the rest of the call.
  useEffect(() => {
    if (!isInCall) return undefined;
    const timer = setInterval(() => {
      if (!socketRef.current?.connected) return;
      const now = Date.now();
      for (const [userId, peerData] of [...pcMapRef.current.entries()]) {
        const pc = peerData?.pc;
        if (!pc || peerData.makingOffer || peerData.offering || linkAwaitsJoin(peerData)) continue;
        const decision = linkWatchdogDecision({
          signalingState: pc.signalingState,
          connectionState: pc.connectionState,
          iceConnectionState: pc.iceConnectionState,
          hasRemoteDescription: Boolean(pc.remoteDescription),
          offeredAt: peerData.offeredAt ?? null,
          negotiatedAt: peerData.negotiatedAt ?? null,
          nowMs: now,
        });
        if (decision.action !== "stalled") continue;
        if (decision.linkUp) {
          // Only a renegotiation (camera, screen share) was lost: offer it again.
          peerData.offeredAt = now;
          void (async () => {
            try {
              await pc.setLocalDescription({ type: "rollback" });
            } catch {
              /* already stable */
            }
            await renegotiateWithPeerRef.current?.(userId, peerData);
          })();
          continue;
        }
        if (peerData.recovery?.stalled()) {
          void linkReporterRef.current?.report(userId, pc, { trigger: decision.reason, since: peerData.negotiatedAt ?? null, ...linkEvidence(userId, pc) });
        }
      }
    }, WATCHDOG_TICK_MS);
    return () => clearInterval(timer);
  }, [isInCall]);

  // Links still negotiating when the socket dropped lost candidates both ways
  // (ours were never sent, the server had no socket for theirs): re-send ours,
  // and restart ICE at once on a link that dropped one so the peer sends its
  // candidates again (lib/meshIceReplay.js). Runs on group:call:resumed
  // { rejoin: true } (seat kept), or after RESUME_ANSWER_WAIT_MS without an
  // answer (a server that predates it).
  const replayOwnIce = useCallback(() => {
    const s = socketRef.current;
    const groupId = activeGroupIdRef.current;
    if (!s?.connected || !groupId || !isInCallRef.current) return;
    const replay = meshIceLogRef.current?.replayPlan(
      [...pcMapRef.current.entries()].map(([peerId, peerData]) => [peerId, peerData?.pc])
    ) || [];
    for (const { peerId, candidates } of replay) {
      for (const candidate of candidates) s.emit("group:call:ice", { groupId, toUserId: peerId, candidate });
    }
    for (const [peerId, peerData] of pcMapRef.current.entries()) {
      if (peerData?.pc && meshIceLogRef.current?.takeMissed(peerId, peerData.pc)) peerData.recovery?.stalled();
    }
  }, []);
  const replayOwnIceRef = useRef(replayOwnIce);
  replayOwnIceRef.current = replayOwnIce;
  const resumeFallbackRef = useRef(null);

  // Signaling up/down and network changes drive every peer's recovery.
  useEffect(() => {
    if (!isInCall || !socket) return undefined;
    const each = (fn) => {
      for (const peerData of pcMapRef.current.values()) {
        try { fn(peerData.recovery); } catch { /* ignore */ }
      }
    };
    // Our own candidates gathered while offline are replayed once the server
    // confirms the seat was kept (group:call:resumed { rejoin: true }, see
    // replayOwnIce below), not here: a seat lost to the grace has no links left.
    const onUp = () => {
      each((r) => r?.socketChanged(true));
    };
    const onDown = () => each((r) => r?.socketChanged(false));
    socket.on("connect", onUp);
    socket.on("disconnect", onDown);
    return () => {
      socket.off("connect", onUp);
      socket.off("disconnect", onDown);
    };
  }, [isInCall, socket]);

  // Candidates parked before the remote description was set. Also the ones
  // parked while this runs: the old loop replaced the list with its refusals
  // and lost them (lib/meshRemoteIce.js).
  const flushIce = async (pc, userId) => {
    const peerData = pcMapRef.current.get(userId);
    if (!peerData || peerData.pc !== pc) return;
    await flushPendingIce(pc, peerData, {
      makeCandidate: (candidate) => new RTCIceCandidate(candidate),
      onAdded: (candidate) => remoteIceTallyRef.current?.added(userId, pc, candidate),
    });
  };

  const startGroupCall = useCallback(async (groupId, type, memberIds = [], options = {}) => {
    if (!groupId || !type || !socketRef.current) return;
    const hangout = Boolean(options?.hangout);
    
    try {
      groupTelemetry.begin("group", "outgoing", type);
      groupTelemetry.mark("gumStart");
      const stream = await withWarmIce(acquirePreferredMic(
        acquireVoiceMicStream,
        type === "video"
          ? { video: cameraVideoConstraints() }
          : { video: false },
        IOS_NATIVE ? "" : readAudioPrefs().input
      ));
      groupTelemetry.mark("gumEnd");
      groupTelemetry.watch(groupTelemetryPeers);
      localStreamRef.current = stream;
      setLocalStream(stream);
      
      const mutedNow = primeCapturedMic(stream);
      setNoiseSuppressedTrackEnabled(!mutedNow);
      setIsMuted(mutedNow);
      
      hapticCallConnected();
      setIsInCall(true);
      setIsInitiator(true);
      isInitiatorRef.current = true;
      setCallType(type);
      setActiveGroupId(groupId);
      setIsCameraOn(type === "video");
      setIncomingCall(null);

      if (localVideoRef.current && type === "video") {
        localVideoRef.current.srcObject = stream;
        localVideoRef.current.play().catch(() => {});
      }

      // Set up peer connections for all group members
      memberIds.forEach((userId) => {
        if (userId === myIdRef.current) return;
        
        const pc = createPeerConnection({});
        // No offer on this link until the member accepts (lib/meshLinkWatchdog.js linkAwaitsJoin).
        const peerData = { pc, pendingIce: [], awaitingJoin: true };
        pcMapRef.current.set(userId, peerData);
        
        setupPeerConnection(pc, stream, userId, groupId);
        
      });

      // Ensure we're in the group socket room to receive left/ended events
      if (!socketRef.current?.connected) {
        cleanup();
        return;
      }
      socketRef.current.emit("group:join", groupId);

      // Emit start event (hangout = silent persistent voice room)
      socketRef.current.emit("group:call:start", {
        groupId,
        callType: type,
        memberIds,
        hangout,
      });

      // Immediately set the banner for the initiator, the server only pushes
      // group:call:active-banner to users who join later via group:join
      if (hangout) audioManager.play("channelJoin");
      else ringbackRef.current.start(memberIds, myIdRef.current);

      setActiveCallBanner({
        groupId,
        initiatorId: myIdRef.current,
        initiatorUsername: getUser()?.username || socketRef.current?.user?.username || "You",
        callType: type,
        hangout,
        participantCount: 1,
        participants: [myIdRef.current],
        startTime: Date.now(),
      });

    } catch (err) {
      groupTelemetryRef.current?.finish("failed");
      voiceMicErrorToast(err, { toast, t: tRuntime, askMessage: "Microphone permission required" });
      cleanup();
    }
  }, [cleanup, setupPeerConnection, toast]);

  const acceptGroupCall = useCallback(async (groupId, type, fromUser) => {
    if (!groupId || !fromUser?.id || !socketRef.current) return;
    if (isInCallRef.current) return;
    
    try {
      audioManager.stop("incomingCall");
      acceptCueAtRef.current = Date.now();
      audioManager.play("callAccept");

      groupTelemetry.begin("group", "incoming", type);
      groupTelemetry.mark("gumStart");
      const stream = await withWarmIce(acquirePreferredMic(
        acquireVoiceMicStream,
        type === "video"
          ? { video: cameraVideoConstraints() }
          : { video: false },
        IOS_NATIVE ? "" : readAudioPrefs().input
      ));
      groupTelemetry.mark("gumEnd");
      groupTelemetry.watch(groupTelemetryPeers);
      localStreamRef.current = stream;
      setLocalStream(stream);
      
      const mutedNow = primeCapturedMic(stream);
      setNoiseSuppressedTrackEnabled(!mutedNow);
      setIsMuted(mutedNow);
      
      hapticCallConnected();
      setIsInCall(true);
      setIsInitiator(false);
      setCallType(type);
      setActiveGroupId(groupId);
      setIsCameraOn(type === "video");
      setIncomingCall(null);

      if (localVideoRef.current && type === "video") {
        localVideoRef.current.srcObject = stream;
        localVideoRef.current.play().catch(() => {});
      }

      // Register the initiator in participants with correct username immediately
      //, before WebRTC ontrack fires (which would fall back to 'Member')
      setParticipants([buildCallParticipant(fromUser, {
        hasVideo: type === "video",
        hasAudio: true,
      })].filter(Boolean));

      // Join the group socket room so group:call:left/ended events are received
      if (!socketRef.current?.connected) {
        cleanup();
        return;
      }
      socketRef.current.emit("group:join", groupId);

      // Send accept signal - initiator will then send offer
      socketRef.current.emit("group:call:accept", {
        groupId,
        toUserId: fromUser.id,
      });

      setActiveCallBanner((prev) => prev ?? {
        groupId,
        initiatorId: fromUser.id,
        initiatorUsername: fromUser.username || "Unknown",
        callType: type,
        participantCount: 2,
        participants: [fromUser.id, myIdRef.current],
        startTime: Date.now(),
      });

    } catch (err) {
      groupTelemetryRef.current?.finish("failed");
      voiceMicErrorToast(err, { toast, t: tRuntime, askMessage: "Microphone permission required" });
      cleanup();
    }
  }, [cleanup, isInCall, toast]);

  const declineCall = useCallback((groupId, fromUserId, fromUser, callType) => {
    if (socketRef.current?.connected) {
      socketRef.current.emit("group:call:decline", { groupId, toUserId: fromUserId });
    }
    audioManager.stop("incomingCall");
    audioManager.play("callReject");
    setIncomingCall(null);
    // Keep the ongoing call banner visible so the user can join later
    setActiveCallBanner((prev) => prev ?? {
      groupId,
      initiatorId: fromUserId,
      initiatorUsername: fromUser?.username || "Unknown",
      callType: callType || "voice",
      participantCount: 1,
      participants: fromUserId ? [fromUserId] : [],
      startTime: Date.now(),
    });
  }, []);

  // Leave only removes THIS user from the room, never force-ends for others.
  // Use ref so a stale closed-over activeGroupId cannot skip the leave emit.
  const leaveCall = useCallback(() => {
    if (isInCallRef.current) audioManager.play("channelLeave");
    const gid = activeGroupIdRef.current;
    if (gid && socketRef.current?.connected) {
      socketRef.current.emit("group:call:leave", { groupId: gid });
    }
    cleanup();
  }, [cleanup]);

  /** Create+send offer to one peer; sets makingOffer for glare detection. */
  const renegotiateWithPeer = useCallback(async (userId, peerData, opts = {}) => {
    if (!peerData?.pc || !socketRef.current?.connected) return;
    if (peerData.pc.connectionState === "closed" || peerData.pc.signalingState === "closed") {
      return;
    }
    // Pre-created link of a rung member who has not joined: the server would drop
    // the offer (no seat) and the watchdog then reported a false "answer-timeout".
    // Tracks added meanwhile ride on the first offer once they accept.
    if (linkAwaitsJoin(peerData)) return;
    if (opts.iceRestart) {
      // Valid TURN credentials for the restart's gathering (refreshed ones reach
      // every live pc via setConfiguration); bounded.
      await ensureIceServersForCall({ timeoutMs: 2500 });
      // An offer whose answer never came (lost on a dead socket, relay refused)
      // held the link in have-local-offer, and every restart below gave up on it:
      // the pair stayed silent until the give-up removed them. Roll it back.
      const plan = peerData.makingOffer ? "none" : staleOfferPlan(peerData.pc);
      if (!socketRef.current?.connected || peerData.pc.signalingState === "closed") return;
      if (plan === "resend") {
        // The first offer of this link: send it again unchanged (lib/meshLinkWatchdog.js).
        socketRef.current.emit("group:call:offer", {
          groupId: activeGroupIdRef.current || activeGroupId,
          toUserId: userId,
          offer: peerData.pc.localDescription,
          callType: callTypeRef.current || callType || "voice",
        });
        peerData.offeredAt = Date.now();
        return;
      }
      if (plan === "rollback") {
        try {
          await peerData.pc.setLocalDescription({ type: "rollback" });
        } catch {
          /* not rollback-able: the wait below gives up as before */
        }
      }
    }
    // Wait for stable, concurrent shares / answers can briefly leave have-*-offer
    for (let attempt = 0; attempt < 10; attempt += 1) {
      if (peerData.pc.signalingState === "stable") break;
      await new Promise((r) => setTimeout(r, 100));
    }
    if (peerData.pc.signalingState !== "stable") {
      console.warn(`[GroupCall] skip renegotiate, signalingState=${peerData.pc.signalingState} peer=${userId}`);
      return;
    }
    peerData.makingOffer = true;
    try {
      const offer = await peerData.pc.createOffer(opts.iceRestart ? { iceRestart: true } : undefined);
      await commitLocalDescription(peerData.pc, offer);
      const screen = peerData.screenSender
        ? announcementFromSenders(
            peerData.pc,
            screenStreamRef.current,
            peerData.screenSender,
            peerData.screenAudioSender
          )
        : null;
      socketRef.current.emit("group:call:offer", {
        groupId: activeGroupId,
        toUserId: userId,
        offer: peerData.pc.localDescription,
        callType: callTypeRef.current || callType || "voice",
        ...(screen ? { screen } : {}),
      });
    } catch (err) {
      console.error(`[GroupCall] renegotiate failed for ${userId}:`, err);
    } finally {
      peerData.makingOffer = false;
    }
  }, [activeGroupId, callType]);

  useEffect(() => {
    renegotiateWithPeerRef.current = renegotiateWithPeer;
  }, [renegotiateWithPeer]);

  // Every remote tile renders our mic / headphones / camera badges from this
  // presentation-only signal. Publish on every change, whenever the roster
  // grows (late joiners), and ask for everyone's state when we join or our
  // socket reconnects, otherwise remote badges only appeared after a toggle.
  const localMediaStateRef = useRef({ muted: false, cameraOn: false, deafened: false });
  localMediaStateRef.current = { muted: Boolean(isMuted), cameraOn: Boolean(isCameraOn), deafened: Boolean(deafened) };
  const emitGroupMediaState = useCallback((opts = {}) => {
    const groupId = activeGroupIdRef.current;
    const s = socketRef.current;
    if (!groupId || !s?.connected || !isInCallRef.current) return;
    s.emit("group:call:media-state", {
      groupId,
      ...localMediaStateRef.current,
      ...(opts.requestState ? { requestState: true } : {}),
    });
  }, []);
  const emitGroupMediaStateRef = useRef(emitGroupMediaState);
  emitGroupMediaStateRef.current = emitGroupMediaState;
  const groupMediaActive = Boolean(isInCall && activeGroupId);
  const participantCount = participants.length;
  useEffect(() => {
    if (!groupMediaActive) return;
    emitGroupMediaState();
  }, [groupMediaActive, activeGroupId, isMuted, isCameraOn, deafened, participantCount, emitGroupMediaState]);
  useEffect(() => {
    if (!groupMediaActive) return undefined;
    emitGroupMediaState({ requestState: true });
    const s = socket;
    if (!s) return undefined;
    const onReconnect = () => emitGroupMediaState({ requestState: true });
    s.on("connect", onReconnect);
    return () => s.off("connect", onReconnect);
  }, [groupMediaActive, activeGroupId, socket, emitGroupMediaState]);

  const participantsWithMedia = useMemo(() => {
    if (!participants.length) return participants;
    let changed = false;
    const next = participants.map((p) => {
      const st = remoteMediaStates[p.id];
      if (!st) return p;
      if (p.isMuted === st.muted && p.isCameraOn === st.cameraOn && p.isDeafened === st.deafened) return p;
      changed = true;
      return { ...p, isMuted: st.muted, isCameraOn: st.cameraOn, isDeafened: st.deafened };
    });
    return changed ? next : participants;
  }, [participants, remoteMediaStates]);

  const setMicEnabled = useCallback((enabled, { persist = false, sound = true } = {}) => {
    if (deafenedRef.current && enabled) return;
    const track = localStreamRef.current?.getAudioTracks()[0];
    if (!track) return;
    if (track.enabled === enabled) {
      // UI, processed track and the noise-suppression raw track drifted apart:
      // resync all three without a sound (same rule as useCall).
      setNoiseSuppressedTrackEnabled(enabled);
      setIsMuted(!enabled);
      return;
    }
    track.enabled = enabled;
    setNoiseSuppressedTrackEnabled(enabled);
    const nextMuted = !enabled;
    setIsMuted(nextMuted);
    if (persist) writeLocalMute(nextMuted);
    if (!nextMuted) mutedByDeafenRef.current = false;
    if (sound) audioManager.play(nextMuted ? "mute" : "unmute");
  }, []);
  const setMicEnabledRef = useRef(setMicEnabled);
  setMicEnabledRef.current = setMicEnabled;

  const toggleMute = useCallback(() => {
    const track = localStreamRef.current?.getAudioTracks()[0];
    if (!track) return;
    setMicEnabled(!track.enabled, { persist: true });
  }, [setMicEnabled]);

  useEffect(() => {
    const onPtt = (event) => {
      if (!isInCallRef.current) return;
      setMicEnabledRef.current?.(Boolean(event.detail?.down), { persist: false });
    };
    window.addEventListener("descall:ptt", onPtt);
    return () => window.removeEventListener("descall:ptt", onPtt);
  }, []);

  const toggleDeafen = useCallback(() => {
    const next = !deafenedRef.current;
    deafenedRef.current = next;
    setDeafened(next);
    for (const [userId, el] of remoteAudioRefs.current.entries()) {
      el.muted = next;
      if (next) applyPlaybackGain(el, 0);
      else {
        const stored = participantVolumeRef.current.get(String(userId));
        applyPlaybackGain(el, stored == null ? 1 : stored);
      }
    }
    const track = localStreamRef.current?.getAudioTracks()?.[0];
    if (next) {
      if (track?.enabled) {
        track.enabled = false;
        setNoiseSuppressedTrackEnabled(false);
        setIsMuted(true);
        mutedByDeafenRef.current = true;
      }
      audioManager.play("deafen");
    } else {
      if (mutedByDeafenRef.current && track) {
        track.enabled = true;
        setNoiseSuppressedTrackEnabled(true);
        setIsMuted(false);
        mutedByDeafenRef.current = false;
      }
      audioManager.play("undeafen");
    }
  }, []);

  const toggleCamera = useCallback(async () => {
    if (isCameraOn) {
      const videoTrack = localStreamRef.current?.getVideoTracks()[0];
      if (videoTrack) {
        videoTrack.enabled = false;
      }
      if (localVideoRef.current) localVideoRef.current.style.display = "none";
      setIsCameraOn(false);
    } else {
      try {
        let videoTrack = localStreamRef.current?.getVideoTracks()[0];
        let addedNewTrack = false;

        if (videoTrack) {
          videoTrack.enabled = true;
        } else {
          const videoDeviceId = videoInputIdRef.current;
          const videoStream = await navigator.mediaDevices.getUserMedia({
            video: videoDeviceId
              ? { deviceId: { exact: videoDeviceId }, width: { ideal: 1280 }, height: { ideal: 720 } }
              : cameraVideoConstraints(),
          });
          videoTrack = videoStream.getVideoTracks()[0];

          if (localStreamRef.current) {
            localStreamRef.current.addTrack(videoTrack);
          }

          // Update call type BEFORE renegotiate so offer metadata says "video"
          setCallType("video");
          callTypeRef.current = "video";

          for (const [userId, peerData] of pcMapRef.current.entries()) {
            try {
              peerData.pc.addTrack(videoTrack, localStreamRef.current);
              await renegotiateWithPeer(userId, peerData);
            } catch (err) {
              console.error(`[GroupCall] camera addTrack failed for ${userId}:`, err);
            }
          }
          addedNewTrack = true;
        }

        if (localVideoRef.current) {
          localVideoRef.current.style.display = "block";
          localVideoRef.current.srcObject = localStreamRef.current;
          localVideoRef.current.play().catch(() => {});
        }
        setIsCameraOn(true);
        if (!addedNewTrack) {
          setCallType("video");
          callTypeRef.current = "video";
        }
      } catch (err) {
        console.error("[GroupCall] toggleCamera failed:", err);
      }
    }
  }, [isCameraOn, renegotiateWithPeer]);

  const startScreenShare = useCallback(async (quality, opts = {}) => {
    console.log('[GroupScreenShare] startScreenShare called, quality:', quality);
    // 12 s budget from the pick, start card, screen:telemetry (lib/screenShareStart.js).
    let run = null;
    let stream = null;
    const stopLate = (late) => {
      try {
        late?.getTracks?.().forEach((t) => t.stop());
      } catch {
        /* already stopped */
      }
    };
    try {
      // Use provided quality or fall back to current state
      const effectiveQuality = quality || screenQuality;
      
      // Read the ref, not the render's `isScreenSharing`: restartScreenShareWithQuality
      // calls this right after stopScreenShare, from the same (sharing) render, and the
      // stale flag aborted the restart, so a quality change ended the share for good.
      if (isScreenSharingRef.current || screenStreamRef.current || screenStartingRef.current) {
        console.log('[GroupScreenShare] abort: already sharing or starting');
        return;
      }
      screenStartingRef.current = true;
      setScreenStarting(true);
      run = beginScreenStart({
        kind: "group",
        isRetry: Boolean(opts?.retry),
        retry: () => startScreenShareRef.current?.(effectiveQuality, { retry: true }),
        emit: (summary) => {
          if (socketRef.current?.connected) socketRef.current.emit("screen:telemetry", { ...summary, mode: "mesh" });
        },
      });

      const peerCount = Math.max(1, pcMapRef.current.size);
      const { width, height, fps: frameRate } = resolveScreenCaptureSize(effectiveQuality, { peerCount: peerCount + 1 });
      const maxBitrate = screenBitrateForPeerCount(peerCount, effectiveQuality.resolution || "720p", frameRate);
      
      stream = await run.race(captureScreenShareStream({
        width,
        height,
        fps: frameRate,
        // Full OS picker on desktop (window / screen / tab), DES-10.
        preferTab: false,
        pickSource: showElectronScreenPicker,
        // "Video only": this PC cannot leave the call out of system audio.
        notify: (msg) => toastRef.current?.(msg, "info"),
        onPicked: run.picked,
      }), stopLate);
      run.captured();

      const screenTrack = stream.getVideoTracks()[0];
      await run.race(optimizeScreenShareTrack(screenTrack, {
        width,
        height,
        fps: frameRate,
        contentHint: effectiveQuality.contentHint || "motion",
        resolution: effectiveQuality.resolution,
        peerCount,
        transport: "mesh",
      }));
      // CPU fallback without per-sender codec switching: re-offer to that peer.
      screenEncoderFor(screenTrack)?.setRenegotiator(async ({ pc }) => {
        for (const [uid, pd] of pcMapRef.current.entries()) {
          if (pd?.pc === pc) await renegotiateWithPeerRef.current?.(uid, pd);
        }
      });
      if (screenTrack.readyState !== "live") {
        stream.getTracks().forEach((t) => t.stop());
        stream = null;
        run.abandon();
        return;
      }

      if (isMobileScreenCapture()) {
        toast(
          tRuntime("Share your entire screen so switching apps keeps the broadcast alive."),
          "info"
        );
      }

      const { track: screenAudioTrack } = await run.race(ensureScreenShareAudioTrack(stream));
      run.publishing();
      if (!screenAudioTrack) {
        toast(
          tRuntime(
            isMobileScreenCapture()
              ? "This device can’t share system/tab audio with screen share."
              : "No system/tab audio selected, enable “Share audio” in the picker for sound."
          ),
          "info"
        );
      }

      screenStreamRef.current = stream;
      setScreenStream(stream);
      intentionalScreenStopRef.current = false;
      screenEndedInBackgroundRef.current = false;
      pulseCallWakeLock();

      // Announce BEFORE renegotiation so remotes set expectScreenShare
      // before ontrack fires (avoids mis-classifying / missing the stream).
      if (socketRef.current?.connected) {
        socketRef.current.emit("group:screen:start", {
          groupId: activeGroupId,
          screen: sanitizeScreenAnnouncement({ streamId: stream.id }),
        });
      }
      
      // Always addTrack with the dedicated screen stream for every peer.
      // replaceTrack does NOT fire ontrack on the remote side, the remote
      // peer would never learn about the screen stream and shows black.
      for (const [userId, peerData] of pcMapRef.current.entries()) {
        try {
          const sender = addDedicatedSender(peerData.pc, screenTrack, stream);
          if (screenAudioTrack && !peerData.screenAudioSender) {
            peerData.screenAudioSender = addDedicatedSender(peerData.pc, screenAudioTrack, stream);
          }
          // Store per-peer so stopScreenShare can removeTrack precisely
          peerData.screenSender = sender;
          await optimizeScreenShareSender(sender, {
            maxBitrate,
            maxFramerate: frameRate,
            pc: peerData.pc,
            copies: peerCount,
          });

          await renegotiateWithPeer(userId, peerData);
        } catch (err) {
          console.error(`[GroupCall] Screen share addTrack failed for ${userId}:`, err);
        }
      }

      // Set local preview after all operations complete
      if (screenVideoRef.current) {
        screenVideoRef.current.srcObject = stream;
        screenVideoRef.current.play().catch(() => {});
      }

      // Handle screen share end from the browser picker or source lifecycle.
      screenTrack.onended = () => {
        if (intentionalScreenStopRef.current) {
          intentionalScreenStopRef.current = false;
          return;
        }
        if (typeof document !== "undefined" && document.visibilityState === "hidden") {
          screenEndedInBackgroundRef.current = true;
        }
        stopScreenShareRef.current?.();
      };

      isScreenSharingRef.current = true;
      setIsScreenSharing(true);
      if (!opts?.quiet) audioManager.play("screenShareStart");
      run.done({ peers: pcMapRef.current.size, audio: screenAudioTrack ? "on" : "off" });
    } catch (err) {
      // Never leave a half-started capture behind (timeout or a failure after the capture).
      if (stream && screenStreamRef.current !== stream) stopLate(stream);
      const reason = run ? run.fail(err, { peers: pcMapRef.current.size }) : "failed";
      if (reason === "cancel") return;
      console.error("[GroupScreenShare] failed:", reason, err);
      // The start card shows the failure with Tekrar dene; without one (no run) a toast.
      if (!run) toast(tRuntime(err?.message || "Could not start screen share."), "error");
    } finally {
      if (run) {
        screenStartingRef.current = false;
        setScreenStarting(false);
      }
    }
  }, [isScreenSharing, activeGroupId, screenQuality, renegotiateWithPeer, toast]);

  useEffect(() => {
    startScreenShareRef.current = startScreenShare;
  }, [startScreenShare]);

  const stopScreenShare = useCallback(async (opts = {}) => {
    if (!isScreenSharing) return;
    intentionalScreenStopRef.current = true;
    
    // Remove the dedicated screen sender from every peer and renegotiate
    for (const [userId, peerData] of pcMapRef.current.entries()) {
      try {
        const screenSender = peerData.screenSender;
        const screenAudioSender = peerData.screenAudioSender;
        if (!screenSender && !screenAudioSender) continue;
        stopDedicatedSender(peerData.pc, screenSender);
        delete peerData.screenSender;
        stopDedicatedSender(peerData.pc, screenAudioSender);
        delete peerData.screenAudioSender;

        await renegotiateWithPeer(userId, peerData);
      } catch (err) {
        console.error(`[GroupCall] Screen share removeTrack failed for ${userId}:`, err);
      }
    }
    
    // Clean up references and state
    screenSenderRef.current = null;

    if (screenAudioCtxRef.current) {
      try { screenAudioCtxRef.current.close(); } catch { /* ignore */ }
      screenAudioCtxRef.current = null;
    }
    
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => t.stop());
      screenStreamRef.current = null;
    }
    
    // Clear local preview after cleanup
    if (screenVideoRef.current) {
      screenVideoRef.current.srcObject = null;
      screenVideoRef.current.load(); // Force release
    }
    
    setScreenStream(null);
    isScreenSharingRef.current = false;
    setIsScreenSharing(false);
    
    if (socketRef.current?.connected) {
      socketRef.current.emit("group:screen:stop", { groupId: activeGroupId });
    }
    if (!opts?.quiet) audioManager.play("screenShareStop");
  }, [activeGroupId, isScreenSharing, renegotiateWithPeer]);

  useEffect(() => {
    stopScreenShareRef.current = stopScreenShare;
  }, [stopScreenShare]);

  const restartScreenShareWithQuality = useCallback(
    async (nextQuality) => {
      if (!isScreenSharing) {
        setScreenQuality(nextQuality);
        screenQualityRef.current = nextQuality;
        return;
      }
      await stopScreenShare({ quiet: true });
      await new Promise((r) => setTimeout(r, 150));
      setScreenQuality(nextQuality);
      screenQualityRef.current = nextQuality;
      await startScreenShare(nextQuality, { quiet: true });
    },
    [isScreenSharing, startScreenShare, stopScreenShare]
  );

  // Ask the server whether a given group currently has an active call, and
  // (re)apply the resulting banner. Call this whenever the chat UI opens or
  // switches to a group, the live group:call:banner-update push only
  // reaches clients that were connected *and* already knew about the group
  // at the moment it fired, so a client that was offline, mid-reconnect, or
  // simply hadn't opened that group chat yet would otherwise never learn an
  // ongoing call exists until something else happens to re-trigger a push.
  const checkGroupCallStatus = useCallback((groupId) => {
    if (!groupId || !socketRef.current?.connected) return;
    socketRef.current.emit("group:call:check", { groupId });
  }, []);

  // Track which group the chat UI currently has open so a socket reconnect
  // can re-sync that group's banner (see onConnect below).
  const setViewingGroupId = useCallback((groupId) => {
    viewingGroupIdRef.current = groupId || null;
    if (groupId) checkGroupCallStatus(groupId);
  }, [checkGroupCallStatus]);

  useEffect(() => {
    if (!socket) return;

    const onConnect = () => {
      if (isInCallRef.current && activeGroupIdRef.current) {
        socket.emit("group:call:resume", { groupId: activeGroupIdRef.current });
        // The answer (group:call:resumed) replays our ICE; a server without it never answers.
        clearTimeout(resumeFallbackRef.current);
        resumeFallbackRef.current = setTimeout(() => {
          resumeFallbackRef.current = null;
          replayOwnIceRef.current?.();
        }, RESUME_ANSWER_WAIT_MS);
      } else if (viewingGroupIdRef.current) {
        // Not in a call ourselves, re-sync in case someone else started or
        // ended one in the group we're currently viewing while we were away.
        socket.emit("group:call:check", { groupId: viewingGroupIdRef.current });
      }
    };
    const onIncoming = ({ groupId, fromUser, callType: type, groupName } = {}) => {
      if (groupName) groupNameRef.current = groupName;
      const myId = myIdRef.current;
      if (!groupId || !fromUser?.id) return;
      if (myId && fromUser.id === myId) return;

      // Deduplicate dual delivery (user room + group room)
      const now = Date.now();
      const prevAt = incomingDedupeRef.current.get(groupId) || 0;
      if (now - prevAt < 2500) return;
      incomingDedupeRef.current.set(groupId, now);

      if (isInCallRef.current || callOccupancyRef?.current?.dmMode) {
        socket.emit("group:call:busy", { groupId, toUserId: fromUser.id });
        return;
      }

      setIncomingCall({ groupId, fromUser, callType: type || "voice", groupName: groupName || null });
      audioManager.play("incomingCall", { loop: true });
      notificationService.groupCall({
        groupName: groupName || "Grup",
        groupId,
        from: fromUser.username,
      });
    };

    socket.on("connect", onConnect);
    socket.on("group:call:incoming", onIncoming);
    return () => {
      socket.off("connect", onConnect);
      socket.off("group:call:incoming", onIncoming);
      clearTimeout(resumeFallbackRef.current);
      resumeFallbackRef.current = null;
    };
  }, [socket]);

  useEffect(() => {
    if (!socket) return;
    
    const myId = myIdRef.current || currentUserId || getUser()?.id || null;
    if (myId) myIdRef.current = myId;

    const onAccept = async ({ groupId, fromUserId, fromUser }) => {
      if (!fromUserId) return;
      const now = Date.now();
      ringbackRef.current?.answered();
      if (now - acceptCueAtRef.current >= 1200) {
        acceptCueAtRef.current = now;
        audioManager.play("callAccept");
      }
      
      const stream = localStreamRef.current;
      if (!stream) return;

      // Register participant with correct username before peer connection fires ontrack
      setParticipants((prev) => {
        const exists = prev.find((p) => p.id === fromUserId);
        if (exists) {
          return prev.map((p) => p.id === fromUserId
            ? {
                ...p,
                ...pickEquippedCosmetics(fromUser),
                username: fromUser?.username || p.username,
                avatarUrl: fromUser?.avatar_url || fromUser?.avatarUrl || p.avatarUrl,
              }
            : p
          );
        }
        return [...prev, buildCallParticipant(fromUser || { id: fromUserId }, {
          id: fromUserId,
          hasVideo: callTypeRef.current === "video",
          hasAudio: true,
        })].filter(Boolean);
      });

      try {
        // Reuse existing PC if we already created one for this peer (startGroupCall pre-creates)
        let peerData = pcMapRef.current.get(fromUserId);
        let pc = peerData?.pc;
        if (!pc || pc.connectionState === "closed" || pc.connectionState === "failed") {
          safeClosePeer(pc);
          pc = createPeerConnection({});
          peerData = { pc, pendingIce: peerData?.pendingIce || [], fromUser };
          pcMapRef.current.set(fromUserId, peerData);
          setupPeerConnection(pc, stream, fromUserId, groupId);
        } else {
          peerData.fromUser = fromUser || peerData.fromUser;
        }
        // They have a seat now: offers reach them.
        peerData.awaitingJoin = false;

        // Flush any ICE that arrived before the PC existed
        const early = pendingIceByUserRef.current.get(fromUserId);
        if (early?.length) {
          peerData.pendingIce = [...(peerData.pendingIce || []), ...early];
          pendingIceByUserRef.current.delete(fromUserId);
        }

        // Deduplicate with concurrent participant-joined (accept path emits both)
        if (peerData.offering || pc.signalingState === "have-local-offer") return;

        // Include an active share in the late accepter's initial SDP. The
        // participant-joined path already does this; onAccept must match it.
        const screenTrack = screenStreamRef.current?.getVideoTracks()[0];
        if (screenTrack && screenTrack.readyState === "live" && !peerData.screenSender) {
          const sender = addDedicatedSender(pc, screenTrack, screenStreamRef.current);
          peerData.screenSender = sender;
          const screenAudioTrack = screenStreamRef.current?.getAudioTracks()[0];
          if (screenAudioTrack && !peerData.screenAudioSender) {
            peerData.screenAudioSender = addDedicatedSender(pc, screenAudioTrack, screenStreamRef.current);
          }
          // One more copy on the same uplink: every copy gets its new share.
          await retuneMeshScreenSenders([...pcMapRef.current.values()]);
        }

        peerData.offering = true;
        peerData.makingOffer = true;
        try {
          const offer = await pc.createOffer();
          await commitLocalDescription(pc, offer);
          peerData.lastOfferAt = Date.now();

          const screen = peerData.screenSender
            ? announcementFromSenders(pc, screenStreamRef.current, peerData.screenSender, peerData.screenAudioSender)
            : null;
          socket.emit("group:call:offer", {
            groupId,
            toUserId: fromUserId,
            offer: pc.localDescription,
            callType: callTypeRef.current || "voice",
            ...(screen ? { screen } : {}),
          });
        } finally {
          peerData.makingOffer = false;
          peerData.offering = false;
        }

      } catch (err) {
      }
    };

    // Handle when a new participant joins an existing call.
    // IMPORTANT: startGroupCall pre-creates PCs for all members, we must still
    // send an offer (same as onAccept). Early-returning when PC exists left
    // chat/banner joiners with silent dead peer connections.
    const playAcceptOnce = () => {
      const now = Date.now();
      ringbackRef.current?.answered();
      if (now - acceptCueAtRef.current < 1200) return;
      acceptCueAtRef.current = now;
      audioManager.play("callAccept");
    };

    const onParticipantJoined = async ({ groupId, fromUserId, fromUser }) => {
      if (!fromUserId || fromUserId === myIdRef.current) return;
      if (!isInCallRef.current) return;
      if (groupId && activeGroupIdRef.current && groupId !== activeGroupIdRef.current) return;
      if (Date.now() - acceptCueAtRef.current < 1200) {
        /* connect cue already played for this pickup */
      } else if (ringbackRef.current?.isRinging()) {
        playAcceptOnce();
      } else {
        // Their Market 2.0 join sound (once, throttled) or the standard join tone.
        playJoinCue({ ...(fromUser || {}), id: fromUserId });
      }

      // Update username if we already have this participant with 'Member' placeholder
      setParticipants((prev) => {
        const exists = prev.find((p) => p.id === fromUserId);
        if (exists) {
          return prev.map((p) =>
            p.id === fromUserId
              ? {
                  ...p,
                  ...pickEquippedCosmetics(fromUser),
                  username: fromUser?.username || fromUser?.displayName || p.username,
                  avatarUrl: fromUser?.avatar_url || fromUser?.avatarUrl || p.avatarUrl,
                }
              : p
          );
        }
        return [...prev, buildCallParticipant(fromUser || { id: fromUserId }, {
          id: fromUserId,
          hasVideo: callTypeRef.current === "video",
          hasAudio: true,
        })].filter(Boolean);
      });
      
      const stream = localStreamRef.current;
      if (!stream) return;

      try {
        let peerData = pcMapRef.current.get(fromUserId);
        let pc = peerData?.pc;
        if (!pc || pc.connectionState === "closed" || pc.connectionState === "failed") {
          safeClosePeer(pc);
          pc = createPeerConnection({});
          peerData = { pc, pendingIce: peerData?.pendingIce || [], fromUser };
          pcMapRef.current.set(fromUserId, peerData);
          setupPeerConnection(pc, stream, fromUserId, groupId);
        } else {
          peerData.fromUser = fromUser || peerData.fromUser;
        }
        // They have a seat now: offers reach them.
        peerData.awaitingJoin = false;

        const early = pendingIceByUserRef.current.get(fromUserId);
        if (early?.length) {
          peerData.pendingIce = [...(peerData.pendingIce || []), ...early];
          pendingIceByUserRef.current.delete(fromUserId);
        }

        // If we're currently screen sharing, add the screen track to this new peer
        const screenTrack = screenStreamRef.current?.getVideoTracks()[0];
        if (screenTrack && screenTrack.readyState === "live" && !peerData.screenSender) {
          const sender = addDedicatedSender(pc, screenTrack, screenStreamRef.current);
          peerData.screenSender = sender;
          const screenAudioTrack = screenStreamRef.current?.getAudioTracks()[0];
          if (screenAudioTrack && !peerData.screenAudioSender) {
            peerData.screenAudioSender = addDedicatedSender(pc, screenAudioTrack, screenStreamRef.current);
          }
          // One more copy on the same uplink: every copy gets its new share.
          await retuneMeshScreenSenders([...pcMapRef.current.values()]);
        }

        // Wait briefly if a prior offer/answer is in flight
        for (let attempt = 0; attempt < 8; attempt += 1) {
          if (pc.signalingState === "stable") break;
          await new Promise((r) => setTimeout(r, 80));
        }
        // Already negotiating / recently offered (accept emits accepted + participant-joined)
        if (peerData.offering) return;
        if (pc.signalingState === "have-local-offer" || pc.signalingState === "have-remote-offer") return;
        if (peerData.lastOfferAt && Date.now() - peerData.lastOfferAt < 2000) return;
        // Already connected to this peer, join re-notify shouldn't renegotiate
        if (pc.connectionState === "connected" || pc.connectionState === "connecting") return;
        if (pc.signalingState !== "stable") {
          console.warn(`[GroupCall] participant-joined: skip offer, state=${pc.signalingState}`);
          return;
        }

        peerData.offering = true;
        peerData.makingOffer = true;
        try {
          const offer = await pc.createOffer();
          await commitLocalDescription(pc, offer);
          peerData.lastOfferAt = Date.now();

          const screen = peerData.screenSender
            ? announcementFromSenders(pc, screenStreamRef.current, peerData.screenSender, peerData.screenAudioSender)
            : null;
          socket.emit("group:call:offer", {
            groupId,
            toUserId: fromUserId,
            offer: pc.localDescription,
            callType: callTypeRef.current || "voice",
            ...(screen ? { screen } : {}),
          });
        } finally {
          peerData.makingOffer = false;
          peerData.offering = false;
        }

      } catch (err) {
        console.error("[GroupCall] participant-joined offer failed:", err);
      }
    };

    const onAnswer = async ({ groupId, fromUserId, answer }) => {
      if (!fromUserId || !answer) return;
      
      const peerData = pcMapRef.current.get(fromUserId);
      if (!peerData) {
        return;
      }

      try {
        // Only accept the answer when we're waiting for one (have-local-offer).
        // This correctly handles both initial setup and subsequent renegotiations
        // (screen share, camera toggle, etc.) without blocking any of them.
        if (peerData.pc.signalingState !== 'have-local-offer') {
          return;
        }
        
        await peerData.pc.setRemoteDescription(new RTCSessionDescription(answer));
        await flushIce(peerData.pc, fromUserId);
        // Never touch track.enabled here: mute / push-to-talk / camera off own
        // it (see setMicEnabled). Re-enabling on every answer (a screen share
        // renegotiates every link) turned the processed mic on while the
        // noise-suppression raw track stayed off (groupCallMuteRenegotiation.selftest).
      } catch (err) {
      }
    };

    const onOffer = async ({ groupId, fromUserId, offer, screen }) => {
      if (!fromUserId || !offer) return;
      const incomingScreen = sanitizeScreenAnnouncement(screen);
      
      const peerData = pcMapRef.current.get(fromUserId);
      if (peerData && incomingScreen) {
        peerData.screenAnnouncement = mergeScreenAnnouncement(peerData.screenAnnouncement, incomingScreen);
        peerData.expectScreenShare = true;
      }
      if (!peerData) {
        // If we don't have a PC yet, we need to wait for the stream
        const stream = localStreamRef.current;
        if (!stream) {
          return;
        }
        
        const pc = createPeerConnection({});
        const early = pendingIceByUserRef.current.get(fromUserId) || [];
        pendingIceByUserRef.current.delete(fromUserId);
        const newPeerData = {
          pc,
          pendingIce: [...early],
          makingOffer: false,
          screenAnnouncement: incomingScreen,
          expectScreenShare: Boolean(incomingScreen),
        };
        pcMapRef.current.set(fromUserId, newPeerData);
        
        setupPeerConnection(pc, stream, fromUserId, groupId);

        // If we are already screen-sharing, attach screen before answering
        const screenTrack = screenStreamRef.current?.getVideoTracks()[0];
        if (screenTrack && screenTrack.readyState === "live") {
          try {
            const sender = addDedicatedSender(pc, screenTrack, screenStreamRef.current);
            newPeerData.screenSender = sender;
            const screenAudioTrack = screenStreamRef.current?.getAudioTracks()[0];
            if (screenAudioTrack) {
              newPeerData.screenAudioSender = addDedicatedSender(pc, screenAudioTrack, screenStreamRef.current);
            }
            void retuneMeshScreenSenders([...pcMapRef.current.values()]);
          } catch (err) {
            console.warn("[GroupCall] attach screen on new PC failed:", err);
          }
        }

        try {
          await pc.setRemoteDescription(new RTCSessionDescription(offer));
          await flushIce(pc, fromUserId);
          const answer = await pc.createAnswer();
          await commitLocalDescription(pc, answer);
          // Local tracks keep the mute / camera state the user chose.
          socket.emit("group:call:answer", {
            groupId,
            toUserId: fromUserId,
            answer: pc.localDescription,
          });
        } catch (err) {
          console.error(`[GroupCall] initial answer failed for ${fromUserId}:`, err);
        }
        return;
      }

      // An offer from them means they are seated.
      peerData.awaitingJoin = false;
      try {
        const polite = isPolitePeer(myIdRef.current, fromUserId);
        const { accepted, rolledBack } = await applyRemoteOffer(peerData.pc, offer, {
          polite,
          makingOffer: Boolean(peerData.makingOffer),
        });

        if (!accepted) {
          // Impolite peer ignored remote offer during glare, we keep our local offer.
          // Remote (polite) will roll back and answer us; they re-offer their screen after.
          console.warn(`[GroupCall] glare: ignored remote offer from ${fromUserId}`);
          return;
        }

        // Candidates that arrived while the offer was being applied were parked
        // (no remote description yet). A joiner's links are pre-created, so every
        // offer from the people already in the call takes this path; without the
        // flush the joiner never had their candidates (Dec 2026, no-remote-cands).
        await flushIce(peerData.pc, fromUserId);

        const answer = await peerData.pc.createAnswer();
        await commitLocalDescription(peerData.pc, answer);
        // Local tracks keep the mute / camera state the user chose.
        socket.emit("group:call:answer", {
          groupId,
          toUserId: fromUserId,
          answer: peerData.pc.localDescription,
        });

        // After rolling back our offer to accept theirs, re-send ours if we still
        // have a live screen or camera track that needs to be signaled.
        if (rolledBack) {
          const screenTrack = screenStreamRef.current?.getVideoTracks()[0];
          const cameraTrack = localStreamRef.current?.getVideoTracks()?.[0];
          const needsResend =
            (screenTrack && screenTrack.readyState === "live") ||
            (cameraTrack && cameraTrack.readyState === "live" && cameraTrack.enabled);
          if (screenTrack && screenTrack.readyState === "live") {
            if (!peerData.screenSender) {
              try {
                peerData.screenSender = addDedicatedSender(peerData.pc, screenTrack, screenStreamRef.current);
                const screenAudioTrack = screenStreamRef.current?.getAudioTracks()[0];
                if (screenAudioTrack && !peerData.screenAudioSender) {
                  peerData.screenAudioSender = addDedicatedSender(peerData.pc, screenAudioTrack, screenStreamRef.current);
                }
                void retuneMeshScreenSenders([...pcMapRef.current.values()]);
              } catch {
                /* may already exist */
              }
            }
          }
          if (needsResend) {
            // Defer so our answer is processed first
            setTimeout(() => {
              renegotiateWithPeerRef.current?.(fromUserId, peerData)?.catch?.(() => {});
            }, 120);
          }
        }
      } catch (err) {
        console.error(`[GroupCall] onOffer failed for ${fromUserId}:`, err);
      }
    };

    const onIce = async ({ groupId, fromUserId, candidate }) => {
      if (!fromUserId || !candidate) return;
      
      const peerData = pcMapRef.current.get(fromUserId);
      
      if (!peerData || !peerData.pc || !peerData.pc.remoteDescription) {
        // Queue ICE candidate until both a real peer connection and remote
        // description are available, do NOT create a stub entry with pc=null
        if (peerData && peerData.pc) {
          if (!peerData.pendingIce) peerData.pendingIce = [];
          peerData.pendingIce.push(candidate);
        } else {
          // Peer connection not created yet, buffer by user until onAccept/offer
          const buf = pendingIceByUserRef.current.get(fromUserId) || [];
          buf.push(candidate);
          pendingIceByUserRef.current.set(fromUserId, buf);
        }
        return;
      }

      try {
        await peerData.pc.addIceCandidate(new RTCIceCandidate(candidate));
        remoteIceTallyRef.current?.added(fromUserId, peerData.pc, candidate);
      } catch (err) {
        // Refused now: it belongs to the ICE session of an offer still being
        // applied (restart, glare rollback). Retried with the next description.
        if (!peerData.pendingIce) peerData.pendingIce = [];
        if (peerData.pendingIce.length < 64) peerData.pendingIce.push(candidate);
      }
    };

    const onLeft = ({ groupId, userId }) => {
      // Only tear down the peer that left, NEVER end the whole local call.
      // Remaining user(s) stay in-call so others can rejoin.
      if (!userId || userId === myIdRef.current) return;
      if (groupId && activeGroupIdRef.current && groupId !== activeGroupIdRef.current) return;
      audioManager.play("userLeave");
      dropPeerLink(userId);
      setParticipants((prev) => prev.filter((p) => p.id !== userId));
    };

    /** Close one peer's link and its remote media (the tile stays to the caller). */
    const dropPeerLink = (userId) => {
      const peerData = pcMapRef.current.get(userId);
      peerData?.recovery?.dispose();
      safeClosePeer(peerData?.pc);
      pcMapRef.current.delete(userId);
      retuneShareCopies();
      pendingIceByUserRef.current.delete(userId);
      meshIceLogRef.current?.drop(userId);
      remoteIceTallyRef.current?.drop(userId);

      const remoteStream = remoteStreamsRef.current.get(userId);
      if (remoteStream) {
        remoteStream.getTracks().forEach((t) => t.stop());
      }
      remoteStreamsRef.current.delete(userId);

      const audioEl = remoteAudioRefs.current.get(userId);
      if (audioEl) {
        audioEl.pause();
        audioEl.srcObject = null;
        audioEl.remove();
        releasePlaybackGain(audioEl);
        remoteAudioRefs.current.delete(userId);
      }
    };

    // Answer to our group:call:resume after a socket drop (lib/groupCallResume.js).
    const onResumed = (payload = {}) => {
      if (payload.groupId != null && String(payload.groupId) === String(activeGroupIdRef.current)) {
        clearTimeout(resumeFallbackRef.current);
        resumeFallbackRef.current = null;
      }
      const plan = planGroupResume({
        payload,
        activeGroupId: activeGroupIdRef.current,
        inCall: isInCallRef.current,
        myId: myIdRef.current,
        localPeerIds: [...pcMapRef.current.keys()],
      });
      if (plan.action === "ignore") return;
      if (plan.action === "end") {
        audioManager.play("channelLeave");
        cleanup();
        return;
      }
      const roster = new Set((payload.participants || []).map((id) => String(id)));
      if (plan.action === "keep") {
        // Seat kept: links stay, no sounds for a reconnect. Who left meanwhile goes.
        for (const id of plan.drop) onLeft({ groupId: payload.groupId, userId: id });
        setParticipants((prev) => prev.filter((p) => p.id === myIdRef.current || roster.has(String(p.id))));
        replayOwnIceRef.current?.();
        return;
      }
      // Seat lost to the grace: the others closed their links when told we left.
      // Drop ours too; they offer again on participant-joined for the new seat.
      for (const id of plan.drop) dropPeerLink(id);
      pendingIceByUserRef.current.clear();
      setParticipants((prev) => prev.filter((p) => p.id === myIdRef.current || roster.has(String(p.id))));
    };

    const onEnded = ({ groupId, summary }) => {
      setActiveCallBanner((prev) => (prev?.groupId === groupId ? null : prev));
      // Caller cancelled or the room ended while this client was still ringing.
      if (incomingCallRef.current?.groupId === groupId) {
        audioManager.stop("incomingCall");
        setIncomingCall(null);
      }
      // Only tear down if WE are still in this group call. A stale ended event
      // for another group must not kill the active session.
      if (groupId && groupId === activeGroupIdRef.current && isInCallRef.current) {
        audioManager.play("channelLeave");
        cleanup();
      }
    };

    const onCallSummary = ({ groupId, summary }) => {
      if (!groupId || !summary) return;
      setActiveCallBanner((prev) => (prev?.groupId === groupId ? null : prev));
      setCallSummaries((prev) => ({
        ...prev,
        [groupId]: [...(prev[groupId] ?? []), summary],
      }));
    };

    const onActiveBanner = ({ groupId, initiatorId, initiatorUsername, callType, hangout, participantCount, participants, startTime }) => {
      setActiveCallBanner({
        groupId,
        initiatorId,
        initiatorUsername,
        callType,
        hangout: Boolean(hangout),
        participantCount,
        participants,
        startTime: startTime ?? Date.now(),
      });
    };

    const onBannerUpdate = ({ groupId, banner }) => {
      setActiveCallBanner((prev) => {
        if (banner) {
          return {
            ...banner,
            startTime: banner.startTime ?? prev?.startTime ?? Date.now(),
          };
        }
        if (prev?.groupId === groupId) return null;
        return prev;
      });
    };

    const onCallError = ({ groupId, message } = {}) => {
      if (message) toast(message === "No active call in this group"
        ? tRuntime("No active call to join")
        : (message || tRuntime("Could not join the call")), "error");
      if (groupId && groupId === activeGroupIdRef.current && isInCallRef.current) {
        cleanup();
      }
      setActiveCallBanner((prev) => (prev?.groupId === groupId ? null : prev));
    };

    const onDeclined = ({ groupId, fromUserId, fromUser }) => {
      if (fromUserId) audioManager.play("callReject");
      // Everyone that was rung said no: stop the ringback (the room stays open).
      if (!groupId || groupId === activeGroupIdRef.current) ringbackRef.current?.declined(fromUserId);
      const peerData = pcMapRef.current.get(fromUserId);
      peerData?.recovery?.dispose();
      safeClosePeer(peerData?.pc);
      pcMapRef.current.delete(fromUserId);
      retuneShareCopies();
      remoteStreamsRef.current.delete(fromUserId);
      setParticipants((prev) => prev.filter((p) => p.id !== fromUserId));
    };

    // Called when this client (non-initiator) declines an incoming call —
    // the call is still active on the server so we show the ongoing banner
    const onIncomingDeclined = ({ groupId, fromUser, callType: type }) => {
      audioManager.stop("incomingCall");
      setIncomingCall(null);
      // Show the active call banner so the user can join later
      setActiveCallBanner((prev) => prev ?? {
        groupId,
        initiatorId: fromUser?.id,
        initiatorUsername: fromUser?.username || "Unknown",
        callType: type,
        participantCount: 1,
        participants: fromUser?.id ? [fromUser.id] : [],
        startTime: Date.now(),
      });
    };

    const onScreenStarted = ({ groupId, fromUserId, screen, streamId, videoMid, audioMid }) => {
      if (!fromUserId || fromUserId === myIdRef.current) return;
      audioManager.play("screenShareStart");
      const peerData = pcMapRef.current.get(fromUserId);
      const announcement = sanitizeScreenAnnouncement(screen || { streamId, videoMid, audioMid });
      if (peerData) {
        peerData.expectScreenShare = true;
        if (announcement) {
          peerData.screenAnnouncement = mergeScreenAnnouncement(peerData.screenAnnouncement, announcement);
        }
      }
      const { screen: screenTracks, main } = partitionInbound(
        peerData?.inbound || [],
        peerData?.screenAnnouncement || null
      );
      if (screenTracks.length && peerData) {
        peerData.screenStream = new MediaStream(screenTracks);
        const mainStream = main.length ? new MediaStream(main) : null;
        if (mainStream) remoteStreamsRef.current.set(fromUserId, mainStream);
      }
      setParticipants((prev) =>
        prev.map((p) => {
          if (p.id !== fromUserId) return p;
          if (!screenTracks.length) return { ...p, isScreenSharing: true };
          const mainStream = main.length ? new MediaStream(main) : p.stream;
          return {
            ...p,
            isScreenSharing: true,
            screenStream: new MediaStream(screenTracks),
            stream: mainStream,
            hasVideo: Boolean(mainStream?.getVideoTracks?.().some((track) => track.readyState !== "ended")),
          };
        })
      );
    };

    const onScreenStopped = ({ groupId, fromUserId }) => {
      if (fromUserId && String(fromUserId) !== String(myIdRef.current || "")) {
        audioManager.play("screenShareStop");
      }
      const peerData = pcMapRef.current.get(fromUserId)
        ?? [...pcMapRef.current].find(([id]) => String(id) === String(fromUserId))?.[1];
      if (peerData) {
        peerData.inbound = dropScreenEntries(peerData.inbound || [], peerData.screenAnnouncement);
        peerData.screenAnnouncement = null;
        peerData.expectScreenShare = false;
        peerData.screenStream = null;
      }
      setParticipants((prev) => prev.map((p) =>
        String(p.id) === String(fromUserId) ? { ...p, isScreenSharing: false, screenStream: null } : p
      ));
    };

    const onMediaState = ({ groupId, fromUserId, muted, cameraOn, deafened, requestState }) => {
      if (!groupId || !fromUserId || fromUserId === myIdRef.current) return;
      if (activeGroupIdRef.current && groupId !== activeGroupIdRef.current) return;
      setRemoteMediaStates((prev) => ({
        ...prev,
        [fromUserId]: { muted: Boolean(muted), cameraOn: Boolean(cameraOn), deafened: Boolean(deafened) },
      }));
      setParticipants((prev) => prev.map((p) =>
        p.id === fromUserId
          ? { ...p, isMuted: Boolean(muted), isCameraOn: Boolean(cameraOn), isDeafened: Boolean(deafened) }
          : p
      ));
      // A participant joined / reconnected and asked for everyone's state.
      if (requestState) emitGroupMediaStateRef.current?.();
    };

    const onParticipants = ({ groupId, participants: enrichedList, callType: existingCallType }) => {
      if (!enrichedList?.length) return;
      setParticipants((prev) => {
        const updated = prev.map((p) => {
          const match = enrichedList.find((e) => e.id === p.id);
          if (!match) return p;
          return { ...p, username: match.username || p.username, avatarUrl: match.avatar_url || p.avatarUrl, isScreenSharing: match.isScreenSharing ?? p.isScreenSharing };
        });
        // Add any participants the server knows about that aren't in state yet
        enrichedList.forEach((e) => {
          if (!updated.find((p) => p.id === e.id) && e.id !== myId) {
            updated.push(buildCallParticipant(e, {
              hasVideo: existingCallType === "video",
              hasAudio: true,
              isScreenSharing: e.isScreenSharing || false,
            }));
          }
        });
        return updated;
      });
    };

    const onCallStarted = ({ groupId, fromUserId, fromUser, callType: startedType }) => {
      if (!fromUserId || fromUserId === myIdRef.current) return;
      setParticipants((prev) => {
        if (prev.find((p) => p.id === fromUserId)) return prev;
        return [...prev, buildCallParticipant(fromUser || { id: fromUserId }, {
          id: fromUserId,
          hasVideo: startedType === "video",
          hasAudio: true,
        })].filter(Boolean);
      });
    };

    // Handle server telling us to join an existing call instead of starting new
    const onJoinExisting = async ({ groupId, initiatorId, callType: existingCallType, participants: existingParticipants }) => {
      if (isInCallRef.current) {
        // Two members pressed call at the same moment: the server kept the
        // other call and never created ours. Drop our start (it would sit
        // alone with the ringback looping) and join theirs.
        const phantomStart = isInitiatorRef.current && activeGroupIdRef.current === groupId;
        if (!phantomStart) return;
        cleanup();
      }

      try {
        // Get media stream (AI noise suppression applied when enabled)
        const stream = await withWarmIce(acquirePreferredMic(
          acquireVoiceMicStream,
          existingCallType === "video"
            ? { video: cameraVideoConstraints() }
            : { video: false },
          IOS_NATIVE ? "" : readAudioPrefs().input
        ));
        localStreamRef.current = stream;
        setLocalStream(stream);
        
        const mutedNow = primeCapturedMic(stream);
        setNoiseSuppressedTrackEnabled(!mutedNow);
        setIsMuted(mutedNow);
        
        hapticCallConnected();
        setIsInCall(true);
        audioManager.play("channelJoin");
        setIsInitiator(false); // We're joining, not initiating
        setCallType(existingCallType);
        setActiveGroupId(groupId);
        setIsCameraOn(existingCallType === "video");

        if (localVideoRef.current && existingCallType === "video") {
          localVideoRef.current.srcObject = stream;
          localVideoRef.current.play().catch(() => {});
        }

        // Add existing participants to our list
        existingParticipants.forEach((userId) => {
          if (userId !== myId) {
            setParticipants((prev) => {
              if (prev.find((p) => p.id === userId)) return prev;
              return [...prev, {
                id: userId,
                username: "Member",
                hasVideo: existingCallType === "video",
                hasAudio: true,
              }];
            });

            // Set up peer connection for each existing participant
            const pc = createPeerConnection({});
            const peerData = { pc, pendingIce: [] };
            pcMapRef.current.set(userId, peerData);
            
            setupPeerConnection(pc, stream, userId, groupId);
          }
        });

        // Join the group socket room to receive left/ended events
        socket.emit("group:join", groupId);
        // Notify server we're joining
        socket.emit("group:call:join", { groupId, callType: existingCallType });

      } catch (err) {
        cleanup();
        voiceMicErrorToast(err, { toast, t: tRuntime, askMessage: "Microphone permission required" });
      }
    };

    // A rung member is already in another call: counts as a decline for the ringback.
    const onBusy = ({ groupId, fromUserId } = {}) => {
      if (groupId && groupId !== activeGroupIdRef.current) return;
      ringbackRef.current?.declined(fromUserId);
    };

    const clearRingingGroup = (groupId) => {
      if (!groupId || incomingCallRef.current?.groupId !== groupId) return;
      audioManager.stop("incomingCall");
      setIncomingCall(null);
    };
    const onAnsweredElsewhere = ({ groupId } = {}) => clearRingingGroup(groupId);
    const onDeclinedElsewhere = ({ groupId } = {}) => clearRingingGroup(groupId);

    const onProfileUpdated = ({ user } = {}) => {
      if (!user?.id) return;
      const avatarUrl = user.avatarUrl || user.avatar_url;
      const avatarVersion = user.avatarVersion || user.updated_at;
      setParticipants((prev) => prev.map((p) =>
        p.id === user.id ? patchUserAvatar(p, avatarUrl, avatarVersion) : p
      ));
      setIncomingCall((prev) => {
        if (!prev?.fromUser || prev.fromUser.id !== user.id) return prev;
        return { ...prev, fromUser: patchUserAvatar(prev.fromUser, avatarUrl, avatarVersion) };
      });
    };

    socket.on("group:call:accepted", onAccept);
    socket.on("group:call:answer", onAnswer);
    socket.on("group:call:ice", onIce);
    socket.on("group:call:offer", onOffer);
    socket.on("group:call:left", onLeft);
    socket.on("group:call:resumed", onResumed);
    socket.on("group:call:ended", onEnded);
    socket.on("group:call:declined", onDeclined);
    socket.on("group:call:busy", onBusy);
    socket.on("group:call:answered-elsewhere", onAnsweredElsewhere);
    socket.on("group:call:declined-elsewhere", onDeclinedElsewhere);
    socket.on("group:screen:started", onScreenStarted);
    socket.on("group:screen:stopped", onScreenStopped);
    socket.on("group:call:media-state", onMediaState);
    socket.on("group:call:participant-joined", onParticipantJoined);
    socket.on("group:call:started", onCallStarted);
    socket.on("group:call:join-existing", onJoinExisting);
    socket.on("group:call:summary", onCallSummary);
    socket.on("group:call:active-banner", onActiveBanner);
    socket.on("group:call:banner-update", onBannerUpdate);
    socket.on("group:call:participants", onParticipants);
    socket.on("group:call:error", onCallError);
    socket.on("user:profile:updated", onProfileUpdated);

    return () => {
      socket.off("group:call:accepted", onAccept);
      socket.off("group:call:answer", onAnswer);
      socket.off("group:call:ice", onIce);
      socket.off("group:call:offer", onOffer);
      socket.off("group:call:left", onLeft);
      socket.off("group:call:resumed", onResumed);
      socket.off("group:call:ended", onEnded);
      socket.off("group:call:declined", onDeclined);
      socket.off("group:call:busy", onBusy);
      socket.off("group:call:answered-elsewhere", onAnsweredElsewhere);
      socket.off("group:call:declined-elsewhere", onDeclinedElsewhere);
      socket.off("group:screen:started", onScreenStarted);
      socket.off("group:screen:stopped", onScreenStopped);
      socket.off("group:call:media-state", onMediaState);
      socket.off("group:call:participant-joined", onParticipantJoined);
      socket.off("group:call:started", onCallStarted);
      socket.off("group:call:join-existing", onJoinExisting);
      socket.off("group:call:summary", onCallSummary);
      socket.off("group:call:active-banner", onActiveBanner);
      socket.off("group:call:banner-update", onBannerUpdate);
      socket.off("group:call:participants", onParticipants);
      socket.off("group:call:error", onCallError);
      socket.off("user:profile:updated", onProfileUpdated);
    };
  }, [socket, cleanup, setupPeerConnection, currentUserId, toast]);

  useEffect(() => {
    return () => cleanup();
  }, [cleanup]);

  // Keep ref current so Electron IPC callbacks can read latest incomingCall without stale closure
  useEffect(() => { incomingCallRef.current = incomingCall; }, [incomingCall]);

  // One close path for every way the group ring ends: accept, decline, timeout,
  // join, caller cancelled, call ended, answered or declined on another device.
  const incomingNotifRef = useRef(null);
  useEffect(() => {
    const prev = incomingNotifRef.current;
    const next = incomingCall?.groupId
      ? { groupId: incomingCall.groupId, groupName: incomingCall.groupName || null }
      : null;
    if (prev && (!next || prev.groupId !== next.groupId)) {
      notificationService.dismissIncomingCall({
        kind: "group",
        groupId: prev.groupId,
        groupName: prev.groupName,
      });
    }
    incomingNotifRef.current = next;
  }, [incomingCall]);

  useEffect(() => () => {
    const ringing = incomingCallRef.current;
    if (!ringing?.groupId) return;
    notificationService.dismissIncomingCall({
      kind: "group",
      groupId: ringing.groupId,
      groupName: ringing.groupName || null,
    });
  }, []);

  const acceptGroupCallRef = useRef(acceptGroupCall);
  const declineCallRef = useRef(declineCall);
  useEffect(() => { acceptGroupCallRef.current = acceptGroupCall; }, [acceptGroupCall]);
  useEffect(() => { declineCallRef.current = declineCall; }, [declineCall]);

  // Electron notification Accept / Decline buttons for group calls
  useEffect(() => {
    if (!window.electronAPI?.onCallAccept) return;
    const unsubAccept = window.electronAPI.onCallAccept(() => {
      // Only handle when a group incoming ring is active, DM path owns mode===incoming
      const ic = incomingCallRef.current;
      if (!ic || isInCallRef.current) return;
      acceptGroupCallRef.current?.(ic.groupId, ic.callType, ic.fromUser);
    });
    const unsubDecline = window.electronAPI.onCallDecline(() => {
      const ic = incomingCallRef.current;
      if (!ic) return;
      declineCallRef.current?.(ic.groupId, ic.fromUser?.id, ic.fromUser, ic.callType);
    });
    return () => {
      unsubAccept?.();
      unsubDecline?.();
    };
  }, []);

  const setLocalVideo = useCallback((ref) => {
    localVideoRef.current = ref;
  }, []);

  const setScreenVideo = useCallback((ref) => {
    screenVideoRef.current = ref;
  }, []);

  const formatDuration = (s) => {
    const m = Math.floor(s / 60).toString().padStart(2, "0");
    const sec = (s % 60).toString().padStart(2, "0");
    return `${m}:${sec}`;
  };

  // Replace audio track for voice effects
  const replaceTrack = useCallback((newTrack) => {
    if (!localStreamRef.current || !newTrack) return;
    
    pcMapRef.current.forEach((peerData, userId) => {
      try {
        const sender = peerData.pc.getSenders().find(s => s.track?.kind === 'audio');
        if (sender) {
          sender.replaceTrack(newTrack);
        }
      } catch (err) {
      }
    });

    // Update local stream ref
    const oldAudioTracks = localStreamRef.current.getAudioTracks();
    if (oldAudioTracks.length > 0) {
      localStreamRef.current.removeTrack(oldAudioTracks[0]);
      oldAudioTracks[0].stop();
    }
    localStreamRef.current.addTrack(newTrack);
    setLocalStream(localStreamRef.current);
  }, []);

  // Change audio input device
  const setAudioInput = useCallback(async (deviceId, opts = {}) => {
    const id = deviceId || "";
    setSelectedAudioInput(id);
    if (opts.persist !== false && !IOS_NATIVE) writeAudioPref("input", id);
    if (!localStreamRef.current) return;
    const prevEnabled = localStreamRef.current.getAudioTracks()[0]?.enabled !== false;
    replacingMicRef.current = true;
    try {
      disposeNoiseSuppressionSession({ stopRaw: true });
      // A saved device that is gone falls back to the default (lib/micRecovery.js).
      const { stream: newStream, fellBack } = await captureMicWithFallback(
        (constraints) => acquireVoiceMicStream(constraints),
        {
          ...(id ? { audio: { deviceId: { exact: id } } } : {}),
          video: false,
          applyStoredMute: false,
        }
      );
      if (fellBack) {
        setSelectedAudioInput("");
        if (!IOS_NATIVE) writeAudioPref("input", "");
        toastRef.current?.(tRuntime("The saved microphone was not found, using the default microphone."), "info");
      }
      const newAudioTrack = newStream.getAudioTracks()[0];
      if (!newAudioTrack) return;
      newAudioTrack.enabled = prevEnabled;

      const oldAudioTracks = localStreamRef.current.getAudioTracks();
      oldAudioTracks.forEach((t) => {
        t.stop();
        localStreamRef.current.removeTrack(t);
      });
      localStreamRef.current.addTrack(newAudioTrack);
      setNoiseSuppressedTrackEnabled(prevEnabled);
      newAudioTrack.addEventListener("ended", () => {
        if (replacingMicRef.current) return;
        if (localStreamRef.current?.getAudioTracks?.()[0] !== newAudioTrack) return;
        if (!isInCallRef.current) return;
        void setAudioInputRef.current?.("");
      });

      const replacePromises = [];
      pcMapRef.current.forEach((peerData) => {
        const sender = peerData.pc?.getSenders().find(
          (s) => s.track?.kind === "audio" && s !== peerData.screenAudioSender
        );
        if (sender) replacePromises.push(sender.replaceTrack(newAudioTrack));
      });
      await Promise.all(replacePromises);

      setLocalStream(localStreamRef.current);
    } catch (err) {
      console.warn("[GroupCall] microphone switch failed:", err?.name || err?.message || err);
      toastRef.current?.(tRuntime("Couldn't switch the microphone."), "error");
    } finally {
      replacingMicRef.current = false;
    }
  }, []);
  setAudioInputRef.current = setAudioInput;

  // Change audio output device
  // Every participant element, boost AudioContext and screen-audio sink
  // follows (lib/callAudioDevices.js); the choice is saved.
  const setAudioOutput = useCallback(async (deviceId) => {
    const id = deviceId || "";
    setSelectedAudioOutput(id);
    writeAudioPref("output", id);
    remoteAudioRefs.current.forEach((audioEl) => registerSinkElement(audioEl));
    const res = await setOutputSink(id);
    console.info("[AudioOutput] switched", res);
    if (res.failed && !res.applied) toastRef.current?.(tRuntime("Couldn't switch the speaker."), "error");
  }, []);

  const setVideoInput = useCallback(async (deviceId) => {
    const id = deviceId || "";
    videoInputIdRef.current = id;
    setSelectedVideoInput(id);
    if (!isCameraOn || !localStreamRef.current) return;
    try {
      const videoStream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: id
          ? { deviceId: { exact: id }, width: { ideal: 1280 }, height: { ideal: 720 } }
          : cameraVideoConstraints(),
      });
      const newTrack = videoStream.getVideoTracks()[0];
      if (!newTrack) return;
      const local = localStreamRef.current;
      local.getVideoTracks().forEach((track) => {
        local.removeTrack(track);
        track.stop();
      });
      local.addTrack(newTrack);
      const replacements = [];
      pcMapRef.current.forEach((peerData) => {
        const sender = peerData.pc?.getSenders?.().find(
          (item) => item !== peerData.screenSender && item.track?.kind === "video"
        );
        if (sender) replacements.push(sender.replaceTrack(newTrack));
      });
      await Promise.all(replacements);
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = local;
        localVideoRef.current.play().catch(() => {});
      }
      setLocalStream(local);
    } catch (err) {
      console.warn("[GroupCall] setVideoInput failed:", err);
    }
  }, [isCameraOn]);

  // 3.0.0 D2: one flip button. Front camera mirrored locally only; the sent
  // track is never mirrored, so the other side always sees it the right way.
  const [cameraFacing, setCameraFacing] = useState(() => getPreferredFacing());
  const [localMirror, setLocalMirror] = useState(true);
  useEffect(() => {
    const track = streamCameraTrack(localStreamRef.current);
    if (!track) {
      setLocalMirror(true);
      return;
    }
    if (track.__descallFacing == null && !videoInputIdRef.current) tagCameraTrack(track, getPreferredFacing());
    setLocalMirror(shouldMirrorLocal(track));
  }, [localStream, isCameraOn, cameraFacing, selectedVideoInput]);

  const flipCamera = useCallback(async () => {
    const local = localStreamRef.current;
    if (!isCameraOn || !local) return false;
    const facing = nextFacing(getPreferredFacing());
    const gum = (c) => navigator.mediaDevices.getUserMedia(c);
    const old = local.getVideoTracks()[0] || null;
    try {
      let res;
      try {
        res = await captureFacingCamera(gum, facing);
      } catch (err) {
        // Some phones can't open a second camera while one is live.
        if (!old || (err?.name !== "NotReadableError" && err?.name !== "AbortError")) throw err;
        old.stop();
        res = await captureFacingCamera(gum, facing);
      }
      const newTrack = res.track;
      if (!newTrack) return false;
      if (old) {
        newTrack.enabled = old.enabled !== false || old.readyState === "ended";
        local.removeTrack(old);
        old.stop();
      }
      local.addTrack(newTrack);
      await Promise.all((() => {
        const replacements = [];
        pcMapRef.current.forEach((peerData) => {
          const sender = peerData.pc?.getSenders?.().find(
            (item) => item !== peerData.screenSender && item.track?.kind === "video"
          );
          if (sender) replacements.push(sender.replaceTrack(newTrack));
        });
        return replacements;
      })());
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = local;
        localVideoRef.current.play().catch(() => {});
      }
      videoInputIdRef.current = "";
      setSelectedVideoInput("");
      setPreferredFacing(facing);
      setCameraFacing(facing);
      setLocalMirror(shouldMirrorLocal(newTrack));
      setLocalStream(local);
      return true;
    } catch (err) {
      console.warn("[GroupCall] flipCamera failed:", err?.name || err);
      toastRef.current?.(tRuntime("Couldn't switch the camera."), "error");
      return false;
    }
  }, [isCameraOn]);

  const setParticipantVolume = useCallback((userId, volume) => {
    if (userId == null) return;
    const key = String(userId);
    const safe = clampGain(volume);
    if (safe > 0) lastParticipantVolumeRef.current.set(key, safe);
    participantVolumeRef.current.set(key, safe);
    writeParticipantGain(userId, safe);
    const el = remoteAudioRefs.current.get(userId) || remoteAudioRefs.current.get(key);
    if (el) applyPlaybackGain(el, deafenedRef.current ? 0 : safe);
  }, []);

  const toggleParticipantMute = useCallback((userId) => {
    const key = String(userId);
    const current = participantVolumeRef.current.get(key);
    const level = current == null ? 1 : current;
    if (level > 0.001) setParticipantVolume(userId, 0);
    else setParticipantVolume(userId, lastParticipantVolumeRef.current.get(key) || 1);
  }, [setParticipantVolume]);

  const dismissActiveBanner = useCallback(() => setActiveCallBanner(null), []);

  const joinActiveCall = useCallback(async (banner) => {
    if (!banner?.groupId || !socketRef.current || isInCallRef.current) return;
    const {
      groupId,
      callType: type = "voice",
      participants: existingParticipants = [],
      startTime,
      initiatorId,
      initiatorUsername,
      participantCount,
    } = banner;
    try {
      groupTelemetry.begin("group", "incoming", type);
      groupTelemetry.mark("gumStart");
      const stream = await withWarmIce(acquirePreferredMic(
        acquireVoiceMicStream,
        type === "video"
          ? { video: cameraVideoConstraints() }
          : { video: false },
        IOS_NATIVE ? "" : readAudioPrefs().input
      ));
      groupTelemetry.mark("gumEnd");
      groupTelemetry.watch(groupTelemetryPeers);
      localStreamRef.current = stream;
      setLocalStream(stream);
      const mutedNow = primeCapturedMic(stream);
      setNoiseSuppressedTrackEnabled(!mutedNow);
      setIsMuted(mutedNow);
      hapticCallConnected();
      setIsInCall(true);
      audioManager.stop("incomingCall");
      audioManager.play("channelJoin");
      setIsInitiator(false);
      setCallType(type);
      setActiveGroupId(groupId);
      setIsCameraOn(type === "video");
      setIncomingCall(null);
      if (localVideoRef.current && type === "video") {
        localVideoRef.current.srcObject = stream;
        localVideoRef.current.play().catch(() => {});
      }
      const myId = myIdRef.current;
      // Prefer server participant list from banner; PCs are created lazily on
      // offer OR eagerly here so ICE can buffer. Existing peers will offer via
      // participant-joined (fixed to renegotiate even when a stub PC exists).
      const peerIds = (existingParticipants || []).filter((id) => id && id !== myId);
      peerIds.forEach((userId) => {
        setParticipants((prev) => {
          if (prev.find((p) => p.id === userId)) return prev;
          return [...prev, { id: userId, username: "Member", hasVideo: type === "video", hasAudio: true }];
        });
        if (!pcMapRef.current.has(userId)) {
          const pc = createPeerConnection({});
          pcMapRef.current.set(userId, { pc, pendingIce: [] });
          setupPeerConnection(pc, stream, userId, groupId);
        }
      });
      // Keep / refresh banner so chat "Join" stays valid while we connect
      setActiveCallBanner({
        groupId,
        initiatorId: initiatorId || peerIds[0],
        initiatorUsername: initiatorUsername || "Unknown",
        callType: type,
        hangout: Boolean(banner.hangout),
        participantCount: participantCount || peerIds.length + 1,
        participants: [...new Set([...(existingParticipants || []), myId].filter(Boolean))],
        startTime: startTime || Date.now(),
      });
      if (!socketRef.current?.connected) {
        cleanup();
        toast(tRuntime("Could not join the call"), "error");
        return;
      }
      socketRef.current.emit("group:join", groupId);
      socketRef.current.emit("group:call:join", { groupId, callType: type });
    } catch (err) {
      cleanup();
      voiceMicErrorToast(err, { toast, t: tRuntime, askMessage: "Microphone permission required" });
    }
  }, [cleanup, setupPeerConnection, toast]);

  /** Join a live group call, or ring every member the way a DM call does. */
  const joinOrStartVoiceRoom = useCallback(async (groupId, memberIds = [], bannerOverride = null) => {
    if (!groupId || isInCallRef.current) return;
    const banner = bannerOverride || activeCallBanner;
    if (banner?.groupId === groupId) {
      await joinActiveCall(banner);
      return;
    }
    await startGroupCall(groupId, "voice", memberIds);
  }, [activeCallBanner, joinActiveCall, startGroupCall]);

  useEffect(() => {
    if (!import.meta.env.DEV) return undefined;
    let stop = () => {};
    let cancelled = false;
    import("../dev/glassQaBridge.js")
      .then((mod) => {
        if (cancelled) return;
        stop = mod.bindGroupCallQa({
          setIsInCall,
          setActiveGroupId,
          setCallType,
          setIsCameraOn,
          setIsMuted,
          setDurationStartedAt,
          setLocalStream,
          setParticipants,
          isInCallRef,
          activeGroupIdRef,
          localStreamRef,
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      stop();
    };
  }, []);

  return {
    // Native iOS AVAudioSession routes for the in-call device menus (null elsewhere).
    iosAudioRoute: iosRouteHook.iosAudioRoute,
    selectIosRoute: iosRouteHook.selectIosRoute,
    isInCall,
    isInitiator,
    callType,
    activeGroupId,
    localStream,
    screenStream,
    isMuted,
    deafened,
    isCameraOn,
    isScreenSharing,
    screenStarting,
    durationStartedAt,
    durationStoppedAt: null,
    participants: participantsWithMedia,
    incomingCall,
    activeCallBanner,
    dismissActiveBanner,
    checkGroupCallStatus,
    setViewingGroupId,
    callSummaries,
    remoteStreams: remoteStreamsRef,
    localVideoRef,
    screenVideoRef,
    setLocalVideo,
    screenQuality,
    setScreenQuality,
    setScreenVideo,
    startGroupCall,
    joinOrStartVoiceRoom,
    acceptGroupCall,
    joinActiveCall,
    declineCall,
    leaveCall,
    toggleMute,
    toggleDeafen,
    toggleCamera,
    startScreenShare,
    stopScreenShare,
    restartScreenShareWithQuality,
    replaceTrack,
    formatDuration,
    cleanup,
    // Audio device selection
    audioInputDevices,
    audioOutputDevices,
    videoInputDevices,
    selectedAudioInput,
    selectedAudioOutput,
    selectedVideoInput,
    setAudioInput,
    setAudioOutput,
    setVideoInput,
    flipCamera,
    cameraFacing,
    localMirror,
    setParticipantVolume,
    toggleParticipantMute,
  };
}
