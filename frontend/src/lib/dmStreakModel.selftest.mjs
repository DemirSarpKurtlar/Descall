// DM serisi client model (lib/dmStreakModel.js) + the chat helpers (components/streaks/streakUi.js,
// pokeState.js): tiers, progress, the live risk at 20:00 Istanbul, a chain that broke after
// endsAt, the "100 güne 3 gün" sticker window, Turkish milestone datives and the poke cooldown.
import assert from "node:assert/strict";
import {
  MILESTONES, MILESTONE_REWARDS, TIERS, tierFor, nextMilestone, prevMilestone, progressToNext,
  liveView, rowBadge, closeToMilestone, istHour, istYmd, hoursMinutes, msUntil, isPokeMessage, POKE_GAP_MS,
} from "./dmStreakModel.js";
import {
  trMilestoneDative, chipSegments, milestoneWindow, last30Days, firstWritesToday, lastOwnPokeAt,
  pokeCooldownLeft, mmss, dayFraction, istDayStart, nameVars, todayDismissKey, todayLabelLayout, todayMarkLayout, trackLabelWidth,
} from "../components/streaks/streakUi.js";
import { sendPoke, notePokeRefused, clearPoke, confirmPoke, isPokePending, pendingPokePeer, lastPokeAt, _resetPokeState } from "../components/streaks/pokeState.js";

const H = 3600000;
// 2026-12-04 in Istanbul (UTC+3): local hh:mm -> epoch ms.
const ist = (hh, mm = 0, day = 4) => Date.UTC(2026, 11, day, hh - 3, mm);

// ---- tiers -------------------------------------------------------------------------------
assert.equal(MILESTONES.length, 15, "15 milestones");
assert.equal(TIERS.length, 16, "ember + one tier per milestone");
assert.equal(tierFor(0), 0);
assert.equal(tierFor(2), 0, "days 1-2 = ember");
assert.equal(tierFor(3), 1);
assert.equal(tierFor(13), 2);
assert.equal(tierFor(14), 3);
assert.equal(tierFor(100), 6);
assert.equal(TIERS[tierFor(100)].key, "blue");
assert.equal(tierFor(5000), 15, "capped at legend");
for (const [i, m] of MILESTONES.entries()) assert.equal(TIERS[i + 1].d, m, `tier ${i + 1} starts at ${m}`);
assert.equal(MILESTONE_REWARDS[100], 150);

// ---- progress ------------------------------------------------------------------------------
assert.equal(nextMilestone(12), 14);
assert.equal(prevMilestone(12), 7);
assert.equal(progressToNext(7), 0);
assert.ok(Math.abs(progressToNext(12) - 5 / 7) < 1e-9, "12 of 7..14");
assert.equal(progressToNext(1000), 1, "full after the last milestone");
assert.equal(nextMilestone(1000), null);
assert.deepEqual(chipSegments({ count: 12, doneToday: false }), { total: 7, lit: 5, pending: true });
assert.equal(chipSegments({ count: 12, doneToday: true }).pending, false);
const win = milestoneWindow(12);
assert.equal(win.length, 6);
assert.deepEqual(win.filter((s) => s.state === "next").map((s) => s.m), [14], "one next milestone");
assert.ok(win.some((s) => s.m === 7 && s.state === "done"));

// ---- liveView: risk from 20:00 Istanbul --------------------------------------------------------
const endsAt = new Date(ist(24)).toISOString(); // midnight at the end of 4 Dec
const base = { peerId: "p", count: 12, best: 12, tier: 2, status: "alive", doneToday: false, meToday: true, peerToday: false, nextMilestone: 14, toNext: 2, endsAt };
assert.equal(istHour(ist(19, 59)), 19);
assert.equal(istHour(ist(20, 0)), 20);
assert.equal(liveView(base, ist(19, 59)).status, "alive", "19:59 is not risk yet");
const r = liveView(base, ist(20, 0));
assert.equal(r.status, "risk", "20:00 Istanbul = risk");
assert.equal(r.atRisk, true);
assert.equal(liveView({ ...base, doneToday: true }, ist(22)).status, "alive", "a done day is never at risk");
assert.equal(liveView({ ...base, status: "risk", atRisk: true }, ist(9, 0, 5)).status, "broken", "the next morning it broke");
assert.deepEqual(hoursMinutes(msUntil(endsAt, ist(21, 40))), { h: 2, m: 20 }, "2 h 20 min left at 21:40");
assert.equal(rowBadge(base, ist(21)).risk, true);

// ---- broken after endsAt, restorable for 48 h ------------------------------------------------
const b = liveView(base, ist(0, 30, 5));
assert.equal(b.status, "broken");
assert.equal(b.count, 0);
assert.equal(b.restore.count, 12, "restore keeps the old count");
assert.equal(Date.parse(b.restore.until), ist(24) + 48 * H, "48 hours after the end");
assert.equal(liveView(base, ist(24) + 49 * H), null, "after 48 h nothing is left");
assert.equal(liveView({ ...base, count: 0 }, ist(1, 0, 5)), null, "a zero chain that ended shows nothing");
assert.equal(rowBadge(base, ist(1, 0, 5)).broken, true);
assert.equal(liveView(null), null);

// ---- closeToMilestone (sticker in the last 3 days) ---------------------------------------------
assert.deepEqual(closeToMilestone({ status: "alive", count: 97, nextMilestone: 100 }), { left: 3, milestone: 100, reward: 150 });
assert.equal(closeToMilestone({ status: "alive", count: 96, nextMilestone: 100 }), null, "4 days left is not close");
assert.equal(closeToMilestone({ status: "alive", count: 100, nextMilestone: 100 }), null);
assert.equal(closeToMilestone({ status: "broken", count: 99, nextMilestone: 100 }), null);
assert.equal(closeToMilestone({ status: "risk", count: 13, nextMilestone: 14 }).left, 1);

// ---- Turkish milestone dative ("14'e", "100 güne") ------------------------------------------------
const dat = { 3: "3'e", 7: "7'ye", 14: "14'e", 30: "30'a", 50: "50'ye", 100: "100'e", 200: "200'e", 600: "600'e", 1000: "1000'e", 40: "40'a", 60: "60'a", 90: "90'a", 20: "20'ye", 6: "6'ya", 9: "9'a" };
for (const [n, want] of Object.entries(dat)) assert.equal(trMilestoneDative(Number(n)), want, `dative of ${n}`);
const tr = nameVars("Elif", "tr");
assert.deepEqual([tr.nameAcc, tr.nameDat, tr.nameGen], ["Elif'i", "Elif'e", "Elif'in"]);
assert.equal(nameVars("Elif", "en").nameAcc, "Elif", "other languages get the plain name");

// ---- today: Istanbul day, first writes, last 30 days ---------------------------------------------
assert.equal(istDayStart(ist(15)), ist(0));
assert.ok(Math.abs(dayFraction(ist(20)) - 20 / 24) < 1e-9);
const msgs = [
  { id: 1, from: { id: "me" }, timestamp: new Date(ist(23, 50, 3)).toISOString(), text: "yesterday" },
  { id: 2, from: { id: "p" }, timestamp: new Date(ist(9, 12)).toISOString(), text: "sabah" },
  { id: 3, from: { id: "me" }, timestamp: new Date(ist(10, 5)).toISOString(), text: "x", failed: true },
  { id: 4, from: { id: "me" }, timestamp: new Date(ist(11, 30)).toISOString(), mediaType: "poke" },
  { id: 5, from: { id: "p" }, timestamp: new Date(ist(12)).toISOString(), text: "later" },
];
const f = firstWritesToday(msgs, "me", "p", ist(21));
assert.equal(f.peer, ist(9, 12), "peer's first message today");
assert.equal(f.me, ist(11, 30), "a failed row does not count, a poke does");
assert.equal(lastOwnPokeAt(msgs, "me"), ist(11, 30));
assert.equal(isPokeMessage(msgs[3]), true);
assert.equal(isPokeMessage({ media_type: "poke" }), true);
assert.equal(isPokeMessage(msgs[1]), false);
const cells = last30Days({ ...base, lastDay: "2026-12-03", startedOn: "2026-11-22" }, ist(21));
assert.equal(cells.length, 30);
assert.equal(cells[cells.length - 1].s, "today", "today is open");
assert.equal(cells.filter((c) => c.s === "done").length, 12, "12 done days before today");
assert.equal(last30Days({ ...base, doneToday: true, lastDay: "2026-12-04" }, ist(21)).at(-1).s, "todayDone");
assert.ok(todayDismissKey("p", ist(10)) === todayDismissKey("p", ist(23, 59)), "one key per Istanbul day");
assert.notEqual(todayDismissKey("p", ist(23, 59)), todayDismissKey("p", ist(0, 1, 5)), "a new day shows the card again");

// ---- today card ruler: no label ever overlaps another, all inside the track ------------------------
{
  const overlaps = (ls) => ls.some((a, i) => ls.some((b, j) => i < j && a.x < b.x + trackLabelWidth(b.text) && b.x < a.x + trackLabelWidth(a.text)));
  const inside = (ls, W) => ls.every((l) => l.x >= 0 && l.x + Math.min(W, trackLabelWidth(l.text)) <= W);
  const plain = todayLabelLayout([], 520);
  assert.deepEqual(plain.map((l) => l.text), ["00:00", "20:00", "24:00"], "empty day: the three fixed marks");
  assert.equal(plain.find((l) => l.k === "risk").cls, "is-risk");
  const early = todayLabelLayout([{ k: "peer", pos: 78 / 1440, label: "Maximiliane · 01:18" }], 520);
  assert.ok(!early.some((l) => l.text === "00:00"), "a write at 01:18 hides 00:00 instead of covering it");
  assert.ok(early.some((l) => l.text === "Maximiliane · 01:18"));
  const close = todayLabelLayout([{ k: "me", pos: 0.5, label: "Sen · 12:00" }, { k: "peer", pos: 0.505, label: "Elif · 12:07" }], 520);
  assert.ok(close.some((l) => l.k === "both" && l.text === "Sen · 12:00 / Elif · 12:07" && l.cls === "is-both"), "two writes minutes apart merge");
  const late = todayLabelLayout([{ k: "peer", pos: 21.5 / 24, label: "Elif · 21:30" }], 520);
  assert.ok(!late.some((l) => l.text === "20:00"), "a write after 20:00 takes the 20:00 slot");
  for (const W of [180, 260, 360, 520, 900]) {
    for (const ps of [[0.01], [0.3, 0.32], [0.05, 0.95], [0.8, 0.84], [0.99]]) {
      const ls = todayLabelLayout(ps.map((p, i) => ({ k: i ? "peer" : "me", pos: p, label: i ? "Konstantinopolis · 21:59" : "Sen · 09:00" })), W);
      assert.ok(!overlaps(ls), `no overlap at ${W}px ${ps}`);
      assert.ok(inside(ls, W), `inside the track at ${W}px ${ps}`);
    }
  }
}

// ---- day rollover: a view loaded last night after both wrote is open again today -------------
assert.equal(istYmd(ist(23, 59)), "2026-12-04");
assert.equal(istYmd(ist(0, 1, 5)), "2026-12-05", "Istanbul midnight, not UTC");
{
  const doneLastNight = { peerId: "p", count: 12, tier: 2, status: "alive", doneToday: true, meToday: true, peerToday: true, lastDay: "2026-12-04", nextMilestone: 14, endsAt: new Date(Date.UTC(2026, 11, 5, 21)).toISOString() };
  const same = liveView(doneLastNight, ist(23, 30));
  assert.equal(same.doneToday, true, "same day: still done");
  const morning = liveView(doneLastNight, ist(9, 0, 5));
  assert.deepEqual([morning.status, morning.doneToday, morning.meToday, morning.peerToday, morning.count], ["alive", false, false, false, 12], "next morning: today open, chain alive");
  const evening = liveView(doneLastNight, ist(20, 30, 5));
  assert.deepEqual([evening.status, evening.atRisk], ["risk", true], "next evening: hourglass from 20:00");
  assert.equal(rowBadge(doneLastNight, ist(20, 30, 5)).risk, true, "list capsule turns orange too");
  assert.equal(liveView(doneLastNight, ist(0, 1, 6)).status, "broken", "a whole day without writing still breaks it");
}

// ---- poke cooldown ------------------------------------------------------------------------------
assert.equal(POKE_GAP_MS, 5 * 60000);
assert.equal(pokeCooldownLeft(0, ist(12)), 0);
assert.equal(pokeCooldownLeft(ist(12), ist(12, 2)), 3 * 60000);
assert.equal(pokeCooldownLeft(ist(12), ist(12, 6)), 0);
assert.equal(mmss(3 * 60000 + 4000), "3:04");
assert.equal(mmss(0), "0:00");
_resetPokeState();
const sent = [];
const sock = { emit: (ev, p) => sent.push([ev, p]) };
const first = sendPoke(sock, "p", { now: ist(12) });
assert.equal(first.ok, true);
assert.equal(sent[0][0], "dm:send");
assert.equal(sent[0][1].poke, true, "poke flag");
assert.equal(sent[0][1].toUserId, "p");
assert.ok(!("text" in sent[0][1]), "no text on a poke");
assert.equal(lastPokeAt("p"), 0, "no cooldown before the server answers");
assert.equal(isPokePending("p", ist(12)), true);
assert.equal(pendingPokePeer(first.tempId), "p");
assert.equal(sendPoke(sock, "p", { now: ist(12) }).reason, "pending", "no second send while the first waits");
confirmPoke("p", ist(12));
assert.equal(isPokePending("p", ist(12)), false);
const again = sendPoke(sock, "p", { now: ist(12, 1) });
assert.deepEqual([again.ok, again.reason, again.leftMs], [false, "cooldown", 4 * 60000], "one poke per 5 minutes");
assert.equal(sent.length, 1, "the second poke is not sent");
assert.equal(sendPoke(sock, "q", { now: ist(12, 1), seenAt: ist(12) }).reason, "cooldown", "a poke seen in the loaded messages counts");
assert.equal(sendPoke(null, "z", { now: ist(12) }).reason, "offline");
// A refused poke (not friends, banned, timed out) starts no cooldown and can be sent again.
assert.equal(sendPoke(sock, "r", { now: ist(12) }).ok, true);
clearPoke("r");
assert.equal(lastPokeAt("r"), 0, "a refusal never starts the 5 minute cooldown");
assert.equal(sendPoke(sock, "r", { now: ist(12) }).ok, true, "the button is free again");
clearPoke("r");
notePokeRefused("p", 90000, ist(13));
assert.equal(pokeCooldownLeft(lastPokeAt("p"), ist(13)), 90000, "server retryAfterMs drives the cooldown");
_resetPokeState();

// Day bar dots: two writes minutes apart never overlap (20 px dots, 4 px gap).
{
  const W = 360;
  const near = todayMarkLayout([{ k: "me", pos: 0.5 }, { k: "peer", pos: 0.502 }], W);
  assert.deepEqual(near.map((m) => m.k), ["me", "peer"], "input order kept");
  assert.ok(Math.abs(near[1].pos - near[0].pos) * W >= 24 - 1e-9, "spread to the minimum distance");
  assert.ok(Math.abs((near[0].pos + near[1].pos) / 2 - 0.501) < 1e-9, "around their midpoint");
  const far = todayMarkLayout([{ k: "me", pos: 0.2 }, { k: "peer", pos: 0.8 }], W);
  assert.deepEqual(far.map((m) => m.pos), [0.2, 0.8], "far apart: untouched");
  const edge = todayMarkLayout([{ k: "peer", pos: 0 }, { k: "me", pos: 0.001 }], W);
  assert.ok(Math.min(edge[0].pos, edge[1].pos) * W >= 10 - 1e-9, "kept inside the track");
  assert.ok(Math.abs(edge[1].pos - edge[0].pos) * W >= 24 - 1e-9);
  assert.equal(todayMarkLayout([{ k: "me", pos: 0.3 }], W)[0].pos, 0.3);
}

console.log("dmStreakModel.selftest ok");
