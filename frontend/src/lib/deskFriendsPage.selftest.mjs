// Arkadaşlar page of the new desktop navigation (draft A) + the draft's bottom-left panel.
// Run from frontend/: node src/lib/deskFriendsPage.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DESK_FRIENDS_TABS,
  deskFriendsBadge,
  deskFriendsTab,
  deskFriendsTabKey,
  friendDotStatus,
  friendStatusLabel,
  friendSubtitle,
  showDeskFriendsPage,
} from "./deskFriendsPage.js";

const here = dirname(fileURLToPath(import.meta.url));
const read = (p) => readFileSync(join(here, "..", p), "utf8");

// When the page shows: deskNav only, the three views, nothing open.
assert.deepEqual(DESK_FRIENDS_TABS, ["friends", "activity", "calls"]);
for (const v of DESK_FRIENDS_TABS) {
  assert.equal(showDeskFriendsPage({ deskNav: true, activeView: v }), true, v);
  assert.equal(showDeskFriendsPage({ deskNav: false, activeView: v }), false, `${v} without deskNav`);
  assert.equal(showDeskFriendsPage({ deskNav: true, activeView: v, conversationOpen: true }), false, `${v} with a chat open`);
}
for (const v of ["chat", "dms", "groups", "servers", undefined]) assert.equal(showDeskFriendsPage({ deskNav: true, activeView: v }), false, String(v));

assert.equal(deskFriendsTab("calls"), "calls");
assert.equal(deskFriendsTab("chat"), "friends");
assert.equal(deskFriendsTabKey("friends", "ArrowRight"), "activity");
assert.equal(deskFriendsTabKey("calls", "ArrowRight"), "friends");
assert.equal(deskFriendsTabKey("friends", "ArrowLeft"), "calls");
assert.equal(deskFriendsTabKey("activity", "Home"), "friends");
assert.equal(deskFriendsTabKey("activity", "End"), "calls");
assert.equal(deskFriendsTabKey("activity", "Enter"), null);

assert.equal(deskFriendsBadge({ friendRequests: [{}, {}], messageRequests: [{}] }), 3);
assert.equal(deskFriendsBadge({}), 0);

assert.equal(friendDotStatus("online"), "online");
assert.equal(friendDotStatus("away"), "idle");
assert.equal(friendDotStatus("busy"), "dnd");
assert.equal(friendDotStatus("invisible"), "offline");
assert.equal(friendDotStatus(undefined), "offline");
assert.equal(friendStatusLabel("idle"), "Idle");
assert.equal(friendSubtitle({ customStatus: " Oyunda " }, "online"), "Oyunda");
assert.equal(friendSubtitle({}, "dnd", (s) => `[${s}]`), "[Do Not Disturb]");

// Wiring: ChatPanel renders the page only through the rule; UserVoicePanel follows html.desknav
// and keeps the old markup when it is off.
const chat = read("components/layout/ChatPanel.jsx");
assert.match(chat, /showDeskFriendsPage\(\{\s*deskNav,/, "ChatPanel decides with the pure rule");
assert.match(chat, /\{deskFriendsPage \? \(/, "page branch first in the body");
const uvp = read("components/layout/UserVoicePanel.jsx");
assert.match(uvp, /const desk = useDeskNavActive\(\);/);
assert.match(uvp, /if \(desk\) \{/);
// html.desknav goes on in an effect, so the first render can be the classic panel: distinct
// keys remount the section, otherwise the classic AnimatePresence (idle row) lingered inside
// the desk panel and the voice row never left after hang-up.
assert.match(uvp, /key="desk"/, "desk panel has its own key");
assert.match(uvp, /<section key="classic"/, "classic panel has its own key");
assert.match(uvp, /className=\{`uvp\$\{narrow \? " is-narrow" : ""\}\$\{live \? " is-live" : ""\}`\}/, "old panel class unchanged");

// Touch (tablets later): long press opens the same menus, hover only on hover pointers,
// 44 px on coarse pointers, no infinite animation at rest.
const page = read("components/layout/desknav/DeskFriendsPage.jsx");
const parts = read("components/layout/desknav/DeskUserPanelParts.jsx");
assert.match(page, /touchLongPressHandlers/, "friend rows: long press = right click menu");
assert.match(page, /onContextMenu=/);
assert.match(page, /isContextMenuKey/, "menu key / Shift+F10 open the row menu");
assert.match(parts, /touchLongPressHandlers/, "mic / headphones: long press = device menu");
assert.match(parts, /onContextMenu=/);
const css = read("styles/desk-nav-main.css");
const uvpCss = read("styles/user-voice-panel.css");
const deskUvp = uvpCss.slice(uvpCss.indexOf("New desktop navigation, draft A"));
for (const [name, src] of [["desk-nav-main.css", css], ["desk uvp", deskUvp]]) {
  const noMedia = src.replace(/@media \(hover: hover\) \{[\s\S]*?\n\}/g, "");
  assert.doesNotMatch(noMedia, /:hover/, `${name}: hover washes only inside @media (hover: hover)`);
  assert.match(src, /@media \(pointer: coarse\)[\s\S]*?44px/, `${name}: 44 px targets on touch`);
  assert.doesNotMatch(src.replace(/\.is-connecting[^{]*\{[^}]*\}/g, ""), /infinite/, `${name}: nothing loops at rest`);
}
assert.match(css, /prefers-reduced-transparency/);
assert.match(deskUvp, /a11y-solid \.uvp\.is-desk/);
assert.match(deskUvp, /prefers-reduced-transparency/);

// Every dnavm key used in code exists in all 7 locales.
const used = new Set([...(page + parts).matchAll(/"dnavm\.([A-Za-z]+)"/g)].map((m) => m[1]));
for (const loc of ["en", "tr", "de", "es", "fr", "pt-BR", "ru"]) {
  const file = read(`i18n/locales/dnavm.${loc}.js`);
  for (const k of used) assert.match(file, new RegExp(`"${k}":`), `dnavm.${k} in ${loc}`);
  assert.match(read(`i18n/locales/${loc}.js`), /dnavm"?: DNAVM_/, `${loc}.js registers dnavm`);
}

console.log("deskFriendsPage.selftest: ok");
