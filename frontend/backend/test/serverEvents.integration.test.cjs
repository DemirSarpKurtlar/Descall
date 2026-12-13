"use strict";

/**
 * Server events (routes/serverEvents.js, lib/serverEvents/*).
 * Alice owns S1, Bob owns S2 (Alice is a plain member there). Erin has CREATE_EVENTS in S1,
 * Mona has MANAGE_EVENTS, Carol is a plain member, Tim is timed out (with CREATE_EVENTS),
 * Dave is not a member. S1 has a voice channel everyone sees and a stage channel only the
 * Staff role sees.
 * Covers: before the migration (ready:false / 503 not_ready), create / edit / cancel rules,
 * channel checks (other server, hidden, wrong type, no CONNECT), hidden events in lists and
 * details, interest (timed-out members too), limits, audit rows, live start / end, reminders
 * (pre15 once, muted server = in-app only, online = no push, preview off = generic text,
 * cancel notice once) and cover cleanup on server deletion.
 * Run: node frontend/backend/test/serverEvents.integration.test.cjs
 */

process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";
process.env.NODE_ENV = "test";

const http = require("http");
const assert = require("node:assert/strict");
const { createFakeSupabase } = require("./fakeSupabase.cjs");

const supabasePath = require.resolve("../db/supabase");
const pushPath = require.resolve("../lib/webPush");
const pushes = [];
require.cache[pushPath] = {
  id: pushPath,
  filename: pushPath,
  loaded: true,
  exports: new Proxy(
    {},
    {
      get: (_t, name) => async (ids, p) => {
        if (name === "sendGrowthPush") pushes.push({ ids: [...ids], p });
        return { ok: true };
      },
    }
  ),
};
const previewPath = require.resolve("../lib/pushPreview");
const previewOff = new Set();
require.cache[previewPath] = {
  id: previewPath,
  filename: previewPath,
  loaded: true,
  exports: { splitByPreview: async (ids) => ({ show: ids.filter((i) => !previewOff.has(i)), hide: ids.filter((i) => previewOff.has(i)) }) },
};

const { Permissions, EVERYONE_DEFAULT, toPgBigint } = require("../lib/serverPermissions");

const S1 = "5e1f0000-0000-4000-8000-000000000001";
const S2 = "5e1f0000-0000-4000-8000-000000000002";
const V1 = "c1000000-0000-4000-8000-000000000001"; // S1 voice, everyone
const ST1 = "c1000000-0000-4000-8000-000000000002"; // S1 stage, Staff only
const T1 = "c1000000-0000-4000-8000-000000000003"; // S1 text
const V2 = "c2000000-0000-4000-8000-000000000001"; // S2 voice
const S2_EVENT = "e2000000-0000-4000-8000-0000000000aa";
const uid = (u) => `u-${u}`;
const HOUR = 3600e3;

const users = ["alice", "bob", "carol", "dave", "erin", "mona", "tim"].map((u) => ({ id: uid(u), username: u, display_name: u.toUpperCase(), active_sessions: [{ id: `s-${u}` }] }));
const dbOpts = { missingTables: ["server_events", "server_event_interest", "server_event_reminders"] };
const fake = createFakeSupabase(
  {
    users,
    servers: [
      { id: S1, name: "Kedi Kulubu", owner_id: uid("alice") },
      { id: S2, name: "Bob Base", owner_id: uid("bob") },
    ],
    server_members: [
      { server_id: S1, user_id: uid("alice") },
      { server_id: S1, user_id: uid("carol") },
      { server_id: S1, user_id: uid("erin"), notification_level: "muted" },
      { server_id: S1, user_id: uid("mona") },
      { server_id: S1, user_id: uid("tim"), timeout_until: new Date(Date.now() + HOUR).toISOString() },
      { server_id: S2, user_id: uid("bob") },
      { server_id: S2, user_id: uid("alice") },
    ],
    server_roles: [
      { id: "r1-every", server_id: S1, name: "@everyone", is_everyone: true, position: 0, permissions: toPgBigint(EVERYONE_DEFAULT) },
      { id: "r1-host", server_id: S1, name: "Host", is_everyone: false, position: 1, permissions: toPgBigint(Permissions.CREATE_EVENTS) },
      { id: "r1-mgr", server_id: S1, name: "Events", is_everyone: false, position: 2, permissions: toPgBigint(Permissions.MANAGE_EVENTS) },
      { id: "r1-staff", server_id: S1, name: "Staff", is_everyone: false, position: 3, permissions: "0" },
      { id: "r2-every", server_id: S2, name: "@everyone", is_everyone: true, position: 0, permissions: toPgBigint(EVERYONE_DEFAULT) },
    ],
    server_member_roles: [
      { server_id: S1, user_id: uid("erin"), role_id: "r1-host" },
      { server_id: S1, user_id: uid("tim"), role_id: "r1-host" },
      { server_id: S1, user_id: uid("mona"), role_id: "r1-mgr" },
      { server_id: S1, user_id: uid("mona"), role_id: "r1-staff" },
    ],
    server_channels: [
      { id: V1, server_id: S1, name: "Sohbet", type: "voice", position: 0 },
      { id: ST1, server_id: S1, name: "Sahne", type: "stage", position: 1 },
      { id: T1, server_id: S1, name: "genel", type: "text", position: 2 },
      { id: V2, server_id: S2, name: "Lobi", type: "voice", position: 0 },
    ],
    server_channel_overrides: [
      { id: "o1", channel_id: ST1, target_type: "role", target_id: "r1-every", allow_permissions: "0", deny_permissions: toPgBigint(Permissions.VIEW_CHANNEL) },
      { id: "o2", channel_id: ST1, target_type: "role", target_id: "r1-staff", allow_permissions: toPgBigint(Permissions.VIEW_CHANNEL), deny_permissions: "0" },
    ],
    friendships: [{ user_id: uid("alice"), friend_id: uid("carol"), status: "accepted" }],
  },
  dbOpts
);
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: fake };

const express = require("express");
const { signToken } = require("../config/jwt");
const serversRouter = require("../routes/servers");
const notify = require("../lib/serverEvents/notify");
const store = require("../lib/serverEvents/store");
const eventsRoute = require("../routes/serverEvents");

const rows = (t) => fake._tables[t]?.rows || [];
const emitted = [];
const online = new Set();
const io = {
  to: (room) => ({ emit: (event, payload) => emitted.push({ room, event, payload }), to: () => io.to(room) }),
  in: (rooms) => ({
    fetchSockets: async () => {
      const list = [].concat(rooms);
      // Sockets in the S1 server room (channel viewers fan-out): Carol and Mona are connected there.
      if (list.length === 1 && list[0] === `server:${S1}`) {
        return ["carol", "mona"].map((u) => ({ data: { userId: uid(u) }, emit: (event, payload) => emitted.push({ room: `sock:${uid(u)}`, event, payload }) }));
      }
      return list.filter((r) => online.has(String(r).replace(/^user:/, ""))).map((r) => ({ data: { userId: String(r).replace(/^user:/, "") } }));
    },
    socketsLeave() {},
    socketsJoin() {},
  }),
  sockets: { adapter: { rooms: new Map() }, sockets: new Map() },
};

const failures = [];
const passed = [];
async function check(name, fn) {
  try {
    await fn();
    passed.push(name);
  } catch (err) {
    failures.push(`${name}: ${String(err.message).slice(0, 400)}`);
  }
}

async function run() {
  const app = express();
  app.use(express.json());
  app.set("io", io);
  app.use("/servers", serversRouter);
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const auth = (who) => ({ Authorization: `Bearer ${signToken({ id: uid(who), username: who, sid: `s-${who}` })}` });
  const call = async (who, method, path, body) => {
    const res = await fetch(base + path, { method, headers: { "Content-Type": "application/json", ...auth(who) }, body: body ? JSON.stringify(body) : undefined });
    return { status: res.status, body: await res.json().catch(() => ({})) };
  };
  const audits = (action) => rows("server_audit_logs").filter((r) => r.action === action);
  const inTwoHours = new Date(Date.now() + 2 * HOUR).toISOString();
  const external = { title: "Kitap kulübü", description: "Bu ay: Tutunamayanlar", locationKind: "external", locationText: "Moda sahili", startsAt: inTwoHours, tz: "Europe/Istanbul" };

  let extId = null;
  let voiceId = null;
  let stageId = null;
  try {
    await check("before migration: list ready:false, writes 503 not_ready", async () => {
      const r = await call("carol", "GET", `/servers/${S1}/events`);
      assert.equal(r.status, 200, JSON.stringify(r.body));
      assert.equal(r.body.ready, false);
      assert.deepEqual(r.body.events, []);
      const w = await call("alice", "POST", `/servers/${S1}/events`, external);
      assert.equal(w.status, 503, JSON.stringify(w.body));
      assert.equal(w.body.code, "not_ready");
      const s = await notify.sweep({ io, now: Date.now() });
      assert.equal(s.ready, false);
    });

    dbOpts.missingTables = [];
    eventsRoute.__forgetCache();

    await check("non-member 403, plain member cannot create", async () => {
      assert.equal((await call("dave", "GET", `/servers/${S1}/events`)).status, 403);
      const r = await call("carol", "POST", `/servers/${S1}/events`, external);
      assert.equal(r.status, 403, JSON.stringify(r.body));
      assert.equal(r.body.code, "MISSING_PERMISSION");
      const l = await call("carol", "GET", `/servers/${S1}/events`);
      assert.equal(l.body.ready, true);
      assert.deepEqual(l.body.can, { create: false, manage: false });
    });

    await check("owner creates an external event: creator interested, audit, socket", async () => {
      const r = await call("alice", "POST", `/servers/${S1}/events`, external);
      assert.equal(r.status, 201, JSON.stringify(r.body));
      extId = r.body.event.id;
      assert.equal(r.body.event.title, "Kitap kulübü");
      assert.equal(r.body.event.locationText, "Moda sahili");
      assert.equal(r.body.event.interested, true);
      assert.equal(r.body.event.interestedCount, 1);
      assert.equal(r.body.event.canEdit, true);
      assert.equal(audits("EVENT_CREATE").length, 1);
      assert.ok(emitted.some((e) => e.room === `server:${S1}` && e.event === "server:event:created" && e.payload.eventId === extId));
    });

    await check("validation: past start, missing title, bad tz", async () => {
      const past = await call("alice", "POST", `/servers/${S1}/events`, { ...external, startsAt: new Date(Date.now() - HOUR).toISOString() });
      assert.equal(past.status, 400);
      assert.equal(past.body.code, "start_in_past");
      const noTitle = await call("alice", "POST", `/servers/${S1}/events`, { ...external, title: "  " });
      assert.equal(noTitle.body.code, "title_required");
      const tz = await call("alice", "POST", `/servers/${S1}/events`, { ...external, tz: "Mars/Olympus" });
      assert.equal(tz.body.code, "bad_tz");
    });

    await check("channel checks: other server 404, text channel 400, hidden stage 404 for Erin", async () => {
      const other = await call("erin", "POST", `/servers/${S1}/events`, { ...external, locationKind: "voice", channelId: V2 });
      assert.equal(other.status, 404, JSON.stringify(other.body));
      assert.equal(other.body.code, "channel_not_found");
      const text = await call("erin", "POST", `/servers/${S1}/events`, { ...external, locationKind: "voice", channelId: T1 });
      assert.equal(text.status, 400, JSON.stringify(text.body));
      assert.equal(text.body.code, "bad_channel_type");
      const hidden = await call("erin", "POST", `/servers/${S1}/events`, { ...external, locationKind: "stage", channelId: ST1 });
      assert.equal(hidden.status, 404, JSON.stringify(hidden.body));
    });

    await check("CREATE_EVENTS member creates in voice; Mona (staff) in the hidden stage", async () => {
      const r = await call("erin", "POST", `/servers/${S1}/events`, { ...external, title: "Oyun gecesi", locationKind: "voice", channelId: V1, startsAt: new Date(Date.now() + 10 * 60e3).toISOString() });
      assert.equal(r.status, 201, JSON.stringify(r.body));
      voiceId = r.body.event.id;
      assert.equal(r.body.event.channel.name, "Sohbet");
      const s = await call("mona", "POST", `/servers/${S1}/events`, { ...external, title: "Ekip toplantısı", locationKind: "stage", channelId: ST1 });
      assert.equal(s.status, 201, JSON.stringify(s.body));
      stageId = s.body.event.id;
      assert.ok(emitted.every((e) => !(e.room === `server:${S1}` && e.payload?.eventId === stageId)), "hidden-channel event never on the server room");
      await new Promise((res) => setTimeout(res, 50));
      const stageEmits = emitted.filter((e) => e.event === "server:event:created" && e.payload?.eventId === stageId).map((e) => e.room);
      assert.deepEqual(stageEmits, [`sock:${uid("mona")}`], JSON.stringify(stageEmits));
      const voiceEmits = emitted.filter((e) => e.event === "server:event:created" && e.payload?.eventId === voiceId).map((e) => e.room).sort();
      assert.deepEqual(voiceEmits, [`sock:${uid("carol")}`, `sock:${uid("mona")}`]);
    });

    await check("hidden-channel event: not in Carol's list, detail 404, writes 404", async () => {
      const l = await call("carol", "GET", `/servers/${S1}/events`);
      const ids = l.body.events.map((e) => e.id);
      assert.ok(ids.includes(extId) && ids.includes(voiceId), JSON.stringify(ids));
      assert.ok(!ids.includes(stageId));
      assert.ok(!l.body.channels.some((c) => c.id === ST1));
      assert.equal((await call("carol", "GET", `/servers/${S1}/events/${stageId}`)).status, 404);
      assert.equal((await call("carol", "PUT", `/servers/${S1}/events/${stageId}/interest`, {})).status, 404);
      const m = await call("mona", "GET", `/servers/${S1}/events`);
      assert.ok(m.body.events.some((e) => e.id === stageId));
      assert.deepEqual(m.body.can, { create: true, manage: true });
    });

    await check("edit rules: own yes, other's no, manager yes, owner yes", async () => {
      assert.equal((await call("erin", "PATCH", `/servers/${S1}/events/${voiceId}`, { description: "Getir kendi kulakligini" })).status, 200);
      const no = await call("erin", "PATCH", `/servers/${S1}/events/${extId}`, { title: "Benim" });
      assert.equal(no.status, 403);
      assert.equal(no.body.code, "MISSING_PERMISSION");
      const mona = await call("mona", "PATCH", `/servers/${S1}/events/${extId}`, { title: "Kitap kulübü #12" });
      assert.equal(mona.status, 200, JSON.stringify(mona.body));
      assert.equal(mona.body.event.title, "Kitap kulübü #12");
      assert.equal((await call("alice", "PATCH", `/servers/${S1}/events/${voiceId}`, { coverPreset: "games" })).status, 200);
      assert.equal((await call("carol", "DELETE", `/servers/${S1}/events/${voiceId}`)).status, 403);
      assert.ok(audits("EVENT_UPDATE").length >= 3);
    });

    await check("timed-out member: interest yes, create / edit no", async () => {
      const i = await call("tim", "PUT", `/servers/${S1}/events/${extId}/interest`, {});
      assert.equal(i.status, 200, JSON.stringify(i.body));
      assert.equal(i.body.event.interested, true);
      const c = await call("tim", "POST", `/servers/${S1}/events`, external);
      assert.equal(c.status, 403);
      assert.equal(c.body.code, "TIMED_OUT");
    });

    await check("interest: friends first, toggle notify, remove", async () => {
      const r = await call("carol", "PUT", `/servers/${S1}/events/${voiceId}/interest`, { notifyBefore: false });
      assert.equal(r.status, 200);
      assert.equal(r.body.event.interested, true);
      assert.deepEqual(r.body.event.notify, { before: false, start: true, skipThisTime: false });
      const a = await call("alice", "PUT", `/servers/${S1}/events/${voiceId}/interest`, {});
      assert.equal(a.body.event.interestedCount, 3);
      assert.equal(a.body.event.faces[0].id, uid("carol"), "friend first");
      assert.equal(a.body.event.friendsInterested, 1);
      const d = await call("alice", "DELETE", `/servers/${S1}/events/${voiceId}/interest`);
      assert.equal(d.body.event.interested, false);
      assert.equal(d.body.event.interestedCount, 2);
      const tabs = await call("carol", "GET", `/servers/${S1}/events?scope=interested`);
      assert.deepEqual(tabs.body.events.map((e) => e.id), [voiceId]);
    });

    await check("cross-server: S2 event / channel ids through S1 are 404, nothing written", async () => {
      fake._tables.server_events.rows.push({
        id: S2_EVENT, server_id: S2, creator_id: uid("bob"), title: "Bob gecesi", description: "", location_kind: "voice", channel_id: V2, location_text: null,
        starts_at: inTwoHours, ends_at: null, tz: "UTC", repeat: "none", status: "scheduled", next_start_at: inTwoHours, starts_set_at: new Date().toISOString(),
        created_at: new Date().toISOString(), updated_at: new Date().toISOString(),
      });
      for (const [m, p, b] of [
        ["GET", `/servers/${S1}/events/${S2_EVENT}`],
        ["PATCH", `/servers/${S1}/events/${S2_EVENT}`, { title: "x" }],
        ["DELETE", `/servers/${S1}/events/${S2_EVENT}`],
        ["POST", `/servers/${S1}/events/${S2_EVENT}/start`],
        ["PUT", `/servers/${S1}/events/${S2_EVENT}/interest`, {}],
      ]) {
        const r = await call("alice", m, p, b);
        assert.equal(r.status, 404, `${m} ${p} ${JSON.stringify(r.body)}`);
      }
      const ev = rows("server_events").find((e) => e.id === S2_EVENT);
      assert.equal(ev.title, "Bob gecesi");
      assert.equal(ev.status, "scheduled");
    });

    await check("reminders: pre15 once; muted = in-app only; online = no push; preview off = generic", async () => {
      // Voice event starts in 10 minutes: interested = erin (creator, muted server), tim, carol (pre15 off).
      await call("tim", "PUT", `/servers/${S1}/events/${voiceId}/interest`, {});
      online.add(uid("tim"));
      // Made an hour ago (a reminder is skipped when the start was set less than 15 minutes ahead).
      const row = rows("server_events").find((e) => e.id === voiceId);
      row.starts_set_at = new Date(Date.now() - HOUR).toISOString();
      row.starts_at = row.next_start_at = new Date(Date.now() + 12 * 60e3).toISOString();
      previewOff.add(uid("mona"));
      await call("mona", "PUT", `/servers/${S1}/events/${voiceId}/interest`, {});
      emitted.length = 0;
      pushes.length = 0;
      const now = Date.now();
      const res = await notify.sweep({ io, now, channelEmpty: () => true });
      assert.equal(res.ready, true);
      const cards = emitted.filter((e) => e.event === "server:event:reminder");
      const to = cards.map((e) => e.room).sort();
      assert.deepEqual(to, [`user:${uid("erin")}`, `user:${uid("mona")}`, `user:${uid("tim")}`].sort(), JSON.stringify(to));
      assert.equal(cards[0].payload.kind, "pre15");
      assert.equal(cards[0].payload.channelName, "Sohbet");
      const pushed = pushes.flatMap((p) => p.ids);
      assert.deepEqual(pushed, [uid("mona")], JSON.stringify(pushes.map((p) => p.ids)));
      const t = pushes[0].p.texts("tr");
      assert.equal(t.title, "Etkinlik hatırlatması");
      assert.ok(pushes[0].p.actions("tr").some((a) => a.action === "sev_mute"));
      emitted.length = 0;
      await notify.sweep({ io, now: now + 30e3, channelEmpty: () => true });
      assert.equal(emitted.filter((e) => e.event === "server:event:reminder").length, 0, "pre15 only once");
    });

    await check("skip this time: no start reminder for that person", async () => {
      await call("mona", "PUT", `/servers/${S1}/events/${voiceId}/interest`, { skipThisTime: true });
      emitted.length = 0;
      const ev = rows("server_events").find((e) => e.id === voiceId);
      const startMs = Date.parse(ev.starts_at);
      await notify.sweep({ io, now: startMs + 60e3, channelEmpty: () => false });
      await new Promise((res) => setTimeout(res, 50));
      const cards = emitted.filter((e) => e.event === "server:event:reminder");
      assert.ok(cards.length > 0);
      assert.ok(cards.every((c) => c.payload.kind === "start"));
      assert.ok(!cards.some((c) => c.room === `user:${uid("mona")}`), "mona skipped this occurrence");
      assert.ok(emitted.some((e) => e.event === "server:event:live"), "went live");
      assert.equal(rows("server_events").find((e) => e.id === voiceId).status, "live");
    });

    await check("start early / end: editor only, audit rows", async () => {
      const no = await call("carol", "POST", `/servers/${S1}/events/${extId}/start`);
      assert.equal(no.status, 403);
      const tooEarly = await call("alice", "POST", `/servers/${S1}/events/${stageId}/start`);
      assert.equal(tooEarly.status, 200, JSON.stringify(tooEarly.body)); // 2 h ahead: allowed (limit is 2 h)
      assert.equal(tooEarly.body.event.status, "live");
      const end = await call("mona", "POST", `/servers/${S1}/events/${stageId}/end`);
      assert.equal(end.status, 200, JSON.stringify(end.body));
      assert.equal(end.body.event.status, "ended");
      assert.equal(audits("EVENT_START").length, 1);
      assert.equal(audits("EVENT_END").length, 1);
      const past = await call("mona", "GET", `/servers/${S1}/events?scope=past`);
      assert.ok(past.body.events.some((e) => e.id === stageId));
    });

    await check("time change: one notice to the interested", async () => {
      emitted.length = 0;
      const r = await call("alice", "PATCH", `/servers/${S1}/events/${extId}`, { startsAt: new Date(Date.now() + 5 * HOUR).toISOString() });
      assert.equal(r.status, 200, JSON.stringify(r.body));
      await new Promise((res) => setTimeout(res, 50));
      const cards = emitted.filter((e) => e.event === "server:event:reminder" && e.payload.kind === "changed");
      assert.deepEqual(cards.map((c) => c.room).sort(), [`user:${uid("alice")}`, `user:${uid("tim")}`].sort());
      assert.ok(rows("server_event_reminders").some((x) => x.event_id === extId && x.kind === "changed"));
    });

    await check("cancel: one notice, gone from upcoming, second cancel is a no-op", async () => {
      emitted.length = 0;
      const r = await call("mona", "DELETE", `/servers/${S1}/events/${extId}`);
      assert.equal(r.status, 200, JSON.stringify(r.body));
      await new Promise((res) => setTimeout(res, 50));
      assert.equal(emitted.filter((e) => e.event === "server:event:reminder" && e.payload.kind === "cancelled").length, 2);
      assert.ok(emitted.some((e) => e.event === "server:event:cancelled"));
      assert.equal(audits("EVENT_CANCEL").length, 1);
      const again = await call("alice", "DELETE", `/servers/${S1}/events/${extId}`);
      assert.equal(again.body.already, true);
      const up = await call("carol", "GET", `/servers/${S1}/events`);
      assert.ok(!up.body.events.some((e) => e.id === extId));
      const interest = await call("carol", "PUT", `/servers/${S1}/events/${extId}/interest`, {});
      assert.equal(interest.status, 409);
    });

    await check("limit: 50 open events per server", async () => {
      const t = fake._tables.server_events.rows;
      const extra = [];
      for (let i = 0; i < 50; i += 1) {
        extra.push({ ...t.find((e) => e.id === voiceId), id: `e1000000-0000-4000-8000-${String(i).padStart(12, "0")}`, status: "scheduled", created_at: new Date(Date.now() - 2 * 86400e3).toISOString() });
      }
      t.push(...extra);
      const r = await call("alice", "POST", `/servers/${S1}/events`, external);
      assert.equal(r.status, 409, JSON.stringify(r.body));
      assert.equal(r.body.code, "too_many");
      fake._tables.server_events.rows = t.filter((e) => !extra.includes(e));
    });

    await check("server deletion cleanup: cover folder removed", async () => {
      await store.uploadCover(S1, voiceId, Buffer.from("x"));
      const bucket = fake.storage._buckets.media;
      assert.ok([...bucket.keys()].some((k) => k.startsWith(`server-events/${S1}/`)));
      await store.removeServerObjects(S1);
      assert.ok(![...bucket.keys()].some((k) => k.startsWith(`server-events/${S1}/`)));
    });
  } finally {
    server.close();
  }

  console.log(`serverEvents integration: ${passed.length} passed, ${failures.length} failed`);
  for (const f of failures) console.error(`  FAIL ${f}`);
  if (failures.length) process.exit(1);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
