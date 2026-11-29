// Desktop apps never show the OS desktop, and their menus and windows are opaque
// (owner rule "opak menüler ve pencereler"; Nov 2026 report: with Settings open the Windows
// app read as see-through around and inside the card). Run: node src/styles/desktopOpaque.selftest.mjs
//
//   1. Native windows that hold the app (Tauri main / admin / Descall+ portals, Electron main
//      on Windows / admin) are opaque: an opaque background colour, never transparent, no
//      Mica / Acrylic / vibrancy.
//   2. Pages in transparent OS windows (notification capsule, mini call card, updater splash,
//      tray menu, quick launcher, Electron mini window): the visible card has an opaque base.
//   3. In the app (html.electron-app, Electron and Tauri): an opaque page floor, opaque frost
//      bases, opaque floors under the cards that paint their own translucent base, and
//      backdrops that dim the app (still translucent) instead of replacing it.
// The rendered check is e2e/tauriOpaqueOverlays.e2e.cjs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const fe = join(here, "..", "..");
const tauri = join(fe, "..", "desktop", "app", "src-tauri");
const read = (...p) => readFileSync(join(...p), "utf8");
const noComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
// CSS built in a JS template string: `${…}` holds braces of its own.
const noTemplates = (s) => s.replace(/\$\{[^}]*\}/g, "0");

/** Every rgba() alpha in `css` is 1 (rgb(), hex and keywords pass). */
function opaqueColours(css, label) {
  const alphas = [...css.matchAll(/rgba\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*,\s*([\d.]+)\s*\)/g)].map((m) => Number(m[1]));
  assert.ok(alphas.every((a) => a === 1), `${label}: opaque colours only (${css.trim().slice(0, 160)})`);
}
/** The last layer of a `background:` value (the base colour under the sheen and tint). */
function baseLayer(decl) {
  let depth = 0;
  let cut = 0;
  for (let i = 0; i < decl.length; i++) {
    if (decl[i] === "(") depth++;
    else if (decl[i] === ")") depth--;
    else if (decl[i] === "," && depth === 0) cut = i + 1;
  }
  return decl.slice(cut).replace(/!important/, "").trim();
}
/** `background:` of the first rule whose whole selector is `sel` (at a line start). */
function background(css, sel, label) {
  const at = css.search(new RegExp(`(?:^|[}\\n])[ \\t]*${sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{`));
  assert.ok(at >= 0, `${label}: rule ${sel}`);
  const body = css.slice(css.indexOf("{", at) + 1, css.indexOf("}", at));
  const m = body.match(/(?:^|;)\s*background:\s*([^;]+);/);
  assert.ok(m, `${label}: ${sel} has a background`);
  return m[1];
}

// ---- 1. Native windows ----------------------------------------------------------------------
{
  const main = noComments(read(tauri, "src", "main.rs"));
  const start = main.indexOf("WebviewWindowBuilder::new(app, state::MAIN");
  assert.ok(start > 0, "Tauri main window builder");
  const chain = main.slice(start, main.indexOf(".build()", start));
  assert.match(chain, /\.background_color\(tauri::window::Color\(\s*\d+,\s*\d+,\s*\d+,\s*255\s*\)\)/, "Tauri main window: opaque background colour");
  assert.doesNotMatch(chain, /\.transparent\(\s*true\s*\)|\.effects\(/, "Tauri main window: not transparent, no Mica / Acrylic");

  const admin = noComments(read(tauri, "src", "admin.rs"));
  assert.match(admin, /\.background_color\(tauri::window::Color\(0x14, 0x15, 0x1e, 255\)\)/, "Tauri admin window: opaque");
  assert.doesNotMatch(admin, /\.transparent\(\s*true\s*\)|\.effects\(/, "Tauri admin window: not transparent");
  const wins = noComments(read(tauri, "src", "premium", "wins.rs"));
  assert.match(wins, /\.background_color\(tauri::window::Color\(0x14, 0x15, 0x1e, 0xff\)\)/, "Tauri Descall+ portal windows: opaque");

  const conf = JSON.parse(read(tauri, "tauri.conf.json"));
  for (const w of conf.app.windows || []) assert.notEqual(w.transparent, true, `tauri.conf.json window ${w.label}: not transparent`);
  assert.equal(conf.app.macOSPrivateApi, undefined, "no macOS private API (transparent windows) in the config");
  const cargo = read(tauri, "Cargo.toml");
  assert.doesNotMatch(cargo, /window-vibrancy/, "no window-vibrancy crate (Mica / Acrylic)");

  const electron = noComments(read(fe, "electron", "main.cjs"));
  const create = electron.slice(electron.indexOf("function createMainWindow()"));
  const opts = create.slice(0, create.indexOf("mainWindow.setMenu(null)"));
  assert.doesNotMatch(opts, /backgroundMaterial/, "Electron main window: no Mica / Acrylic");
  // Transparent + vibrancy only on macOS, transparent only on Linux (both paint the aurora on
  // html / body); Windows gets an opaque colour.
  assert.match(opts, /process\.platform === 'darwin'\s*\?\s*\{[^}]*transparent: true[^}]*\}\s*:\s*\{\s*backgroundColor: '#0d0e13'\s*\}/, "Electron main window: opaque on Windows");
  assert.match(opts, /process\.platform === 'linux' \? \{ transparent: true/, "Electron transparent main window only on Linux");
  assert.equal((opts.match(/transparent: true/g) || []).length, 2, "Electron main window: transparent only in the macOS and Linux branches");
  assert.doesNotMatch(read(fe, "electron", "adminStatsWindow.cjs"), /transparent|backgroundMaterial|vibrancy/, "Electron admin windows: opaque");
  assert.match(read(fe, "electron", "adminStatsWindow.cjs"), /backgroundColor: '#14151e'/);
}

// ---- 2. Pages in transparent OS windows ---------------------------------------------------------
{
  const notif = noTemplates(noComments(read(fe, "electron", "notificationCard.cjs")));
  opaqueColours(baseLayer(background(notif, ".card", "notification capsule")), "notification capsule base");
  opaqueColours(baseLayer(background(notif, ".card:hover", "notification capsule")), "notification capsule hover base");

  const mini = noTemplates(noComments(read(fe, "electron", "overlayHtml.cjs")));
  opaqueColours(baseLayer(background(mini, ".card", "mini call card")), "mini call card base");

  const splash = noComments(read(fe, "electron", "splash.html"));
  opaqueColours(baseLayer(background(splash, ".glass", "updater splash")), "updater splash base");
  opaqueColours(baseLayer(background(splash, "html.theme-light .glass", "updater splash")), "updater splash light base");

  const tray = noComments(read(fe, "public", "tray-menu", "tray-menu.css"));
  const surfaces = [...tray.matchAll(/--surface:\s*([^;]+);/g)].map((m) => m[1]);
  assert.equal(surfaces.length, 2, "tray menu: dark and light surface");
  for (const s of surfaces) opaqueColours(s, "tray menu surface");
  assert.match(background(tray, ".card", "tray menu"), /var\(--surface\)\s*$/);

  const launcher = noComments(read(fe, "public", "premium-launcher", "launcher.css"));
  opaqueColours(baseLayer(background(launcher, ".panel", "quick launcher")), "quick launcher base");

  const aux = noComments(read(here, "..", "premium", "desktop", "auxWindows.css"));
  const axBg = aux.match(/--ax-bg:\s*([^;]+);/);
  assert.ok(axBg, "--ax-bg");
  opaqueColours(axBg[1], "Descall+ mini / call / sidebar window base");
}

// ---- 3. In the app ----------------------------------------------------------------------
{
  const styles = noComments(read(here, "..", "styles.css"));
  const imports = [...styles.matchAll(/@import\s+['"]([^'"]+)['"]/g)].map((m) => m[1]);
  assert.ok(imports.includes("./styles/desktop-opaque.css"), "desktop-opaque.css is imported");
  assert.equal(imports.at(-1), "./styles/frost.css", "frost.css stays the last import");

  const css = noComments(read(here, "desktop-opaque.css"));
  const rule = (selRe) => {
    const m = css.match(new RegExp(`${selRe}\\s*\\{([^}]*)\\}`));
    assert.ok(m, `desktop-opaque.css: ${selRe}`);
    return m[1];
  };
  // Page floor (the glass shell paints its aurora over it).
  for (const s of ["#0d0e13", "#f9f9fa"]) assert.match(css, new RegExp(`background-color: ${s}`), `page floor ${s}`);
  // Frost bases: same tint as frost.css, opaque.
  const frostVars = rule(":root\\.electron-app");
  const frost = noComments(read(here, "frost.css"));
  for (const k of ["dark", "light"]) {
    const desk = frostVars.match(new RegExp(`--frost-base-${k}:\\s*([^;]+);`));
    assert.ok(desk, `--frost-base-${k}`);
    opaqueColours(desk[1], `desktop frost base ${k}`);
    assert.match(desk[1], /^rgb\(/);
    const web = frost.match(new RegExp(`--frost-base-${k}:\\s*rgba\\(([\\d, ]+),\\s*[\\d.]+\\)`))[1].replace(/\s/g, "");
    assert.equal(desk[1].replace(/\s|rgb\(|\)/g, ""), web, `desktop frost base ${k} keeps the web tint`);
  }
  // Opaque floors under cards with their own translucent base; 8 x :root beats the profile
  // colours (6 and 7 x :root).
  const cards = rule(":root:root:root:root:root:root:root:root\\.electron-app :is\\(\\.user-settings\\.is-desktop, \\.user-profile-card\\.is-gd, \\.modal-card\\)");
  assert.match(cards, /background-color: var\(--frost-base\) !important/);
  for (const [sel, theme] of [["", "dark"], ["\\[data-theme=\"light\"\\]", "light"]]) {
    const body = rule(`:root:root:root:root:root:root:root:root\\.electron-app${sel} :is\\(\\.pfs-heavy, \\.rps-alert, \\.grp-menu\\.g-action-menu--ios\\)`);
    const m = body.match(/background-color:\s*([^;!]+)\s*!important/);
    assert.ok(m, `profile sheet floor ${theme}`);
    opaqueColours(m[1], `profile sheet floor ${theme}`);
  }
  opaqueColours(rule("html\\.electron-app \\.spm-root").match(/--heavy:\s*([^;]+);/)[1], "store purchase modal base");
  opaqueColours(rule("html\\.electron-app \\.mv-root \\.g-glass-heavy"), "image viewer bars");

  // Update card (desktop only): every base opaque.
  const toast = noComments(read(here, "update-toast.css"));
  opaqueColours(baseLayer(background(toast, ".eut-card", "update card")), "update card base");
  assert.match(background(toast, "html.glass-desktop .eut-card", "update card"), /var\(--gd-glass-fill\),\s*var\(--gd-solid,[^)]*\)\)\s*$/, "update card glass sits on the opaque theme solid");
  opaqueColours(background(toast, ':root[data-theme="light"]:not(.glass-desktop) .eut-card', "update card"), "update card light base");

  // Backdrops dim the app; they do not replace it with a solid sheet.
  const overlay = noComments(read(here, "overlay.css"));
  for (const m of overlay.matchAll(/--overlay-dim:\s*rgba\([^)]*,\s*([\d.]+)\)/g)) {
    assert.ok(Number(m[1]) > 0 && Number(m[1]) < 0.9, `backdrop dim stays translucent (${m[1]})`);
  }
}

console.log("desktopOpaque selftest ok");
