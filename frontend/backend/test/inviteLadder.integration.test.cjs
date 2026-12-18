"use strict";

/**
 * Davet merdiveni (invite growth draft A, docs/design/invite-growth/) over real HTTP with the
 * fake Supabase: GET /api/invites/me carries what the ladder page draws from the server only
 * (the active rules' steps with their items and the "new step" flag, the friend's gift items,
 * when the inviter's own DesCoin starts, the same-device review rule, the Dost badge step only
 * while its automatic rule is on) and ?summary=1 is the light ladder-only payload of the desk
 * nav row. Own rows only: no token = 401, another inviter's friends never show up.
 *   node backend/test/inviteLadder.integration.test.cjs
 */

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "test-secret-do-not-use-in-prod";
process.env.JWT_EXPIRES_IN = "7d";
process.env.SUPABASE_URL = "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = "placeholder-key";

const http = require("http");
const { createFakeSupabase } = require("./fakeSupabase.cjs");

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const KAAN = id(10);
const AYSE = id(11);
const ZEYNEP = id(12);
const MERT = id(13);
const OTHER = id(20);
const STRANGER = id(21);
const now = Date.now();
const ago = (hours) => new Date(now - hours * 3600000).toISOString();
const user = (uid, username, extra = {}) => ({
  id: uid,
  username,
  display_name: username,
  is_admin: false,
  active_sessions: [{ id: `s-${username}` }],
  language: "tr",
  created_at: ago(24 * 100),
  descoin_balance: 0,
  ...extra,
});
const ref = (n, inviter, invitee, status, extra = {}) => ({
  id: id(500 + n),
  inviter_id: inviter,
  invitee_id: invitee,
  status,
  inviter_amount: 100,
  invitee_amount: 50,
  signup_at: ago(extra.hours || 50),
  created_at: ago(extra.hours || 50),
  ...extra,
});

const COS = require("../catalog/referral/cosmetics");
const V1 = {
  milestones: [
    { at: 3, amount: 250, kind: "badge", itemIds: [...COS.MILESTONE_ITEMS[3]] },
    { at: 10, amount: 750, kind: "frame", itemIds: [...COS.MILESTONE_ITEMS[10]] },
    { at: 25, amount: 2000, kind: "banner", itemIds: [...COS.MILESTONE_ITEMS[25]] },
  ],
};
// Version 2 = version 1 + the 5 = 400 DesCoin step (no item), nothing else changed.
const V2 = { milestones: [V1.milestones[0], { at: 5, amount: 400, kind: "frame", itemIds: [] }, V1.milestones[1], V1.milestones[2]] };

const fake = createFakeSupabase(
  {
    // Kaan's account is 3 days old: his own DesCoin starts on day 7.
    users: [
      user(KAAN, "kaan", { created_at: ago(72) }),
      user(AYSE, "ayse"),
      user(ZEYNEP, "zeynep"),
      user(MERT, "mert"),
      user(OTHER, "other"),
      user(STRANGER, "stranger"),
    ],
    referral_rewards: [
      ref(1, KAAN, AYSE, "paid", { paid_at: ago(20), first_message_at: ago(49) }),
      ref(2, KAAN, ZEYNEP, "paid", { paid_at: ago(10), first_message_at: ago(40) }),
      ref(3, KAAN, MERT, "pending", { hours: 2 }),
      ref(4, OTHER, STRANGER, "pending", { hours: 2 }),
    ],
    referral_milestones: [],
    referral_rules: [
      { version: 1, rules: V1, note: null, created_by: null, created_at: ago(24 * 40) },
      { version: 2, rules: V2, note: "5. basamak", created_by: null, created_at: ago(24) },
    ],
    referral_opens: [],
    referral_inviter_state: [],
    referral_notices: [],
    referral_actions: [],
    referral_alerts: [],
    auto_badge_rules: [{ badge_id: "dost", enabled: true }],
  },
  { uniqueKeys: { referral_rewards: ["invitee_id"], referral_rules: ["version"] } }
);
const supabasePath = require.resolve("../db/supabase");
require.cache[supabasePath] = { id: supabasePath, filename: supabasePath, loaded: true, exports: fake };

const express = require("express");
const { signToken } = require("../config/jwt");
const invitesRouter = require("../routes/invites");
const store = require("../lib/referrals/store");
const views = require("../lib/referrals/views");
const autoBadges = require("../lib/autoBadges");

function assert(cond, msg) {
  if (!cond) throw new Error("FAIL: " + msg);
}

async function call(base, path, token) {
  const res = await fetch(base + path, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  const raw = await res.text();
  let body = {};
  try {
    body = JSON.parse(raw);
  } catch {
    body = {};
  }
  return { status: res.status, body, raw };
}

async function run() {
  const app = express();
  app.use(express.json());
  app.set("io", { to: () => ({ emit() {} }) });
  app.use("/api/invites", invitesRouter);
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const kaan = signToken({ id: KAAN, username: "kaan", sid: "s-kaan" });
  try {
    // ---- 1. Signed in only.
    let r = await call(base, "/api/invites/me");
    assert(r.status === 401, `no token: ${r.status}`);
    r = await call(base, "/api/invites/me?summary=1");
    assert(r.status === 401, `summary without token: ${r.status}`);

    // ---- 2. The full payload: ladder fields from the active rules (version 2).
    r = await call(base, "/api/invites/me", kaan);
    assert(r.status === 200, `me: ${r.raw}`);
    const me = r.body;
    const ats = me.milestones.list.map((m) => m.at);
    assert(JSON.stringify(ats) === "[3,5,10,25]", `steps from the active rules: ${ats}`);
    assert(me.milestones.count === 2 && me.milestones.next === 3, `count / next ${JSON.stringify(me.milestones)}`);
    const five = me.milestones.list.find((m) => m.at === 5);
    assert(five.amount === 400 && five.isNew === true && five.items.length === 0, `5 = new 400 step ${JSON.stringify(five)}`);
    assert(me.milestones.list.filter((m) => m.isNew).length === 1, "only the added step is new");
    const three = me.milestones.list.find((m) => m.at === 3);
    assert(three.items.length === 1 && three.items[0].key === "badge" && three.items[0].category === "profile_badge", `3 = Bağlantı badge ${JSON.stringify(three.items)}`);
    assert(three.items[0].name && three.items[0].name.tr === "Bağlantı", "item names per locale");
    const tf = me.milestones.list.find((m) => m.at === 25);
    assert(tf.items.map((i) => i.key).join(",") === "banner,glow", `25 = Halka set ${JSON.stringify(tf.items)}`);
    assert(me.rules.inviterReward === 100 && me.rules.inviteeReward === 50, "rewards");
    assert(me.rules.monthlyCap === 20 && me.rules.minInviterAgeDays === 7, `cap / age ${JSON.stringify(me.rules)}`);
    assert(me.rules.returnAfterHours === 24 && me.rules.returnWindowHours === 72 && me.rules.requireFirstMessage === true, "unlock rule");
    assert(me.rules.sameDeviceReview === true, "same device is held by default");
    assert(Array.isArray(me.inviteeItems) && me.inviteeItems[0] && me.inviteeItems[0].key === "invited", `friend's badge ${JSON.stringify(me.inviteeItems)}`);
    assert(me.inviterAge.minDays === 7 && me.inviterAge.ok === false, `young inviter ${JSON.stringify(me.inviterAge)}`);
    const from = new Date(me.inviterAge.from).getTime();
    assert(Math.abs(from - (now + 4 * 86400000)) < 120000, `own DesCoin starts on day 7: ${me.inviterAge.from}`);
    assert(JSON.stringify(me.badgeSteps) === JSON.stringify([{ id: "dost", at: 10 }]), `Dost step while its rule is on ${JSON.stringify(me.badgeSteps)}`);
    // Own rows only.
    const names = me.friends.map((f) => f.user.username).sort();
    assert(names.join(",") === "ayse,mert,zeynep", `own invitees only: ${names}`);
    const mert = me.friends.find((f) => f.user.username === "mert");
    assert(mert.status === "waiting_message" && mert.countdownMs > 0 && mert.countdownMs <= 70 * 3600000, `Mert waits for a first message, counts to expiry ${JSON.stringify(mert)}`);

    // ---- 3. Summary: the ladder only.
    r = await call(base, "/api/invites/me?summary=1", kaan);
    assert(r.status === 200 && r.body.summary === true, `summary ${r.raw}`);
    assert(!("qrSvg" in r.body) && !("friends" in r.body) && !("funnel" in r.body), "summary has no QR, friends or funnel");
    assert(r.body.milestones.count === 2 && r.body.milestones.list.length === 4, "summary ladder");
    assert(r.body.milestones.list.find((m) => m.at === 5).isNew === true, "summary keeps the new flag");
    assert(r.body.rules.inviterReward === 100 && r.body.badgeSteps.length === 1, "summary rewards + badge steps");

    // ---- 4. Dost rule switched off: no badge step.
    fake._tables.auto_badge_rules.rows[0].enabled = false;
    await autoBadges.loadSwitches({ fresh: true });
    r = await call(base, "/api/invites/me?summary=1", kaan);
    assert(Array.isArray(r.body.badgeSteps) && r.body.badgeSteps.length === 0, `Dost off ${JSON.stringify(r.body.badgeSteps)}`);

    // ---- 5. A step older than the "new" window is not new; an old account earns at once.
    const nsTest = await views.newStepsOf({ version: 99, rules: V2, createdAt: ago(24 * 40) });
    assert(nsTest.size === 0, "a step added 40 days ago is not new");
    const age = views.inviterAgeView({ created_at: ago(24 * 30) }, { minInviterAgeDays: 7 });
    assert(age.ok === true, "30-day account earns");
    assert(views.inviterAgeView({ created_at: ago(1) }, { minInviterAgeDays: 0 }).ok === true, "no age rule");
    store.__resetRulesCache();

    console.log("invite ladder integration ok");
  } finally {
    server.close();
  }
}

run().then(
  () => process.exit(0),
  (err) => {
    console.error(err);
    process.exit(1);
  }
);
