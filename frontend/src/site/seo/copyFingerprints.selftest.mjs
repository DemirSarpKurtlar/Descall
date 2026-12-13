/**
 * Sitemap lastmod guard: copy files may not change without someone deciding the page date.
 *
 * Why: sitemap <lastmod> is editorial (contentDates.js PAGE_UPDATED, blog `updated`,
 * TRANSLATION_UPDATED). The screen share copy changed on 27 Nov 2026 and the download page
 * on 13 Dec 2026, but every date stayed at 2026-11-13, so crawlers were told nothing changed.
 *
 * This test keeps a short hash of every pure copy file of the marketing site
 * (copyFingerprints.json). When one changes the test fails until the dates are reviewed:
 *   1. visible page copy changed (title, description, headings, body, FAQ): move the date of
 *      the pages it feeds in src/site/seo/contentDates.js (or the post's `updated` field,
 *      or TRANSLATION_UPDATED for a translation-only pass);
 *   2. only sign-in / app strings or code-like changes: leave the dates alone;
 *   3. then record the new hashes: node src/site/seo/copyFingerprints.selftest.mjs --record
 * JSX pages mix code and copy and are not hashed; review their dates by hand.
 */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const frontend = join(here, "../../..");
const RECORD = join(here, "copyFingerprints.json");

/** Pure copy sources (strings only). Paths relative to frontend/. */
const COPY_FILES = [
  "src/site/content/discordSeoContent.js",
  "src/site/marketingPhrases.tr.js",
  "src/site/seo/blogBodies.js",
  "src/site/seo/guideBodies.js",
  "src/site/seo/mergedGuides.js",
  "src/site/seo/pageExtras.js",
  "src/site/seo/prerenderCopy.js",
  "src/site/seo/trBlog.js",
  "src/site/seo/trGuideBodies.js",
  "src/site/seo/trLandings.js",
  "src/site/seo/trLandingsNov13.js",
  "src/site/seo/trMeta.js",
  "src/site/seo/trSystemRequirements.js",
];
const COPY_DIRS = ["src/site/i18n"];

function listFiles() {
  const out = [...COPY_FILES];
  const walk = (dir) => {
    for (const name of readdirSync(join(frontend, dir)).sort()) {
      const rel = `${dir}/${name}`;
      if (statSync(join(frontend, rel)).isDirectory()) walk(rel);
      else if (/\.js$/.test(name) && !/selftest/.test(name)) out.push(rel);
    }
  };
  COPY_DIRS.forEach(walk);
  return [...new Set(out)].sort();
}

function hashOf(rel) {
  const text = readFileSync(join(frontend, rel), "utf8").replace(/\r\n?/g, "\n");
  return createHash("sha256").update(text).digest("hex").slice(0, 16);
}

const current = Object.fromEntries(listFiles().map((f) => [f, hashOf(f)]));

if (process.argv.includes("--record")) {
  const doc =
    "Hashes of the marketing site copy files. Recorded by `node src/site/seo/copyFingerprints.selftest.mjs --record` after the sitemap dates in contentDates.js were reviewed.";
  writeFileSync(RECORD, `${JSON.stringify({ _doc: doc, files: current }, null, 2)}\n`);
  console.log(`copyFingerprints: recorded ${Object.keys(current).length} files`);
  process.exit(0);
}

const recorded = JSON.parse(readFileSync(RECORD, "utf8")).files || {};
const changed = Object.keys(current).filter((f) => recorded[f] !== current[f]);
const gone = Object.keys(recorded).filter((f) => !(f in current));
assert.deepEqual(
  [...changed, ...gone],
  [],
  `Marketing copy changed: ${[...changed, ...gone].join(", ")}.\n` +
    "Review the sitemap dates (src/site/seo/contentDates.js PAGE_UPDATED, blog `updated`, TRANSLATION_UPDATED) " +
    "for the pages these files feed, then run: node src/site/seo/copyFingerprints.selftest.mjs --record"
);
// Every listed file exists and the list is not empty (a moved file must be re-listed).
assert.ok(COPY_FILES.every((f) => f in current));
assert.ok(Object.keys(current).length > 40, relative(frontend, RECORD));
console.log(`copyFingerprints selftest ok (${Object.keys(current).length} files)`);
