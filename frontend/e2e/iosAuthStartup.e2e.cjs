'use strict';

/**
 * iPhone app, signed out: how fast the sign-in screen comes up and how its live line and
 * keyboard state look (owner's report, 29 Nov 2026; draft A "Odak" 18 Dec 2026: the live
 * line under the card replaced the bottom strip, the language picker sits in the top bar).
 *
 *   1. Start-up, iPhone 390 x 844, Capacitor iOS shell stub, CPU throttled (default 4x), every
 *      API answer delayed (default 700 ms, a phone on mobile data): first paint, when the
 *      sign-in card is rendered, when the boot splash is gone (card usable), when the
 *      live line under the card shows its count. Cold start (empty storage) and warm start
 *      (second launch, same storage). The first screen must not wait for the network.
 *   2. Live line: its place is held from the first frame (no pop-in, the card never moves
 *      when it arrives), the last known count shows at once on a warm start.
 *   3. Keyboard (simulated: iOS 26 WebKit shrinks the viewport by the keyboard,
 *      interactive-widget=resizes-content, and the Swift bridge reports the overlap; "overlay"
 *      keeps the full-height layout as older iOS does): the card sits right above the
 *      keyboard with no empty band under "Devam", nothing sticks out on the right, the field
 *      settles in one move, and on short phones the sign-in buttons step aside.
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir dist-e2e
 *   node e2e/iosAuthStartup.e2e.cjs --dist=dist-e2e [--out=/tmp/ios-auth] [--cpu=4] [--latency=700] [--runs=3]
 *        [--port=5361] [--api=http://127.0.0.1:5361] [--tag=after] [--measure-only]
 * Exit 1 when a check fails (--measure-only: print the numbers and shots, never fail).
 */

const fs = require('fs');
const path = require('path');
const mock = require('./perf/mockBackend.cjs');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const DIST = path.resolve(args.dist || path.join(__dirname, '../dist-e2e'));
const OUT = path.resolve(args.out || process.env.DESCALL_E2E_SHOTS || '/tmp/descall-ios-auth');
const PORT = Number(args.port || 5361);
/** API origin baked into the build (VITE_API_BASE_URL); answered here whatever PORT is. */
const BAKED_API = String(args.api || 'http://127.0.0.1:5361');
const CPU = Number(args.cpu || 4);
const LATENCY = Number(args.latency ?? 700);
const RUNS = Math.max(1, Number(args.runs || 3));
const MEASURE_ONLY = Boolean(args['measure-only']);
const TAG = String(args.tag || 'run');
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
/** Keyboards with the suggestion row: iPhone 14/15 (291 + 45) and iPhone SE (216 + 44). */
const DEVICES = [
  { name: 'iphone', W: 390, H: 844, KB: 336, modes: ['resize', 'overlay'] },
  { name: 'iphone-se', W: 375, H: 667, KB: 260, modes: ['resize'] },
];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function liveFixture() {
  return { servers: [], platform: { online: 87, joinedToday: 31, countries: ['TR'] }, builtAt: new Date().toISOString() };
}

function installNativeShell() {
  window.CapacitorCustomPlatform = { name: 'ios' };
  window.Capacitor = {
    getPlatform: () => 'ios',
    isNativePlatform: () => true,
    PluginHeaders: [],
    nativePromise() { return Promise.reject(new Error('not implemented')); },
    nativeCallback() { return String(Math.random()); },
  };
}

/** In the page from the first script: timestamps of the boot milestones (performance.now()). */
function installProbe() {
  const t = (window.__asuT = { pillShift: 0 });
  const vis = (el) => { if (!el) return false; const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  let langX = null;
  const tick = () => {
    const now = performance.now();
    if (t.splashGone == null && document.readyState !== 'loading' && !document.getElementById('boot-splash') && document.getElementById('root')?.firstElementChild) t.splashGone = now;
    const card = document.querySelector('.asu-card');
    if (t.card == null && vis(card)) t.card = now;
    if (t.cardUsable == null && t.card != null && t.splashGone != null) {
      t.cardUsable = now;
      // Is the live line's place taken when the card shows (line or placeholder)?
      t.slotAtCard = vis(document.querySelector('.asu-ll'));
    }
    const pill = document.querySelector('[data-testid="asu-live-line"]');
    if (t.pill == null && vis(pill) && /\d/.test(pill.textContent || '')) t.pill = now;
    // Once the card is usable it must not move when the live line arrives (its place is held).
    if (t.cardUsable != null && vis(card)) {
      const y = Math.round(card.getBoundingClientRect().top);
      if (langX != null && y !== langX) t.pillShift += 1;
      langX = y;
    }
    if (t.pill == null || t.cardUsable == null) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  new PerformanceObserver((list) => {
    for (const e of list.getEntries()) if (e.name === 'first-contentful-paint') t.fcp = e.startTime;
  }).observe({ type: 'paint', buffered: true });
}

/** Geometry of the sign-in page, in CSS px. */
function measure() {
  const box = (sel) => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 ? { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right) } : null; };
  const btn = [...document.querySelectorAll('.asu-card button[type=submit]')].find((b) => b.getBoundingClientRect().height > 0);
  const b = btn ? btn.getBoundingClientRect() : null;
  // Anything painted past the right edge of the screen (a stray handle, a tab).
  const over = [...document.querySelectorAll('body *')].filter((e) => {
    const r = e.getBoundingClientRect();
    if (r.width <= 0 || r.height <= 0 || r.right <= innerWidth + 1 || r.left >= innerWidth) return false;
    const cs = getComputedStyle(e);
    return cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0.05 && !e.closest('[aria-hidden="true"]');
  }).map((e) => `${e.tagName.toLowerCase()}.${String(e.className || '').split(' ')[0]}`).slice(0, 5);
  const page = document.querySelector('.asu-page');
  const vv = window.visualViewport;
  return {
    inner: innerHeight, vv: vv ? Math.round(vv.height) : null,
    card: box('.asu-card'), field: box('#asu-identifier'), title: box('.asu-card .asu-title'),
    submit: b ? { top: Math.round(b.top), bottom: Math.round(b.bottom) } : null,
    apple: box('.asu-card .apple-signin-btn'), top: box('.asu-ptop'), head: box('.asu-head'),
    lang: box('.asu-ptop .asu-lang'), pill: box('[data-testid="asu-live-line"]'), legal: box('.asu-legal'),
    note: [...document.querySelectorAll('.asu-card .asu-title > span')].map((s) => s.textContent.trim()).filter(Boolean),
    over, scrollY: Math.round(window.scrollY), pageScrolls: page ? page.scrollHeight > page.clientHeight + 1 && getComputedStyle(page).overflowY !== 'visible' : false,
    kb: page ? page.classList.contains('is-kb') : false, tight: page ? page.classList.contains('is-kb-tight') : false,
  };
}

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error(`no build at ${DIST}`);
  fs.mkdirSync(OUT, { recursive: true });
  const srv = await mock.start({ dist: DIST, port: PORT });
  const base = `http://127.0.0.1:${srv.port}`;
  const browser = await pw.chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] });
  const fails = [];
  const check = (cond, msg) => { if (!cond) fails.push(msg); };

  async function newContext(dev = DEVICES[0], { latency = LATENCY } = {}) {
    const ctx = await browser.newContext({
      viewport: { width: dev.W, height: dev.H }, screen: { width: dev.W, height: dev.H }, deviceScaleFactor: 2,
      isMobile: true, hasTouch: true, userAgent: IPHONE_UA, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: 'dark',
    });
    await ctx.route('**/*', async (r) => {
      const req = r.request();
      const url = req.url();
      if (/^(data|blob):/.test(url)) return r.continue();
      const u = new URL(url);
      const baked = u.origin === BAKED_API && u.origin !== base;
      if (!url.startsWith(base) && !baked) return r.abort();
      const p = u.pathname;
      const isApi = req.resourceType() !== 'document' && /^\/(api|auth|socket\.io)\//.test(p);
      if (!isApi) return r.continue();
      await sleep(latency);
      const json = (body) => r.fulfill({ status: 200, contentType: 'application/json', headers: { 'access-control-allow-origin': '*' }, body: JSON.stringify(body) }).catch(() => {});
      if (p === '/api/public-pages/live') return json(liveFixture());
      if (/\/auth\/google\/config$/.test(p)) return json({ clientId: '' });
      if (/\/auth\/passkeys\/config$/.test(p)) return json({ enabled: false });
      if (!baked) return r.continue().catch(() => {});
      try {
        return await r.fulfill({ response: await r.fetch({ url: `${base}${p}${u.search}` }) });
      } catch {
        return r.abort().catch(() => {});
      }
    });
    await ctx.addInitScript(installNativeShell);
    await ctx.addInitScript((api) => {
      window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
      if (!sessionStorage.getItem('asu-e2e-seeded')) {
        sessionStorage.setItem('asu-e2e-seeded', '1');
        localStorage.setItem('descall_language', 'tr');
        localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
        localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
      }
    }, base);
    await ctx.addInitScript(installProbe);
    return ctx;
  }

  async function boot(page, { shot } = {}) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
    await page.goto(`${base}/`, { waitUntil: 'commit', timeout: 60000 });
    await page.waitForFunction(() => window.__asuT && window.__asuT.cardUsable != null, null, { timeout: 60000 });
    if (shot) await page.screenshot({ path: path.join(OUT, shot) });
    await page.waitForFunction(() => window.__asuT && window.__asuT.pill != null, null, { timeout: 20000 }).catch(() => {});
    const t = await page.evaluate(() => window.__asuT);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    return t;
  }

  const median = (xs) => { const s = xs.filter((x) => x != null).sort((a, b) => a - b); return s.length ? Math.round(s[Math.floor(s.length / 2)]) : null; };
  const results = { cold: [], warm: [] };
  try {
    for (let run = 0; run < RUNS; run++) {
      const ctx = await newContext();
      const page = await ctx.newPage();
      results.cold.push(await boot(page, { shot: run === 0 ? `${TAG}-0-cold-first-frame.png` : null }));
      // Warm start: same storage (the cached live count, the asset cache), new page.
      const page2 = await ctx.newPage();
      await page.close();
      results.warm.push(await boot(page2, { shot: run === 0 ? `${TAG}-0-warm-first-frame.png` : null }));
      await ctx.close();
    }
    const summary = {};
    for (const kind of ['cold', 'warm']) {
      summary[kind] = {};
      for (const k of ['fcp', 'card', 'splashGone', 'cardUsable', 'pill']) summary[kind][k] = median(results[kind].map((r) => r[k]));
      summary[kind].pillShift = Math.max(...results[kind].map((r) => r.pillShift || 0));
      summary[kind].slotAtCard = results[kind].every((r) => r.slotAtCard);
      summary[kind].pillAfterCard = summary[kind].pill != null && summary[kind].cardUsable != null ? summary[kind].pill - summary[kind].cardUsable : null;
    }
    console.log(`[ios-auth] ${TAG} startup (cpu ${CPU}x, api +${LATENCY} ms, median of ${RUNS}, ms since navigation)`, JSON.stringify(summary));
    fs.writeFileSync(path.join(OUT, `startup-${TAG}.json`), JSON.stringify({ cpu: CPU, latency: LATENCY, runs: RUNS, summary, results }, null, 2));

    check(summary.cold.cardUsable != null, 'the sign-in card comes up');
    check(summary.cold.pillShift === 0 && summary.warm.pillShift === 0, `the card does not move when the live line arrives (cold ${summary.cold.pillShift}, warm ${summary.warm.pillShift})`);
    check(summary.cold.slotAtCard, 'cold start: the live line\'s place is held when the card shows');
    check(summary.warm.pillAfterCard != null && summary.warm.pillAfterCard <= 50, `warm start: the cached count is there with the card (${summary.warm.pillAfterCard} ms later)`);

    // The first screen never waits for the network: with every API answer 6 s late the card
    // still comes up long before any answer could have arrived.
    {
      const ctx = await newContext(DEVICES[0], { latency: 6000 });
      const page = await ctx.newPage();
      const slow = await boot(page);
      await ctx.close();
      console.log(`[ios-auth] ${TAG} API +6000 ms: card usable at ${Math.round(slow.cardUsable)} ms`);
      check(slow.cardUsable < 6000, `the card does not wait for the API (usable at ${Math.round(slow.cardUsable)} ms with 6 s API latency)`);
    }

    // ---- keyboard geometry and screenshots (unthrottled) ----
    for (const dev of DEVICES) {
      const ctx = await newContext(dev, { latency: 0 });
      const page = await ctx.newPage();
      const shot = (f) => page.screenshot({ path: path.join(OUT, `${TAG}-${dev.name}-${f}.png`) });
      await page.goto(`${base}/`, { waitUntil: 'load' });
      await page.waitForFunction(() => window.__asuT && window.__asuT.cardUsable != null && window.__asuT.pill != null, null, { timeout: 30000 }).catch(() => {});
      await sleep(900);
      const rest = await page.evaluate(measure);
      console.log(`[ios-auth] ${TAG} ${dev.name} rest`, JSON.stringify(rest));
      await shot('1-closed');
      check(!rest.note.length, `${dev.name}: no designer note under the card title (${rest.note.join(' | ')})`);
      check(rest.pill && rest.card && rest.pill.top > rest.card.bottom && Math.abs(rest.pill.left - rest.card.left) <= 1 && Math.abs(rest.pill.right - rest.card.right) <= 1, `${dev.name}: live line under the card, on its edges`);
      check(rest.lang && rest.top && rest.card && rest.lang.top >= rest.top.top && Math.abs(rest.lang.right - rest.card.right) <= 1, `${dev.name}: language picker in the top bar, on the card's right edge`);
      check(rest.legal && rest.pill && rest.legal.top > rest.pill.bottom && rest.legal.bottom <= rest.inner, `${dev.name}: legal line at the bottom, on screen`);
      check(!rest.over.length, `${dev.name}: nothing sticks out on the right (${rest.over.join(', ')})`);

      for (const mode of dev.modes) {
        const kbTop = dev.H - dev.KB;
        // Focus alone (no keyboard yet) changes nothing.
        await page.focus('#asu-identifier');
        await sleep(150);
        const focused = await page.evaluate(measure);
        check(!focused.kb && focused.field && rest.field && focused.field.top === rest.field.top, `${dev.name} ${mode}: focus without the keyboard does not move the card (${rest.field?.top} -> ${focused.field?.top})`);
        // Swift's keyboardWillChangeFrame first, then WebKit resizes (iOS 26) or not (overlay).
        await page.evaluate(([kb, h]) => window.__descallNativeKeyboard?.(kb, h), [dev.KB, dev.H]);
        if (mode === 'resize') {
          await sleep(40);
          await page.setViewportSize({ width: dev.W, height: kbTop });
          await page.evaluate(([kb, h]) => window.__descallNativeKeyboard?.(kb, h), [dev.KB, dev.H]);
        }
        await sleep(120);
        const early = await page.evaluate(measure);
        await sleep(800);
        const open = await page.evaluate(measure);
        console.log(`[ios-auth] ${TAG} ${dev.name} keyboard ${mode}`, JSON.stringify(open));
        await shot(`2-keyboard-${mode}`);
        const tag = `${dev.name} keyboard (${mode})`;
        check(open.kb, `${tag}: keyboard layout on`);
        check(open.submit && open.submit.bottom <= kbTop - 4, `${tag}: "Devam" above the keyboard (${open.submit?.bottom} vs ${kbTop})`);
        check(open.card && kbTop - open.card.bottom <= 24 && kbTop - open.card.bottom >= 0, `${tag}: the card sits on the keyboard, no empty band (card bottom ${open.card?.bottom}, keyboard top ${kbTop})`);
        check(open.top && open.top.top >= 0 && open.title && open.title.top >= (open.top?.bottom || 0), `${tag}: top bar, then the title, all on screen`);
        check(early.field && open.field && Math.abs(early.field.top - open.field.top) <= 2, `${tag}: the field settles in one move (${early.field?.top} then ${open.field?.top})`);
        check(!open.over.length, `${tag}: nothing sticks out on the right (${open.over.join(', ')})`);
        check(open.scrollY === 0, `${tag}: the document is not panned (${open.scrollY})`);
        if (dev.H - dev.KB >= 460) check(Boolean(open.apple) && open.apple.top >= (open.top?.bottom || 0), `${tag}: the Apple button stays on screen`);
        else check(open.tight && !open.apple, `${tag}: short screen, the sign-in buttons step aside`);

        // Type an address: the domain chips appear, the card stays anchored.
        await page.fill('#asu-identifier', '');
        await page.keyboard.type('deniz@g');
        await sleep(500);
        const typed = await page.evaluate(measure);
        if (mode === 'resize') await shot('3-keyboard-typing');
        check(typed.submit && typed.submit.bottom <= kbTop - 4 && typed.card && typed.card.bottom <= kbTop, `${tag} typing: card still above the keyboard (${typed.card?.bottom})`);
        check(typed.title && typed.title.top >= 0, `${tag} typing: title still on screen (${typed.title?.top})`);
        await page.fill('#asu-identifier', '');

        // Keyboard down again: everything back where it was.
        await page.evaluate(() => document.activeElement?.blur());
        await page.evaluate((h) => window.__descallNativeKeyboard?.(0, h), dev.H);
        await page.setViewportSize({ width: dev.W, height: dev.H });
        await sleep(900);
        const closed = await page.evaluate(measure);
        check(!closed.kb && closed.pill && rest.pill && closed.pill.top === rest.pill.top && closed.card?.top === rest.card?.top, `${tag} closed: back in place (live line ${closed.pill?.top} vs ${rest.pill?.top}, card ${closed.card?.top} vs ${rest.card?.top})`);
      }
      await ctx.close();
    }
  } finally {
    await browser.close();
    srv.close();
  }
  if (fails.length) {
    console.log(`[ios-auth] ${fails.length} check(s) failed:\n - ${fails.join('\n - ')}`);
    if (!MEASURE_ONLY) process.exit(1);
  } else {
    console.log('[ios-auth] all checks passed');
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
