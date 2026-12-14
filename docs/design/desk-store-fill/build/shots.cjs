"use strict";
// Renders draft-<x>.png (2000 x 1240) and draft-<x>-1440.png (1440 x 900), deviceScaleFactor 1.
//   PLAYWRIGHT_CORE=<path to playwright-core> node docs/design/desk-store-fill/build/shots.cjs [a|b|c]
const path = require("path");
const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");
const DIR = path.join(__dirname, "..");
const only = process.argv[2];
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome" });
  for (const k of ["a", "b", "c"]) {
    if (only && only !== k) continue;
    for (const [w, h, suf] of [[2000, 1240, ""], [1440, 900, "-1440"]]) {
      const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
      await page.goto("file://" + path.join(DIR, `draft-${k}.html`) + "?shot=1");
      await page.waitForTimeout(1800);
      const name = `draft-${k}${suf}.png`;
      await page.screenshot({ path: path.join(DIR, name) });
      console.log(name);
      await page.close();
    }
  }
  await browser.close();
})();
