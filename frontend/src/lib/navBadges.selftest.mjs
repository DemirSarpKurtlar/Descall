// Owner report (Dec 2026, "gelen arkadaş isteklerinin simgesi burda kırmızı 1 olarak
// gözükmüyor diğer kısımlarda olduğu gibi"): the desktop rail's Arkadaşlar icon had
// no count, only the iPhone tab bar did. One badge map now feeds every nav surface.
// Run: node src/lib/navBadges.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { badgeLabel, buildNavBadges, pendingFriendBadge } from "./navBadges.js";

// Counts.
assert.equal(pendingFriendBadge({ friendRequests: [{ id: "a" }], messageRequests: [] }), 1, "one incoming friend request = 1");
assert.equal(pendingFriendBadge({ friendRequests: [{ id: "a" }], messageRequests: [{ id: "b" }, { id: "c" }] }), 3, "message requests count too, like the Arkadaşlar header");
assert.equal(pendingFriendBadge({}), 0);
assert.equal(pendingFriendBadge({ friendRequests: null, messageRequests: "x" }), 0, "junk is zero");

const badges = buildNavBadges({
  dmUnread: { a: 2, b: 0, c: -1, d: "3" },
  groupUnread: { g: 1 },
  channelUnread: {},
  pendingFriends: 1,
});
assert.deepEqual(badges, { chat: 5, groups: 1, servers: 0, serversDot: false, friends: 1 }, "friends is in the shared map");
// Discord (rules #19): with the servers tab state, red = mentions only, plain unread = white dot.
assert.equal(buildNavBadges({ channelUnread: { c1: 40 }, serversTab: { mentions: 0, dot: true } }).servers, 0, "no red number for plain messages");
assert.equal(buildNavBadges({ channelUnread: { c1: 40 }, serversTab: { mentions: 0, dot: true } }).serversDot, true);
assert.equal(buildNavBadges({ channelUnread: { c1: 40 }, serversTab: { mentions: 3, dot: false } }).servers, 3);
assert.equal(buildNavBadges({ channelUnread: { c1: 40 } }).servers, 40, "old callers keep the unread sum");
assert.equal(buildNavBadges({}).friends, 0, "no requests, no badge");
assert.equal(buildNavBadges({ pendingFriends: -2 }).friends, 0);

assert.equal(badgeLabel(0), "");
assert.equal(badgeLabel(1), "1");
assert.equal(badgeLabel(99), "99");
assert.equal(badgeLabel(100), "99+");
assert.equal(badgeLabel("x"), "");

// Wiring: every nav surface gets the same map (the rail used to get one without friends).
const here = dirname(fileURLToPath(import.meta.url));
const layout = readFileSync(join(here, "../components/layout/AppLayout.jsx"), "utf8");
assert.ok(layout.includes("pendingFriendBadge({ friendRequests, messageRequests })"), "AppLayout counts incoming friend + message requests");
assert.ok(/buildNavBadges\(\{[^}]*pendingFriends: pendingFriendCount/.test(layout), "AppLayout builds the shared map with the friends count");
const navRail = layout.slice(layout.indexOf("<NavigationRail"), layout.indexOf("/>", layout.indexOf("<NavigationRail")));
assert.ok(navRail.includes("badges={navBadges}"), "the desktop rail gets the map with friends");
const tabBar = layout.slice(layout.indexOf("<GlassTabBar"), layout.indexOf("/>", layout.indexOf("<GlassTabBar")));
assert.ok(tabBar.includes("badges={navBadges}"), "the glass tab bar gets the same map");
assert.ok(/useNativeGlassTabBar\(\{[\s\S]*?badges: nativeBadges/.test(layout) && /nativeBadges = useMemo\([\s\S]*?navBadges/.test(layout), "the native iOS tab bar too (same map, white dot as DOT_BADGE)");
assert.ok(layout.includes("badgeLabel(navBadges[item.id])") && layout.includes('className="mobile-tab-badge"'), "the classic mobile tab bar shows the count");
assert.ok(!/glassTabBadges/.test(layout), "no second, friends-only map");

const rail = readFileSync(join(here, "../components/layout/NavigationRail.jsx"), "utf8");
assert.ok(rail.includes("badge={Number(badges[item.id]) || 0}") && rail.includes("rail-unread-pip"), "the rail renders badges[item.id] as the red pip");
const nav = readFileSync(join(here, "../components/layout/navConfig.js"), "utf8");
assert.ok(/id: "friends"/.test(nav), "the rail has a friends item whose id matches the map key");

const css = readFileSync(join(here, "../styles/mobile.css"), "utf8");
assert.ok(/\.mobile-tab-badge\s*\{[^}]*background:\s*#ff3b30/.test(css), "classic badge is the same red as the rail pip");

console.log("navBadges selftest OK");
