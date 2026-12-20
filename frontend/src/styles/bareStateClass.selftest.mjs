// No stylesheet may style a bare state class (Dec 2026, owner screenshot "Sunucuya katıl >
// Keşfet" while loading: the skeleton cards' icons hung off the top edge).
//
// admin-moddesk.css had `.is-skel { display: flex }`. The admin chunk is lazy, so after an admin
// opened Yönetici Paneli once, EVERY `.is-skel` in the app turned into a flex row: the Keşfet
// skeleton card (`.ksf-card.is-skel`) laid its empty cover out at width 0 and its body shrank to
// the footer, so the icon sat on the card's top edge. The same class of leak: shop2-ui.css
// `.is-green / .is-red { color: var(--s2-*) !important }` (outside the market the variable is
// unset, so every admin / new-create `.is-red` button lost its own text colour) and
// profile-media-picker.css `.is-hl { outline }` (outlined the onboarding hero, the admin shop
// preview and timeline bars).
//
// Rule: a selector part may not be ONLY state classes (`.is-x`, `.has-x`, pseudo classes
// allowed). Put the component class next to it (`.ksf-card.is-skel`) or a root before it
// (`.mdk .is-skel`).
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, "..");

const files = [];
(function walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith(".css")) files.push(p);
  }
})(src);

function splitTop(sel) {
  const out = [];
  let depth = 0;
  let cur = "";
  for (const ch of sel) {
    if (ch === "(") depth += 1;
    if (ch === ")") depth -= 1;
    if (ch === "," && depth === 0) { out.push(cur); cur = ""; } else cur += ch;
  }
  out.push(cur);
  return out.map((s) => s.trim()).filter(Boolean);
}

export function bareStateSelectors(css) {
  const found = [];
  const text = css.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const m of text.matchAll(/([^{};]+)\{/g)) {
    const sel = m[1].trim();
    if (!sel || sel.startsWith("@") || /^(from|to|\d+(\.\d+)?%)\b/.test(sel)) continue;
    for (const part of splitTop(sel)) {
      // :is() / :where() / :has() with a component class scope the rule; other pseudos do not.
      const bare = part.replace(/:(not|nth-[a-z-]+)\((?:[^()]|\([^()]*\))*\)/g, "").replace(/::?[a-z-]+(?!\()/g, "");
      if (/^(\.(is|has)-[a-z0-9_-]+)+$/i.test(bare)) found.push(part);
    }
  }
  return found;
}

// The checker itself.
assert.deepEqual(bareStateSelectors(".is-skel { display: flex; }"), [".is-skel"]);
assert.deepEqual(bareStateSelectors(".a, .is-red:hover { color: red }"), [".is-red:hover"]);
assert.deepEqual(bareStateSelectors(".mdk .is-skel { } .ksf-card.is-skel { } :where(.s2-root) .is-red { }"), []);
assert.deepEqual(bareStateSelectors(":is(.a, .b).is-hl { } .is-x:not(.y) { }"), [".is-x:not(.y)"]);
assert.deepEqual(bareStateSelectors("@keyframes k { 0% { opacity: 0 } to { opacity: 1 } }"), []);

const bad = [];
for (const f of files) {
  for (const sel of bareStateSelectors(readFileSync(f, "utf8"))) bad.push(`${relative(src, f)}: ${sel}`);
}
assert.deepEqual(bad, [], `bare state-class selectors leak into every component once the file loads:\n${bad.join("\n")}`);

// The Keşfet skeleton keeps its cover (block, full width) even with the admin chunk loaded.
const moddesk = readFileSync(join(here, "admin-moddesk.css"), "utf8");
assert.match(moddesk, /\.mdk \.is-skel \{ display: flex;/);

console.log(`bareStateClass selftest: ok (${files.length} stylesheets)`);
