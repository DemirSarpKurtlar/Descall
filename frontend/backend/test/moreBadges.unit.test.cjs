"use strict";

/**
 * The 30 more automatic badges (18 Dec 2026) in the engine (lib/autoBadges/index.js) with a stub
 * database: the voice-beat hook gives Gece Vardiyası / Gece Kuşu (only 03:33) / Sabah Kuşu, the
 * in-app secret gives Gizli Geçit only for the known codes, and the vault progress lists only the
 * switched-on counter rules (never the hidden ones) and reads as {} before the migration.
 */

process.env.NODE_ENV = "test";
const assert = require("node:assert/strict");
const auto = require("../lib/autoBadges");

const ist = (local) => Date.parse(`${local}:00+03:00`);
const USER = "aaaaaaaa-0000-4000-8000-000000000002";

function stub({ enabled = [], progress = null, progressError = null } = {}) {
  const calls = { grants: [], progress: 0 };
  const db = {
    from(table) {
      assert.equal(table, "auto_badge_rules");
      return {
        select: async () => ({ data: enabled.map((id) => ({ badge_id: id, enabled: true })), error: null }),
      };
    },
    async rpc(name, args) {
      if (name === "special_badge_auto_grant") {
        calls.grants.push(args.p_badge_id);
        return { data: { ok: true, granted: 1, results: args.p_items.map((it) => ({ u: it.u, granted: true, serial: 1, rowId: "r" })) }, error: null };
      }
      if (name === "auto_badge_progress") {
        calls.progress += 1;
        return progressError ? { data: null, error: progressError } : { data: progress, error: null };
      }
      throw new Error(`unexpected rpc ${name}`);
    },
  };
  return { db, calls };
}

function setup(opts) {
  const s = stub(opts);
  auto._reset();
  auto._setDeps({
    db: () => s.db,
    badges: () => ({ invalidateCatalog() {} }),
    notify: () => ({ deliverPending: async () => {} }),
    breakerOpen: () => false,
    isLeader: () => true,
    now: () => ist("2026-12-18T12:00"),
    log: { warn() {} },
  });
  return s.calls;
}

(async () => {
  // ---- voice beats ----------------------------------------------------------------------------
  let calls = setup({ enabled: ["gece", "gecekusu", "sabahkusu"] });
  await auto.noteVoiceBeat(USER, { now: ist("2026-12-18T03:33") + 20_000 });
  assert.deepEqual(calls.grants.sort(), ["gece", "gecekusu"], "03:33 = Gece Vardiyası + Gece Kuşu");
  calls = setup({ enabled: ["gece", "gecekusu", "sabahkusu"] });
  await auto.noteVoiceBeat(USER, { now: ist("2026-12-18T03:34") });
  assert.deepEqual(calls.grants, ["gece"], "03:34 = only Gece Vardiyası");
  calls = setup({ enabled: ["gece", "gecekusu", "sabahkusu"] });
  await auto.noteVoiceBeat(USER, { now: ist("2026-12-18T06:45") });
  assert.deepEqual(calls.grants, ["sabahkusu"], "06:45 = Sabah Kuşu");
  calls = setup({ enabled: ["gece", "gecekusu", "sabahkusu"] });
  await auto.noteVoiceBeat(USER, { now: ist("2026-12-18T12:00") });
  assert.deepEqual(calls.grants, [], "noon = nothing");
  calls = setup({ enabled: ["gece"] });
  await auto.noteVoiceBeat(USER, { now: ist("2026-12-18T03:33") });
  assert.deepEqual(calls.grants, ["gece"], "Gece Kuşu off = not given");

  // ---- the secret ---------------------------------------------------------------------------------
  calls = setup({ enabled: ["gizligecit"] });
  await auto.noteSecret(USER, "nope");
  assert.deepEqual(calls.grants, [], "unknown code");
  await auto.noteSecret(USER, "konami");
  assert.deepEqual(calls.grants, ["gizligecit"], "Konami code");
  await auto.noteSecret(USER, "logo7");
  assert.deepEqual(calls.grants, ["gizligecit"], "tried once per process");
  calls = setup({ enabled: [] });
  await auto.noteSecret(USER, "logo7");
  assert.deepEqual(calls.grants, [], "switch off");

  // ---- vault progress -------------------------------------------------------------------------------
  calls = setup({ enabled: ["kalesahibi", "mikrofonisindi", "gecekusu", "kalkan", "gece"], progress: { own_server_members: 18, voice_seconds: 7300, messages: 50 } });
  let p = await auto.progressFor(USER);
  assert.deepEqual(p, { kalesahibi: { have: 18, need: 25 }, mikrofonisindi: { have: 2, need: 10 } }, "only switched-on counters, no hidden / yes-no / old rules");
  p = await auto.progressFor(USER);
  assert.equal(calls.progress, 1, "cached");
  calls = setup({ enabled: [], progress: { messages: 5 } });
  assert.deepEqual(await auto.progressFor(USER), {}, "nothing on");
  assert.equal(calls.progress, 0, "no query when nothing is on");
  calls = setup({ enabled: ["cenedusuk"], progressError: { code: "PGRST202", message: "function does not exist" } });
  assert.deepEqual(await auto.progressFor(USER), {}, "before the migration");
  assert.deepEqual(await auto.progressFor(null), {}, "no person");

  console.log("moreBadges.unit.test.cjs: ok");
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
