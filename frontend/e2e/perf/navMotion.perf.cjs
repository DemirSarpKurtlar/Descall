'use strict';

/**
 * Phone push / pop motion probe (lib/navTransition.js, hooks/useEdgeSwipeBack.js,
 * lib/navGhost.js). Not a CI test: a measuring tool on the same mock backend as
 * transition.perf.cjs (synthetic account, nothing leaves the machine).
 *
 * iPhone 390x844 @3x, Capacitor iOS stub (html.native-app + glass-ui), CPU
 * throttled 4x. For every scenario it samples, once per animation frame and
 * without layout reads (inline styles + class names only):
 *   - the moving layers (chat surface, list underlay, snapshot ghost, settings
 *     section / menu) and their x / opacity,
 *   - when the motion started (first frame the top screen is off its rest x),
 *     when it settled (every layer back at rest) and when the transition
 *     layers were removed (html.edge-swipe-active / nav-ghost-active gone),
 *   - "overlap" = time both screens are painted (layers alive) after the top
 *     screen already covers the old one (x <= 1 px) or is fully gone,
 *   - rAF deltas (frame times) and long tasks over the window.
 * --frames also writes CDP screencast JPEGs per scenario.
 *
 *   node e2e/perf/navMotion.perf.cjs --dist=dist-e2e-nav --out=/tmp/nav [--frames] [--cpu=4] [--reduced]
 *     [--profile=<scenario,...>] (CPU profile) [--trace=<scenario,...>] (devtools timeline trace)
 */

const fs = require('fs');
const path = require('path');
const mock = require('./mockBackend.cjs');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const DIST = path.resolve(args.dist || path.join(__dirname, '../../dist-e2e-nav'));
const OUT = path.resolve(args.out || '/tmp/descall-nav');
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const PORT = Number(args.port || 5381);
const CPU = Number(args.cpu || 4);
const REPS = Number(args.reps || 2);
const ONLY = args.only ? String(args.only).split(',') : null;
const log = (...a) => console.log('[nav]', ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';

const NATIVE_STUB = () => {
  window.webkit = { messageHandlers: { bridge: { postMessage() {} } } };
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'ios', isPluginAvailable: () => false, Plugins: {}, PluginHeaders: [] };
};

// Per-frame sampler. Only inline style / class reads: no forced layout.
const PROBE = () => {
  const P = { on: false };
  window.__nav = P;
  // Live collections: no selector walk of the (large) document per frame.
  const byClass = (c) => document.getElementsByClassName(c);
  const C = { surf: byClass('edge-swipe-surface'), under: byClass('edge-swipe-underlay'), ghost: byClass('nav-ghost'), scrim: byClass('edge-swipe-scrim'), gscrim: byClass('nav-ghost-scrim') };
  // A layer moved by a compositor animation has no inline value: read the
  // animated value then (one style read, only while an animation runs).
  const moved = (el) => el && el.getAnimations && el.getAnimations().length > 0;
  const tx = (el) => {
    if (!el) return null;
    if (moved(el)) { const tr = getComputedStyle(el).translate; if (tr && tr !== 'none') return parseFloat(tr) || 0; }
    const raw = moved(el) ? getComputedStyle(el).transform : el.style.transform || '';
    let m = /translate3d\(\s*(-?[\d.]+)px/.exec(raw);
    if (m) return Number(m[1]);
    m = /matrix\(([^)]+)\)/.exec(raw);
    return m ? Number(m[1].split(',')[4]) : 0;
  };
  const op = (el) => { if (!el) return 1; if (moved(el)) return Number(getComputedStyle(el).opacity); return el.style.opacity !== '' ? Number(el.style.opacity) : 1; };
  const sample = (t) => {
    const de = document.documentElement;
    const surf = C.surf[0];
    const under = C.under[0];
    const ghost = C.ghost[0];
    const scrim = C.scrim[0] || C.gscrim[0];
    let incoming = null;
    if (ghost) {
      const kids = [...ghost.parentNode.children].flatMap((c) => (c.hasAttribute('data-tab-page') ? (c.dataset.active === 'true' ? [...c.children] : []) : [c]));
      incoming = kids.find((c) => c !== ghost && (c.classList.contains('sidebar-secondary') || c.classList.contains('activity-sidebar'))) || null;
    }
    return {
      t,
      swipe: C.surf.length > 0,
      ghostOn: de.classList.contains('nav-ghost-active'),
      sx: tx(surf), so: surf ? op(surf) : null, sv: surf ? surf.style.visibility : null,
      ux: tx(under),
      gx: tx(ghost), go: ghost ? op(ghost) : null, ix: tx(incoming), io: incoming ? op(incoming) : null,
      dim: scrim ? op(scrim) : null,
    };
  };
  const tick = (t) => { if (!P.on) return; P.s.push(sample(t)); requestAnimationFrame(tick); };
  try {
    new PerformanceObserver((list) => { if (P.on) for (const e of list.getEntries()) P.lt.push({ t: e.startTime, d: e.duration }); }).observe({ type: 'longtask', buffered: false });
  } catch { /* ignore */ }
  P.begin = () => { P.s = []; P.lt = []; P.tap = null; P.on = true; requestAnimationFrame(tick); };
  P.end = () => { P.on = false; return { s: P.s, lt: P.lt, tap: P.tap }; };
  for (const ty of ['touchend', 'mouseup', 'click']) document.addEventListener(ty, () => { if (P.on && P.tap == null) P.tap = performance.now(); }, true);
};

async function boxOf(page, sel, text, index = 0) {
  return page.evaluate(([sel, text, index]) => {
    const els = [...document.querySelectorAll(sel)].filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.top >= 0 && r.bottom <= innerHeight && (!text || `${e.getAttribute('aria-label') || ''} ${e.getAttribute('title') || ''} ${e.textContent.trim()}`.includes(text)); });
    const hit = (e) => { const r = e.getBoundingClientRect(); for (const [fx, fy] of [[0.5, 0.5], [0.2, 0.5], [0.8, 0.5]]) { const x = r.left + r.width * fx, y = r.top + r.height * fy; const t = document.elementFromPoint(x, y); if (t && (t === e || e.contains(t))) return { x, y }; } return null; };
    return els.map(hit).filter(Boolean)[index] || null;
  }, [sel, text || null, index]);
}
async function tap(page, cdp, sel, text) {
  const box = await boxOf(page, sel, text);
  if (!box) throw new Error(`tap: no hittable ${sel} ${text || ''}`);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x, y: box.y, id: 1 }] });
  await sleep(30);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}
async function swipe(page, cdp, { from = 4, to = 390 * 0.75, ms = 220, steps = 12, y = 420, release = true } = {}) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: from, y, id: 1 }] });
  for (let i = 1; i <= steps; i++) {
    await sleep(ms / steps);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: from + ((to - from) * i) / steps, y, id: 1 }] });
  }
  if (release) await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}
async function waitFor(page, label, fn, arg, ms = 15000) {
  const t0 = Date.now(); let last;
  while (Date.now() - t0 < ms) { try { last = await page.evaluate(fn, arg); } catch (e) { last = { err: e.message }; } if (last && last.ok) return last; await sleep(100); }
  throw new Error(`${label}: timeout ${JSON.stringify(last)}`);
}

/**
 * Timeline of one run. Times relative to the tap (ms).
 *   start  = first frame a layer moved, rest = layers at their end position,
 *   gone   = transition layers removed, overlapMs = gone - rest (both screens
 *   painted although nothing moves any more), frame stats over [tap, gone].
 */
function analyse(p, kindHint) {
  const s = p.s;
  const t0 = p.tap ?? (s[0] && s[0].t) ?? 0;
  const live = (x) => x.swipe || x.ghostOn;
  const firstLive = s.findIndex(live);
  let lastLive = -1; for (let i = s.length - 1; i >= 0; i--) if (live(s[i])) { lastLive = i; break; }
  const moving = (x) => {
    const vals = [x.sx, x.ux, x.gx, x.ix].filter((v) => v != null);
    return vals.some((v) => Math.abs(v) > 0.5) || (x.so != null && x.so < 0.999 && x.so > 0.001) || (x.io != null && x.io < 0.999);
  };
  // "At rest" = the last frame where a layer was still away from its end value.
  let lastMove = -1; for (let i = s.length - 1; i >= 0; i--) if (live(s[i]) && moving(s[i]) && !(s[i].sv === 'hidden')) { lastMove = i; break; }
  // For pops the end state is "surface fully off" (x = width): treat x >= width-1 as rest.
  const W = 390;
  let settle = -1;
  for (let i = firstLive; i >= 0 && i <= lastLive; i++) {
    const x = s[i];
    const atEnd = (x.sx == null || Math.abs(x.sx) <= 1 || x.sx >= W - 1 || x.sv === 'hidden') && (x.gx == null || Math.abs(x.gx) <= 1 || x.gx >= W - 1) && (x.ix == null || Math.abs(x.ix) <= 1);
    if (atEnd && settle < 0 && i > firstLive + 1) settle = i;
    if (!atEnd) settle = -1;
  }
  const firstMove = s.findIndex((x, i) => i >= firstLive && live(x) && moving(x));
  const end = lastLive >= 0 ? (s[lastLive + 1] || s[lastLive]).t : null;
  const win = s.filter((x) => x.t >= t0 && (end == null || x.t <= end + 17));
  const d = []; for (let i = 1; i < win.length; i++) d.push(win[i].t - win[i - 1].t);
  const rel = (i) => (i >= 0 && s[i] ? Math.round(s[i].t - t0) : null);
  return {
    kind: kindHint,
    layersOn: rel(firstLive),
    moveStart: rel(firstMove),
    settled: rel(settle),
    layersOff: end != null ? Math.round(end - t0) : null,
    tailMs: settle >= 0 && end != null ? Math.round(end - s[settle].t) : null,
    lastMoveMs: rel(lastMove),
    frames: d.length,
    maxFrame: d.length ? +Math.max(...d).toFixed(1) : null,
    over25: d.filter((x) => x > 25).length,
    over50: d.filter((x) => x > 50).length,
    longTasks: p.lt.filter((x) => x.t >= t0 - 5 && (end == null || x.t <= end)).map((x) => Math.round(x.d)),
    xs: s.filter((x) => live(x)).map((x) => [Math.round(x.t - t0), x.sx, x.ux, x.gx, x.ix, x.dim == null ? null : +x.dim.toFixed(2), x.sv || '']),
  };
}

const results = [];
async function measured(page, cdp, name, act, settle = 1400) {
  if (ONLY && !ONLY.some((o) => name.startsWith(o))) { await act(); await sleep(settle); return null; }
  let stopFrames = null;
  if (args.frames && !results.some((r) => r.name === name)) stopFrames = await startFrames(cdp, path.join(OUT, 'frames', name));
  const prof = args.profile && !results.some((r) => r.name === name) && (args.profile === true || String(args.profile).split(',').includes(name));
  if (prof) { await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 250 }); await cdp.send('Profiler.start'); }
  // --trace=<name,...>: a Chrome trace (devtools timeline) of the first run of those scenarios.
  const trace = args.trace && !results.some((r) => r.name === name) && (args.trace === true || String(args.trace).split(',').includes(name));
  let traceEvents = null;
  if (trace) {
    traceEvents = [];
    traceEvents.onData = (e) => traceEvents.push(...e.value);
    cdp.on('Tracing.dataCollected', traceEvents.onData);
    await cdp.send('Tracing.start', { categories: 'devtools.timeline,disabled-by-default-devtools.timeline,disabled-by-default-devtools.timeline.stack,'+(args.invalidations ? 'disabled-by-default-devtools.timeline.invalidationTracking,' : '')+'blink.user_timing,v8.execute,toplevel', transferMode: 'ReportEvents' });
  }
  await page.evaluate(() => window.__nav.begin());
  let err = null;
  const tAct = await page.evaluate(() => performance.now());
  try { await act(); } catch (e) { err = e.message; }
  await sleep(settle);
  const p = await page.evaluate(() => window.__nav.end());
  if (p.tap == null) p.tap = tAct;
  if (stopFrames) await stopFrames();
  if (prof) { const { profile } = await cdp.send('Profiler.stop'); fs.writeFileSync(path.join(OUT, `prof-${name}.cpuprofile`), JSON.stringify(profile)); }
  if (traceEvents) {
    const done = new Promise((res) => cdp.once('Tracing.tracingComplete', res));
    await cdp.send('Tracing.end');
    await done;
    cdp.off('Tracing.dataCollected', traceEvents.onData);
    fs.writeFileSync(path.join(OUT, `trace-${name}.json`), JSON.stringify({ traceEvents }));
  }
  const r = err ? { error: err } : analyse(p, name);
  r.name = name;
  results.push(r);
  log(`${name.padEnd(22)} on=${r.layersOn} move=${r.moveStart} settled=${r.settled} off=${r.layersOff} tail=${r.tailMs} frames=${r.frames} max=${r.maxFrame} >25=${r.over25} >50=${r.over50} LT=[${(r.longTasks || []).join(',')}]${r.error ? ' ERR ' + r.error : ''}`);
  return r;
}

async function startFrames(cdp, dir) {
  fs.mkdirSync(dir, { recursive: true });
  let n = 0;
  const onFrame = (ev) => {
    fs.writeFileSync(path.join(dir, `f${String(n++).padStart(4, '0')}-${Math.round(ev.metadata.timestamp * 1000)}.jpg`), Buffer.from(ev.data, 'base64'));
    cdp.send('Page.screencastFrameAck', { sessionId: ev.sessionId }).catch(() => {});
  };
  cdp.on('Page.screencastFrame', onFrame);
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 55, everyNthFrame: 1, maxWidth: 390, maxHeight: 844 });
  return async () => { await cdp.send('Page.stopScreencast').catch(() => {}); cdp.off('Page.screencastFrame', onFrame); };
}

const backSel = '[data-mobile-back="1"]';
const atList = () => ({ ok: !document.querySelector('.app-root.in-conversation') && !document.querySelector('.edge-swipe-surface') });
const inChat = () => ({ ok: Boolean(document.querySelector('.app-root.in-conversation')) && !document.querySelector('.edge-swipe-surface') });

async function run(browser, base) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: IPHONE_UA, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: 'dark', reducedMotion: args.reduced ? 'reduce' : 'no-preference' });
  await ctx.route('**/*', (r) => (/^(data|blob):/.test(r.request().url()) || r.request().url().startsWith(base) ? r.continue() : r.abort()));
  await ctx.addInitScript(NATIVE_STUB);
  await ctx.addInitScript(([api, me]) => {
    window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
    localStorage.setItem('descall_language', 'tr');
    localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
    localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
    localStorage.setItem('descall_token', 'e2e.fake.token');
    localStorage.setItem('descall_user', JSON.stringify(me));
  }, [base, mock.ME]);
  await ctx.addInitScript(PROBE);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  const cdp = await ctx.newCDPSession(page);
  await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
  try {
    await waitFor(page, 'chat list', () => ({ ok: document.querySelectorAll('.dm-item').length > 10 && !document.getElementById('boot-splash'), n: document.querySelectorAll('.dm-item').length, splash: Boolean(document.getElementById('boot-splash')), cls: document.documentElement.className, text: document.body.innerText.slice(0, 200) }), null, 150000);
  } catch (e) {
    await page.screenshot({ path: path.join(OUT, 'boot-fail.png') }).catch(() => {});
    log('page errors', errors);
    throw e;
  }
  await sleep(2500);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
  log('html:', await page.evaluate(() => document.documentElement.className));

  for (let rep = 0; rep < REPS; rep++) {
    await measured(page, cdp, 'chatOpen', () => tap(page, cdp, '.dm-item', 'Ayşe'), 1800);
    await waitFor(page, 'in chat', inChat, null);
    await measured(page, cdp, 'chatBack', () => tap(page, cdp, backSel), 1400);
    await waitFor(page, 'list', atList, null);
  }
  // Quick double tap: open, back while the push still runs, open again.
  await measured(page, cdp, 'chatOpenBackDuringPush', async () => { await tap(page, cdp, '.dm-item', 'Ayşe');
    // ‹ as soon as it is on screen (the push is still running then).
    // A tap on a button that is sliding can miss it (it moves between touch
    // start and end), so click it the way the Android back key does.
    let clicked = false;
    for (let i = 0; i < 60 && !clicked; i++) { clicked = await page.evaluate((sel) => { const b = document.querySelector(sel); if (!b || !document.querySelector('.edge-swipe-surface')) return false; b.click(); return true; }, backSel); if (!clicked) await sleep(16); }
    log('back during push clicked', clicked); }, 2000);
  await waitFor(page, 'list', atList, null).catch(() => {});
  log('after back-during-push', JSON.stringify(await page.evaluate(() => ({ inConv: Boolean(document.querySelector('.app-root.in-conversation')), surface: Boolean(document.querySelector('.edge-swipe-surface')), items: document.querySelectorAll('.dm-item').length, slot: document.querySelector('.app-main-slot')?.getAttribute('style') || '' }))));
  await page.screenshot({ path: path.join(OUT, 'after-backpush.png') }).catch(() => {});
  await measured(page, cdp, 'chatOpenTwice', async () => {
    const box = await boxOf(page, '.dm-item', 'Ayşe');
    for (let i = 0; i < 2; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x, y: box.y, id: 1 }] });
      await sleep(30);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await sleep(70);
    }
  }, 2000);
  await page.keyboard.press('Escape'); await sleep(800);
  if (await page.evaluate(() => !document.querySelector('.app-root.in-conversation'))) { await tap(page, cdp, '.dm-item', 'Ayşe'); await sleep(1800); }
  await waitFor(page, 'in chat', inChat, null).catch(() => {});
  // Edge swipe: cancel (short drag, release) then commit.
  await measured(page, cdp, 'swipeCancel', () => swipe(page, cdp, { to: 60, ms: 200, steps: 8 }), 1400);
  await measured(page, cdp, 'swipeCommit', () => swipe(page, cdp, { to: 300, ms: 200, steps: 10 }), 1600);
  await waitFor(page, 'list', atList, null).catch(() => {});

  // Servers: list → server → back.
  await tap(page, cdp, '.g-tab', 'Sunucular').catch(() => {}); await sleep(1200);
  for (let rep = 0; rep < REPS; rep++) {
    await measured(page, cdp, 'serverOpen', () => tap(page, cdp, '.server-list-item, .g-server-rail-btn, .g-srv-row, [data-server-id]', 'Sunucu 3'), 1600);
    await measured(page, cdp, 'serverBack', () => tap(page, cdp, '.server-back-btn'), 1600);
  }
  await measured(page, cdp, 'serverOpenBackDuringPush', async () => { await tap(page, cdp, '.server-list-item, .g-server-rail-btn, .g-srv-row, [data-server-id]', 'Sunucu 3'); await sleep(150); await tap(page, cdp, '.server-back-btn').catch(() => {}); }, 1800);

  // Settings: menu → section → back. Close whatever the server taps left open
  // (a tap on the sliding header can open the server sheet) first.
  for (let i = 0; i < 2; i++) { await page.keyboard.press('Escape').catch(() => {}); await sleep(400); }
  await tap(page, cdp, '.server-back-btn').catch(() => {}); await sleep(800);
  await tap(page, cdp, '.g-tab', 'Sohbetler').catch(() => {}); await sleep(1000);
  await tap(page, cdp, '.g-me-btn').catch(() => {}); await sleep(700);
  await tap(page, cdp, '.status-picker-item', 'Kullanıcı Ayarları').catch(() => {}); await sleep(1500);
  for (let rep = 0; rep < REPS; rep++) {
    await measured(page, cdp, 'settingsSub', () => tap(page, cdp, '.us-nav-item', 'Görünüm'), 1500);
    await measured(page, cdp, 'settingsSubBack', () => tap(page, cdp, '.s3-back'), 1500);
  }
  await page.screenshot({ path: path.join(OUT, 'end.png') }).catch(() => {});
  await ctx.close();
  return errors;
}

(async () => {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) { console.error(`[nav] no ${DIST}/index.html`); process.exit(1); }
  fs.mkdirSync(OUT, { recursive: true });
  const srv = await mock.start({ dist: DIST, port: PORT });
  const base = `http://127.0.0.1:${srv.port}`;
  const browser = await pw.chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--lang=tr-TR', '--font-render-hinting=none'] });
  let errors = [];
  try { errors = await run(browser, base); } catch (e) { log('FAIL', e.stack); } finally { await browser.close().catch(() => {}); srv.close(); }
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ dist: DIST, cpu: CPU, at: new Date().toISOString(), errors, results }, null, 1));
  log('wrote', path.join(OUT, 'results.json'), 'pageErrors', errors.length);
  process.exit(0);
})();
