"use strict";

/**
 * Performance audit harness (toplu/performans, 2026-12-17). NOT a test of behaviour:
 * it runs the REAL Express routes against the in-memory fake Supabase and gives every
 * PostgREST call a latency, so we can see how many calls a route makes and how many of
 * them wait for each other (sequential "waves").
 *
 *   MODE=fixed  every call takes FIXED_MS (default 20) -> wall / 20 = critical-path waves
 *   MODE=prod   every call samples the production latency distribution measured on
 *               2026-12-17 from Supabase edge_logs (Render -> PostgREST, colo FRA, GET):
 *               p5 7, p10 8, p25 11, p50 17, p75 26, p90 48, p95 91, p98 244, p99 548,
 *               p99.5 959, p99.9 2467 ms, + NET_MS (default 3) for Render <-> gateway.
 *
 * Run: MODE=fixed node test/perfWaves.harness.cjs ; MODE=prod RUNS=300 node test/perfWaves.harness.cjs
 * Writes nothing anywhere; no network except 127.0.0.1.
 */

process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";
process.env.NODE_ENV = process.env.HARNESS_NODE_ENV || "test";
process.env.DB_BREAKER = "off";
process.env.CONNECT_WAVE = "off";

const http = require("http");
const { createFakeSupabase } = require("./fakeSupabase.cjs");
const { EVERYONE_DEFAULT, Permissions, toPgBigint } = require("../lib/serverPermissions");

const MODE = process.env.MODE || "fixed";
const FIXED_MS = Number(process.env.FIXED_MS || 20);
const NET_MS = Number(process.env.NET_MS || 3);
const RUNS = Number(process.env.RUNS || (MODE === "prod" ? 200 : 3));
const MEMBERS = Number(process.env.MEMBERS || 60);

// Production quantiles (ms) of origin_time for Render's GETs, 24 h to 2026-12-17 22:14 UTC.
const Q = [
  [0, 4], [0.05, 7], [0.1, 8], [0.25, 11], [0.5, 17], [0.75, 26], [0.9, 48], [0.95, 91],
  [0.98, 244], [0.99, 548], [0.995, 959], [0.999, 2467], [1, 4000],
];
function sampleProd() {
  const u = Math.random();
  for (let i = 1; i < Q.length; i += 1) {
    if (u <= Q[i][0]) {
      const [p0, v0] = Q[i - 1];
      const [p1, v1] = Q[i];
      return v0 + ((u - p0) / (p1 - p0)) * (v1 - v0) + NET_MS;
    }
  }
  return 4000;
}
const latency = () => (MODE === "prod" ? sampleProd() : FIXED_MS);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const now = Date.now();
const iso = (ms) => new Date(ms).toISOString();
const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const OWNER = U(1);
const MOD = U(2);
const MEMBER = U(3);
const SRV = U(500);
const CAT1 = U(600);
const CAT2 = U(601);
const GENEL = U(602);
const users = [OWNER, MOD, MEMBER, ...Array.from({ length: MEMBERS - 3 }, (_, i) => U(10 + i))];
const ROLE_EVERY = `${SRV}-everyone`;
const ROLE_MOD = U(700);
const ROLE_VIP = U(701);
const modBits = Permissions.MANAGE_CHANNELS | Permissions.MANAGE_ROLES | Permissions.VIEW_CHANNEL | Permissions.SEND_MESSAGES | Permissions.READ_MESSAGE_HISTORY | Permissions.KICK_MEMBERS | Permissions.MODERATE_MEMBERS;

const channels = [
  { id: CAT1, server_id: SRV, name: "Sohbet", type: "category", position: 0, parent_id: null },
  { id: CAT2, server_id: SRV, name: "Ses", type: "category", position: 1, parent_id: null },
  { id: GENEL, server_id: SRV, name: "genel", type: "text", position: 2, parent_id: CAT1 },
  ...Array.from({ length: 6 }, (_, i) => ({ id: U(610 + i), server_id: SRV, name: `kanal-${i}`, type: i < 3 ? "text" : "voice", position: 3 + i, parent_id: i < 3 ? CAT1 : CAT2 })),
];

const fake = createFakeSupabase({
  users: users.map((id, i) => ({
    id, username: `kisi${i}`, display_name: `Kişi ${i}`, avatar_url: null, active_sessions: [{ id: `s-${id}` }],
    descoin_balance: 0, blocked_users: [], created_at: iso(now - 90 * 86400000), birth_date: "2005-01-01",
  })),
  servers: [{ id: SRV, name: "Zippis", owner_id: OWNER, is_public: true, updated_at: iso(now), created_at: iso(now - 30 * 86400000) }],
  server_members: users.map((id, i) => ({ server_id: SRV, user_id: id, joined_at: iso(now - (100 - i) * 3600000), list_position: 0, nickname: null })),
  server_roles: [
    { id: ROLE_EVERY, server_id: SRV, name: "@everyone", is_everyone: true, position: 0, permissions: toPgBigint(EVERYONE_DEFAULT), color: 0 },
    { id: ROLE_MOD, server_id: SRV, name: "Moderatör", is_everyone: false, position: 2, permissions: toPgBigint(modBits), color: 0 },
    { id: ROLE_VIP, server_id: SRV, name: "VIP", is_everyone: false, position: 1, permissions: "0", color: 0 },
  ],
  server_member_roles: [
    { server_id: SRV, user_id: MOD, role_id: ROLE_MOD },
    ...users.slice(3, 13).map((id) => ({ server_id: SRV, user_id: id, role_id: ROLE_VIP })),
  ],
  server_channels: channels,
  server_channel_overrides: [
    { id: U(800), channel_id: CAT2, target_type: "role", target_id: ROLE_VIP, allow_permissions: toPgBigint(Permissions.CONNECT), deny_permissions: "0" },
  ],
  server_messages: Array.from({ length: 50 }, (_, i) => ({
    id: U(1000 + i), server_id: SRV, channel_id: GENEL, sender_id: users[i % 8], content: `mesaj ${i}`, created_at: iso(now - (50 - i) * 60000), message_type: "default",
  })),
  server_audit_logs: [],
  server_message_reactions: [],
  shop_items: [],
  friendships: [{ id: U(900), user_id: MEMBER, friend_id: U(10), status: "accepted", created_at: iso(now - 86400000) }],
  dm_messages: Array.from({ length: 40 }, (_, i) => ({
    id: U(2000 + i), from_user_id: i % 2 ? MEMBER : U(10), to_user_id: i % 2 ? U(10) : MEMBER, content: `dm ${i}`, created_at: iso(now - (40 - i) * 60000),
  })),
});
{
  const probe = fake.from("__probe__");
  const proto = Object.getPrototypeOf(probe);
  for (const m of ["lt", "lte", "gt", "range", "contains", "filter", "match", "returns", "abortSignal", "like", "overlaps", "textSearch", "csv", "throwOnError"]) {
    if (!proto[m]) proto[m] = function () { return this; };
  }
  const syncThen = proto.then;
  proto.then = function (resolve, reject) {
    const rec = trace ? { t0: Date.now(), table: this._tableName || this.tableName || "?" } : null;
    return sleep(latency())
      .then(() => new Promise((res, rej) => syncThen.call(this, res, rej)))
      .then((v) => { if (rec) { rec.t1 = Date.now(); trace.push(rec); } return v; })
      .then(resolve, reject);
  };
}

let trace = null;
const counted = {
  _tables: fake._tables,
  storage: { from: () => ({ upload: async () => ({ data: null, error: null }), getPublicUrl: () => ({ data: { publicUrl: "" } }) }) },
  from(name) {
    const q = fake.from(name);
    q._tableName = name;
    return q;
  },
  async rpc(name) {
    const rec = trace ? { t0: Date.now(), table: `rpc:${name}` } : null;
    await sleep(latency());
    if (rec) { rec.t1 = Date.now(); trace.push(rec); }
    return { data: null, error: null };
  },
  channel: () => ({ on() { return this; }, subscribe() { return this; } }),
};
function stubModule(rel, exportsObj) {
  const p = require.resolve(rel);
  require.cache[p] = { id: p, filename: p, loaded: true, exports: exportsObj };
}
stubModule("../db/supabase", counted);
const asyncNoop = new Proxy({}, { get: () => async () => ({ ok: true }) });
stubModule("../lib/webPush", asyncNoop);
stubModule("../lib/voipPush", asyncNoop);

const express = require("express");
const { Server } = require("socket.io");
const { signToken } = require("../config/jwt");

function pct(arr, p) {
  const s = [...arr].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
}

async function main() {
  const app = express();
  app.use(express.json());
  app.use("/servers", require("../routes/servers"));
  app.use("/api/dm", require("../routes/dmPrefs"));
  const server = http.createServer(app);
  const io = new Server(server, { cors: { origin: "*" } });
  app.set("io", io);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const tok = (id, i) => signToken({ id, username: `kisi${i}`, sid: `s-${id}` });
  const T = { owner: tok(OWNER, 0), mod: tok(MOD, 1), member: tok(MEMBER, 2) };
  const call = async (who, method, p, body) => {
    const r = await fetch(`${base}${p}`, {
      method,
      headers: { Authorization: `Bearer ${T[who]}`, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
    });
    const text = await r.text();
    return { status: r.status, text };
  };

  let createN = 0;
  const cases = [
    ["GET /servers/my (üye)", () => call("member", "GET", "/servers/my")],
    ["GET /servers/:id (sunucu aç, üye)", () => call("member", "GET", `/servers/${SRV}`)],
    ["GET /servers/:id/members (60 üye, üye)", () => call("member", "GET", `/servers/${SRV}/members`)],
    ["GET kanal mesajları 50 (üye)", () => call("member", "GET", `/servers/${SRV}/channels/${GENEL}/messages?limit=50`)],
    ["GET /servers/:id/roles (mod)", () => call("mod", "GET", `/servers/${SRV}/roles`)],
    ["POST kanal oluştur (sahip, metin)", () => call("owner", "POST", `/servers/${SRV}/channels`, { name: `yeni-${createN++}`, type: "text" })],
    ["POST kanal oluştur (mod, kategori içinde)", () => call("mod", "POST", `/servers/${SRV}/channels`, { name: `yeni-${createN++}`, type: "text", parentId: CAT1 })],
    ["POST kanal oluştur (mod, özel)", () => call("mod", "POST", `/servers/${SRV}/channels`, { name: `ozel-${createN++}`, type: "text", parentId: CAT1, private: true })],
    ["POST rol oluştur (sahip)", () => call("owner", "POST", `/servers/${SRV}/roles`, { name: `Rol ${createN++}` })],
    ["GET /api/dm/previews", () => call("member", "GET", "/api/dm/previews")],
    ["GET DM geçmişi 40 (üye)", () => call("member", "GET", `/api/dm/${U(10)}/messages?limit=100`)],
  ];

  if (process.env.CASES) {
    const want = process.env.CASES.split(",");
    for (let i = cases.length - 1; i >= 0; i -= 1) if (!want.some((w) => cases[i][0].includes(w))) cases.splice(i, 1);
  }
  // Warm-up: per-user caches (session, birth date, access bans) behave as in a warm process.
  for (const [, fn] of cases) await fn();
  const out = [];
  for (const [name, fn] of cases) {
    const walls = [];
    const callsN = [];
    let status = 0;
    let waves = 0;
    for (let i = 0; i < RUNS; i += 1) {
      // keep the channel cap from being hit
      if (fake._tables.server_channels.rows.length > 300) fake._tables.server_channels.rows.splice(channels.length);
      trace = [];
      const t0 = Date.now();
      const r = await fn();
      const wall = Date.now() - t0;
      status = r.status;
      const blocking = trace.filter((c) => c.t1 <= t0 + wall + 1);
      walls.push(wall);
      callsN.push(blocking.length);
      if (MODE === "fixed") waves = Math.round(wall / FIXED_MS);
      if (process.env.DETAIL && i === 0 && name.includes(process.env.DETAIL)) {
        const groups = [];
        for (const c of [...blocking].sort((a, b) => a.t0 - b.t0)) {
          const g = groups[groups.length - 1];
          if (g && c.t0 - g.t0 <= 3) g.tables.push(c.table);
          else groups.push({ t0: c.t0, tables: [c.table] });
        }
        console.error(`\n# ${name}: ${groups.length} waves`);
        groups.forEach((g, k) => console.error(`  ${String(k + 1).padStart(2)}. +${g.t0 - t0}ms  ${g.tables.join(" | ")}`));
      }
      trace = null;
      await sleep(5); // let fire-and-forget work settle outside the window
    }
    out.push({
      name,
      status,
      calls: Math.round(callsN.reduce((a, b) => a + b, 0) / callsN.length),
      ...(MODE === "fixed" ? { waves } : { p50: pct(walls, 0.5), p90: pct(walls, 0.9), p95: pct(walls, 0.95), p99: pct(walls, 0.99) }),
    });
  }
  console.log(JSON.stringify({ mode: MODE, fixedMs: FIXED_MS, runs: RUNS, members: MEMBERS, results: out }, null, 2));
  io.close();
  server.close();
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
