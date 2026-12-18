// Stories stickers polish (18 Dec 2026): voice invite rules. Run: node src/lib/stories/voiceInvite.selftest.mjs
import assert from "node:assert/strict";
import { LIVE_MS, nextStartIso, voiceStart, voicePhase, voiceView, voiceEnterPlan } from "./voiceInvite.js";
import { buildMeta } from "./composerModel.js";
import { normalizeLayer } from "./layers.js";

process.env.TZ = process.env.TZ || "Europe/Istanbul";

// ---- nextStartIso: today, also 2 h back; else tomorrow (local time)
const at = (h, m) => {
  const d = new Date(2026, 11, 18, h, m, 0, 0);
  return d.getTime();
};
assert.equal(nextStartIso("21:00", at(20, 0)), new Date(at(21, 0)).toISOString());
assert.equal(nextStartIso("21:00", at(22, 30)), new Date(at(21, 0)).toISOString(), "1.5 h after = still today (live)");
assert.equal(nextStartIso("09:00", at(20, 0)), new Date(at(9, 0) + 24 * 3600e3).toISOString(), "past = tomorrow");
assert.equal(nextStartIso("25:00", at(20, 0)), null);

// ---- start / phase
const story = { createdAt: new Date(at(20, 0)).toISOString() };
const L = { kind: "voice", title: "Oyun gecesi", at: "21:00" };
assert.equal(voiceStart({ ...L, at: "" }, story), null, "no time");
assert.equal(voiceStart(L, story), at(21, 0), "older story: at on its day");
assert.equal(voiceStart({ ...L, startsAt: "2026-12-18T19:30:00.000Z" }, story), Date.parse("2026-12-18T19:30:00Z"), "startsAt wins");
assert.equal(voicePhase({ ...L, at: "" }, story, at(20, 0)), "open");
assert.equal(voicePhase(L, story, at(20, 30)), "upcoming");
assert.equal(voicePhase(L, story, at(21, 0)), "live");
assert.equal(voicePhase(L, story, at(21, 0) + LIVE_MS), "ended");

// ---- what the sticker shows: never stuck on "Katılıyorsun"
const F = { leave: true, remind: true };
const v = (o) => voiceView({ layer: L, story, features: F, ...o });
let x = v({ now: at(20, 0) });
assert.deepEqual([x.state, x.action, x.line], ["idle", "join", "time"]);
x = v({ now: at(20, 0), result: { mine: true, total: 3, remind: true } });
assert.deepEqual([x.state, x.action, x.line], ["joined", "leave", "remind"], "joined: Vazgeç + reminder line");
x = v({ now: at(20, 0), result: { mine: true, total: 1 }, features: { leave: true, remind: false } });
assert.deepEqual([x.action, x.line], ["leave", "time"], "no reminders table: plain time");
x = v({ now: at(20, 0), result: { mine: true, total: 1 }, features: null });
assert.equal(x.action, null, "an older backend has no Vazgeç (no DELETE route)");
x = v({ now: at(21, 10), result: { mine: true, total: 2 } });
assert.deepEqual([x.state, x.action, x.chip, x.line], ["live", "enter", "live", "count"], "live: Sese gir for the joined");
x = v({ now: at(21, 10), result: { total: 0 } });
assert.deepEqual([x.state, x.action, x.line], ["live", "enter", "host"], "live: Sese gir for someone who has not joined too");
x = v({ now: at(23, 30), result: { mine: true, total: 2 } });
assert.deepEqual([x.state, x.action, x.line], ["ended", null, "ended"], "over: no button, says so");
x = v({ now: at(20, 0), own: true, result: { total: 4 } });
assert.deepEqual([x.state, x.action, x.line, x.total], ["owner", "results", "count", 4]);
x = voiceView({ layer: { ...L, at: "" }, story, features: F, now: at(20, 0), result: { mine: true, total: 1 } });
assert.deepEqual([x.state, x.action, x.line], ["joined", "leave", "host"], "open invite: no time line");

// ---- Sese gir
const vs = { s1: { c9: { members: [{ id: "u-owner" }] } } };
const servers = [{ id: "s1", channels: [{ id: "c9", name: "Oyun", type: "voice" }] }];
assert.deepEqual(voiceEnterPlan("u-owner", { voiceStatesByServer: vs, servers }), { kind: "channel", serverId: "s1", channel: { id: "c9", name: "Oyun", type: "voice" } });
assert.deepEqual(voiceEnterPlan("u-owner", {}), { kind: "call", userId: "u-owner" });
assert.deepEqual(voiceEnterPlan("u-owner", { callMode: "active", callPeerId: "u-owner" }), { kind: "here" });
assert.deepEqual(voiceEnterPlan("u-owner", { callMode: "active", callPeerId: "u-x" }), { kind: "busy" }, "never drops another call");
assert.deepEqual(voiceEnterPlan("u-owner", { inGroupCall: true, voiceStatesByServer: vs, servers }), { kind: "busy" });
assert.deepEqual(voiceEnterPlan("u-owner", { activeChannelId: "c9", voiceStatesByServer: vs, servers }), { kind: "here" });
assert.deepEqual(voiceEnterPlan("u-owner", { activeChannelId: "c1" }), { kind: "busy" });

// ---- composer + normalise keep the start
const meta = buildMeta({ mode: "text", text: "x", layers: [{ id: "v1", type: "sticker", kind: "voice", title: "Oyun", at: "21:00" }, { id: "v2", type: "sticker", kind: "voice", title: "Şimdi", at: "" }] }, { clock: at(20, 0) }).meta;
assert.equal(meta.body.layers[0].startsAt, new Date(at(21, 0)).toISOString());
assert.equal(meta.body.layers[1].startsAt, undefined);
assert.equal(normalizeLayer({ type: "sticker", kind: "voice", at: "", startsAt: "2026-12-18T19:00:00Z" }).startsAt, undefined, "no time, no start");
assert.equal(normalizeLayer({ type: "sticker", kind: "badge", badgeId: "no001", tier: "tekil", serial: 42 }).serial, 42);
assert.equal(normalizeLayer({ type: "sticker", kind: "badge", badgeId: "no001", tier: "x" }).tier, undefined);

console.log("voiceInvite selftest ok");
