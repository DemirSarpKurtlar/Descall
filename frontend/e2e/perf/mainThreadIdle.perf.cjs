'use strict';

/**
 * Main-thread budget of the iPhone app with an open DM (not a CI test: a
 * measuring tool, like jank.perf.cjs). iPhone emulation (390x844 @3x, touch,
 * Capacitor iOS stub so the glass-ui shell runs), CPU throttled 4x, mock
 * backend from mockBackend.cjs (1000-message DM, 300 friends, 60 servers).
 *
 * Phases, each with a sampling CPU profile + Performance.getMetrics deltas +
 * long tasks + a census of timer / rAF callbacks by call site:
 *   idle      10 s, no input, no socket traffic
 *   storm     10 s, no input, the server sends what a busy account gets:
 *             presence:delta 4/s, typing:update for the open peer and others,
 *             activity:friend:update 2/s
 *   scroll    touch scroll of the message list up and down
 *   type      40 characters typed into the composer
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:5381 VITE_SOCKET_URL=http://127.0.0.1:5381 npx vite build --sourcemap --outDir dist-e2e-bgwork
 *   node e2e/perf/mainThreadIdle.perf.cjs --dist=dist-e2e-bgwork --out=/tmp/mt [--port=5381] [--cpu=4] [--only=idle,storm]
 * Writes <out>/mainthread.json and prints a summary.
 */

const fs = require('fs');
const path = require('path');
const mock = require('./mockBackend.cjs');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const DIST = path.resolve(args.dist || path.join(__dirname, '../../dist-e2e-bgwork'));
const OUT = path.resolve(args.out || '/tmp/descall-mainthread');
const PORT = Number(args.port || 5381);
const CPU = Number(args.cpu || 4);
const PHASE_MS = Number(args.ms || 10000);
const ONLY = args.only ? String(args.only).split(',') : null;
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log('[mt]', ...a);
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';

function nativeShell() {
  window.CapacitorCustomPlatform = { name: 'ios' };
  window.Capacitor = {
    getPlatform: () => 'ios', isNativePlatform: () => true, PluginHeaders: [],
    nativePromise() { return Promise.reject(new Error('not implemented')); },
    nativeCallback() { return String(Math.random()); },
  };
}

/* Counts timer / rAF / observer callbacks by the call site that scheduled them. */
function census() {
  const C = { on: false, timers: new Map(), raf: new Map(), lt: [], ls: 0, storage: 0, storageKeys: new Map() };
  window.__mt = C;
  const site = () => {
    const s = String(new Error().stack || '').split('\n').slice(3, 6).map((l) => l.trim().replace(/^at /, '').replace(/https?:\/\/[^/]+\//, '').replace(/\?[^:)]*/, '')).join(' < ');
    return s.slice(0, 220);
  };
  const bump = (map, key, ms) => { const v = map.get(key) || { n: 0, ms: 0 }; v.n += 1; v.ms += ms; map.set(key, v); };
  const wrapTimer = (name) => {
    const orig = window[name];
    window[name] = function (fn, delay, ...rest) {
      if (typeof fn !== 'function') return orig.call(this, fn, delay, ...rest);
      const key = `${name}(${delay | 0}) ${site()}`;
      return orig.call(this, function (...a) { const t0 = performance.now(); try { return fn.apply(this, a); } finally { if (C.on) bump(C.timers, key, performance.now() - t0); } }, delay, ...rest);
    };
  };
  wrapTimer('setTimeout'); wrapTimer('setInterval');
  const raf = window.requestAnimationFrame;
  window.requestAnimationFrame = function (fn) {
    const key = site();
    return raf.call(window, (t) => { const t0 = performance.now(); try { fn(t); } finally { if (C.on) bump(C.raf, key, performance.now() - t0); } });
  };
  const setItem = Storage.prototype.setItem;
  Storage.prototype.setItem = function (k, v) { if (C.on) { C.storage += 1; bump(C.storageKeys, String(k).slice(0, 60), String(v).length); } return setItem.call(this, k, v); };
  try { new PerformanceObserver((l) => { if (C.on) l.getEntries().forEach((e) => C.lt.push([Math.round(e.startTime), Math.round(e.duration)])); }).observe({ type: 'longtask' }); } catch { /* */ }
  try { new PerformanceObserver((l) => { if (C.on) l.getEntries().forEach((e) => { C.ls += e.value; }); }).observe({ type: 'layout-shift' }); } catch { /* */ }
  C.begin = () => { C.timers = new Map(); C.raf = new Map(); C.lt = []; C.ls = 0; C.storage = 0; C.storageKeys = new Map(); C.on = true; };
  C.end = () => {
    C.on = false;
    const top = (m) => [...m.entries()].sort((a, b) => b[1].n - a[1].n).slice(0, 14).map(([k, v]) => ({ n: v.n, ms: Math.round(v.ms), at: k }));
    return { timers: top(C.timers), raf: top(C.raf), longTasks: C.lt, cls: +C.ls.toFixed(3), storageWrites: C.storage, storageKeys: top(C.storageKeys) };
  };
}

const maps = new Map();
function original(url, line, col) {
  const file = String(url).split('/').pop().replace(/\?.*$/, '');
  if (!/\.js$/.test(file)) return null;
  if (!maps.has(file)) {
    let c = null;
    try { const { SourceMapConsumer } = require('source-map-js'); c = new SourceMapConsumer(JSON.parse(fs.readFileSync(path.join(DIST, 'assets', `${file}.map`), 'utf8'))); } catch { c = null; }
    maps.set(file, c);
  }
  const c = maps.get(file);
  if (!c) return null;
  const o = c.originalPositionFor({ line: line + 1, column: col });
  return o && o.source ? `${o.name || ''}@${o.source.replace(/^.*?(src|node_modules)\//, '$1/')}:${o.line}` : null;
}

function profileTop(profile, n = 18) {
  const byId = new Map(profile.nodes.map((x) => [x.id, x]));
  const self = new Map();
  const dt = profile.timeDeltas || [];
  (profile.samples || []).forEach((id, i) => { self.set(id, (self.get(id) || 0) + (dt[i] || 0)); });
  const agg = new Map();
  let total = 0;
  for (const [id, us] of self) {
    const cf = byId.get(id).callFrame;
    if (cf.functionName === '(idle)') continue;
    total += us;
    const key = original(cf.url, cf.lineNumber, cf.columnNumber) || `${cf.functionName || '(anon)'} ${String(cf.url).split('/').pop()}:${cf.lineNumber + 1}:${cf.columnNumber + 1}`;
    agg.set(key, (agg.get(key) || 0) + us);
  }
  // Inclusive time per app source frame (src/...): which of OUR functions the time is spent under.
  const parent = new Map();
  for (const x of profile.nodes) for (const ch of x.children || []) parent.set(ch, x.id);
  const incl = new Map();
  const srcKey = new Map();
  const keyOf = (id) => {
    if (srcKey.has(id)) return srcKey.get(id);
    const cf = byId.get(id).callFrame;
    const o = original(cf.url, cf.lineNumber, cf.columnNumber);
    const k = o && /@src\//.test(o) ? o : null;
    srcKey.set(id, k);
    return k;
  };
  for (const [id, us] of self) {
    const cf = byId.get(id).callFrame;
    if (cf.functionName === '(idle)' || cf.functionName === '(program)') continue;
    const seen = new Set();
    for (let cur = id; cur != null; cur = parent.get(cur)) { const k = keyOf(cur); if (k && !seen.has(k)) { seen.add(k); incl.set(k, (incl.get(k) || 0) + us); } }
  }
  const inclusive = [...incl.entries()].sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, us]) => [Math.round(us / 1000), k]);
  return { totalMs: Math.round(total / 1000), inclusive, top: [...agg.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([k, us]) => [Math.round(us / 1000), k]) };
}

async function metrics(cdp) {
  const { metrics: m } = await cdp.send('Performance.getMetrics');
  return Object.fromEntries(m.map((x) => [x.name, x.value]));
}

async function phase(name, page, cdp, run) {
  if (ONLY && !ONLY.includes(name)) return null;
  await cdp.send('Profiler.start');
  const m0 = await metrics(cdp);
  await page.evaluate(() => window.__mt.begin());
  const t0 = Date.now();
  await run();
  const wall = Date.now() - t0;
  const c = await page.evaluate(() => window.__mt.end());
  const m1 = await metrics(cdp);
  const { profile } = await cdp.send('Profiler.stop');
  const d = (k) => Math.round(((m1[k] || 0) - (m0[k] || 0)) * 1000);
  const sec = wall / 1000;
  const res = {
    name, wallMs: wall,
    scriptMsPerSec: +(d('ScriptDuration') / sec).toFixed(1),
    styleMsPerSec: +(d('RecalcStyleDuration') / sec).toFixed(1),
    layoutMsPerSec: +(d('LayoutDuration') / sec).toFixed(1),
    taskMsPerSec: +(d('TaskDuration') / sec).toFixed(1),
    layouts: (m1.LayoutCount || 0) - (m0.LayoutCount || 0),
    styleRecalcs: (m1.RecalcStyleCount || 0) - (m0.RecalcStyleCount || 0),
    longTasks: c.longTasks.length, longTaskMs: c.longTasks.reduce((a, [, x]) => a + x, 0), maxLongTask: Math.max(0, ...c.longTasks.map(([, x]) => x)),
    cls: c.cls, storageWrites: c.storageWrites, storageKeys: c.storageKeys,
    profile: profileTop(profile), timers: c.timers, raf: c.raf,
  };
  log(`${name}: script ${res.scriptMsPerSec} ms/s, style ${res.styleMsPerSec}, layout ${res.layoutMsPerSec}, task ${res.taskMsPerSec} ms/s, layouts ${res.layouts}, recalcs ${res.styleRecalcs}, long tasks ${res.longTasks} (${res.longTaskMs} ms, max ${res.maxLongTask}), storage writes ${res.storageWrites}`);
  return res;
}

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) { console.error(`[mt] no ${DIST}/index.html`); process.exit(2); }
  fs.mkdirSync(OUT, { recursive: true });
  let storm = null;
  const srv = await mock.start({ dist: DIST, port: PORT, onSocket: (socket) => { storm?.add(socket); socket.on('disconnect', () => storm?.delete(socket)); } });
  storm = new Set();
  const base = `http://127.0.0.1:${srv.port}`;
  const browser = await pw.chromium.launch({ headless: true, executablePath: fs.existsSync(CHROME) ? CHROME : undefined, args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, screen: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: IPHONE_UA, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: 'dark' });
  await ctx.route('**/*', (r) => (/^(data|blob):/.test(r.request().url()) || r.request().url().startsWith(base) ? r.continue() : r.abort()));
  await ctx.addInitScript(nativeShell);
  await ctx.addInitScript(census);
  await ctx.addInitScript(([api, me]) => {
    window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
    localStorage.setItem('descall_language', 'tr');
    localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
    localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
    localStorage.setItem('descall_token', 'e2e.fake.token');
    localStorage.setItem('descall_user', JSON.stringify(me));
  }, [base, mock.ME]);
  const page = await ctx.newPage();
  const consoleCount = { n: 0 };
  page.on('console', () => { consoleCount.n += 1; });
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Performance.enable');
  await cdp.send('Profiler.enable');
  await cdp.send('Profiler.setSamplingInterval', { interval: 200 });
  await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 90000 });
  for (let i = 0; i < 400; i++) { if (await page.evaluate(() => document.querySelectorAll('.dm-item').length > 0 && !document.getElementById('boot-splash')).catch(() => false)) break; await sleep(150); }
  for (let attempt = 0; attempt < 6; attempt++) {
    await page.evaluate(() => { const el = [...document.querySelectorAll('.dm-item')].find((e) => e.getBoundingClientRect().width > 0); el?.click(); });
    let ok = false;
    for (let i = 0; i < 40 && !ok; i++) { await sleep(150); ok = await page.evaluate(() => document.querySelectorAll('.message-bubble[data-message-id]').length > 10); }
    if (ok) break;
  }
  const glass = await page.evaluate(() => document.documentElement.className);
  log('html classes:', glass);
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
  await sleep(4000);
  const results = { cpu: CPU, phaseMs: PHASE_MS, htmlClass: glass, phases: [] };
  const push = (r) => { if (r) results.phases.push(r); };

  consoleCount.n = 0;
  push(await phase('idle', page, cdp, () => sleep(PHASE_MS)));
  results.consoleIdle = consoleCount.n;

  const peerId = mock.PEER.id;
  push(await phase('storm', page, cdp, async () => {
    const end = Date.now() + PHASE_MS;
    let i = 0;
    while (Date.now() < end) {
      i += 1;
      const f = mock.FRIENDS[1 + (i % 200)];
      for (const s of storm) {
        s.emit('presence:delta', i % 2 ? { up: [{ ...mock.sender(f), status: i % 4 ? 'online' : 'idle' }] } : { rm: [f.id] });
        if (i % 2 === 0) s.emit('activity:friend:update', { userId: f.id, activity: { appName: 'game', appType: 'game', displayName: `Oyun ${i % 7}`, startedAt: new Date().toISOString() } });
        if (i % 3 === 0) s.emit('typing:update', { context: 'dm', fromUser: mock.sender(mock.PEER), typing: i % 6 === 0 });
        if (i % 5 === 0) s.emit('typing:update', { context: 'dm', fromUser: mock.sender(f), typing: true });
      }
      await sleep(250);
    }
    void peerId;
  }));

  push(await phase('scroll', page, cdp, async () => {
    const box = await page.evaluate(() => { const r = document.querySelector('.messages-container').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; });
    for (let k = 0; k < 3; k++) {
      await cdp.send('Input.synthesizeScrollGesture', { x: box.x, y: box.y, yDistance: 1400, speed: 1800, gestureSourceType: 'touch', repeatCount: 1 });
      await cdp.send('Input.synthesizeScrollGesture', { x: box.x, y: box.y, yDistance: -1400, speed: 1800, gestureSourceType: 'touch', repeatCount: 1 });
    }
  }));

  push(await phase('type', page, cdp, async () => {
    await page.focus('.composer-input');
    await page.keyboard.type('Merhaba, bu akşam oyuna geliyor musun acaba?', { delay: 90 });
    await sleep(500);
    await page.evaluate(() => { const el = document.querySelector('.composer-input'); el?.blur(); });
  }));

  results.consoleTotal = consoleCount.n;
  fs.writeFileSync(path.join(OUT, 'mainthread.json'), JSON.stringify(results, null, 2));
  for (const p of results.phases) {
    console.log(`\n== ${p.name}: profile ${p.profile.totalMs} ms of JS (incl. GC/program)`);
    p.profile.top.slice(0, 12).forEach(([ms, k]) => console.log(`   ${String(ms).padStart(5)} ms  ${k}`));
    console.log('   inclusive (app source):'); p.profile.inclusive.slice(0, 18).forEach(([ms, k]) => console.log(`   ${String(ms).padStart(5)} ms  ${k}`));
    console.log('   timers:'); p.timers.slice(0, 10).forEach((t) => console.log(`   ${String(t.n).padStart(4)}x ${String(t.ms).padStart(4)}ms ${t.at}`));
    console.log('   raf:'); p.raf.slice(0, 8).forEach((t) => console.log(`   ${String(t.n).padStart(4)}x ${String(t.ms).padStart(4)}ms ${t.at}`));
    if (p.storageKeys.length) { console.log('   storage:'); p.storageKeys.slice(0, 8).forEach((t) => console.log(`   ${String(t.n).padStart(4)}x ${t.at}`)); }
  }
  console.log(`\nconsole messages: idle ${results.consoleIdle}, total ${results.consoleTotal}`);
  await browser.close(); srv.close();
}

main().catch((e) => { console.error(e); process.exit(1); });
