/**
 * Connection bar store (draft A). One per page. The call hooks feed it:
 *   noteLink(userId, sample)   my measured link with that person (mesh getStats, 2-3 s)
 *   noteSelf(sample)           my own link (LiveKit: the SFU transport; DM: the call link)
 *   noteSocketRtt(ms)          signalling round trip, only when nothing else measures me
 *   noteReport(userId, q)      their shared summary (socket, decoded wire)
 *   noteLiveKit(userId, lvl)   LiveKit's level for a remote participant
 *   setReconnecting(userId, b) ICE restart / LiveKit reconnect in progress
 *   setScreenStats(userId, s)  DM call: the screen share stream info (codec, size, fps) this
 *                              device sends / receives, shown in that person's detail card
 * Components read through view(userId) / selfView() and subscribe(). Nothing here
 * polls: values change only when a hook reports one, and end() drops everything.
 */
import {
  aggregateSelf,
  decodeWire,
  encodeWire,
  levelFromStats,
  pushHistory,
  resolveView,
  SHARE_HEARTBEAT_MS,
} from "./model.js";

export function createConnectionBarStore({ now = () => Date.now() } = {}) {
  let session = null; // { kind, id, selfId }
  const links = new Map();
  const reports = new Map();
  const lk = new Map();
  const reconnecting = new Set();
  let self = null;
  let socketRtt = null;
  let refresher = null;
  let card = null;
  let screen = null; // { userId, out, in } (DM screen share, already formatted strings)
  let version = 0;
  const listeners = new Set();
  let lastShared = null;

  const bump = () => {
    version += 1;
    for (const fn of [...listeners]) {
      try {
        fn();
      } catch {
        /* a listener must not break the others */
      }
    }
  };

  const entryFrom = (prev, sample, at) => {
    const level = sample.level || levelFromStats({ rttMs: sample.rtt, packetLossPct: sample.loss, jitterMs: sample.jitter });
    if (!level) return prev;
    return {
      level,
      rtt: sample.rtt ?? null,
      loss: sample.loss ?? null,
      jitter: sample.jitter ?? null,
      relay: sample.relay ?? prev?.relay ?? null,
      audio: sample.audio ?? null,
      at,
      history: pushHistory(prev?.history, sample, at),
    };
  };

  /** connectionStats.js sampleConnectionStats result -> store sample. */
  const fromStats = (r) =>
    r
      ? {
          rtt: r.rttMs ?? null,
          loss: r.packetLossPct ?? null,
          jitter: r.jitterMs ?? null,
          relay: r.relay ?? null,
          audio: r.jitterQuality ?? null,
          level: r.quality || null,
        }
      : null;

  const api = {
    fromStats,
    begin(kind, id, selfId = null) {
      const same = session && session.kind === kind && String(session.id) === String(id);
      if (same) {
        if (selfId != null) session.selfId = String(selfId);
        return;
      }
      links.clear();
      reports.clear();
      lk.clear();
      reconnecting.clear();
      self = null;
      socketRtt = null;
      lastShared = null;
      card = null;
      session = { kind, id: String(id), selfId: selfId != null ? String(selfId) : null };
      bump();
    },
    end(kind = null, id = null) {
      if (!session) return;
      if (kind && (session.kind !== kind || (id != null && String(session.id) !== String(id)))) return;
      session = null;
      links.clear();
      reports.clear();
      lk.clear();
      reconnecting.clear();
      self = null;
      socketRtt = null;
      lastShared = null;
      refresher = null;
      card = null;
      screen = null;
      bump();
    },
    session: () => session,
    /**
     * DM screen share stream info for the detail card (the old CallQualityHud popup):
     * `stats` = { out, in } strings (lib/screenShareCodec formatScreenStats). Bumps only
     * when the text changes, so the per-second stats loop does not re-render every tag.
     */
    setScreenStats(userId, stats) {
      const out = stats?.out ? String(stats.out) : "";
      const inn = stats?.in ? String(stats.in) : "";
      const next = userId != null && (out || inn) ? { userId: String(userId), out, in: inn } : null;
      if (!next && !screen) return;
      if (next && screen && next.userId === screen.userId && next.out === screen.out && next.in === screen.in) return;
      screen = next;
      bump();
    },
    screenStats(userId) {
      if (!screen || userId == null || String(userId) !== screen.userId) return null;
      return { out: screen.out, in: screen.in };
    },
    noteLink(userId, sample) {
      if (!session || userId == null || !sample) return;
      const k = String(userId);
      const next = entryFrom(links.get(k), sample, now());
      if (!next) return;
      links.set(k, next);
      bump();
    },
    forget(userId) {
      const k = String(userId);
      const had = links.delete(k) || reports.delete(k) || lk.delete(k) || reconnecting.delete(k);
      if (had) bump();
    },
    noteSelf(sample) {
      if (!session || !sample) return;
      const next = entryFrom(self, sample, now());
      if (!next) return;
      self = next;
      bump();
    },
    noteSocketRtt(ms) {
      if (!session || !Number.isFinite(ms)) return;
      socketRtt = { rtt: Math.round(ms), at: now() };
      bump();
    },
    noteReport(userId, q) {
      if (!session || userId == null) return;
      const k = String(userId);
      if (session.selfId && k === session.selfId) return;
      const d = decodeWire(q);
      if (!d) return;
      const prev = reports.get(k);
      const at = now();
      reports.set(k, d.level ? { ...d, at, history: pushHistory(prev?.history, d, at) } : { ...d, at, history: prev?.history || [] });
      bump();
    },
    noteLiveKit(userId, level) {
      if (!session || userId == null) return;
      const k = String(userId);
      if (!level) lk.delete(k);
      else if (lk.get(k) === level) return;
      else lk.set(k, level);
      bump();
    },
    setReconnecting(userId, flag) {
      const k = String(userId);
      if (Boolean(flag) === reconnecting.has(k)) return;
      if (flag) reconnecting.add(k);
      else reconnecting.delete(k);
      bump();
    },
    /** One remote person (null = nothing to show, e.g. not in my call and no summary). */
    view(userId, { inCall = true } = {}) {
      if (!session || userId == null) return null;
      const k = String(userId);
      return resolveView({ link: links.get(k), report: reports.get(k), lkLevel: lk.get(k), reconnecting: reconnecting.has(k), inCall, now: now() });
    },
    /** My own summary: LiveKit / DM link, else the median of my mesh links, else the socket ping. */
    selfEntry() {
      if (!session) return null;
      const t = now();
      if (self && t - self.at <= 15000) return self;
      const mesh = aggregateSelf([...links.values()].filter((e) => t - e.at <= 15000));
      if (mesh) return { ...mesh, at: t, history: self?.history || [] };
      if (socketRtt && t - socketRtt.at <= 30000) {
        const level = levelFromStats({ rttMs: socketRtt.rtt });
        return { level, rtt: socketRtt.rtt, loss: null, jitter: null, relay: null, at: socketRtt.at, history: [] };
      }
      return null;
    },
    selfView() {
      if (!session) return null;
      const e = api.selfEntry();
      return resolveView({ link: e, inCall: true, now: now() });
    },
    /** Something measures me right now (mesh link / LiveKit / DM)? If not, the session pings the socket. */
    selfMeasured() {
      const t = now();
      return Boolean((self && t - self.at <= 15000) || [...links.values()].some((e) => t - e.at <= 15000));
    },
    /** The wire summary to send now, or null (no change and the heartbeat is not due). */
    shareDue() {
      const e = api.selfEntry();
      if (!e) return null;
      const wire = encodeWire(e);
      const t = now();
      if (lastShared && lastShared.l === wire.l && t - lastShared.at < SHARE_HEARTBEAT_MS) {
        const big = wire.r != null && lastShared.r != null && Math.abs(wire.r - lastShared.r) > Math.max(40, lastShared.r * 0.25);
        if (!big) return null;
      }
      lastShared = { ...wire, at: t };
      return wire;
    },
    registerRefresh(fn) {
      refresher = typeof fn === "function" ? fn : null;
      return () => {
        if (refresher === fn) refresher = null;
      };
    },
    canRefresh: () => Boolean(refresher),
    refresh(userId) {
      if (!refresher) return false;
      try {
        refresher(userId == null ? null : String(userId));
        return true;
      } catch {
        return false;
      }
    },
    openCard(info) {
      card = info ? { ...info, userId: info.userId != null ? String(info.userId) : null } : null;
      bump();
    },
    closeCard() {
      if (!card) return;
      card = null;
      bump();
    },
    card: () => card,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    version: () => version,
  };
  return api;
}

export const connectionBarStore = createConnectionBarStore();
