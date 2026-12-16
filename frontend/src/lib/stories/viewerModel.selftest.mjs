// node src/lib/stories/viewerModel.selftest.mjs
import assert from "node:assert/strict";
import {
  REACTIONS, REACTION_KEYS, reactionOf, TEXT_BGS, textBg, textFont, CAPTION_COLORS, captionColor, inkOn, normalizeCaption,
  durationOf, fmtClock, ageOf, buildSequence, startIndex, step, jumpPerson, upcoming, tapZone, gestureOf,
  viewerRows, faceRow, kindKey, normalizeTextPos, isDefaultTextPos, barFills, nearby,
} from "./viewerModel.js";

// reactions = draft K.REACTS + ThumbsUp, lower-case Phosphor names
assert.deepEqual(REACTION_KEYS, ["heart", "fire", "handsclapping", "smileywink", "sparkle", "thumbsup"]);
assert.equal(reactionOf("Heart").icon, "Heart");
assert.equal(reactionOf("nope"), null);
assert.equal(REACTIONS.length, 6);

// text backgrounds follow drafts.js COLORS order, unknown -> first
assert.equal(TEXT_BGS.length, 6);
assert.deepEqual(TEXT_BGS.map((b) => b.key), ["aurora", "sunset", "mint", "night", "amber", "violet"]);
assert.equal(textBg("zzz").key, "aurora");
assert.equal(textBg(3).key, "night");
assert.match(textBg("sunset").css, /#ff5c8a/);
assert.equal(textFont("mono"), "mono");
assert.equal(textFont("x"), "bold");
assert.equal(captionColor("#30D158").key, "green");
assert.equal(captionColor("pink").hex, "#ff5c8a");
assert.equal(captionColor("#123456").key, "white");
assert.equal(captionColor("#fff").key, "white");

// caption ink
assert.equal(inkOn("#ffffff"), "#141826");
assert.equal(inkOn("#141826"), "#ffffff");
assert.equal(inkOn("#ffb443"), "#141826");
assert.deepEqual(CAPTION_COLORS.map((c) => c.key), ["white", "ink", "blue", "pink", "amber", "green"]);
assert.equal(inkOn("ink"), "#ffffff");

// caption normalisation
assert.equal(normalizeCaption({ text: "   " }), null);
const cap = normalizeCaption({ text: "x".repeat(200), x: 2, y: -1, scale: 9, rotation: 270, style: "odd", color: "#ABCDEF" });
assert.equal(cap.text.length, 120);
assert.equal(cap.x, 1); assert.equal(cap.y, 0); assert.equal(cap.scale, 3);
assert.equal(cap.rotation, -90);
assert.equal(cap.style, "label");
assert.equal(cap.color, "white");
assert.equal(normalizeCaption({ text: "a", color: "#30D158", style: "plain" }).color, "green");
assert.equal(normalizeCaption({ text: "a", style: "accent" }).style, "accent");

// timing
assert.equal(durationOf({ kind: "photo" }), 5000);
assert.equal(durationOf({ kind: "streak" }), 6000);
assert.equal(durationOf({ kind: "video", durationMs: 15000 }), 15000);
assert.equal(durationOf({ kind: "video", durationMs: 15000 }, { videoMs: 7000 }), 7000);
assert.equal(durationOf({ kind: "video" }, { videoMs: 120000 }), 60000);
assert.equal(fmtClock(7400), "0:07");
assert.equal(fmtClock(65000), "1:05");

// age
const now = Date.parse("2026-12-15T12:00:00Z");
assert.deepEqual(ageOf("2026-12-15T11:59:40Z", now), { unit: "now", n: 0 });
assert.deepEqual(ageOf("2026-12-15T11:48:00Z", now), { unit: "m", n: 12 });
assert.deepEqual(ageOf("2026-12-15T09:00:00Z", now), { unit: "h", n: 3 });
assert.deepEqual(ageOf("bad", now), { unit: "now", n: 0 });

// sequence
const st = (id, seen = false, exp = "2026-12-16T00:00:00Z") => ({ id, seen, expiresAt: exp, kind: "photo" });
const feed = {
  me: { user: { id: "me" }, stories: [st("m1"), st("m2", false, "2026-12-14T00:00:00Z")] },
  people: [
    { user: { id: "a" }, stories: [st("a1", true), st("a2")] },
    { user: { id: "b" }, stories: [st("b1")] },
    { user: { id: "c" }, stories: [] },
    { user: { id: "me" }, stories: [st("x")] },
  ],
};
const own = buildSequence(feed, "me", "me", { now });
assert.equal(own.groups.length, 1);
assert.equal(own.groups[0].own, true);
assert.deepEqual(own.groups[0].stories.map((s) => s.id), ["m1"], "expired own stories dropped");
const fr = buildSequence(feed, "me", "b", { now });
assert.deepEqual(fr.groups.map((g) => g.user.id), ["a", "b"], "empty people and me left out");
assert.equal(fr.g, 1);
assert.equal(buildSequence(feed, "me", "zz", { now }), null);
const ext = buildSequence(feed, "me", "zz", { now, extra: { user: { id: "zz" }, stories: [st("z1")] } });
assert.equal(ext.groups[0].stories[0].id, "z1");
assert.equal(buildSequence({ people: [] }, "me", "", { now }), null);

assert.equal(startIndex(fr.groups[0].stories), 1, "first unseen");
assert.equal(startIndex(fr.groups[0].stories, "a1"), 0);
assert.equal(startIndex([st("q", true), st("r", true)]), 0);

const groups = fr.groups;
assert.deepEqual(step(groups, { g: 0, s: 0 }, 1), { g: 0, s: 1 });
assert.deepEqual(step(groups, { g: 0, s: 1 }, 1), { g: 1, s: 0 });
assert.deepEqual(step(groups, { g: 1, s: 0 }, 1), { end: true });
assert.deepEqual(step(groups, { g: 1, s: 0 }, -1), { g: 0, s: 0 }, "back into a person starts at their first");
assert.deepEqual(step(groups, { g: 0, s: 0 }, -1), { restart: true });
assert.deepEqual(jumpPerson(groups, { g: 0, s: 0 }, 1), { g: 1, s: 0 });
assert.deepEqual(jumpPerson(groups, { g: 1, s: 0 }, 1), { end: true });
assert.deepEqual(jumpPerson(groups, { g: 0, s: 1 }, -1), { restart: true });
assert.equal(upcoming(groups, { g: 0, s: 1 }).id, "b1");
assert.equal(upcoming(groups, { g: 1, s: 0 }), null);

// tap zones and gestures
assert.equal(tapZone(50, 400), "prev");
assert.equal(tapZone(200, 400), "next");
assert.equal(tapZone(5, 0), "next");
assert.equal(gestureOf({ ms: 100 }), "tap");
assert.equal(gestureOf({ ms: 400 }), "hold");
assert.equal(gestureOf({ dy: 140, touch: true }), "close");
assert.equal(gestureOf({ dy: -140, touch: true }), "sheet");
assert.equal(gestureOf({ dx: -120, touch: true }), "person-next");
assert.equal(gestureOf({ dx: 120, touch: true }), "person-prev");
assert.equal(gestureOf({ dx: 30 }), "none");
assert.equal(gestureOf({ dy: 140 }), "none", "mouse drags never close");

// viewers
const vr = [
  { user: { id: "1" }, viewedAt: "2026-12-15T10:00:00Z", reaction: "heart" },
  { user: { id: "2" }, viewedAt: "2026-12-15T11:00:00Z", replied: true },
  { user: { id: "3" }, viewedAt: "2026-12-15T09:00:00Z", reaction: "bogus" },
  { user: null },
];
assert.deepEqual(viewerRows(vr).map((r) => r.user.id), ["2", "1", "3"]);
assert.deepEqual(viewerRows(vr, "reactions").map((r) => r.user.id), ["1"]);
assert.deepEqual(viewerRows(vr, "replies").map((r) => r.user.id), ["2"]);
assert.deepEqual(faceRow(vr, 2).map((u) => u.id), ["2", "1"]);

assert.equal(kindKey({ kind: "now", body: { type: "game" } }), "game");
assert.equal(kindKey({ kind: "now", body: {} }), "music");
assert.equal(kindKey({ kind: "weird" }), "photo");

// Text story position: none (stories made before it) = the centre; clamped like the caption.
assert.deepEqual(normalizeTextPos(undefined), { x: 0.5, y: 0.5, scale: 1, rotation: 0 });
assert.deepEqual(normalizeTextPos({ x: 0.2, y: 0.9, scale: 2, rotation: 45 }), { x: 0.2, y: 0.9, scale: 2, rotation: 45 });
assert.deepEqual(normalizeTextPos({ x: -1, y: "2", scale: 0.1, rotation: 270 }), { x: 0, y: 1, scale: 0.5, rotation: -90 });
assert.deepEqual(normalizeTextPos({ x: "abc", y: null }), { x: 0.5, y: 0.5, scale: 1, rotation: 0 });
assert.equal(isDefaultTextPos(null), true);
assert.equal(isDefaultTextPos({ x: 0.5, y: 0.5 }), true);
assert.equal(isDefaultTextPos({ x: 0.51 }), false);

// Progress bars: before = full, the one on screen and after = empty (a step back empties the
// bar that was half full, a skip fills the one left behind).
assert.deepEqual(barFills(3, 0), [0, 0, 0]);
assert.deepEqual(barFills(3, 1), [1, 0, 0]);
assert.deepEqual(barFills(3, 2), [1, 1, 0]);
assert.deepEqual(barFills(0, 0), []);

// Stories to load ahead: on screen, next, previous, next / previous person.
{
  const G = [
    { stories: [{ id: "a1" }, { id: "a2" }] },
    { stories: [{ id: "b1", seen: true }, { id: "b2" }] },
    { stories: [{ id: "c1" }] },
  ];
  assert.deepEqual(nearby(G, { g: 1, s: 0 }).map((x) => x.id), ["b1", "b2", "a1", "c1"]);
  assert.deepEqual(nearby(G, { g: 0, s: 0 }).map((x) => x.id), ["a1", "a2", "b2"]);
  assert.deepEqual(nearby(G, { g: 2, s: 0 }).map((x) => x.id), ["c1", "b1", "b2"]);
}

console.log("viewerModel selftest ok");
