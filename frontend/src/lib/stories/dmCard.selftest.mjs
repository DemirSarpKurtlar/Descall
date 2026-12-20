// Story DM cards, draft A "Mini hikâye" (lib/stories/dmCard.js): which card, expiry, the mini
// copy's body (snapshot or a stand-in for older rows), titles from each side, the 7 locales.
// node src/lib/stories/dmCard.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { cardRole, dayOffset, expiresAtMs, goneBackdrop, hidesText, isExpired, mentionedName, miniBody, miniStory, MINI_W, reactionStack, titleKey, STORY_TTL_MS } from "./dmCard.js";
import { storyReplyOf } from "./model.js";

let n = 0;
const test = (name, fn) => {
  fn();
  n += 1;
};

test("roles", () => {
  assert.equal(cardRole(null), null);
  assert.equal(cardRole({ reaction: "heart" }), "reaction");
  assert.equal(cardRole({}), "reply");
  assert.equal(cardRole({ event: "mention", reaction: "heart" }), "mention");
  assert.equal(cardRole({ event: "answer" }), "answer");
  assert.equal(cardRole({ event: "voice" }), "voice");
  assert.equal(hidesText({ event: "mention" }), true);
  assert.equal(hidesText({ event: "voice" }), true);
  assert.equal(hidesText({ event: "answer" }), false, "the answer is the message text");
  assert.equal(hidesText({}), false);
  assert.deepEqual([MINI_W.reaction, MINI_W.reply, MINI_W.mention], [84, 64, 72], "draft A tile widths");
});

test("expiry: expiresAt, else createdAt + 24 h, else never by time; a 404 thumb = gone", () => {
  const now = Date.parse("2026-12-18T12:00:00Z");
  assert.equal(expiresAtMs({ expiresAt: "2026-12-18T13:00:00Z" }), Date.parse("2026-12-18T13:00:00Z"));
  assert.equal(expiresAtMs({ createdAt: "2026-12-17T13:00:00Z" }), Date.parse("2026-12-17T13:00:00Z") + STORY_TTL_MS);
  assert.ok(Number.isNaN(expiresAtMs({})));
  assert.equal(isExpired({ expiresAt: "2026-12-18T11:59:59Z" }, { now }), true);
  assert.equal(isExpired({ expiresAt: "2026-12-18T12:00:01Z" }, { now }), false);
  assert.equal(isExpired({ createdAt: "2026-12-17T11:00:00Z" }, { now }), true);
  assert.equal(isExpired({}, { now }), false, "old rows wait for /thumb");
  assert.equal(isExpired({}, { now, thumb: { gone: true } }), true);
});

test("mini body: the snapshot, else a stand-in from the label", () => {
  assert.deepEqual(miniBody({ kind: "text", snap: { text: "x", bg: "night" } }), { text: "x", bg: "night" });
  assert.deepEqual(miniBody({ kind: "text", label: "Gece" }), { text: "Gece", bg: "aurora", font: "bold" });
  assert.deepEqual(miniBody({ kind: "streak", label: "30" }), { count: 30 });
  assert.deepEqual(miniBody({ kind: "badge", label: "İlk 100" }), { name: "İlk 100" });
  assert.deepEqual(miniBody({ kind: "now", label: "Gece Mavisi" }), { type: "music", title: "Gece Mavisi" });
  assert.equal(miniBody({ kind: "photo", label: "Moda" }).caption.text, "Moda");
  assert.deepEqual(miniBody({ kind: "photo", label: "" }), {});
  const st = miniStory({ id: "s", ownerId: "u", kind: "video", snap: { caption: { text: "a" } }, createdAt: "c" }, { thumbUrl: "https://x/t.webp" });
  assert.deepEqual([st.kind, st.mediaUrl, st.thumbUrl, st.userId, st.createdAt], ["video", "https://x/t.webp", "https://x/t.webp", "u", "c"]);
  assert.equal(miniStory({ id: "s", kind: "evil" }).kind, "photo");
  assert.equal(miniStory({ id: "s", kind: "photo" }).mediaUrl, null);
});

test("titles from each side", () => {
  assert.equal(titleKey({ reaction: "heart" }, { senderIsMe: true }), "stodm.title.reacted");
  assert.equal(titleKey({ reaction: "heart" }, { ownerIsMe: true }), "stodm.title.reactedMine");
  assert.equal(titleKey({}, { senderIsMe: true }), "stodm.title.replied");
  assert.equal(titleKey({}, { ownerIsMe: true }), "stodm.title.repliedMine");
  assert.equal(titleKey({ event: "mention" }, { ownerIsMe: true, senderIsMe: true }), "stodm.title.mentionedOut");
  assert.equal(titleKey({ event: "mention" }, {}), "stodm.title.mentionedIn");
  assert.equal(titleKey({ event: "mention" }, { ownerIsMe: true, senderIsMe: true, named: true }), "stodm.title.mentionedOutName");
  assert.equal(titleKey({ event: "mention" }, { named: true }), "stodm.title.mentionedIn", "the friend's side never names anyone");
  assert.equal(titleKey({ event: "answer" }, { ownerIsMe: true }), "stodm.title.answeredMine");
  assert.equal(titleKey({ event: "answer" }, { senderIsMe: true }), "stodm.title.answered");
  assert.equal(titleKey({ event: "voice" }, { ownerIsMe: true }), "stodm.title.joinedMine");
  assert.equal(titleKey({ event: "voice" }, { senderIsMe: true }), "stodm.title.joined");
});

test("my mention card names the person (owner report: 'ondan bahsettin')", () => {
  const CAN = "00000000-0000-4000-8000-000000000f02";
  const men = (userId, name) => ({ id: "m", type: "sticker", kind: "mention", userId, name });
  const mark = { event: "mention", snap: { badgeId: "no001", layers: [men("00000000-0000-4000-8000-000000000f09", "Ece"), men(CAN, "Can")] } };
  assert.equal(mentionedName(mark, { peerId: CAN, peerName: "Can Yılmaz" }), "Can Yılmaz", "the chat's own name first");
  assert.equal(mentionedName(mark, { peerId: CAN.toUpperCase() }), "Can", "else that person's sticker");
  assert.equal(mentionedName(mark, {}), "", "two stickers, no peer: nobody is guessed");
  assert.equal(mentionedName({ snap: { layers: [men(CAN, "Demir")] } }, {}), "Demir", "the only mention sticker");
  assert.equal(mentionedName({ snap: { layers: [{ type: "text", text: "x" }] } }, {}), "");
  assert.equal(mentionedName({}, {}), "");
});

test("folded reactions, day offset, gone backdrop", () => {
  assert.deepEqual(reactionStack({ reaction: "fire", reactions: ["fire", "heart", "sparkle"] }), ["fire", "heart", "sparkle"]);
  assert.deepEqual(reactionStack({ reaction: "heart", reactions: [] }), ["heart"]);
  const now = new Date(2026, 11, 18, 10, 0).getTime();
  assert.equal(dayOffset(new Date(2026, 11, 18, 1, 0).toISOString(), now), 0);
  assert.equal(dayOffset(new Date(2026, 11, 17, 23, 0).toISOString(), now), 1);
  assert.equal(dayOffset("nope", now), null);
  assert.deepEqual(goneBackdrop({ blur: "data:image/webp;base64,AA" }), { image: "data:image/webp;base64,AA" });
  assert.match(goneBackdrop({ kind: "badge" }).css, /gradient/);
});

test("server mark -> client mark -> card", () => {
  const m = storyReplyOf({ story: { id: "s", ownerId: "o", kind: "badge", label: "İlk 100", reaction: "fire", count: 3, reactions: ["fire", "heart"], snap: { badgeId: "ilk100" }, createdAt: "2026-12-18T09:00:00Z", expiresAt: "2026-12-19T09:00:00Z" } });
  assert.equal(cardRole(m), "reaction");
  assert.equal(m.count, 3);
  assert.deepEqual(reactionStack(m), ["fire", "heart"]);
  assert.equal(miniStory(m).body.badgeId, "ilk100");
});

test("stodm.* copy: same keys and placeholders in 7 locales, no emoji", () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const LOCALES = ["tr", "en", "de", "es", "fr", "pt-BR", "ru"];
  const flat = (o, p = "") => Object.entries(o).flatMap(([k, v]) => (v && typeof v === "object" ? flat(v, `${p}${k}.`) : [[`${p}${k}`, v]]));
  const load = (l) => {
    const src = readFileSync(join(here, `../../i18n/locales/stodm.${l}.js`), "utf8");
    const json = src.slice(src.indexOf("{"), src.lastIndexOf("}") + 1);
    return Object.fromEntries(flat(JSON.parse(json)));
  };
  const en = load("en");
  const ph = (s) => (String(s).match(/\{(name|nameGen|nameAbl|n|when)\b/g) || []).filter((x) => x !== "{name" && x !== "{nameGen" && x !== "{nameAbl").sort().join();
  for (const l of LOCALES) {
    const m = load(l);
    assert.deepEqual(Object.keys(m).sort(), Object.keys(en).sort(), l);
    for (const [k, v] of Object.entries(m)) {
      assert.ok(typeof v === "string" && v.trim(), `${l}.${k}`);
      assert.equal(ph(v), ph(en[k]), `${l}.${k} placeholders`);
      assert.ok(!/\p{Extended_Pictographic}/u.test(v), `${l}.${k} emoji`);
    }
    for (const k of ["title.reacted", "title.replied", "title.answered", "title.joined"]) assert.ok(/\{(name|nameGen)\}/.test(m[k]), `${l}.${k} names the owner`);
    assert.ok(/\{(name|nameAbl)\}/.test(m["title.mentionedOutName"]), `${l}.title.mentionedOutName names the mentioned person`);
  }
});

console.log(`dmCard selftest: ${n} groups ok`);
