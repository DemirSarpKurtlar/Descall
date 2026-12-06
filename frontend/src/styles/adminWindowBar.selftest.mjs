// Separate admin window (Electron and Tauri): the title bar stays above the panel's own
// dialogs and drawers (portals on <body>), so the window can be moved, minimised and closed
// while one is open, and a dialog dims the bar like the app title bar.
// Run: node src/styles/adminWindowBar.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const shell = readFileSync(join(here, "admin-shell.css"), "utf8");

assert.match(shell, /html\.adm-window \.adm\.is-standalone \{ position: absolute; \}/, "the standalone panel is not a stacking context in the admin window");
assert.match(shell, /html\.adm-window \.adm\.is-standalone > \.adm-frame \{ isolation: isolate; \}/, "the panel keeps its own z-indexes in one context");
assert.match(shell, /html\.adm-window \.adm\.is-standalone > \.adm-titlebar \{ z-index: var\(--z-titlebar, 2147483000\); \}/, "the bar rises above the portals");
const dim = shell.slice(shell.indexOf("html.adm-window .adm.is-standalone > .adm-titlebar::after {"));
assert.match(dim.slice(0, 400), /pointer-events: none;/, "the dim never takes clicks");
assert.match(dim.slice(0, 400), /visibility: hidden;/, "the dim is hidden at rest");

// Every full-window admin layer that is portaled to <body> dims the bar.
const hasList = (shell.match(/html\.adm-window:has\(body > :is\(([^)]+)\)\)/) || [])[1] || "";
const listed = new Set(hasList.split(",").map((s) => s.trim()));
// Not body-level window layers: the panel itself, the in-app admin card scrim, embedded
// pages, and drawers that sit inside a listed scrim.
const SKIP = new Set([".adm.is-standalone", ".admin-shell", ".fb3", ".st3", ".st3.st3-page", ".agm-drawer", ".as2-drawer", ".asx-drawer", ".atk-drawer"]);
const files = readdirSync(here).filter((f) => /^admin.*\.css$/.test(f));
const missing = [];
for (const f of files) {
  const css = readFileSync(join(here, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  for (const m of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const sel = m[1].trim();
    const body = m[2];
    if (!/position:\s*fixed/.test(body) || !/(inset:\s*0|top:\s*0)/.test(body)) continue;
    if (SKIP.has(sel) || sel.includes(" ") || sel.includes(",")) continue;
    if (!listed.has(sel)) missing.push(`${f}: ${sel}`);
  }
}
assert.deepEqual(missing, [], "full-window admin layers missing from the title bar dim list");

console.log("adminWindowBar selftest: ok");
