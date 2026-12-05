// node src/lib/callsQuickDial.selftest.mjs
// Calls view quick dial: the strip is capped, the "{count} online" label is not
// (it read "12 online" with 200 friends online).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { quickDialFriends, QUICK_DIAL_MAX } from "./callsQuickDial.js";

const friends = Array.from({ length: 300 }, (_, i) => ({ id: `u${i}` }));
const status = (id) => {
  const n = Number(id.slice(1));
  return ["online", "idle", "offline", "dnd", "invisible", null][n % 6];
};

const r = quickDialFriends(friends, status);
assert.equal(r.onlineFriends.length, QUICK_DIAL_MAX, "strip capped");
assert.equal(r.onlineCount, 150, "label counts every reachable friend (online, idle, dnd)");
assert.ok(r.onlineFriends.every((f) => ["online", "idle", "dnd"].includes(status(f.id))));

const few = quickDialFriends(friends.slice(0, 4), status);
assert.equal(few.onlineFriends.length, 3);
assert.equal(few.onlineCount, 3);
assert.deepEqual(quickDialFriends(null, status), { onlineFriends: [], onlineCount: 0 });
assert.deepEqual(quickDialFriends([null, { id: null }], () => "online"), { onlineFriends: [], onlineCount: 0 });

const view = readFileSync(new URL("../components/calls/CallsView.jsx", import.meta.url), "utf8");
assert.match(view, /t\("\{count\} online", \{ count: onlineCount \}\)/, "CallsView label uses the uncapped count");
assert.doesNotMatch(view, /count: onlineFriends\.length/, "label must not use the capped strip length");

console.log("callsQuickDial selftest ok");
