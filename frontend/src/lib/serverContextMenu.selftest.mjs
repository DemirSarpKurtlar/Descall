// Server list context menus: items per permission of THAT server, sections, submenus.
// Run: node src/lib/serverContextMenu.selftest.mjs
import assert from "node:assert/strict";
import {
  buildServerMenu, buildFolderMenu, buildCategoryMenu, serverMenuCaps, menuIds, tidySeparators,
  unreadChannelsOf, notificationLevelOf, SERVER_MUTE_OPTIONS,
} from "./serverContextMenu.js";
import { placeSubmenu } from "./contextMenuPlacement.js";

const flags = (...keys) => ({ myPermissions: { flags: Object.fromEntries(keys.map((k) => [k, true])) } });
const member = { id: "s1", name: "Oyun", ...flags("VIEW_CHANNEL", "SEND_MESSAGES") };
const ids = (list) => menuIds(list);
const top = (list) => list.filter((x) => x !== "-").map((x) => x.id);

// Plain member: no management items, no delete; always notifications / mute / folder / read / id / leave
// (server menu v2 order, shared by the header menu and the right-click menu).
let m = buildServerMenu({ server: member, folders: [] });
assert.deepEqual(top(m), ["notifications", "mute", "moveToFolder", "markRead", "copyId", "leave"]);
assert.equal(m.find((x) => x.id === "markRead").disabled, true, "nothing unread → disabled");
assert.equal(m.at(-1).id, "leave");
assert.ok(m.at(-1).danger);

// Permissions not loaded (myPermissions null): fail closed like a plain member.
m = buildServerMenu({ server: { id: "s2", myPermissions: null } });
assert.deepEqual(top(m), ["notifications", "mute", "moveToFolder", "markRead", "copyId", "leave"]);

// Each permission unlocks exactly its own item.
const only = (perm) => top(buildServerMenu({ server: { id: "x", ...flags(perm) } }));
assert.ok(only("CREATE_INSTANT_INVITE").includes("invite") && !only("CREATE_INSTANT_INVITE").includes("settings"));
assert.ok(only("MANAGE_GUILD").includes("settings") && !only("MANAGE_GUILD").includes("createChannel"));
assert.deepEqual(only("MANAGE_CHANNELS").filter((x) => x.startsWith("create")), ["createChannel", "createCategory"]);
assert.ok(only("CHANGE_NICKNAME").includes("nickname"));
assert.ok(only("MANAGE_NICKNAMES").includes("nickname"));
assert.ok(!only("CHANGE_NICKNAME").includes("delete"));
assert.ok(!only("CHANGE_NICKNAME").includes("settings"), "a nickname alone opens no settings page");
// Server Settings shows when any settings page opens (a moderator with only bans gets it).
for (const perm of ["MANAGE_ROLES", "BAN_MEMBERS", "VIEW_AUDIT_LOG", "MANAGE_EMOJIS_AND_STICKERS"]) assert.ok(only(perm).includes("settings"), `${perm} opens settings`);
assert.ok(!only("CREATE_INSTANT_INVITE").includes("settings"), "invite alone is the menu row, not settings");
// Channels are a settings page only in the hub (desktop manages them in the channel list).
assert.ok(!only("MANAGE_CHANNELS").includes("settings"));
assert.ok(top(buildServerMenu({ server: { id: "x", ...flags("MANAGE_CHANNELS") }, platform: "hub" })).includes("settings"));
// "Etkinlik oluştur": events are on (4.4.12); CREATE_EVENTS or MANAGE_EVENTS, hidden with the flag off.
assert.ok(only("CREATE_EVENTS").includes("createEvent"), "events are on by default");
assert.ok(!top(buildServerMenu({ server: { id: "x", ...flags("CREATE_EVENTS") }, eventsEnabled: false })).includes("createEvent"), "flag off hides it");
const ev = (perm) => top(buildServerMenu({ server: { id: "x", ...flags(perm) }, eventsEnabled: true }));
assert.ok(ev("CREATE_EVENTS").includes("createEvent") && ev("MANAGE_EVENTS").includes("createEvent"));
assert.ok(!ev("SEND_MESSAGES").includes("createEvent"));
assert.ok(top(buildServerMenu({ server: { id: "o", isOwner: true }, eventsEnabled: true })).includes("createEvent"));

// ADMINISTRATOR: the whole menu (invite first, in the brand colour).
m = buildServerMenu({ server: { id: "a", ...flags("ADMINISTRATOR") }, unread: 3 });
assert.deepEqual(top(m), ["invite", "settings", "createChannel", "createCategory", "createEvent", "notifications", "mute", "nickname", "moveToFolder", "markRead", "copyId", "leave"]);
assert.equal(m.find((x) => x.id === "markRead").disabled, false);
// "Kurallar" (rules screening): every member, once the server has rules; right after the create rows.
assert.ok(!top(m).includes("rules"), "no rules, no Kurallar row");
const ruled = (perm) => top(buildServerMenu({ server: { id: "r", rules: [{ id: "r001", title: "Be kind", detail: "" }], ...flags(perm) } }));
assert.ok(ruled("SEND_MESSAGES").includes("rules"), "a plain member reads the rules from the menu");
assert.ok(ruled("ADMINISTRATOR").indexOf("rules") === ruled("ADMINISTRATOR").indexOf("createEvent") + 1);
assert.ok(top(buildServerMenu({ server: { id: "t", rulesText: "1. Be kind" } })).includes("rules"), "legacy rules text counts");
assert.ok(m[0].accent, "Kişi davet et is the brand row");

// Owner: everything; "Sunucuyu sil" lives in Server Settings now, leave stays red at the bottom.
m = buildServerMenu({ server: { id: "o", isOwner: true, myPermissions: null } });
assert.equal(m.at(-1).id, "leave");
assert.ok(m.at(-1).danger);
assert.ok(!top(m).includes("delete"), "delete moved to Server Settings");
assert.equal(m.at(-2), "-", "leave sits behind a separator");
assert.ok(serverMenuCaps({ isOwner: true }).delete);
assert.ok(!serverMenuCaps({ ...flags("ADMINISTRATOR") }).delete);

// Separators: never first, last or doubled.
for (const list of [buildServerMenu({ server: member }), buildServerMenu({ server: { id: "o", isOwner: true } })]) {
  assert.notEqual(list[0], "-");
  assert.notEqual(list.at(-1), "-");
  list.forEach((x, i) => assert.ok(!(x === "-" && list[i + 1] === "-"), "no doubled separator"));
}
assert.deepEqual(tidySeparators(["-", null, { id: "a" }, "-", "-", { id: "b" }, "-"]), [{ id: "a" }, "-", { id: "b" }]);

// Mute submenu: 15 min / 1 h / 8 h / 24 h / until turned back on.
m = buildServerMenu({ server: member });
const mute = m.find((x) => x.id === "mute");
assert.deepEqual(mute.submenu.map((x) => x.value), ["m15", "h1", "h8", "h24", "forever"]);
assert.deepEqual(SERVER_MUTE_OPTIONS.map((o) => o.ms), [900_000, 3_600_000, 28_800_000, 86_400_000, null]);
// Muted: "Sesi aç" with the end time instead of the submenu.
m = buildServerMenu({ server: member, mute: { until: 1_700_000_000_000, prevLevel: "all" } });
const un = m.find((x) => x.id === "unmute");
assert.ok(un && !un.submenu && un.hint === "srvmenu.mutedUntil" && un.hintVars.until === 1_700_000_000_000);
assert.ok(!m.some((x) => x.id === "mute"));
assert.equal(buildServerMenu({ server: member, mute: { until: null } }).find((x) => x.id === "unmute").hint, "srvmenu.mutedForever");

// Notification levels with the current one checked.
m = buildServerMenu({ server: { ...member, notificationLevel: "mentions" } });
const nt = m.find((x) => x.id === "notifications");
assert.deepEqual(nt.submenu.map((x) => [x.value, x.checked]), [["all", false], ["mentions", true], ["muted", false]]);
assert.equal(nt.hint, "srvmenu.lvlMentions");
assert.equal(notificationLevelOf({ notificationLevel: "weird" }), "all");

// Folder submenu: folders (current checked), no folder, separator, new folder.
const folders = [{ id: 7, name: "Oyun" }, { id: 8, name: "Okul" }];
m = buildServerMenu({ server: { ...member, folderId: "8" }, folders });
const fold = m.find((x) => x.id === "moveToFolder");
assert.deepEqual(fold.submenu.map((x) => (x === "-" ? "-" : `${x.value}:${Boolean(x.checked)}`)), ["7:false", "8:true", "null:false", "-", "new:false"]);
assert.equal(fold.submenu[0].text, "Oyun", "folder names are shown as written");
m = buildServerMenu({ server: member, folders });
assert.equal(m.find((x) => x.id === "moveToFolder").submenu.find((x) => x.id === "folder:none").checked, true);
// A folder id that is not in the list (deleted elsewhere) reads as "no folder".
m = buildServerMenu({ server: { ...member, folderId: "99" }, folders });
assert.equal(m.find((x) => x.id === "moveToFolder").submenu.find((x) => x.id === "folder:none").checked, true);

// Nickname row shows the current nickname instead of the "Takma ad" hint.
m = buildServerMenu({ server: { ...member, ...flags("CHANGE_NICKNAME"), nickname: "Kaptan" } });
assert.equal(m.find((x) => x.id === "nickname").hintText, "Kaptan");
assert.equal(m.find((x) => x.id === "nickname").hint, undefined);

// Every row has an icon (owner rule: icon on every row, no emoji).
const everyIcon = (list) => list.every((x) => x === "-" || (typeof x.icon === "string" && x.icon && (!x.submenu || everyIcon(x.submenu))));
assert.ok(everyIcon(buildServerMenu({ server: { id: "o", isOwner: true }, folders })));
assert.ok(everyIcon(buildFolderMenu({ folder: { id: 1 }, count: 2 })));
assert.ok(everyIcon(buildCategoryMenu({ category: { id: 1 }, caps: { manageChannels: true, manageRoles: true } })));
assert.ok(ids(buildServerMenu({ server: member, folders })).includes("moveToFolder>folder:new"));

// Unread: text + announcement channels only.
const sv = { channels: [{ id: "a", type: "text" }, { id: "b", type: "voice" }, { id: "c", type: "announcement" }, { id: "d", type: "text" }] };
assert.deepEqual(unreadChannelsOf(sv, { a: 2, b: 5, c: 1, d: 0 }), ["a", "c"]);

// Mention filters (account prefs, 20261218n): only when the backend reports them, not under "Hiçbiri".
{
  const withPrefs = { id: "p1", notificationLevel: "all", suppressEveryone: true, suppressRoles: false };
  const notif = buildServerMenu({ server: withPrefs }).find((x) => x !== "-" && x.id === "notifications");
  const subIds = notif.submenu.filter((x) => x !== "-").map((x) => x.id);
  assert.deepEqual(subIds, ["level:all", "level:mentions", "level:muted", "suppress:suppressEveryone", "suppress:suppressRoles"]);
  assert.equal(notif.submenu.find((x) => x.id === "suppress:suppressEveryone").checked, true);
  assert.equal(notif.submenu.find((x) => x.id === "suppress:suppressRoles").checked, false);
  assert.equal(notif.submenu.find((x) => x.id === "suppress:suppressRoles").label, "snf.suppressRoles");
  const old = buildServerMenu({ server: { id: "p2", notificationLevel: "all" } }).find((x) => x !== "-" && x.id === "notifications");
  assert.equal(old.submenu.filter((x) => x !== "-").length, 3, "old backend: levels only");
  const none = buildServerMenu({ server: { ...withPrefs, notificationLevel: "muted" } }).find((x) => x !== "-" && x.id === "notifications");
  assert.equal(none.submenu.filter((x) => x !== "-").length, 3, "Hiçbiri: nothing to suppress");
}

// Folder menu.
let f = buildFolderMenu({ folder: { id: 1 }, collapsed: false, count: 3, allMuted: false, anyUnread: false });
assert.deepEqual(top(f), ["toggle", "markAllRead", "muteAll", "rename", "deleteFolder"]);
assert.equal(f[0].label, "srvmenu.collapseFolder");
assert.equal(f.find((x) => x.id === "markAllRead").disabled, true);
f = buildFolderMenu({ folder: { id: 1 }, collapsed: true, count: 3, allMuted: true, anyUnread: true });
assert.equal(f[0].label, "srvmenu.expandFolder");
assert.ok(top(f).includes("unmuteAll"));
assert.ok(!top(buildFolderMenu({ folder: { id: 1 }, count: 0 })).includes("muteAll"), "an empty folder has nothing to mute");
assert.ok(f.at(-1).danger);

// Category menu: everyone can collapse / mark read; management by permission.
// Discord: every member can mute a category (its channels lose the white dot, mentions stay).
assert.deepEqual(top(buildCategoryMenu({ category: { id: 1 } })), ["markRead", "toggle", "muteCategory"]);
assert.deepEqual(top(buildCategoryMenu({ category: { id: 1 }, muted: true })), ["markRead", "toggle", "unmuteCategory"]);
assert.deepEqual(top(buildCategoryMenu({ category: { id: 1 }, caps: { manageRoles: true } })), ["markRead", "toggle", "muteCategory", "access"]);
const c = buildCategoryMenu({ category: { id: 1 }, caps: { manageChannels: true, manageRoles: true }, unread: 2 });
assert.deepEqual(top(c), ["markRead", "toggle", "muteCategory", "createChannel", "access", "edit", "deleteCategory"]);
assert.ok(c.at(-1).danger && c.at(-2) === "-");

// Side submenu placement: right of the menu, else left, else clamped; row-aligned.
let p = placeSubmenu({ menuRect: { left: 100, right: 340, top: 100 }, rowRect: { top: 180 }, width: 200, height: 220, viewportWidth: 1280, viewportHeight: 800 });
assert.deepEqual([p.left, p.top, p.side], [336, 174, "right"]);
p = placeSubmenu({ menuRect: { left: 1000, right: 1240, top: 100 }, rowRect: { top: 180 }, width: 200, height: 220, viewportWidth: 1280, viewportHeight: 800 });
assert.deepEqual([p.left, p.side], [804, "left"]);
p = placeSubmenu({ menuRect: { left: 100, right: 340 }, rowRect: { top: 700 }, width: 200, height: 220, viewportWidth: 1280, viewportHeight: 800 });
assert.equal(p.top, 800 - 8 - 220, "bottom edge: shifted up to fit");
// Narrow window: neither side fits → clamped inside.
p = placeSubmenu({ menuRect: { left: 40, right: 280 }, rowRect: { top: 50 }, width: 260, height: 900, viewportWidth: 320, viewportHeight: 600 });
assert.ok(p.left >= 8 && p.left + 260 <= 312 && p.top === 8 && p.maxHeight === 584, JSON.stringify(p));

console.log("serverContextMenu selftest ok");
