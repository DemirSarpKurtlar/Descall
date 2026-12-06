// Shop layers (item drawer, dialogs) start under the desktop title bar: nothing clickable may
// sit under the window buttons (owner report: the drawer close button was under the window close).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const css = readFileSync(join(here, "shop2-ui.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const rule = /body\.electron-app \.s2-layer\[role="presentation"\]\s*\{([^}]*)\}/.exec(css)?.[1] || "";
assert.match(rule, /top:\s*var\(--electron-titlebar-h/, "shop layer starts under the title bar in the desktop app");
const bits = readFileSync(join(here, "../components/shop2/Shop2Bits.jsx"), "utf8");
assert.match(bits, /className=\{`s2-layer is-\$\{kind\}`\} role="presentation"/, "layer keeps role=presentation the rule keys on");
console.log("shop2Titlebar.selftest ok");
