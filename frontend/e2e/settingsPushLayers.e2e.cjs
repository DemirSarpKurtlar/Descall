'use strict';

/**
 * iPhone Settings, menu <-> section push / pop (owner report Dec 2026: "kullanıcı ayarlarında
 * geçiş yaparken sayfa yukarı aşağı inip çıkıyor ve geçiş animasyonu sırasında ikisi de
 * gözüküyor saydam şekilde"). Freezes the push and the pop half way (Web Animations paused at
 * a fixed time) and checks the two layers:
 *   - the menu under the moving section stays where it lays out at rest (it used to drop by
 *     the safe-area inset for the length of the move and jump back at the end);
 *   - the moving section is opaque (its backing layer shows), so the menu never shows through.
 * Headless Chromium reports a 0 safe area, so the CSS is served with env(safe-area-inset-*)
 * replaced by an iPhone 15 Pro's 59 / 34 px.
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir dist-e2e
 *   node e2e/settingsPushLayers.e2e.cjs [--dist=dist-e2e] [--port=5371]
 * Env: PLAYWRIGHT_CORE, CHROME_PATH.
 */

const path = require('path');
const mock = require('./perf/mockBackend.cjs');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const DIST = path.resolve(args.dist || path.join(__dirname, '../dist-e2e'));
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const SAFE_TOP = 59;
const SAFE_BOTTOM = 34;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const srv = await mock.start({ dist: DIST, port: Number(args.port || 5371) });
  const base = `http://127.0.0.1:${srv.port}`;
  const browser = await pw.chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] });
  const fails = [];
  const ok = (cond, msg) => { if (cond) console.log(`[settings-push] ok - ${msg}`); else fails.push(msg); };
  try {
    const ctx = await browser.newContext({ viewport: { width: 393, height: 852 }, isMobile: true, hasTouch: true, userAgent: IPHONE_UA, locale: 'tr-TR', timezoneId: 'Europe/Istanbul' });
    await ctx.route('**/*', async (r) => {
      const u = r.request().url();
      if (!(/^(data|blob):/.test(u) || u.startsWith(base))) return r.abort();
      if (!/\.css(\?|$)/.test(u)) return r.continue();
      const res = await r.fetch();
      const body = (await res.text())
        .replace(/env\(\s*safe-area-inset-top\s*(,[^)]*)?\)/g, `${SAFE_TOP}px`)
        .replace(/env\(\s*safe-area-inset-bottom\s*(,[^)]*)?\)/g, `${SAFE_BOTTOM}px`);
      return r.fulfill({ response: res, body, headers: { ...res.headers(), 'content-type': 'text/css' } });
    });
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
    await page.waitForFunction(() => !document.querySelector('#boot-splash'), null, { timeout: 20000 }).catch(() => {});
    await page.waitForFunction(() => document.documentElement.classList.contains('glass-ui') && document.querySelector('.user-settings.g-settings .us-sidebar.visible'), null, { timeout: 20000 });
    await sleep(1200);
    await page.evaluate(() => { const m = document.querySelector('.us-sidebar'); if (m) m.scrollTop = 200; });
    await sleep(200);
    const brandTop = () => page.evaluate(() => Math.round(document.querySelector('.us-sidebar-brand h2').getBoundingClientRect().top));
    const rest = await brandTop();

    const freezeAt = (frac) => page.evaluate((frac) => {
      const moving = document.getAnimations().filter((a) => {
        const t = a.effect && a.effect.target;
        return t && t.classList && (t.classList.contains('edge-swipe-surface') || t.classList.contains('edge-swipe-underlay')) && Number.isFinite(a.effect.getComputedTiming().endTime);
      });
      moving.forEach((a) => { a.pause(); a.currentTime = a.effect.getComputedTiming().endTime * frac; });
      return moving.length;
    }, frac);
    const layers = () => page.evaluate(() => {
      const main = document.querySelector('.us-main');
      const menu = document.querySelector('.us-sidebar');
      return {
        moving: main.classList.contains('edge-swipe-surface'),
        backing: (() => { const b = getComputedStyle(main, '::before'); return b.content === 'none' ? 0 : Number(b.opacity); })(),
        brand: Math.round(document.querySelector('.us-sidebar-brand h2').getBoundingClientRect().top),
        menuBottom: Math.round(menu.getBoundingClientRect().bottom),
        settingsBottom: Math.round(document.querySelector('.user-settings').getBoundingClientRect().bottom),
      };
    });
    const finish = () => page.evaluate(() => document.getAnimations().forEach((a) => { if (Number.isFinite(a.effect && a.effect.getComputedTiming().endTime)) a.finish(); }));

    // Push: menu -> Bildirimler.
    await page.locator('.us-sidebar button, .us-sidebar [role=button]').filter({ hasText: 'Bildirimler' }).first().tap({ timeout: 5000 });
    const nPush = await freezeAt(0.4);
    await sleep(60);
    const push = await layers();
    ok(nPush >= 1 && push.moving, `the section pushes in (${nPush} moving layers)`);
    ok(push.backing === 1, `the pushed section is opaque while it moves (backing ${push.backing})`);
    ok(Math.abs(push.brand - rest) <= 1, `the menu under it keeps its place (${rest} -> ${push.brand})`);
    ok(push.menuBottom >= push.settingsBottom - 1, `the menu under it is not cut at the bottom (${push.menuBottom} / ${push.settingsBottom})`);
    await finish();
    await sleep(700);
    const still = await page.evaluate(() => { const b = getComputedStyle(document.querySelector('.us-main'), '::before'); return b.content === 'none' ? 0 : Number(b.opacity); });
    ok(still === 0, `at rest the section stays see-through over the sheet (backing ${still})`);

    // Pop: ‹ Ayarlar.
    await page.locator('.us-main-header .s3-back').first().tap({ timeout: 5000 });
    const nPop = await freezeAt(0.5);
    await sleep(60);
    const pop = await layers();
    ok(nPop >= 1 && pop.backing === 1, `the section going back is opaque while it moves (backing ${pop.backing})`);
    ok(Math.abs(pop.brand - rest) <= 1, `the menu coming back keeps its place (${rest} -> ${pop.brand})`);
    await finish();
    await sleep(700);
    const back = await brandTop();
    ok(Math.abs(back - rest) <= 1, `the menu ends where it was (${rest} -> ${back})`);
    if (errors.length) fails.push(`page errors ${errors.slice(0, 3).join(' / ')}`);
    await ctx.close();
  } finally {
    await browser.close();
    await srv.close?.();
  }
  if (fails.length) {
    console.error(`[settings-push] FAIL\n  ${fails.join('\n  ')}`);
    process.exit(1);
  }
  console.log('[settings-push] OK');
  process.exit(0);
}

main().catch((e) => { console.error(e); process.exit(1); });
