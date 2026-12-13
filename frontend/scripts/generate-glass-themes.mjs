#!/usr/bin/env node
/**
 * Generates src/styles/glass/themes.css — theme-aware Liquid Glass tokens for
 * every [data-theme] in src/styles/design-tokens.css (dark, light, premium).
 *
 * The default dark theme is NOT generated: it uses the approved mockup values
 * verbatim (src/styles/glass/tokens.css). Every other theme keeps the same
 * materials/geometry and derives tint + ambient from its own palette:
 *   brand     ← --primary          brand-hi ← --text-link
 *   brand2    ← --primary-2        (second ambient light)
 *   base/deep ← --surface-0/1      text     ← --text-1
 * Light-scheme themes get a light material (white glass, dark text).
 *
 * Run: node scripts/generate-glass-themes.mjs   (selftest checks it is current)
 */
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const tokensPath = join(here, "..", "src", "styles", "design-tokens.css");
const outPath = join(here, "..", "src", "styles", "glass", "themes.css");

function hexToRgb(hex) {
  const h = String(hex || "").trim().replace("#", "");
  if (!/^[0-9a-f]{6}$/i.test(h)) return null;
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
}
const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
const rgb = (c) => c.join(",");
const hex = (c) => "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("").toUpperCase();
const lin = (v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
/** WCAG contrast ratio of two opaque colours. */
export const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

/**
 * Solid brand fill for buttons, badges and the own bubble that carry text (Dec 2026, owner:
 * "every text must be visible on every theme"): white text and its 92 % meta >= 4.5:1. The brand is deepened
 * toward its own darkest shade until white passes; a light brand (yellow, mint) that would
 * turn muddy keeps its colour and gets dark ink instead.
 */
export function brandFill(brand, onPrimary) {
  const white = [255, 255, 255];
  const ink = hexToRgb(onPrimary);
  // Text and its 92 % meta (ticks, time) both >= 4.5:1.
  const reads = (f, k) => contrast(k, f) >= 4.5 && contrast(f.map((v, i) => v * 0.08 + k[i] * 0.92), f) >= 4.5;
  if (ink && lum(ink) < 0.2 && reads(brand, ink)) return { fill: brand, ink };
  for (let t = 0; t <= 0.42 + 1e-9; t += 0.02) {
    const f = mix(brand, [6, 8, 20], t);
    if (reads(f, white)) return { fill: f, ink: white };
  }
  const dark = ink && lum(ink) < 0.2 ? ink : [16, 17, 24];
  return { fill: brand, ink: dark };
}

/**
 * Accent ink on dark surfaces (links, @mentions on the incoming bubble, the unread line, desk
 * accent text): the theme's link colour lifted toward white until it reads >= 4.6:1 on the
 * brightest place it sits, a @mention chip (16 % brand over the incoming bubble top). Several
 * purple / pink themes had a link colour at 3.2-4.4:1 there (Dec 2026 contrast scene).
 */
export const ACCENT_REF_BUBBLE = [50, 56, 74];
export function readableAccent(link, brand) {
  const chip = mix(ACCENT_REF_BUBBLE, brand, 0.16);
  for (let t = 0; t <= 1 + 1e-9; t += 0.02) {
    const c = mix(link, [255, 255, 255], t);
    if (contrast(c, chip) >= 4.6) return c;
  }
  return [255, 255, 255];
}

export function parseThemes(css) {
  const out = [];
  const re = /\[data-theme="([\w-]+)"\]\s*\{([\s\S]*?)\n\}/g;
  let m;
  while ((m = re.exec(css))) {
    const [, name, body] = m;
    const get = (k) => (new RegExp(`--${k}:\\s*([^;]+);`).exec(body) || [])[1]?.trim();
    const scheme = (/color-scheme:\s*(\w+)/.exec(body) || [])[1] || "dark";
    out.push({ name, scheme, primary: get("primary"), primary2: get("primary-2"), surface0: get("surface-0"), surface1: get("surface-1"), text1: get("text-1"), link: get("text-link"), onPrimary: get("on-primary") });
  }
  return out;
}

const DARK_DEFAULT = { primary: "#587AF5", primary2: "#4A68E0" };

export function themeBlock(t, scope = "html.glass-ui") {
  const brand = hexToRgb(t.primary) || hexToRgb(DARK_DEFAULT.primary);
  const brand2 = hexToRgb(t.primary2) || mix(brand, [0, 0, 0], 0.15);
  const light = t.scheme === "light";
  const link = hexToRgb(t.link) || mix(brand, [255, 255, 255], 0.35);
  const s0 = hexToRgb(t.surface0) || (light ? [242, 243, 245] : [17, 18, 20]);
  const s1 = hexToRgb(t.surface1) || (light ? [255, 255, 255] : [30, 31, 34]);
  const text = hexToRgb(t.text1) || (light ? [46, 51, 56] : [242, 243, 245]);
  const sel = `${scope}[data-theme="${t.name}"]`;
  const fill = brandFill(brand, t.onPrimary);
  if (light) {
    const deep = mix(s0, brand, 0.04);
    return `${sel} {
  --g-scheme: light;
  --g-brand: ${hex(brand)};
  --g-brand-rgb: ${rgb(brand)};
  --g-brand-hi: ${hex(link)};
  --g-brand2-rgb: ${rgb(brand2)};
  --g-deep: ${hex(deep)};
  --g-edge-rgb: ${rgb(deep)}; --g-ring: ${hex(mix(s0, s1, 0.5))};
  --g-base-0: ${hex(mix(s1, brand, 0.05))};
  --g-base-1: ${hex(mix(s0, s1, 0.5))};
  --g-base-2: ${hex(mix(s0, [0, 0, 0], 0.03))};
  --g-amb-a: 0.22; --g-amb-b: 0.16; --g-amb-c: 0.10; --g-amb-d: 0.14; --g-glow: 0.26;
  /* Ink is dark enough for WCAG AA on the white frost (t3 ≈ 5.8:1 on #FBFBFC). */
  --g-t1: rgba(10,12,22,0.94); --g-t2: rgba(22,26,42,0.82); --g-t3: rgba(28,32,48,0.70); --g-t4: rgba(28,32,48,0.52);
  --g-tint-top: rgba(255,255,255,0.88); --g-tint-bot: rgba(255,255,255,0.74); --g-tint-base: rgba(255,255,255,0.80);
  --g-heavy-top: rgba(255,255,255,0.94); --g-heavy-bot: rgba(255,255,255,0.84); --g-heavy-base: rgba(255,255,255,0.88);
  --g-chip-bg: rgba(255,255,255,0.74); --g-lens-top: rgba(255,255,255,0.96); --g-lens-bot: rgba(255,255,255,0.86);
  --g-shadow: 0 12px 32px rgba(20,30,60,0.14), 0 2px 6px rgba(20,30,60,0.10);
  --g-shadow-heavy: 0 24px 64px rgba(20,30,60,0.20), 0 4px 14px rgba(20,30,60,0.10);
  --g-rim-a: rgba(255,255,255,0.95); --g-rim-b: rgba(255,255,255,0.40); --g-rim-c: rgba(255,255,255,0.10); --g-rim-d: rgba(255,255,255,0.30); --g-rim-e: rgba(255,255,255,0.70);
  --g-refract-a: rgba(255,255,255,0.55); --g-refract-b: rgba(255,255,255,0.25);
  --g-hair: rgba(0,0,0,0.12);
  --g-fill: rgba(0,0,0,0.05); --g-fill-hair: rgba(0,0,0,0.08);
  --g-field-bg: rgba(255,255,255,0.62); --g-field-shadow: inset 0 1px 2px rgba(0,0,0,0.06), inset 0 0 0 0.5px rgba(0,0,0,0.10);
  --g-apple-bg: #000; --g-apple-fg: #fff;
  --g-seg-on: rgba(10,12,22,0.92);
  --g-solid: ${hex(mix(s1, s0, 0.3))}; --g-solid-heavy: ${hex(s1)};
  --g-contrast-border: rgba(0,0,0,0.55);
  --g-on-brand: #fff;
  --g-cta-top: rgba(${rgb(mix(brand, [255, 255, 255], 0.2))},0.97); --g-cta-bot: rgba(${rgb(mix(brand, [0, 0, 0], 0.05))},0.97);
  --g-brand-fill: ${hex(fill.fill)}; --g-brand-fill-ink: ${hex(fill.ink)};
}`;
  }
  const deep = mix(s0, [0, 0, 0], 0.2);
  return `${sel} {
  --g-scheme: dark;
  --g-brand: ${hex(brand)};
  --g-brand-rgb: ${rgb(brand)};
  --g-brand-hi: ${hex(readableAccent(link, brand))};
  --g-brand2-rgb: ${rgb(brand2)};
  --g-deep: ${hex(deep)};
  --g-edge-rgb: ${rgb(deep)}; --g-ring: ${hex(mix(s0, s1, 0.5))};
  --g-base-0: ${hex(mix(s1, brand, 0.06))};
  --g-base-1: ${hex(mix(s0, s1, 0.6))};
  --g-base-2: ${hex(mix(s0, [0, 0, 0], 0.1))};
  --g-t1: rgba(${rgb(mix(text, [255, 255, 255], 0.5))},0.96); --g-t2: rgba(${rgb(text)},0.72); --g-t3: rgba(${rgb(text)},0.62); --g-t4: rgba(${rgb(text)},0.28);
  --g-tint-base: rgba(${rgb(s1)},0.22);
  --g-heavy-base: rgba(${rgb(mix(s1, [0, 0, 0], 0.15))},0.62);
  --g-solid: ${hex(mix(s1, [0, 0, 0], 0.05))}; --g-solid-heavy: ${hex(s1)};
  --g-cta-top: rgba(${rgb(mix(brand, [255, 255, 255], 0.2))},0.95); --g-cta-bot: rgba(${rgb(mix(brand, [0, 0, 0], 0.05))},0.95);${hexToRgb(t.onPrimary) ? `\n  --g-on-brand: ${t.onPrimary};` : ""}
  --g-brand-fill: ${hex(fill.fill)}; --g-brand-fill-ink: ${hex(fill.ink)};
}`;
}

const IOS_BANNER = `/* GENERATED by scripts/generate-glass-themes.mjs, do not edit by hand.
   Theme-aware Liquid Glass tokens (2.9.151). The default dark theme uses the
   approved mockup values in tokens.css; every other theme derives its tint and
   ambient light from its own palette in design-tokens.css. */`;

const DESKTOP_BANNER = `/* GENERATED by scripts/generate-glass-themes.mjs, do not edit by hand.
   Desktop and web copy of the iPhone Liquid Glass theme tokens. The
   declarations match src/styles/glass/themes.css for every theme. */`;

export function generate(css, scope = "html.glass-ui") {
  const themes = parseThemes(css).filter((t) => t.name !== "dark");
  const banner = scope === "html.glass-desktop" ? DESKTOP_BANNER : IOS_BANNER;
  return `${banner}

${themes.map((t) => themeBlock(t, scope)).join("\n\n")}
`;
}

const desktopPath = join(here, "..", "src", "styles", "glass-desktop", "palette.css");
const scenesPath = join(here, "..", "src", "styles", "glass-desktop", "themes.css");
const windowBarPath = join(here, "..", "src", "styles", "window-bar-themes.css");

/* Desktop title bar (src/styles/window-bar.css). The bar reads the live --g-* palette
   first and these --wb-* copies only where --g-* does not exist (glass-desktop off,
   before lib/glassDesktop.js ran, a window without the glass stylesheet), so it is
   themed in every state. Same values as palette.css + glass-desktop/themes.css. */
const WB_KEYS = ["brand-rgb", "brand2-rgb", "base-0", "base-1", "base-2", "amb-a", "amb-b", "amb-c", "amb-d", "tint-top", "tint-bot", "tint-base", "t1", "t2", "saturate", "scene"];

function declarations(body) {
  const out = [];
  for (const raw of body.replace(/\/\*[\s\S]*?\*\//g, "").split(";")) {
    const m = /^\s*(--[\w-]+)\s*:\s*([\s\S]+?)\s*$/.exec(raw);
    if (m) out.push([m[1], m[2].replace(/\s+/g, " ")]);
  }
  return out;
}

function wbDecls(body) {
  const out = [];
  for (const [k, v] of declarations(body)) {
    if (k === "--gd-aurora-base-1") { out.push(["--wb-aurora-base-1", v]); continue; }
    const key = k.replace(/^--g-/, "");
    if (k.startsWith("--g-") && WB_KEYS.includes(key)) out.push([`--wb-${key}`, v]);
  }
  return out;
}

export function generateWindowBar(css, scenesCss = "") {
  const blocks = new Map();
  for (const t of parseThemes(css).filter((x) => x.name !== "dark")) {
    const body = themeBlock(t, "x").replace(/^[^{]*\{/, "").replace(/\}\s*$/, "");
    blocks.set(t.name, wbDecls(body));
  }
  const re = /html\.glass-desktop\[data-theme="([\w-]+)"\]\s*\{([\s\S]*?)\n\}/g;
  let m;
  while ((m = re.exec(scenesCss))) {
    const cur = blocks.get(m[1]) || [];
    const extra = wbDecls(m[2]);
    const keys = new Set(extra.map(([k]) => k));
    blocks.set(m[1], [...cur.filter(([k]) => !keys.has(k)), ...extra]);
  }
  const body = [...blocks].filter(([, d]) => d.length).map(([name, d]) =>
    `:root[data-theme="${name}"] {\n${d.map(([k, v]) => `  ${k}: ${v};`).join("\n")}\n}`);
  return `/* GENERATED by scripts/generate-glass-themes.mjs, do not edit by hand.
   Title bar palette per theme (--wb-*), read by src/styles/window-bar.css only where
   the live --g-* palette does not exist. Values match glass-desktop/palette.css and
   glass-desktop/themes.css. The default dark values are in window-bar.css. */

${body.join("\n\n")}
`;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const css = readFileSync(tokensPath, "utf8");
  const next = generate(css);
  const desktop = generate(css, "html.glass-desktop");
  const windowBar = generateWindowBar(css, readFileSync(scenesPath, "utf8"));
  if (process.argv.includes("--check")) {
    const cur = readFileSync(outPath, "utf8");
    const curDesktop = readFileSync(desktopPath, "utf8");
    const curBar = readFileSync(windowBarPath, "utf8");
    if (cur !== next || curDesktop !== desktop || curBar !== windowBar) {
      console.error("theme palettes are stale — run node scripts/generate-glass-themes.mjs");
      process.exit(1);
    }
    console.log("theme palettes up to date");
  } else {
    writeFileSync(outPath, next);
    writeFileSync(desktopPath, desktop);
    writeFileSync(windowBarPath, windowBar);
    console.log("wrote", outPath, desktopPath, "and", windowBarPath, parseThemes(css).length - 1, "themes");
  }
}
