/**
 * In-app stories pure rules (lib/stories/model.js).
 * Run: node frontend/src/lib/stories/model.selftest.mjs
 */
import assert from "node:assert/strict";
import {
  CLOSE_RING_STOPS,
  RING_STATES,
  isCloseStory,
  personRingState,
  ringIsNew,
  RING_STOPS,
  STRIP_SIZE,
  addOwnStory,
  applyMute,
  applySeen,
  isLive,
  kindLabelKey,
  newPeopleCount,
  nextExpiry,
  nextPerson,
  normalizeSettings,
  orderPeople,
  prevPerson,
  pruneExpired,
  removeStory,
  ringGeometry,
  ringIndex,
  ringOpensViewer,
  ringStateFor,
  startIndex,
  storyAge,
  storyAgeKey,
  storyDurationMs,
  storyReplyOf,
  STORY_REACTIONS,
  unseenCount,
} from "./model.js";

const NOW = Date.parse("2026-12-15T18:00:00Z");
const iso = (minAgo) => new Date(NOW - minAgo * 60000).toISOString();
const exp = (minAgo) => new Date(NOW - minAgo * 60000 + 24 * 3600000).toISOString();
const st = (id, minAgo, seen = false, extra = {}) => ({ id, kind: "photo", createdAt: iso(minAgo), expiresAt: exp(minAgo), seen, ...extra });
const person = (id, stories, extra = {}) => ({
  user: { id, username: id },
  stories,
  latestAt: stories.reduce((m, s) => (s.createdAt > m ? s.createdAt : m), ""),
  allSeen: stories.every((s) => s.seen),
  muted: false,
  ...extra,
});

let n = 0;
const test = (name, fn) => {
  fn();
  n += 1;
};

test("draft B ring colours and strip sizes", () => {
  assert.deepEqual([...RING_STOPS], ["#2FC1FF", "#587AF5", "#9B5CFF", "#FF4FA3"]);
  assert.equal(STRIP_SIZE.desk, 54);
  assert.equal(STRIP_SIZE.phone, 66);
});

test("ring geometry follows the draft (inset balloons, outside rings)", () => {
  const b66 = ringGeometry(66, { mode: "inset" });
  assert.equal(b66.w, 3.45);
  assert.equal(b66.gap, 2.75);
  assert.equal(b66.inner, 66 - 2 * (3.45 + 2.75));
  const b54 = ringGeometry(54, { mode: "inset" });
  assert.equal(b54.outer, 54);
  const r96 = ringGeometry(96, { mode: "inset" });
  assert.equal(r96.w, 4.5);
  const o32 = ringGeometry(32);
  assert.equal(o32.inner, 32);
  assert.equal(o32.out, 5.5);
  assert.equal(o32.outer, 43);
  assert.equal(ringGeometry(20).glow, false);
  assert.equal(ringGeometry(40).glow, true);
});

test("durations: photo / text 5 s, cards 6 s, video its length capped at 60 s", () => {
  assert.equal(storyDurationMs({ kind: "photo" }), 5000);
  assert.equal(storyDurationMs({ kind: "text" }), 5000);
  for (const k of ["streak", "badge", "now"]) assert.equal(storyDurationMs({ kind: k }), 6000);
  assert.equal(storyDurationMs({ kind: "video", durationMs: 12400 }), 12400);
  assert.equal(storyDurationMs({ kind: "video", durationMs: 95000 }), 60000);
  assert.equal(storyDurationMs({ kind: "video" }), 15000);
});

const feed = {
  ready: true,
  me: { stories: [] },
  people: [
    person("zeynep", [st("z1", 300, true)]),
    person("ayse", [st("a1", 180), st("a2", 20)]),
    person("can", [st("c1", 60)], { muted: true }),
    person("mert", [st("m1", 120, true), st("m2", 100)]),
  ],
};

test("ring states", () => {
  assert.equal(ringStateFor(feed, "ayse"), "unseen");
  assert.equal(ringStateFor(feed, "zeynep"), "seen");
  assert.equal(ringStateFor(feed, "can"), "seen", "muted = grey ring");
  assert.equal(ringStateFor(feed, "mert"), "unseen", "one unseen is enough");
  assert.equal(ringStateFor(feed, "kaan"), "none", "not a friend / no story");
  assert.equal(ringStateFor(feed, "me", { meId: "me" }), "own-none");
  assert.equal(ringStateFor({ ...feed, me: { stories: [st("x", 5)] } }, "me", { meId: "me" }), "own");
  assert.equal(ringStateFor(feed, "me", { meId: "me", uploading: true }), "uploading");
  assert.equal(ringStateFor({ ...feed, ready: false }, "ayse"), "none", "not ready = nothing");
  assert.equal(ringStateFor({ ...feed, ready: false }, "me", { meId: "me" }), "none", "not ready = no + either");
  assert.equal(ringStateFor(null, "ayse"), "none");
  const idx = ringIndex(feed, { meId: "me" });
  assert.equal(idx.get("ayse"), "unseen");
  assert.equal(idx.get("me"), "own-none");
  assert.equal(ringIndex({ ready: false }).size, 0);
  assert.ok(ringOpensViewer("unseen") && ringOpensViewer("seen") && ringOpensViewer("own"));
  assert.ok(!ringOpensViewer("own-none") && !ringOpensViewer("none") && !ringOpensViewer("uploading"));
});

test("order: unseen (newest first), seen, muted last", () => {
  const ids = orderPeople(feed.people).map((p) => p.user.id);
  assert.deepEqual(ids, ["ayse", "mert", "zeynep", "can"]);
  assert.equal(newPeopleCount(feed), 2, "muted people are not counted as new");
  assert.equal(unseenCount(feed.people[1]), 2);
});

test("next / previous person and start index", () => {
  const list = orderPeople(feed.people);
  assert.equal(nextPerson(list, "ayse").user.id, "mert");
  assert.equal(prevPerson(list, "mert").user.id, "ayse");
  assert.equal(prevPerson(list, "ayse"), null);
  assert.equal(nextPerson(list, "can"), null);
  assert.equal(startIndex(feed.people[3]), 1, "first unseen");
  assert.equal(startIndex(feed.people[0]), 0, "all seen = first");
});

test("seen is optimistic and keeps object identity elsewhere", () => {
  const next = applySeen(feed, "a1");
  assert.notEqual(next, feed);
  assert.equal(next.people[0], feed.people[0], "untouched people keep identity");
  assert.equal(ringStateFor(next, "ayse"), "unseen");
  const both = applySeen(next, "a2");
  assert.equal(ringStateFor(both, "ayse"), "seen");
  assert.equal(both.people[1].allSeen, true);
  assert.equal(applySeen(feed, "nope"), feed, "unknown id = same feed");
  assert.equal(applySeen(applySeen(feed, "z1"), "z1"), feed, "already seen = same feed");
});

test("mute / unmute", () => {
  const m = applyMute(feed, "ayse", true);
  assert.equal(ringStateFor(m, "ayse"), "seen");
  assert.equal(orderPeople(m.people).at(-1).user.id, "can");
  assert.ok(orderPeople(m.people).slice(-2).some((p) => p.user.id === "ayse"));
  assert.equal(ringStateFor(applyMute(m, "ayse", false), "ayse"), "unseen");
  assert.equal(applyMute(feed, "ayse", false), feed);
});

test("expiry prunes stories and people, next expiry is the earliest", () => {
  const f = { ready: true, me: { stories: [st("mine", 60 * 25)] }, people: [person("old", [st("o1", 60 * 24 + 1)]), person("ayse", [st("a1", 30)])] };
  assert.equal(isLive(f.people[0].stories[0], NOW), false);
  const p = pruneExpired(f, NOW);
  assert.deepEqual(p.people.map((x) => x.user.id), ["ayse"]);
  assert.equal(p.me.stories.length, 0);
  assert.equal(pruneExpired(p, NOW), p, "nothing to prune = same object");
  assert.equal(nextExpiry(p, NOW), Date.parse(exp(30)));
  assert.equal(nextExpiry({ ready: true, me: { stories: [] }, people: [] }, NOW), 0);
  assert.equal(isLive({ ...st("d", 1), deletedAt: iso(0) }, NOW), false);
});

test("remove / add own story", () => {
  const r = removeStory(feed, "a2");
  assert.equal(r.people.find((p) => p.user.id === "ayse").stories.length, 1);
  const r2 = removeStory(feed, "z1", "zeynep");
  assert.ok(!r2.people.some((p) => p.user.id === "zeynep"), "last story gone = person gone");
  assert.equal(removeStory(feed, "unknown"), feed);
  const a = addOwnStory(feed, st("own1", 0));
  assert.equal(ringStateFor(a, "me", { meId: "me" }), "own");
  assert.equal(addOwnStory(a, st("own1", 0)).me.stories.length, 1, "no duplicates");
});

test("relative age", () => {
  assert.deepEqual(storyAge(iso(0.2), NOW), { unit: "now", n: 0 });
  assert.deepEqual(storyAge(iso(12), NOW), { unit: "m", n: 12 });
  assert.deepEqual(storyAge(iso(180), NOW), { unit: "h", n: 3 });
  assert.deepEqual(storyAge(iso(60 * 30), NOW), { unit: "h", n: 23 });
  assert.deepEqual(storyAgeKey(iso(45), NOW), { key: "sto.age.m", vars: { n: 45 } });
  assert.equal(kindLabelKey("video"), "sto.kind.video");
  assert.equal(kindLabelKey("weird"), "sto.kind.photo");
});

test("story reply marks", () => {
  assert.equal(storyReplyOf(null), null);
  assert.equal(storyReplyOf({ forwarded: true }), null);
  assert.equal(storyReplyOf("not json"), null);
  const r = storyReplyOf(JSON.stringify({ story: { id: 7, ownerId: 3, kind: "video", label: "x" } }));
  assert.deepEqual(r, {
    id: "7", ownerId: "3", kind: "video", label: "x", createdAt: null, ownerName: "", reaction: null,
    expiresAt: null, snap: null, blur: null, count: 1, reactions: [], lastAt: null, event: null, sticker: null,
  });
  // Draft A "Mini hikâye" fields (lib/stories/dmCards.js on the server), all sanitised.
  const full = storyReplyOf({ story: {
    id: "s", kind: "photo", reaction: "fire", createdAt: "2026-12-18T10:00:00Z", expiresAt: "2026-12-19T10:00:00Z",
    snap: { caption: { text: "Moda" } }, blur: "data:image/webp;base64,UklGRg==", count: 3, reactions: ["fire", "heart", "fire", "<x>"],
    lastAt: "2026-12-18T11:00:00Z", event: "answer", sticker: { id: "q1", kind: "question", prompt: "Ne?" },
  } });
  assert.equal(full.expiresAt, "2026-12-19T10:00:00Z");
  assert.equal(full.snap.caption.text, "Moda");
  assert.equal(full.blur, "data:image/webp;base64,UklGRg==");
  assert.deepEqual([full.count, full.reactions], [3, ["fire", "heart"]]);
  assert.deepEqual([full.event, full.sticker], ["answer", { id: "q1", kind: "question", prompt: "Ne?" }]);
  const bad = storyReplyOf({ story: { id: "s", blur: "javascript:alert(1)", snap: [1], count: 1e9, event: "hack", sticker: { id: "p", kind: "poll" }, expiresAt: "soon" } });
  assert.deepEqual([bad.blur, bad.snap, bad.count, bad.event, bad.sticker, bad.expiresAt], [null, null, 99, null, null, null]);
  assert.equal(storyReplyOf({ story: { id: "s", blur: "data:image/svg+xml;base64,PHN2Zz4=" } }).blur, null, "no SVG data URIs");
  assert.equal(storyReplyOf({ story: { id: "s", sticker: { id: "v", kind: "voice", title: "Oyun", at: "25:00" } } }).sticker.at, "");
  assert.equal(storyReplyOf({ story: { id: "s", kind: "evil" } }).kind, "photo");
  assert.equal(storyReplyOf({ story: { id: "s", reaction: "fire" } }).reaction, "fire");
  assert.equal(storyReplyOf({ story: { id: "s", reaction: "<script>" } }).reaction, null);
  assert.deepEqual([...STORY_REACTIONS], ["heart", "fire", "handsclapping", "smileywink", "sparkle", "thumbsup"]);
});

test("settings normalised", () => {
  assert.deepEqual(normalizeSettings(null), { hideFrom: [], replies: "friends", notifyReplies: true, notifyNew: false });
  assert.deepEqual(normalizeSettings({ hide_from: ["a", "a", { id: "b" }], replies: "off", notify_replies: false, notify_new: true }), {
    hideFrom: ["a", "b"],
    replies: "off",
    notifyReplies: false,
    notifyNew: true,
  });
});

test("close friends: green ring for an unseen close story (draft A)", () => {
  assert.deepEqual([...CLOSE_RING_STOPS], ["#7CF2A6", "#2FD27A", "#17B36A", "#0E9C5E"]);
  assert.ok(RING_STATES.includes("close"));
  const feed = {
    ready: true,
    me: { stories: [] },
    people: [
      person("ayse", [st("a1", 10, false, { audience: "close" }), st("a2", 5)]),
      person("mert", [st("m1", 10)]),
      person("can", [st("c1", 10, true, { audience: "close" })]),
      person("zey", [st("z1", 10, false, { audience: "close" })], { muted: true }),
    ],
  };
  assert.equal(ringStateFor(feed, "ayse"), "close", "any unseen close story = green");
  assert.equal(ringStateFor(feed, "mert"), "unseen");
  assert.equal(ringStateFor(feed, "can"), "seen", "a seen close story is grey like any other");
  assert.equal(ringStateFor(feed, "zey"), "seen", "muted stays grey");
  assert.equal(personRingState(feed.people[0]), "close");
  assert.ok(ringOpensViewer("close"));
  assert.ok(ringIsNew("close") && ringIsNew("unseen") && !ringIsNew("seen"));
  assert.equal(isCloseStory({ audience: "close" }), true);
  assert.equal(isCloseStory({}), false);
  assert.equal(ringIndex(feed).get("ayse"), "close");
});

console.log(`stories model selftest: ${n} groups ok`);
