"use strict";

/**
 * Server events with reminders (docs/design/server-events/, owner pick draft A).
 *
 *   GET    /servers/:id/events?scope=upcoming|interested|past   members: list + tabs + badge + can
 *   GET    /servers/:id/events/:eventId                          one event (hidden = 404)
 *   POST   /servers/:id/events                                   CREATE_EVENTS or MANAGE_EVENTS
 *   PATCH  /servers/:id/events/:eventId                          own (CREATE_EVENTS) / any (MANAGE_EVENTS)
 *   DELETE /servers/:id/events/:eventId                          cancel (same rule), one notice
 *   POST   /servers/:id/events/:eventId/start | /end             early start / end of this occurrence
 *   PUT    /servers/:id/events/:eventId/interest                 { notifyBefore?, notifyStart?, skipThisTime? }
 *   DELETE /servers/:id/events/:eventId/interest
 *   POST   /servers/:id/events/:eventId/cover                    multipart `file` (PNG / JPG / WebP, 4 MB)
 *
 * Server scope (AGENTS.md 2.11.15): every event id is loaded with server_id = :id and every
 * channel id with server_id = :id, so an id of another server is 404 and nothing is touched.
 * An event in a voice / stage channel exists only for members who can VIEW that channel (list,
 * detail, sockets through channelViewers); "başka bir yer" events are for every member.
 * Creating in a channel also needs CONNECT there. Timed-out members can still mark interest.
 * Writes: server_audit_logs EVENT_CREATE / UPDATE / CANCEL / START / END, 30 writes per person per
 * 10 minutes, 20 creates per server per day, 50 open events per server.
 * Before the migration (20261212c): lists answer ready:false, writes 503 not_ready.
 */

const express = require("express");
const multer = require("multer");
const supabase = require("../db/supabase");
const { requireAuth } = require("../middleware/auth");
const {
  Permissions,
  hasPermission,
  resolveMemberPermissions,
  isTimeoutRestricted,
  computeChannelPermissionsFromRows,
} = require("../lib/serverPermissions");
const { canonId } = require("../lib/serverMemberState");
const { apiError, errorFields } = require("../lib/apiError");
const { needsRulesAcceptance, rulesRequiredError } = require("../lib/serverRulesGate");
const model = require("../lib/serverEvents/model");
const store = require("../lib/serverEvents/store");
const notify = require("../lib/serverEvents/notify");

const router = express.Router();

for (const name of ["id", "eventId"]) {
  router.param(name, (req, _res, next, value) => {
    req.params[name] = canonId(value);
    next();
  });
}

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: model.LIMITS.coverBytes, files: 1, fields: 4 } });
const INTEREST_LIMIT = { windowMs: 60_000, max: 60 };
const NOT_MEMBER = "You are not a member of this server.";
const VOICE_TYPES = new Set(["voice", "stage"]);
const LIST_TTL_MS = 15_000;
const listCache = new Map(); // serverId -> { at, rows, interest, ready }

function fail(res, status, code, extra = {}) {
  return res.status(status).json({ error: code, code, ...extra });
}

function handleError(res, err, where) {
  if (store.isMissingTable(err)) return fail(res, 503, "not_ready");
  if (err?.status && err.status < 500) return res.status(err.status).json({ error: err.message, code: err.code || null });
  console.error(`[SERVER_EVENTS] ${where} error:`, err?.message || err);
  return fail(res, 500, "server_error");
}

function forget(serverId) {
  listCache.delete(String(serverId));
}

async function cachedServerData(serverId, now) {
  const key = String(serverId);
  const hit = listCache.get(key);
  if (hit && now - hit.at < LIST_TTL_MS && process.env.NODE_ENV !== "test") return hit;
  const { ready, rows } = await store.listServerEvents(serverId, now);
  const interest = ready ? await store.interestFor(rows.map((r) => r.id)) : [];
  const entry = { at: now, ready, rows, interest };
  if (listCache.size > 2000) listCache.clear();
  listCache.set(key, entry);
  return entry;
}

async function writeAudit({ serverId, actorId, action, targetId, changes }) {
  const { error } = await supabase.from("server_audit_logs").insert({
    server_id: serverId,
    actor_id: actorId || null,
    action,
    target_type: "event",
    target_id: targetId ? String(targetId) : null,
    changes: changes || null,
    reason: null,
  });
  if (error) console.warn("[SERVER_EVENTS] audit insert failed:", error.message);
}

/** Member of :id (403 otherwise). Sets req.sev = { resolved }. */
async function requireMember(req, res, next) {
  try {
    const resolved = await resolveMemberPermissions(supabase, req.params.id, req.user.id);
    if (!resolved.isMember) return res.status(403).json(apiError(NOT_MEMBER, null, { code: "NOT_MEMBER" }));
    req.sev = { resolved };
    return next();
  } catch (err) {
    return handleError(res, err, "member check");
  }
}

/**
 * Rules screening (lib/rulesScreening): a member still locked behind the server rules
 * creates no event and marks no interest, like every other write (403 RULES_REQUIRED).
 */
async function requireRulesAccepted(req, res, next) {
  try {
    if (await needsRulesAcceptance(supabase, req.params.id, req.user.id, { resolved: req.sev?.resolved || null })) {
      const err = rulesRequiredError();
      return res.status(403).json({ ...errorFields(err), error: err.message, code: "RULES_REQUIRED" });
    }
    return next();
  } catch (err) {
    return handleError(res, err, "rules check");
  }
}

function spendWrite(req, res) {
  const { recordFailure, rejectIfLimited } = require("../lib/rateLimit");
  return !rejectIfLimited(res, [recordFailure(`server-event-write:${req.user.id}`, model.LIMITS.writesPerUser)]);
}

/**
 * Channel bits of this user for each channel (one load of roles / overrides for all).
 * Returns Map channelId -> bits. Channels must be rows of :id.
 */
async function channelBitsFor(serverId, userId, channels) {
  const out = new Map();
  if (!channels.length) return out;
  const parentIds = channels.map((c) => c.parent_id).filter(Boolean);
  const [{ data: server }, { data: roles }, { data: assigned }, { data: overrides }] = await Promise.all([
    supabase.from("servers").select("id, owner_id").eq("id", serverId).maybeSingle(),
    supabase.from("server_roles").select("id, permissions, position, is_everyone").eq("server_id", serverId),
    supabase.from("server_member_roles").select("role_id").eq("server_id", serverId).eq("user_id", userId),
    supabase
      .from("server_channel_overrides")
      .select("id, channel_id, target_type, target_id, allow_permissions, deny_permissions")
      .in("channel_id", [...new Set([...channels.map((c) => c.id), ...parentIds])]),
  ]);
  for (const ch of channels) {
    out.set(String(ch.id), computeChannelPermissionsFromRows({ server, channel: ch, roles: roles || [], assigned: assigned || [], overrides: overrides || [], userId, isMember: true }));
  }
  return out;
}

/** Voice / stage channels of :id this user can see: [{ id, name, type, canConnect, bits }]. */
async function visibleVoiceChannels(serverId, userId) {
  const all = (await store.channelsOf(serverId)).filter((c) => VOICE_TYPES.has(c.type));
  const bits = await channelBitsFor(serverId, userId, all);
  return all
    .filter((c) => hasPermission(bits.get(String(c.id)) || 0n, Permissions.VIEW_CHANNEL))
    .sort((a, b) => (Number(a.position) || 0) - (Number(b.position) || 0))
    .map((c) => ({ id: String(c.id), name: c.name, type: c.type, canConnect: hasPermission(bits.get(String(c.id)) || 0n, Permissions.CONNECT) }));
}

function canSee(ev, visibleIds) {
  if (ev.location_kind === "external") return true;
  if (!ev.channel_id) return true; // its channel was deleted: nothing private is left
  return visibleIds.has(String(ev.channel_id).toLowerCase()) || visibleIds.has(String(ev.channel_id));
}

function channelEmpty(ev) {
  if (ev.location_kind === "external" || !ev.channel_id) return false;
  try {
    const { activeServerVoiceCalls } = require("../runtime/sharedState");
    const call = activeServerVoiceCalls.get(require("../lib/serverVoiceEnforce").normalizeId(ev.channel_id));
    return !call || !(call.participants?.size > 0);
  } catch {
    return false;
  }
}

/** Public events for this viewer (faces: friends first). */
async function decorate(rows, interest, { userId, bits, channels, now }) {
  const byEvent = new Map();
  for (const r of interest) {
    const k = String(r.event_id);
    if (!byEvent.has(k)) byEvent.set(k, []);
    byEvent.get(k).push(r);
  }
  const friends = rows.length ? await store.friendIdsOf(userId) : new Set();
  const faceIds = new Set();
  const facesOf = new Map();
  for (const ev of rows) {
    const list = byEvent.get(String(ev.id)) || [];
    const sorted = [...list].sort((a, b) => (friends.has(String(b.user_id)) ? 1 : 0) - (friends.has(String(a.user_id)) ? 1 : 0) || String(a.created_at).localeCompare(String(b.created_at)));
    const ids = sorted.slice(0, 5).map((r) => String(r.user_id));
    facesOf.set(String(ev.id), ids);
    ids.forEach((id) => faceIds.add(id));
    if (ev.creator_id) faceIds.add(String(ev.creator_id));
  }
  const people = await store.usersByIds([...faceIds]);
  const chanById = new Map(channels.map((c) => [String(c.id).toLowerCase(), c]));
  return rows.map((ev) => {
    const list = byEvent.get(String(ev.id)) || [];
    const mine = list.find((r) => String(r.user_id) === String(userId)) || null;
    const ch = ev.channel_id ? chanById.get(String(ev.channel_id).toLowerCase()) : null;
    const occ = model.occurrenceAt(ev, now);
    return model.publicEvent(ev, now, {
      coverUrl: store.publicUrl(ev.cover_path),
      channel: ch ? { id: ch.id, name: ch.name, type: ch.type, canConnect: ch.canConnect } : null,
      creator: ev.creator_id ? model.personOf(people.get(String(ev.creator_id)) || { id: ev.creator_id }) : null,
      interestedCount: list.length,
      interested: Boolean(mine),
      notify: mine
        ? {
            before: mine.notify_before !== false,
            start: mine.notify_start !== false,
            skipThisTime: Boolean(occ && model.toMs(mine.skip_occurrence) === occ.start),
          }
        : null,
      faces: (facesOf.get(String(ev.id)) || []).map((id) => model.personOf(people.get(id) || { id })),
      friendsInterested: list.filter((r) => friends.has(String(r.user_id))).length,
      canEdit: model.canEditEvent(bits, ev, userId, Permissions),
      channelEmpty: channelEmpty(ev),
    });
  });
}

function canFlags(bits) {
  return { create: model.canCreate(bits, Permissions), manage: model.canManageAll(bits, Permissions) };
}

/* ---------------- list / detail ---------------- */

router.get("/:id/events", requireAuth, requireMember, async (req, res) => {
  const serverId = req.params.id;
  const scope = model.SCOPES.includes(req.query.scope) ? req.query.scope : "upcoming";
  const now = Date.now();
  const bits = req.sev.resolved.bits;
  try {
    const [data, channels] = await Promise.all([cachedServerData(serverId, now), visibleVoiceChannels(serverId, req.user.id)]);
    if (!data.ready) return res.json({ ready: false, events: [], counts: { upcoming: 0, interested: 0, past: 0 }, badge: { live: 0, upcoming: 0 }, can: canFlags(bits), channels, scope });
    const visible = new Set(channels.map((c) => String(c.id).toLowerCase()));
    const rows = data.rows.filter((ev) => canSee(ev, visible));
    const all = await decorate(rows, data.interest, { userId: req.user.id, bits, channels, now });
    const counts = {
      upcoming: all.filter((e) => model.inScope(e, "upcoming")).length,
      interested: all.filter((e) => model.inScope(e, "interested")).length,
      past: all.filter((e) => model.inScope(e, "past")).length,
    };
    const events = model.sortForScope(all.filter((e) => model.inScope(e, scope)), scope).slice(0, 100);
    return res.json({ ready: true, scope, events, counts, badge: model.badgeOf(all, now), can: canFlags(bits), channels });
  } catch (err) {
    return handleError(res, err, "list");
  }
});

/** Load :eventId of :id that this member can see (404 otherwise). Sets req.sev.event / channels. */
async function loadVisibleEvent(req, res, next) {
  try {
    const ev = await store.getEvent(req.params.id, req.params.eventId);
    if (!ev) return fail(res, 404, "not_found");
    const channels = await visibleVoiceChannels(req.params.id, req.user.id);
    const visible = new Set(channels.map((c) => String(c.id).toLowerCase()));
    if (!canSee(ev, visible)) return fail(res, 404, "not_found");
    req.sev.event = ev;
    req.sev.channels = channels;
    return next();
  } catch (err) {
    return handleError(res, err, "load");
  }
}

function requireEditor(req, res, next) {
  const { resolved, event } = req.sev;
  if (!model.canEditEvent(resolved.bits, event, req.user.id, Permissions)) return fail(res, 403, "MISSING_PERMISSION");
  if (isTimeoutRestricted(resolved)) return fail(res, 403, "TIMED_OUT", { until: resolved.timeoutUntil || null });
  if (!spendWrite(req, res)) return undefined;
  return next();
}

async function publicOne(req, ev) {
  const interest = await store.interestFor([ev.id]);
  const [pub] = await decorate([ev], interest, { userId: req.user.id, bits: req.sev.resolved.bits, channels: req.sev.channels || [], now: Date.now() });
  return pub;
}

router.get("/:id/events/:eventId", requireAuth, requireMember, loadVisibleEvent, async (req, res) => {
  try {
    return res.json({ event: await publicOne(req, req.sev.event), can: canFlags(req.sev.resolved.bits) });
  } catch (err) {
    return handleError(res, err, "detail");
  }
});

/* ---------------- create / edit ---------------- */

/**
 * Channel of a voice / stage event: a channel of :id (else 404), the right type (400), visible
 * to the actor (404) and joinable (403).
 */
async function checkChannel(req, res, value) {
  if (value.location_kind === "external" || !value.channel_id) return true;
  const { data: ch, error } = await supabase
    .from("server_channels")
    .select("id, server_id, name, type, parent_id")
    .eq("id", value.channel_id)
    .eq("server_id", req.params.id)
    .maybeSingle();
  if (error) throw error;
  if (!ch) {
    fail(res, 404, "channel_not_found");
    return false;
  }
  if (ch.type !== value.location_kind) {
    fail(res, 400, "bad_channel_type");
    return false;
  }
  const bits = (await channelBitsFor(req.params.id, req.user.id, [ch])).get(String(ch.id)) || 0n;
  if (!hasPermission(bits, Permissions.VIEW_CHANNEL)) {
    fail(res, 404, "channel_not_found");
    return false;
  }
  if (!hasPermission(bits, Permissions.CONNECT)) {
    fail(res, 403, "channel_no_connect");
    return false;
  }
  return true;
}

router.post("/:id/events", requireAuth, requireMember, requireRulesAccepted, async (req, res) => {
  const serverId = req.params.id;
  const { resolved } = req.sev;
  if (!model.canCreate(resolved.bits, Permissions)) return fail(res, 403, "MISSING_PERMISSION");
  if (isTimeoutRestricted(resolved)) return fail(res, 403, "TIMED_OUT", { until: resolved.timeoutUntil || null });
  if (!spendWrite(req, res)) return undefined;
  const now = Date.now();
  const v = model.validateInput(req.body, { now });
  if (!v.ok) return fail(res, 400, v.code, { field: v.field });
  try {
    if (!(await checkChannel(req, res, v.value))) return undefined;
    const [open, today] = await Promise.all([store.countOpen(serverId), store.countCreatedSince(serverId, now - model.DAY)]);
    if (open >= model.LIMITS.maxUpcomingPerServer) return fail(res, 409, "too_many", { max: model.LIMITS.maxUpcomingPerServer });
    if (today >= model.LIMITS.createsPerServerPerDay) return fail(res, 429, "daily_limit", { max: model.LIMITS.createsPerServerPerDay });
    const row = await store.insertEvent({
      ...v.value,
      server_id: serverId,
      creator_id: req.user.id,
      status: "scheduled",
      next_start_at: v.value.starts_at,
      starts_set_at: new Date(now).toISOString(),
    });
    await store.setInterest(row.id, req.user.id, {}).catch(() => {});
    forget(serverId);
    notify.wake();
    await writeAudit({ serverId, actorId: req.user.id, action: "EVENT_CREATE", targetId: row.id, changes: { title: row.title, locationKind: row.location_kind, channelId: row.channel_id || null, startsAt: row.starts_at, repeat: row.repeat } });
    notify.emitChange(req.app?.get?.("io"), row, "created");
    req.sev.channels = await visibleVoiceChannels(serverId, req.user.id);
    return res.status(201).json({ event: await publicOne(req, row) });
  } catch (err) {
    return handleError(res, err, "create");
  }
});

router.patch("/:id/events/:eventId", requireAuth, requireMember, loadVisibleEvent, requireEditor, async (req, res) => {
  const serverId = req.params.id;
  const ev = req.sev.event;
  if (ev.status === "cancelled") return fail(res, 409, "cancelled");
  const now = Date.now();
  const v = model.validateInput(req.body, { now, partial: true, current: ev });
  if (!v.ok) return fail(res, 400, v.code, { field: v.field });
  const patch = { ...v.value };
  if (!Object.keys(patch).length) return res.json({ event: await publicOne(req, ev) });
  try {
    if (("channel_id" in patch || "location_kind" in patch) && !(await checkChannel(req, res, { location_kind: patch.location_kind || ev.location_kind, channel_id: "channel_id" in patch ? patch.channel_id : ev.channel_id }))) return undefined;
    const before = model.occurrenceAt(ev, now);
    const timeChanged = ("starts_at" in patch && model.toMs(patch.starts_at) !== model.toMs(ev.starts_at)) || ("repeat" in patch && patch.repeat !== ev.repeat);
    if (timeChanged) {
      patch.starts_set_at = new Date(now).toISOString();
      patch.started_at = null;
      patch.ended_at = null;
    }
    const merged = { ...ev, ...patch };
    const occ = model.occurrenceAt(merged, now);
    patch.next_start_at = model.iso(occ ? occ.start : model.toMs(merged.starts_at));
    patch.status = occ ? (model.liveState(merged, now) === "live" ? "live" : "scheduled") : "ended";
    const updated = await store.updateEvent(serverId, ev.id, patch);
    if (!updated) return fail(res, 404, "not_found");
    forget(serverId);
    notify.wake();
    const changes = Object.fromEntries(Object.keys(v.value).map((k) => [k, v.value[k]]));
    await writeAudit({ serverId, actorId: req.user.id, action: "EVENT_UPDATE", targetId: ev.id, changes });
    const io = req.app?.get?.("io");
    // A moved event: unsent reminders follow the new time (their key is the new occurrence);
    // interested people hear about it once.
    if (timeChanged && occ && (!before || before.start !== occ.start)) void notify.notice({ io, ev: updated, kind: "changed", occurrenceStart: occ.start });
    // Visible to other people now / before: tell both channel audiences.
    if (ev.channel_id && ev.channel_id !== updated.channel_id) notify.emitChange(io, ev, "updated");
    notify.emitChange(io, updated, "updated");
    return res.json({ event: await publicOne(req, updated) });
  } catch (err) {
    return handleError(res, err, "update");
  }
});

router.delete("/:id/events/:eventId", requireAuth, requireMember, loadVisibleEvent, requireEditor, async (req, res) => {
  const serverId = req.params.id;
  const ev = req.sev.event;
  if (ev.status === "cancelled") return res.json({ ok: true, already: true });
  try {
    const now = Date.now();
    const occ = model.occurrenceAt(ev, now);
    const updated = await store.updateEvent(serverId, ev.id, { status: "cancelled", cover_path: null });
    if (!updated) return fail(res, 404, "not_found");
    await store.removeCover(ev.cover_path);
    forget(serverId);
    notify.wake();
    await writeAudit({ serverId, actorId: req.user.id, action: "EVENT_CANCEL", targetId: ev.id, changes: { title: ev.title } });
    const io = req.app?.get?.("io");
    if (occ) void notify.notice({ io, ev: updated, kind: "cancelled", occurrenceStart: occ.start });
    notify.emitChange(io, updated, "cancelled");
    return res.json({ ok: true });
  } catch (err) {
    return handleError(res, err, "cancel");
  }
});

router.post("/:id/events/:eventId/start", requireAuth, requireMember, loadVisibleEvent, requireEditor, async (req, res) => {
  const ev = req.sev.event;
  const now = Date.now();
  if (ev.status === "cancelled") return fail(res, 409, "cancelled");
  const occ = model.occurrenceAt(ev, now);
  if (!occ) return fail(res, 409, "ended");
  if (model.liveState(ev, now) === "live") return res.json({ event: await publicOne(req, ev) });
  if (now < occ.start - model.EARLY_START_MS) return fail(res, 409, "too_early");
  try {
    const updated = await store.updateEvent(req.params.id, ev.id, { started_at: new Date(now).toISOString(), ended_at: null, status: "live" });
    forget(req.params.id);
    notify.wake();
    await writeAudit({ serverId: req.params.id, actorId: req.user.id, action: "EVENT_START", targetId: ev.id, changes: { occurrence: model.iso(occ.start) } });
    notify.emitChange(req.app?.get?.("io"), updated, "live");
    return res.json({ event: await publicOne(req, updated) });
  } catch (err) {
    return handleError(res, err, "start");
  }
});

router.post("/:id/events/:eventId/end", requireAuth, requireMember, loadVisibleEvent, requireEditor, async (req, res) => {
  const ev = req.sev.event;
  const now = Date.now();
  if (model.liveState(ev, now) !== "live") return fail(res, 409, "not_live");
  try {
    const occ = model.occurrenceAt(ev, now);
    const ended = { ...ev, ended_at: new Date(now).toISOString(), started_at: null };
    const next = model.occurrenceAt(ended, now + 1);
    const patch = { ended_at: ended.ended_at, started_at: null, status: next ? "scheduled" : "ended", next_start_at: model.iso(next ? next.start : occ.start) };
    const updated = await store.updateEvent(req.params.id, ev.id, patch);
    forget(req.params.id);
    notify.wake();
    await writeAudit({ serverId: req.params.id, actorId: req.user.id, action: "EVENT_END", targetId: ev.id, changes: { occurrence: model.iso(occ.start) } });
    notify.emitChange(req.app?.get?.("io"), updated, "ended");
    return res.json({ event: await publicOne(req, updated) });
  } catch (err) {
    return handleError(res, err, "end");
  }
});

/* ---------------- interest ---------------- */

router.put("/:id/events/:eventId/interest", requireAuth, requireMember, requireRulesAccepted, loadVisibleEvent, async (req, res) => {
  const ev = req.sev.event;
  const now = Date.now();
  const state = model.liveState(ev, now);
  if (state === "cancelled" || state === "ended") return fail(res, 409, state);
  const { recordFailure, rejectIfLimited } = require("../lib/rateLimit");
  if (rejectIfLimited(res, [recordFailure(`server-event-interest:${req.user.id}`, INTEREST_LIMIT)])) return undefined;
  const b = req.body && typeof req.body === "object" ? req.body : {};
  const patch = {};
  if (typeof b.notifyBefore === "boolean") patch.notify_before = b.notifyBefore;
  if (typeof b.notifyStart === "boolean") patch.notify_start = b.notifyStart;
  if (typeof b.skipThisTime === "boolean") {
    const occ = model.occurrenceAt(ev, now);
    patch.skip_occurrence = b.skipThisTime && occ ? model.iso(occ.start) : null;
  }
  try {
    await store.setInterest(ev.id, req.user.id, patch);
    forget(req.params.id);
    return res.json({ event: await publicOne(req, ev) });
  } catch (err) {
    return handleError(res, err, "interest");
  }
});

router.delete("/:id/events/:eventId/interest", requireAuth, requireMember, loadVisibleEvent, async (req, res) => {
  const { recordFailure, rejectIfLimited } = require("../lib/rateLimit");
  if (rejectIfLimited(res, [recordFailure(`server-event-interest:${req.user.id}`, INTEREST_LIMIT)])) return undefined;
  try {
    await store.removeInterest(req.sev.event.id, req.user.id);
    forget(req.params.id);
    return res.json({ event: await publicOne(req, req.sev.event) });
  } catch (err) {
    return handleError(res, err, "uninterest");
  }
});

/* ---------------- cover ---------------- */

function sniff(buf) {
  if (buf.length > 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return "png";
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpeg";
  if (buf.length > 12 && buf.toString("ascii", 0, 4) === "RIFF" && buf.toString("ascii", 8, 12) === "WEBP") return "webp";
  return null;
}

router.post(
  "/:id/events/:eventId/cover",
  requireAuth,
  requireMember,
  loadVisibleEvent,
  requireEditor,
  (req, res, next) =>
    upload.single("file")(req, res, (err) => {
      if (!err) return next();
      if (err.code === "LIMIT_FILE_SIZE") return fail(res, 413, "too_large", { maxBytes: model.LIMITS.coverBytes });
      return fail(res, 400, "upload_failed");
    }),
  async (req, res) => {
    const ev = req.sev.event;
    if (ev.status === "cancelled") return fail(res, 409, "cancelled");
    const buf = req.file?.buffer;
    if (!buf || !buf.length) return fail(res, 400, "no_file");
    if (!sniff(buf)) return fail(res, 415, "bad_type");
    try {
      let out;
      try {
        // eslint-disable-next-line global-require
        const sharp = require("sharp");
        out = await sharp(buf, { limitInputPixels: 40_000_000 }).rotate().resize(1200, 480, { fit: "cover", position: "attention" }).webp({ quality: 82 }).toBuffer();
      } catch (e) {
        if (e && /unsupported|Input buffer|corrupt/i.test(String(e.message || ""))) return fail(res, 400, "bad_image");
        return fail(res, 503, "image_unavailable");
      }
      const path = await store.uploadCover(req.params.id, ev.id, out);
      const updated = await store.updateEvent(req.params.id, ev.id, { cover_path: path, cover_preset: null });
      forget(req.params.id);
      await writeAudit({ serverId: req.params.id, actorId: req.user.id, action: "EVENT_UPDATE", targetId: ev.id, changes: { cover: true } });
      notify.emitChange(req.app?.get?.("io"), updated, "updated");
      return res.json({ event: await publicOne(req, updated) });
    } catch (err) {
      return handleError(res, err, "cover");
    }
  }
);

module.exports = router;
module.exports.__forgetCache = () => listCache.clear();
