// Text visibility on every theme (Dec 2026, owner: "every text must be visible on every
// theme"). Token-level guards; the rendered check is the `contrast` scene of
// e2e/deskNav/run.cjs (every theme x every surface, WCAG 4.5 / 3).
//  1. scripts/generate-glass-themes.mjs brandFill: the solid brand under text (buttons, badges,
//     own bubble) gives its ink and the 0.92 meta >= 4.5:1 on every theme, and the generated
//     palettes carry it (--g-brand-fill / --g-brand-fill-ink).
//     The accent ink (--g-brand-hi: links, @mentions) reads on a mention chip on every dark theme.
//     The shop (s2) themes' own bubble (gradient top + solid twin) does the same.
//  2. Desktop secondary inks (--gd-t2 / --gd-t3) are >= 4.5:1 on a frosted panel as bright as
//     the dimmed shop scenes get (L 0.10) for every generated dark theme.
//  3. Shop scene dim: every s2 scene has an entry, and the dim brings its brightest part to
//     the target (or the cap); shop2-c3.css carries it; shell.css paints it under the panels.
//  4. Desk nav: ink from the theme tokens, no layer opacity on muted rows / channels, text-safe
//     badge fill, light-theme presence dots >= 3:1 on their white ring.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const read = (p) => readFileSync(join(here, p), "utf8");
const gen = await import("../../scripts/generate-glass-themes.mjs");
const h = (x) => [1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16));
const rgbaOf = (s) => {
  const m = /rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)/.exec(s);
  return m ? { c: [+m[1], +m[2], +m[3]], a: +m[4] } : null;
};
const over = (fg, a, bg) => fg.map((v, i) => v * a + bg[i] * (1 - a));

const tokens = read("design-tokens.css");
const themes = gen.parseThemes(tokens);
const palette = read("glass-desktop/palette.css");

// 1. Brand fill.
for (const t of themes) {
  const r = gen.brandFill(h(t.primary || "#587AF5"), t.onPrimary);
  const meta = r.fill.map((v, i) => r.ink[i] * 0.92 + v * 0.08);
  assert.ok(gen.contrast(r.ink, r.fill) >= 4.5, `${t.name}: brand fill ink ${gen.contrast(r.ink, r.fill).toFixed(2)}`);
  assert.ok(gen.contrast(meta, r.fill) >= 4.5, `${t.name}: brand fill meta ${gen.contrast(meta, r.fill).toFixed(2)}`);
  if (t.name === "dark") continue;
  const block = new RegExp(`html\\.glass-desktop\\[data-theme="${t.name}"\\]\\s*\\{[^}]*--g-brand-fill:\\s*#[0-9A-F]{6}; --g-brand-fill-ink:\\s*#[0-9A-F]{6};`);
  assert.match(palette, block, `${t.name}: palette.css carries the brand fill`);
}
for (const p of ["glass-desktop/tokens.css", "glass/tokens.css"]) {
  assert.match(read(p), /--g-brand-fill:\s*#4B68D1; --g-brand-fill-ink:\s*#FFFFFF;/, `${p}: default brand fill`);
}
assert.ok(gen.contrast([255, 255, 255], h("#4B68D1")) >= 4.5, "default brand fill");
// Accent ink (links, @mentions, unread line) on every dark generated + shop theme: >= 4.5:1 on a
// @mention chip over the incoming bubble.
{
  let n = 0;
  for (const css of [palette, read("shop2-c3.css")]) {
    for (const m of css.matchAll(/(?:html\.glass-desktop|:is\(html\.glass-desktop, html\.glass-ui\))\[data-theme="([a-z0-9-]+)"\]\s*\{([^}]*)\}/g)) {
      const body = m[2];
      if (!/--g-scheme:\s*dark/.test(body)) continue;
      const hi = /--g-brand-hi:\s*(#[0-9A-F]{6})/.exec(body);
      const br = /--g-brand-rgb:\s*(\d+),\s*(\d+),\s*(\d+)/.exec(body);
      if (!hi || !br) continue;
      const chip = over([+br[1], +br[2], +br[3]], 0.16, gen.ACCENT_REF_BUBBLE);
      assert.ok(gen.contrast(h(hi[1]), chip) >= 4.5, `${m[1]}: accent ink ${hi[1]} ${gen.contrast(h(hi[1]), chip).toFixed(2)} on a mention chip`);
      n += 1;
    }
  }
  assert.ok(n >= 60, `accent inks checked (${n})`);
}
// Shop (s2) themes: the own bubble's top stop and its solid twin (Reduce Transparency /
// gd-lite) carry white text and the 0.92 ticks at >= 4.5:1.
{
  const shop = read("shop2-c3.css");
  let n = 0;
  for (const m of shop.matchAll(/\[data-theme="(s2-[a-z-]+)"\]\s*\{[^}]*?--dbub-own: linear-gradient\(\d+deg, rgba\((\d+), (\d+), (\d+), [\d.]+\)[^;]*;\s*--dbub-own-solid: (#[0-9A-F]{6});/g)) {
    for (const fill of [[+m[2], +m[3], +m[4]], h(m[5])]) {
      const meta = fill.map((v) => 255 * 0.92 + v * 0.08);
      assert.ok(gen.contrast(meta, fill) >= 4.5, `${m[1]}: own bubble ticks ${gen.contrast(meta, fill).toFixed(2)} on ${fill}`);
    }
    n += 1;
  }
  assert.ok(n >= 30, `s2 own bubbles checked (${n})`);
}

// 2. Desktop secondary ink on a bright frosted panel. --gd-t2 / --gd-t3 = color-mix(t2|t3, t1 >= 50 %).
{
  const desk = read("glass-desktop/tokens.css");
  const pct = (name) => Number(new RegExp(`--${name}:\\s*color-mix\\(in srgb, var\\(--g-t\\d\\), var\\(--g-t1\\) (\\d+)%\\)`).exec(desk)[1]) / 100;
  const p2 = pct("gd-t2");
  const p3 = pct("gd-t3");
  assert.ok(p2 >= 0.5 && p3 >= 0.5, "gd-t2 / gd-t3 lean >= 50 % toward t1");
  const panel = [86, 90, 102]; // L ~ 0.10: the brightest frosted panel measured after the scene dim
  for (const m of palette.matchAll(/html\.glass-desktop\[data-theme="([\w-]+)"\]\s*\{([^}]*)\}/g)) {
    if (/--g-scheme:\s*light/.test(m[2])) continue;
    const t1 = rgbaOf(/--g-t1:\s*(rgba\([^)]*\))/.exec(m[2])[1]);
    const t3 = rgbaOf(/--g-t3:\s*(rgba\([^)]*\))/.exec(m[2])[1]);
    // color-mix of two rgba: premultiplied mix, then composite.
    const a = t3.a * (1 - p3) + t1.a * p3;
    const c = t3.c.map((v, i) => (v * t3.a * (1 - p3) + t1.c[i] * t1.a * p3) / a);
    const ink = over(c, a, panel);
    assert.ok(gen.contrast(ink, panel) >= 4.5, `${m[1]}: --gd-t3 on a bright panel ${gen.contrast(ink, panel).toFixed(2)}`);
  }
}

// 3. Scene dim.
{
  const dim = JSON.parse(readFileSync(join(here, "..", "..", "backend", "catalog", "shop2", "c3", "scene-dim.json"), "utf8"));
  const { TARGET, MAX, dimFor } = await import("../../backend/catalog/shop2/c3/scene-dim.mjs");
  const shop = read("shop2-c3.css");
  for (const [slug, { peak, dim: d }] of Object.entries(dim)) {
    assert.equal(d, Number(dimFor(peak).toFixed(2)), `${slug}: dim follows the formula`);
    if (d < MAX) assert.ok(peak * (1 - d) ** 2.2 <= TARGET * 1.12, `${slug}: dimmed peak ${(peak * (1 - d) ** 2.2).toFixed(3)} near ${TARGET}`);
    if (d > 0) assert.match(shop, new RegExp(`html\\.glass-desktop\\[data-theme="s2-${slug}"\\]\\s*\\{[^}]*--gd-scene-dim:\\s*${d};`), `${slug}: shop2-c3.css carries the dim`);
  }
  const shell = read("glass-desktop/shell.css");
  assert.match(shell, /html\.glass-desktop \.app-root::before\s*\{[^}]*background:\s*rgba\(var\(--g-edge-rgb, 13, 14, 19\), var\(--gd-scene-dim, 0\)\)/, "the window layer paints the scene dim");
}

// 4. Desk nav.
{
  const home = read("desk-nav-home.css").replace(/\/\*[\s\S]*?\*\//g, "");
  for (const k of ["t1", "t2", "t3"]) assert.match(home, new RegExp(`--dn-${k}:\\s*var\\(--gd-${k},`), `--dn-${k} follows the theme ink`);
  assert.doesNotMatch(home, /\.dnav-row\.is-mut\s*\{\s*opacity/, "muted rows dim their ink, not the layer");
  assert.match(home, /--dn-danger:\s*var\(--gd-badge-fill/, "count badges use the text-safe fill");
  const lightBlock = /html:is\(\[data-theme="light"\], \.theme-light\) \.dnav-home\s*\{([^}]*)\}/.exec(home)[1];
  for (const k of ["online", "idle", "dnd", "offline"]) {
    const c = new RegExp(`--dn-${k}:\\s*(#[0-9A-Fa-f]{6})`).exec(lightBlock)[1];
    assert.ok(gen.contrast(h(c), [255, 255, 255]) >= 3, `light ${k} dot ${gen.contrast(h(c), [255, 255, 255]).toFixed(2)} on the white ring`);
  }
  const server = read("desk-nav-server.css").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(server, /\.dnav-chw\.is-muted > \.dnav-chr\s*\{\s*opacity/, "muted channels dim their ink, not the layer");
  const badge = /--gd-badge-fill:\s*(#[0-9A-F]{6})/.exec(read("glass-desktop/tokens.css"))[1];
  assert.ok(gen.contrast([255, 255, 255], h(badge)) >= 4.5, `badge fill ${badge}`);
  for (const p of ["desk-nav-rail.css", "desk-nav-server.css", "desk-nav-main.css"]) {
    assert.doesNotMatch(read(p).replace(/\/\*[\s\S]*?\*\//g, ""), /background:\s*#f2545b;\s*color:\s*#fff/i, `${p}: no #f2545b under white text`);
  }
}

console.log("themeContrast selftest OK");
