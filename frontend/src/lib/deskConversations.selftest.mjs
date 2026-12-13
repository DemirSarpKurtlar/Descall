// node src/lib/deskConversations.selftest.mjs
// Desktop nav draft A: one merged DM + group list, search, row previews, Alt+arrow steps.
import assert from "node:assert/strict";
import {
  DESK_FIRST_ROWS, convKey, mergeConversations, deskSearch, previewParts, formatVoiceDuration,
  callCount, stepIndex, visibleLimit, groupInitialsOf, conversationName,
} from "./deskConversations.js";
import { reduceTyping, reduceCall, emptyDeskLive } from "./deskLiveModel.js";

const T = (min) => new Date(Date.UTC(2026, 11, 13, 12, 0) - min * 60000).toISOString();

// --- merge: pinned first, then newest activity; each input keeps its own order ---
const dms = [
  { id: "mert", username: "mert", displayName: "Mert Aydın", pinned: true, pinnedAt: T(500), lastActivity: T(3) },
  { id: "zey", username: "zeynep", displayName: "Zeynep", lastActivity: T(1) },
  { id: "can", username: "can", lastActivity: T(40) },
  { id: "ilk", username: "ilknur", displayName: "İlknur Işık", lastActivity: T(40) },
];
const groups = [
  { id: "aks", name: "Akşam Ekibi", lastActivity: T(2) },
  { id: "pin2", name: "Proje", pinned: true, pinnedAt: T(100), lastActivity: T(900) },
  { id: "mut", name: "Okul", muted: true, lastActivity: T(40) },
];
// groups arrive sorted by the app too (pinned first)
const groupsSorted = [groups[1], groups[0], groups[2]];
const merged = mergeConversations(dms, groupsSorted);
assert.deepEqual(merged.map((r) => r.key), [
  "group:pin2", // pinned later than mert -> newer pin first
  "dm:mert",
  "dm:zey",
  "group:aks",
  "dm:can", // tie at T(40): DM first, then the DM list's own order
  "dm:ilk",
  "group:mut",
]);
assert.equal(convKey("dm", 5), "dm:5");
// a pinned DM without a known pin time vs a pinned group: latest activity decides
assert.deepEqual(
  mergeConversations([{ id: "d", pinned: true, lastActivity: T(1) }], [{ id: "g", pinned: true, pinnedAt: T(5), lastActivity: T(9) }]).map((r) => r.key),
  ["dm:d", "group:g"]
);
// stable: same input, same output
assert.deepEqual(mergeConversations(dms, groupsSorted).map((r) => r.key), merged.map((r) => r.key));
// junk tolerated
assert.deepEqual(mergeConversations(null, [null, { name: "x" }]), []);
assert.equal(conversationName(merged[1]), "Mert Aydın");
assert.equal(conversationName(merged[3]), "Akşam Ekibi");

// --- search: Turkish-insensitive, conversations, then friends without a DM, then servers ---
const friends = [
  { id: "mert", username: "mert", displayName: "Mert Aydın" },
  { id: "ipek", username: "ipek", displayName: "İpek Sarı" },
  { id: "ali", username: "ali" },
];
const servers = [{ id: "s1", name: "Işık Kulübü" }, { id: "s2", name: "Oyun", nameLocalized: "Games" }];
let res = deskSearch({ conversations: merged, friends, servers, query: "ISIK" });
assert.deepEqual(res.map((r) => r.key), ["dm:ilk", "server:s1"]);
res = deskSearch({ conversations: merged, friends, servers, query: "ipek" });
assert.deepEqual(res.map((r) => r.type), ["friend"]);
res = deskSearch({ conversations: merged, friends, servers, query: "mert" });
assert.deepEqual(res.map((r) => r.key), ["dm:mert"], "a friend with a DM is not listed twice");
res = deskSearch({ conversations: merged, friends, servers, query: "  @akşam " });
assert.deepEqual(res.map((r) => r.key), ["group:aks"]);
res = deskSearch({ conversations: merged, friends, servers, query: "games" });
assert.deepEqual(res.map((r) => r.key), ["server:s2"]);
assert.deepEqual(deskSearch({ conversations: merged, query: "   " }), []);

// --- previews ---
const labels = { photo: "Fotoğraf", voice: "Sesli mesaj", file: "Dosya", call: "Arama" };
assert.deepEqual(previewParts("\u{1F4F7} Photo", { labels }), { kind: "photo", sender: "", body: "" });
assert.deepEqual(previewParts("Fotoğraf", { labels }), { kind: "photo", sender: "", body: "" });
assert.deepEqual(previewParts("__voice__:24", { labels }), { kind: "voice", duration: "0:24", sender: "", body: "" });
assert.deepEqual(previewParts("Sesli mesaj · 1:05", { labels }), { kind: "voice", duration: "1:05", sender: "", body: "" });
assert.deepEqual(previewParts("Ece: Fotoğraf", { group: true, labels }), { kind: "photo", sender: "Ece", body: "" });
assert.deepEqual(previewParts("Ece: saat 9 da?", { group: true, labels }), { kind: "text", sender: "Ece", body: "saat 9 da?" });
assert.deepEqual(previewParts("Ece: saat 9 da?", { labels }), { kind: "text", sender: "", body: "Ece: saat 9 da?" });
assert.equal(previewParts("", { labels }).kind, "empty");
assert.equal(previewParts("\u{1F4DE} Call", { labels }).kind, "call");
assert.equal(formatVoiceDuration(65.4), "1:05");
assert.equal(formatVoiceDuration(-3), "0:00");

// --- call counts ---
assert.deepEqual(callCount(3, 5), { n: 3, m: 5 });
assert.deepEqual(callCount(3, 0), { n: 3, m: null });
assert.equal(callCount(0, 5), null);

// --- Alt+Up/Down over the ONE list ---
const unread = new Set(["group:pin2", "group:mut"]);
const isUnread = (r) => unread.has(r.key);
assert.equal(stepIndex(merged, "dm:zey", 1), 3);
assert.equal(stepIndex(merged, "dm:zey", -1), 1);
assert.equal(stepIndex(merged, "group:mut", 1), -1, "stops at the end");
assert.equal(stepIndex(merged, null, 1), 0);
assert.equal(stepIndex(merged, null, -1), merged.length - 1);
assert.equal(stepIndex(merged, "dm:mert", 1, { unreadOnly: true, isUnread }), 6);
assert.equal(stepIndex(merged, "dm:mert", -1, { unreadOnly: true, isUnread }), 0);
assert.equal(stepIndex([], "x", 1), -1);

// --- incremental rendering keeps the open row in ---
assert.equal(visibleLimit(300, DESK_FIRST_ROWS), 60);
assert.equal(visibleLimit(30, DESK_FIRST_ROWS), 30);
assert.equal(visibleLimit(300, 60, 120), 131);
assert.equal(visibleLimit(300, 60, 10), 60);

assert.equal(groupInitialsOf("akşam ekibi", (s) => s.toLocaleUpperCase("tr")), "AE");
assert.equal(groupInitialsOf("İz"), "İZ");

// --- live typing / call reducers ---
let s = emptyDeskLive();
s = reduceTyping(s, { context: "dm", fromUser: { id: "zey" }, typing: true }, "me");
assert.deepEqual([...s.typing["dm:zey"]], ["zey"]);
const same = reduceTyping(s, { context: "dm", fromUser: { id: "zey" }, typing: true }, "me");
assert.equal(same, s, "no change, same object");
s = reduceTyping(s, { context: "group", groupId: "aks", fromUser: { id: "ece" }, typing: true }, "me");
s = reduceTyping(s, { context: "group", groupId: "aks", fromUser: { id: "me" }, typing: true }, "me");
assert.deepEqual([...s.typing["group:aks"]], ["ece"], "own typing ignored");
s = reduceTyping(s, { context: "dm", fromUser: { id: "zey" }, typing: false }, "me");
assert.equal(s.typing["dm:zey"], undefined);
s = reduceCall(s, "aks", 3);
assert.equal(s.calls.aks, 3);
s = reduceCall(s, "aks", 0);
assert.equal(s.calls.aks, undefined);

console.log("deskConversations selftest: ok");
