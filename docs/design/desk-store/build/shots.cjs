"use strict";
// Renders the PNGs next to the drafts.
//   PLAYWRIGHT_CORE=<path to playwright-core> node docs/design/desk-store/build/shots.cjs [a|b|c]
const path = require("path");
const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");

const DIR = path.join(__dirname, "..");
const only = process.argv[2];
const SHOTS = {
  a: [["home", "dark", 1440], ["home", "light", 1440], ["home", "dark", 1024], ["buy", "dark", 1440], ["loading", "dark", 1440], ["empty", "dark", 1440]],
  b: [["home", "dark", 1440], ["home", "light", 1440], ["home", "dark", 1024], ["buy", "dark", 1440], ["loading", "dark", 1440], ["empty", "dark", 1440]],
  c: [["home", "dark", 1440], ["home", "light", 1440], ["home", "dark", 1024], ["try", "dark", 1440], ["buy", "dark", 1440], ["loading", "dark", 1440], ["empty", "dark", 1440]],
};

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome" });
  for (const [k, list] of Object.entries(SHOTS)) {
    if (only && only !== k) continue;
    for (const [state, theme, w] of list) {
      const h = w === 1024 ? 768 : 900;
      const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      const url = "file://" + path.join(DIR, `draft-${k}.html`) + `?state=${state}&theme=${theme}&shot=1`;
      await page.goto(url);
      await page.waitForTimeout(250);
      const name = `draft-${k}-${state}-${theme}${w === 1024 ? "-1024" : ""}.png`;
      await page.screenshot({ path: path.join(DIR, name) });
      console.log(name);
      await page.close();
    }
  }
  await browser.close();
})();
