"use strict";

/**
 * Server event reminders and notices (docs/design/server-events/README.md "Hatırlatma kuralları").
 *
 *   - Only members who marked "İlgileniyorum" (the creator is interested on create).
 *   - 15 minutes before (pre15) and at the start (start), each once per occurrence: the sweeper
 *     claims (event, occurrence, kind) in server_event_reminders before it sends.
 *   - Late ones are dropped (model.dueReminders); "start" only while the event is live and not to
 *     someone already in the event's voice channel.
 *   - A time change / cancel sends one notice (kinds changed / cancelled) from the route.
 *   - Delivery: an open app gets the socket event `server:event:reminder` (desktop card, phone
 *     banner); otherwise a push (APNs / FCM / web push). A muted server (notification level
 *     "muted" / "none") gets the in-app event only. Push preview off = "Etkinlik hatırlatması".
 *   - The sweeper runs on the leader only, skips while the DB breaker is open and sleeps until the
 *     next due time (model.nextWakeAt, at most 10 minutes); writes on any node wake it through the
 *     cluster bus. It never reads the database every few seconds while nothing is due.
 */

const supabase = require("../../db/supabase");
const { COPY } = require("../../i18n/serverEvents");
const { Permissions, hasPermission, resolveChannelPermissionsBulk } = require("../serverPermissions");
const model = require("./model");
const store = require("./store");

const LANGS = Object.freeze(["tr", "en", "de", "es", "fr", "pt-BR", "ru"]);
const WAKE_CHANNEL = "sev:wake";

function langOf(lang) {
  const l = String(lang || "").trim();
  if (LANGS.includes(l)) return l;
  const base = l.slice(0, 2).toLowerCase();
  if (base === "pt") return "pt-BR";
  return LANGS.includes(base) ? base : "tr";
}

function rt(lang, key, vars = {}) {
  const entry = COPY[key];
  if (!entry) return key;
  const text = entry[langOf(lang)] ?? entry.tr;
  return String(text).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

const INTL_TAG = { tr: "tr-TR", en: "en-GB", de: "de-DE", es: "es-ES", fr: "fr-FR", "pt-BR": "pt-BR", ru: "ru-RU" };

/** "21:00" in the event's time zone. */
function timeText(ms, tz, lang) {
  try {
    return new Intl.DateTimeFormat(INTL_TAG[langOf(lang)], { timeZone: tz || "UTC", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString().slice(11, 16);
  }
}

/** "Cumartesi 12 Aralık 21:00" in the event's time zone. */
function whenText(ms, tz, lang) {
  try {
    return new Intl.DateTimeFormat(INTL_TAG[langOf(lang)], { timeZone: tz || "UTC", weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(ms));
  } catch {
    return new Date(ms).toISOString().slice(0, 16).replace("T", " ");
  }
}

function clip(s, n) {
  const v = String(s || "").trim();
  return v.length > n ? `${v.slice(0, n - 1)}…` : v;
}

/** Push texts for one reader language. */
function pushTexts(kind, ctx, lang, { preview = true } = {}) {
  if (!preview) return { title: rt(lang, "genericTitle"), body: rt(lang, "genericBody") };
  const vars = {
    title: clip(ctx.title, 80),
    server: clip(ctx.serverName, 40) || "Descall",
    place: clip(ctx.place, 60),
    time: timeText(ctx.occurrenceStart, ctx.tz, lang),
    when: whenText(ctx.occurrenceStart, ctx.tz, lang),
  };
  if (kind === "pre15") return { title: rt(lang, "pre15Title", vars), body: rt(lang, "pre15Body", vars) };
  if (kind === "start") return { title: rt(lang, "startTitle", vars), body: rt(lang, ctx.locationKind === "external" ? "startBodyExternal" : "startBody", vars) };
  if (kind === "changed") return { title: rt(lang, "changedTitle", vars), body: rt(lang, "changedBody", vars) };
  return { title: rt(lang, "cancelledTitle", vars), body: rt(lang, "cancelledBody", vars) };
}

/** Members of the server who can see the event (voice / stage = VIEW on its channel). */
async function visibleRecipients(ev, userIds) {
  const ids = [...new Set((userIds || []).map(String))];
  if (!ids.length) return { ids: [], levels: new Map() };
  const { data, error } = await supabase.from("server_members").select("user_id, notification_level").eq("server_id", ev.server_id).in("user_id", ids);
  if (error) throw error;
  const levels = new Map((data || []).map((r) => [String(r.user_id), String(r.notification_level || "all").toLowerCase()]));
  let members = ids.filter((id) => levels.has(id));
  if (members.length && ev.location_kind !== "external" && ev.channel_id) {
    const bits = await resolveChannelPermissionsBulk(supabase, ev.server_id, ev.channel_id, members);
    members = members.filter((id) => hasPermission(bits.get(id) || 0n, Permissions.VIEW_CHANNEL));
  }
  return { ids: members, levels };
}

/** User ids among `ids` with at least one connected socket (one fetch across nodes). */
async function onlineSet(io, ids) {
  const out = new Set();
  if (!io?.in || !ids.length) return out;
  try {
    const sockets = await io.in(ids.map((id) => `user:${id}`)).fetchSockets();
    for (const s of sockets || []) {
      const uid = s?.user?.id ?? s?.data?.userId;
      if (uid != null) out.add(String(uid));
    }
  } catch {
    /* unknown: push to everyone */
  }
  return out;
}

function inEventChannel(ev, userId) {
  if (!ev.channel_id) return false;
  try {
    return Boolean(require("../../socket/serverVoiceHandlers").findUserInChannel(ev.channel_id, userId));
  } catch {
    return false;
  }
}

async function contextOf(ev) {
  const [{ data: server }, { data: channel }] = await Promise.all([
    supabase.from("servers").select("id, name").eq("id", ev.server_id).maybeSingle(),
    ev.channel_id ? supabase.from("server_channels").select("id, name, type").eq("id", ev.channel_id).eq("server_id", ev.server_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  return { serverName: server?.name || "", channelName: channel?.name || "", channelType: channel?.type || null };
}

/**
 * Send one reminder / notice for `ev` to `recipients` (user ids). Returns how many people got it.
 * Safe to call once per claimed (event, occurrence, kind).
 */
async function deliver({ io, ev, kind, occurrenceStart, recipients }) {
  const { ids, levels } = await visibleRecipients(ev, recipients);
  let to = ids;
  if (kind === "start") to = to.filter((id) => !inEventChannel(ev, id));
  if (!to.length) return 0;
  const ctx = await contextOf(ev);
  const place = ev.location_kind === "external" ? ev.location_text || "" : ctx.channelName;
  const payload = {
    kind,
    serverId: ev.server_id,
    serverName: ctx.serverName,
    eventId: ev.id,
    title: ev.title,
    locationKind: ev.location_kind,
    channelId: ev.channel_id || null,
    channelName: ctx.channelName || null,
    locationText: ev.location_kind === "external" ? ev.location_text || "" : null,
    occurrenceStart: model.iso(occurrenceStart),
    coverPreset: ev.cover_preset || null,
    coverUrl: store.publicUrl(ev.cover_path),
  };
  const online = await onlineSet(io, to);
  for (const id of to) {
    try {
      io?.to?.(`user:${id}`)?.emit?.("server:event:reminder", payload);
    } catch {
      /* best effort */
    }
  }
  // Push: not online and the server not muted ("Yalnızca bahsetmeler" still gets it).
  const pushTo = to.filter((id) => !online.has(id) && levels.get(id) !== "muted" && levels.get(id) !== "none");
  if (pushTo.length) await sendPush(pushTo, { kind, ev, ctx: { ...ctx, place, title: ev.title, occurrenceStart, tz: ev.tz, locationKind: ev.location_kind } });
  return to.length;
}

async function sendPush(userIds, { kind, ev, ctx }) {
  let split = { show: userIds, hide: [] };
  try {
    split = await require("../pushPreview").splitByPreview(userIds);
  } catch {
    /* previews count as on */
  }
  const deepLink = ev.channel_id
    ? `/servers/${encodeURIComponent(ev.server_id)}/${encodeURIComponent(ev.channel_id)}?event=${encodeURIComponent(ev.id)}`
    : `/servers/${encodeURIComponent(ev.server_id)}?event=${encodeURIComponent(ev.id)}`;
  const send = async (ids, preview) => {
    if (!ids.length) return;
    try {
      await require("../webPush").sendGrowthPush(ids, {
        type: "server-event",
        tag: `sev-${ev.id}`,
        deepLink,
        texts: (l) => pushTexts(kind, ctx, l, { preview }),
        actions: (l) =>
          kind === "cancelled"
            ? []
            : [
                ev.channel_id && kind !== "changed" ? { action: "sev_go", title: rt(l, "actGo") } : { action: "sev_open", title: rt(l, "actOpen") },
                ...(kind === "pre15" ? [{ action: "sev_mute", title: rt(l, "actMute") }] : []),
              ],
        extra: { serverId: ev.server_id, channelId: ev.channel_id || null, eventId: ev.id, sevKind: kind, occurrenceStart: model.iso(ctx.occurrenceStart) },
      });
    } catch (err) {
      console.warn("[serverEvents] push failed:", err?.message || err);
    }
  };
  await send(split.show, true);
  await send(split.hide, false);
}

/** Interest rows of one event. */
async function interestRows(eventId) {
  return store.interestFor([eventId]);
}

/** A time change / cancel notice (route), once per (event, occurrence, kind). Never throws. */
async function notice({ io, ev, kind, occurrenceStart }) {
  try {
    if (!(await store.claimReminder(ev.id, occurrenceStart, kind))) return 0;
    const rows = await interestRows(ev.id);
    const sent = await deliver({ io, ev, kind, occurrenceStart, recipients: model.reminderRecipients(rows, kind, occurrenceStart) });
    await store.markSent(ev.id, occurrenceStart, kind, sent).catch(() => {});
    return sent;
  } catch (err) {
    console.warn("[serverEvents] notice failed:", err?.message || err);
    return 0;
  }
}

/** The server room / channel viewers hear about a change (no per-user fields). */
function emitChange(io, ev, action) {
  if (!io || !ev) return;
  const payload = { serverId: ev.server_id, eventId: ev.id, action };
  try {
    if (ev.location_kind !== "external" && ev.channel_id) {
      require("../channelViewers").emitToChannelViewers(io, ev.server_id, ev.channel_id, `server:event:${action}`, payload);
    } else {
      io.to(`server:${ev.server_id}`).emit(`server:event:${action}`, payload);
    }
  } catch (err) {
    console.warn("[serverEvents] emit failed:", err?.message || err);
  }
}

function channelEmptyOf(ev) {
  if (ev.location_kind === "external" || !ev.channel_id) return false;
  try {
    const { activeServerVoiceCalls } = require("../../runtime/sharedState");
    const id = require("../serverVoiceEnforce").normalizeId(ev.channel_id);
    const call = activeServerVoiceCalls.get(id);
    return !call || !(call.participants?.size > 0);
  } catch {
    return false; // unknown: never end an event on a guess
  }
}

/** One sweep: progress open events, send due reminders. Returns { sent, rows }. */
async function sweep({ io = null, now = Date.now(), channelEmpty = channelEmptyOf } = {}) {
  const { ready, rows } = await store.dueRows(now);
  if (!ready) return { sent: 0, rows: [], ready: false };
  let sent = 0;
  for (const raw of rows) {
    let ev = raw;
    const empty = channelEmpty(ev);
    const before = ev.status; // stored state: the transition is what clients hear about
    for (const due of model.dueReminders(ev, now, { channelEmpty: empty })) {
      try {
        if (!(await store.claimReminder(ev.id, due.occurrenceStart, due.kind))) continue;
        const interest = await interestRows(ev.id);
        const n = await deliver({ io, ev, kind: due.kind, occurrenceStart: due.occurrenceStart, recipients: model.reminderRecipients(interest, due.kind, due.occurrenceStart) });
        await store.markSent(ev.id, due.occurrenceStart, due.kind, n).catch(() => {});
        sent += n;
      } catch (err) {
        console.warn("[serverEvents] reminder failed:", err?.message || err);
      }
    }
    const patch = store.progressPatch(ev, now, { channelEmpty: empty });
    if (patch) {
      ev = await store.applyProgress(ev, patch);
      const after = ev.status;
      if (before !== "live" && after === "live") emitChange(io, ev, "live");
      if (before === "live" && after !== "live") emitChange(io, ev, "ended");
    }
  }
  return { sent, rows, ready: true };
}

let timer = null;
let nextCheckAt = 0;
let running = false;

/** A write (any node) changed the schedule: look again at the next tick. */
function wake() {
  nextCheckAt = 0;
  try {
    require("../cluster").publish?.(WAKE_CHANNEL, { at: Date.now() });
  } catch {
    /* single node */
  }
}

async function planNext(now = Date.now()) {
  try {
    const { ready, rows } = await store.earliestOpen();
    nextCheckAt = ready ? model.nextWakeAt(rows, now) : now + model.IDLE_RECHECK_MS;
  } catch {
    nextCheckAt = now + model.MIN;
  }
}

/** Start the reminder sweeper (server.js; never under NODE_ENV=test). Leader only, breaker-aware. */
function startReminderSweeper({ getIo, tickMs = 30_000 } = {}) {
  if (timer || process.env.NODE_ENV === "test" || process.env.SERVER_EVENTS_SWEEPER === "off") return;
  const job = require("../opsJobs").job("serverEventReminders", { everyMs: tickMs, where: "leader" });
  try {
    require("../cluster").subscribe?.(WAKE_CHANNEL, () => {
      nextCheckAt = 0;
    });
  } catch {
    /* single node */
  }
  const run = async () => {
    if (Date.now() < nextCheckAt) return; // asleep: no database read
    if (!job.gate({ leader: true, breaker: true })) return;
    if (running) return job.skip("busy");
    running = true;
    try {
      await job.run(() => sweep({ io: getIo?.() }), { onError: (err) => console.warn("[serverEvents] sweep failed:", err?.message || err) });
      await planNext();
    } finally {
      running = false;
    }
  };
  timer = setInterval(run, tickMs);
  timer.unref?.();
  setTimeout(run, 5000).unref?.();
}

module.exports = {
  LANGS,
  WAKE_CHANNEL,
  langOf,
  rt,
  timeText,
  whenText,
  pushTexts,
  visibleRecipients,
  deliver,
  notice,
  emitChange,
  sweep,
  wake,
  planNext,
  startReminderSweeper,
  __nextCheckAt: () => nextCheckAt,
};
