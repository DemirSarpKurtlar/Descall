/**
 * Server indicators = Discord: the 19-row rules table of
 * descall-report/toplu-surum/22-bildirim-noktalari/RAPOR.md, one check per row, against the
 * real rules (lib/deskRail.js, lib/serverMentions.js, lib/navBadges.js, the mute caches) and the
 * backend push rules (backend/lib/serverMemberPrefs.js). ⚪ = white pill / dot, 🔴n = red count.
 * Run: node src/lib/serverIndicators.selftest.mjs
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const store = new Map();
globalThis.localStorage = { getItem: (k) => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: (k) => store.delete(k) };
globalThis.window = { dispatchEvent() {}, addEventListener() {}, removeEventListener() {}, setTimeout, clearTimeout, location: { hostname: "localhost", protocol: "http:", origin: "http://localhost", href: "http://localhost/" } };
globalThis.CustomEvent = class { constructor(type) { this.type = type; } };

const R = await import("./deskRail.js");
const M = await import("./serverMentions.js");
const NB = await import("./navBadges.js");
const CM = await import("./serverChannelMutes.js");
const MU = await import("../components/servers/hub/serverMute.js");
const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(import.meta.url);
const P = require("../../backend/lib/serverMemberPrefs.js");
const railCss = readFileSync(join(here, "../styles/desk-nav-rail.css"), "utf8");

const ch = (id, type = "text", parentId = null) => ({ id, type, parentId });
const srv = (id, level = "all", channels = [ch(`${id}-g`), ch(`${id}-k`)]) => ({ id, notificationLevel: level, channels });
const opts = (unread = {}) => ({
  channelUnread: unread,
  isMuted: (sid) => MU.isServerMuted(sid),
  mentionsOf: M.mentionsForServer,
  channelMuted: (c) => CM.isChannelEffectivelyMuted(c.id, c.parentId ?? null),
});
const tile = (s, unread) => R.serverTileState(s, opts(unread));
const pref = (o = {}) => ({ level: "all", mutedUntilMs: null, suppressEveryone: false, suppressRoles: false, ...o });
const reset = () => { M.resetServerMentions(); store.clear(); };
const rows = [];
const row = (n, label, fn) => { reset(); fn(); rows.push(n); };

row(1, "nothing unread", () => {
  assert.deepEqual(tile(srv("a"), {}), { unread: false, mentions: 0, muted: false });
  assert.deepEqual(R.channelRowState({}), { unread: false, mentions: 0 });
});
row(2, "unread message, no mention: ⚪ tile + bold row with pill", () => {
  assert.deepEqual(tile(srv("a"), { "a-g": 3 }), { unread: true, mentions: 0, muted: false });
  assert.deepEqual(R.channelRowState({ unread: 3 }), { unread: true, mentions: 0 });
  assert.deepEqual(R.plainMessageEffects({ level: "all" }), { unread: true, sound: true, card: true });
});
row(3, "1 mention: ⚪ + 🔴1", () => {
  M.noteServerMention({ serverId: "a", channelId: "a-g", messageId: "m1" });
  assert.deepEqual(tile(srv("a"), { "a-g": 1 }), { unread: true, mentions: 1, muted: false });
  assert.equal(R.channelRowState({ unread: 1, mentions: M.mentionsForChannel("a-g") }).mentions, 1);
  assert.equal(P.dropsMentions(pref()), false, "mention push");
});
row(4, "9 / 120 mentions: 🔴9 / 🔴99+", () => {
  M.seedServerMentions({ "a-g": 9, "b-g": 120 }, (c) => c.split("-")[0]);
  assert.equal(R.badgeText(tile(srv("a"), {}).mentions), "9");
  assert.equal(R.badgeText(tile(srv("b"), {}).mentions), "99+");
});
row(5, "level 'Sadece @bahsetmeler', plain message: ⚪, no sound", () => {
  assert.equal(tile(srv("a", "mentions"), { "a-g": 1 }).unread, true);
  assert.deepEqual(R.plainMessageEffects({ level: "mentions" }), { unread: true, sound: false, card: false });
  assert.equal(P.wantsPlainPush(pref({ level: "mentions" })), false);
});
row(6, "level 'Hiçbiri', plain message: ⚪, nothing else", () => {
  assert.equal(tile(srv("a", "muted"), { "a-g": 1 }).unread, true);
  assert.deepEqual(R.plainMessageEffects({ level: "muted" }), { unread: true, sound: false, card: false });
});
row(7, "level 'Hiçbiri', mention: ⚪ but no 🔴, no push", () => {
  M.noteServerMention({ serverId: "a", channelId: "a-g", messageId: "m7" }); // a stale local count
  assert.deepEqual(tile(srv("a", "muted"), { "a-g": 1 }), { unread: true, mentions: 0, muted: false });
  assert.equal(P.dropsMentions(pref({ level: "muted" })), true);
});
row(8, "server muted, plain message: nothing on the tile, no sound / push", () => {
  MU.setAccountMute("a", "forever");
  assert.deepEqual(tile(srv("a"), { "a-g": 5 }), { unread: false, mentions: 0, muted: true });
  assert.equal(R.effectiveServerLevel("all", true), "mentions");
  assert.deepEqual(R.plainMessageEffects({ level: R.effectiveServerLevel("all", true) }), { unread: true, sound: false, card: false }, "the channel itself still gets its dot inside the server");
  assert.equal(P.wantsPlainPush(pref({ mutedUntilMs: Infinity })), false);
});
row(9, "server muted, mention: 🔴 stays, ⚪ hidden, mention push", () => {
  MU.setAccountMute("a", "forever");
  M.noteServerMention({ serverId: "a", channelId: "a-g", messageId: "m9" });
  assert.deepEqual(tile(srv("a"), { "a-g": 5 }), { unread: false, mentions: 1, muted: true });
  assert.equal(P.dropsMentions(pref({ mutedUntilMs: Infinity })), false);
});
row(10, "channel muted, plain message: the channel does not count", () => {
  CM.setChannelMuted("a-g", true);
  assert.equal(tile(srv("a"), { "a-g": 4 }).unread, false);
  assert.deepEqual(R.channelRowState({ unread: 4, muted: true }), { unread: false, mentions: 0 });
  assert.deepEqual(R.plainMessageEffects({ channelMuted: true }), { unread: false, sound: false, card: false });
  assert.equal(P.wantsPlainPush(pref(), { channelMuted: true }), false);
});
row(11, "channel / category muted, mention: 🔴 + push", () => {
  CM.setChannelMuted("cat", true);
  const s = srv("a", "all", [ch("cat", "category"), ch("a-g", "text", "cat")]);
  M.noteServerMention({ serverId: "a", channelId: "a-g", messageId: "m11" });
  assert.equal(CM.isChannelEffectivelyMuted("a-g", "cat"), true, "category mutes its channels");
  assert.deepEqual(tile(s, { "a-g": 2 }), { unread: false, mentions: 1, muted: false });
  assert.deepEqual(R.channelRowState({ unread: 2, mentions: 1, muted: true }), { unread: false, mentions: 1 });
  assert.equal(P.dropsMentions(pref()), false);
});
row(12, "open server: 36 px blue pill; the open channel clears", () => {
  assert.match(railCss, /\.dnav-ri\.is-act::before \{\s*height: 36px;\s*background: var\(--dnav-brand-hi\);/);
  M.noteServerMention({ serverId: "a", channelId: "a-g", messageId: "m12" });
  M.syncServerMentions({ activeChannelId: "a-g", channelUnread: {} });
  assert.equal(M.mentionsForChannel("a-g"), 0);
  assert.deepEqual(R.channelRowState({ unread: 3, active: true }), { unread: false, mentions: 0 });
});
row(13, "hover: pill 20 px (hover pointers only)", () => {
  assert.match(railCss, /@media \(hover: hover\) and \(pointer: fine\)[\s\S]*?\.dnav-ri:not\(\.is-act\)\.is-dot:hover::before \{\s*height: 20px;/);
  assert.match(railCss, /\.dnav-ri\.is-dot::before \{\s*height: 8px;/);
});
row(14, "closed folder: any ⚪ → ⚪, 🔴 = sum", () => {
  M.seedServerMentions({ "p-g": 2, "q-g": 3 }, (c) => c.split("-")[0]);
  assert.deepEqual(R.folderTileState([srv("p"), srv("q"), srv("r")], opts({ "r-k": 1 })), { unread: true, mentions: 5 });
});
row(15, "open folder: every server its own state", () => {
  M.seedServerMentions({ "p-g": 2 }, (c) => c.split("-")[0]);
  assert.equal(tile(srv("p"), {}).mentions, 2);
  assert.equal(tile(srv("q"), {}).mentions, 0);
});
row(16, "read (here, 'Okundu', another device): ⚪ and 🔴 go at once", () => {
  M.noteServerMention({ serverId: "a", channelId: "a-g", messageId: "m16" });
  assert.equal(M.clearChannelMentions("a-g"), true, "server:channel:read from another device");
  assert.equal(tile(srv("a"), {}).mentions, 0);
  M.noteServerMention({ serverId: "a", channelId: "a-g", messageId: "m16b" });
  M.syncServerMentions({ channelUnread: { "a-g": 0 }, prevUnread: { "a-g": 2 } });
  assert.equal(M.mentionsForChannel("a-g"), 0, "unread went to 0 elsewhere");
});
row(17, "mention while the app was closed: 🔴 after start", () => {
  M.seedServerMentions({ "a-g": 1 }, () => "a");
  assert.equal(tile(srv("a"), { "a-g": 1 }).mentions, 1);
});
row(18, "DM / group: the Mesajlar tile keeps the DM count", () => {
  assert.equal(NB.buildNavBadges({ dmUnread: { u: 2 }, groupUnread: { g: 2 } }).chat, 2);
  const rail = readFileSync(join(here, "../components/layout/desknav/DeskServerRail.jsx"), "utf8");
  assert.ok(rail.includes("homeBadge > 0 ? <BumpBadge className=\"dnav-bdg\""));
});
row(19, "Sunucular tab: 🔴 = total mentions, only ⚪ → small white dot", () => {
  const list = [srv("a"), srv("b")];
  assert.deepEqual(R.serversTabState(list, opts({ "a-g": 7 })), { mentions: 0, dot: true });
  assert.equal(NB.buildNavBadges({ channelUnread: { "a-g": 7 }, serversTab: R.serversTabState(list, opts({ "a-g": 7 })) }).servers, 0, "no red number per message");
  M.noteServerMention({ serverId: "b", channelId: "b-g", messageId: "m19" });
  assert.deepEqual(R.serversTabState(list, opts({ "a-g": 7 })), { mentions: 1, dot: false });
});

assert.deepEqual(rows, Array.from({ length: 19 }, (_, i) => i + 1), "every row of the table checked");
console.log("serverIndicators.selftest: 19/19 rules ok");
