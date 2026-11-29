'use strict';

/**
 * Long sidebar lists mount in steps (perf pass, Nov 2026). Guard e2e.
 *
 * Serves a built dist/ with the synthetic heavy account from mockBackend.cjs
 * (300 chats, 300 friends, 40 groups, 60 servers, a 1000-message DM) on
 * 127.0.0.1; every other URL is aborted, nothing leaves the machine.
 * Counts React component renders per commit through a devtools-hook stub
 * (production React reports every commit to it), so the checks hold under any
 * CPU load; tap-to-paint times are printed for information only.
 *
 * Checks (desktop and iPhone viewports):
 *   - opening Sohbetler / Arkadaşlar paints the first rows with the tap, not all
 *     300 (before: 300 rows, about 5000 component renders in that commit),
 *     and the whole list is there shortly after, in the same order;
 *   - the message list's offscreen observer measures every row before it
 *     writes any class (one style recalc per batch, not one per row);
 *   - opening and leaving chats does not pile up window listeners.
 *
 *   VITE_API_BASE_URL=http://127.0.0.1:5371 VITE_SOCKET_URL=http://127.0.0.1:5371 npx vite build --outDir dist-e2e
 *   node e2e/perf/listMount.e2e.cjs --dist=dist-e2e --port=5371
 * Env: PLAYWRIGHT_CORE, CHROME_PATH (as the other e2e files), DESCALL_E2E_DEVICES=desktop,iphone.
 * Prints "[e2e-list] OK" and exits 0, or "[e2e-list] FAIL <reason>" and exits 1.
 */

const path = require('path');
const mock = require('./mockBackend.cjs');

const args = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const DIST = path.resolve(args.dist || process.env.DESCALL_E2E_DIST || path.join(__dirname, '../../dist-e2e'));
const PORT = Number(args.port || process.env.DESCALL_E2E_PORT || 5371);
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const DEVICES = (process.env.DESCALL_E2E_DEVICES || 'desktop,iphone').split(',').map((s) => s.trim()).filter(Boolean);
const log = (...a) => console.log('[e2e-list]', ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Rows allowed in the tap's own commit (useProgressiveLimit PROGRESSIVE_FIRST is 40).
const FIRST_ROWS_MAX = 60;
// Component renders allowed in the tap's commit (before: about 5000 for 300 rows).
const TAP_RENDERS_MAX = 2000;

const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const DEV = {
  iphone: { ctx: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: IPHONE_UA }, tab: '.g-tab' },
  desktop: { ctx: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 }, tab: '.rail-btn' },
};

// Devtools hook stub: per commit, how many function / class / memo / forwardRef
// components rendered (DevTools' own didFiberRender rule).
const HOOK = () => {
  const R = { commits: [] };
  window.__renders = R;
  const COMP = new Set([0, 1, 11, 14, 15]);
  const walk = (f, acc) => {
    while (f) {
      const alt = f.alternate;
      if (COMP.has(f.tag) && (!alt || (f.flags & 1))) acc.n++;
      if (!(alt && f.child === alt.child)) walk(f.child, acc);
      f = f.sibling;
    }
  };
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true, isDisabled: false, renderers: new Map(),
    inject() { return 1; }, checkDCE() {}, onScheduleFiberRoot() {}, onCommitFiberUnmount() {}, onPostCommitFiberRoot() {},
    onCommitFiberRoot(id, root) { const acc = { n: 0 }; try { walk(root.current.child, acc); } catch { /* ignore */ } R.commits.push(acc.n); },
  };
  // Observer callbacks open a new segment in the offscreen probe's log.
  const IO = window.IntersectionObserver;
  if (typeof IO === 'function') {
    window.IntersectionObserver = class extends IO {
      constructor(cb, opts) { super((entries, obs) => { if (window.__ioLog) window.__ioLog.push('|'); return cb(entries, obs); }, opts); }
    };
  }
};

const windowListeners = (cdp) => cdp.send('Runtime.evaluate', { expression: 'window' })
  .then(({ result }) => cdp.send('DOMDebugger.getEventListeners', { objectId: result.objectId }))
  .then((r) => r.listeners.length)
  .catch(() => -1);

async function switchChats(page) {
  for (let i = 0; i < 4; i++) {
    await page.evaluate((i) => { const rows = [...document.querySelectorAll('.dm-item')]; (rows[i] || rows[0]).click(); }, i);
    await sleep(1000);
  }
}

let failures = 0;
function check(dev, ok, what, detail) {
  if (ok) log(`${dev}: ok - ${what}${detail !== undefined ? ` (${typeof detail === 'string' ? detail : JSON.stringify(detail)})` : ''}`);
  else { failures++; log(`${dev}: FAIL - ${what}${detail !== undefined ? ` (${typeof detail === 'string' ? detail : JSON.stringify(detail)})` : ''}`); }
}

async function waitFor(page, label, fn, arg, ms = 30000) {
  const t0 = Date.now();
  let last;
  while (Date.now() - t0 < ms) { try { last = await page.evaluate(fn, arg); } catch (e) { last = { err: e.message }; } if (last && last.ok) return last; await sleep(150); }
  throw new Error(`${label}: timeout ${JSON.stringify(last)}`);
}

/** Tap a tab; report the rows in the first painted frame and the renders of the tap's commit. */
async function openTab(page, dev, name, rowSel) {
  return page.evaluate(([sel, name, rowSel]) => new Promise((resolve) => {
    const el = [...document.querySelectorAll(sel)].find((e) => `${e.getAttribute('aria-label') || ''} ${e.getAttribute('title') || ''} ${e.textContent}`.includes(name) && e.getBoundingClientRect().width > 0);
    if (!el) return resolve(null);
    const R = window.__renders;
    const from = R.commits.length;
    const t0 = performance.now();
    el.click();
    requestAnimationFrame(() => setTimeout(() => resolve({
      ms: Math.round(performance.now() - t0),
      rows: document.querySelectorAll(rowSel).length,
      tapRenders: R.commits.slice(from).reduce((a, b) => a + b, 0),
    }), 0));
  }), [DEV[dev].tab, name, rowSel]);
}

async function runDevice(browser, base, dev) {
  const ctx = await browser.newContext({ ...DEV[dev].ctx, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: 'dark' });
  await ctx.route('**/*', (r) => (/^(data|blob):/.test(r.request().url()) || r.request().url().startsWith(base) ? r.continue() : r.abort()));
  await ctx.addInitScript(([api, me]) => {
    window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
    localStorage.setItem('descall_language', 'tr');
    localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
    localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
    localStorage.setItem('descall_token', 'e2e.fake.token');
    localStorage.setItem('descall_user', JSON.stringify(me));
  }, [base, mock.ME]);
  await ctx.addInitScript(HOOK);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 200)));
  const cdp = await ctx.newCDPSession(page);
  await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 90000 });
  await waitFor(page, 'chat list', () => ({ ok: document.querySelectorAll('.dm-item').length > 10 && !document.getElementById('boot-splash') }), null, 90000);
  // Boot fills the list in steps too; then everything is there, in order.
  const full = await waitFor(page, 'all 300 chats', () => { const n = document.querySelectorAll('.dm-item').length; return { ok: n >= 300, n }; }, null, 30000).catch((e) => ({ ok: false, err: e.message }));
  check(dev, full.ok, 'boot: all 300 chats end up in the list', full.n ?? full.err);
  const order = await page.evaluate(() => [...document.querySelectorAll('.dm-item .dm-name')].slice(0, 3).map((e) => e.textContent.trim()));
  check(dev, /Ayşe/.test(order[0] || ''), 'newest chat first', order);
  await sleep(1500);

  for (const [name, rowSel, total] of [['Arkadaşlar', '.g-friend-row, .friend-item', 300], ['Sohbetler', '.dm-item', 300]]) {
    const r = await openTab(page, dev, name, rowSel);
    if (!r) { check(dev, false, `${name}: tab found`); continue; }
    check(dev, r.rows > 0 && r.rows <= FIRST_ROWS_MAX, `${name}: first frame paints the first rows, not all ${total}`, `${r.rows} rows`);
    check(dev, r.tapRenders <= TAP_RENDERS_MAX, `${name}: tap commit renders <= ${TAP_RENDERS_MAX} components`, `${r.tapRenders} renders, ${r.ms} ms tap to paint`);
    const done = await waitFor(page, `${name} complete`, ([sel, total]) => { const n = document.querySelectorAll(sel).length; return { ok: n >= total, n }; }, [rowSel, total], 20000).catch((e) => ({ ok: false, err: e.message }));
    check(dev, done.ok, `${name}: the whole list follows`, done.n ?? done.err);
    await sleep(800);
  }

  // Message list offscreen rows: one read-then-write batch per observer callback.
  // Listener baseline once a chat panel has mounted (its own listeners are expected).
  await switchChats(page);
  const listeners0 = await windowListeners(cdp);
  await page.evaluate(() => [...document.querySelectorAll('.dm-item')].find((e) => e.textContent.includes('Ayşe'))?.click());
  await waitFor(page, 'messages', () => ({ ok: document.querySelectorAll('.message-bubble').length > 20 }), null, 30000);
  await sleep(1500);
  const probe = await page.evaluate(async () => {
    const list = document.querySelector('.message-list');
    let sc = list && list.parentElement;
    while (sc && sc !== document.body) { const s = getComputedStyle(sc); if (/(auto|scroll)/.test(s.overflowY) && sc.scrollHeight > sc.clientHeight + 1) break; sc = sc.parentElement; }
    if (!sc || sc === document.body) return { err: 'no scroller' };
    // Per observer callback ("|" opens one): a row style read after a class write
    // means a forced style recalc per row.
    const log = [];
    window.__ioLog = log;
    const gcs = window.getComputedStyle;
    window.getComputedStyle = function (el, ...rest) { if (el && el.classList && el.classList.contains('message-group')) log.push('r'); return gcs.call(this, el, ...rest); };
    const proto = DOMTokenList.prototype;
    const toggle = proto.toggle;
    proto.toggle = function (c, ...rest) { if (c === 'is-offscreen') log.push('w'); return toggle.call(this, c, ...rest); };
    const top = sc.scrollTop;
    for (let i = 0; i < 6; i++) { sc.scrollTop = Math.max(0, top - (i + 1) * 900); await new Promise((r) => setTimeout(r, 120)); }
    sc.scrollTop = sc.scrollHeight;
    await new Promise((r) => setTimeout(r, 400));
    window.getComputedStyle = gcs; proto.toggle = toggle; window.__ioLog = null;
    const s = log.join('');
    return { reads: (s.match(/r/g) || []).length, writes: (s.match(/w/g) || []).length, batches: (s.match(/\|/g) || []).length, interleaved: s.split('|').some((seg) => /w[^|]*r/.test(seg)) };
  });
  check(dev, !probe.err && probe.writes > 0, 'scrolling hides / shows offscreen message rows', probe);
  check(dev, !probe.interleaved, 'offscreen observer reads every row before writing (no style recalc per row)', probe);
  await switchChats(page);
  await switchChats(page);
  const listeners1 = await windowListeners(cdp);
  check(dev, listeners0 > 0 && listeners1 - listeners0 <= 2, 'switching chats does not pile up window listeners', `${listeners0} -> ${listeners1}`);
  check(dev, errors.length === 0, 'no page errors', errors.slice(0, 3));
  await ctx.close();
}

(async () => {
  const srv = await mock.start({ dist: DIST, port: PORT });
  const base = `http://127.0.0.1:${srv.port}`;
  const browser = await pw.chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--lang=tr-TR'] });
  try {
    for (const dev of DEVICES) {
      try { await runDevice(browser, base, dev); } catch (e) { check(dev, false, 'run', e.message); }
    }
  } finally { await browser.close().catch(() => {}); srv.close(); }
  if (failures) { log(`FAIL ${failures} check(s)`); process.exit(1); }
  log('OK');
  process.exit(0);
})();
