import { useEffect, useRef, useState } from "react";
import { sampleConnectionStats } from "../lib/connectionStats";

const POLL_MS = 2500;

const EMPTY_STATS = {
  quality: null,
  jitterQuality: null,
  rttMs: null,
  packetLossPct: null,
  jitterMs: null,
  bitrateKbps: null,
  relay: null,
};

/**
 * Polls a single RTCPeerConnection's real stats (RTT, packet loss, jitter,
 * bitrate) while `active` is true, so the UI can show actionable network
 * diagnostics instead of only a coarse "connecting/good/poor/failed" label.
 */
export default function useConnectionStats(pcRef, { active = false, intervalMs = POLL_MS } = {}) {
  const [stats, setStats] = useState(EMPTY_STATS);
  const prevSampleRef = useRef(null);

  useEffect(() => {
    if (!active) {
      setStats(EMPTY_STATS);
      prevSampleRef.current = null;
      return undefined;
    }

    let alive = true;
    const poll = async () => {
      // Diagnostics UI only: nobody sees it while the page is hidden (phone locked
      // in a call), so skip getStats + re-render then. Bitrate uses report timestamps.
      if (typeof document !== "undefined" && document.hidden) return;
      const pc = pcRef?.current;
      if (!pc || pc.connectionState === "closed") return;
      const result = await sampleConnectionStats(pc, prevSampleRef.current);
      if (!result || !alive) return;
      prevSampleRef.current = result.sample;
      setStats({
        quality: result.quality,
        jitterQuality: result.jitterQuality,
        rttMs: result.rttMs,
        packetLossPct: result.packetLossPct,
        jitterMs: result.jitterMs,
        bitrateKbps: result.bitrateKbps,
        relay: result.relay ?? null,
      });
    };

    poll();
    const id = setInterval(poll, intervalMs);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [active, pcRef, intervalMs]);

  return stats;
}
