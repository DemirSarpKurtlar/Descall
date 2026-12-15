// Desktop title bar (Electron + Tauri) is one opaque material in every state.
// Run: node src/styles/windowBar.selftest.mjs
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { generateWindowBar } from "../../scripts/generate-glass-themes.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const front = join(here, "..", "..");
const read = (...p) => readFileSync(join(...p), "utf8");
const strip = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");

const bar = read(here, "window-bar.css");
const barCss = strip(bar);
const themes = read(here, "window-bar-themes.css");
const styles = read(here, "..", "styles.css");
const tokens = read(here, "glass-desktop", "tokens.css");

// 1. One material rule covers every desktop window bar.
const BARS = ".titlebar, .pgl-bar, .adm-titlebar, .st3-page .st-tb";
assert.ok(barCss.includes(`html :is(${BARS}) {`), "material rule for every bar");
assert.ok(barCss.includes(`html :is(${BARS})::before {`), "aurora layer for every bar");
const material = barCss.slice(barCss.indexOf(`html :is(${BARS}) {`));
const body = material.slice(0, material.indexOf("}"));
assert.match(body, /height:\s*var\(--wb-h\)/);
assert.match(body, /--wb-h:\s*40px/);
assert.match(body, /background:\s*var\(--wb-c-base\)/, "opaque base colour");
assert.match(body, /backdrop-filter:\s*none/, "never a see-through frost");
assert.match(body, /isolation:\s*isolate/, "::before stays under the bar content");
const before = material.slice(material.indexOf("::before {"));
const beforeBody = before.slice(0, before.indexOf("}"));
assert.match(beforeBody, /z-index:\s*-1/);
assert.match(beforeBody, /pointer-events:\s*none/);
assert.match(beforeBody, /background-size:\s*100vw 100vh/, "aurora slice anchored to the window");
assert.match(beforeBody, /var\(--wb-c-aurora\)/);
assert.match(beforeBody, /saturate\(var\(--g-saturate, var\(--wb-saturate\)\)\)/);

// 2. Live --g-* palette first, --wb-* copies only where it does not exist.
for (const [tok, live] of [
  ["--wb-c-brand", "--g-brand-rgb"],
  ["--wb-c-brand2", "--g-brand2-rgb"],
  ["--wb-c-top", "--g-tint-top"],
  ["--wb-c-bot", "--g-tint-bot"],
  ["--wb-c-tint", "--g-tint-base"],
  ["--wb-c-base", "--gd-aurora-base-1"],
  ["--wb-c-aurora", "--gd-aurora"],
  ["--wb-ink", "--g-t1"],
]) {
  assert.match(barCss, new RegExp(`${tok}:\\s*var\\(${live},`), `${tok} reads ${live} first`);
}

// 3. :root defaults = the default dark glass-desktop palette.
const tokVal = (src, name) => {
  const m = new RegExp(`${name}:\\s*([^;]+);`).exec(strip(src));
  return m && m[1].trim();
};
for (const key of ["brand-rgb", "brand2-rgb", "base-0", "base-1", "base-2", "amb-a", "amb-b", "amb-c", "amb-d", "tint-top", "tint-bot", "tint-base", "t1", "t2", "saturate"]) {
  const want = tokVal(tokens, `--g-${key}`);
  assert.ok(want, `tokens.css has --g-${key}`);
  assert.equal(tokVal(bar, `--wb-${key}`), want, `--wb-${key} default matches --g-${key}`);
}

// 4. Per-theme copies are generated and up to date.
const designTokens = read(here, "design-tokens.css");
const scenes = read(here, "glass-desktop", "themes.css");
assert.equal(themes, generateWindowBar(designTokens, scenes), "window-bar-themes.css is stale: run node scripts/generate-glass-themes.mjs");
assert.ok((themes.match(/:root\[data-theme="/g) || []).length >= 10, "a block per theme");
assert.ok(!/--g-/.test(strip(themes).replace(/--gd-/g, "")), "the generated file only sets --wb-*");

// 5. Both files are loaded, right after the base titlebar.css.
const iTitle = styles.indexOf('styles/titlebar.css');
const iBar = styles.indexOf('styles/window-bar.css');
const iThemes = styles.indexOf('styles/window-bar-themes.css');
assert.ok(iTitle >= 0 && iBar > iTitle && iThemes > iBar, "styles.css imports window-bar.css + themes after titlebar.css");

// 6. No state makes the bar transparent or depends on gd-lite again.
assert.equal(existsSync(join(here, "glass-desktop", "titlebar.css")), false, "glass-desktop/titlebar.css stays removed");
assert.ok(!/titlebar\.css/.test(read(here, "glass-desktop", "index.css")));
assert.ok(!/\.titlebar\b/.test(strip(read(here, "glass-desktop", "shell.css"))), "no gd-lite-only bar band");
assert.ok(!/\.titlebar::after\s*\{\s*background:\s*transparent/.test(strip(read(here, "overlay.css"))), "modal dim reaches the bar");
const base = strip(read(here, "titlebar.css"));
const tb = base.slice(base.indexOf(".titlebar {"));
assert.ok(!/background\s*:/.test(tb.slice(0, tb.indexOf("}"))), "titlebar.css sets no background");
const gaming = strip(read(front, "src", "premium", "gaming", "gaming.css"));
const pgl = gaming.slice(gaming.indexOf(".pgl-bar {"));
assert.ok(gaming.includes(".pgl-bar {"));
assert.ok(!/background\s*:/.test(pgl.slice(0, pgl.indexOf("}"))), "app lock bar takes the shared material");
const admin = strip(read(here, "admin-shell.css"));
const adm = admin.slice(admin.indexOf(".adm-titlebar {"));
assert.ok(admin.includes(".adm-titlebar {"));
const admBody = adm.slice(0, adm.indexOf("}"));
assert.ok(!/background\s*:/.test(admBody), "admin bar takes the shared material");
assert.match(admBody, /height:\s*40px/, "admin bar is 40 px like the app bar");

// 7. Nothing covers the bar: maintenance and the boot splash start under it.
assert.match(strip(read(here, "maintenance.css")), /top:\s*var\(--electron-titlebar-h,\s*40px\)/);
const html = read(front, "index.html");
assert.match(html, /html\.electron-app #boot-splash \{\s*top:\s*40px;/, "splash leaves the bar row");
assert.match(html, /html\.electron-app #boot-splash::after \{[\s\S]*?top:\s*-40px[\s\S]*?var\(--wb-c-aurora/, "splash draws the band until React mounts the bar");

// 8. Screens App.jsx does not render keep the bar (boot placeholder, root crash screen).
const main = read(front, "src", "main.jsx");
assert.match(main, /import\("\.\/components\/DesktopTitleBarSlot\.jsx"\)/);
assert.match(main, /const desktopBar = isElectronDesktop && !isAdminWindow;/);
assert.match(main, /<ErrorBoundary desktopBar=\{desktopBar\}>/);
assert.match(main, /fallback=\{<>\{desktopBar \? <DesktopTitleBarSlot \/> : null\}<AppBootSkeleton \/><\/>\}/);
const eb = read(front, "src", "components", "ErrorBoundary.jsx");
assert.match(eb, /this\.props\.desktopBar && this\.props\.scope !== "pane"/, "pane boundaries never add a second bar");
assert.ok((eb.match(/\{bar\}/g) || []).length >= 2, "crash and recovery screens render the bar");
const slot = read(front, "src", "components", "DesktopTitleBarSlot.jsx");
assert.match(slot, /lazy\(\(\) => import\("\.\/TitleBar"\)\)/);
assert.match(slot, /getDerivedStateFromError/, "a failed bar never takes the screen down");

// 9. Native window colour = the band's base, so a reload / resize never flashes another colour.
const electronMain = read(front, "electron", "main.cjs");
assert.match(electronMain, /backgroundColor: '#17181f'/);
const tauri = join(front, "..", "desktop", "app", "src-tauri", "src");
if (existsSync(tauri)) {
  for (const f of ["main.rs", "premium/features/multi_account.rs", "premium/features/multi_window.rs"]) {
    assert.match(read(tauri, f), /background_color\(tauri::window::Color\(23, 24, 31, 255\)\)/, `${f} window colour`);
  }
}

// 10. Descall Dev chip: only in the Dev app (desktopChannel), styled here, never a bar background.
const titleBar = read(front, "src", "components", "TitleBar.jsx");
assert.match(titleBar, /desktopChannel\(\) === "dev" \? \(/, "chip only in Descall Dev");
assert.match(titleBar, /className="titlebar-channel" aria-hidden="true"/);
const chip = barCss.slice(barCss.indexOf("html .titlebar .titlebar-channel {"));
assert.ok(barCss.includes("html .titlebar .titlebar-channel {"), "chip style lives in window-bar.css");
assert.match(chip.slice(0, chip.indexOf("}")), /pointer-events:\s*none/, "the chip never blocks the drag region");

console.log("windowBar selftest ok");
