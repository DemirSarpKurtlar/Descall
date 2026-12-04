"use strict";
// node backend/lib/descoinMessageReward.selftest.cjs
process.env.SUPABASE_URL = process.env.SUPABASE_URL || "https://placeholder.supabase.co";
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || "placeholder-key";
process.env.JWT_SECRET = process.env.JWT_SECRET || "selftest-secret";
const assert = require("assert");
const guard = require("./descoinMessageGuard");
const descoin = require("./descoin");

// Guard: repeat, pace, short.
guard._reset();
const t0 = 1_000_000;
assert.deepStrictEqual(guard.messageEarnVerdict("u", "selam nasılsın", t0), { ok: true, reason: null });
assert.strictEqual(guard.messageEarnVerdict("u", "selam nasılsın", t0 + 20_000).reason, "repeat", "same text in 60 s");
assert.strictEqual(guard.messageEarnVerdict("u", "başka bir şey", t0 + 5_000).reason, "pace", "inside 15 s");
assert.strictEqual(guard.messageEarnVerdict("u", "yine başka", t0 + 15_000).ok, true, "15 s later pays");
assert.strictEqual(guard.messageEarnVerdict("u", "a", t0 + 40_000).reason, "short", "one letter");
assert.strictEqual(guard.messageEarnVerdict("u", "🔥🔥🔥", t0 + 41_000).reason, "short", "emoji only");
assert.strictEqual(guard.messageEarnVerdict("u", ":ds-sticker-wave:", t0 + 42_000).reason, "short", "sticker token only");
assert.strictEqual(guard.messageEarnVerdict("u", "ok", t0 + 60_000).ok, true, "two letters pay");
assert.strictEqual(guard.messageEarnVerdict("u", "   ", t0 + 90_000).reason, "empty");
assert.strictEqual(guard.messageEarnVerdict("v", "12", t0).ok, true, "digits count, per user pace");
assert.strictEqual(guard.wordChars("İyi ğünler"), 9, "Turkish letters count");
// A refused (short / pace) message does not move the pace clock.
guard._reset();
assert.ok(guard.messageEarnVerdict("w", "ilk mesaj", t0).ok);
assert.strictEqual(guard.messageEarnVerdict("w", "x", t0 + 16_000).reason, "short");
assert.ok(guard.messageEarnVerdict("w", "ikinci mesaj", t0 + 16_500).ok);

// Caps: message hour is the clock hour; reset times.
const at = Date.UTC(2026, 11, 4, 14, 37, 12);
assert.strictEqual(descoin.hourWindowStartIso(descoin.CAPS.message_activity, at), "2026-12-04T14:00:00.000Z");
assert.strictEqual(descoin.hourWindowStartIso(descoin.CAPS.voice_activity, at), "2026-12-04T13:37:12.000Z", "voice stays rolling");
assert.strictEqual(descoin.capResetAt(descoin.CAPS.message_activity, "hour", at), "2026-12-04T15:00:00.000Z");
assert.strictEqual(descoin.capResetAt(descoin.CAPS.message_activity, "day", at), "2026-12-05T00:00:00.000Z");
assert.strictEqual(descoin.capResetAt(descoin.CAPS.voice_activity, "hour", at), null);
assert.strictEqual(descoin.CAPS.message_activity.perHour, 30);
assert.strictEqual(descoin.CAPS.message_activity.perDay, 60);

// Reward helper: balance on credit, one cap notice per window.
(async () => {
  const reward = require("./descoinMessageReward");
  const realCredit = descoin.creditCapped;
  const calls = [];
  let next = { credited: 1, balance: 10, capped: null };
  descoin.creditCapped = async () => next;
  const emit = (ev, p) => calls.push([ev, p]);
  guard._reset();
  reward._resetNotices();
  let now = Date.now();
  await reward.rewardMessage({ userId: "r", text: "merhaba dünya", meta: { context: "dm" }, emit });
  assert.deepStrictEqual(calls[0], ["descoin:balance", { balance: 10, delta: 1, reason: "message_activity" }]);
  next = { credited: 0, capped: "hour", resetAt: "2026-12-04T15:00:00.000Z", limit: 30, used: 30, balance: 10 };
  guard._reset();
  await reward.rewardMessage({ userId: "r", text: "ikinci", emit });
  guard._reset();
  await reward.rewardMessage({ userId: "r", text: "üçüncü", emit });
  const caps = calls.filter((c) => c[0] === "descoin:cap");
  assert.strictEqual(caps.length, 1, "one notice per window");
  assert.deepStrictEqual(caps[0][1], { kind: "message", scope: "hour", limit: 30, resetAt: "2026-12-04T15:00:00.000Z" });
  next = { credited: 0, capped: "day", resetAt: "2026-12-05T00:00:00.000Z", limit: 60, balance: 10 };
  guard._reset();
  await reward.rewardMessage({ userId: "r", text: "dördüncü", emit });
  assert.strictEqual(calls.filter((c) => c[0] === "descoin:cap").length, 2, "a new scope notifies again");
  next = { credited: 0, capped: "frozen", balance: 10 };
  guard._reset();
  await reward.rewardMessage({ userId: "r2", text: "donmuş cüzdan", emit });
  assert.strictEqual(calls.filter((c) => c[0] === "descoin:cap").length, 2, "frozen wallet: no notice");
  const skipped = await reward.rewardMessage({ userId: "r2", text: "x", emit });
  assert.strictEqual(skipped.skipped, "short");
  descoin.creditCapped = realCredit;
  void now;
  console.log("descoinMessageReward selftest ok");
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
