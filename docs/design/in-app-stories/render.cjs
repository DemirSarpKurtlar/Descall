// Regenerates the PNGs of docs/design/in-app-stories with Playwright (Chrome).
//   node render.cjs            all drafts
//   node render.cjs a          one draft
// PLAYWRIGHT_CORE / CHROME override the defaults below.
const path = require("path");
const { chromium } = require(process.env.PLAYWRIGHT_CORE || "/root/.npm/_npx/9833c18b2d85bc59/node_modules/playwright-core");
const dir = __dirname;
const only = process.argv[2];
const SCREENS = ["rings", "viewer", "types", "composer", "viewers", "settings"];
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || "/usr/bin/google-chrome", args: ["--font-render-hinting=none"] });
  const errs = [];
  for (const d of ["a", "b", "c"]) {
    if (only && only !== d) continue;
    const page = await b.newPage({ viewport: { width: 1800, height: 1200 }, deviceScaleFactor: 2 });
    page.on("pageerror", (e) => errs.push(String(e)));
    page.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
    await page.goto("file://" + path.join(dir, `drafts.html?static&draft=${d}`));
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(400);
    const over = await page.evaluate(() => [...document.querySelectorAll(".scr")].flatMap((s) => {
      const r = { right: s.closest("section").getBoundingClientRect().right - 40 };
      return [...s.querySelectorAll(".fig, .mini")].filter((f) => f.getBoundingClientRect().right > r.right + 1).map((f) => `${s.id}: ${Math.round(f.getBoundingClientRect().right - r.right)}px`);
    }));
    if (over.length) console.log("overflow", over);
    for (const s of SCREENS) await page.locator(`#${d}-${s}`).screenshot({ path: path.join(dir, `draft-${d}-${s}.png`) });
    // overview sheet: the whole draft section at half size (2x pixels = readable at 100 %)
    await page.addStyleTag({ content: `.page{width:auto;padding:24px} section.draft{zoom:.5;margin:0}` });
    await page.waitForTimeout(200);
    await page.locator(`#draft-${d}`).screenshot({ path: path.join(dir, `draft-${d}.png`) });
    await page.close();
  }
  console.log("errors", errs);
  await b.close();
})();
