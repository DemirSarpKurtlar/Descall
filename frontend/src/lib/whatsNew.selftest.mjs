// node src/lib/whatsNew.selftest.mjs
// Tauri "Yeni neler var" (4.6.0): the rules in lib/whatsNew.js AND the release rule: every
// version in frontend/package.json must have src/whatsNew/notes/<version>.json (AGENTS.md).
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  WN_ICONS,
  WN_KINDS,
  bootDecision,
  compareVersions,
  groupItems,
  noteCopy,
  pagesBetween,
  visibleAt,
  parseVersion,
  sortNotes,
  stepVersion,
  validateNote,
} from "./whatsNew.js";

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, "..");
const notesDir = join(src, "whatsNew", "notes");

// ---- versions
assert.deepEqual(parseVersion("4.6.0"), [4, 6, 0]);
assert.deepEqual(parseVersion("v4.5.12"), [4, 5, 12]);
assert.equal(parseVersion("4.6"), null);
assert.equal(parseVersion("4.6.0-beta"), null);
assert.equal(parseVersion(""), null);
assert.ok(compareVersions("4.5.10", "4.5.9") > 0, "numeric, not text");
assert.ok(compareVersions("4.6.0", "4.5.12") > 0);
assert.equal(compareVersions("4.5.0", "4.5.0"), 0);
assert.ok(compareVersions("junk", "1.0.0") < 0, "unreadable sorts low");

// ---- pages after an update
const fake = ["4.5.8", "4.5.9", "4.5.10", "4.5.11", "4.5.12", "4.6.0", "4.6.1"].map((version) => ({ version }));
let p = pagesBetween(fake, "4.5.8", "4.6.0");
assert.equal(p.current.version, "4.6.0", "new version first");
assert.deepEqual(p.skipped.map((n) => n.version), ["4.5.12", "4.5.11", "4.5.10", "4.5.9"], "skipped, newest first, old version excluded, future excluded");
p = pagesBetween(fake, "4.5.12", "4.6.0");
assert.deepEqual(p.skipped, [], "one step: no skipped versions");
p = pagesBetween(fake.filter((n) => n.version !== "4.6.0"), "4.5.8", "4.6.0");
assert.equal(p.current, null, "missing notes for the new version: no current page");
assert.equal(p.all.length, 4);

// ---- a Dev-only version replaced by a new number (4.7.0 on Descall Dev -> 5.0.0 everywhere)
const sup = [{ version: "4.6.1" }, { version: "4.7.0", supersededBy: "5.0.0" }, { version: "5.0.0" }];
p = pagesBetween(sup, "4.6.1", "5.0.0");
assert.equal(p.current.version, "5.0.0");
assert.deepEqual(p.skipped, [], "production 4.6.1 -> 5.0.0: the Dev-only 4.7.0 page is not shown again");
p = pagesBetween(sup, "4.6.1", "4.7.0");
assert.equal(p.current.version, "4.7.0", "Descall Dev 4.6.1 -> 4.7.0 still sees its page");
p = pagesBetween(sup, "4.7.0", "5.0.0");
assert.deepEqual([p.current.version, p.skipped.length], ["5.0.0", 0], "Dev 4.7.0 -> 5.0.0: only the new page");
assert.deepEqual(visibleAt(sup, "5.0.0").map((n) => n.version), ["5.0.0", "4.6.1"], "Settings list hides 4.7.0 from 5.0.0 on");
assert.ok(validateNote({ version: "4.7.0", supersededBy: "4.6.0" }).some((e) => /supersededBy/.test(e)), "supersededBy must be later");

// ---- start-up decision
const notes = fake;
assert.deepEqual(bootDecision({ seen: "", legacy: "", current: "4.6.0", notes }), { show: false, from: null, to: "4.6.0", markSeen: "4.6.0" }, "fresh install: remember, show nothing");
let d = bootDecision({ seen: "", legacy: "4.5.8", current: "4.6.0", notes });
assert.equal(d.show, true, "4.5.x users (old key only) see the 4.6.0 notes");
assert.equal(d.from, "4.5.8");
assert.equal(d.markSeen, "4.6.0");
d = bootDecision({ seen: "4.5.12", legacy: "4.0.0", current: "4.6.0", notes });
assert.equal(d.from, "4.5.12", "own key wins over the old one");
d = bootDecision({ seen: "4.6.0", legacy: "", current: "4.6.0", notes });
assert.deepEqual([d.show, d.markSeen], [false, null], "already seen: nothing to do");
d = bootDecision({ seen: "", legacy: "4.6.0", current: "4.6.0", notes });
assert.deepEqual([d.show, d.markSeen], [false, "4.6.0"], "same version via old key: start own key");
d = bootDecision({ seen: "4.6.1", legacy: "", current: "4.6.0", notes });
assert.equal(d.show, false, "downgrade / rollback: show nothing");
d = bootDecision({ seen: "1.0.0", legacy: "", current: "1.0.1", notes });
assert.deepEqual([d.show, d.markSeen], [false, "1.0.1"], "no notes in range: show nothing, move on");
assert.equal(bootDecision({ seen: "4.5.8", legacy: "", current: "", notes }).show, false, "unknown app version");

// ---- small helpers
assert.equal(stepVersion(["a", "b", "c"], "b", 1), "c");
assert.equal(stepVersion(["a", "b", "c"], "c", 1), "c", "clamped at the end");
assert.equal(stepVersion(["a", "b", "c"], "a", -1), "a", "clamped at the start");
assert.equal(stepVersion(["a", "b"], "zz", 1), "a");
assert.deepEqual(
  groupItems([{ kind: "fix" }, { kind: "new" }, { kind: "fix" }]).map((g) => [g.kind, g.items.length]),
  [["new", 1], ["fix", 2]],
  "Yeni, Daha iyi, Düzeltmeler order; empty groups dropped",
);
const twoLang = { tr: { title: "TR" }, en: { title: "EN" } };
assert.equal(noteCopy(twoLang, "tr").title, "TR");
assert.equal(noteCopy(twoLang, "de").title, "EN", "other locales read English");
assert.equal(validateNote({ version: "1.0.0", date: "2026-01-01", hero: "Nope", tr: {}, en: {} }, "1.0.0").length > 0, true);

// ---- the notes files (the release rule)
const files = readdirSync(notesDir).filter((f) => f.endsWith(".json"));
const all = files.map((f) => {
  const version = f.replace(/\.json$/, "");
  const note = JSON.parse(readFileSync(join(notesDir, f), "utf8"));
  assert.deepEqual(validateNote(note, version), [], `notes/${f}`);
  return note;
});
const versions = sortNotes(all).map((n) => n.version);
const appVersion = JSON.parse(readFileSync(join(src, "..", "package.json"), "utf8")).version;
assert.ok(
  versions.includes(appVersion),
  `frontend/package.json is ${appVersion} but src/whatsNew/notes/${appVersion}.json is missing. ` +
    "Every release writes its user-facing notes there (AGENTS.md, Tauri \"Yeni neler var\").",
);
assert.ok(versions.includes("4.5.0"), "notes go back to 4.5.0 (first version where Tauri is the main desktop app)");
// No gaps from 4.5.0 up: within a minor line every patch has a file (a skipped user sees each one).
const byMinor = new Map();
for (const v of versions) {
  const [a, b, c] = parseVersion(v);
  if (compareVersions(v, "4.5.0") < 0) continue;
  const k = `${a}.${b}`;
  byMinor.set(k, [...(byMinor.get(k) || []), c]);
}
for (const [k, patches] of byMinor) {
  const max = Math.max(...patches);
  for (let i = 0; i <= max; i += 1) assert.ok(patches.includes(i), `notes/${k}.${i}.json is missing (gap between released versions)`);
}
for (const n of all) {
  for (const lang of ["tr", "en"]) for (const it of n[lang].items) assert.ok(WN_KINDS.includes(it.kind));
}
// Users never read about the internal admin tools here (owner rule, 28 Dec 2026, AGENTS.md).
const ADMIN_WORDS = /yönetici (panel|pencere)|admin (panel|window)|denetim kayd|audit log/i;
for (const n of all) {
  assert.ok(!ADMIN_WORDS.test(JSON.stringify(n)), `notes/${n.version}.json names the admin panel; write "Küçük hata düzeltmeleri ve iyileştirmeler." instead`);
}

// ---- the icon map matches WN_ICONS
const iconSrc = readFileSync(join(src, "components", "whatsNew", "whatsNewIcons.jsx"), "utf8");
const mapBlock = /WN_ICON_COMPONENTS = \{([\s\S]*?)\};/.exec(iconSrc)[1];
const mapped = mapBlock.split(",").map((s) => s.trim()).filter(Boolean).sort();
assert.deepEqual(mapped, [...WN_ICONS].sort(), "whatsNewIcons.jsx WN_ICON_COMPONENTS == lib/whatsNew.js WN_ICONS");

// ---- strings: every wn.<locale>.js has the English keys
const locDir = join(src, "i18n", "locales");
const keysOf = (f) => Object.keys(JSON.parse(readFileSync(join(locDir, f), "utf8").replace(/^[\s\S]*?=\s*/, "").replace(/;\s*$/, "")));
const enKeys = keysOf("wn.en.js").sort();
for (const f of readdirSync(locDir).filter((x) => /^wn\.[\w-]+\.js$/.test(x))) assert.deepEqual(keysOf(f).sort(), enKeys, f);

console.log(`whatsNew selftest: ok (${versions.length} versions, newest ${versions[0]})`);
