"use strict";
/**
 * Screenshots of the invite-growth drafts: desktop 1440 x 900 and iPhone 390 x 844, dark,
 * deviceScaleFactor 2. Uses the preinstalled Playwright (PLAYWRIGHT_MODULE overrides).
 *   node docs/design/invite-growth/shots.cjs [a|b|c]
 */
const path = require("path");

function loadPlaywright() {
  const tries = [process.env.PLAYWRIGHT_MODULE, "playwright", "/opt/node-tools/node_modules/playwright"].filter(Boolean);
  for (const t of tries) {
    try {
      return require(t);
    } catch {
      /* next */
    }
  }
  throw new Error("Playwright not found (set PLAYWRIGHT_MODULE).");
}

async function main() {
  const { chromium } = loadPlaywright();
  const only = process.argv[2] ? [process.argv[2].toLowerCase()] : ["a", "b", "c"];
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1560, height: 1100 }, deviceScaleFactor: 2, colorScheme: "dark" });
  const page = await ctx.newPage();
  for (const k of only) {
    const file = path.join(__dirname, `draft-${k}.html`);
    await page.goto(`file://${file}`);
    await page.waitForTimeout(150);
    for (const id of ["desktop", "iphone", "moments"]) {
      const el = await page.$(`#${id}`);
      if (!el) continue;
      const out = path.join(__dirname, `draft-${k}-${id}.png`);
      await el.screenshot({ path: out });
      console.log("wrote", path.relative(process.cwd(), out));
    }
  }
  await browser.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
