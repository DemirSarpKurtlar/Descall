// Themed menus (Dec 2026, owner report: right-click / long-press menus were flat grey and
// ignored the theme). Every right-click, row, "⋯", dropdown and action menu of the web,
// desktop and tablet layouts wears the ONE material in styles/menu-theme.css: frost base +
// theme brand wash + brand rim, brand-filled highlight rows, opaque under Reduce
// Transparency. This test fails when
//   - the shared lists drift apart or lose a menu,
//   - a menu stylesheet paints a menu surface with a fixed grey (hex grey, neutral rgba,
//     --surface-* / --bg-*) and that menu is not covered by the shared lists,
//   - a menu component paints its own grey surface inline.
// Run: node src/styles/menuTheme.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, "..");
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "");
const raw = readFileSync(join(here, "menu-theme.css"), "utf8");
const css = strip(raw);

// 1. Imported, before frost.css (frost.css stays last; specificity does the rest).
const styles = strip(readFileSync(join(src, "styles.css"), "utf8"));
const imports = [...styles.matchAll(/@import\s+['"]([^'"]+)['"]/g)].map((m) => m[1]);
assert.ok(imports.includes("./styles/menu-theme.css"), "styles.css must import menu-theme.css");
assert.equal(imports.at(-1), "./styles/frost.css", "frost.css stays the last import");

// 2. The two lists.
const listBetween = (begin, end) => {
  const m = raw.match(new RegExp(`/\\* ${begin} \\*/([\\s\\S]*?)/\\* ${end} \\*/`));
  assert.ok(m, `${begin} marker missing`);
  const inner = m[1].match(/:is\(([^)]*)\)/);
  assert.ok(inner, `${begin} has no :is() list`);
  return inner[1].split(",").map((s) => s.trim()).filter(Boolean);
};
const surfaces = listBetween("MENU-SURFACES:BEGIN", "MENU-SURFACES:END");
const dark = listBetween("MENU-SURFACES-DARK:BEGIN", "MENU-SURFACES-DARK:END");
const covered = new Set([...surfaces, ...dark]);

for (const must of [
  ".ctxm", ".mhb-more", ".grp-menu", ".gd-row-menu", ".server-member-menu", ".server-voice-member-menu",
  ".server-channel-menu", ".server-folder-move-menu", ".server-dropdown", ".attachment-menu",
  ".call-device-menu", ".server-voice-device-menu", ".status-picker", ".activity-privacy-menu", ".bp-sort-menu",
]) assert.ok(surfaces.includes(must), `${must} must wear the themed menu material`);
for (const must of [".dsr-menu", ".alg-menu", ".an-menu", ".lp-menu", ".as2-pop"]) {
  assert.ok(dark.includes(must), `${must} (admin) must wear the dark themed menu material`);
}
// iPhone glass menus keep their own native-style design.
for (const never of [".g-menu", ".g-call-menu", ".g-react-bar", ".g-action-menu--ios", ".svh-menu", ".shs-menu"]) {
  assert.ok(!covered.has(never), `${never} is an iPhone / phone-sheet menu and must not be themed here`);
}
assert.match(raw, /MENU-SURFACES:END \*\/\s*\{[^}]*var\(--mt-wash\)[^}]*var\(--mt-base\)/, "surface = wash over the base");
assert.match(raw, /MENU-SURFACES-DARK:END \*\/\s*\{[^}]*var\(--mt-brand\)/, "dark surface carries the brand tint");
assert.ok(/:root:root:root:root:root:not\(\.glass-ui\)/.test(css), "rules are scoped off the iPhone glass layout");

// Every :is() list that names .ctxm AND .attachment-menu (surface, opaque, contrast blocks)
// is the same list as MENU-SURFACES.
const sorted = (l) => [...l].sort().join(",");
const blocks = [...css.matchAll(/:is\(([^)]*)\)/g)]
  .map((m) => m[1].split(",").map((s) => s.trim()).filter(Boolean))
  .filter((l) => l.includes(".ctxm") && l.includes(".attachment-menu") && l.includes(".status-picker") && !l.includes(".dsr-menu"));
assert.ok(blocks.length >= 5, "surface + a11y-solid/gd-lite + @supports + reduced transparency + contrast");
for (const b of blocks) assert.equal(sorted(b), sorted(surfaces), "surface lists must match in every block");

// Opaque variants exist and drop the blur.
assert.match(css, /:is\(\.a11y-solid, \.gd-lite\)[\s\S]*?var\(--mt-solid\)[\s\S]*?backdrop-filter:\s*none/);
assert.match(css, /@supports not \(\(backdrop-filter[\s\S]*?var\(--mt-solid\)/);
assert.match(css, /@media \(prefers-reduced-transparency: reduce\)[\s\S]*?var\(--mt-solid\)/);

// Highlight = brand fill + on-brand ink, no outline ring; danger = red fill.
assert.match(css, /:is\(:hover, :focus-visible, \.is-active, \.is-open\)\s*\{[^}]*background:\s*var\(--mt-brand\) !important;[^}]*color:\s*var\(--mt-on-brand\) !important;[^}]*outline:\s*none !important/);
assert.match(css, /\{[^}]*background:\s*var\(--mt-danger-fill\) !important/);
assert.match(css, /--mt-brand:\s*var\(--g-brand, var\(--primary/, "brand follows the glass theme, then the classic theme");
assert.match(css, /@media \(forced-colors: active\)[\s\S]*?outline:\s*2px solid CanvasText/, "High Contrast keeps a focus outline");

// 3. Fixed grey menu surfaces in stylesheets.
const isGrey = (value) => {
  for (const m of value.matchAll(/#([0-9a-f]{6}|[0-9a-f]{3})\b/gi)) {
    const h = m[1].length === 3 ? m[1].split("").map((c) => c + c).join("") : m[1];
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
    if (Math.max(r, g, b) - Math.min(r, g, b) <= 10 && Math.max(r, g, b) < 0xe0) return true;
  }
  for (const m of value.matchAll(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*(?:,\s*([\d.]+))?\s*\)/g)) {
    const [r, g, b] = [m[1], m[2], m[3]].map(Number);
    const a = m[4] === undefined ? 1 : Number(m[4]);
    if (a >= 0.6 && Math.max(r, g, b) - Math.min(r, g, b) <= 10 && Math.max(r, g, b) < 0xe0) return true;
  }
  return /var\(--(?:surface-[0-9a-z]+|bg-[0-9a-z]+|bg)\b/.test(value);
};

// A menu surface class: ends in "menu", "dropdown" or "-pop" as its own class, and is the
// LAST compound of the selector (the element painted), not a row inside a menu.
const MENU_CLASS = /\.([a-z0-9-]*(?:menu|dropdown|ctxm|-pop))(?![a-z0-9_-])/gi;
// Not menus (autocomplete lists, pickers, sheets, toolbars) or menus of the iPhone
// glass layout, with the reason.
const EXEMPT = new Map([
  [".slash-command-menu", "composer autocomplete list, not an action menu"],
  [".mention-menu", "composer autocomplete list"],
  [".emoji-menu", "emoji picker"],
  [".g-menu", "iPhone glass long-press menu (own native design)"],
  [".g-call-menu", "iPhone glass call menu"],
  [".g-status-menu", "iPhone glass status menu"],
  [".g-toolbar-menu", "iPhone glass toolbar menu; desktop copies carry .mhb-more"],
  [".svh-menu", "iPhone server hub sheet"],
  [".shs-menu", "phone share sheet (own design)"],
  [".sdk-pop", "form popover, not a menu"],
  [".rg-pop", "form popover"],
  [".asx-pop", "form popover"],
  [".sx-pop", "form popover"],
  [".pi-pop", "form popover"],
  [".an-pop", "form popover"],
  [".msg-role-pop", "role mention tooltip (role=tooltip), not a menu"],
  [".admin-menu", "legacy rule, no component renders it (the admin panel is AdminShell)"],
]);
const walk = (dir, out = []) => {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) { if (name !== "node_modules") walk(p, out); }
    else if (name.endsWith(".css") && name !== "menu-theme.css" && name !== "frost.css") out.push(p);
  }
  return out;
};
const offenders = [];
for (const file of walk(src)) {
  const text = strip(readFileSync(file, "utf8"));
  for (const rule of text.matchAll(/([^{}@;]+)\{([^{}]*)\}/g)) {
    const decls = rule[2];
    const bg = [...decls.matchAll(/(?:^|;)\s*background(?:-color)?\s*:\s*([^;]+)/g)].map((m) => m[1]);
    if (!bg.length || !bg.some(isGrey)) continue;
    for (let sel of rule[1].split(",")) {
      sel = sel.trim();
      if (!sel || /html\.glass-ui|\.g-shell|:hover|:focus|:active|\.is-active|::?(before|after)/.test(sel)) continue;
      const last = sel.split(/[\s>+~]+/).filter(Boolean).at(-1) || "";
      const classes = [...last.matchAll(MENU_CLASS)].map((m) => `.${m[1]}`);
      for (const cls of classes) {
        if (covered.has(cls) || EXEMPT.has(cls)) continue;
        offenders.push(`${relative(src, file)}: ${sel} -> ${bg.join(" ; ").slice(0, 80)}`);
      }
    }
  }
}
assert.deepEqual(offenders, [], `menu surfaces with a fixed grey background outside the shared themed material (add the menu to MENU-SURFACES in menu-theme.css):\n${offenders.join("\n")}`);

// 4. Menu components never paint their own grey surface inline.
const sidebar = readFileSync(join(src, "components/layout/ServerSidebar.jsx"), "utf8");
const dmMenu = sidebar.slice(sidebar.indexOf('className="gd-row-menu"'), sidebar.indexOf("</PopMotion>", sidebar.indexOf('className="gd-row-menu"')));
assert.ok(dmMenu.length > 0, "DM row menu found");
assert.ok(!/background:\s*"rgba\(40, 40, 44/.test(dmMenu), "DM row menu: no inline grey surface");
assert.ok(!/style\.background = "var\(--surface-3\)"/.test(dmMenu), "DM row menu: no inline grey hover rows");

// 5. Menus render in document.body: the desktop hover "⋯" menu and the composer + menu.
const list = readFileSync(join(src, "components/chat/MessageList.jsx"), "utf8");
assert.match(list, /createPortal\(\s*<motion\.div\s+key="mhb-more"[\s\S]*?className=\{`g-toolbar-menu is-ported mhb-more/, "hover ⋯ menu is portaled");
const composer = readFileSync(join(src, "components/chat/MessageComposer.jsx"), "utf8");
assert.match(composer, /"attachment-menu is-ported"/);
assert.match(composer, /createPortal\(attachMenu, document\.body\)/, "composer + menu is portaled on desktop / web");

console.log(`menuTheme selftest OK (${surfaces.length} themed menus, ${dark.length} dark admin menus)`);
