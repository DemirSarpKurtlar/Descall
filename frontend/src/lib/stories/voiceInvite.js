/**
 * Story stickers polish (owner pick 18 Dec 2026: draft A "Cam" look + draft C voice-invite
 * behaviour). Pure rules for the voice invite sticker (no DOM, no React); the server twin is
 * backend/lib/stories/voiceInvite.js (same 2 h live window).
 *
 *   nextStartIso(at, now)       composer: the absolute start of "21:00" in this time zone (today,
 *                               also when it began less than 2 h ago, else tomorrow)
 *   voiceStart(layer, story)    ms | null: startsAt, else "at" on the story's day (older stories)
 *   voicePhase(layer, story, now)  open (no time) | upcoming | live | ended
 *   voiceView({...})            what the sticker shows: state, action, chip, line
 *   voiceEnterPlan(ownerId, ctx)   "Sese gir": the owner's voice channel I can see, else a call
 */

export const LIVE_MS = 2 * 3600000;
const AT_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** The next local start of "HH:MM" from `now` (a start up to 2 h back is still today's). */
export function nextStartIso(at, now = Date.now()) {
  const m = AT_RE.exec(String(at || ""));
  if (!m) return null;
  const d = new Date(now);
  d.setHours(Number(m[1]), Number(m[2]), 0, 0);
  if (d.getTime() < now - LIVE_MS) d.setDate(d.getDate() + 1);
  return d.toISOString();
}

/** ms of the invite's start, or null (an open invite without a time). */
export function voiceStart(layer, story = null) {
  if (!layer || !AT_RE.test(String(layer.at || ""))) return null;
  const own = Date.parse(layer.startsAt || "");
  if (Number.isFinite(own)) return own;
  const created = Date.parse(story?.createdAt || story?.created_at || "");
  if (!Number.isFinite(created)) return null;
  // Older stories: "at" read on the day the story was posted (this device's time zone).
  return Date.parse(nextStartIso(layer.at, created));
}

export function voicePhase(layer, story = null, now = Date.now()) {
  const start = voiceStart(layer, story);
  if (start == null) return "open";
  if (now < start) return "upcoming";
  if (now < start + LIVE_MS) return "live";
  return "ended";
}

/**
 * What the invite shows. result = the viewer's entry from GET /stickers ({ mine, total, faces,
 * remind } | owner: { total, people }), features = { leave, remind } from the backend (an older
 * backend sends none: no Vazgeç, no reminder line).
 *   state  owner | idle | joined | live | ended
 *   action join | leave | enter | results | null
 *   chip   live | null
 *   line   time | remind | count | ended | host
 */
export function voiceView({ layer, story = null, result = null, own = false, now = Date.now(), features = null } = {}) {
  const phase = voicePhase(layer, story, now);
  const joined = Boolean(result && result.mine);
  const total = Math.max(0, Number(result?.total) || 0);
  const chip = phase === "live" ? "live" : null;
  if (own) {
    return { phase, joined: false, total, state: "owner", action: "results", chip, line: phase === "ended" ? "ended" : "count" };
  }
  if (phase === "ended") return { phase, joined, total, state: "ended", action: null, chip: null, line: "ended" };
  if (phase === "live") return { phase, joined, total, state: "live", action: "enter", chip, line: total ? "count" : "host" };
  if (joined) {
    const remind = Boolean(features?.remind && result?.remind && phase === "upcoming");
    return { phase, joined, total, state: "joined", action: features?.leave ? "leave" : null, chip: null, line: remind ? "remind" : phase === "upcoming" ? "time" : "host" };
  }
  return { phase, joined, total, state: "idle", action: "join", chip: null, line: phase === "upcoming" ? "time" : "host" };
}

/**
 * "Sese gir" on a live invite: where to go. ctx = { meId, voiceStatesByServer, servers,
 * callMode, callPeerId, inGroupCall, activeChannelId }.
 *   { kind: "here" }                    already with the owner (their call / their channel)
 *   { kind: "busy" }                    in another call: do not drop it
 *   { kind: "channel", serverId, channel: { id, name, type } }   the owner's voice channel
 *   { kind: "call", userId }            otherwise ring the owner
 */
export function voiceEnterPlan(ownerId, ctx = {}) {
  const id = String(ownerId || "");
  if (!id) return { kind: "none" };
  const byServer = ctx.voiceStatesByServer && typeof ctx.voiceStatesByServer === "object" ? ctx.voiceStatesByServer : {};
  let where = null;
  for (const [serverId, channels] of Object.entries(byServer)) {
    for (const [channelId, state] of Object.entries(channels || {})) {
      const members = Array.isArray(state?.members) ? state.members : [];
      if (!members.some((m) => m && String(m.id) === id)) continue;
      const server = (ctx.servers || []).find((s) => s && String(s.id) === String(serverId)) || null;
      const ch = (server?.channels || []).find((c) => c && String(c.id) === String(channelId)) || null;
      where = { serverId: String(serverId), channel: { id: String(channelId), name: ch?.name || "", type: ch?.type || "voice" } };
      break;
    }
    if (where) break;
  }
  const inDm = ctx.callMode && ctx.callMode !== "idle";
  if (inDm && String(ctx.callPeerId || "") === id) return { kind: "here" };
  if (where && String(ctx.activeChannelId || "") === where.channel.id) return { kind: "here" };
  if (inDm || ctx.inGroupCall) return { kind: "busy" };
  if (where) return { kind: "channel", ...where };
  if (ctx.activeChannelId) return { kind: "busy" };
  return { kind: "call", userId: id };
}
