// node src/lib/tabKeepAlive.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { LIST_SECTIONS, TAB_PANES, OPEN_OVERLAY_SELECTOR, listSectionOf, nextMounted, nextMountedPanes, overlayOnScreen, tabPaneOf } from "./tabKeepAlive.js";

/* ── which page a tab shows ── */
assert.equal(tabPaneOf("servers"), "servers");
assert.equal(tabPaneOf("activity"), "activity");
for (const v of ["chat", "groups", "friends", "calls", "dms", undefined]) assert.equal(tabPaneOf(v), "lists", String(v));
assert.deepEqual([...TAB_PANES].sort(), ["activity", "lists", "servers"]);

/* ── visited pages stay, in first-shown order (a reorder would move a kept page in the DOM) ── */
let m = nextMountedPanes(null, "lists");
assert.deepEqual(m, ["lists"]);
m = nextMountedPanes(m, "servers");
assert.deepEqual(m, ["lists", "servers"], "the list page stays mounted under the servers tab");
m = nextMountedPanes(m, "activity");
assert.deepEqual(m, ["lists", "servers", "activity"]);
const back = nextMountedPanes(m, "lists");
assert.equal(back, m, "coming back reuses the mounted page: same array, same order (no DOM move)");
assert.equal(nextMountedPanes(back, "servers"), back);
assert.deepEqual(nextMountedPanes(back, "servers", { max: 2 }), ["servers", "activity"], "cap drops the oldest hidden page, never the shown one");
assert.deepEqual(nextMountedPanes(["lists"], "lists", { max: 1 }), ["lists"]);
assert.deepEqual(nextMountedPanes(back, "servers", { keep: false }), ["servers"], "desktop / overlay open: only the shown page");
assert.deepEqual(nextMountedPanes(["bogus", "lists"], "nope"), ["lists"], "unknown panes ignored");

/* ── generic keys (ServerSidebar sections) ── */
{
  let k = nextMounted([], listSectionOf("chat"));
  assert.deepEqual(k, ["chat"]);
  k = nextMounted(k, listSectionOf("friends"));
  k = nextMounted(k, listSectionOf("dms"));
  assert.deepEqual(k, ["chat", "friends"], "dms is the chat section; order kept");
  assert.deepEqual(nextMounted(k, listSectionOf("servers")), [], "no section for the servers / activity views");
  assert.deepEqual(nextMounted(k, "groups", { keep: false }), ["groups"]);
  assert.deepEqual(LIST_SECTIONS, ["chat", "groups", "friends", "calls"]);
}

/* ── an open sheet / menu blocks keeping the old page ── */
const fakeDoc = (els) => ({ querySelectorAll: (sel) => { assert.equal(sel, OPEN_OVERLAY_SELECTOR); return els; } });
assert.equal(overlayOnScreen(fakeDoc([])), false);
assert.equal(overlayOnScreen(fakeDoc([{ getClientRects: () => [] }])), false, "a hidden dialog does not count");
assert.equal(overlayOnScreen(fakeDoc([{ getClientRects: () => [{}] }])), true);
assert.equal(overlayOnScreen(null), false);
// Real documents: only body's portal children are searched, never the app root.
const node = (id, { match = false, inner = [], box = true } = {}) => ({
  id,
  matches: () => match,
  getClientRects: () => (box ? [{}] : []),
  querySelectorAll: () => inner,
});
const bodyDoc = (kids) => ({ body: { children: kids }, querySelectorAll() { throw new Error("whole-document scan"); } });
assert.equal(overlayOnScreen(bodyDoc([node("root", { inner: [node("", {})] })])), false, "a dialog inside the app root is hidden with its page");
assert.equal(overlayOnScreen(bodyDoc([node("root"), node("", { inner: [node("")] })])), true, "a portaled sheet counts");
assert.equal(overlayOnScreen(bodyDoc([node("root"), node("", { match: true })])), true, "a portaled menu that is itself the body child");
assert.equal(overlayOnScreen(bodyDoc([node("root"), node("", { match: true, box: false })])), false);
assert.match(OPEN_OVERLAY_SELECTOR, /\[role="dialog"\]:not\(\[aria-modal="false"\]\)/, "the non-modal cookie banner does not block it");
assert.match(OPEN_OVERLAY_SELECTOR, /\[role="menu"\]/);

/* ── wiring: AppLayout keeps the pages on the phone layout only, the wrapper freezes ── */
const root = dirname(fileURLToPath(import.meta.url));
const read = (rel) => readFileSync(join(root, rel), "utf8");
const layout = read("../components/layout/AppLayout.jsx");
const pane = read("../components/layout/TabKeepAlive.jsx");
assert.match(layout, /if \(!phoneNav\) return pageFor\(activePane\);/, "desktop / tablet render the page as a direct child, as before");
assert.match(layout, /<TabKeepAlive key=\{pane\} pane=\{pane\} active=\{pane === activePane\}>/);
assert.match(layout, /keep: phoneNav && !\(paneChanged && overlayOnScreen\(\)\)/);
// mountedPanes is in first-visit order: after lists -> servers -> lists its last
// entry is "servers", so comparing against it made every render a "switch".
assert.match(layout, /const prevActivePane = lastActivePaneRef\.current;\s*lastActivePaneRef\.current = activePane;\s*const paneChanged = prevActivePane != null && prevActivePane !== activePane;/);
assert.doesNotMatch(layout, /prevPanes\[prevPanes\.length - 1\] !== activePane/);
assert.match(layout, /\[data-tab-page\]\[data-active=\\"true\\"\] > \.sidebar-secondary/, "sidebarPage() finds the shown page inside its wrapper");
assert.doesNotMatch(layout, /activeView === "activity" \? \(\s*\/\/ Not loaded yet/, "the old swap-by-view tree is gone");
assert.match(pane, /if \(active\) last\.current = children;/, "hidden page keeps its last element (React bails out)");
assert.match(pane, /display: "none"/);
assert.match(pane, /display: "contents"/);
const css = read("../styles/edge-swipe-back.css");
// The moving pages keep their glass (no --g-blur swap while a page moves,
// inside the wrapper or not): navTransition.selftest owns that rule.
assert.doesNotMatch(css, /nav-ghost-active[^{]*\{[^}]*--g-blur/, "no blur swap on the moving pages");

// Arkadaşlar (300 friends, ~5,100 elements) is shown by display none -> contents on
// every switch: rows off screen must skip style / layout (first frame was ~290 ms
// style + 85 ms layout at 4x CPU) and unchanged rows must skip React.
const social = read("../styles/glass/social.css");
assert.match(social, /html\.glass-ui \.app-root\.g-shell \.g-friends \.g-friend-row \{\s*content-visibility: auto;\s*contain-intrinsic-size: auto 76px;/);
const sidebar = read("../components/layout/ServerSidebar.jsx");
assert.match(sidebar, /const GlassFriendRow = memo\(function GlassFriendRow/);
assert.match(sidebar, /const selectFriend = useStableHandler\(onFriendSelect\);/, "row handlers keep their identity");
assert.doesNotMatch(sidebar.slice(sidebar.indexOf("function FriendsList"), sidebar.indexOf("if (glassShell) {", sidebar.indexOf("function FriendsList")) + 4000).replace(/\/\*[\s\S]*?\*\//g, ""), /\{onlineRows\.map\(\(friend\) => \(\s*<div/, "glass online rows go through the memoized row");

console.log("tabKeepAlive.selftest ok");
