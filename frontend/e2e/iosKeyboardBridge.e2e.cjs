'use strict';

/**
 * iPhone app keyboard, one source (Dec 2026, owner screenshots: with the keys
 * up the glass capsule floated mid screen, once the whole page was shifted
 * down; after the keys closed the app stayed at the keyboard-open height over
 * a dark block).
 *
 * The bridge (DescallBridgeViewController + DescallKeyboardLogic.swift) is the
 * only thing that moves the page for the keyboard on iPhone. The page tells it
 * the mode through webkit.messageHandlers.descallKeyboard before the keys come
 * up: "overlay" for the chat capsule (frame unchanged, overlap reported),
 * "resize" for every other field (frame ends on the keys, overlap reported
 * against the full height). This harness plays the bridge: a fake message
 * handler records the mode, window.__descallNativeKeyboard(px, fullHeight, ms, true)
 * is the report (true = iPhone, WebKit's keyboard handling taken over), and a "resize" changes the page viewport like the frame.
 *
 * Checks (iPhone 16 Pro Max, 430 x 932, keys 347 pt, top 585):
 *   open: capsule bottom = keyboard top - 8 (+-2), header not moved, scrollY 0
 *   closed: capsule back at rest, shell full height, scrollY 0
 *   open while the list is scrolled up, interactive close (overlap shrinking
 *   step by step with the field still focused), open -> long press a message
 *   -> close, a layout left keyboard-short after close (the page asks the
 *   bridge to lay it out again), a field at the bottom of a long scrolling page
 *   in resize mode (revealed above the keys), a missed hide (focus gone, keys
 *   still reported: the page asks the bridge to drop them with editing: false)
 *   and an iPad report (not detached: no relayout request, no closed-keyboard drop).
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir dist-e2e
 *   node e2e/iosKeyboardBridge.e2e.cjs --dist=dist-e2e [--port=5361] [--out=/tmp/ios-kb-bridge] [--cpu=4]
 * Exit 1 when any check fails.
 */

const fs = require('fs');
const path = require('path');
const mock = require('./perf/mockBackend.cjs');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const DIST = path.resolve(args.dist || path.join(__dirname, '../dist-e2e'));
const OUT = path.resolve(args.out || process.env.DESCALL_E2E_SHOTS || '/tmp/descall-ios-kb-bridge');
const PORT = Number(args.port || 5361);
const CPU = Number(args.cpu || 1);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const W = 430;
const H = 932;
const KB = 347;
const KB_TOP = H - KB;
const GAP = 8; // glass chat.css: bottom: calc(var(--kb-gap) + 8px)

function installNativeShell() {
  window.CapacitorCustomPlatform = { name: 'ios' };
  window.Capacitor = {
    getPlatform: () => 'ios',
    isNativePlatform: () => true,
    PluginHeaders: [],
    nativePromise() { return Promise.reject(new Error('not implemented')); },
    nativeCallback() { return String(Math.random()); },
  };
  window.__kbMsgs = [];
  window.webkit = { messageHandlers: { descallKeyboard: { postMessage(m) { window.__kbMsgs.push(JSON.parse(JSON.stringify(m))); } } } };
  // Frame timing + long tasks for the report.
  window.__kbPerf = { long: 0, longMs: 0 };
  try {
    new PerformanceObserver((l) => { for (const e of l.getEntries()) { window.__kbPerf.long += 1; window.__kbPerf.longMs += e.duration; } }).observe({ type: 'longtask', buffered: true });
  } catch { /* ignore */ }
}

function measure() {
  const vis = (e) => { if (!e) return null; const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 ? r : null; };
  const comp = vis(document.querySelector('.composer-container'));
  const header = [...document.querySelectorAll('.chat-header, .g-chat-header, .chat-panel-header, header')].map(vis).filter(Boolean).filter((r) => r.top < 200).sort((a, b) => a.top - b.top)[0] || null;
  const app = vis(document.querySelector('.app-root'));
  const sc = document.querySelector('.messages-container');
  return {
    composerBottom: comp ? Math.round(comp.bottom) : null,
    headerTop: header ? Math.round(header.top) : null,
    app: app ? Math.round(app.bottom) : null,
    appTop: app ? Math.round(app.top) : null,
    scrollY: Math.round(window.scrollY || document.documentElement.scrollTop || document.body.scrollTop || 0),
    vvTop: Math.round(window.visualViewport?.offsetTop || 0),
    kbOpen: document.documentElement.classList.contains('kb-open'),
    kbGap: getComputedStyle(document.documentElement).getPropertyValue('--kb-gap').trim(),
    listScrollTop: sc ? Math.round(sc.scrollTop) : null,
    focused: document.activeElement?.className || document.activeElement?.tagName || '',
  };
}

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) { console.error(`[ios-kb-bridge] no ${DIST}/index.html`); process.exit(2); }
  fs.mkdirSync(OUT, { recursive: true });
  const srv = await mock.start({ dist: DIST, port: PORT });
  const base = `http://127.0.0.1:${srv.port}`;
  const browser = await pw.chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || undefined, args: ['--no-sandbox'] });
  const fails = [];
  const check = (ok, msg) => { console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${msg}`); if (!ok) fails.push(msg); };
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, screen: { width: W, height: H }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: UA, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: 'dark' });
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
  if (CPU > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
  const shot = (f) => page.screenshot({ path: path.join(OUT, `${f}.png`) });
  const log = (k, m) => console.log(`[ios-kb-bridge] ${k}`, JSON.stringify(m));
  const lastMode = () => page.evaluate(() => { const m = window.__kbMsgs.filter((x) => x.mode).pop(); return m ? m.mode : 'resize'; });

  // The bridge: report the overlap with the full height; "resize" = the frame.
  let frameH = H;
  const setFrame = async (h) => { if (h !== frameH) { frameH = h; await page.setViewportSize({ width: W, height: h }); } };
  const show = async (kb = KB, ms = 250) => {
    const mode = await lastMode();
    await page.evaluate(([kb, h, ms]) => window.__descallNativeKeyboard(kb, h, ms, true), [kb, H, ms]);
    if (mode === 'resize' && kb >= 120) await setFrame(H - kb); else await setFrame(H);
    return mode;
  };
  const hide = async ({ leaveShort = false } = {}) => {
    await page.evaluate((h) => window.__descallNativeKeyboard(0, h, 250, true), H);
    if (!leaveShort) await setFrame(H);
  };
  const tapComposer = async () => {
    const r = await page.evaluate(() => { const b = document.querySelector('.composer-input').getBoundingClientRect(); return { x: b.left + 30, y: b.top + b.height / 2 }; });
    await page.touchscreen.tap(r.x, r.y);
    await page.focus('.composer-input');
  };
  const expectOpen = (label, m, kbTop = KB_TOP) => {
    check(m.kbOpen, `${label}: html.kb-open`);
    check(m.composerBottom != null && Math.abs(m.composerBottom - (kbTop - GAP)) <= 2, `${label}: capsule sits on the keyboard (bottom ${m.composerBottom}, keyboard top ${kbTop})`);
    check(m.scrollY === 0 && m.vvTop === 0, `${label}: page not scrolled / panned (scrollY ${m.scrollY}, vv ${m.vvTop})`);
    check(m.appTop === 0, `${label}: shell not shifted (top ${m.appTop})`);
  };
  let rest = null;
  const expectClosed = (label, m) => {
    check(!m.kbOpen, `${label}: kb-open cleared`);
    check(rest && Math.abs(m.composerBottom - rest.composerBottom) <= 2, `${label}: capsule back at rest (${m.composerBottom} vs ${rest && rest.composerBottom})`);
    check(m.app === H, `${label}: shell full height, no dark block (${m.app} vs ${H})`);
    check(m.scrollY === 0 && m.vvTop === 0, `${label}: scrollY 0 (${m.scrollY}, vv ${m.vvTop})`);
    check(rest && m.headerTop === rest.headerTop, `${label}: header where it was (${m.headerTop} vs ${rest && rest.headerTop})`);
  };
  // Sample the capsule every frame while something moves.
  const sampleWhile = async (fn, ms = 700) => {
    await page.evaluate(() => {
      window.__kbSamples = [];
      const t0 = performance.now();
      let last = t0;
      const tick = (t) => {
        const c = document.querySelector('.composer-container')?.getBoundingClientRect();
        window.__kbSamples.push({ t: Math.round(t - t0), dt: Math.round(t - last), bottom: c ? Math.round(c.bottom) : null, inner: innerHeight, scrollY: window.scrollY });
        last = t;
        if (t - t0 < 1500) requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
    await fn();
    await sleep(ms);
    return page.evaluate(() => window.__kbSamples);
  };

  try {
    // A loaded machine can boot into an empty list (the DM fetch gave up): reload.
    for (let boot = 0; boot < 4; boot++) {
      await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
      let ready = false;
      for (let i = 0; i < 160 && !ready; i++) { ready = await page.evaluate(() => document.querySelectorAll('.dm-item, .dnav-rows .dnav-row').length > 0 && !document.getElementById('boot-splash')).catch(() => false); if (!ready) await sleep(150); }
      if (ready) break;
    }
    for (let attempt = 0; attempt < 6; attempt++) {
      await page.evaluate(() => { const el = [...document.querySelectorAll('.dm-item, .dnav-rows .dnav-row')].find((e) => e.getBoundingClientRect().width > 0); el?.click(); });
      let ok = false;
      for (let i = 0; i < 40 && !ok; i++) { await sleep(150); ok = await page.evaluate(() => { const r = document.querySelector('.composer-input')?.getBoundingClientRect(); return document.querySelectorAll('.message-bubble[data-message-id]').length > 10 && r && r.width > 0 && r.bottom <= innerHeight; }); }
      if (ok) break;
    }
    await sleep(1200);
    rest = await page.evaluate(measure);
    log('rest', rest);
    await shot('0-rest');
    check(rest.composerBottom > H - 140, `at rest the capsule is at the bottom (${rest.composerBottom})`);

    // A. Open from the composer: the page asks for "overlay" before the keys.
    await page.evaluate(() => { window.__kbMsgs.length = 0; });
    await tapComposer();
    const modeA = await lastMode();
    check(modeA === 'overlay', `tapping the chat capsule asks the bridge for overlay (got ${modeA})`);
    const samplesA = await sampleWhile(() => show());
    const a = await page.evaluate(measure);
    log('open', a);
    await shot('1-open');
    expectOpen('open', a);
    const minA = Math.min(...samplesA.map((s) => s.bottom).filter((v) => v != null));
    check(minA >= KB_TOP - GAP - 2, `open: the capsule never went above the keyboard top while sliding (highest bottom ${minA})`);
    check(samplesA.every((s) => !s.scrollY), 'open: no frame with a scrolled page');

    // B. Close (tap elsewhere: blur, then the keys go).
    const samplesB = await sampleWhile(async () => { await page.evaluate(() => document.activeElement?.blur()); await hide(); });
    const b = await page.evaluate(measure);
    log('closed', b);
    await shot('2-closed');
    expectClosed('closed', b);
    check(samplesB.every((s) => !s.scrollY), 'close: no frame with a scrolled page');

    // C. Open while the list is scrolled up.
    await page.evaluate(() => { const sc = document.querySelector('.messages-container'); if (sc) sc.scrollTop = Math.max(0, sc.scrollHeight / 3); });
    await sleep(300);
    await tapComposer();
    await show();
    await sleep(700);
    const c = await page.evaluate(measure);
    log('open scrolled', c);
    await shot('3-open-scrolled');
    expectOpen('open while scrolled up', c);
    await page.evaluate(() => document.activeElement?.blur());
    await hide();
    await sleep(800);
    expectClosed('closed after scrolled', await page.evaluate(measure));

    // D. Interactive close: the overlap shrinks while the field keeps focus.
    await tapComposer();
    await show();
    await sleep(700);
    for (const kb of [260, 160, 60]) {
      await show(kb, 0);
      await sleep(250);
      const m = await page.evaluate(measure);
      log(`interactive ${kb}`, m);
      expectOpen(`interactive close at ${kb}`, m, H - kb);
    }
    await hide();
    await sleep(800);
    const d = await page.evaluate(measure);
    log('interactive closed', d);
    await shot('4-interactive-closed');
    expectClosed('interactive close (field still focused)', d);

    // E. Open -> long press a message -> close the menu -> keys gone.
    await tapComposer();
    await show();
    await sleep(700);
    const box = await page.evaluate((kbTop) => {
      const bs = [...document.querySelectorAll('.message-bubble[data-message-id]')].filter((x) => { const r = x.getBoundingClientRect(); const mid = r.top + r.height / 2; return r.height > 0 && mid > 140 && mid < kbTop - 90; });
      const el = bs[bs.length - 1];
      if (!el) return { debug: [...document.querySelectorAll('.message-bubble[data-message-id]')].slice(-6).map((x) => { const r = x.getBoundingClientRect(); return [Math.round(r.top), Math.round(r.bottom)]; }) };
      const r = el.getBoundingClientRect();
      return { x: r.left + 20, y: r.top + r.height / 2 };
    }, KB_TOP);
    check(Boolean(box && !box.debug), `a message is on screen above the capsule to long-press ${box && box.debug ? JSON.stringify(box.debug) : ''}`);
    if (!box || box.debug) throw new Error('no message to long-press');
    await page.evaluate(() => { window.__kbMsgs.length = 0; });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [box] });
    await sleep(650);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await sleep(700);
    const modeE = await page.evaluate(() => window.__kbMsgs.filter((x) => x.mode).map((x) => x.mode));
    check(!modeE.includes('resize'), `long press on a message does not switch the keyboard mode (${JSON.stringify(modeE)})`);
    const e1 = await page.evaluate(measure);
    log('long press', e1);
    await shot('5-long-press');
    check(e1.scrollY === 0 && e1.appTop === 0, `long press with the keys up: page not moved (scrollY ${e1.scrollY}, top ${e1.appTop})`);
    // The bridge: the composer lost focus -> the keys go.
    const stillFocused = await page.evaluate(() => document.activeElement?.classList.contains('composer-input'));
    if (!stillFocused) await hide();
    await page.keyboard.press('Escape');
    await sleep(700);
    if (stillFocused) { await page.evaluate(() => document.activeElement?.blur()); await hide(); }
    await sleep(800);
    const e2 = await page.evaluate(measure);
    log('long press closed', e2);
    await shot('6-long-press-closed');
    expectClosed('after long press and close', e2);

    // F. WebKit leaves the layout keyboard-short after the keys go: the page asks
    // the bridge to lay it out again ({relayout: true}).
    await page.evaluate(() => { window.__kbMsgs.length = 0; });
    await tapComposer();
    await show();
    await sleep(600);
    await page.evaluate(() => document.activeElement?.blur());
    await page.evaluate((h) => window.__descallNativeKeyboard(0, h, 250, true), H);
    await setFrame(H - KB);
    let asked = false;
    for (let i = 0; i < 20 && !asked; i++) { await sleep(100); asked = await page.evaluate(() => window.__kbMsgs.some((m) => m.relayout)); }
    check(asked, 'keyboard-short layout after close: the page asks the bridge to lay it out again');
    await setFrame(H);
    await sleep(800);
    expectClosed('after relayout', await page.evaluate(measure));

    // G. Resize mode: a field at the bottom of a long scrolling page (a settings
    // section, a sheet). WebKit no longer scrolls it into view (the bridge removed
    // its keyboard observers): the page must bring it above the keys itself.
    await page.evaluate((h) => {
      const sc = document.createElement('div');
      sc.id = 'kb-reveal-fixture';
      sc.style.cssText = 'position:fixed;inset:0;overflow-y:auto;z-index:2147483000;background:#15161c';
      const spacer = document.createElement('div');
      spacer.style.height = `${h * 2}px`;
      const field = document.createElement('input');
      field.type = 'text';
      field.id = 'kb-reveal-field';
      field.style.cssText = 'display:block;width:80%;height:44px;margin:0 auto 40px;font-size:16px';
      sc.append(spacer, field);
      document.body.append(sc);
      sc.scrollTop = sc.scrollHeight; // field 40 px above the bottom edge at rest
    }, H);
    await sleep(200);
    const fieldAtRest = await page.evaluate(() => Math.round(document.getElementById('kb-reveal-field').getBoundingClientRect().bottom));
    check(fieldAtRest > KB_TOP + 100, `fixture: the field starts where the keys will be (bottom ${fieldAtRest})`);
    await page.evaluate(() => { window.__kbMsgs.length = 0; });
    const fr = await page.evaluate(() => { const b = document.getElementById('kb-reveal-field').getBoundingClientRect(); return { x: b.left + 20, y: b.top + b.height / 2 }; });
    await page.touchscreen.tap(fr.x, fr.y);
    await page.focus('#kb-reveal-field');
    const modeG = await lastMode();
    check(modeG === 'resize', `a settings field asks the bridge for resize (got ${modeG})`);
    await show();
    let g = null;
    for (let i = 0; i < 20; i++) {
      await sleep(100);
      g = await page.evaluate(() => { const b = document.getElementById('kb-reveal-field').getBoundingClientRect(); return { top: Math.round(b.top), bottom: Math.round(b.bottom), inner: innerHeight, focused: document.activeElement?.id || '' }; });
      if (g.bottom <= g.inner) break;
    }
    log('resize reveal', g);
    await shot('7-resize-reveal');
    check(g.inner === KB_TOP, `resize: the page fits the frame above the keys (innerHeight ${g.inner})`);
    check(g.focused === 'kb-reveal-field', 'resize: the field keeps focus');
    check(g.top >= 0 && g.bottom <= KB_TOP, `resize: the field at the bottom of a long page is visible above the keys (${g.top}..${g.bottom}, keys at ${KB_TOP})`);

    // H. Missed hide: focus left the field, the bridge never sent the hide (the
    // short frame would stay pinned). The page asks it to drop the stale keys.
    await page.evaluate(() => { window.__kbMsgs.length = 0; document.activeElement?.blur(); });
    let dropAsk = null;
    for (let i = 0; i < 30 && !dropAsk; i++) { await sleep(100); dropAsk = await page.evaluate(() => window.__kbMsgs.find((m) => m.relayout) || null); }
    check(Boolean(dropAsk) && dropAsk.editing === false, `missed hide: the page asks the bridge to relayout with editing false (${JSON.stringify(dropAsk)})`);
    await hide();
    await page.evaluate(() => document.getElementById('kb-reveal-fixture')?.remove());
    await sleep(800);
    expectClosed('after missed hide', await page.evaluate(measure));

    // I. iPad (not detached): WebKit keeps its own keyboard handling, so the page
    // runs none of the bridge paths: a short layout after the keys is WebKit's to
    // fix (no relayout request) and a closed report never drops the shell.
    await page.evaluate(() => { window.__kbMsgs.length = 0; });
    await tapComposer();
    await page.evaluate(([kb, h]) => window.__descallNativeKeyboard(kb, h, 250, false), [KB, H]);
    await sleep(500);
    await page.evaluate(() => document.activeElement?.blur());
    await page.evaluate((h) => window.__descallNativeKeyboard(0, h, 250, false), H);
    await setFrame(H - KB);
    await sleep(1600);
    const ipadAsk = await page.evaluate(() => window.__kbMsgs.filter((m) => m.relayout).length);
    check(ipadAsk === 0, `not detached (iPad): no relayout request (${ipadAsk})`);
    await setFrame(H);
    await page.evaluate((h) => window.__descallNativeKeyboard(0, h, 0, true), H);
    await sleep(800);
    expectClosed('after iPad report', await page.evaluate(measure));

    const perf = await page.evaluate(() => window.__kbPerf);
    const allSamples = [...samplesA, ...samplesB];
    const dts = allSamples.map((s) => s.dt).filter((v) => v > 0).sort((x, y) => x - y);
    log('perf', { longTasks: perf.long, longTaskMs: Math.round(perf.longMs), frameP50: dts[Math.floor(dts.length / 2)], frameP95: dts[Math.floor(dts.length * 0.95)], frameMax: dts[dts.length - 1] });
  } catch (e) {
    check(false, String(e && e.stack || e));
  }
  await ctx.close();
  await browser.close(); srv.close();
  console.log(`[ios-kb-bridge] ${fails.length ? 'FAIL' : 'ok'}${fails.length ? `\n    - ${fails.join('\n    - ')}` : ''}`);
  process.exit(fails.length ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
