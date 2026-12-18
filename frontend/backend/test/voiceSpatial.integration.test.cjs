"use strict";

/**
 * 3D Ses saved layout (routes/voiceSpatial.js, lib/voiceSpatial/model.js) over real HTTP with
 * the in-memory Supabase stand-in:
 *   - no token: 401
 *   - GET with nothing saved: default layout, updatedAt null
 *   - PUT valid: stored sanitized (clamped, rounded, unknown keys dropped) for req.user.id only
 *   - PUT invalid: 400 invalid_layout, nothing stored
 *   - writes rate limited (60 / 10 min per account)
 *   - table missing (migration not applied): GET { ready: false }, PUT 503 not_ready
 *   - server.js mounts the router at /api/voice-spatial
 *   node frontend/backend/test/voiceSpatial.integration.test.cjs
 */

process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";
process.env.NODE_ENV = process.env.NODE_ENV || "test";

const fs = require("fs");
const path = require("path");
const http = require("http");
const assert = require("node:assert/strict");
const { createFakeSupabase } = require("./fakeSupabase.cjs");

// opts is read on every query, so missingTables can be switched on later in the test.
const fakeOpts = { missingTables: [] };
const fake = createFakeSupabase(
  {
    users: [
      { id: "u-a", username: "ayse", active_sessions: [{ id: "s-a" }] },
      { id: "u-b", username: "berk", active_sessions: [{ id: "s-b" }] },
    ],
  },
  fakeOpts,
);
const supabasePath = require.resolve("../db/supabase");
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: fake };

const express = require("express");
const { signToken } = require("../config/jwt");
const { resetLimits } = require("../lib/rateLimit");

const rows = () => fake._tables.voice_spatial_layouts?.rows || [];

(async () => {
  // The mount in server.js (the file is not loaded: it starts the whole app).
  const serverSrc = fs.readFileSync(path.join(__dirname, "..", "server.js"), "utf8");
  assert.ok(
    serverSrc.includes('app.use("/api/voice-spatial", require("./routes/voiceSpatial"));'),
    "server.js mounts /api/voice-spatial",
  );

  const app = express();
  app.use(express.json());
  app.use("/api/voice-spatial", require("../routes/voiceSpatial"));
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}/api/voice-spatial`;
  const auth = (id, sid) => ({
    Authorization: `Bearer ${signToken({ id, username: id, sid })}`,
    "Content-Type": "application/json",
  });
  const A = auth("u-a", "s-a");
  const B = auth("u-b", "s-b");
  const get = (headers) => fetch(base, { headers });
  const put = (headers, body) => fetch(base, { method: "PUT", headers, body: typeof body === "string" ? body : JSON.stringify(body) });

  try {
    // 1) Signed out.
    let res = await fetch(base);
    assert.equal(res.status, 401);
    res = await fetch(base, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ layout: {} }) });
    assert.equal(res.status, 401);
    res = await fetch(base, { headers: { Authorization: "Bearer not-a-token" } });
    assert.equal(res.status, 401);

    // 2) Nothing saved yet: the default layout.
    res = await get(A);
    assert.equal(res.status, 200);
    assert.equal(res.headers.get("cache-control"), "no-store");
    assert.deepEqual(await res.json(), {
      ready: true,
      layout: { v: 1, enabled: false, view: "3d", preset: "circle", yaw: 0, cam: 0, positions: {} },
      updatedAt: null,
    });

    // 3) Valid save: clamped, rounded, unknown keys dropped, body user_id ignored.
    res = await put(A, {
      user_id: "u-b",
      layout: {
        v: 1,
        enabled: true,
        view: "2d",
        preset: "arc",
        yaw: 400,
        cam: -12.3456,
        evil: "x",
        user_id: "u-b",
        positions: {
          "u-b": { az: 45, h: 1, d: 2, extra: true },
          "u-c": { az: -500, h: 10, d: 0 },
          "bad id!": { az: 0, h: 0, d: 1 },
        },
      },
    });
    let body = await res.json();
    assert.equal(res.status, 200, JSON.stringify(body));
    const expected = {
      v: 1,
      enabled: true,
      view: "2d",
      preset: "arc",
      yaw: 180,
      cam: -12.35,
      positions: { "u-b": { az: 45, h: 1, d: 2 }, "u-c": { az: -180, h: 2.5, d: 0.5 } },
    };
    assert.equal(body.ready, true);
    assert.deepEqual(body.layout, expected);
    assert.ok(typeof body.updatedAt === "string" && !Number.isNaN(Date.parse(body.updatedAt)), "updatedAt set");
    assert.equal(rows().length, 1, "one row");
    assert.equal(rows()[0].user_id, "u-a", "stored for the caller, not the body's user_id");
    assert.deepEqual(rows()[0].layout, expected, "stored sanitized");

    res = await get(A);
    body = await res.json();
    assert.deepEqual(body.layout, expected, "read back");
    assert.equal(typeof body.updatedAt, "string");

    // The other account still has the default; its own save makes a second row.
    res = await get(B);
    assert.deepEqual((await res.json()).layout.positions, {}, "B untouched");
    res = await put(B, { layout: { enabled: true } });
    assert.equal(res.status, 200);
    assert.equal(rows().length, 2);

    // A second save by A replaces A's row (upsert on user_id).
    res = await put(A, { layout: { preset: "row" } });
    body = await res.json();
    assert.equal(res.status, 200);
    assert.equal(body.layout.preset, "row");
    assert.deepEqual(body.layout.positions, {});
    assert.equal(rows().length, 2, "still one row per account");
    assert.equal(rows().find((r) => r.user_id === "u-a").layout.preset, "row");

    // A stored row that no longer passes the rules reads as the default.
    rows().find((r) => r.user_id === "u-b").layout = [1, 2, 3];
    res = await get(B);
    assert.deepEqual((await res.json()).layout, { v: 1, enabled: false, view: "3d", preset: "circle", yaw: 0, cam: 0, positions: {} });

    // 4) Invalid saves: 400, nothing changed.
    const before = JSON.stringify(rows());
    for (const bad of [{}, { layout: null }, { layout: "x" }, { layout: [] }, { layout: { v: 2 } }, { layout: { positions: [] } }]) {
      res = await put(A, bad);
      body = await res.json();
      assert.equal(res.status, 400, `400 for ${JSON.stringify(bad)}`);
      assert.equal(body.error, "invalid_layout");
    }
    const big = {};
    for (let i = 0; i < 600; i += 1) big[`user-${String(i).padStart(4, "0")}-${"z".repeat(50)}`] = { az: 0, h: 0, d: 1 };
    res = await put(A, { layout: { positions: big } });
    body = await res.json();
    assert.equal(res.status, 400);
    assert.equal(body.error, "invalid_layout");
    assert.equal(body.reason, "too_large");
    res = await put(A, "{not json");
    assert.equal(res.status, 400, "malformed JSON");
    assert.equal(JSON.stringify(rows()), before, "invalid saves stored nothing");

    // 5) Rate limit: 60 writes / 10 min per account (the saves above count).
    resetLimits();
    for (let i = 0; i < 60; i += 1) {
      res = await put(A, { layout: { yaw: i } });
      assert.equal(res.status, 200, `write ${i + 1}`);
    }
    res = await put(A, { layout: { yaw: 1 } });
    assert.equal(res.status, 429, "61st write limited");
    assert.ok(res.headers.get("retry-after"));
    res = await put(B, { layout: { yaw: 1 } });
    assert.equal(res.status, 200, "limit is per account");
    res = await get(A);
    assert.equal(res.status, 200, "reads are not limited");
    resetLimits();

    // 6) Migration not applied.
    fakeOpts.missingTables = ["voice_spatial_layouts"];
    res = await get(A);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { ready: false });
    res = await put(A, { layout: { enabled: true } });
    body = await res.json();
    assert.equal(res.status, 503);
    assert.equal(body.error, "not_ready");
    // Validation still answers first.
    res = await put(A, { layout: "x" });
    assert.equal(res.status, 400);
    fakeOpts.missingTables = [];

    // Postgres' own code (42P01) reads the same way.
    const realFrom = fake.from.bind(fake);
    fake.from = (name) => {
      if (name !== "voice_spatial_layouts") return realFrom(name);
      const err = { code: "42P01", message: 'relation "public.voice_spatial_layouts" does not exist' };
      const chain = {
        select: () => chain,
        eq: () => chain,
        upsert: () => chain,
        maybeSingle: async () => ({ data: null, error: err }),
        single: async () => ({ data: null, error: err }),
      };
      return chain;
    };
    res = await get(A);
    assert.deepEqual(await res.json(), { ready: false });
    res = await put(A, { layout: {} });
    assert.equal(res.status, 503);

    // Any other database error is a plain 500 with no details.
    fake.from = (name) => {
      if (name !== "voice_spatial_layouts") return realFrom(name);
      const err = { code: "XX000", message: "secret internal detail" };
      const chain = {
        select: () => chain,
        eq: () => chain,
        upsert: () => chain,
        maybeSingle: async () => ({ data: null, error: err }),
        single: async () => ({ data: null, error: err }),
      };
      return chain;
    };
    const quiet = console.error;
    console.error = () => {};
    try {
      res = await get(A);
      body = await res.json();
      assert.equal(res.status, 500);
      assert.ok(!JSON.stringify(body).includes("secret"), "no DB message leaked");
      res = await put(A, { layout: {} });
      assert.equal(res.status, 500);
    } finally {
      console.error = quiet;
      fake.from = realFrom;
    }
  } finally {
    server.close();
  }
  console.log("voiceSpatial integration test OK");
  process.exit(0);
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
