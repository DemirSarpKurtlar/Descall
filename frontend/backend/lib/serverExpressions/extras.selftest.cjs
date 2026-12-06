"use strict";

/** node frontend/backend/lib/serverExpressions/extras.selftest.cjs */

const assert = require("node:assert/strict");
const x = require("./extras");

const LEVELS = [
  { boosts: 2, emojiSlots: 100 },
  { boosts: 5, emojiSlots: 150 },
  { boosts: 10, emojiSlots: 250, stickers: true },
];
const ID1 = "11111111-1111-4111-8111-111111111111";
const ID2 = "22222222-2222-4222-8222-222222222222";
const ID3 = "33333333-3333-4333-8333-333333333333";

// Ladder (draft C: 50 Ücretsiz, 100 2 takviye, 150 5 takviye, 250 + 60 10 takviye).
{
  const l = x.ladderSteps({ levels: LEVELS, boostCount: 11 });
  assert.deepEqual(l.map((s) => [s.boosts, s.emojiSlots, s.stickerSlots]), [[0, 50, 0], [2, 100, 0], [5, 150, 0], [10, 250, 60]]);
  assert.equal(l.filter((s) => s.current).length, 1);
  assert.equal(l[3].current, true);
  assert.equal(x.nextStep(l), null);
  const l0 = x.ladderSteps({ levels: LEVELS, boostCount: 0 });
  assert.deepEqual(l0.map((s) => s.reached), [true, false, false, false]);
  assert.equal(x.nextStep(l0).boosts, 2);
  const l4 = x.ladderSteps({ levels: LEVELS, boostCount: 4 });
  assert.equal(l4.findIndex((s) => s.current), 1);
  assert.equal(x.ladderSteps({ levels: [], boostCount: 3 }).length, 1);
}

// Archive days.
{
  const now = Date.parse("2026-12-06T12:00:00Z");
  assert.equal(x.daysLeft(new Date(now + x.ARCHIVE_MS).toISOString(), now), 7);
  assert.equal(x.daysLeft(new Date(now + 6 * 86400e3 + 1).toISOString(), now), 7);
  assert.equal(x.daysLeft(new Date(now + 6 * 86400e3).toISOString(), now), 6);
  assert.equal(x.daysLeft(new Date(now + 60e3).toISOString(), now), 1);
  assert.equal(x.daysLeft(new Date(now - 1).toISOString(), now), -1);
  assert.equal(x.daysLeft("nonsense", now), -1);
  assert.equal(x.isRestorable({ purge_after: new Date(now + 60e3).toISOString() }, now), true);
  assert.equal(x.isRestorable({ purge_after: new Date(now - 60e3).toISOString() }, now), false);
  assert.equal(x.purgeAt("2026-12-06T12:00:00Z"), now + x.ARCHIVE_MS);
}

// Request channel names (Turkish folding).
assert.equal(x.isRequestChannelName("emoji-istekleri"), true);
assert.equal(x.isRequestChannelName("Emoji İstekleri"), true);
assert.equal(x.isRequestChannelName("emoji_requests"), true);
assert.equal(x.isRequestChannelName("genel"), false);

// Requests.
{
  assert.deepEqual(x.parseRequest({ content: "ekler misiniz :pizza: lutfen", media_url: "sb://x", media_type: "image" }), { name: "pizza", imageUrl: "sb://x" });
  assert.equal(x.parseRequest({ content: "taco lutfen", media_url: "sb://y", media_type: "gif" }).name, "taco");
  assert.equal(x.parseRequest({ content: ":pizza:", media_url: null, media_type: null }), null, "image required");
  assert.equal(x.parseRequest({ content: ":pizza:", media_url: "sb://z", media_type: "file" }), null);
  assert.equal(x.parseRequest({ content: "Çay Saati", media_url: "sb://z", media_type: "image" }).name, "Saati", "first valid ASCII word");
  assert.equal(x.voteCount([{ user_id: "a" }, { user_id: "a" }, { user_id: "b" }, { user_id: "author" }], "author"), 2);
  const rows = [
    { message: { created_at: "2026-12-01" }, request: { name: "a1" }, votes: 1, state: null },
    { message: { created_at: "2026-12-02" }, request: { name: "b1" }, votes: 5, state: null },
    { message: { created_at: "2026-11-30" }, request: { name: "c1" }, votes: 1, state: null },
    { message: { created_at: "2026-11-30" }, request: { name: "d1" }, votes: 9, state: "dismissed" },
    { message: { created_at: "2026-11-30" }, request: { name: "Have" }, votes: 9, state: null },
  ];
  assert.deepEqual(x.rankRequests(rows, new Set(["have"])).map((r) => r.request.name), ["b1", "c1", "a1"]);
}

// Descall+ elsewhere rule.
{
  const local = new Map([[ID1, { id: ID1, name: "own", animated: false }]]);
  const foreign = new Map([[ID2, { id: ID2, name: "far", animated: true }]]);
  const text = `<:own:${ID1}> <:far:${ID2}> <:gone:${ID3}>`;
  assert.equal(x.keptForSender(text, { localEmojis: local, foreignEmojis: foreign, plus: false }).text, `<:own:${ID1}> :far: :gone:`);
  assert.equal(x.keptForSender(text, { localEmojis: local, foreignEmojis: foreign, plus: true }).text, `<:own:${ID1}> <a:far:${ID2}> :gone:`);
  assert.equal(x.keptForSender(`<sticker:st:${ID2}>`, { foreignStickers: new Map([[ID2, { id: ID2, name: "st" }]]), plus: true }).text, `<sticker:st:${ID2}>`);
  assert.equal(x.keptForSender(`<sticker:st:${ID2}>`, { foreignStickers: new Map([[ID2, { id: ID2, name: "st" }]]), plus: false }).text, ":st:");
}

// Use ids + favourites.
assert.deepEqual(x.usedIds(`<:aa:${ID1}> <:aa:${ID1}> <:bb:${ID2}>`), { emoji: [ID1, ID2], sticker: [] });
assert.deepEqual(x.usedIds(`<sticker:ss:${ID3}>`), { emoji: [], sticker: [ID3] });
assert.deepEqual(x.cleanFavorite({ kind: "emoji", id: ID1.toUpperCase() }), { kind: "emoji", id: ID1 });
assert.equal(x.cleanFavorite({ kind: "gif", id: ID1 }), null);
assert.equal(x.cleanFavorite({ kind: "emoji", id: "x" }), null);

console.log("serverExpressions extras.selftest: ok");
