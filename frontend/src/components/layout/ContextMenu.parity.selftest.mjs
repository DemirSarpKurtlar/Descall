/**
 * Every action that hides behind a three-dot / hover button must also be
 * reachable by right-clicking the item itself, in a pointer-anchored menu.
 * Covers the four sidebar lists: DMs, groups, servers, server channels.
 *
 * Run: node frontend/src/components/layout/ContextMenu.parity.selftest.mjs
 */
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const convos = readFileSync(join(root, "ServerSidebar.jsx"), "utf8");
const servers = readFileSync(join(root, "../servers/ServersSidebar.jsx"), "utf8");
// Dec 2026: server row / folder / category menus = lib/serverContextMenu.js items
// rendered by components/ui/ContextMenu.jsx through servers/ServerContextMenus.jsx.
const menuModel = readFileSync(join(root, "../../lib/serverContextMenu.js"), "utf8");
const menuViews = readFileSync(join(root, "../servers/ServerContextMenus.jsx"), "utf8");
const sharedMenu = readFileSync(join(root, "../ui/ContextMenu.jsx"), "utf8");

function assert(condition, message) {
  if (!condition) throw new Error(message);
}
const count = (haystack, needle) => haystack.split(needle).length - 1;

// ── DM list ────────────────────────────────────────────────────────────────
// DMList plus its memoized DmListRow (the row's handlers live in DMList's rowApi).
const dmList = convos.slice(convos.indexOf("function DMList("), convos.indexOf("function shallowSame("));
assert(dmList.includes("onContextMenu={(e) => api().contextMenu(dm, e)}"), "a DM row must handle right-click");
assert(/contextMenu: \(dm, e\) => \{[\s\S]{0,320}setOpenMenuId\(dm\.id\)/.test(dmList), "right-click on a DM row must open its menu");
assert(/setMenuPoint\(\{ id: dm\.id, x: e\.clientX, y: e\.clientY \}\)/.test(dmList), "the DM right-click menu must open at the pointer");
// One menu component for both entry points → identical action sets.
assert(count(dmList, "<DmContextMenu") === 1, "kebab and right-click must share one DM menu (no divergent action list)");
assert(dmList.includes("<ConvMoreButton"), "the DM kebab button must still exist");
assert(/menuPoint=\{menuPoint\?\.id === dm\.id \? menuPoint : null\}/.test(dmList) && dmList.includes("anchorPoint={menuPoint}"), "the DM menu must receive the pointer anchor");

// ── group list ─────────────────────────────────────────────────────────────
const groupList = convos.slice(convos.indexOf("function GroupList("), convos.indexOf("const GROUP_SWIPE_WIDTH"));
assert(/onContextMenu=\{\(e\) => \{[\s\S]{0,360}setOpenMenuId\(group\.id\)/.test(groupList), "right-click on a group row must open its menu");
assert(/setMenuPoint\(\{ id: group\.id, x: e\.clientX, y: e\.clientY \}\)/.test(groupList), "the group right-click menu must open at the pointer");
assert(count(groupList, "<GroupContextMenu") === 1, "kebab and right-click must share one group menu");
assert(groupList.includes("<ConvMoreButton"), "the group kebab button must still exist");

// Both shared menus support pointer anchoring with viewport flipping.
for (const [name, fn] of [
  ["DmContextMenu", convos.slice(convos.indexOf("function DmContextMenu("), convos.indexOf("function GroupContextMenu("))],
  ["GroupContextMenu", convos.slice(convos.indexOf("function GroupContextMenu("), convos.indexOf("function ConfirmDialog("))],
]) {
  assert(fn.includes("anchorPoint"), `${name} must accept a pointer anchor`);
  assert(fn.includes("placeRowMenuAt(anchorPoint"), `${name} must place a pointer menu with the shared placement`);
  assert(fn.includes("maxHeight: position.maxHeight"), `${name} must scroll when taller than the window`);
}
const rowPlace = convos.slice(convos.indexOf("function placeRowMenuAt("), convos.indexOf("function DmContextMenu("));
assert(rowPlace.includes("placeContextMenu(") && rowPlace.includes("window.innerWidth") && rowPlace.includes("window.innerHeight"), "row menus must stay inside the viewport (lib/contextMenuPlacement.js)");

// ── server channels ────────────────────────────────────────────────────────
const channelRow = servers.slice(servers.indexOf("function ChannelRow("), servers.indexOf("function buildChannelTree("));
assert(/onContextMenu=\{\(e\) => \{[\s\S]{0,420}onOpenMenuAt\(\)/.test(channelRow), "right-click on a channel row must force-open its menu");
assert(channelRow.includes("const at = contextMenuAnchor(e);") && channelRow.includes("setCursorPoint({ x: at.x, y: at.y, rect: at.rect })"), "the channel menu must open at the pointer on right-click");
assert(channelRow.includes("placeContextMenu({"), "the channel menu must use the shared placement");
assert(count(channelRow, 'className="server-channel-menu is-ported"') === 1, "kebab and right-click must share one channel menu");
for (const action of ["Mute channel", "Channel access", "Edit channel", "Delete channel"]) {
  assert(channelRow.includes(`t("${action}")`), `channel menu must still offer ${action}`);
}
assert(servers.includes("onOpenMenuAt={() => {"), "channel rows must be wired to force-open the menu on right-click");

// ── category rows: hover-only buttons must be mirrored in a right-click menu ─
const catModel = menuModel.slice(menuModel.indexOf("export function buildCategoryMenu"), menuModel.indexOf("export function menuIds"));
for (const key of ["srvmenu.createChannel", "srvmenu.categoryAccess", "srvmenu.editCategory", "srvmenu.deleteCategory"]) {
  assert(catModel.includes(`"${key}"`), `category right-click menu must offer ${key}`);
}
const catMenu = servers.slice(servers.indexOf("const renderCategoryMenu"), servers.indexOf("const renderLeaveDeleteConfirm"));
assert(catMenu.includes("<CategoryContextMenu"), "category rows use the shared menu");
for (const action of ["createChannel", "access", "edit", "deleteCategory"]) {
  assert(new RegExp(`\\b${action}: \\(node\\) =>`).test(servers), `category menu action ${action} must be wired`);
}
assert(/onContextMenu=\{\(e\) => \{[\s\S]{0,260}setCatMenu\(\{ node, \.\.\.menuPointOf\(e\) \}\)/.test(servers), "right-click on a category row must open the category menu at the pointer");

// ── server list rows ───────────────────────────────────────────────────────
const serverModel = menuModel.slice(menuModel.indexOf("export function buildServerMenu"), menuModel.indexOf("export function buildFolderMenu"));
for (const key of ["srvmenu.moveToFolder", "srvmenu.unfiled", "srvmenu.leave", "srvmenu.markRead", "srvmenu.mute", "srvmenu.notifications", "srvmenu.invite", "srvmenu.copyId", "srvmenu.settings"]) {
  assert(serverModel.includes(`"${key}"`), `server row right-click menu must offer ${key}`);
}
// Server menu v2 (draft A): "Sunucuyu sil" lives at the bottom of Server Settings, not in the menu.
assert(!serverModel.includes('"srvmenu.delete"'), "server row menu must not offer Delete server (it lives in Server Settings)");
const serverMenu = servers.slice(servers.indexOf("const renderServerRowMenu"), servers.indexOf("const renderFolderMenu"));
assert(serverMenu.includes("<ServerRowContextMenu"), "server rows use the shared menu");
assert(/onContextMenu=\{\(e\) => \{[\s\S]{0,300}setServerMenu\(\{ server, \.\.\.menuPointOf\(e\) \}\)/.test(servers), "right-click on a server row must open its menu at the pointer");
assert(/const menuPointOf = \(e\) => \{\s*const a = contextMenuAnchor\(e\);/.test(servers), "server list menus take the pointer (keyboard: the row) from contextMenuAnchor");
// Three exclusive branches: the desktop nav (draft A rail + column), the list and the in-server view.
assert(count(servers, "renderLeaveDeleteConfirm()") === 3, "leave/delete confirmation must render in the desk nav, the list and the in-server views");

// folder headers: the hover-only trash button must be mirrored too
assert(menuModel.includes('"srvmenu.deleteFolder"'), "folder right-click menu must offer Delete folder");
assert(servers.slice(servers.indexOf("const renderFolderMenu"), servers.indexOf("const renderCategoryMenu")).includes("<FolderContextMenu"), "folder headers use the shared menu");
assert(menuViews.includes("<ContextMenu"), "server list menus render the shared ContextMenu");

// ── shared primitive behaves like a native menu ─────────────────────────────
assert(sharedMenu.includes("createPortal"), "the context menu must portal out of the sidebar so it is never clipped");
assert(sharedMenu.includes('"Escape"'), "Escape must close the context menu");
assert(sharedMenu.includes('addEventListener("pointerdown"'), "an outside press must close the context menu");
assert(sharedMenu.includes('addEventListener("scroll"'), "scrolling must dismiss the context menu");
assert(sharedMenu.includes("useContextMenuPlacement(rootRef, anchor"), "the context menu must flip inside the viewport (shared placement)");
assert(sharedMenu.includes("placeSubmenu("), "side submenus stay inside the viewport (shared placement)");

console.log("ContextMenu.parity.selftest.mjs: ok");
