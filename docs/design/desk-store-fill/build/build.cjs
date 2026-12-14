"use strict";
// Builds docs/design/desk-store-fill/draft-{a,b,c}.html (self-contained, no network).
//   node docs/design/desk-store-fill/build/build.cjs
const fs = require("fs");
const path = require("path");
const OUT = path.join(__dirname, "..");
for (const k of ["a", "b", "c"]) {
  const f = path.join(__dirname, `draft-${k}.cjs`);
  if (!fs.existsSync(f)) continue;
  const html = require(f)();
  fs.writeFileSync(path.join(OUT, `draft-${k}.html`), html);
  console.log(`draft-${k}.html`, (html.length / 1024).toFixed(1), "KB");
}
