// Renders the PNGs of docs/design/story-editor with Playwright (Chromium or Chrome).
//   node render.cjs            all drafts
//   node render.cjs b          one draft
// Needs a browser: PLAYWRIGHT (path to the playwright package, default "playwright") and optionally
// CHROME (path to a Chrome / Chromium binary; otherwise Playwright's own Chromium is used).
const path = require("path");
const { chromium } = require(process.env.PLAYWRIGHT || "playwright");
const dir = __dirname;
const only = process.argv[2];
const SCREENS = ["entry", "start", "text", "stickers", "draw", "share"];
(async () => {
  const b = await chromium.launch({ ...(process.env.CHROME ? { executablePath: process.env.CHROME } : {}), args: ["--font-render-hinting=none"] });
  const errs = [];
  for (const d of ["a", "b", "c"]) {
    if (only && only !== d) continue;
    const page = await b.newPage({ viewport: { width: 1800, height: 1200 }, deviceScaleFactor: 2 });
    page.on("pageerror", (e) => errs.push(String(e)));
    page.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
    await page.goto("file://" + path.join(dir, "drafts.html") + `?draft=${d}`);
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(500);
    for (const s of SCREENS) await page.locator(`#${d}-${s}`).screenshot({ path: path.join(dir, `draft-${d}-${s}.png`) });
    // overview: the whole draft at half size (2x pixels, so readable at 100 %)
    await page.addStyleTag({ content: `.page{width:auto;padding:24px} section.draft{zoom:.5;margin:0}` });
    await page.waitForTimeout(200);
    await page.locator(`#draft-${d}`).screenshot({ path: path.join(dir, `draft-${d}.png`) });
    await page.close();
  }
  console.log("errors", errs);
  await b.close();
})();
