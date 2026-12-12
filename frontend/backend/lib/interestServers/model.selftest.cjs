"use strict";

/* node backend/lib/interestServers/model.selftest.cjs */

const assert = require("node:assert/strict");
const m = require("./model");
const { INTEREST_SERVERS } = require("../../content/interestServers");

let n = 0;
function t(name, fn) {
  fn();
  n += 1;
  console.log(`ok ${n} ${name}`);
}

const U = (k) => `00000000-0000-4000-8000-${String(k).padStart(12, "0")}`;
const CATALOG = INTEREST_SERVERS.map((s, i) => ({ key: s.key, serverId: U(i + 1), order: s.order, active: true, minAge: s.minAge }));
const idOf = (key) => CATALOG.find((c) => c.key === key).serverId;
const COMMUNITY = { serverId: U(99) };

t("sanitize keeps known ids in catalog order, caps purposes at 3", () => {
  const a = m.sanitizeAnswers({ purposes: ["study", "x", "games", "friends", "people"], games: ["apex", "cs2", "nope", "lol"], topics: ["music", "zz"], help: true });
  assert.deepEqual(a.purposes, ["friends", "games", "people"]);
  assert.deepEqual(a.games, ["cs2", "apex"]);
  assert.deepEqual(a.topics, ["music"]);
  assert.equal(a.help, true);
  assert.equal(a.other, null);
});

t("sanitize: noGames clears games and other; other text is one plain line", () => {
  assert.deepEqual(m.sanitizeAnswers({ noGames: true, games: ["cs2"], other: { text: "x" } }).games, []);
  const a = m.sanitizeAnswers({ other: { text: "  Metin2\n\u0000 klasik  " + "x".repeat(80), genre: "strategy" } });
  assert.equal(a.other.genre, "strategy");
  assert.ok(!/\n|\u0000/.test(a.other.text));
  assert.ok(a.other.text.length <= m.OTHER_TEXT_MAX);
  assert.equal(m.sanitizeAnswers({ other: { genre: "bogus" } }).other, null);
  assert.equal(m.sanitizeAnswers({ help: "yes" }).help, null);
});

t("no game of the retired integration or its publisher in the catalog", () => {
  const banned = new RegExp(["val" + "orant", "league of " + "legends", "\\briot\\b", "team" + "fight", "wild " + "rift"].join("|"), "i");
  for (const g of m.GAMES) assert.ok(!banned.test(g.name), g.name);
  for (const s of INTEREST_SERVERS) assert.ok(!banned.test(JSON.stringify(s)), s.key);
});

t("every content server key is a target of the model and vice versa (first wave)", () => {
  const keys = new Set(INTEREST_SERVERS.map((s) => s.key));
  for (const k of ["help", "meet", "shooter", "minecraft", "mobile", "music", "code", "anime", "study"]) assert.ok(keys.has(k), k);
  for (const g of m.GAMES) assert.ok(keys.has(g.to) || ["openworld", "strategy", "sports"].includes(g.to), g.id);
  for (const tp of m.TOPICS) assert.ok(!tp.to || keys.has(tp.to) || tp.to === "sports", tp.id);
  const meet = INTEREST_SERVERS.find((s) => s.key === "meet");
  assert.equal(meet.minAge, 18);
});

t("README example: CS2 + Apex + Minecraft, people, music + film, help yes", () => {
  const out = m.suggest(
    { purposes: ["games", "people"], games: ["cs2", "apex", "minecraft"], topics: ["music", "film"], help: true },
    CATALOG,
    { age: 22, community: COMMUNITY }
  );
  const keys = out.items.filter((i) => i.on).map((i) => i.key);
  assert.deepEqual(keys.slice(0, 1), ["community"]);
  for (const k of ["shooter", "minecraft", "meet", "music", "help"]) assert.ok(keys.includes(k), k);
  assert.equal(keys.length, 6);
  const shooter = out.items.find((i) => i.key === "shooter");
  assert.equal(shooter.score, 3 + 3 + 1);
  assert.deepEqual(shooter.reason, { kind: "games", games: ["cs2", "apex"], more: 0 });
  assert.equal(out.items.find((i) => i.key === "meet").reason.purpose, "people");
  assert.deepEqual(out.items.find((i) => i.key === "music").reason, { kind: "topics", topics: ["music"] });
  assert.equal(out.items.find((i) => i.key === "help").reason.kind, "help");
  assert.equal(out.onCount, 6);
});

t("at most 4 interest servers on; the rest move to 'more', ties by liveness", () => {
  const liveness = new Map([["anime", 50], ["code", 10], ["music", 5], ["study", 40]]);
  const out = m.suggest({ topics: ["music", "tech", "anime", "study", "chat"] }, CATALOG, { age: 30, liveness });
  const main = out.items.filter((i) => i.section === "main").map((i) => i.key);
  assert.equal(main.length, 4);
  // All five have 3 points: the liveliest four win, Tanışma (0) waits under "more".
  assert.deepEqual(main, ["anime", "study", "code", "music"]);
  const more = out.items.filter((i) => i.section === "more");
  assert.ok(more.some((i) => i.key === "meet" && !i.on));
  assert.ok(more.length <= m.MAX_MORE + 2);
});

t("Tanışma is never shown under 18 or with an unknown age", () => {
  const ans = { purposes: ["people"], topics: ["chat"] };
  for (const age of [null, undefined, 13, 17]) {
    const out = m.suggest(ans, CATALOG, { age });
    assert.ok(!out.items.some((i) => i.key === "meet"), String(age));
    assert.deepEqual(m.joinable([idOf("meet")], out.items), []);
  }
  assert.ok(m.suggest(ans, CATALOG, { age: 18 }).items.some((i) => i.key === "meet" && i.on));
});

t("study purpose and topic do not double count", () => {
  const out = m.suggest({ purposes: ["study"], topics: ["study"] }, CATALOG, { age: 15 });
  const s = out.items.find((i) => i.key === "study");
  assert.equal(s.score, 3);
  assert.ok(s.on);
});

t("second-wave games go to their stand-in at +2 (below the on bar alone)", () => {
  const out = m.suggest({ games: ["roblox"] }, CATALOG, { age: 20 });
  const mc = out.items.find((i) => i.key === "minecraft");
  assert.equal(mc.score, 2);
  assert.equal(mc.on, false);
  assert.equal(mc.section, "more");
  const out2 = m.suggest({ purposes: ["games"], games: ["roblox", "minecraft"] }, CATALOG, { age: 20 });
  assert.equal(out2.items.find((i) => i.key === "minecraft").score, 3 + 2 + 1);
});

t("genre only ('Listede yok') gives +2, with games purpose +3 and on", () => {
  const out = m.suggest({ purposes: ["games"], other: { text: "Metin2", genre: "mobile" } }, CATALOG, { age: 20 });
  const mob = out.items.find((i) => i.key === "mobile");
  assert.equal(mob.score, 3);
  assert.ok(mob.on);
  assert.deepEqual(mob.reason, { kind: "genre", genre: "mobile" });
});

t("communities purpose with no topic lifts the two liveliest topic servers by 1", () => {
  const liveness = new Map([["code", 9], ["music", 7], ["anime", 1]]);
  const s = m.scoreServers({ purposes: ["communities"] }, { active: new Set(CATALOG.map((c) => c.key)), liveness });
  assert.equal(s.get("code").score, 1);
  assert.equal(s.get("music").score, 1);
  assert.ok(!s.get("anime"));
  const s2 = m.scoreServers({ purposes: ["communities"], topics: ["anime"] }, { active: new Set(CATALOG.map((c) => c.key)), liveness });
  assert.ok(!s2.get("code"));
});

t("skipped / empty answers: community on, help offered off, a few lively servers off", () => {
  const out = m.suggest({}, CATALOG, { age: 25, community: COMMUNITY, liveness: new Map([["shooter", 5]]) });
  assert.equal(out.items[0].key, "community");
  assert.equal(out.items.filter((i) => i.on).length, 1);
  const help = out.items.find((i) => i.key === "help");
  assert.equal(help.on, false);
  assert.ok(out.items.filter((i) => i.section === "more").length <= m.MAX_MORE + 1);
  assert.equal(out.onCount, 1);
});

t("inactive catalog rows and rows without a server id are never listed or joinable", () => {
  const cat = CATALOG.map((c) => (c.key === "music" ? { ...c, active: false } : c.key === "code" ? { ...c, serverId: null } : c));
  const out = m.suggest({ topics: ["music", "tech"] }, cat, { age: 20 });
  assert.ok(!out.items.some((i) => i.key === "music" || i.key === "code"));
  assert.deepEqual(m.joinable([idOf("music"), idOf("code")], out.items), []);
});

t("joined servers stay on and locked and do not use a slot", () => {
  const joined = new Set([idOf("shooter")]);
  const out = m.suggest({ games: ["cs2"], topics: ["music", "tech", "anime"], purposes: ["study"] }, CATALOG, { age: 20, joined });
  const sh = out.items.find((i) => i.key === "shooter");
  assert.equal(sh.joined, true);
  assert.equal(sh.locked, true);
  assert.equal(out.onCount, 4 - 1 + 0);
});

t("joinable: only listed servers, never the community, no duplicates", () => {
  const out = m.suggest({ games: ["cs2"] }, CATALOG, { age: 20, community: COMMUNITY });
  assert.deepEqual(m.joinable([idOf("shooter"), idOf("shooter"), COMMUNITY.serverId, U(555), "x"], out.items), [idOf("shooter")]);
  assert.deepEqual(m.joinable("nope", out.items), []);
});

t("countAnswers aggregates without ids", () => {
  const c = m.countAnswers([{ answers: { games: ["cs2"], help: true } }, { answers: { games: ["cs2", "minecraft"] } }]);
  assert.equal(c.people, 2);
  assert.equal(c.games.cs2, 2);
  assert.equal(c.help, 1);
});

t("question catalog carries every game once", () => {
  const q = m.questionCatalog();
  assert.equal(new Set(q.games.map((g) => g.id)).size, m.GAMES.length);
  assert.ok(q.games.every((g) => m.GENRES.includes(g.genre)));
  assert.equal(m.asksGames({ purposes: ["games"] }), true);
  assert.equal(m.asksGames({ purposes: ["friends"] }), false);
  assert.equal(m.isEmpty({}), true);
  assert.equal(m.isEmpty({ noGames: true }), false);
});

console.log(`interestServers model: ${n} ok`);
