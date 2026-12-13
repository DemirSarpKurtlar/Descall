'use strict';

/**
 * iPhone glass (html.glass-ui) compositor / paint cost. Not a CI test: a
 * measuring tool that prints and writes JSON so two builds can be compared
 * under the same conditions (Chromium iPhone emulation, DPR 3, CPU x4).
 *
 * Runs the native iOS shell path (Capacitor iOS stub, like
 * e2e/iosKeyboardLayout.e2e.cjs) against the synthetic account of
 * mockBackend.cjs with an animated cosmetic chat bubble equipped on both
 * sides (default "s2-phoenix", the owner's feather skin), and records:
 *   - rest: 3 s in the open DM with no input: paint / raster / style time and
 *     paint count from a trace (an infinite loop on screen keeps painting);
 *   - msg-scroll: touch scroll of the message list up and down;
 *   - list-scroll: touch scroll of the chat list;
 *   - layers: compositor layer count (CDP LayerTree), on-screen elements with
 *     backdrop-filter / filter / will-change, running infinite animations.
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir dist-perf
 *   node e2e/perf/glassCompositor.perf.cjs --dist=dist-perf [--out=/tmp/glass-perf.json] [--bubble=s2-phoenix|none] [--cpu=4] [--theme=dark]
 */

const fs = require('fs');
const path = require('path');
const mock = require('./mockBackend.cjs');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const DIST = path.resolve(args.dist || path.join(__dirname, '../../dist-perf'));
const OUT = args.out ? path.resolve(args.out) : null;
const PORT = Number(args.port || 5361);
const CPU = Number(args.cpu || 4);
const BUBBLE = args.bubble === 'none' ? null : String(args.bubble || 's2-phoenix');
const THEME = args.theme ? String(args.theme) : null;
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log('[glass-perf]', ...a);
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';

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

const PROBE = () => {
  const J = { on: false, frames: [] };
  window.__gp = J;
  const tick = (t) => { if (!J.on) return; J.frames.push(t); requestAnimationFrame(tick); };
  J.begin = () => { J.frames = []; J.on = true; requestAnimationFrame(tick); };
  J.end = () => { J.on = false; return J.frames.slice(); };
};

function frameStats(f) {
  const d = [];
  for (let i = 1; i < f.length; i++) d.push(f[i] - f[i - 1]);
  const s = d.slice().sort((a, b) => a - b);
  const span = f.length > 1 ? f[f.length - 1] - f[0] : 0;
  return {
    fps: span ? +(1000 * (f.length - 1) / span).toFixed(1) : 0,
    p95: +(s[Math.floor((s.length - 1) * 0.95)] || 0).toFixed(1),
    max: +(s[s.length - 1] || 0).toFixed(1),
    dropped: d.filter((x) => x > 25).length,
  };
}

/* Trace summary: ms spent per phase on the renderer main + compositor + raster threads. */
const PHASES = {
  paint: ['Paint', 'PaintImage'],
  raster: ['RasterTask', 'RasterizerTaskImpl::RunOnWorkerThread'],
  style: ['UpdateLayoutTree', 'RecalculateStyles'],
  layout: ['Layout'],
  layerize: ['Layerize', 'UpdateLayer', 'PrePaint', 'CompositeLayers', 'Commit'],
  animation: ['Animation', 'AnimationFrame::Render'],
};
function summarizeTrace(events) {
  const out = { paints: 0 };
  for (const k of Object.keys(PHASES)) out[k] = 0;
  for (const e of events) {
    if (e.ph !== 'X' || typeof e.dur !== 'number') continue;
    for (const [k, names] of Object.entries(PHASES)) {
      if (names.includes(e.name)) { out[k] += e.dur / 1000; if (k === 'paint' && e.name === 'Paint') out.paints += 1; }
    }
  }
  for (const k of Object.keys(PHASES)) out[k] = Math.round(out[k]);
  return out;
}
async function traced(cdp, fn) {
  const events = [];
  const onData = (d) => events.push(...d.value);
  cdp.on('Tracing.dataCollected', onData);
  const done = new Promise((r) => cdp.once('Tracing.tracingComplete', r));
  await cdp.send('Tracing.start', { categories: 'devtools.timeline,disabled-by-default-devtools.timeline,cc,blink', transferMode: 'ReportEvents' });
  await fn();
  await cdp.send('Tracing.end');
  await done;
  cdp.off('Tracing.dataCollected', onData);
  return summarizeTrace(events);
}

/* What is expensive on screen right now (CSS px viewport). */
function inventory() {
  const W = innerWidth, H = innerHeight;
  const onScreen = (r) => r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < H && r.right > 0 && r.left < W;
  const out = { backdrop: 0, backdropPseudo: 0, nestedBackdrop: 0, filter: 0, willChange: 0, maskImage: 0, bigShadow: 0, bubbleBackdrop: 0, infiniteRunning: 0, infiniteOnBubbles: 0, bubbles: 0, cosmeticBubbles: 0, list: [] };
  const hasBd = (cs) => { const v = cs.backdropFilter || cs.webkitBackdropFilter; return v && v !== 'none'; };
  const els = document.querySelectorAll('body *');
  const bdEls = [];
  for (const el of els) {
    const r = el.getBoundingClientRect();
    if (!onScreen(r)) continue;
    const cs = getComputedStyle(el);
    if (cs.visibility === 'hidden' || cs.display === 'none') continue;
    if (hasBd(cs)) { out.backdrop++; bdEls.push(el); if (out.list.length < 40) out.list.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ').slice(0, 3).join('.')} ${cs.backdropFilter || cs.webkitBackdropFilter}`); if (el.closest('.message-bubble')) out.bubbleBackdrop++; }
    for (const p of ['::before', '::after']) { const ps = getComputedStyle(el, p); if (ps.content && ps.content !== 'none' && hasBd(ps)) out.backdropPseudo++; }
    if (cs.filter && cs.filter !== 'none') out.filter++;
    if (cs.willChange && cs.willChange !== 'auto') out.willChange++;
    if ((cs.maskImage && cs.maskImage !== 'none') || (cs.webkitMaskImage && cs.webkitMaskImage !== 'none')) out.maskImage++;
    if (/\d{2,}px\s+-?\d+px/.test(cs.boxShadow || '') && r.width * r.height > 40000) out.bigShadow++;
    if (el.classList.contains('message-bubble')) { out.bubbles++; if (el.classList.contains('cosmetic-chat-bubble')) out.cosmeticBubbles++; }
  }
  for (const el of bdEls) { let p = el.parentElement; while (p) { if (bdEls.includes(p)) { out.nestedBackdrop++; break; } p = p.parentElement; } }
  for (const a of document.getAnimations()) {
    if (a.playState !== 'running') continue;
    const t = a.effect?.getTiming?.();
    if (!t || t.iterations !== Infinity) continue;
    const target = a.effect.target;
    if (!target) continue;
    const r = target.getBoundingClientRect();
    if (!onScreen(r)) continue;
    out.infiniteRunning++;
    if (target.closest('.message-bubble')) out.infiniteOnBubbles++;
  }
  return out;
}

async function layerCount(cdp) {
  let last = null;
  const on = (e) => { if (e.layers) last = e.layers; };
  cdp.on('LayerTree.layerTreeDidChange', on);
  await cdp.send('LayerTree.enable');
  await sleep(600);
  await cdp.send('LayerTree.disable');
  cdp.off('LayerTree.layerTreeDidChange', on);
  if (!last) return null;
  const drawn = last.filter((l) => l.drawsContent);
  const px = drawn.reduce((a, l) => a + l.width * l.height, 0);
  return { layers: last.length, drawing: drawn.length, megapixels: +(px / 1e6).toFixed(2) };
}

async function touchScroll(cdp, x, y, dy, speed = 1600) {
  await cdp.send('Input.synthesizeScrollGesture', { x: Math.round(x), y: Math.round(y), yDistance: dy, speed, gestureSourceType: process.env.GP_SRC || 'mouse', repeatCount: 1 });
}

async function run() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error(`no build at ${DIST}`);
  if (BUBBLE) {
    mock.ME.equippedChatBubble = { effect_key: BUBBLE, id: `perf-${BUBBLE}` };
    mock.PEER.equippedChatBubble = { effect_key: BUBBLE, id: `perf-${BUBBLE}` };
  }
  if (THEME) mock.ME.equippedTheme = { theme_key: THEME, id: `perf-${THEME}` };
  const srv = await mock.start({ dist: DIST, port: PORT });
  const base = `http://127.0.0.1:${srv.port}`;
  const browser = await pw.chromium.launch({ executablePath: fs.existsSync(CHROME) ? CHROME : undefined, args: ['--enable-gpu-rasterization', '--ignore-gpu-blocklist'] });
  const res = { dist: DIST, bubble: BUBBLE, cpu: CPU };
  try {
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
    await ctx.addInitScript(PROBE);
    // GP_NO_SCROLL_PAUSE=1: A/B the scroll pause (lib/cosmeticMotion.js data-cx-scrolling).
    if (process.env.GP_NO_SCROLL_PAUSE) await ctx.addInitScript(() => {
      const set = Element.prototype.setAttribute;
      Element.prototype.setAttribute = function (k, v) { if (k !== 'data-cx-scrolling') set.call(this, k, v); };
    });
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
    const cdp = await ctx.newCDPSession(page);
    const t0 = Date.now();
    await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
    for (let i = 0; i < 300; i++) { if (await page.evaluate(() => document.querySelectorAll('.dm-item').length > 10 && !document.getElementById('boot-splash')).catch(() => false)) break; await sleep(150); }
    // lib/glassDisplay.js samples frames 2-10 s after start and turns on
    // glass-lite when they are janky; throttle only after that window so the
    // run measures the full material (pass --lite to measure glass-lite).
    await sleep(Math.max(1500, 12000 - (Date.now() - t0)));
    if (args.lite) await page.evaluate(() => document.documentElement.classList.add('glass-lite'));
    res.glass = await page.evaluate(() => document.documentElement.className);
    if (process.env.GP_SHOT) await page.screenshot({ path: process.env.GP_SHOT });
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });

    // Chat list scroll.
    const list = await page.evaluate(() => { const e = document.querySelector('.dm-item'); const r = e.getBoundingClientRect(); return { x: r.left + r.width / 2, y: 560 }; });
    await page.evaluate(() => window.__gp.begin());
    res.listScroll = await traced(cdp, async () => { await touchScroll(cdp, list.x, list.y, -1400); await touchScroll(cdp, list.x, list.y, 1400); });
    Object.assign(res.listScroll, frameStats(await page.evaluate(() => window.__gp.end())));
    log('list-scroll', JSON.stringify(res.listScroll));
    res.listInventory = await page.evaluate(inventory);
    res.listLayers = await layerCount(cdp);
    log('list layers', JSON.stringify(res.listLayers), 'backdrop', res.listInventory.backdrop, 'nested', res.listInventory.nestedBackdrop, 'infinite', res.listInventory.infiniteRunning);

    // Open the DM.
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 });
    for (let attempt = 0; attempt < 6; attempt++) {
      await page.evaluate(() => { const el = [...document.querySelectorAll('.dm-item')].find((e) => e.getBoundingClientRect().width > 0); el?.click(); });
      let ok = false;
      for (let i = 0; i < 40 && !ok; i++) { await sleep(150); ok = await page.evaluate(() => document.querySelectorAll('.message-bubble[data-message-id]').length > 10); }
      if (ok) break;
    }
    await sleep(2000);
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU });
    await sleep(500);

    // Rest: no input for 3 s.
    await page.evaluate(() => window.__gp.begin());
    res.rest = await traced(cdp, () => sleep(3000));
    Object.assign(res.rest, frameStats(await page.evaluate(() => window.__gp.end())));
    log('rest', JSON.stringify(res.rest));

    res.chatInventory = await page.evaluate(inventory);
    res.chatLayers = await layerCount(cdp);
    log('chat layers', JSON.stringify(res.chatLayers));
    log('chat inventory', JSON.stringify({ ...res.chatInventory, list: undefined }));

    // Message list scroll (touch): up then back down.
    const sc = await page.evaluate(() => { const r = document.querySelector('.messages-container').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height * 0.6 }; });
    await page.evaluate(() => { window.__gpCls = []; window.__gpScroll = 0; window.__gpTop0 = document.querySelector('.messages-container').scrollTop; document.addEventListener('scroll', () => { window.__gpScroll++; }, true); new MutationObserver((rs) => rs.forEach((r) => window.__gpCls.push(r.target.hasAttribute('data-cx-scrolling')))).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['data-cx-scrolling'] }); });
    await page.evaluate(() => window.__gp.begin());
    res.msgScroll = await traced(cdp, async () => { await touchScroll(cdp, sc.x, sc.y, 1200); await touchScroll(cdp, sc.x, sc.y, 1200); await touchScroll(cdp, sc.x, sc.y, -2400, 2400); });
    Object.assign(res.msgScroll, frameStats(await page.evaluate(() => window.__gp.end())));
    Object.assign(res.msgScroll, await page.evaluate(() => ({ scrollPauseToggles: window.__gpCls.length, scrollEvents: window.__gpScroll, html: document.documentElement.className.slice(0, 200) })));
    log('msg-scroll', JSON.stringify(res.msgScroll));

    // Rest again right after the scroll (pause-while-scrolling must release).
    await sleep(800);
    res.afterScroll = await page.evaluate(() => { const bs = [...document.querySelectorAll('.message-bubble.cosmetic-chat-bubble')]; return { running: document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.getTiming?.().iterations === Infinity && a.effect.target?.closest?.('.message-bubble')).length, bubbles: bs.length, live: bs.filter((b) => b.hasAttribute('data-cx-live')).length }; });
    log('after scroll', JSON.stringify(res.afterScroll));
    res.errors = errors;
  } finally {
    await browser.close();
    srv.close();
  }
  if (OUT) fs.writeFileSync(OUT, JSON.stringify(res, null, 1));
  return res;
}

run().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
