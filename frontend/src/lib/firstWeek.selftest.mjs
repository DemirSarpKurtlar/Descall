// "İlk gün planı" client helpers. Run: node src/lib/firstWeek.selftest.mjs
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import * as m from "./firstWeek.js";

const require = createRequire(import.meta.url);
const server = require("../../backend/lib/onboarding/firstWeek.js");

// Same slug rules as the server.
for (const s of ["deniz-k7m2", "a.b_c-k7m2x", "k7m2", "Deniz-K7M2", "deniz-k7m", "deniz-k7m!", "x".repeat(41), "", "de niz-k7m2", "-k7m2", "a-b-c-k7m2"]) {
  assert.deepEqual(m.parseTeamSlug(s), server.parseSlug(s), `slug ${s}`);
}
assert.deepEqual(m.parseTeamSlug("deniz-k7m2"), { handle: "deniz", code: "k7m2" });
assert.equal(m.teamSlugFromPath("/d/deniz-k7m2"), "deniz-k7m2");
assert.equal(m.teamSlugFromPath("/d/Deniz-K7M2/"), "deniz-k7m2");
assert.equal(m.teamSlugFromPath("/d/deniz-k7m!"), "");
assert.equal(m.teamSlugFromPath("/r/deniz"), "");
assert.equal(m.teamSlugFromPath("/d/deniz-k7m2/x"), "");
assert.equal(m.displayLink("https://descall.com/d/deniz-k7m2"), "descall.com/d/deniz-k7m2");

// Team code kept for the sign-up, 2 h.
const mem = new Map();
const storage = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
assert.equal(m.rememberTeamCode(storage, { slug: "deniz-k7m2" }, 1000), true);
assert.deepEqual(m.peekTeamCode(storage, 1000 + 60_000), { code: "k7m2", slug: "deniz-k7m2" });
assert.equal(m.peekTeamCode(storage, 1000 + m.TEAM_CODE_TTL_MS + 1), null);
assert.equal(mem.size, 0, "an expired code is removed");
assert.equal(m.rememberTeamCode(storage, { slug: "no!" }), false);
m.rememberTeamCode(storage, { slug: "deniz-k7m2" }, 5);
m.clearTeamCode(storage);
assert.equal(m.peekTeamCode(storage, 6), null);

// Rows per platform.
const items = [
  { id: "friend", reward: 50, done: true, paid: true, paidAmount: 50 },
  { id: "first_message", reward: 10, done: true, paid: true, paidAmount: 10 },
  { id: "team", reward: 50, done: false },
  { id: "voice", reward: 30, done: false },
  { id: "reach", reward: 20, done: false },
];
assert.deepEqual(m.visibleSteps(items, "desktop-web").map((i) => i.id), ["friend", "first_message", "team", "voice", "reach"]);
assert.deepEqual(m.visibleSteps(items, "phone").map((i) => i.id), ["friend", "first_message", "team", "voice"]);
assert.deepEqual(m.visibleSteps(items, "desktop-app").map((i) => i.id), ["friend", "first_message", "team", "voice"]);
const reachDone = items.map((i) => (i.id === "reach" ? { ...i, done: true } : i));
assert.deepEqual(m.visibleSteps(reachDone, "phone").map((i) => i.id).at(-1), "reach", "a done download row stays");
assert.equal(m.planPlatform({ isMobile: true, desktopApp: true }), "phone");
assert.equal(m.planPlatform({ desktopApp: true }), "desktop-app");
assert.equal(m.planPlatform({}), "desktop-web");
assert.equal(m.nowStep(m.visibleSteps(items)).id, "team");
assert.equal(m.nowStep(items.map((i) => ({ ...i, done: true }))), null);
assert.deepEqual(m.planCounts(m.visibleSteps(items)), { done: 2, total: 5, percent: 40 });
assert.deepEqual(m.planCounts(m.visibleSteps(items, "phone")), { done: 2, total: 4, percent: 50 });
const [a, c] = m.ringDash(2, 5).split(" ").map(Number);
assert.ok(Math.abs(a - 77.9115) < 0.01 && Math.abs(c - 194.7787) < 0.01, "same ring as the draft");
assert.equal(m.ringDash(0, 0).split(" ")[0], "0");

assert.equal(m.hourLabel(21), "21:00");
assert.equal(m.hourLabel("x"), "");
assert.deepEqual(m.PLAN_HOURS, server.PLAN_HOURS);
assert.equal(m.TEAM_MAX, server.TEAM_MAX);
assert.equal(m.whatsappShareUrl("Gel", "https://descall.com/d/deniz-k7m2"), "https://wa.me/?text=Gel%20https%3A%2F%2Fdescall.com%2Fd%2Fdeniz-k7m2");

const seats = m.teamSeats([{ id: "1" }, { id: "2" }]);
assert.deepEqual(seats.map((s) => s.kind), ["person", "person", "slot", "later"]);
assert.equal(m.teamSeats([1, 2, 3, 4, 5].map((id) => ({ id }))).length, 4);

assert.deepEqual(m.tanidikMeta({ viaPair: true, mutualServers: 2 }), { key: "fw.fof.friendOfMutual", vars: { n: 2 } });
assert.deepEqual(m.tanidikMeta({ viaPair: true, mutualServers: 2 }, { compact: true }), { key: "fw.fof.mutual", vars: { n: 2 } });
assert.deepEqual(m.tanidikMeta({ viaPair: true }), { key: "fw.fof.friendOf" });
assert.deepEqual(m.tanidikMeta({ viaPair: false, server: "Kampüs Ağı" }), { key: "fw.fof.withServer", vars: { server: "Kampüs Ağı" } });
assert.deepEqual(m.tanidikMeta({ viaPair: false, server: "Kampüs Ağı" }, { compact: true }), { key: "fw.fof.serverShort", vars: { server: "Kampüs Ağı" } });

assert.equal(m.rowReward(items[0]), 50);
assert.equal(m.rowReward({ id: "friend", reward: 50, done: true, paid: false }), 50);
assert.equal(m.rowReward({ id: "team", reward: 50, done: true, paid: true, paidAmount: 20 }), 20);
console.log("firstWeek selftest ok");
