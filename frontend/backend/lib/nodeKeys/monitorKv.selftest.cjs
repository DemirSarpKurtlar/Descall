"use strict";
// Key Value alert debounce + "back" notice (owner report 5 Dec 2026: a few-second Render
// restart of the Key Value paged "unreachable" and nothing said it came back).
const assert = require("assert");
const { evaluate, KV_DOWN_TICKS } = require("./monitor");

const up = { ok: true, usedMb: 3, maxMb: 25 };
const down = { ok: false };
const kinds = (fire) => fire.map((f) => `${f.kind}:${f.reason}`);

let st = { kvWasOk: null };
let r = evaluate(st, { kv: up, kvConfigured: true });
assert.deepStrictEqual(kinds(r.fire), []);
st = r.next;

// One failed tick (a restart) stays quiet, and coming back right away says nothing.
r = evaluate(st, { kv: down, kvConfigured: true });
assert.deepStrictEqual(kinds(r.fire), [], "one failed tick is quiet");
r = evaluate(r.next, { kv: up, kvConfigured: true });
assert.deepStrictEqual(kinds(r.fire), [], "a blip never sends back");
st = r.next;

// Down for KV_DOWN_TICKS ticks: one "down", never repeated while it stays down.
assert.strictEqual(KV_DOWN_TICKS, 2);
r = evaluate(st, { kv: down, kvConfigured: true });
r = evaluate(r.next, { kv: down, kvConfigured: true });
assert.deepStrictEqual(kinds(r.fire), ["kvFull:down"], "down after two ticks");
r = evaluate(r.next, { kv: down, kvConfigured: true });
assert.deepStrictEqual(kinds(r.fire), [], "down sent once");
r = evaluate(r.next, { kv: up, kvConfigured: true });
assert.deepStrictEqual(kinds(r.fire), ["kvFull:back"], "back after a sent down");
r = evaluate(r.next, { kv: up, kvConfigured: true });
assert.deepStrictEqual(kinds(r.fire), [], "back sent once");

// A node whose KV never came up stays quiet.
r = evaluate({ kvWasOk: null }, { kv: down, kvConfigured: true });
r = evaluate(r.next, { kv: down, kvConfigured: true });
r = evaluate(r.next, { kv: down, kvConfigured: true });
assert.deepStrictEqual(kinds(r.fire), [], "never-connected node is quiet");

// Every live locale has the "back" text.
for (const loc of ["tr", "en", "de", "es", "fr", "pt-BR", "ru"]) {
  const cat = require(`../../i18n/${loc}.js`);
  const push = cat.push || cat.default?.push || cat;
  assert.ok(JSON.stringify(cat).includes("nodesKvBack"), `nodesKvBack in ${loc}`);
  void push;
}
console.log("monitorKv.selftest ok");
