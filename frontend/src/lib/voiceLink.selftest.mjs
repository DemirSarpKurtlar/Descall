// node src/lib/voiceLink.selftest.mjs
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import {
  DEFAULT_EXPIRY,
  DEFAULT_USES,
  EXPIRY_OPTIONS,
  USES_OPTIONS,
  METER_BARS,
  createNewcomerStore,
  cycleOption,
  displayVoiceLink,
  errorKindOf,
  errorRow,
  expiryLabel,
  joinedToast,
  landingPlan,
  meterLit,
  openForLabel,
  parseVoiceLinkFromLocation,
  usesLabel,
  voiceLinkPath,
  voicePlan,
} from "./voiceLink.js";
import { savePendingLanding, peekPendingLanding, takePendingLanding, pendingSignupInvite } from "./serverInviteRoute.js";

const require = createRequire(import.meta.url);
const server = require("../../backend/lib/voiceLink/model.js");

// Same choices as the server (the server refuses anything else).
assert.deepEqual([...EXPIRY_OPTIONS], [...server.EXPIRY_OPTIONS]);
assert.deepEqual([...USES_OPTIONS], [...server.USES_OPTIONS]);
assert.equal(DEFAULT_EXPIRY, server.DEFAULT_EXPIRY);
assert.equal(DEFAULT_USES, 0);

// Paths.
assert.equal(voiceLinkPath("k7Q2mX"), "/v/k7Q2mX");
assert.equal(voiceLinkPath("../x"), null);
assert.equal(parseVoiceLinkFromLocation({ pathname: "/v/k7Q2mX" }), "k7Q2mX");
assert.equal(parseVoiceLinkFromLocation({ pathname: "/v/k7Q2mX/" }), "k7Q2mX");
assert.equal(parseVoiceLinkFromLocation({ pathname: "/v/a b" }), null);
assert.equal(parseVoiceLinkFromLocation({ pathname: "/v" }), null);
assert.equal(parseVoiceLinkFromLocation({ pathname: "/vv/abcd" }), null);
assert.equal(displayVoiceLink("https://descall.com/v/k7Q2mX"), "descall.com/v/k7Q2mX");

// Labels.
assert.deepEqual(expiryLabel(7 * 86400), { key: "vlk.expiryDays", vars: { n: 7 } });
assert.deepEqual(expiryLabel(1800), { key: "vlk.expiryMinutes", vars: { n: 30 } });
assert.deepEqual(expiryLabel(6 * 3600), { key: "vlk.expiryHours", vars: { n: 6 } });
assert.equal(expiryLabel(0).key, "vlk.expiryNever");
assert.equal(usesLabel(0).key, "vlk.usesUnlimited");
assert.deepEqual(usesLabel(10), { key: "vlk.usesN", vars: { n: 10 } });
assert.equal(cycleOption(EXPIRY_OPTIONS, 0, 1), EXPIRY_OPTIONS[0]);
assert.equal(cycleOption(EXPIRY_OPTIONS, EXPIRY_OPTIONS[0], -1), 0);

// "1 sa 12 dk'dır açık".
const now = 10_000_000_000;
assert.deepEqual(openForLabel(now - 72 * 60_000, now), { key: "vlk.openHM", vars: { h: 1, m: 12 } });
assert.deepEqual(openForLabel(now - 5 * 60_000, now), { key: "vlk.openM", vars: { m: 5 } });
assert.deepEqual(openForLabel(now - 120 * 60_000, now), { key: "vlk.openH", vars: { h: 2 } });
assert.equal(openForLabel(now - 10_000, now).key, "vlk.openJustNow");
assert.equal(openForLabel(null, now), null);
assert.equal(openForLabel(now + 3_600_000, now), null);

// Meter.
assert.equal(meterLit(0), 0);
assert.equal(meterLit(1), METER_BARS);
assert.ok(meterLit(0.05) > 0 && meterLit(0.05) < METER_BARS);

// Landing: a signed-in member never sees the card.
assert.equal(landingPlan({ server: { isMember: true } }, { signedIn: true }).kind, "direct");
assert.equal(landingPlan({ server: { isMember: false } }, { signedIn: true }).kind, "card");
assert.equal(landingPlan({ server: { isMember: false } }, { signedIn: false }).kind, "card");
assert.equal(landingPlan({ server: { banned: true } }, { signedIn: true }).kind, "banned");
assert.equal(landingPlan(null, { signedIn: true }).kind, "card");

// Voice plan after the join.
const ch = { id: "c1", name: "sohbet" };
assert.equal(voicePlan({ access: "ok", channel: ch }).kind, "enter");
assert.deepEqual(voicePlan({ access: "ok", channel: ch }, { activeChannelId: "c2", activeChannelName: "oyun odası" }), {
  kind: "switch",
  other: "oyun odası",
});
assert.equal(voicePlan({ access: "ok", channel: ch }, { activeChannelId: "c1" }).kind, "here");
assert.deepEqual(voicePlan({ access: "full", channel: ch }), { kind: "refused", reason: "full" });
assert.deepEqual(voicePlan({ access: "no_access", channel: null }), { kind: "refused", reason: "no_access" });
assert.deepEqual(voicePlan({ access: "ok", channel: null }), { kind: "refused", reason: "no_access" });

// Error rows (as drawn: amber lock, blue users, red clock).
assert.deepEqual(errorRow("no_access"), { tone: "amber", icon: "lock", title: "vlk.errNoAccess", sub: "vlk.errNoAccessSub" });
assert.equal(errorRow("full").tone, "blue");
assert.equal(errorRow("full").icon, "users");
assert.equal(errorRow("expired").tone, "red");
assert.equal(errorRow("expired").icon, "clock");
assert.equal(errorRow("ok"), null);
assert.equal(errorKindOf({ code: "INVITE_EXPIRED", status: 410 }), "expired");
assert.equal(errorKindOf({ status: 404 }), "invalid");
assert.equal(errorKindOf({ code: "BANNED", status: 403 }), "banned");
assert.equal(errorKindOf({ status: 429 }), "rate");
assert.equal(errorKindOf({ status: 403, code: "JOINS_PAUSED" }), "other");
assert.equal(errorKindOf(new Error("offline")), "network");

// Room toast: only for the room the user is in, never about themselves.
const ev = { serverId: "s", channelId: "c1", user: { id: "u9", name: "Selin" }, inviterName: "Demir" };
assert.deepEqual(joinedToast(ev, { activeChannelId: "c1", meId: "u1" }), { name: "Selin", inviter: "Demir" });
assert.equal(joinedToast(ev, { activeChannelId: "c2", meId: "u1" }), null);
assert.equal(joinedToast(ev, { activeChannelId: "c1", meId: "u9" }), null);
assert.equal(joinedToast(ev, { activeChannelId: null }), null);

// YENİ badge memory expires.
let clock = 0;
const st = createNewcomerStore({ now: () => clock, ttl: 1000 });
let ticks = 0;
st.subscribe(() => ticks++);
st.mark("u9");
assert.equal(st.has("u9"), true);
assert.equal(ticks, 1);
clock = 2000;
assert.equal(st.has("u9"), false);

// The code survives sign-in (pending slot "voice", 2 h) and credits the sign-up as a server invite.
const mem = new Map();
const storage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v), removeItem: (k) => mem.delete(k) };
assert.equal(savePendingLanding("voice", "k7Q2mX", { storage, now: 1000 }), true);
assert.equal(peekPendingLanding("voice", { storage, now: 2000 }), "k7Q2mX");
assert.deepEqual(pendingSignupInvite({ storage, now: 2000 }), { kind: "server", code: "k7Q2mX" });
assert.equal(peekPendingLanding("voice", { storage, now: 1000 + 3 * 3600 * 1000 }), null);
assert.equal(takePendingLanding("voice", { storage, now: 2000 }), "k7Q2mX");
assert.equal(peekPendingLanding("voice", { storage, now: 2000 }), null);
assert.equal(savePendingLanding("voice", "../../x", { storage }), false);

console.log("voiceLink selftest OK");
