'use strict';

/**
 * React render counter for the phone chat (iPhone glass, the app path).
 * Not a CI test: a measuring tool that prints, per interaction, which
 * components rendered and how often, plus long tasks and frame times, so two
 * builds can be compared. Reuses the jank benchmark's mock backend
 * (e2e/perf/mockBackend.cjs: 1000-message DM with "Ayşe", 300 friends).
 *
 * Render detection goes through a stand-in React DevTools hook installed
 * before the app loads: every commit walks the fiber tree and counts a
 * function / class / forwardRef / memo component as rendered when its
 * PerformedWork flag is set and its profiler start time is newer than the
 * previous commit (the build must alias react-dom to react-dom/profiling;
 * without it only the flag is used and bailed-out subtrees can be counted
 * twice). Names need keepNames (esbuild) or an unminified build.
 *
 *   # vite config that extends vite.config.js with
 *   #   resolve.alias react-dom -> react-dom/profiling, esbuild.keepNames = true
 *   VITE_API_BASE_URL=http://127.0.0.1:5381 VITE_SOCKET_URL=http://127.0.0.1:5381 \
 *     npx vite build --config <profile config> --outDir /tmp/dist-rr
 *   node e2e/perf/renderCount.perf.cjs --dist=/tmp/dist-rr [--port=5381] [--cpu=4] [--out=/tmp/rr.json]
 *
 * --cpu throttles only the timing pass; render counts are taken unthrottled
 * (the walk itself costs time). --only=keystroke,receive,... runs a subset.
 */

const fs = require('fs');
const path = require('path');
const mock = require('./mockBackend.cjs');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const DIST = path.resolve(args.dist || path.join(__dirname, '../../dist-perf'));
const PORT = Number(args.port || 5381);
const CPU = Number(args.cpu || 4);
const ONLY = args.only ? String(args.only).split(',') : null;
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const log = (...a) => console.log('[rr]', ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const W = 390, H = 844, KB = 336;

function installNativeShell() {
  window.CapacitorCustomPlatform = { name: 'ios' };
  window.Capacitor = {
    getPlatform: () => 'ios', isNativePlatform: () => true, PluginHeaders: [],
    nativePromise() { return Promise.reject(new Error('not implemented')); },
    nativeCallback() { return String(Math.random()); },
  };
}

/* Stand-in DevTools hook + long task / frame recorder. */
function installProbe() {
  const R = { on: false, counts: {}, commits: 0, ms: {}, lt: [], frames: [], last: 0 };
  window.__rr = R;
  const nameOf = (t) => {
    if (!t) return null;
    if (typeof t === 'string') return null;
    return t.displayName || t.name || (t.render && (t.render.displayName || t.render.name)) || 'Anon';
  };
  const COUNTED = new Set([0, 1, 11, 15]);
  const walk = (root, since) => {
    const stack = [root.current];
    const rendered = new Set();
    while (stack.length) {
      const f = stack.pop();
      if (COUNTED.has(f.tag) && (f.flags & 1)) {
        const fresh = typeof f.actualStartTime !== 'number' || f.actualStartTime >= since;
        if (fresh) {
          rendered.add(f);
          // Memo components: which props changed (why the memo did not hold).
          const m = f.tag === 15 ? f : (f.return && f.return.tag === 14 ? f.return : null);
          if (m && m.alternate && m.memoizedProps !== m.alternate.memoizedProps) {
            const a = m.alternate.memoizedProps || {}; const b = m.memoizedProps || {};
            const keys = Object.keys(b).filter((k) => a[k] !== b[k]);
            const n0 = nameOf(f.type) || 'Anon';
            const w = (R.why[n0] = R.why[n0] || {});
            keys.forEach((k) => { w[k] = (w[k] || 0) + 1; });
          }
          const n = nameOf(f.type) || 'Anon';
          R.counts[n] = (R.counts[n] || 0) + 1;
          if (typeof f.selfBaseDuration === 'number') R.ms[n] = (R.ms[n] || 0) + f.selfBaseDuration;
        }
      }
      if (f.sibling) stack.push(f.sibling);
      if (f.child) stack.push(f.child);
    }
    // Topmost rendered components of this commit (the state owners that changed).
    const tops = [];
    rendered.forEach((f) => {
      let p = f.return; let under = false;
      while (p) { if (rendered.has(p) || (p.alternate && rendered.has(p.alternate))) { under = true; break; } p = p.return; }
      if (!under) {
        const chain = []; let q = f.return; while (q && chain.length < 3) { const n = COUNTED.has(q.tag) ? nameOf(q.type) : null; if (n) chain.push(n); q = q.return; }
        tops.push(`${nameOf(f.type)}<${chain.join('<')}`);
      }
    });
    R.tops.push(`${rendered.size}: ${tops.slice(0, 6).join(' | ')}`);
    // Renders outside the composer's subtree (the keystroke budget).
    rendered.forEach((f) => {
      let p = f; let inside = false;
      while (p) { if (COUNTED.has(p.tag) && nameOf(p.type) === 'MessageComposer') { inside = true; break; } p = p.return; }
      if (!inside) R.outsideComposer += 1;
    });
  };
  let id = 0;
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true, renderers: new Map(), isDisabled: false,
    inject(r) { id += 1; this.renderers.set(id, r); return id; },
    onScheduleFiberRoot() {}, onCommitFiberUnmount() {}, onPostCommitFiberRoot() {}, checkDCE() {}, setStrictMode() {},
    onCommitFiberRoot(_id, root) {
      const now = performance.now();
      if (R.on && R.count) { R.commits += 1; walk(root, R.last); }
      R.last = now;
    },
  };
  R.begin = (count) => { R.outsideComposer = 0; R.loaf = []; R.why = {}; R.tops = []; R.counts = {}; R.ms = {}; R.commits = 0; R.lt = []; R.frames = []; R.count = count; R.t0 = performance.now(); R.on = true; const tick = (t) => { if (!R.on) return; R.frames.push(t); requestAnimationFrame(tick); }; requestAnimationFrame(tick); };
  R.end = () => { R.on = false; return { outsideComposer: R.outsideComposer, loaf: R.loaf.slice(), why: R.why, tops: R.tops.slice(), counts: R.counts, ms: R.ms, commits: R.commits, lt: R.lt.slice(), frames: R.frames.slice() }; };
  try { new PerformanceObserver((l) => { if (R.on) l.getEntries().forEach((e) => R.lt.push(Math.round(e.duration))); }).observe({ type: 'longtask' }); } catch { /* ignore */ }
  // Long animation frames: how much of each was script vs style / layout.
  R.loaf = [];
  try { new PerformanceObserver((l) => { if (R.on) l.getEntries().forEach((e) => { const script = (e.scripts || []).reduce((a, x) => a + x.duration, 0); const style = e.styleAndLayoutStart ? e.startTime + e.duration - e.styleAndLayoutStart : 0; R.loaf.push({ d: Math.round(e.duration), script: Math.round(script), style: Math.round(style), top: (e.scripts || []).slice().sort((a, b) => b.duration - a.duration).slice(0, 2).map((x) => `${x.invoker || x.invokerType} ${Math.round(x.duration)}`) }); }); }).observe({ type: 'long-animation-frame' }); } catch { /* ignore */ }
}

function framesSummary(f) {
  const d = []; for (let i = 1; i < f.length; i++) d.push(f[i] - f[i - 1]);
  const s = d.slice().sort((a, b) => a - b);
  return { frames: f.length, p95: +(s[Math.floor((s.length - 1) * 0.95)] || 0).toFixed(1), max: +(s[s.length - 1] || 0).toFixed(1), over33: d.filter((x) => x > 33.4).length };
}

const SCENARIOS = {
  // Ten characters typed into the composer, 150 ms apart.
  async keystroke(page) {
    await page.focus('.composer-input');
    await sleep(400);
    return async () => { await page.keyboard.type('merhabalar', { delay: 150 }); await sleep(500); };
  },
  // Backspace the text again (draft save / typing stop paths).
  async clear(page) {
    return async () => { for (let i = 0; i < 10; i++) { await page.keyboard.press('Backspace'); await sleep(120); } await sleep(500); };
  },
  // The peer sends 3 messages into the open chat.
  async receive(page, io) {
    return async () => {
      for (let i = 0; i < 3; i++) {
        const m = { id: `rr-in-${Date.now()}-${i}`, from: mock.sender(mock.PEER), to: { id: mock.ME.id }, convWith: mock.PEER.id, text: `Gelen mesaj ${i}`, mediaUrl: null, mediaType: null, timestamp: new Date().toISOString(), deliveredAt: null, readAt: null, editHistory: [], reactions: [] };
        io.emit('dm:message', m);
        await sleep(700);
      }
      const seen = await page.evaluate(() => [...document.querySelectorAll('.message-bubble')].filter((b) => /Gelen mesaj/.test(b.textContent)).length);
      if (!seen) log('receive: incoming messages did not reach the list');
    };
  },
  // The peer starts / stops typing 3 times (typing:update like the server).
  async peerTyping(page, io) {
    return async () => {
      for (let i = 0; i < 3; i++) {
        io.emit('typing:update', { context: 'dm', fromUser: { id: mock.PEER.id, username: mock.PEER.username, displayName: mock.PEER.displayName }, typing: true });
        await sleep(500);
        io.emit('typing:update', { context: 'dm', fromUser: { id: mock.PEER.id, username: mock.PEER.username, displayName: mock.PEER.displayName }, typing: false });
        await sleep(500);
      }
    };
  },
  // One unrelated friend's presence changes three times (presence:delta, the
  // everyday case: someone else in the list goes idle / online).
  async presence(page, io) {
    return async () => {
      const f = mock.FRIENDS[7];
      for (const status of ['idle', 'online', 'idle']) {
        io.emit('presence:delta', { up: [{ ...mock.sender(f), status }] });
        await sleep(700);
      }
    };
  },
  // A whole roster snapshot (users:update) with the same statuses: nothing changed.
  async rosterSame(page, io) {
    const users = [mock.sender(mock.ME), ...mock.FRIENDS.map(mock.sender)].map((u, i) => ({ ...u, status: i % 3 ? 'online' : 'idle' }));
    io.emit('users:update', users); // baseline (not measured)
    await sleep(900);
    return async () => {
      for (let i = 0; i < 2; i++) { io.emit('users:update', users.map((u) => ({ ...u }))); await sleep(700); }
    };
  },
  // Native keyboard up / down twice (Swift bridge + layout viewport shrink).
  async keyboard(page) {
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await sleep(300);
    return async () => {
      for (let i = 0; i < 2; i++) {
        await page.focus('.composer-input');
        await page.evaluate(([kb, h]) => window.__descallNativeKeyboard && window.__descallNativeKeyboard(kb, h, 250), [KB, H]);
        await sleep(60);
        await page.setViewportSize({ width: W, height: H - KB });
        await sleep(700);
        await page.evaluate(() => document.activeElement && document.activeElement.blur());
        await page.evaluate((h) => window.__descallNativeKeyboard && window.__descallNativeKeyboard(0, h, 250), H);
        await page.setViewportSize({ width: W, height: H });
        await sleep(800);
      }
    };
  },
  // Message list scroll up and back down.
  async scroll(page, io, cdp) {
    return async () => {
      for (let i = 0; i < 2; i++) {
        await cdp.send('Input.synthesizeScrollGesture', { x: 200, y: 420, yDistance: 2500, speed: 2400, gestureSourceType: 'touch' });
        await cdp.send('Input.synthesizeScrollGesture', { x: 200, y: 420, yDistance: -2500, speed: 2400, gestureSourceType: 'touch' });
      }
      await sleep(400);
    };
  },
};

/*
 * --assert: render budgets for the phone chat (exit 1 when one is broken).
 *  - typing: each keystroke re-renders only the composer (nothing outside its
 *    subtree but at most a stray timer commit), at most 40 composer fibers;
 *  - a roster snapshot that changes nothing renders nothing;
 *  - a received message / presence change / peer typing never renders the
 *    composer's closed GIF picker or the closed group / "Yeni oluştur" sheets.
 */
const CLOSED = ['GiphyPicker', 'GroupAddMemberSheet', 'GroupRenameSheet', 'GroupInviteModal', 'NewCreateModal'];
function checkBudgets(out) {
  const fail = [];
  const k = out.keystroke;
  if (k) {
    const composer = k.all.MessageComposer || 0;
    if (k.outsideComposer > 3) fail.push(`keystroke: ${k.outsideComposer} renders outside MessageComposer`);
    if (composer < 10) fail.push(`keystroke: MessageComposer rendered ${composer} times for 10 keys (harness broken?)`);
    if (k.renders > composer * 40 + 3) fail.push(`keystroke: ${k.renders} renders for ${composer} composer renders`);
  }
  if (out.rosterSame && out.rosterSame.renders > 3) fail.push(`rosterSame: ${out.rosterSame.renders} renders for an unchanged roster`);
  for (const name of ['receive', 'presence', 'peerTyping', 'rosterSame', 'keystroke']) {
    const r = out[name];
    if (!r) continue;
    for (const [n, c] of Object.entries(r.all)) if (CLOSED.some((x) => n === x || n === `WhileClosed(${x})`)) fail.push(`${name}: closed ${n} rendered ${c}x`);
  }
  fail.forEach((f) => log('FAIL', f));
  if (!fail.length) log('budgets OK');
  return fail;
}

async function openChat(page, attempt = 0) {
  await page.goto(page.__base + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
  const t0 = Date.now();
  while (Date.now() - t0 < 60000) { if (await page.evaluate(() => document.querySelectorAll('.dm-item').length > 10 && !document.getElementById('boot-splash'))) break; await sleep(200); }
  await sleep(1500);
  const t1 = Date.now();
  while (Date.now() - t1 < 30000) {
    if (await page.evaluate(() => document.querySelectorAll('.message-bubble').length > 20 && document.querySelector('.composer-input'))) break;
    await page.evaluate(() => { if (document.querySelector('.composer-input')) return; const e = [...document.querySelectorAll('.dm-item')].find((x) => x.textContent.includes('Ayşe')); e && e.click(); });
    await sleep(1000);
  }
  await sleep(2000);
}

async function pass(browser, base, { count, cpu }) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, screen: { width: W, height: H }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: UA, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: 'dark' });
  await ctx.route('**/*', (r) => (/^(data|blob):/.test(r.request().url()) || r.request().url().startsWith(base) ? r.continue() : r.abort()));
  await ctx.addInitScript(installNativeShell);
  await ctx.addInitScript(installProbe);
  await ctx.addInitScript(([api, me]) => {
    window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
    localStorage.setItem('descall_language', 'tr');
    localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
    localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
    localStorage.setItem('descall_token', 'e2e.fake.token');
    localStorage.setItem('descall_user', JSON.stringify(me));
  }, [base, mock.ME]);
  const page = await ctx.newPage();
  page.__base = base;
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  const cdp = await ctx.newCDPSession(page);
  await openChat(page);
  log('sockets connected:', page.__io.engine.clientsCount, await page.evaluate(() => performance.getEntriesByType('resource').map((e) => e.name).filter((n) => /socket|5381|node\/assign/.test(n)).slice(0, 5).join(' ')));
  if (cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
  const out = {};
  for (const name of Object.keys(SCENARIOS)) {
    if (ONLY && !ONLY.includes(name)) continue;
    const run = await SCENARIOS[name](page, page.__io, cdp);
    await page.evaluate((c) => window.__rr.begin(c), count);
    await run();
    const r = await page.evaluate(() => window.__rr.end());
    const top = Object.entries(r.counts).sort((a, b) => b[1] - a[1]);
    const total = top.reduce((a, [, n]) => a + n, 0);
    out[name] = { all: r.counts, outsideComposer: r.outsideComposer, loaf: r.loaf, why: r.why, tops: r.tops, commits: r.commits, renders: total, top: top.slice(0, 25), ms: Object.fromEntries(Object.entries(r.ms).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => [k, +v.toFixed(1)])), longTasks: r.lt.length, longTaskMs: r.lt.reduce((a, x) => a + x, 0), lt: r.lt, frames: framesSummary(r.frames) };
    if (count) { log(`${name.padEnd(11)} commits=${r.commits} renders=${total} top=${top.slice(0, 12).map(([k, n]) => `${k}:${n}`).join(' ')}`); if (args.tops) r.tops.forEach((t) => log('   ', t)); if (args.why) Object.entries(r.why).forEach(([k, v]) => log('    why', k, JSON.stringify(v))); }
    else {
      const lf = r.loaf;
      log(`${name.padEnd(11)} cpu x${cpu} longTasks=${out[name].longTasks}/${out[name].longTaskMs}ms frames p95=${out[name].frames.p95} max=${out[name].frames.max} >33ms=${out[name].frames.over33} LoAF=${lf.length} script=${lf.reduce((a, x) => a + x.script, 0)}ms style+layout=${lf.reduce((a, x) => a + x.style, 0)}ms`);
    }
  }
  out.errors = errors;
  if (count && args.assert) out.failures = checkBudgets(out);
  await ctx.close();
  return out;
}

(async () => {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) { console.error(`[rr] no ${DIST}/index.html`); process.exit(1); }
  const srv = await mock.start({ dist: DIST, port: PORT });
  const base = `http://127.0.0.1:${srv.port}`;
  const browser = await pw.chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--lang=tr-TR', '--enable-features=LongAnimationFrameTiming'] });
  // Scenario functions reach the socket server through the page object.
  const origNewContext = browser.newContext.bind(browser);
  browser.newContext = async (o) => { const c = await origNewContext(o); const np = c.newPage.bind(c); c.newPage = async () => { const p = await np(); p.__io = srv.io; return p; }; return c; };
  const result = { dist: DIST, at: new Date().toISOString() };
  try {
    if (!args.timingOnly) result.counts = await pass(browser, base, { count: true, cpu: 1 });
    if (!args.countOnly) result.timing = await pass(browser, base, { count: false, cpu: CPU });
  } finally { await browser.close().catch(() => {}); srv.close(); }
  if (args.out) fs.writeFileSync(String(args.out), JSON.stringify(result, null, 1));
  process.exit(result.counts && result.counts.failures && result.counts.failures.length ? 1 : 0);
})();
