import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useT } from "../../context/LocaleContext";
import { MicOff, RefreshCw, Volume2, WifiOff, Layers, X } from "../ui/Icon.jsx";
import { voicePlayback } from "../../lib/voicePlayback";
import { createPeerSilenceTracker, readInboundAudio, receiverTransportState } from "../../lib/peerAudioHealth";
import { createMicLossWatch } from "../../lib/micRecovery";
import { createVoiceTabLock, startedSessions } from "../../lib/voiceTabLock";
import { voiceSessionsOf } from "../../lib/voiceSessionGuard";
import { createCallTelemetrySender } from "../../lib/callTelemetry";
import { getNoiseSuppressionRawTrack } from "../../lib/noiseSuppression";
import { readVoiceProfile } from "../../lib/voiceProfile";
import { browserTag, peerMutedIn, peerNameIn } from "./voiceStabilityModel";
import "./VoiceStabilityLayer.css";

const HEALTH_TICK_MS = 2000;
const MIC_RECHECK_MS = 700;

/**
 * Browser voice stability layer (28 Nov 2026), one per app, over every voice surface
 * (DM call, group call, server voice):
 *   - "Sesi aç": a remote voice element the browser refused to autoplay
 *     (lib/voicePlayback.js). The button is the user gesture that plays it.
 *   - Microphone lost / permission revoked mid-call (lib/micRecovery.js): the
 *     capture is taken again on the default device; if that fails, a card says
 *     how to allow the microphone, with "Tekrar dene".
 *   - Voice moved to another tab (lib/voiceTabLock.js): this tab ends its
 *     session and offers to take it back (server voice).
 *   - Per-peer health chip: a peer's inbound audio stays at zero / does not
 *     arrive for 10 s while that peer is unmuted, or the link failed
 *     (lib/peerAudioHealth.js). Reported without ids or names.
 */
export default function VoiceStabilityLayer({ call, groupCall, serverVoice, socket }) {
  const t = useT();
  const playback = useMemo(() => voicePlayback(), []);
  const snap = useSyncExternalStore(playback.subscribe, playback.getSnapshot, playback.getSnapshot);

  const latest = useRef({ call, groupCall, serverVoice });
  latest.current = { call, groupCall, serverVoice };
  const sessions = voiceSessionsOf({ call, groupCall, serverVoice });
  const inSession = sessions.dm || sessions.group || sessions.server;

  // Telemetry (call:telemetry): result + browser + source tokens only.
  const socketRef = useRef(socket);
  socketRef.current = socket;
  const sender = useMemo(() => createCallTelemetrySender({ getSocket: () => socketRef.current }), []);
  const reportRef = useRef(null);
  reportRef.current = (fields) => sender.send({ kind: "voice_health", platform: browserTag(), ...fields });
  useEffect(() => {
    playback.setReporter((fields) => reportRef.current?.(fields));
    return () => playback.setReporter(null);
  }, [playback]);

  // ── Microphone loss / revoke ────────────────────────────────────────
  const [mic, setMic] = useState(""); // "" | "lost" | "denied" | "back"
  const micWatchRef = useRef(null);
  const sessionFor = useCallback(() => {
    const { call: c, groupCall: g, serverVoice: s } = latest.current;
    if (s?.isInVoice) return { kind: "server", hook: s, stream: s.localStream };
    if (g?.isInCall) return { kind: "group", hook: g, stream: g.localStream };
    if (c?.mode === "active" || c?.mode === "outgoing") return { kind: "dm", hook: c, stream: c.localStream };
    return null;
  }, []);
  const rawMicTrack = useCallback(() => {
    const raw = getNoiseSuppressionRawTrack();
    if (raw) return raw;
    return sessionFor()?.stream?.getAudioTracks?.()?.[0] || null;
  }, [sessionFor]);
  const micLive = useCallback(() => {
    const track = rawMicTrack();
    return Boolean(track && track.readyState === "live");
  }, [rawMicTrack]);

  const recaptureMic = useCallback(
    async (reason) => {
      const session = sessionFor();
      if (!session?.hook?.setAudioInput) return false;
      try {
        await session.hook.setAudioInput("", { persist: false });
      } catch {
        /* the hook toasts its own failure */
      }
      micWatchRef.current?.refresh();
      const ok = micLive();
      if (ok) {
        setMic((prev) => (prev ? "back" : ""));
        return true;
      }
      const denied = micWatchRef.current?.permissionState() === "denied" || reason === "revoked";
      setMic(denied ? "denied" : "lost");
      reportRef.current?.({ result: denied ? "mic_revoked" : "mic_lost", media: session.kind });
      return false;
    },
    [micLive, sessionFor]
  );

  useEffect(() => {
    if (!inSession) {
      micWatchRef.current?.dispose();
      micWatchRef.current = null;
      setMic("");
      return undefined;
    }
    const watch = createMicLossWatch({
      getTrack: rawMicTrack,
      onLost: ({ reason }) => {
        // The hooks re-capture an ended track of their own; give them a moment, then
        // act only if the capture is still dead (no double re-capture).
        setTimeout(() => {
          if (micLive()) {
            watch.refresh();
            return;
          }
          void recaptureMic(reason);
        }, MIC_RECHECK_MS);
      },
    });
    micWatchRef.current = watch;
    // Firefox / Safari can ignore the echoCancellation constraint on some devices (it is
    // `ideal`): report a capture that came up without it while the profile wants it.
    let aecChecked = null;
    const checkAec = () => {
      const track = rawMicTrack();
      if (!track || track === aecChecked) return;
      aecChecked = track;
      const settings = track.getSettings?.() || {};
      if (settings.echoCancellation === false && readVoiceProfile().echoCancellation !== false) {
        reportRef.current?.({ result: "aec_off", media: sessionFor()?.kind || "voice" });
      }
    };
    watch.refresh();
    checkAec();
    const id = setInterval(() => {
      watch.refresh();
      checkAec();
    }, HEALTH_TICK_MS);
    return () => {
      clearInterval(id);
      watch.dispose();
      if (micWatchRef.current === watch) micWatchRef.current = null;
    };
  }, [inSession, micLive, rawMicTrack, recaptureMic, sessionFor]);

  useEffect(() => {
    if (mic !== "back") return undefined;
    const id = setTimeout(() => setMic(""), 3000);
    return () => clearTimeout(id);
  }, [mic]);

  // ── Two tabs ────────────────────────────────────────────────────────
  const [moved, setMoved] = useState(null); // { kind, server: { serverId, channel } | null }
  const tabLockRef = useRef(null);
  useEffect(() => {
    const lock = createVoiceTabLock({
      onTakenOver: () => {
        const { call: c, groupCall: g, serverVoice: s } = latest.current;
        const now = voiceSessionsOf(latest.current);
        if (!now.dm && !now.group && !now.server) return;
        const server = s?.isInVoice && s.activeServerId && s.activeChannelId
          ? { serverId: s.activeServerId, channel: { id: s.activeChannelId, name: s.channelName || "", type: s.channelType || "voice" } }
          : null;
        try {
          if (now.server) s?.leave?.();
          if (now.dm) c?.endCall?.(c?.peer?.id);
          if (now.group) g?.leaveCall?.();
        } catch (err) {
          console.warn("[voice] could not end the session for the other tab:", err?.message || err);
        }
        setMoved({ kind: now.server ? "server" : now.group ? "group" : "dm", server });
        reportRef.current?.({ result: "other_tab", media: now.server ? "server" : now.group ? "group" : "dm" });
      },
    });
    tabLockRef.current = lock;
    return () => {
      lock.dispose();
      if (tabLockRef.current === lock) tabLockRef.current = null;
    };
  }, []);
  const prevSessionsRef = useRef(null);
  const sessionKey = `${sessions.dm ? 1 : 0}${sessions.group ? 1 : 0}${sessions.server ? 1 : 0}:${sessions.serverChannelId}`;
  useEffect(() => {
    const now = voiceSessionsOf(latest.current);
    const started = startedSessions(prevSessionsRef.current, now);
    prevSessionsRef.current = now;
    if (!started.length) return;
    setMoved(null);
    tabLockRef.current?.claim(started[0]);
  }, [sessionKey]);

  // ── Per-peer inbound health ─────────────────────────────────────────
  const [issues, setIssues] = useState([]); // [{ peerId, source, verdict }]
  useEffect(() => {
    if (!inSession) {
      setIssues([]);
      return undefined;
    }
    const tracker = createPeerSilenceTracker();
    const reportedPeers = new Set();
    let alive = true;
    const tick = async () => {
      const peers = playback.peers();
      tracker.retain(peers.map((p) => p.peerId));
      const found = [];
      for (const peer of peers) {
        // A blocked / paused element is not played out, so its decoded level reads zero:
        // that is the "Sesi aç" case, not a silent peer.
        if (peer.blocked || peer.el?.paused) {
          tracker.forget(peer.peerId);
          continue;
        }
        let inbound = null;
        try {
          const target = peer.receiver?.getStats ? peer.receiver : null;
          if (target) inbound = readInboundAudio(await target.getStats(), peer.receiver);
          else if (peer.pc?.getStats) inbound = readInboundAudio(await peer.pc.getStats(peer.el?.srcObject?.getAudioTracks?.()?.[0] || null), null);
        } catch {
          inbound = null;
        }
        if (!alive) return;
        const muted = peerMutedIn(latest.current, peer.source, peer.peerId);
        const connectionState = peer.pc?.connectionState === "failed" ? "failed" : receiverTransportState(peer.receiver);
        const verdict = tracker.sample(peer.peerId, { inbound, muted, connectionState });
        if (verdict === "silent" || verdict === "no_packets" || verdict === "failed") {
          found.push({ peerId: peer.peerId, source: peer.source, verdict });
          const key = `${peer.source}:${peer.peerId}:${verdict}`;
          if (!reportedPeers.has(key)) {
            reportedPeers.add(key);
            reportRef.current?.({
              result: verdict === "silent" ? "silent_peer" : verdict === "failed" ? "pc_failed" : "no_inbound",
              media: peer.source,
            });
          }
        }
      }
      if (!alive) return;
      setIssues((prev) => {
        const a = prev.map((i) => `${i.peerId}:${i.verdict}`).join(",");
        const b = found.map((i) => `${i.peerId}:${i.verdict}`).join(",");
        return a === b ? prev : found;
      });
    };
    const id = setInterval(() => void tick(), HEALTH_TICK_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [inSession, playback]);

  // ── Render ──────────────────────────────────────────────────────────
  const showUnlock = (snap.blocked > 0 || (inSession && snap.suspended > 0));
  const cards = [];
  if (showUnlock) {
    cards.push(
      <div key="unlock" className="vstab-card is-accent" role="alertdialog" aria-labelledby="vstab-unlock-title" aria-describedby="vstab-unlock-body">
        <span className="vstab-icon" aria-hidden="true"><Volume2 size={18} /></span>
        <span className="vstab-text">
          <strong id="vstab-unlock-title">{t("vstab.unlockTitle")}</strong>
          <span id="vstab-unlock-body">{t("vstab.unlockBody")}</span>
        </span>
        <button type="button" className="vstab-btn is-primary" onClick={() => void playback.unlock("button")}>
          {t("vstab.unlockButton")}
        </button>
      </div>
    );
  }
  if (mic === "lost" || mic === "denied") {
    cards.push(
      <div key="mic" className="vstab-card is-danger" role="alert">
        <span className="vstab-icon" aria-hidden="true"><MicOff size={18} /></span>
        <span className="vstab-text">
          <strong>{t("vstab.micLostTitle")}</strong>
          <span>{mic === "denied" ? t("vstab.micDeniedBody") : t("vstab.micLostBody")}</span>
        </span>
        <button type="button" className="vstab-btn is-primary" onClick={() => void recaptureMic("retry")}>
          <RefreshCw size={14} aria-hidden="true" />
          {t("vstab.micRetry")}
        </button>
        <button type="button" className="vstab-close" aria-label={t("vstab.dismiss")} onClick={() => setMic("")}>
          <X size={14} />
        </button>
      </div>
    );
  } else if (mic === "back") {
    cards.push(
      <div key="mic-back" className="vstab-card is-ok" role="status">
        <span className="vstab-icon" aria-hidden="true"><Volume2 size={18} /></span>
        <span className="vstab-text"><strong>{t("vstab.micBack")}</strong></span>
      </div>
    );
  }
  if (moved && !inSession) {
    cards.push(
      <div key="tab" className="vstab-card" role="status">
        <span className="vstab-icon" aria-hidden="true"><Layers size={18} /></span>
        <span className="vstab-text">
          <strong>{t("vstab.tabTitle")}</strong>
          <span>{t("vstab.tabBody")}</span>
        </span>
        {moved.server ? (
          <button
            type="button"
            className="vstab-btn is-primary"
            onClick={() => {
              const target = moved.server;
              setMoved(null);
              void latest.current.serverVoice?.join?.(target.serverId, target.channel);
            }}
          >
            {t("vstab.tabBack")}
          </button>
        ) : null}
        <button type="button" className="vstab-close" aria-label={t("vstab.dismiss")} onClick={() => setMoved(null)}>
          <X size={14} />
        </button>
      </div>
    );
  }

  const chips = inSession
    ? issues.map((issue) => {
        const name = peerNameIn(latest.current, issue.source, issue.peerId) || t("vstab.someone");
        const label =
          issue.verdict === "failed"
            ? t("vstab.peerFailed", { name })
            : issue.verdict === "silent"
              ? t("vstab.peerSilent", { name })
              : t("vstab.peerNoAudio", { name });
        return (
          <span key={`${issue.source}:${issue.peerId}`} className={`vstab-chip is-${issue.verdict}`} title={t("vstab.peerHint")}>
            <WifiOff size={13} aria-hidden="true" />
            <span className="vstab-chip-text">{label}</span>
          </span>
        );
      })
    : [];

  if (!cards.length && !chips.length) return null;
  return (
    <div className="vstab-layer" role="region" aria-label={t("vstab.regionLabel")}>
      {chips.length ? <div className="vstab-chips" aria-live="polite">{chips}</div> : null}
      {cards}
    </div>
  );
}
