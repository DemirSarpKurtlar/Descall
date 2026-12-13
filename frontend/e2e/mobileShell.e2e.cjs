'use strict';

/**
 * Phone app shell (iOS / Android Capacitor, booted like iosKeyboardLayout.e2e):
 *
 * 1. A phone in landscape is the phone layout. Wider than 768 px it used to
 *    get the CSS desktop columns under the JS phone tree: nav rail under the
 *    Dynamic Island, a list column, a desktop chat header with a hamburger and
 *    the floating tab bar over all of it. Now: one column, glass tab bar, no
 *    rail, every control clear of the side safe areas (notch / cutout side and
 *    the rounded corner), no page rubber-band.
 * 2. The conversation top frost follows the header instead of a fixed 150px
 *    (in landscape it frosted most of the thread).
 * 3. Connection pill: "Çevrimdışısın" after the link has been down a moment,
 *    "Yeniden çevrimiçi" when it is back, then gone; above the tab bar on the
 *    lists, under the header in a conversation; never at boot.
 * 4. The notification card's chips take a 44 pt tap.
 * 5. iPad landscape keeps the rail + list + chat layout (no phone query match).
 *
 * Safe areas are emulated with CDP Emulation.setSafeAreaInsetsOverride.
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir dist-e2e
 *   node e2e/mobileShell.e2e.cjs --dist=dist-e2e [--port=5361] [--out=/tmp/mobile-shell]
 * Exit 1 when any check fails.
 */

const fs = require('fs');
const path = require('path');
const mock = require('./perf/mockBackend.cjs');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const DIST = path.resolve(args.dist || path.join(__dirname, '../dist-e2e'));
const OUT = path.resolve(args.out || process.env.DESCALL_E2E_SHOTS || '/tmp/descall-mobile-shell');
const PORT = Number(args.port || 5361);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const IOS_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const IPAD_UA = 'Mozilla/5.0 (iPad; CPU OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const AND_UA = 'Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';

// screen = what the device reports: iOS keeps it portrait, Android swaps it.
const LANDSCAPE = [
  { name: 'iphone-landscape', platform: 'ios', UA: IOS_UA, W: 852, H: 393, screen: { width: 393, height: 852 }, insets: { top: 0, bottom: 21, left: 59, right: 59 } },
  { name: 'pixel-landscape', platform: 'android', UA: AND_UA, W: 915, H: 412, screen: { width: 915, height: 412 }, insets: { top: 0, bottom: 24, left: 32, right: 0 } },
];
const PORTRAIT = { name: 'iphone-portrait', platform: 'ios', UA: IOS_UA, W: 393, H: 852, screen: { width: 393, height: 852 }, insets: { top: 59, bottom: 34, left: 0, right: 0 } };
const IPAD = { name: 'ipad-landscape', platform: 'ios', UA: IPAD_UA, W: 1180, H: 820, screen: { width: 820, height: 1180 }, insets: { top: 24, bottom: 20, left: 0, right: 0 } };

function installNativeShell(platform) {
  window.CapacitorCustomPlatform = { name: platform };
  window.Capacitor = {
    getPlatform: () => platform,
    isNativePlatform: () => true,
    PluginHeaders: [],
    nativePromise() { return Promise.reject(new Error('not implemented')); },
    nativeCallback() { return String(Math.random()); },
  };
}

/* Shell facts in CSS px; `ins` = emulated safe areas. */
function shellFacts(ins) {
  const W = innerWidth; const H = innerHeight;
  const vis = (e) => {
    if (!e) return null;
    const r = e.getBoundingClientRect();
    if (r.width < 1 || r.height < 1 || r.bottom <= 0 || r.top >= H || r.right <= 0 || r.left >= W) return null;
    const cs = getComputedStyle(e);
    if (cs.visibility === 'hidden' || Number(cs.opacity) === 0) return null;
    return r;
  };
  const onTop = (e, r) => { const hit = document.elementFromPoint(Math.min(W - 1, Math.max(0, r.left + r.width / 2)), Math.min(H - 1, Math.max(0, r.top + r.height / 2))); return Boolean(hit && (hit === e || e.contains(hit))); };
  const desc = (e) => `${e.tagName.toLowerCase()}.${[...e.classList].slice(0, 2).join('.')}${e.getAttribute('aria-label') ? `[${e.getAttribute('aria-label')}]` : ''}`;
  const side = [];
  for (const e of document.querySelectorAll('button, a[href], [role="button"], [role="tab"], input, textarea')) {
    const r = vis(e);
    if (!r || !onTop(e, r)) continue;
    if (r.left < ins.left - 0.5 || r.right > W - ins.right + 0.5) side.push(`${desc(e)} ${Math.round(r.left)}..${Math.round(r.right)}`);
  }
  // iPad since 4.5.0: the new desktop nav rail (.dnav-rail); other layouts: the old .nav-rail.
  const rail = vis(document.querySelector('.dnav-rail')) || vis(document.querySelector('.nav-rail'));
  const hamburger = [...document.querySelectorAll('.mobile-nav-btn')].map((e) => [e, vis(e)]).find(([e, r]) => r && onTop(e, r) && !document.querySelector('.app-root.in-conversation'));
  const frost = vis(document.querySelector('.g-edge-conv'));
  const bubbles = [...document.querySelectorAll('.message-bubble[data-message-id]')];
  const last = vis(bubbles[bubbles.length - 1]);
  const header = vis(document.querySelector('.app-root.in-conversation .panel-header'));
  const composer = vis(document.querySelector('.app-root.in-conversation .composer-container'));
  const tabbar = vis(document.querySelector('.g-tabbar'));
  const pillEl = document.querySelector('.conn-pill');
  const pill = pillEl && pillEl.classList.contains('is-on') ? pillEl.getBoundingClientRect() : null;
  const box = (r) => (r ? { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right) } : null);
  return {
    mobile: Boolean(document.querySelector('.app-root.is-mobile')),
    inConversation: Boolean(document.querySelector('.app-root.in-conversation')),
    rail: box(rail),
    hamburger: hamburger ? desc(hamburger[0]) : null,
    tabbar: box(tabbar),
    side,
    overscroll: getComputedStyle(document.documentElement).overscrollBehaviorY,
    frost: box(frost),
    last: box(last),
    header: box(header),
    composer: box(composer),
    pill: box(pill),
    pillState: pillEl ? pillEl.dataset.conn : null,
    pillText: pillEl && pillEl.classList.contains('is-on') ? pillEl.textContent.trim() : '',
  };
}

async function boot(browser, base, dev) {
  const ctx = await browser.newContext({ viewport: { width: dev.W, height: dev.H }, screen: dev.screen, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: dev.UA, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: 'dark' });
  await ctx.route('**/*', (r) => (/^(data|blob):/.test(r.request().url()) || r.request().url().startsWith(base) ? r.continue() : r.abort()));
  await ctx.addInitScript(installNativeShell, dev.platform);
  await ctx.addInitScript(([api, me]) => {
    window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
    localStorage.setItem('descall_language', 'tr');
    localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
    localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
    localStorage.setItem('descall_token', 'e2e.fake.token');
    localStorage.setItem('descall_user', JSON.stringify(me));
  }, [base, mock.ME]);
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: dev.insets });
  await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
  for (let i = 0; i < 300; i++) { if (await page.evaluate(() => document.querySelectorAll('.dm-item, .conv-row').length > 0 && !document.getElementById('boot-splash')).catch(() => false)) break; await sleep(150); }
  await sleep(1200);
  return { ctx, page };
}

async function openDm(page) {
  for (let attempt = 0; attempt < 6; attempt++) {
    await page.evaluate(() => { const el = [...document.querySelectorAll('.dm-item')].find((e) => e.getBoundingClientRect().width > 0); el?.click(); });
    for (let i = 0; i < 40; i++) {
      await sleep(150);
      if (await page.evaluate(() => document.querySelectorAll('.message-bubble[data-message-id]').length > 3 && Boolean(document.querySelector('.app-root.in-conversation .composer-input')))) { await sleep(900); return true; }
    }
  }
  return false;
}

async function runLandscape(browser, base, dev, check) {
  const { ctx, page } = await boot(browser, base, dev);
  const shot = (f) => page.screenshot({ path: path.join(OUT, `${dev.name}-${f}.png`) });
  const log = (k, m) => console.log(`[mobile-shell] ${dev.name} ${k}`, JSON.stringify(m));
  try {
    const home = await page.evaluate(shellFacts, dev.insets);
    log('home', home);
    await shot('1-home');
    check(home.mobile, `${dev.name}: phone layout (.app-root.is-mobile)`);
    check(!home.rail, `${dev.name}: no nav rail next to the list (${JSON.stringify(home.rail)})`);
    check(Boolean(home.tabbar), `${dev.name}: glass tab bar is the navigation`);
    check(!home.hamburger, `${dev.name}: no desktop chat header with a menu button behind the list (${home.hamburger})`);
    check(home.side.length === 0, `${dev.name}: list controls clear of the side safe areas (${home.side.join('; ')})`);
    check(home.overscroll === 'none', `${dev.name}: the page does not rubber-band (overscroll-behavior ${home.overscroll})`);
    check(await openDm(page), `${dev.name}: DM opened`);
    let dm = await page.evaluate(shellFacts, dev.insets);
    // The thread settles on the newest message after the first paint.
    for (let i = 0; i < 30 && !dm.last; i++) { await sleep(150); dm = await page.evaluate(shellFacts, dev.insets); }
    log('dm', dm);
    await shot('2-dm');
    check(dm.side.length === 0, `${dev.name} DM: header, thread and composer clear of the side safe areas (${dm.side.join('; ')})`);
    // Frost = header band (--g-conv-top = header bottom + 8px gap) + 41px fade.
    check(dm.frost && dm.header && dm.frost.bottom <= dm.header.bottom + 8 + 41 + 1, `${dev.name} DM: top frost ends just under the header (${dm.frost && dm.frost.bottom} vs header ${dm.header && dm.header.bottom})`);
    check(dm.last && dm.frost && dm.last.top >= dm.frost.bottom - 30, `${dev.name} DM: newest message is not under the frost (${dm.last && dm.last.top}, frost ${dm.frost && dm.frost.bottom})`);
    check(!dm.tabbar, `${dev.name} DM: no tab bar inside a conversation`);
  } catch (e) {
    check(false, `${dev.name}: ${String(e && e.stack || e)}`);
  }
  await ctx.close();
}

async function waitPill(page, state, ms = 8000) {
  for (let i = 0; i < ms / 100; i++) {
    if (await page.evaluate((s) => { const p = document.querySelector('.conn-pill'); return Boolean(p && p.dataset.conn === s); }, state)) return true;
    await sleep(100);
  }
  return false;
}

async function runPortrait(browser, base, dev, check) {
  const { ctx, page } = await boot(browser, base, dev);
  const shot = (f) => page.screenshot({ path: path.join(OUT, `${dev.name}-${f}.png`) });
  const log = (k, m) => console.log(`[mobile-shell] ${dev.name} ${k}`, JSON.stringify(m));
  try {
    const rest = await page.evaluate(shellFacts, dev.insets);
    log('rest', rest);
    check(rest.pillState === 'none' && !rest.pill, `${dev.name}: no connection pill at boot (${rest.pillState})`);

    // Notification card chips: a tap 5px outside the 32px chip still lands on it.
    const chips = await page.evaluate(() => [...document.querySelectorAll('.app-notif-banner-btn, .app-notif-banner-dismiss')].map((e) => {
      const r = e.getBoundingClientRect();
      const probe = (x, y) => { const hit = document.elementFromPoint(x, y); return Boolean(hit && (hit === e || e.contains(hit))); };
      return { cls: e.className, h: Math.round(r.height), above: probe(r.left + r.width / 2, r.top - 5), below: probe(r.left + r.width / 2, r.bottom + 5) };
    }));
    log('notif chips', chips);
    check(chips.length === 2, `${dev.name}: notification card shows Allow + Close (${chips.length})`);
    for (const c of chips) check(c.above && c.below, `${dev.name}: ${c.cls} takes a 44pt tap (visible ${c.h}px)`);

    // Offline on the list.
    await ctx.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    await sleep(600);
    check(!(await page.evaluate(() => document.querySelector('.conn-pill')?.classList.contains('is-on'))), `${dev.name}: a short drop shows nothing yet`);
    check(await waitPill(page, 'offline'), `${dev.name}: "Çevrimdışısın" after the delay`);
    await sleep(400);
    const off = await page.evaluate(shellFacts, dev.insets);
    log('offline', off);
    await shot('1-offline-list');
    check(/Çevrimdışısın/.test(off.pillText), `${dev.name}: offline text (${off.pillText})`);
    check(off.pill && off.tabbar && off.pill.bottom <= off.tabbar.top - 4, `${dev.name}: pill floats above the tab bar (${off.pill && off.pill.bottom} vs ${off.tabbar && off.tabbar.top})`);

    // Back online.
    await ctx.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    check(await waitPill(page, 'back', 15000), `${dev.name}: "Yeniden çevrimiçi" once the socket is back`);
    await sleep(300);
    const back = await page.evaluate(shellFacts, dev.insets);
    await shot('2-back-online');
    check(/Yeniden çevrimiçi/.test(back.pillText), `${dev.name}: back online text (${back.pillText})`);
    check(await waitPill(page, 'none', 5000), `${dev.name}: pill goes away after a moment`);

    // Offline inside a conversation: under the header, clear of the composer.
    check(await openDm(page), `${dev.name}: DM opened`);
    const dmRest = await page.evaluate(shellFacts, dev.insets);
    check(dmRest.frost && dmRest.frost.bottom === 150, `${dev.name} DM: portrait frost unchanged at 150px (${dmRest.frost && dmRest.frost.bottom})`);
    await ctx.setOffline(true);
    await page.evaluate(() => window.dispatchEvent(new Event('offline')));
    check(await waitPill(page, 'offline'), `${dev.name} DM: pill shows in a conversation`);
    await sleep(400);
    const dmOff = await page.evaluate(shellFacts, dev.insets);
    log('dm offline', dmOff);
    await shot('3-offline-dm');
    check(dmOff.pill && dmOff.header && dmOff.pill.top >= dmOff.header.bottom - 1, `${dev.name} DM: pill under the header (${dmOff.pill && dmOff.pill.top} vs ${dmOff.header && dmOff.header.bottom})`);
    check(dmOff.pill && dmOff.composer && dmOff.pill.bottom < dmOff.composer.top, `${dev.name} DM: pill clear of the composer`);
    await ctx.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await waitPill(page, 'none', 15000);
  } catch (e) {
    check(false, `${dev.name}: ${String(e && e.stack || e)}`);
  }
  await ctx.close();
}

async function runIpad(browser, base, dev, check) {
  const { ctx, page } = await boot(browser, base, dev);
  try {
    const f = await page.evaluate(shellFacts, dev.insets);
    console.log(`[mobile-shell] ${dev.name}`, JSON.stringify({ mobile: f.mobile, rail: f.rail, tabbar: f.tabbar }));
    await page.screenshot({ path: path.join(OUT, `${dev.name}-1-home.png`) });
    check(!f.mobile && Boolean(f.rail) && !f.tabbar, `${dev.name}: iPad landscape keeps rail + list + chat (mobile ${f.mobile}, rail ${Boolean(f.rail)}, tab bar ${Boolean(f.tabbar)})`);
  } catch (e) {
    check(false, `${dev.name}: ${String(e && e.stack || e)}`);
  }
  await ctx.close();
}

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) { console.error(`[mobile-shell] no ${DIST}/index.html`); process.exit(2); }
  fs.mkdirSync(OUT, { recursive: true });
  const srv = await mock.start({ dist: DIST, port: PORT });
  const base = `http://127.0.0.1:${srv.port}`;
  const browser = await pw.chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] });
  const fails = [];
  const check = (ok, msg) => { console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails.push(msg); };
  for (const dev of LANDSCAPE) await runLandscape(browser, base, dev, check);
  await runPortrait(browser, base, PORTRAIT, check);
  await runIpad(browser, base, IPAD, check);
  await browser.close(); srv.close();
  console.log(`[mobile-shell] ${fails.length ? 'FAIL' : 'ok'}${fails.length ? `\n    - ${fails.join('\n    - ')}` : ''}`);
  process.exit(fails.length ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
