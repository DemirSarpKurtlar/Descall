"use strict";

// node backend/lib/closeFriends/model.selftest.cjs
// Pure close-friends rules: size, audiences, who may see a close story, PUT body cleaning,
// diff, eligibility, suggestions, and that the migration says what the code says.

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const m = require("./model");

let n = 0;
function ok(name, fn) {
  fn();
  n += 1;
  console.log(`ok ${n} - ${name}`);
}

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";
const D = "44444444-4444-4444-8444-444444444444";

ok("size and audiences", () => {
  assert.equal(m.MAX_SIZE, 50);
  assert.deepEqual([...m.AUDIENCES], ["all", "close"]);
  assert.equal(m.normalizeAudience("close"), "close");
  for (const v of ["all", "", null, undefined, "CLOSE", 1, "friends"]) assert.equal(m.normalizeAudience(v), "all");
  assert.equal(m.audienceOf({ audience: "close" }), "close");
  assert.equal(m.audienceOf({}), "all", "rows from before the column read all");
  assert.equal(m.audienceOf(null), "all");
});

ok("who may see a close story", () => {
  assert.equal(m.audienceAllows("close", { isOwner: true }), true);
  assert.equal(m.audienceAllows("close", { onList: true }), true);
  assert.equal(m.audienceAllows("close", { onList: false }), false);
  assert.equal(m.audienceAllows("close", {}), false);
  assert.equal(m.audienceAllows("all", {}), true);
  assert.equal(m.audienceAllows("weird", {}), true);
});

ok("PUT body: uuids only, unique, owner dropped, max size", () => {
  assert.deepEqual(m.cleanIds([B, B.toUpperCase(), A, C], { selfId: A }), { ok: true, ids: [B, C] });
  assert.deepEqual(m.cleanIds("x"), { ok: false, code: "bad_ids" });
  assert.deepEqual(m.cleanIds([B, "nope"]), { ok: false, code: "bad_ids" });
  assert.deepEqual(m.cleanIds([]), { ok: true, ids: [] });
  const many = Array.from({ length: 51 }, (_, i) => `00000000-0000-4000-8000-${String(i).padStart(12, "0")}`);
  assert.deepEqual(m.cleanIds(many), { ok: false, code: "too_many" });
  assert.equal(m.cleanIds(many.slice(0, 50)).ids.length, 50);
  assert.equal(m.isUuid(A), true);
  assert.equal(m.isUuid("abc"), false);
});

ok("diff", () => {
  assert.deepEqual(m.diffLists([A, B], [B, C]), { added: [C], removed: [A] });
  assert.deepEqual(m.diffLists([], [A]), { added: [A], removed: [] });
  assert.deepEqual(m.diffLists(null, null), { added: [], removed: [] });
});

ok("eligible: accepted friends, not blocked either way", () => {
  assert.deepEqual(m.eligible([A, B, C], { friendSet: new Set([A, B]), blockedSet: new Set([B]) }), [A]);
  assert.deepEqual(m.eligible([A.toUpperCase()], { friendSet: [A] }), [A]);
  assert.deepEqual(m.eligible([A], {}), []);
});

ok("suggestions: most messages this week, not on the list, no silent friends", () => {
  const stats = new Map([[A, { messages: 3, lastAt: 10 }], [B, { messages: 9, lastAt: 5 }], [C, { messages: 3, lastAt: 20 }]]);
  const r = m.rankSuggestions({ friendIds: [A, B, C, D], listIds: [], stats });
  assert.deepEqual(r.map((x) => x.id), [B, C, A]);
  assert.deepEqual(m.rankSuggestions({ friendIds: [A, B, C], listIds: [B], stats }).map((x) => x.id), [C, A]);
  assert.equal(m.rankSuggestions({ friendIds: [A, B, C], stats, limit: 1 }).length, 1);
  assert.equal(m.SUGGESTION_LIMIT, 6);
});

ok("message stats count both directions, ignore others", () => {
  const s = m.messageStats(A, [
    { from_user_id: A, to_user_id: B, created_at: "2026-12-10T10:00:00Z" },
    { from_user_id: B, to_user_id: A, created_at: "2026-12-11T10:00:00Z" },
    { from_user_id: C, to_user_id: D, created_at: "2026-12-11T10:00:00Z" },
    { from_user_id: A, to_user_id: A, created_at: "2026-12-11T10:00:00Z" },
  ]);
  assert.deepEqual([...s.keys()], [B]);
  assert.equal(s.get(B).messages, 2);
  assert.equal(s.get(B).lastAt, Date.parse("2026-12-11T10:00:00Z"));
});

ok("migration: table, audience check, service role only", () => {
  const sql = fs.readFileSync(path.join(__dirname, "../../../../supabase/migrations/20261219i_close_friends.sql"), "utf8");
  assert.match(sql, /create table if not exists public\.close_friends/i);
  assert.match(sql, /enable row level security/i);
  assert.match(sql, /revoke all on (table )?public\.close_friends from anon, authenticated/i);
  assert.match(sql, /audience in \('all', ?'close'\)/i);
  assert.doesNotMatch(sql, /grant [^;]* to (anon|authenticated)/i);
});

console.log(`\n${n} passed`);
