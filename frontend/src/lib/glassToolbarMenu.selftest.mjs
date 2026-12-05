// node src/lib/glassToolbarMenu.selftest.mjs
// iPhone glass toolbar menu (Servers "+"): a second tap on "+" closes it.
// The outside-press listener used to close it on touchstart, and the "+"
// click right after toggled it open again.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isOutsideToolbarMenu, TOOLBAR_MENU_ANCHOR } from "./glassToolbarMenu.js";

function el(name, parent = null, matches = []) {
  return {
    name,
    parent,
    closest(sel) {
      for (let n = this; n; n = n.parent) if (n.matches.includes(sel)) return n;
      return null;
    },
    matches,
  };
}
const root = el("root");
const menu = el("menu", root);
menu.contains = (t) => { for (let n = t; n; n = n.parent) if (n === menu) return true; return false; };
const item = el("item", menu);
const plus = el("plus", root, [TOOLBAR_MENU_ANCHOR]);
const plusIcon = el("svg", plus);
const row = el("row", root);

assert.equal(isOutsideToolbarMenu(item, menu), false, "press inside the menu keeps it");
assert.equal(isOutsideToolbarMenu(plus, menu), false, "press on + is left to its toggle");
assert.equal(isOutsideToolbarMenu(plusIcon, menu), false, "press on the + icon is left to its toggle");
assert.equal(isOutsideToolbarMenu(row, menu), true, "press elsewhere closes");
assert.equal(isOutsideToolbarMenu(null, menu), true);
assert.equal(isOutsideToolbarMenu(row, null), true);
assert.equal(isOutsideToolbarMenu(plus, menu, null), true, "no anchor selector = plain outside press");

const shell = readFileSync(new URL("../components/layout/glass/GlassShell.jsx", import.meta.url), "utf8");
assert.match(shell, /data-gid="toolbar-plus"/, "the + button carries the anchor id");
assert.match(shell, /isOutsideToolbarMenu\(e\.target, ref\.current, anchorSelector\)/, "GlassToolbarMenu uses the anchor-aware check");
assert.match(shell, /aria-expanded=\{plus\.menu \? Boolean\(plus\.expanded\) : undefined\}/, "+ reports its menu state");
const servers = readFileSync(new URL("../components/servers/ServersSidebar.jsx", import.meta.url), "utf8");
assert.match(servers, /expanded: glassAddMenuOpen/, "Servers + passes the open state");

const css = readFileSync(new URL("../styles/glass/shell.css", import.meta.url), "utf8");
assert.match(css, /html\.glass-ui \.g-menu\.g-toolbar-menu \{[^}]*width: max-content/, "menu sizes to its longest label");

console.log("glassToolbarMenu selftest ok");
