// Settings › Lisanslar must credit the libraries the app really ships. The icon set is
// Phosphor (MIT, components/ui/Icon.jsx); lucide-react was removed, yet the page still said
// "Icons: Lucide, ISC licence." and never named Phosphor, whose MIT licence asks for the notice.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, "../..");
const pkg = JSON.parse(readFileSync(join(src, "../package.json"), "utf8"));
const deps = { ...pkg.dependencies, ...pkg.devDependencies };
const panel = readFileSync(join(src, "components/layout/UserPanel.jsx"), "utf8");
const licenses = panel.slice(panel.indexOf('case "licenses":'), panel.indexOf('case "language":'));
assert.ok(licenses.length > 100, "licences block found");

assert.ok(deps["@phosphor-icons/react"], "Phosphor is the icon dependency");
assert.ok(!deps["lucide-react"], "lucide-react is not a dependency");
assert.match(licenses, /t\("Icons: Phosphor Icons, MIT licence\."\)/, "licences credit Phosphor (MIT)");
assert.ok(!/Lucide/.test(licenses), "licences no longer credit Lucide, which is not shipped");

const KEY = "Icons: Phosphor Icons, MIT licence.";
for (const file of ["de.js", "es.js", "fr.js", "pt-BR.js", "ru.js", "trInAppGaps.js"]) {
  const text = readFileSync(join(src, "i18n/locales", file), "utf8");
  const m = text.match(new RegExp(`"${KEY.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}":\\s*"([^"]+)"`));
  assert.ok(m, `${file}: translation for the Phosphor licence line`);
  assert.match(m[1], /Phosphor/, `${file}: keeps the library name`);
  assert.match(m[1], /MIT/, `${file}: names the MIT licence`);
  assert.ok(!/Lucide/.test(text.match(/"Icons: [^"]*":[^\n]*/g)?.join("\n") || ""), `${file}: no stale Lucide line`);
}
console.log("settingsLicenses.selftest: ok");
