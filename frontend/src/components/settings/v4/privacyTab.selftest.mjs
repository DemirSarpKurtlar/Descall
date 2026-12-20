// node src/components/settings/v4/privacyTab.selftest.mjs
// Ayarlar › Gizlilik (Settings v4, owner pick draft B): wiring, copy and styles. The rendered
// checks (layout, switches on their rows, preview, saves) are e2e/settingsV4Privacy.e2e.cjs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const rd = (f) => readFileSync(new URL(f, import.meta.url), "utf8");
const tab = rd("./PrivacyTab.jsx");
const preview = rd("./PrivacyTabPreview.jsx");
const apps = rd("./PrivacyTabApps.jsx");
const exp = rd("./PrivacyTabExport.jsx");
const parts = rd("./PrivacyTabParts.jsx");
const panel = rd("../../layout/UserPanel.jsx");
const css = rd("../../../styles/settings-v4-privacy.css");
const hook = rd("../../../hooks/useActivity.js");
const hover = rd("../../social/UserHoverCard.jsx");

// UserPanel renders the tab (only the privacy case changed).
assert.match(panel, /case "privacy":[\s\S]{0,200}<PrivacyTab\b[\s\S]{0,300}openTab=\{openTab\}/);
assert.ok(!/function PrivacySettingsSection/.test(panel), "old section moved out");

// The preview is computed by the server's rule module, never by its own rules.
assert.match(tab, /import \{[^}]*previewFor[^}]*\} from "..\/..\/..\/..\/backend\/lib\/privacyRules\.mjs"/);
assert.match(tab, /previewFor\(\{\s*viewer,/);
assert.ok(!/show_game_activity\s*&&|relation ===/.test(preview), "the preview only renders what previewFor says");

// Every control of the draft (test ids the e2e and older tests use).
for (const id of ["s4g-privacy", "s4g-audience", "s4g-game", "s4g-app", "s4g-browser", "s4g-usage", "read-receipts-row", "s4g-typing", "s4g-analytics", "s4g-errors", "s4g-legal-privacy", "s4g-legal-terms", "s4g-blocked", "s4g-blocked-manage", "s4g-desktop-note"]) {
  assert.ok(tab.includes(`"${id}"`), `test id ${id}`);
}
for (const id of ["s4g-preview", "s4g-viewer", "s4g-pv-activity", "s4g-pv-seen", "s4g-pv-typing", "s4g-pv-legend", "s4g-pv-chat"]) assert.ok(preview.includes(`"${id}"`), `preview test id ${id}`);
for (const id of ["s4g-never", "s4g-never-add", "s4g-never-chip", "s4g-apps-sheet", "s4g-apps-search"]) assert.ok(apps.includes(`"${id}"`), `apps test id ${id}`);
for (const id of ["s4g-export", "s4g-export-open", "s4g-export-secret", "s4g-export-run"]) assert.ok(exp.includes(`"${id}"`), `export test id ${id}`);

// Real endpoints and behaviour.
assert.match(tab, /authedRequest\("\/api\/privacy", \{ method: "PUT", body: \{ \[key\]: next \} \}\)/);
assert.match(tab, /authedRequest\("\/api\/read-receipts", \{ method: "PUT", body: \{ enabled: next \} \}\)/);
assert.match(tab, /privacy: privacyValue\(a\)/, "audience saved as the stored privacy value");
assert.match(tab, /hidden_apps: list/);
assert.match(tab, /openTab\?\.\("security"\)/);
assert.match(tab, /getElementById\("blocked-users"\)/, "scroll target kept by the Güvenlik tab");
assert.match(tab, /n < tries\) setTimeout\(step, every\)/, "tolerant when the anchor is missing");
assert.match(tab, /\{scanner \?[\s\S]{0,300}s4g-game/, "game / app / browser only where the scanner runs");
assert.match(exp, /exportNeeds\(s\)/);
assert.match(apps, /<GroupSheet\b/, "picker is a portaled glass sheet");
assert.match(css, /\.gs-scrim:has\(> \.s4g-apps-sheet\) \{\s*z-index: 100060;/, "sheet above the Settings window (z 100001)");

// Applied before activity leaves the device, matched on the detected identity.
assert.match(hook, /resolveActivity\(processList, db, \(e\) => activityShareable\(\{ appName: e\.name, appType: e\.type \}, settings\)(?:, ranking)?\)/);
assert.match(hook, /'hidden_apps' in clean\) clean\.hidden_apps = normalizeHiddenApps/);
// Server members and the Descall time reach the hover card through the gated glance route.
assert.match(hover, /\/api\/activity\/user\/\$\{encodeURIComponent\(id\)\}\/glance/);

// Switch: role=switch, always on the right (flex: none control column).
assert.match(parts, /role="switch"/);
assert.match(css, /\.s4g-ctl \{\s*flex: none;/);
assert.match(css, /\.s4g-tg::before \{[^}]*inset: -9px 0;/, "44 px hit area");

// Styles: own prefix, type scale only, every required variant.
const noComments = css.replace(/\/\*[\s\S]*?\*\//g, "");
const selectors = noComments.match(/(^|\})\s*([^{}@]+)\{/g) || [];
for (const sel of selectors) {
  const s = sel.replace(/^\}?\s*/, "").replace(/\{$/, "").trim();
  if (!s || /^(from|to|\d+%)$/.test(s)) continue;
  assert.ok(/\.s4g|\.gs-scrim:has\(> \.s4g/.test(s), `selector without the s4g- prefix: ${s}`);
}
for (const m of noComments.matchAll(/font-size:\s*([^;]+);/g)) assert.match(m[1], /^var\(--fs-\d+\)$/, `font size token: ${m[1]}`);
for (const want of ['[data-theme="light"] .s4g', "html.a11y-solid .s4g", "html.gd-lite .s4g", "html.electron-app .s4g", "prefers-reduced-transparency", "prefers-reduced-motion", "@container s4g (min-width: 760px)", "pointer: coarse", ":focus-visible"]) {
  assert.ok(css.includes(want), `css: ${want}`);
}
assert.ok(!/animation:[^;]*infinite/.test(noComments), "no infinite animation at rest");

// Copy: every s4g key in all 7 live locales, no emoji, no raw text in JSX.
const locales = ["en", "tr", "de", "es", "fr", "pt-BR", "ru"];
const flat = (o, p = "") => Object.entries(o).flatMap(([k, v]) => (v && typeof v === "object" ? flat(v, `${p}${k}.`) : [`${p}${k}`]));
const catalogs = {};
for (const loc of locales) {
  const mod = await import(new URL(`../../../i18n/locales/privacyTab.${loc}.js`, import.meta.url));
  catalogs[loc] = Object.values(mod)[0];
  assert.ok(rd(`../../../i18n/locales/${loc}.js`).includes(`privacyTab.${loc}.js`), `${loc}.js imports privacyTab.${loc}.js`);
}
const enKeys = flat(catalogs.en).sort();
for (const loc of locales) assert.deepEqual(flat(catalogs[loc]).sort(), enKeys, `${loc}: same keys as en`);
const used = new Set();
for (const src of [tab, preview, apps, exp, hover, rd("../../../lib/privacyTab.js")]) for (const m of src.matchAll(/"s4g\.([a-zA-Z.]+)"/g)) used.add(m[1]);
for (const k of used) if (!k.endsWith(".")) assert.ok(enKeys.includes(k), `s4g.${k} in the catalog`);
const emoji = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
for (const [name, src] of Object.entries({ tab, preview, apps, exp, parts })) assert.ok(!emoji.test(src), `${name}: no emoji`);
for (const loc of locales) assert.ok(!emoji.test(JSON.stringify(catalogs[loc])), `${loc}: no emoji`);
assert.equal(catalogs.tr.pv.title, "Başkaları ne görüyor");
assert.equal(catalogs.tr.never.title, "Asla paylaşılmayacak uygulamalar");
console.log("privacyTab (Settings v4) selftest ok");
