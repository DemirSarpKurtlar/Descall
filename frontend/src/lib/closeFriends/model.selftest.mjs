// node src/lib/closeFriends/model.selftest.mjs
// Close-friends client rules: parity with the backend model, remembered audience, the draft
// list toggles, Turkish-insensitive search, the list window sections, upload meta.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import * as m from "./model.js";

const require = createRequire(import.meta.url);
const server = require("../../../backend/lib/closeFriends/model.js");

let n = 0;
const test = (name, fn) => {
  fn();
  n += 1;
  console.log(`ok ${n} - ${name}`);
};

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";

test("parity with the server model", () => {
  assert.equal(m.MAX_SIZE, server.MAX_SIZE);
  assert.deepEqual([...m.AUDIENCES], [...server.AUDIENCES]);
  for (const v of ["close", "all", "", null, "x"]) assert.equal(m.normalizeAudience(v), server.normalizeAudience(v));
});

test("remembered audience needs a usable list", () => {
  assert.equal(m.rememberedAudience("close", { ready: true, count: 3 }), "close");
  assert.equal(m.rememberedAudience("close", { ready: true, count: 0 }), "all", "empty list = Herkes");
  assert.equal(m.rememberedAudience("close", { ready: false, count: 3 }), "all", "before the migration = Herkes");
  assert.equal(m.rememberedAudience("weird", { ready: true, count: 3 }), "all");
});

test("toggle: add, remove, full, no duplicates", () => {
  assert.deepEqual(m.toggleId([A], B), { ids: [A, B], ok: true, on: true });
  assert.deepEqual(m.toggleId([A, B], A.toUpperCase()), { ids: [B], ok: true, on: false });
  assert.deepEqual(m.toggleId([A, B], C, { max: 2 }), { ids: [A, B], ok: false, code: "full" });
  assert.equal(m.toggleId([], "").ok, false);
  assert.equal(m.sameIds([A, B], [B, A]), true);
  assert.equal(m.sameIds([A], [A, B]), false);
});

test("search folds Turkish letters", () => {
  const p = { displayName: "Ayşe Yılmaz", username: "ayse" };
  assert.ok(m.matches(p, "YILMAZ"));
  assert.ok(m.matches(p, "ayse yil"));
  assert.ok(m.matches({ displayName: "İpek" }, "ipek"));
  assert.ok(m.matches({ displayName: "Çağrı Öztürk" }, "cagri oz"));
  assert.ok(!m.matches(p, "mert"));
  assert.ok(m.matches(p, "  "));
});

test("list window sections follow the draft", () => {
  const friends = [
    { id: A, displayName: "Ayşe", username: "ayse" },
    { id: B, displayName: "Mert", username: "mert" },
    { id: C, displayName: "Zeynep", username: "zeynep" },
  ];
  const suggestions = [{ id: B, messages: 214 }, { id: A, messages: 3 }];
  let s = m.sectionsFor("list", { friends, suggestions, draft: [A], listOrder: [A] });
  assert.deepEqual(s.map((x) => x.key), ["list", "suggest"]);
  assert.deepEqual(s[0].people.map((p) => [p.username, p.on]), [["ayse", true]]);
  assert.deepEqual(s[1].people.map((p) => [p.username, p.messages, p.on]), [["mert", 214, false]], "people on the list are not suggested");
  s = m.sectionsFor("all", { friends, suggestions, draft: [A, C] });
  assert.deepEqual(s[0].people.map((p) => p.on), [true, false, true]);
  s = m.sectionsFor("list", { friends, suggestions, draft: [A], query: "zey" });
  assert.equal(s.length, 0, "no match = empty");
  s = m.sectionsFor("list", { friends, suggestions: [], draft: [C, A], listOrder: [A] });
  assert.deepEqual(s[0].people.map((p) => p.username), ["ayse", "zeynep"], "stored order first, new picks after");
});

test("who can be listed", () => {
  const st = { ready: true, ids: [A], friendIds: [A, B] };
  assert.equal(m.canList(st, B), true);
  assert.equal(m.canList(st, C), false, "not a friend");
  assert.equal(m.canList({ ...st, ready: false }, B), false);
  assert.equal(m.isOnList(st, A.toUpperCase()), true);
  assert.equal(m.isOnList(st, B), false);
});

test("upload meta", () => {
  assert.deepEqual(m.withAudience({ kind: "text", body: {} }, "close"), { kind: "text", body: {}, audience: "close" });
  assert.deepEqual(m.withAudience({ kind: "text", body: {}, audience: "close" }, "all"), { kind: "text", body: {} });
});

console.log(`\n${n} passed`);
