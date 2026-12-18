// Themed floating cards, dialogs and toasts (Dec 2026, owner report: the call cards and the
// incoming call card were flat grey on a blue / purple theme). styles/surface-theme.css gives
// every non-menu floating surface the menu material (brand wash over the theme base). Fails when
//   - the file is not imported, or frost.css is no longer the last import,
//   - a call card leaves the lists, or an iPhone glass surface joins them,
//   - the opaque / reduced-transparency blocks drift from the lists,
//   - the incoming call card truncates the caller's name to one line again.
// Run: node src/styles/surfaceTheme.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, "..");
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "");
const raw = readFileSync(join(here, "surface-theme.css"), "utf8");
const css = strip(raw);

const styles = strip(readFileSync(join(src, "styles.css"), "utf8"));
const imports = [...styles.matchAll(/@import\s+['"]([^'"]+)['"]/g)].map((m) => m[1]);
assert.ok(imports.includes("./styles/surface-theme.css"), "styles.css must import surface-theme.css");
assert.equal(imports.at(-1), "./styles/frost.css", "frost.css stays the last import");

const listBetween = (begin, end) => {
  const m = raw.match(new RegExp(`/\\* ${begin} \\*/([\\s\\S]*?)/\\* ${end} \\*/`));
  assert.ok(m, `${begin} marker missing`);
  const inner = m[1].match(/:is\(([\s\S]*)\)\s*$/);
  assert.ok(inner, `${begin} has no :is() list`);
  return inner[1].split(/,(?![^(]*\))/).map((s) => s.trim()).filter(Boolean);
};
const themed = listBetween("SURFACE-THEMED:BEGIN", "SURFACE-THEMED:END");
const ink = listBetween("SURFACE-THEMED-INK:BEGIN", "SURFACE-THEMED-INK:END");
const all = new Set([...themed, ...ink]);

for (const must of [".call-banner-card", ".incoming-call-card:not(.gd-incoming)", ".vstab-card", ".app-notif-banner", ".g-alert", ".server-modal"]) {
  assert.ok(themed.includes(must), `${must} must follow the theme`);
}
for (const must of [".mini-call-card", ".call-return-bar:not(.is-docked)", ".call-ended-pill", ".rail-tooltip"]) {
  assert.ok(ink.includes(must), `${must} (fixed white ink) must wear the themed dark-on-light material`);
}
// Menus live in menu-theme.css; iPhone glass, the always-dark story viewer and the hover card keep their design.
for (const never of [".ctxm", ".g-menu", ".g-call-menu", ".g-react-bar", ".stv-glass", ".user-hover-card", ".login-modal", ".mkt-sticky-cta"]) {
  assert.ok(!all.has(never), `${never} must not be themed here`);
}
assert.ok(/:root:root:root:root:root:not\(\.glass-ui\)/.test(css), "rules are scoped off the iPhone glass layout");
assert.match(raw, /SURFACE-THEMED:END \*\/\s*\{[^}]*var\(--mt-wash\)[^}]*var\(--mt-base\)/, "surface = brand wash over the theme base");
assert.match(raw, /SURFACE-THEMED-INK:END \*\/\s*\{[^}]*var\(--mt-wash\)[^}]*var\(--st-ink-base\)/, "ink surface = brand wash over the dark-on-light base");
assert.match(css, /\[data-theme="light"\]\s*\{[^}]*--st-ink-base:\s*var\(--mt-dark-base\)/, "white-ink cards stay dark on the light theme");

// Every block that repeats a list (opaque, @supports, reduced transparency) repeats it exactly.
const sorted = (l) => [...l].sort().join("|");
const lists = [...css.matchAll(/:is\(\n([\s\S]*?)\n\s*\)\s*\{/g)]
  .map((m) => m[1].split(/,(?![^(]*\))/).map((s) => s.trim()).filter(Boolean))
  .filter((l) => l.length > 6);
const want = new Set([sorted(themed), sorted(ink)]);
assert.ok(lists.length >= 8, "surface + opaque + @supports + reduced-transparency blocks for both lists");
for (const l of lists) assert.ok(want.has(sorted(l)), `a repeated list drifted: ${l.slice(0, 3).join(", ")}…`);

// Incoming call: the name wraps to two lines and carries the full name as a tooltip.
assert.match(css, /\.incoming-call-name\s*\{[^}]*white-space:\s*normal[^}]*-webkit-line-clamp:\s*2/, "caller name gets two lines");
const card = readFileSync(join(src, "components/voice/IncomingCallCard.jsx"), "utf8");
assert.match(card, /className="incoming-call-name"[^>]*title=\{name\}/, "full name on hover");
assert.match(card, /\{!isGroup \? name : t\("\{name\} is calling"/, "a DM shows the bare name (the kind line already says incoming call)");

console.log("surfaceTheme selftest OK", themed.length, "+", ink.length, "surfaces");
