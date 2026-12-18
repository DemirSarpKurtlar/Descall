/**
 * Run: node frontend/src/lib/deskRail.selftest.mjs
 */
import assert from "node:assert/strict";
import {
  RAIL_FOLDERS_KEY,
  badgeText,
  buildRailItems,
  folderTileState,
  onlineMemberCount,
  voiceMemberCount,
  railDropPlan,
  readOpenFolders,
  serverHasUnread,
  serverTileState,
  serversTabState,
  toggleFolder,
  writeOpenFolders,
} from "./deskRail.js";
import { todayOf } from "./serverEvents.js";

const ch = (id, type = "text") => ({ id, type });
const S = (id, folderId = null, channels = [ch(`${id}-t`)]) => ({ id, name: id, folderId, channels });

// Order: servers in their own order, a folder where its first server is, empty folders last.
const servers = [S("a"), S("b", "f1"), S("c"), S("d", "f1"), S("e", "ghost")];
const folders = [{ id: "f1", name: "Oyun", position: 0 }, { id: "f2", name: "Boş", position: 1 }];
const items = buildRailItems(servers, folders);
assert.deepEqual(items.map((i) => (i.kind === "folder" ? `F:${i.folder.id}` : i.server.id)), ["a", "F:f1", "c", "e", "F:f2"]);
assert.deepEqual(items[1].servers.map((s) => s.id), ["b", "d"]);
assert.deepEqual(items[4].servers, []);
assert.deepEqual(buildRailItems(null, null), []);

// Unread: text / announcement channels only, muted server never.
const srv = S("x", null, [ch("t1"), ch("v1", "voice"), ch("a1", "announcement")]);
assert.equal(serverHasUnread(srv, { v1: 4 }), false);
assert.equal(serverHasUnread(srv, { a1: 1 }), true);
assert.equal(serverHasUnread(srv, { t1: 2 }, true), false);
assert.deepEqual(serverTileState(srv, { channelUnread: { t1: 1 }, mentionsOf: () => 2 }), { unread: true, mentions: 2, muted: false });
// Discord: muted = no white dot, mentions stay red.
assert.deepEqual(serverTileState(srv, { channelUnread: { t1: 1 }, isMuted: () => true, mentionsOf: () => 2 }), { unread: false, mentions: 2, muted: true });
// A muted channel / category does not light the server; mentions still count.
assert.deepEqual(serverTileState(srv, { channelUnread: { t1: 1 }, channelMuted: (c) => c.id === "t1", mentionsOf: () => 1 }), { unread: false, mentions: 1, muted: false });
assert.equal(serverHasUnread(srv, { t1: 1, a1: 1 }, false, (c) => c.id === "t1"), true, "another channel still unread");
// "Hiçbiri": no red even with a stale local count.
assert.equal(serverTileState({ ...srv, notificationLevel: "muted" }, { channelUnread: { t1: 1 }, mentionsOf: () => 3 }).mentions, 0);
const fs = folderTileState([S("p", "f", [ch("p1")]), S("q", "f", [ch("q1")])], {
  channelUnread: { q1: 1 },
  mentionsOf: (sid) => (sid === "p" ? 2 : 3),
});
assert.deepEqual(fs, { unread: true, mentions: 5 });

// Sunucular tab (rules #19): red = mentions of every server; only unread = white dot.
assert.deepEqual(serversTabState([S("p", null, [ch("p1")]), S("q", null, [ch("q1")])], { channelUnread: { p1: 4 } }), { mentions: 0, dot: true });
assert.deepEqual(serversTabState([S("p", null, [ch("p1")]), S("q", null, [ch("q1")])], { channelUnread: { p1: 4 }, mentionsOf: (sid) => (sid === "q" ? 2 : 0) }), { mentions: 2, dot: false });
assert.deepEqual(serversTabState([S("p", null, [ch("p1")])], { channelUnread: { p1: 4 }, isMuted: () => true }), { mentions: 0, dot: false }, "muted server: nothing");

assert.equal(badgeText(0), "");
assert.equal(badgeText(7), "7");
assert.equal(badgeText(100), "99+");

// Open folders persist per device.
const store = new Map();
const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
assert.equal(readOpenFolders(storage).size, 0, "folders start closed");
const open = toggleFolder(readOpenFolders(storage), "f1");
writeOpenFolders(storage, open);
assert.ok(store.has(RAIL_FOLDERS_KEY));
assert.ok(readOpenFolders(storage).has("f1"));
assert.equal(toggleFolder(open, "f1").has("f1"), false);
assert.ok(open.has("f1"), "toggle never mutates");
assert.equal(readOpenFolders({ getItem: () => "{bad" }).size, 0);
assert.equal(readOpenFolders({ getItem: () => { throw new Error("blocked"); } }).size, 0);

// Drops.
assert.deepEqual(railDropPlan(servers, "a", { kind: "folder", folderId: "f1" }), { folderId: "f1", order: null });
assert.deepEqual(railDropPlan(servers, "b", { kind: "folder", folderId: "f1" }), { folderId: undefined, order: null });
let plan = railDropPlan(servers, "c", { kind: "server", serverId: "a" });
assert.equal(plan.folderId, undefined);
assert.deepEqual(plan.order.map((s) => s.id), ["c", "a", "b", "d", "e"]);
assert.deepEqual(plan.order.map((s) => s.listPosition), [0, 1, 2, 3, 4]);
plan = railDropPlan(servers, "a", { kind: "server", serverId: "d" });
assert.equal(plan.folderId, "f1", "dropping on a server in a folder joins that folder");
assert.equal(plan.order.find((s) => s.id === "a").folderId, "f1", "the order carries the new folder");
plan = railDropPlan(servers, "b", { kind: "server", serverId: "c" });
assert.equal(plan.folderId, null, "dropping on a loose server leaves the folder");
assert.equal(plan.order.find((s) => s.id === "b").folderId, null);
assert.deepEqual(railDropPlan(servers, "a", { kind: "server", serverId: "a" }), { folderId: undefined, order: null });
assert.deepEqual(railDropPlan(servers, "zz", { kind: "server", serverId: "a" }), { folderId: undefined, order: null });

// Online chip: me always, online / idle / dnd yes, invisible / offline no; unknown members = null.
assert.equal(onlineMemberCount(null, []), null);
assert.equal(
  onlineMemberCount(
    [{ userId: "me" }, { userId: "a" }, { userId: "b" }, { userId: "c" }, { userId: "d" }],
    [{ id: "a", status: "online" }, { id: "b", status: "idle" }, { id: "c", status: "invisible" }, { userId: "d", status: "dnd" }],
    "me"
  ),
  4
);
assert.equal(onlineMemberCount([{ userId: "x" }], { x: { id: "x", status: "offline" } }), 0);
assert.equal(voiceMemberCount({ v1: { members: [{}, {}] }, v2: { members: [{}] }, v3: {} }), 3);
assert.equal(voiceMemberCount(null), 0);

// "N bugün": scheduled events that start later today only.
{
  const now = new Date(2026, 11, 13, 12, 0, 0).getTime();
  const ev = (start, extra = {}) => ({ status: "scheduled", occurrence: { start: new Date(start).toISOString(), end: new Date(start + 3600e3).toISOString() }, ...extra });
  const evs = [
    ev(now + 2 * 3600e3),
    ev(new Date(2026, 11, 13, 23, 30).getTime()),
    ev(new Date(2026, 11, 14, 0, 30).getTime()),
    ev(now + 3600e3, { status: "cancelled" }),
  ];
  assert.equal(todayOf(evs, now), 2);
  assert.equal(todayOf([], now), 0);
}

console.log("deskRail.selftest.mjs: ok");
