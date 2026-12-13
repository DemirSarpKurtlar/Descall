'use strict';

/**
 * Merges contrast reports of theme shards (scene `contrast` of e2e/deskNav/run.cjs run with
 * DESCALL_E2E_THEMES subsets in parallel, each on its own DESCALL_E2E_PORT) into one report and
 * one contact sheet.
 *
 *   PLAYWRIGHT_CORE=... CHROME_PATH=/usr/bin/google-chrome \
 *     node e2e/deskNav/contrastMerge.cjs --out=<dir> <shard dir> <shard dir> ...
 *
 * Writes <out>/contrast-report.json, <out>/themes-contrast.png and prints the worst element per
 * theme. Exit code 1 when any theme has an element below its target.
 */

const fs = require('fs');
const path = require('path');
const contrast = require('./contrast.cjs');

async function main() {
  const args = process.argv.slice(2);
  const out = (args.find((a) => a.startsWith('--out=')) || '').slice(6);
  const dirs = args.filter((a) => !a.startsWith('--'));
  if (!out || !dirs.length) { console.error('usage: contrastMerge.cjs --out=<dir> <shard dir>...'); process.exit(2); }
  fs.mkdirSync(out, { recursive: true });
  const merged = { generatedAt: new Date().toISOString(), targets: contrast.TARGET, themes: [], perTheme: {}, failures: [], shards: [] };
  const thumbs = {};
  for (const dir of dirs) {
    const r = JSON.parse(fs.readFileSync(path.join(dir, 'contrast-report.json'), 'utf8'));
    merged.dist = merged.dist || r.dist;
    merged.shards.push(dir);
    merged.themes.push(...r.themes);
    Object.assign(merged.perTheme, r.perTheme);
    merged.failures.push(...r.failures);
    const td = path.join(dir, 'thumbs');
    if (fs.existsSync(td)) for (const f of fs.readdirSync(td)) thumbs[f.replace(/\.png$/, '')] = fs.readFileSync(path.join(td, f));
  }
  fs.writeFileSync(path.join(out, 'contrast-report.json'), `${JSON.stringify(merged, null, 1)}\n`);
  let pw;
  try { pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core'); } catch { pw = require('playwright'); }
  const CHROME = process.env.CHROME_PATH;
  const browser = await pw.chromium.launch({ ...(CHROME && fs.existsSync(CHROME) ? { executablePath: CHROME } : {}), headless: true, args: ['--no-sandbox'] });
  const page = await browser.newPage();
  const ordered = Object.fromEntries(merged.themes.filter((t) => thumbs[t]).map((t) => [t, thumbs[t]]));
  await contrast.contactSheet(page, ordered, merged.perTheme, path.join(out, 'themes-contrast.png'));
  await browser.close();
  let failing = 0;
  for (const theme of merged.themes) {
    const t = merged.perTheme[theme];
    if (!t) { console.log(`${theme}: not measured`); failing += 1; continue; }
    if (t.fails) failing += 1;
    const w = t.worst;
    console.log(`${t.fails ? 'FAIL' : 'ok  '} ${theme}: ${t.measured} measured, ${t.fails} below${w ? `; worst ${w.ratio}:1 (${w.kind} >= ${w.target}) "${w.text}" ${w.what} [${w.step}]` : ''}`);
  }
  console.log(`${merged.themes.length - failing}/${merged.themes.length} themes pass, ${merged.failures.length} elements below target`);
  process.exit(failing ? 1 : 0);
}

main().catch((err) => { console.error(err); process.exit(2); });
