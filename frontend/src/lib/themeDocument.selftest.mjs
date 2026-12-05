// Catalog themes must clear an inline accent. Dark/light may keep one.
// Run: node src/lib/themeDocument.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { themeAccentAction, isCatalogTheme, glassAccentTokens, applyDocumentTheme, GLASS_ACCENT_PROPS } from "./themeDocument.js";

const here = dirname(fileURLToPath(import.meta.url));
const app = readFileSync(join(here, "../App.jsx"), "utf8");
const panel = readFileSync(join(here, "../components/layout/UserPanel.jsx"), "utf8");
const main = readFileSync(join(here, "../main.jsx"), "utf8");

assert.equal(isCatalogTheme("crimson"), true);
assert.equal(isCatalogTheme("iriscape"), true);
assert.equal(isCatalogTheme("light"), false);
assert.equal(isCatalogTheme("dark"), false);
assert.equal(themeAccentAction("crimson", "#5865F2"), "clear");
assert.equal(themeAccentAction("iriscape", "#5865F2"), "clear");
assert.equal(themeAccentAction("dark", "#ED3B4E"), "apply");
assert.equal(themeAccentAction("light", "#ED3B4E"), "apply");
assert.equal(themeAccentAction("dark", ""), "clear");

// 3.0: App.jsx (login), Settings and the boot path all go through
// lib/appearanceSync -> applyDocumentTheme with the equipped shop theme.
assert.match(app, /applyStoredAppearance\(\{ premium: themeKey \}\)/);
assert.match(panel, /applyStoredAppearance\(\{ premium: premiumKey \|\| null \}\)/);
assert.match(main, /applyStoredAppearance\(\{ premium: prefs\.readStoredSettings\(\)\.premiumThemeKey \|\| null \}\)/);
// ...but lazily, before App renders, so the marketing first-paint entry stays in budget.
assert.doesNotMatch(main, /^import .*appearanceSync/m);
assert.match(main, /Promise\.all\(\[import\("\.\/App\.jsx"\), appearance\]\)/);

// The accent also drives the Liquid Glass tokens (--g-brand*).
function fakeRoot() {
  const props = new Map();
  const attrs = new Map();
  return {
    props,
    style: { setProperty: (k, v) => props.set(k, v), removeProperty: (k) => props.delete(k) },
    setAttribute: (k, v) => attrs.set(k, v),
    getAttribute: (k) => attrs.get(k),
  };
}
const green = glassAccentTokens("#30B05A");
assert.equal(green["--g-brand"], "#30B05A");
assert.equal(green["--g-brand-rgb"], "48,176,90");
assert.match(green["--g-cta-top"], /^rgba\(\d+,\d+,\d+,0\.95\)$/);
let r = fakeRoot();
applyDocumentTheme(r, "dark", { accentColor: "#30B05A" });
assert.equal(r.props.get("--g-brand"), "#30B05A");
assert.equal(r.props.get("--primary"), "#30B05A");
applyDocumentTheme(r, "crimson", { accentColor: "#30B05A" });
for (const p of GLASS_ACCENT_PROPS) assert.equal(r.props.has(p), false, `catalog theme clears ${p}`);
r = fakeRoot();
applyDocumentTheme(r, "dark", { accentColor: "#587AF6" });
assert.equal(r.props.has("--g-brand"), false, "default accent keeps the stylesheet glass tokens");
// ...and the stylesheet --primary too (logo blue on dark, AA-deep blue on light).
r = fakeRoot();
applyDocumentTheme(r, "light", { accentColor: "#30B05A" });
applyDocumentTheme(r, "light", { accentColor: "#587AF6" });
assert.equal(r.props.has("--primary"), false, "default accent clears the inline --primary");
assert.match(readFileSync(join(here, "../../index.html"), "utf8"), /!\/\^#587AF\[56\]\$\/i\.test/, "boot script skips the default accent");
assert.notEqual(glassAccentTokens("#30B05A", { light: true })["--g-brand-hi"], green["--g-brand-hi"]);
const html = readFileSync(join(here, "../../index.html"), "utf8");
assert.match(html, /var theme = settings\.premiumThemeKey \|\| base;/);
assert.match(html, /settings\.darkMode === false \? "light" : "dark"/, "legacy darkMode still read");
assert.match(html, /mode === "auto"\s*\? \(window\.matchMedia && window\.matchMedia\("\(prefers-color-scheme: light\)"\)\.matches \? "light" : "dark"\)/, "themeMode auto follows the system at boot");
assert.match(html, /!settings\.premiumThemeKey && \/\^#\[0-9A-Fa-f\]\{6\}\$\//);

// Boot script: same base theme as appearancePrefs.resolveBaseTheme for every stored shape.
{
  const src = html.match(/<script>\s*\/\* Paint the equipped theme[\s\S]*?<\/script>/)[0].replace(/^<script>|<\/script>$/g, "");
  const run = (settings, prefersLight) => {
    const attrs = new Map();
    const classes = new Set();
    const ls = { getItem: (k) => (k === "descall_user_settings" ? JSON.stringify(settings) : null) };
    const doc = { documentElement: { setAttribute: (k, v) => attrs.set(k, v), classList: { add: (c) => classes.add(c) }, style: { setProperty() {} } } };
    const win = { matchMedia: (q) => ({ matches: q.includes("light") ? prefersLight : !prefersLight }) };
    new Function("localStorage", "document", "window", src)(ls, doc, win);
    return { theme: attrs.get("data-theme"), light: classes.has("theme-light") };
  };
  assert.deepEqual(run({ themeMode: "auto" }, true), { theme: "light", light: true });
  assert.deepEqual(run({ themeMode: "auto" }, false), { theme: "dark", light: false });
  assert.deepEqual(run({ themeMode: "light" }, false), { theme: "light", light: true });
  assert.deepEqual(run({ themeMode: "dark", darkMode: false }, true), { theme: "dark", light: false });
  assert.deepEqual(run({ darkMode: false }, false), { theme: "light", light: true });
  assert.deepEqual(run({ themeMode: "auto", premiumThemeKey: "crimson" }, true), { theme: "crimson", light: false });
}

// Light palette marker: html.theme-light for "light" and any theme whose CSS says color-scheme: light.
{
  const { isLightPalette, syncThemePalette } = await import("./themeDocument.js");
  const style = (scheme) => () => ({ colorScheme: scheme });
  assert.equal(isLightPalette("light"), true);
  assert.equal(isLightPalette("dark", {}, style("light")), false);
  assert.equal(isLightPalette("s2-sedef", {}, style("light")), true, "a light shop theme");
  assert.equal(isLightPalette("crimson", {}, style("dark")), false);
  assert.equal(isLightPalette("crimson", {}, style("")), false);
  const cls = new Set();
  const attrs = new Map();
  const root = { classList: { toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)) }, setAttribute: (k, v) => attrs.set(k, v), getAttribute: (k) => attrs.get(k) };
  syncThemePalette(root, "light");
  assert.ok(cls.has("theme-light"));
  assert.equal(attrs.get("data-palette"), "light");
  syncThemePalette(root, "dark");
  assert.ok(!cls.has("theme-light"));
  assert.equal(attrs.get("data-palette"), "dark");
}

console.log("themeDocument.selftest ok");
