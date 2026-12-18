"use strict";

/** Pure rules of lib/stories/dmCards.js (story DM cards, draft A "Mini hikâye"). node backend/lib/stories/dmCards.selftest.cjs */

const assert = require("node:assert/strict");
const DC = require("./dmCards");
const { COPY, LANGS, dt } = require("../../i18n/storyDm");

let n = 0;
const ok = (name, fn) => {
  fn();
  n += 1;
  console.log(`ok ${n} - ${name}`);
};

const row = (kind, body, extra = {}) => ({ id: "s1", user_id: "u1", kind, body, created_at: "2026-12-18T10:00:00Z", expires_at: "2026-12-19T10:00:00Z", ...extra });

ok("snapBody keeps what each kind draws", () => {
  assert.deepEqual(DC.snapBody(row("text", { text: "Hi", bg: "night", font: "mono", align: "center", pos: { x: 0.4 }, extra: 1 })), { text: "Hi", bg: "night", font: "mono", align: "center", pos: { x: 0.4 } });
  assert.deepEqual(DC.snapBody(row("photo", { caption: { text: "Moda" }, media: { filter: "warm" } })), { caption: { text: "Moda" }, media: { filter: "warm" } });
  const streak = DC.snapBody(row("streak", { count: 30, tier: 4, best: 31, startedOn: "2026-11-15", peer: { id: "p", username: "ayse", display_name: "Ayşe", avatar_url: "a.png", email: "x@y" } }));
  assert.deepEqual(streak, { count: 30, tier: 4, startedOn: "2026-11-15", peer: { id: "p", username: "ayse", displayName: "Ayşe", avatarUrl: "a.png" } });
  assert.deepEqual(DC.snapBody(row("badge", { badgeId: "ilk100", name: "İlk 100", tier: "efsanevi", serial: 42, holders: 100, grantedAt: "x" })).serial, 42);
  assert.deepEqual(DC.snapBody(row("now", { type: "game", title: "Minecraft", subtitle: "x", startedAt: "y" })), { type: "game", title: "Minecraft", subtitle: "x", startedAt: "y" });
  assert.equal(DC.snapBody(row("weird", {})), null);
});

ok("snapBody drops the drawing, caps layers and size", () => {
  const layers = [{ type: "draw", strokes: [] }, ...Array.from({ length: 20 }, (_, i) => ({ id: `t${i}`, type: "text", text: "x" }))];
  const s = DC.snapBody(row("text", { text: "a", layers }));
  assert.equal(s.layers.length, 12);
  assert.ok(s.layers.every((l) => l.type === "text"));
  const huge = [{ id: "t", type: "text", text: "y".repeat(7000) }];
  const s2 = DC.snapBody(row("text", { text: "a", layers: huge }));
  assert.equal(s2.layers, undefined, "too big = no layers, the text stays");
  assert.equal(s2.text, "a");
  assert.ok(JSON.stringify(DC.snapBody(row("text", { text: "z".repeat(5000), layers: huge }))).length <= DC.SNAP_MAX_CHARS);
});

ok("storyMark: old keys first, new keys optional, blur only a small data URI", () => {
  const m = DC.storyMark(row("photo", { caption: { text: "Moda" } }), { reaction: "heart", blur: "data:image/webp;base64,AAAA" });
  assert.deepEqual([m.id, m.ownerId, m.kind, m.label, m.reaction], ["s1", "u1", "photo", "Moda", "heart"]);
  assert.equal(m.createdAt, "2026-12-18T10:00:00.000Z");
  assert.equal(m.expiresAt, "2026-12-19T10:00:00.000Z");
  assert.equal(m.blur, "data:image/webp;base64,AAAA");
  assert.equal(DC.storyMark(row("photo", {}), { blur: "https://evil/x.png" }).blur, undefined);
  assert.equal(DC.storyMark(row("photo", {}), { blur: `data:image/webp;base64,${"A".repeat(2000)}` }).blur, undefined);
  assert.equal(DC.storyMark(row("text", { text: "x" }), { event: "bogus" }).event, undefined);
  assert.equal(DC.storyMark(row("text", { text: "x" }), { event: "mention" }).event, "mention");
});

ok("stickerMark: question / voice only", () => {
  assert.deepEqual(DC.stickerMark({ id: "q1", kind: "question", prompt: "Ne?" }), { id: "q1", kind: "question", prompt: "Ne?" });
  assert.deepEqual(DC.stickerMark({ id: "v1", kind: "voice", title: "Oyun", at: "21:00" }), { id: "v1", kind: "voice", title: "Oyun", at: "21:00" });
  assert.equal(DC.stickerMark({ id: "p1", kind: "poll" }), null);
});

ok("canMerge: only my own text-less reaction DM to the same story", () => {
  const mine = { from_user_id: "me", content: "", media_url: null, reply_to: { story: { id: "s1", reaction: "heart" } } };
  assert.equal(DC.canMerge(mine, { me: "me", storyId: "s1" }), true);
  assert.equal(DC.canMerge({ ...mine, reply_to: JSON.stringify(mine.reply_to) }, { me: "me", storyId: "s1" }), true, "string JSON");
  assert.equal(DC.canMerge(mine, { me: "me", storyId: "s2" }), false, "another story");
  assert.equal(DC.canMerge({ ...mine, from_user_id: "you" }, { me: "me", storyId: "s1" }), false, "their message");
  assert.equal(DC.canMerge({ ...mine, content: "hey" }, { me: "me", storyId: "s1" }), false, "a reply");
  assert.equal(DC.canMerge({ ...mine, reply_to: { story: { id: "s1" } } }, { me: "me", storyId: "s1" }), false, "a reply card");
  assert.equal(DC.canMerge({ ...mine, reply_to: { story: { id: "s1", reaction: "heart", event: "mention" } } }, { me: "me", storyId: "s1" }), false);
  assert.equal(DC.canMerge(null, { me: "me", storyId: "s1" }), false);
});

ok("mergedMark: count, latest reaction, distinct recent reactions, first blur kept", () => {
  const prev = { id: "s1", reaction: "heart", blur: "data:image/webp;base64,OLD", createdAt: "c" };
  const a = DC.mergedMark(prev, { id: "s1", label: "L" }, "fire", "t1");
  assert.deepEqual({ c: a.count, r: a.reaction, rs: a.reactions, b: a.blur, l: a.label, at: a.lastAt }, { c: 2, r: "fire", rs: ["fire", "heart"], b: "data:image/webp;base64,OLD", l: "L", at: "t1" });
  const b = DC.mergedMark(a, { id: "s1" }, "heart", "t2");
  assert.deepEqual([b.count, b.reactions], [3, ["heart", "fire"]]);
  const c = DC.mergedMark({ ...b, count: 99 }, {}, "sparkle", "t3");
  assert.equal(c.count, DC.MAX_COUNT);
  assert.equal(DC.mergedMark(b, {}, "thumbsup", "t").reactions.length, 3);
});

ok("alreadyCarded: one card per person per sticker", () => {
  const rows = [{ reply_to: { story: { id: "s1", sticker: { id: "q1" } } } }, { reply_to: null }];
  assert.equal(DC.alreadyCarded(rows, { storyId: "s1", stickerId: "q1" }), true);
  assert.equal(DC.alreadyCarded(rows, { storyId: "s1", stickerId: "v1" }), false);
  assert.equal(DC.alreadyCarded(rows, { storyId: "s2", stickerId: "q1" }), false);
});

ok("server copy: same keys and placeholders in 7 languages, no emoji", () => {
  for (const [key, entry] of Object.entries(COPY)) {
    assert.deepEqual(Object.keys(entry).sort(), [...LANGS].sort(), key);
    const ph = (s) => (s.match(/\{\w+\}/g) || []).sort().join();
    for (const l of LANGS) {
      assert.equal(ph(entry[l]), ph(entry.en), `${key}.${l}`);
      assert.ok(!/\p{Extended_Pictographic}/u.test(entry[l]), `${key}.${l} emoji`);
    }
  }
  assert.equal(dt("en", "voiceText", { title: "Night" }), "I'm joining your voice chat invite: Night");
  assert.equal(dt("pt", "mentionText"), COPY.mentionText["pt-BR"]);
  assert.equal(dt(null, "mentionText"), COPY.mentionText.tr);
});

console.log(`\n${n} passed`);
