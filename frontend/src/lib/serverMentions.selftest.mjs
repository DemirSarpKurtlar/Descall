/**
 * Run: node frontend/src/lib/serverMentions.selftest.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  clearChannelMentions,
  mentionsForChannel,
  mentionsForServer,
  noteServerMention,
  resetServerMentions,
  serverMentionsVersion,
  subscribeServerMentions,
  syncServerMentions,
} from "./serverMentions.js";

const root = dirname(fileURLToPath(import.meta.url));

resetServerMentions();
let calls = 0;
const off = subscribeServerMentions(() => { calls += 1; });

// Counting and dedupe by message id (mention:received + the notify card of the same ping).
assert.equal(noteServerMention({ serverId: "s1", channelId: "c1", messageId: "m1" }), true);
assert.equal(noteServerMention({ serverId: "s1", channelId: "c1", messageId: "m1" }), false);
noteServerMention({ serverId: "s1", channelId: "c1", messageId: "m2" });
noteServerMention({ serverId: "s1", channelId: "c2", messageId: "m3" });
noteServerMention({ serverId: "s2", channelId: "c9", messageId: "m4" });
assert.equal(mentionsForChannel("c1"), 2);
assert.equal(mentionsForChannel("c2"), 1);
assert.equal(mentionsForServer("s1"), 3);
assert.equal(mentionsForServer("s2"), 1);
assert.equal(mentionsForServer("nope"), 0);
assert.equal(calls, 4, "one notification per new mention");
assert.equal(serverMentionsVersion(), 4);

// Missing ids are ignored, numbers and strings are the same id.
assert.equal(noteServerMention({ serverId: "", channelId: "c1", messageId: "x" }), false);
assert.equal(noteServerMention({ serverId: "s1", channelId: null, messageId: "x" }), false);
noteServerMention({ serverId: 7, channelId: 70, messageId: 700 });
assert.equal(mentionsForChannel("70"), 1);
assert.equal(mentionsForServer("7"), 1);

// No message id: still counted (each one).
noteServerMention({ serverId: "s3", channelId: "c30" });
noteServerMention({ serverId: "s3", channelId: "c30" });
assert.equal(mentionsForChannel("c30"), 2);

// Opening the channel clears it.
assert.equal(syncServerMentions({ activeChannelId: "c1", channelUnread: { c1: 2 }, prevUnread: { c1: 2 } }), true);
assert.equal(mentionsForChannel("c1"), 0);
assert.equal(mentionsForServer("s1"), 1);
// A cleared message id never comes back (late duplicate socket event).
assert.equal(noteServerMention({ serverId: "s1", channelId: "c1", messageId: "m2" }), false);
assert.equal(mentionsForChannel("c1"), 0);

// Unread 0 that was never > 0 keeps the mention (bump may land a render later) ...
assert.equal(syncServerMentions({ activeChannelId: null, channelUnread: { c2: 0 }, prevUnread: {} }), false);
assert.equal(mentionsForChannel("c2"), 1);
// ... read elsewhere (count went from > 0 to 0) clears it.
assert.equal(syncServerMentions({ activeChannelId: null, channelUnread: { c2: 0 }, prevUnread: { c2: 3 } }), true);
assert.equal(mentionsForChannel("c2"), 0);
assert.equal(syncServerMentions({ activeChannelId: null, channelUnread: {}, prevUnread: { c9: 1 } }), true, "a missing count is 0");
assert.equal(mentionsForServer("s2"), 0);

assert.equal(clearChannelMentions("c30"), true);
assert.equal(clearChannelMentions("c30"), false);
off();
const before = calls;
noteServerMention({ serverId: "s1", channelId: "c5", messageId: "m9" });
assert.equal(calls, before, "unsubscribed listener is not called");

// Wiring: both socket paths feed the store, the rail and the channel rows read it.
const app = readFileSync(join(root, "../App.jsx"), "utf8");
assert.match(app, /noteServerMention\(\{ serverId, channelId, messageId \}\)/, "mention:received must note the mention");
const bind = readFileSync(join(root, "../socket/bindServerSocketHandlers.js"), "utf8");
assert.match(bind, /payload\.mentioned[\s\S]{0,200}noteServerMention/, "role / everyone pings (mentioned: true) must note the mention");
const sidebar = readFileSync(join(root, "../components/servers/ServersSidebar.jsx"), "utf8");
assert.match(sidebar, /syncServerMentions\(/, "the sidebar clears read channels");
assert.match(sidebar, /mentionsForChannel\(/, "channel rows show the mention count");

resetServerMentions();
console.log("serverMentions.selftest.mjs: ok");

// Server counter (server_channel_reads.mention_count) survives a restart.
{
  const M = await import("./serverMentions.js");
  M.resetServerMentions();
  M.seedServerMentions({ c1: 2, c2: 0, c9: 4 }, (cid) => (cid === "c9" ? null : "s1"));
  if (M.mentionsForChannel("c1") !== 2 || M.mentionsForServer("s1") !== 2) throw new Error("seed count");
  if (M.mentionsForChannel("c9") !== 0) throw new Error("unknown channel seeded");
  M.noteServerMention({ serverId: "s1", channelId: "c1", messageId: "live-1" });
  if (M.mentionsForChannel("c1") !== 3) throw new Error("live after seed");
  M.clearChannelMentions("c1");
  if (M.mentionsForServer("s1") !== 0) throw new Error("clear after seed");
  console.log("serverMentions seed: ok");
}
