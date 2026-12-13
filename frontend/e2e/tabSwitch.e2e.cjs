'use strict';

/**
 * iPhone app (iOS 26, native Liquid Glass UITabBar): bottom tab switches.
 *
 * Owner report (4.4.11): switching tabs stutters and two screens show on top
 * of each other for a moment. This harness drives the built dist/ with
 * perf/mockBackend.cjs and a mocked Capacitor iOS shell whose
 * `DescallGlassTabBar` plugin answers like the Swift one (async, a frame
 * late) and keeps the `select` listener, so a "native tap" is exactly what
 * the app gets on a phone: plugin event `select { id }`.
 *
 * iPhone 15 viewport (390x844 @3x, touch), CPU throttled 4x through CDP.
 * Per switch it records, from the tap:
 *   paintMs     first frame where the new tab's page is on screen at full opacity
 *   settleMs    last frame where the page (or a list inside it) was still moving
 *   overlap     frames where two tab pages are painted at once
 *   faded       frames where the page on screen is half transparent (the list
 *               blinks through the ambient)
 *   longMs      long tasks (sum / max) and frames > 34 ms in the first 600 ms
 *   added       DOM nodes inserted (a remount of a whole list shows up here)
 *   cpu         main-thread work for the switch from CDP Performance.getMetrics
 *               (script, style, layout, all tasks; ms, throttled), less noisy
 *               than wall-clock frame times on a busy machine
 *   bar         when the native bar got `update({ selected })` with the new tab,
 *               and whether a stale `selected` reached it after the tap
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir dist-e2e
 *   node e2e/tabSwitch.e2e.cjs --dist=dist-e2e [--port=5361] [--cpu=4] [--rounds=2] [--json=/tmp/tabs.json] [--report-only]
 * Exit 1 when a check fails (unless --report-only).
 */

const fs = require('fs');
const path = require('path');
const mock = require('./perf/mockBackend.cjs');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const DIST = path.resolve(args.dist || path.join(__dirname, '../dist-e2e'));
const PORT = Number(args.port || 5361);
const CPU = Number(args.cpu || 4);
const ROUNDS = Number(args.rounds || 2);
const REPORT_ONLY = Boolean(args['report-only']);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const ORDER = ['friends', 'servers', 'activity', 'chat', 'calls', 'groups', 'chat', 'servers', 'friends', 'activity', 'calls', 'chat'];

/* Runs in the page before any app script: Capacitor iOS + the tab bar plugin. */
function installNativeShell() {
  const bar = { shown: false, selected: null, updates: [] };
  const listeners = {};
  window.__nativeBar = bar;
  window.__nativeListeners = listeners;
  window.CapacitorCustomPlatform = { name: 'ios' };
  window.Capacitor = {
    getPlatform: () => 'ios',
    isNativePlatform: () => true,
    PluginHeaders: [{ name: 'DescallGlassTabBar', methods: ['isAvailable', 'show', 'hide', 'update', 'removeListener'].map((name) => ({ name, rtype: 'promise' })).concat([{ name: 'addListener', rtype: 'callback' }]) }],
    nativePromise(plugin, method, opts) {
      if (plugin !== 'DescallGlassTabBar') return Promise.reject(new Error('not implemented'));
      const at = performance.now();
      if (method === 'update' && opts && Object.prototype.hasOwnProperty.call(opts, 'selected')) bar.updates.push({ at, selected: opts.selected });
      // Swift answers on the next main-queue turn.
      return new Promise((resolve) => setTimeout(() => {
        if (method === 'isAvailable') return resolve({ available: true });
        if (method === 'show') { bar.shown = true; bar.selected = opts?.selected ?? null; bar.updates.push({ at, selected: opts?.selected ?? null, show: true }); return resolve({ shown: true, height: 83 }); }
        if (method === 'hide') { bar.shown = false; return resolve({}); }
        if (method === 'update' && opts && Object.prototype.hasOwnProperty.call(opts, 'selected')) bar.selected = opts.selected;
        return resolve({});
      }, 16));
    },
    nativeCallback(plugin, method, opts, cb) {
      if (plugin === 'DescallGlassTabBar' && method === 'addListener' && opts?.eventName) listeners[opts.eventName] = cb;
      return String(Math.random());
    },
  };
}

/* Measures one switch to `id`. Fires the native `select` event like the Swift plugin. */
/* CPU-only mode (--light): no per-frame sampler, so the CDP metrics are the app's own work. */
async function lightSwitch(page, id) {
  return page.evaluate((id) => new Promise((resolve) => {
    const t0 = performance.now();
    window.__nativeListeners.select({ id });
    // Next frame after the commit = the new tab is on screen.
    const wait = () => {
      if (document.querySelector('.app-root')?.getAttribute('data-view') === id) requestAnimationFrame(() => resolve({ id, viewMs: Math.round(performance.now() - t0) }));
      else requestAnimationFrame(wait);
    };
    requestAnimationFrame(wait);
  }), id).then(async (r) => { await sleep(900); return { ...r, paintMs: r.viewMs, settleMs: 0, overlap: 0, faded: 0, longSum: 0, longMax: 0, jank: 0, maxFrame: 0, added: 0, barMs: 0, staleBar: 0 }; });
}

async function measureSwitch(page, id) {
  if (args.light) return lightSwitch(page, id);
  return page.evaluate((id) => new Promise((resolve) => {
    const H = innerHeight; const W = innerWidth;
    const shell = document.querySelector('.app-sidebar-shell');
    const opacityChain = (el) => {
      let o = 1;
      for (let e = el; e && e !== document.documentElement; e = e.parentElement) {
        const cs = getComputedStyle(e);
        if (cs.display === 'none' || cs.visibility === 'hidden' || cs.contentVisibility === 'hidden') return 0;
        o *= Number(cs.opacity);
      }
      return o;
    };
    const onScreen = (el) => {
      if (!el || !el.isConnected) return null;
      const r = el.getBoundingClientRect();
      if (r.width < 2 || r.height < 2 || r.right <= 0 || r.left >= W || r.bottom <= 0 || r.top >= H) return null;
      return r;
    };
    // Every root page that can be on screen: list pages in the shell (one per
    // tab when kept), the server list, and the Activity main view.
    const pages = () => {
      const out = [];
      for (const el of document.querySelectorAll('.app-sidebar-shell > .sidebar-secondary, .app-sidebar-shell > .activity-sidebar, .app-sidebar-shell > [data-tab-page] > .sidebar-secondary, .app-sidebar-shell > [data-tab-page] > .activity-sidebar')) out.push(el);
      const main = document.querySelector('.app-root[data-view="activity"] .app-main-view, .app-main-view .activity-feed, .app-main-view .activity-page');
      if (main) out.push(main);
      return out;
    };
    const shellOn = () => {
      if (!shell) return false;
      const r = shell.getBoundingClientRect();
      return r.right > 4 && r.left < W - 4 && opacityChain(shell) > 0.01;
    };
    const painted = () => {
      const list = [];
      const showShell = shellOn();
      for (const p of pages()) {
        const r = onScreen(p);
        if (!r) continue;
        if (shell && shell.contains(p) && !showShell) continue;
        // Covered by the shell (the activity main view while the list page is up).
        if (shell && !shell.contains(p) && showShell) {
          const sr = shell.getBoundingClientRect();
          if (sr.left <= r.left + 2 && sr.right >= r.right - 2 && opacityChain(shell) > 0.99) continue;
        }
        const o = opacityChain(p);
        if (o <= 0.01) continue;
        const inner = p.querySelector('.sidebar-content');
        const tf = inner ? getComputedStyle(inner).transform : 'none';
        list.push({ cls: p.className.split(' ').slice(0, 2).join('.'), tab: p.closest('[data-tab-page]')?.getAttribute('data-tab-page') || '', o: Math.round(o * 100) / 100, moving: tf !== 'none' && tf !== 'matrix(1, 0, 0, 1, 0, 0)' });
      }
      return list;
    };
    const frames = [];
    const longTasks = [];
    let added = 0;
    const mo = new MutationObserver((recs) => { for (const r of recs) for (const n of r.addedNodes) if (n.nodeType === 1) added += 1 + n.getElementsByTagName('*').length; });
    mo.observe(document.getElementById('root'), { childList: true, subtree: true });
    let po = null;
    try { po = new PerformanceObserver((l) => { for (const e of l.getEntries()) longTasks.push({ start: e.startTime, dur: e.duration }); }); po.observe({ type: 'longtask', buffered: false }); } catch { /* no longtask */ }
    const bar = window.__nativeBar;
    const updatesBefore = bar.updates.length;
    const t0 = performance.now();
    const cb = window.__nativeListeners.select;
    if (!cb) { resolve({ error: 'no select listener' }); return; }
    cb({ id });
    const tick = (now) => {
      frames.push({ t: now - t0, view: document.querySelector('.app-root')?.getAttribute('data-view') || '', pages: painted() });
      if (now - t0 < 900) requestAnimationFrame(tick);
      else {
        mo.disconnect(); po?.disconnect();
        const upd = bar.updates.slice(updatesBefore).map((u) => ({ t: Math.round(u.at - t0), selected: u.selected }));
        const firstGood = upd.find((u) => u.selected === id);
        const stale = upd.filter((u) => u.selected !== id && u.t >= 0 && (!firstGood || u.t >= firstGood.t));
        const atView = frames.findIndex((f) => f.view === id);
        const paint = frames.find((f) => f.view === id && f.pages.length >= 1 && f.pages.every((p) => p.o >= 0.99));
        let settle = 0;
        for (const f of frames) if (f.view === id && (f.pages.some((p) => p.o < 0.99 || p.moving))) settle = f.t;
        const overlap = frames.filter((f) => f.pages.length > 1).length;
        const faded = frames.filter((f) => f.view === id && f.pages.some((p) => p.o > 0.01 && p.o < 0.95)).length;
        const gaps = [];
        for (let i = 1; i < frames.length; i++) if (frames[i].t < 600) gaps.push(frames[i].t - frames[i - 1].t);
        const lt = longTasks.filter((l) => l.start >= t0 - 1 && l.start - t0 < 900);
        resolve({
          id,
          viewMs: atView >= 0 ? Math.round(frames[atView].t) : -1,
          paintMs: paint ? Math.round(paint.t) : -1,
          settleMs: Math.round(settle),
          overlap,
          faded,
          longSum: Math.round(lt.reduce((s, l) => s + l.dur, 0)),
          longMax: Math.round(lt.reduce((s, l) => Math.max(s, l.dur), 0)),
          jank: gaps.filter((g) => g > 34).length,
          maxFrame: Math.round(Math.max(0, ...gaps)),
          added,
          barMs: firstGood ? firstGood.t : -1,
          staleBar: stale.length,
          sample: frames.filter((f, i) => i < 3 || f.pages.length > 1).slice(0, 6).map((f) => ({ t: Math.round(f.t), v: f.view, p: f.pages })),
        });
      }
    };
    requestAnimationFrame(tick);
  }), id);
}

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) { console.error(`[tab-switch] no ${DIST}/index.html`); process.exit(2); }
  const srv = await mock.start({ dist: DIST, port: PORT });
  const base = `http://127.0.0.1:${srv.port}`;
  const browser = await pw.chromium.launch({ executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', headless: true, args: ['--no-sandbox', '--enable-blink-features=LayoutInstabilityAPI'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: IPHONE_UA, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: 'dark' });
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
  const errors = [];
  page.on('pageerror', (e) => { const m = String(e.message || e); if (!/plugin is not implemented on ios/.test(m)) errors.push(m); });
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 59, bottom: 34, left: 0, right: 0 } }).catch(() => {});
  await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
  for (let i = 0; i < 300; i++) { if (await page.evaluate(() => document.querySelectorAll('.dm-item, .conv-row').length > 0 && !document.getElementById('boot-splash') && Boolean(window.__nativeListeners?.select)).catch(() => false)) break; await sleep(150); }
  await sleep(2500);
  const glass = await page.evaluate(() => ({ glass: document.documentElement.classList.contains('glass-ui'), native: document.documentElement.classList.contains('native-tabbar') }));
  console.log('[tab-switch] shell', JSON.stringify(glass));
  await cdp.send('Performance.enable');
  const metrics = async () => Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]));
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
  // First visit of every tab (cold), then rounds of warm switches.
  const results = [];
  const order = [...ORDER];
  for (let r = 1; r < ROUNDS; r++) order.push(...ORDER);
  let prev = 'chat';
  for (const id of order) {
    if (id === prev) continue;
    const m0 = await metrics();
    const m = await measureSwitch(page, id);
    const m1 = await metrics();
    const d = (k) => Math.round((m1[k] - m0[k]) * 1000);
    m.cpu = { script: d('ScriptDuration'), style: d('RecalcStyleDuration'), layout: d('LayoutDuration'), task: d('TaskDuration') };
    m.from = prev;
    results.push(m);
    console.log('[tab-switch]', JSON.stringify({ from: m.from, to: id, viewMs: m.viewMs, paintMs: m.paintMs, settleMs: m.settleMs, overlap: m.overlap, faded: m.faded, longSum: m.longSum, longMax: m.longMax, jank: m.jank, maxFrame: m.maxFrame, added: m.added, barMs: m.barMs, staleBar: m.staleBar, cpu: m.cpu }));
    if (m.overlap) console.log('[tab-switch]   overlap sample', JSON.stringify(m.sample));
    prev = id;
    await sleep(700);
  }
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
  const warm = results.slice(Math.min(results.length, 6));
  const med = (xs) => { const s = xs.filter((x) => x >= 0).sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : -1; };
  const summary = {
    cpu: CPU,
    switches: results.length,
    paintMedian: med(results.map((r) => r.paintMs)),
    paintMedianWarm: med(warm.map((r) => r.paintMs)),
    paintMax: Math.max(...results.map((r) => r.paintMs)),
    settleMedian: med(results.map((r) => r.settleMs)),
    overlapFrames: results.reduce((s, r) => s + r.overlap, 0),
    fadedFrames: results.reduce((s, r) => s + r.faded, 0),
    longTaskSum: results.reduce((s, r) => s + r.longSum, 0),
    longTaskMax: Math.max(...results.map((r) => r.longMax)),
    jankFrames: results.reduce((s, r) => s + r.jank, 0),
    addedMedianWarm: med(warm.map((r) => r.added)),
    cpuTaskMedian: med(results.map((r) => r.cpu.task)),
    cpuTaskMedianWarm: med(warm.map((r) => r.cpu.task)),
    cpuScriptMedianWarm: med(warm.map((r) => r.cpu.script)),
    cpuStyleLayoutMedianWarm: med(warm.map((r) => r.cpu.style + r.cpu.layout)),
    barMedian: med(results.map((r) => r.barMs)),
    staleBar: results.reduce((s, r) => s + r.staleBar, 0),
    errors: errors.slice(0, 5),
  };
  console.log('[tab-switch] summary', JSON.stringify(summary));
  if (args.json) fs.writeFileSync(String(args.json), JSON.stringify({ summary, results }, null, 2));
  await browser.close();
  await srv.close?.();

  const fails = [];
  const check = (ok, msg) => { if (!ok) fails.push(msg); };
  check(glass.glass && glass.native, `iPhone glass shell with the native tab bar (${JSON.stringify(glass)})`);
  check(results.every((r) => r.paintMs >= 0), 'every switch painted its tab');
  check(summary.overlapFrames === 0, `no frame shows two tab pages at once (${summary.overlapFrames})`);
  check(summary.fadedFrames <= results.length * 12, `no long half-transparent fade (${summary.fadedFrames} frames)`);
  check(summary.paintMedianWarm >= 0 && summary.paintMedianWarm <= 200, `warm switch paints within 200 ms at ${CPU}x CPU (median ${summary.paintMedianWarm})`);
  check(summary.staleBar === 0, `the native bar never gets a stale selection after a tap (${summary.staleBar})`);
  check(summary.errors.length === 0, `no page errors (${summary.errors.join(' | ')})`);
  for (const f of fails) console.log('[tab-switch] FAIL', f);
  if (!fails.length) console.log('[tab-switch] all checks passed');
  process.exit(fails.length && !REPORT_ONLY ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
