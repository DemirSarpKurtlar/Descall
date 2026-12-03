'use strict';

/**
 * "Aramaya dön" e2e (Windows 4.2.3 reports: "Ekran paylaştıktan sonra geri çıkınca tekrar geri
 * dönülmüyor ekrana", "Ekran paylaşımında çıkınca geri dönülmüyor").
 *
 * A minimised call without Descall+ mini mode is the slim `.call-return-bar` (CallOverlay.jsx).
 * It sat at `top: 10px`, inside the 40 px desktop title bar, which is its own <body> layer at
 * z-index --z-titlebar (2147483000) and a window drag region. Under the glass desktop theme the
 * title bar is transparent, so the pill was visible through it while every click on it landed
 * on the title bar (Electron: a window drag; Tauri: its drag script): the call screen never came
 * back. The test drives the same paths as a person, with the mouse at the pill's centre:
 *
 *   desktop bridge (window.electronAPI, Windows), DM call:
 *     1. watching a share: minimise, the pill is under the title bar's bottom edge, the point
 *        under its centre is the pill, a click brings the call screen back (visible, opaque);
 *     2. the share ends while minimised: same;
 *     3. sharing my own screen: same;
 *   desktop bridge, group call with a share: same;
 *   web (no bridge), DM call with a share: same (no title bar there).
 *
 * Runs the Vite dev server (the dev glass-QA bridge puts the calls and shares on screen)
 * against the in-process mock API (e2e/perf/mockBackend.cjs); every other URL is aborted.
 *
 * Run from frontend/:
 *   node e2e/callReturnBar.e2e.cjs
 * Env: PLAYWRIGHT_CORE (else require('playwright-core') / 'playwright'), CHROME_PATH,
 *      DESCALL_E2E_PORT (mock API, default 5395), DESCALL_E2E_SHOTS=<dir> (screenshots).
 * Prints "[e2e-call-return] OK" and exits 0, or "[e2e-call-return] FAIL <reason>" and exits 1.
 */

const os = require('os');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

function loadPlaywright() {
  for (const name of [process.env.PLAYWRIGHT_CORE, 'playwright-core', 'playwright'].filter(Boolean)) {
    try { return require(name); } catch { /* next */ }
  }
  throw new Error('playwright not found (set PLAYWRIGHT_CORE)');
}
const pw = loadPlaywright();
const mock = require('./perf/mockBackend.cjs');

const ROOT = path.join(__dirname, '..');
const API_PORT = Number(process.env.DESCALL_E2E_PORT || 5395);
const SHOTS = process.env.DESCALL_E2E_SHOTS || '';
const W = 1366;
const H = 728;
const log = (...a) => console.log('[e2e-call-return]', ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** window.electronAPI stand-in (Windows desktop app): every member answers. */
function installBridge() {
  const base = {
    isElectron: true,
    platform: 'win32',
    zoom: { get: () => 1, set() {} },
    getPrefersReducedTransparency: () => false,
    scanProcesses: () => Promise.resolve([]),
  };
  window.electronAPI = new Proxy(base, {
    get(t, k) {
      if (k in t) return t[k];
      if (typeof k !== 'string') return undefined;
      if (/^on[A-Z]/.test(k)) return () => () => {};
      return () => Promise.resolve(null);
    },
  });
}

async function waitFor(page, label, fn, arg, timeoutMs = 30000) {
  const t0 = Date.now();
  let last;
  while (Date.now() - t0 < timeoutMs) {
    try { last = await page.evaluate(fn, arg); } catch (err) { last = `ERR ${err.message}`; }
    if (last && last.ok) return last;
    await sleep(120);
  }
  throw new Error(`${label}: not reached (last ${JSON.stringify(last)})`);
}

function qa(page, detail) {
  return page.evaluate((d) => window.dispatchEvent(new CustomEvent('descall:glass-qa', { detail: d })), detail);
}

/** The full call screen is up, opaque, and what a person sees at the window centre. */
function overlayShown() {
  const root = document.querySelector('.call-overlay-root');
  if (!root) return { ok: false, why: 'no overlay', bar: Boolean(document.querySelector('.call-return-bar')) };
  const op = Number(getComputedStyle(root).opacity);
  const hit = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
  const onTop = Boolean(hit && root.contains(hit));
  return { ok: op > 0.99 && onTop && !document.querySelector('.call-return-bar'), op, onTop, hit: hit ? hit.className : null };
}

async function minimize(page) {
  const btn = page.locator('.call-overlay-root button[aria-label="Minimize"]').first();
  await btn.click({ timeout: 5000 });
  await waitFor(page, 'return pill', () => ({ ok: Boolean(document.querySelector('.call-return-bar')) && !document.querySelector('.call-overlay-root') }));
}

/** Checks where the pill is and clicks its centre with the mouse, like a person. */
async function returnToCall(page, label, problems) {
  const geo = await page.evaluate(() => {
    const bar = document.querySelector('.call-return-bar');
    const r = bar.getBoundingClientRect();
    const tb = document.querySelector('.titlebar');
    const tr = tb ? tb.getBoundingClientRect() : null;
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const hit = document.elementFromPoint(cx, cy);
    return {
      cx, cy, top: r.top, bottom: r.bottom,
      titlebarBottom: tr ? tr.bottom : 0,
      hitIsBar: Boolean(hit && bar.contains(hit)),
      hit: hit ? `${hit.tagName}.${hit.className}` : null,
      appRegion: getComputedStyle(bar).webkitAppRegion || getComputedStyle(bar).getPropertyValue('-webkit-app-region') || '',
    };
  });
  if (geo.titlebarBottom && geo.top < geo.titlebarBottom) problems.push(`${label}: pill top ${geo.top} is under the title bar (bottom ${geo.titlebarBottom})`);
  if (!geo.hitIsBar) problems.push(`${label}: the point under the pill's centre is ${geo.hit}, not the pill`);
  await page.mouse.click(geo.cx, geo.cy);
  try {
    await waitFor(page, `${label}: call screen back`, overlayShown, undefined, 4000);
    log(label, 'call screen back');
  } catch (err) {
    problems.push(err.message);
    // Leave the next step a clean start.
    await page.evaluate(() => document.querySelector('.call-return-bar')?.click());
    await waitFor(page, `${label}: recovered`, overlayShown, undefined, 4000).catch(() => {});
  }
}

async function shot(page, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}

async function openApp(browser, base, apiBase, { desktop }) {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1, locale: 'en-US', timezoneId: 'Europe/Istanbul', colorScheme: 'dark' });
  const PROD = /^https:\/\/(des-call\.onrender\.com|api\.descall\.com|descall\.com)(\/.*)?$/;
  await ctx.route('**/*', async (r) => {
    const url = r.request().url();
    const prod = PROD.exec(url);
    if (prod) {
      try {
        const res = await r.fetch({ url: apiBase + (prod[2] || '/') });
        return r.fulfill({ response: res, headers: { ...res.headers(), 'access-control-allow-origin': base, 'access-control-allow-credentials': 'true' } });
      } catch {
        return r.abort();
      }
    }
    return /^(data|blob|about):/.test(url) || url.startsWith(base) || url.startsWith(apiBase) || url.startsWith(apiBase.replace('http', 'ws')) ? r.continue() : r.abort();
  });
  if (desktop) await ctx.addInitScript(installBridge);
  await ctx.addInitScript(([apiUrl, me]) => {
    window.__DESCALL_API_URL__ = apiUrl; window.__DESCALL_SOCKET_URL__ = apiUrl;
    localStorage.setItem('descall_language', 'en');
    localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
    localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
    localStorage.setItem('descall_token', 'e2e.fake.token');
    localStorage.setItem('descall_user', JSON.stringify(me));
  }, [apiBase, mock.ME]);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 120000 });
  await waitFor(page, 'app shell', () => ({ ok: document.querySelectorAll('button').length > 5 }), undefined, 120000);
  await sleep(2500);
  // The notification permission banner (headless Chrome answers "default") is not part of this.
  await page.evaluate(() => document.querySelector('.app-notif-banner-dismiss')?.click());
  await sleep(300);
  return { ctx, page, errors };
}

const PEER = { id: mock.PEER.id, username: mock.PEER.username, displayName: mock.PEER.displayName };

async function dmFlows(page, tag, problems, { full }) {
  await qa(page, { scene: 'dm-call', peer: PEER, callType: 'voice', durationSeconds: 1702, cameraOn: false, remoteCameraOn: false });
  await waitFor(page, `${tag}: call on screen`, overlayShown);

  // 1. Watching the friend's share.
  await qa(page, { scene: 'dm-call-share', remote: true });
  await waitFor(page, `${tag}: share on screen`, () => ({ ok: Boolean(document.querySelector('.call-overlay-root .ss-v1')) }));
  await sleep(500);
  await minimize(page);
  await shot(page, `${tag}-1-minimized-watching`);
  await returnToCall(page, `${tag} watching a share`, problems);
  await shot(page, `${tag}-1-back`);
  const still = await page.evaluate(() => Boolean(document.querySelector('.call-overlay-root .ss-v1')));
  if (!still) problems.push(`${tag}: the share is not on the call screen after coming back`);
  if (!full) return;

  // 2. The share ends while the call is minimised.
  await minimize(page);
  await qa(page, { scene: 'dm-call-share', remote: false });
  await sleep(400);
  await returnToCall(page, `${tag} share ended while minimised`, problems);
  const grid = await page.evaluate(() => !document.querySelector('.call-overlay-root .ss-v1'));
  if (!grid) problems.push(`${tag}: the ended share is still on the call screen`);

  // 3. Sharing my own screen.
  await qa(page, { scene: 'dm-call-share', local: true });
  await waitFor(page, `${tag}: own share on screen`, () => ({ ok: Boolean(document.querySelector('.call-overlay-root .ss-v1')) }));
  await minimize(page);
  await returnToCall(page, `${tag} sharing my screen`, problems);
  // Minimise, stop my share from outside, come back.
  await minimize(page);
  await qa(page, { scene: 'dm-call-share', local: false });
  await sleep(400);
  await returnToCall(page, `${tag} my share stopped while minimised`, problems);

  await qa(page, { scene: 'dm-call', end: true });
  await waitFor(page, `${tag}: DM call gone`, () => ({ ok: !document.querySelector('.call-overlay-root') && !document.querySelector('.call-return-bar') }));
}

async function groupFlow(page, tag, problems) {
  await qa(page, {
    scene: 'group-call',
    groupId: 'g-e2e',
    callType: 'voice',
    cameraOn: false,
    participants: [
      { id: PEER.id, username: PEER.username, displayName: PEER.displayName, isCameraOn: false, screen: true },
      { id: 'u-e2e-3', username: 'ece', displayName: 'Ece', isCameraOn: false },
    ],
  });
  await waitFor(page, `${tag}: group share on screen`, () => ({ ok: Boolean(document.querySelector('.call-overlay-root .ss-v1')) }));
  await sleep(400);
  await minimize(page);
  await returnToCall(page, `${tag} group call with a share`, problems);
}

async function main() {
  const api = await mock.start({ dist: path.join(ROOT, 'public'), port: API_PORT });
  const apiBase = `http://127.0.0.1:${api.port}`;
  process.env.VITE_API_BASE_URL = apiBase;
  process.env.VITE_SOCKET_URL = apiBase;
  const { createServer } = await import(pathToFileURL(require.resolve('vite', { paths: [ROOT] })).href);
  const cacheDir = fs.mkdtempSync(path.join(os.tmpdir(), 'descall-vite-'));
  const vite = await createServer({
    root: ROOT,
    configFile: path.join(ROOT, 'vite.config.js'),
    cacheDir,
    logLevel: 'error',
    server: { host: '127.0.0.1', port: Number(process.env.DESCALL_E2E_VITE_PORT || 5396), strictPort: false, hmr: false, fs: { strict: false } },
  });
  await vite.listen();
  const base = `http://127.0.0.1:${vite.httpServer.address().port}`;
  const launch = { headless: true, args: ['--no-sandbox', '--lang=en-US', '--autoplay-policy=no-user-gesture-required'] };
  if (process.env.CHROME_PATH) launch.executablePath = process.env.CHROME_PATH;
  const browser = await pw.chromium.launch(launch);
  const problems = [];
  try {
    // Desktop app (Windows bridge): title bar on top.
    const desk = await openApp(browser, base, apiBase, { desktop: true });
    const hasBar = await desk.page.evaluate(() => Boolean(document.querySelector('.titlebar')));
    if (!hasBar) problems.push('desktop: no title bar rendered (bridge stub not picked up)');
    await dmFlows(desk.page, 'desktop', problems, { full: true });
    await groupFlow(desk.page, 'desktop', problems);
    if (desk.errors.length) problems.push(`desktop page errors: ${desk.errors.slice(0, 3).join(' | ')}`);
    await desk.ctx.close();

    // Web: no title bar.
    const web = await openApp(browser, base, apiBase, { desktop: false });
    await dmFlows(web.page, 'web', problems, { full: false });
    if (web.errors.length) problems.push(`web page errors: ${web.errors.slice(0, 3).join(' | ')}`);
    await web.ctx.close();
  } finally {
    await browser.close().catch(() => {});
    await vite.close().catch(() => {});
    api.close();
    fs.rmSync(cacheDir, { recursive: true, force: true });
  }
  if (problems.length) {
    for (const p of problems) log('FAIL', p);
    process.exit(1);
  }
  log('OK');
  process.exit(0);
}

main().catch((err) => { log('FAIL', err && err.stack ? err.stack : err); process.exit(1); });
