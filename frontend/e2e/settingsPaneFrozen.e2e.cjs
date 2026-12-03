'use strict';

/**
 * Settings tabs never wait for an animation (owner report Dec 2026: on iPhone, Seri ve görevler,
 * Cüzdan ve kazanç, Mağaza and Descall+ opened blank). The pane used AnimatePresence
 * mode="wait": with animations paused (another app's picture in picture, app idle) the old
 * tab's exit never finished and the new tab never mounted. This e2e freezes every animation
 * (CDP Animation.setPlaybackRate 0) and opens tabs from the Settings menu on iPhone and from
 * the sidebar on desktop: each must show its own content.
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir dist-e2e
 *   node e2e/settingsPaneFrozen.e2e.cjs [--dist=dist-e2e]
 */

const path = require('path');
const mock = require('./perf/mockBackend.cjs');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const DIST = path.resolve(args.dist || path.join(__dirname, '../dist-e2e'));
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
// label in the menu -> a word only that tab's content has
const TABS = [
  ['Seri ve görevler', /Senin serin/],
  ['Cüzdan ve kazanç', /DesCoin/],
  ['Descall+', /Üyelik/],
  ['Hesabım', /Kullanıcı kimliği/],
];

async function main() {
  const srv = await mock.start({ dist: DIST, port: Number(args.port || 5361) });
  const base = `http://127.0.0.1:${srv.port}`;
  const browser = await pw.chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] });
  const fails = [];
  const viewports = [
    { name: 'iphone', opts: { viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true, userAgent: IPHONE_UA } },
    { name: 'desktop', opts: { viewport: { width: 1280, height: 800 } } },
  ];
  try {
    for (const vp of viewports) {
      const ctx = await browser.newContext({ ...vp.opts, locale: 'tr-TR', timezoneId: 'Europe/Istanbul' });
      await ctx.route('**/*', (r) => { const u = r.request().url(); return (/^(data|blob):/.test(u) || u.startsWith(base)) ? r.continue() : r.abort(); });
      await ctx.addInitScript(([api, me]) => {
        window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
        localStorage.setItem('descall_language', 'tr');
        localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
        localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
        localStorage.setItem('descall_token', 'e2e.fake.token');
        localStorage.setItem('descall_user', JSON.stringify(me));
      }, [base, mock.ME]);
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e.message || e)));
      await page.goto(`${base}/settings`, { waitUntil: 'load' });
      await page.waitForFunction(() => !document.querySelector('#boot-splash'), null, { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(2500);
      const cdp = await ctx.newCDPSession(page);
      await cdp.send('Animation.enable');
      await cdp.send('Animation.setPlaybackRate', { playbackRate: 0 });
      for (const [label, want] of TABS) {
        if (vp.name === 'iphone') {
          // Back to the menu first (the phone shows one page at a time).
          const back = page.locator('.us-main-header button').first();
          if (await back.isVisible().catch(() => false)) { await back.tap().catch(() => {}); await page.waitForTimeout(500); }
        }
        const row = page.locator('button, [role=button], a').filter({ hasText: label }).first();
        try {
          if (vp.name === 'iphone') await row.tap({ timeout: 5000 }); else await row.click({ timeout: 5000 });
        } catch {
          fails.push(`${vp.name}: no "${label}" row`);
          continue;
        }
        await page.waitForTimeout(1800);
        const text = await page.evaluate(() => {
          const panes = [...document.querySelectorAll('.us-main-scroll')];
          return panes.map((p) => p.innerText).join(' | ');
        });
        if (!want.test(text)) fails.push(`${vp.name}: "${label}" did not show its content with animations frozen (pane: ${text.slice(0, 120).replace(/\s+/g, ' ')})`);
      }
      if (errors.length) fails.push(`${vp.name}: page errors ${errors.slice(0, 3).join(' / ')}`);
      await ctx.close();
    }
  } finally {
    await browser.close();
    await srv.close?.();
  }
  if (fails.length) {
    console.error(`[settings-pane-frozen] FAIL\n  ${fails.join('\n  ')}`);
    process.exit(1);
  }
  console.log('[settings-pane-frozen] OK');
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
