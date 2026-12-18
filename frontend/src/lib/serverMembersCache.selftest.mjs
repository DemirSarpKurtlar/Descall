// Run: node frontend/src/lib/serverMembersCache.selftest.mjs  (toplu/performans)
// The member list request is shared by overlapping callers and kept for peek().
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createMembersCache } from "./serverMembersCache.js";

let calls = 0;
let clock = 1_000_000;
const cache = createMembersCache(
  async (id) => {
    calls += 1;
    await new Promise((r) => setTimeout(r, 10));
    return { members: [{ userId: "u1", serverId: id }] };
  },
  { now: () => clock }
);

assert.equal(cache.peek("s1"), null, "nothing kept before the first answer");
const [a, b, c] = await Promise.all([cache.get("s1"), cache.get("s1"), cache.get("s1")]);
assert.equal(calls, 1, "three overlapping callers share one request");
assert.equal(a, b);
assert.equal(b, c);
assert.equal(cache.peek("s1")?.members?.length, 1, "the answer is kept");
await cache.get("s1");
assert.equal(calls, 2, "default maxAgeMs 0 always asks the server again");
await cache.get("s1", { maxAgeMs: 60_000 });
assert.equal(calls, 2, "maxAgeMs answers from the kept list");
clock += 11 * 60 * 1000;
assert.equal(cache.peek("s1"), null, "a kept list older than 10 minutes is not shown");
await cache.get("s1");
cache.invalidate("s1");
assert.equal(cache.peek("s1"), null, "invalidate forgets the list");
const failing = createMembersCache(async () => {
  throw new Error("down");
});
await assert.rejects(() => failing.get("x"), /down/, "errors reach the caller");
assert.equal(failing.peek("x"), null, "an error keeps nothing");
await assert.rejects(() => failing.get("x"), /down/, "the failed flight is not reused");

let who = "a";
const scoped = createMembersCache(async (id) => ({ members: [{ userId: who, serverId: id }] }), { scope: () => who });
await scoped.get("s9");
assert.equal(scoped.peek("s9")?.members?.[0]?.userId, "a", "account a sees its own list");
who = "b";
assert.equal(scoped.peek("s9"), null, "account b never sees account a's kept list");

const here = dirname(fileURLToPath(import.meta.url));
const panel = readFileSync(join(here, "../components/servers/ServerMembersPanel.jsx"), "utf8");
assert.match(panel, /peekServerMembers\(server\.id\)/, "the member panel paints the kept list first");
const app = readFileSync(join(here, "../App.jsx"), "utf8");
const create = app.slice(app.indexOf("const handleCreateChannel = async"), app.indexOf("const handleUpdateChannel = async"));
assert.match(create, /channels\.some\(\(c\) => String\(c\.id\) === String\(channel\.id\)\)/, "a created channel is never listed twice (live event + answer)");
console.log("serverMembersCache.selftest: ok");
