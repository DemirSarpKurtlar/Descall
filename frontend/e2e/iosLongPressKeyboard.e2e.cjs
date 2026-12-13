'use strict';

/**
 * iPhone app: long-press menus while the keyboard is up (owner report, Dec
 * 2026: "klavye açıkken bir şeye basılı tutup bırakınca bozuluyor").
 *
 * Message long-press with the composer focused and the keyboard up, in both
 * keyboard modes (iOS 26 shrinks the layout viewport; older WebKit keeps a
 * full-height layout and only the Swift overlap says where the keys are):
 *   - the reaction bar, the lifted copy and the menu stay inside the visible
 *     area above the keys,
 *   - the composer keeps focus (the keyboard stays) while the menu opens and
 *     when it closes by a scrim tap, a swipe on the scrim or "Yanıtla",
 *   - after closing: no `.g-msg-pop` / scrim left, the bubble is visible
 *     again, nothing inert, `kb-open` still matches the keyboard, the composer
 *     did not move.
 * Server row long-press in the hub with the search field focused: the menu
 * ends above the keys, the field keeps focus, nothing stays inert.
 * Frames: rAF intervals and long tasks during open + close with 4x CPU
 * throttle (printed, `--budget` turns the numbers into checks).
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir dist-e2e
 *   node e2e/iosLongPressKeyboard.e2e.cjs --dist=dist-e2e [--port=5361] [--out=/tmp/ios-lp] [--budget]
 * Exit 1 when a check fails.
 */

const fs = require('fs');
const path = require('path');
const mock = require('./perf/mockBackend.cjs');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const DIST = path.resolve(args.dist || path.join(__dirname, '../dist-e2e'));
const OUT = path.resolve(args.out || process.env.DESCALL_E2E_SHOTS || '/tmp/descall-ios-lp');
const PORT = Number(args.port || 5361);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
// iPhone 15 / 16: 390 x 844 @3x, keyboard with the suggestion row.
const W = 390;
const H = 844;
const KB = 336;
const KB_TOP = H - KB;

function installNativeShell() {
  window.CapacitorCustomPlatform = { name: 'ios' };
  window.Capacitor = {
    getPlatform: () => 'ios',
    isNativePlatform: () => true,
    PluginHeaders: [],
    nativePromise() { return Promise.reject(new Error('not implemented')); },
    nativeCallback() { return String(Math.random()); },
  };
  // Frame / long-task probe, started and read by the test.
  window.__lpProbe = { frames: [], long: [], on: false };
  try {
    new PerformanceObserver((list) => {
      if (!window.__lpProbe.on) return;
      for (const e of list.getEntries()) window.__lpProbe.long.push(Math.round(e.duration));
    }).observe({ type: 'longtask', buffered: false });
  } catch { /* no longtask API */ }
  window.__lpStart = () => {
    const p = window.__lpProbe;
    p.frames = []; p.long = []; p.on = true;
    let last = performance.now();
    const tick = (t) => { if (!p.on) return; p.frames.push(t - last); last = t; requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  };
  window.__lpStop = () => {
    const p = window.__lpProbe;
    p.on = false;
    const f = p.frames.slice(1);
    const sorted = [...f].sort((a, b) => a - b);
    return {
      frames: f.length,
      worst: Math.round(sorted[sorted.length - 1] || 0),
      p95: Math.round(sorted[Math.floor(sorted.length * 0.95)] || 0),
      over34: f.filter((x) => x > 34).length,
      longTasks: p.long.length,
      longMs: p.long.reduce((a, b) => a + b, 0),
    };
  };
}

function state() {
  const vis = (e) => { if (!e) return null; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 ? r : null; };
  const rect = (e) => { const r = vis(e); return r ? { top: Math.round(r.top), bottom: Math.round(r.bottom), left: Math.round(r.left), right: Math.round(r.right) } : null; };
  const a = document.activeElement;
  const inert = [...document.querySelectorAll('[inert]')].filter((n) => !n.closest('.g-msg-pop, .svh-root, [data-lifted]') && !n.hasAttribute('data-lifted'));
  return {
    pop: Boolean(document.querySelector('.g-msg-pop')),
    scrim: Boolean(document.querySelector('.g-msg-scrim')),
    bar: rect(document.querySelector('.g-msg-pop .g-react-bar')),
    menu: rect(document.querySelector('.g-msg-pop .g-menu')),
    lift: rect(document.querySelector('.g-msg-pop .g-lift')),
    hidden: document.querySelectorAll('.message-bubble.menu-open').length,
    composer: rect(document.querySelector('.composer-container')),
    composerFocused: Boolean(a && a.classList && a.classList.contains('composer-input')),
    active: a ? `${a.tagName}.${String(a.className || '').split(' ')[0]}` : null,
    kbOpen: document.documentElement.classList.contains('kb-open'),
    inert: inert.length,
    reply: Boolean(document.querySelector('.composer-reply-bar')),
    hub: rect(document.querySelector('.svh-root .svh-menu')),
    hubLift: rect(document.querySelector('.svh-root .svh-lift')),
    hubOpen: Boolean(document.querySelector('.svh-root')),
  };
}

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) { console.error(`[ios-lp] no ${DIST}/index.html`); process.exit(2); }
  fs.mkdirSync(OUT, { recursive: true });
  const srv = await mock.start({ dist: DIST, port: PORT });
  const base = `http://127.0.0.1:${srv.port}`;
  const browser = await pw.chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] });
  const fails = [];
  const check = (ok, msg) => { console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails.push(msg); };
  const perf = [];

  const ctx = await browser.newContext({ viewport: { width: W, height: H }, screen: { width: W, height: H }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: IPHONE_UA, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: 'dark' });
  await ctx.route('**/*', (r) => (/^(data|blob):/.test(r.request().url()) || r.request().url().startsWith(base) ? r.continue() : r.abort()));
  await ctx.addInitScript(installNativeShell);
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
  const shot = (f) => page.screenshot({ path: path.join(OUT, `${f}.png`) });
  const st = () => page.evaluate(state);
  const log = (k, m) => console.log(`[ios-lp] ${k}`, JSON.stringify(m));
  const throttle = (rate) => cdp.send('Emulation.setCPUThrottlingRate', { rate });

  // Keyboard: mode "resize" = iOS 26 (layout shrinks + Swift overlap),
  // "overlay" = full-height layout, only the Swift overlap.
  let kbMode = null;
  const kbUp = async (mode) => {
    kbMode = mode;
    await page.evaluate(([kb, h]) => window.__descallNativeKeyboard(kb, h, 250), [KB, H]);
    if (mode === 'resize') await page.setViewportSize({ width: W, height: H - KB });
    await page.evaluate(([kb, h]) => window.__descallNativeKeyboard(kb, h, 250), [KB, H]);
    await sleep(600);
  };
  const kbDown = async () => {
    kbMode = null;
    await page.evaluate((h) => window.__descallNativeKeyboard(0, h, 250), H);
    await page.setViewportSize({ width: W, height: H });
    await sleep(700);
  };
  // What iOS does when focus leaves the text field: the keys go away.
  const syncKeyboardToFocus = async () => {
    const editing = await page.evaluate(() => { const a = document.activeElement; return Boolean(a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable)); });
    if (!editing && kbMode) { await kbDown(); return 'dismissed'; }
    return editing ? 'kept' : 'none';
  };
  const touch = async (pts, holdMs, moveTo) => {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: pts.x, y: pts.y }] });
    if (moveTo) {
      for (let i = 1; i <= 6; i++) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: pts.x + ((moveTo.x - pts.x) * i) / 6, y: pts.y + ((moveTo.y - pts.y) * i) / 6 }] });
        await sleep(16);
      }
    }
    if (holdMs) await sleep(holdMs);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  };
  const bubblePoint = () => page.evaluate(() => {
    const bs = [...document.querySelectorAll('.message-bubble[data-message-id]')].filter((b) => { const r = b.getBoundingClientRect(); return r.height > 0 && r.bottom < (document.querySelector('.composer-container')?.getBoundingClientRect().top || innerHeight) - 4; });
    const b = bs[bs.length - 1];
    if (!b) throw new Error('no bubble above the composer: ' + JSON.stringify([...document.querySelectorAll('.message-bubble[data-message-id]')].slice(-4).map((x) => { const r = x.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom)]; })) + ' composer ' + JSON.stringify(document.querySelector('.composer-container')?.getBoundingClientRect()));
    const r = b.getBoundingClientRect();
    return { x: Math.round(r.left + Math.min(30, r.width / 2)), y: Math.round(r.top + r.height / 2), id: b.getAttribute('data-message-id') };
  });
  const tapAt = (x, y) => touch({ x, y }, 40);
  const tapText = async (sel, re) => {
    const pt = await page.evaluate(([sel, re]) => {
      const e = [...document.querySelectorAll(sel)].find((x) => new RegExp(re).test(`${x.getAttribute('aria-label') || ''} ${x.textContent}`) && x.getBoundingClientRect().width > 0);
      if (!e) return null; const b = e.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    }, [sel, re]);
    if (pt) await tapAt(pt.x, pt.y);
    return Boolean(pt);
  };
  const expectInside = (label, s, bottomEdge) => {
    check(s.pop && s.menu && s.bar && s.lift, `${label}: menu, reaction bar and lifted copy shown`);
    if (!s.menu || !s.bar) return;
    check(s.menu.bottom <= bottomEdge + 1, `${label}: menu ends above the keyboard (${s.menu.bottom} <= ${bottomEdge})`);
    check(s.bar.top >= 0 && s.bar.bottom <= bottomEdge + 1, `${label}: reaction bar on screen above the keyboard (${s.bar.top}..${s.bar.bottom})`);
    check(s.menu.top >= 0, `${label}: menu top on screen (${s.menu.top})`);
    if (s.lift) {
      check(s.lift.bottom <= bottomEdge + 3, `${label}: lifted copy above the keyboard (${s.lift.bottom})`);
      check(s.menu.top >= s.lift.bottom - 3 || s.menu.bottom <= s.lift.top + 3, `${label}: menu does not cover the lifted copy (copy ${s.lift.top}..${s.lift.bottom}, menu ${s.menu.top}..${s.menu.bottom})`);
    }
  };
  const expectClosed = (label, s, before, { keyboard }) => {
    check(!s.pop && !s.scrim, `${label}: scrim and lifted copy removed`);
    check(s.hidden === 0, `${label}: bubble visible again (no .menu-open left: ${s.hidden})`);
    check(s.inert === 0, `${label}: nothing left inert (${s.inert})`);
    check(s.kbOpen === keyboard, `${label}: kb-open ${s.kbOpen} matches the keyboard (${keyboard})`);
    if (before?.composer && s.composer) check(Math.abs(s.composer.bottom - before.composer.bottom) <= 2, `${label}: composer did not move (${s.composer.bottom} vs ${before.composer.bottom})`);
  };
  const openMenu = async (label) => {
    const p = await bubblePoint();
    await page.evaluate(() => window.__lpStart());
    await touch(p, 620);
    await sleep(650);
    const f = await page.evaluate(() => window.__lpStop());
    perf.push({ step: `${label} open`, ...f });
    return p;
  };

  try {
    await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
    for (let i = 0; i < 300; i++) { if (await page.evaluate(() => document.querySelectorAll('.dm-item').length > 0 && !document.getElementById('boot-splash')).catch(() => false)) break; await sleep(150); }
    for (let attempt = 0; attempt < 6; attempt++) {
      await page.evaluate(() => { const el = [...document.querySelectorAll('.dm-item')].find((e) => e.getBoundingClientRect().width > 0); el?.click(); });
      let ok = false;
      for (let i = 0; i < 40 && !ok; i++) { await sleep(150); ok = await page.evaluate(() => { const r = document.querySelector('.composer-input')?.getBoundingClientRect(); return document.querySelectorAll('.message-bubble[data-message-id]').length > 10 && r && r.width > 0 && r.bottom <= innerHeight; }); }
      if (ok) break;
    }
    await sleep(1200);

    for (const mode of ['overlay', 'resize']) {
      // 1. Keyboard up, long-press, close with a scrim tap.
      await page.focus('.composer-input');
      await kbUp(mode);
      const before = await st();
      log(`${mode} before`, before);
      await throttle(4);
      await openMenu(`${mode} scrim`);
      const open = await st();
      log(`${mode} open`, open);
      await shot(`${mode}-1-open`);
      expectInside(`${mode} long-press with keyboard`, open, KB_TOP);
      check(open.composerFocused, `${mode} long-press: composer keeps focus while the menu opens (active ${open.active})`);
      check(open.inert === 0, `${mode} long-press: page not made inert (${open.inert})`);
      await page.evaluate(() => window.__lpStart());
      await tapAt(W - 30, 60);
      await sleep(700);
      perf.push({ step: `${mode} scrim close`, ...(await page.evaluate(() => window.__lpStop())) });
      await throttle(1);
      const kb1 = await syncKeyboardToFocus();
      const closed = await st();
      log(`${mode} scrim closed (${kb1})`, closed);
      await shot(`${mode}-2-scrim-closed`);
      check(kb1 === 'kept', `${mode} scrim tap: keyboard stays (composer focus ${kb1})`);
      expectClosed(`${mode} scrim tap`, closed, before, { keyboard: true });

      // 2. Swipe down on the scrim closes too.
      await openMenu(`${mode} swipe`);
      const open2 = await st();
      check(open2.pop, `${mode} swipe: menu open`);
      await touch({ x: W - 40, y: 80 }, 0, { x: W - 40, y: 260 });
      await sleep(700);
      const kb2 = await syncKeyboardToFocus();
      const swiped = await st();
      log(`${mode} swiped (${kb2})`, swiped);
      expectClosed(`${mode} swipe on scrim`, swiped, before, { keyboard: kb2 === 'kept' });
      check(kb2 === 'kept', `${mode} swipe: keyboard stays`);

      // 3. "Yanıtla": reply bar, composer focused, keyboard kept.
      await openMenu(`${mode} reply`);
      const replied = await tapText('.g-msg-pop button', '^\\s*Yanıtla\\s*$');
      await sleep(700);
      const kb3 = await syncKeyboardToFocus();
      const r = await st();
      log(`${mode} reply (${kb3})`, r);
      await shot(`${mode}-3-reply`);
      check(replied, `${mode} reply: "Yanıtla" tapped`);
      check(r.reply && r.composerFocused, `${mode} reply: reply bar and focused composer`);
      expectClosed(`${mode} reply`, r, null, { keyboard: true });
      check(r.composer && r.composer.bottom <= KB_TOP + 1 && r.composer.bottom >= KB_TOP - 24, `${mode} reply: composer on the keyboard (${r.composer?.bottom} vs ${KB_TOP})`);
      // Clear the reply.
      await page.evaluate(() => document.querySelector('.composer-reply-bar button')?.click());
      await sleep(300);
      await page.evaluate(() => document.activeElement?.blur());
      await kbDown();
    }

    // 4. Keyboard down, long-press, "Yanıtla" opens the keyboard: the copy
    //    follows the bubble and goes away cleanly.
    const before4 = await st();
    await openMenu('no-kb reply');
    await page.evaluate(() => window.__lpStart());
    await tapText('.g-msg-pop button', '^\\s*Yanıtla\\s*$');
    await page.evaluate(([kb, h]) => window.__descallNativeKeyboard(kb, h, 250), [KB, H]);
    await page.setViewportSize({ width: W, height: H - KB });
    await page.evaluate(([kb, h]) => window.__descallNativeKeyboard(kb, h, 250), [KB, H]);
    kbMode = 'resize';
    await sleep(800);
    perf.push({ step: 'no-kb reply close + keyboard', ...(await page.evaluate(() => window.__lpStop())) });
    const s4 = await st();
    log('no-kb reply', s4);
    check(s4.composerFocused && s4.reply, 'reply without keyboard: composer focused, reply bar');
    expectClosed('reply without keyboard', s4, null, { keyboard: true });
    check(before4.hidden === 0, 'reply without keyboard: start state clean');
    await page.evaluate(() => document.querySelector('.composer-reply-bar button')?.click());
    await page.evaluate(() => document.activeElement?.blur());
    await kbDown();

    // 5. Hub: search focused, long-press a server row.
    await tapText('.mobile-nav-btn', '.');
    await sleep(900);
    const tab = await tapText('.g-tab, .g-tabbar button', 'Sunucu');
    await sleep(1400);
    const findSearch = () => page.evaluate(() => { const e = [...document.querySelectorAll('input')].find((x) => { const r = x.getBoundingClientRect(); return r.height > 0 && r.top < 260 && (x.type === 'search' || x.type === 'text') && /Ara|Search/i.test(x.placeholder || x.getAttribute('aria-label') || ''); }); e?.focus(); return Boolean(e && document.activeElement === e); });
    let search = tab && await findSearch();
    if (tab && !search) { await tapText('button[aria-label]', '^(Ara|Search)'); await sleep(500); search = await findSearch(); }
    if (!search) log('hub inputs', await page.evaluate(() => [...document.querySelectorAll('input')].map((x) => [x.type, x.placeholder, Math.round(x.getBoundingClientRect().top)])));
    check(Boolean(search), 'hub: server list search focused');
    if (search) {
      await kbUp('overlay');
      const row = await page.evaluate(() => { const e = [...document.querySelectorAll('.server-list-item')].find((x) => { const r = x.getBoundingClientRect(); return r.height > 0 && r.top > 200 && r.bottom < 480; }); if (!e) return null; const r = e.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; });
      check(Boolean(row), 'hub: a server row above the keyboard');
      if (row) {
        await throttle(4);
        await page.evaluate(() => window.__lpStart());
        await touch(row, 650);
        await sleep(500);
        perf.push({ step: 'hub open', ...(await page.evaluate(() => window.__lpStop())) });
        await throttle(1);
        const h = await st();
        log('hub open', h);
        await shot('hub-1-open');
        check(h.hubOpen && h.hub, 'hub: server menu open');
        if (h.hub) check(h.hub.bottom <= KB_TOP + 1, `hub: menu ends above the keyboard (${h.hub.bottom} <= ${KB_TOP})`);
        const focusedNow = await page.evaluate(() => document.activeElement?.tagName === 'INPUT');
        check(focusedNow, 'hub: search keeps focus while the menu is open');
        // Close with a tap on the dim (top-right corner, away from the menu).
        await tapAt(W - 20, 40);
        await sleep(700);
        const kb5 = await syncKeyboardToFocus();
        const hc = await st();
        log(`hub closed (${kb5})`, hc);
        await shot('hub-2-closed');
        check(!hc.hubOpen, 'hub: menu closed');
        check(hc.inert === 0, `hub: nothing left inert (${hc.inert})`);
        check(kb5 === 'kept', `hub: keyboard stays after closing (${kb5})`);
      }
      await page.evaluate(() => document.activeElement?.blur());
      await kbDown();
    }
  } catch (e) {
    await shot('error').catch(() => {});
    check(false, String(e && e.stack || e));
  }
  console.log('[ios-lp] frames (4x CPU):');
  for (const p of perf) console.log(`    ${p.step.padEnd(30)} frames ${String(p.frames).padStart(3)}  worst ${String(p.worst).padStart(4)}ms  p95 ${String(p.p95).padStart(3)}ms  >34ms ${String(p.over34).padStart(2)}  long tasks ${p.longTasks} (${p.longMs}ms)`);
  if (args.budget) for (const p of perf) check(p.worst <= 120, `${p.step}: worst frame ${p.worst}ms <= 120ms at 4x`);
  fs.writeFileSync(path.join(OUT, 'frames.json'), JSON.stringify(perf, null, 2));
  await ctx.close();
  await browser.close(); srv.close();
  console.log(`[ios-lp] ${fails.length ? 'FAIL' : 'ok'}${fails.length ? `\n    - ${fails.join('\n    - ')}` : ''}`);
  process.exit(fails.length ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
