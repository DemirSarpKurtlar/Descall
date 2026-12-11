"use strict";

/**
 * DB load (11 Dec 2026): the scheduled-message loop sleeps while nothing is due.
 * After an idle pass it wakes at the next pending send_at, at most 60 s later; a create or an
 * edit on this node wakes it earlier; a pass that sent something checks again at once.
 *   node frontend/backend/test/scheduledIdle.unit.test.cjs
 */

process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";

const assert = require("node:assert/strict");
const { createFakeSupabase } = require("./fakeSupabase.cjs");

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const A = id(1), B = id(2);
const fake = createFakeSupabase({
  users: [{ id: A, username: "alice", active_sessions: [{ id: "s-a" }] }, { id: B, username: "bora", active_sessions: [{ id: "s-b" }] }],
  scheduled_messages: [],
});
const supabasePath = require.resolve("../db/supabase");
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: fake };

const { createScheduledMessages } = require("../lib/scheduledMessages");

let clock = Date.parse("2026-12-11T12:00:00.000Z");
const iso = (ms) => new Date(clock + ms).toISOString();
const svc = createScheduledMessages({ getDb: () => fake, now: () => clock, actions: { reply: async () => ({ messageId: "m" }) }, canSend: async () => true, log: { warn() {} } });

(async () => {
  assert.equal(svc.__nextCheckAt(), 0, "checks at once after boot");

  // Nothing pending: sleep the idle maximum (60 s).
  await svc.__planNextCheck(0);
  assert.equal(svc.__nextCheckAt(), clock + 60e3);

  // A create on this node wakes the loop for its send time.
  const a = await svc.create(A, { convType: "dm", convId: B, content: "selam", sendAt: iso(40e3) });
  assert.equal(svc.__nextCheckAt(), clock + 40e3, "woken for the new row");

  // An idle pass with a row due in 40 s sleeps until that row, not the full minute.
  await svc.__planNextCheck(0);
  assert.equal(svc.__nextCheckAt(), clock + 40e3);

  // A row far away: the loop still re-checks within a minute (rows created on other nodes).
  await svc.update(A, a.id, { sendAt: iso(3600e3) });
  await svc.__planNextCheck(0);
  assert.equal(svc.__nextCheckAt(), clock + 60e3);

  // A pass that sent something checks again on the next tick.
  await svc.__planNextCheck(1);
  assert.equal(svc.__nextCheckAt(), 0);

  // tick() itself is unchanged: it always looks.
  clock += 3601e3;
  assert.equal(await svc.tick(null), 1);

  console.log("scheduledIdle.unit.test: ok");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
