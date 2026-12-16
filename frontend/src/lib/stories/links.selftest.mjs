import assert from "node:assert/strict";
import { storyIdFromSearch, storyNotificationTarget } from "./links.js";

assert.equal(storyIdFromSearch("?story=0b7c-11"), "0b7c-11");
assert.equal(storyIdFromSearch("?a=1&story=abc"), "abc");
assert.equal(storyIdFromSearch("?story=<script>"), null);
assert.equal(storyIdFromSearch(""), null);

assert.deepEqual(storyNotificationTarget({ type: "story_new", meta: { storyId: "s1", ownerId: "u1", fromId: "u1" } }), { kind: "viewer", userId: "u1", storyId: "s1" });
assert.deepEqual(storyNotificationTarget({ type: "story-new", storyId: "s1", ownerId: "u1" }), { kind: "viewer", userId: "u1", storyId: "s1" });
assert.deepEqual(storyNotificationTarget({ type: "story_reaction", meta: { storyId: "s1", ownerId: "me", fromId: "u2", reaction: "fire" } }), { kind: "dm", peerId: "u2", storyId: "s1" });
assert.deepEqual(storyNotificationTarget({ type: "story-reaction", storyId: "s1", fromId: "u2" }), { kind: "dm", peerId: "u2", storyId: "s1" });
assert.deepEqual(storyNotificationTarget({ type: "story_reply", meta: { storyId: "s1", fromId: "u3" } }), { kind: "dm", peerId: "u3", storyId: "s1" });
assert.deepEqual(storyNotificationTarget({ type: "story_mention", meta: { storyId: "s1", ownerId: "u1", fromId: "u1" } }), { kind: "viewer", userId: "u1", storyId: "s1" });
assert.deepEqual(storyNotificationTarget({ type: "story-mention", storyId: "s1", ownerId: "u1" }), { kind: "viewer", userId: "u1", storyId: "s1" });
assert.equal(storyNotificationTarget({ type: "dm", fromId: "u2" }), null);
assert.equal(storyNotificationTarget({ type: "story_new", meta: {} }), null);
assert.equal(storyNotificationTarget(null), null);

console.log("stories links selftest ok");
