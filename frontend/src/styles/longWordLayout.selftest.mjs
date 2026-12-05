// Long German / Russian words on a 390 px phone (night pass, Dec 2026). Seen in the de audit:
//  - iPhone Settings sub-page header: "< Einstellungen" ran under a long title ("Serien und
//    Aufgaben", "Benachrichtigungen", "Wallet und Verdienst") because the title sat between
//    fixed 104 px gutters. The header is now a 3-column grid and both sides ellipsize.
//  - Notifications / streaks load-error card: "Erneut versuchen" ran off the card and the
//    warning icon was squeezed; the card wraps and the text column can shrink.
//  - Descall+ feature tile: "Benachrichtigungen" / "Benachrichtigungsprofile" overflowed the
//    160 px tile; name and description hyphenate (html lang follows the UI language) or break.
//   node src/styles/longWordLayout.selftest.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const read = (p) => readFileSync(join(here, p), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Every block for the exact selector, joined (a selector can be declared in two places).
const rule = (css, sel) => {
  const re = new RegExp(`(?:^|[}\\n])\\s*${esc(sel)}\\s*\\{([^}]*)\\}`, "g");
  return [...css.matchAll(re)].map((m) => m[1]).join(";");
};

// 1. iPhone Settings header
const glass = read("glass/settings.css");
const HDR = "html.glass-ui .user-settings.is-mobile.g-settings .us-main-header:not(.s3-nav)";
const hdr = rule(glass, HDR);
assert.match(hdr, /display:\s*grid/, "header is a grid");
assert.match(hdr, /grid-template-columns:\s*minmax\(0,\s*1fr\)\s+minmax\(0,\s*max-content\)\s+minmax\(0,\s*1fr\)/, "title column between two equal sides");
const title = rule(glass, `${HDR} .us-mobile-title`);
assert.match(title, /position:\s*static/, "title no longer absolutely placed over the back label");
assert.match(title, /min-width:\s*0/);
assert.match(title, /text-overflow:\s*ellipsis/);
const backLabel = rule(glass, "html.glass-ui .user-settings.is-mobile.g-settings .us-main-header .s3-back > span");
assert.match(backLabel, /text-overflow:\s*ellipsis/, "back label ellipsizes");
assert.match(backLabel, /white-space:\s*nowrap/);
assert.match(rule(glass, `${HDR} > .us-text-back`), /min-width:\s*0/);

// 2. Load-error card
const rg = read("reengage.css");
assert.match(rule(rg, ".rg-state-card"), /flex-wrap:\s*wrap/, "retry button wraps under the text");
const body = rule(rg, ".rg-state-card > div");
assert.match(body, /min-width:\s*0/);
assert.match(body, /overflow-wrap:\s*(?:break-word|anywhere)/);
assert.match(rule(rg, ".rg-state-card > svg"), /flex:\s*none/, "icon keeps its size");

// 3. Descall+ tiles
const premium = readFileSync(join(here, "../premium/premium.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
assert.match(premium, /\.pp-tile\s*\{\s*min-width:\s*0;?\s*\}/, "tile can shrink in its grid cell");
for (const sel of [".pp-tile-name", ".pp-tile-desc"]) {
  const r = rule(premium, sel);
  assert.match(r, /overflow-wrap:\s*(?:break-word|anywhere)/, `${sel} breaks a long word`);
  assert.match(r, /(^|[;\s])hyphens:\s*auto/, `${sel} hyphenates`);
}

console.log("longWordLayout.selftest ok");
