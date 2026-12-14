const { chromium } = require('playwright');
const path = require('path');
const dir = __dirname;
const url = 'file://' + path.join(dir, 'drafts.html');
const only = process.argv[2];
(async () => {
  const b = await chromium.launch();
  const errs = [];
  // 1080 x 1920 stories
  const p1 = await b.newPage({ viewport: { width: 1080, height: 1920 }, deviceScaleFactor: 1 });
  p1.on('pageerror', e => errs.push(String(e)));
  for (const d of ['a','b','c']) for (const k of ['streak','badge']) {
    if (only && only !== 'stories' && only !== d) continue;
    await p1.goto(`${url}?story=${d}-${k}&t=5`); await p1.waitForTimeout(300);
    await p1.screenshot({ path: path.join(dir, `draft-${d}-${k}.png`) });
  }
  if (only === 'stories') { console.log(errs); await b.close(); return; }
  const p2 = await b.newPage({ viewport: { width: 1600, height: 1200 }, deviceScaleFactor: 2 });
  p2.on('pageerror', e => errs.push(String(e)));
  await p2.goto(url); await p2.waitForTimeout(800);
  for (const d of ['a','b','c']) {
    if (only && only !== d) continue;
    await p2.locator(`#draft-${d}`).screenshot({ path: path.join(dir, `draft-${d}.png`) });
  }
  console.log('errors', errs);
  await b.close();
})();
