/**
 * One voice tab per browser (28 Nov 2026).
 *
 * With Descall open in two tabs, joining voice (or a call) in the second tab
 * left the first tab capturing the microphone and playing the room: echo and
 * double audio on the same machine, and for server voice the two tabs fought
 * over the seat (LiveKit drops a duplicate identity). The tab that starts a
 * session now announces it on a BroadcastChannel; every other tab of the same
 * origin ends its own session and says where the voice went. Browsers without
 * BroadcastChannel (Safari < 15.4) use the `storage` event instead.
 *
 * Pure: the channel and storage are injected (voiceTabLock.selftest.mjs).
 */

const CHANNEL = "descall-voice-tab";
const STORAGE_KEY = "descall:voice-tab-claim";

function randomId() {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") return crypto.randomUUID();
  } catch {
    /* ignore */
  }
  return `t${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
}

function defaultChannel() {
  try {
    return typeof BroadcastChannel === "function" ? new BroadcastChannel(CHANNEL) : null;
  } catch {
    return null;
  }
}

export function createVoiceTabLock({
  channel = defaultChannel(),
  win = typeof window !== "undefined" ? window : null,
  storage = (() => {
    try {
      return typeof localStorage !== "undefined" ? localStorage : null;
    } catch {
      return null;
    }
  })(),
  tabId = randomId(),
  now = () => Date.now(),
  onTakenOver = () => {},
} = {}) {
  let disposed = false;

  function handle(data) {
    if (disposed || !data || data.type !== "claim" || data.tabId === tabId) return;
    try {
      onTakenOver({ kind: String(data.kind || "voice"), at: Number(data.at) || now() });
    } catch {
      /* ignore */
    }
  }

  const onMessage = (event) => handle(event?.data);
  const onStorage = (event) => {
    if (event?.key !== STORAGE_KEY || !event.newValue) return;
    try {
      handle(JSON.parse(event.newValue));
    } catch {
      /* ignore */
    }
  };

  if (channel?.addEventListener) channel.addEventListener("message", onMessage);
  else if (channel) channel.onmessage = onMessage;
  if (!channel) win?.addEventListener?.("storage", onStorage);

  /** This tab just started a voice session of `kind` ("server" | "dm" | "group"). */
  function claim(kind = "voice") {
    if (disposed) return false;
    const msg = { type: "claim", tabId, kind: String(kind), at: now() };
    if (channel) {
      try {
        channel.postMessage(msg);
        return true;
      } catch {
        /* fall back to storage */
      }
    }
    try {
      storage?.setItem?.(STORAGE_KEY, JSON.stringify(msg));
      return true;
    } catch {
      return false;
    }
  }

  return {
    tabId,
    claim,
    dispose() {
      disposed = true;
      try {
        if (channel?.removeEventListener) channel.removeEventListener("message", onMessage);
        channel?.close?.();
      } catch {
        /* ignore */
      }
      win?.removeEventListener?.("storage", onStorage);
    },
  };
}

/**
 * Which kinds of session started between two voiceSessionsOf() snapshots
 * (lib/voiceSessionGuard.js): a new server channel, a DM or a group call.
 */
export function startedSessions(prev, next) {
  const p = prev || {};
  const n = next || {};
  const out = [];
  if (n.server && (!p.server || (n.serverChannelId && n.serverChannelId !== p.serverChannelId))) out.push("server");
  if (n.dm && !p.dm) out.push("dm");
  if (n.group && !p.group) out.push("group");
  return out;
}
