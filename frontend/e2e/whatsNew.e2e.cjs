'use strict';

/**
 * Tauri "Yeni neler var" (4.6.0, owner pick draft B "Solda sürüm listesi",
 * docs/design/whats-new/): functional + visual check of components/whatsNew in the Tauri
 * emulation of the desk nav harness (e2e/deskNav/run.cjs).
 *
 * The app reports 4.6.0 and the user had 4.5.8 (old key descall:last-seen-version), so the
 * dialog must open by itself with 4.6.0 first and every version in between (read from
 * src/whatsNew/notes) under "Atladığın sürümler · N", each on its own page. Checks: opens after start-up, list order and
 * groups, 4.6.0 selected, click a skipped version = its page, ArrowDown / ArrowUp walk the list,
 * "Sonraki" button, the page scrolls when it is long, Tamam closes and stores the seen version,
 * no second show after a reload, Settings event opens the browse list (current version + every
 * earlier one), the web build never shows it, nothing overflows at 1024 px.
 *
 * Shots (--out, default docs/design/whats-new): built-b-new-dark.png, built-b-skip-dark.png,
 * built-b-new-light.png, built-b-browse-dark.png, built-b-1024-dark.png.
 *
 * Run from frontend/ (the build is not made here):
 *   ELECTRON_BUILD=1 npx vite build --outDir dist-tauri-e2e
 *   PLAYWRIGHT_CORE=<path> CHROME_PATH=<chrome> node e2e/whatsNew.e2e.cjs [--dist=dist-tauri-e2e] [--out=...]
 * Env: DESCALL_E2E_PORT (5383), DESCALL_E2E_STRICT=1 (exit 1 when a check fails), DESCALL_E2E_DEBUG=1.
 */

const fs = require('fs');
const path = require('path');

process.env.DESCALL_E2E_PORT = process.env.DESCALL_E2E_PORT || '5383';
const dn = require('./deskNav/run.cjs');

const FE = path.join(__dirname, '..');
const argv = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const OUT = path.resolve(FE, argv.out || process.env.DESCALL_E2E_SHOTS || path.join(FE, '..', 'docs', 'design', 'whats-new'));
const CHROME = process.env.CHROME_PATH || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '');
const STRICT = !!process.env.DESCALL_E2E_STRICT;
const DEBUG = !!process.env.DESCALL_E2E_DEBUG;
const { ORIGIN } = dn;
const log = (...a) => console.log('[whatsnew]', ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const APP = '4.6.0';
const FROM = '4.5.8';
// Every notes file between FROM and APP, newest first (grows with each release, never hard-coded).
const verKey = (v) => v.split('.').map(Number).reduce((a, n) => a * 1000 + n, 0);
const SKIPPED = fs.readdirSync(path.join(FE, 'src', 'whatsNew', 'notes'))
  .map((f) => f.replace(/\.json$/, ''))
  .filter((v) => verKey(v) > verKey(FROM) && verKey(v) < verKey(APP))
  .sort((a, b) => verKey(b) - verKey(a));

async function main() {
  if (!fs.existsSync(path.join(dn.DIST, 'index.html'))) {
    log(`FAIL no build at ${dn.DIST} (from frontend/: ELECTRON_BUILD=1 npx vite build --outDir dist-tauri-e2e)`);
    process.exit(2);
  }
  fs.mkdirSync(OUT, { recursive: true });
  const b = await dn.boot({});
  let pw;
  try { pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core'); } catch { pw = require('playwright'); }
  const browser = await pw.chromium.launch({ ...(CHROME && fs.existsSync(CHROME) ? { executablePath: CHROME } : {}), headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--lang=tr-TR'] });

  const results = [];
  const record = (id, pass, detail = '') => {
    results.push({ id, pass: Boolean(pass), detail: String(detail || '') });
    log(`${pass ? 'ok  ' : 'FAIL'} - ${id}${detail ? ` (${detail})` : ''}`);
  };
  const evalIn = (page, fn, arg) => page.evaluate(fn, arg).catch((e) => `ERR ${String(e.message).split('\n')[0]}`);
  const waitFor = async (page, fn, arg, ms = 8000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      if ((await evalIn(page, fn, arg)) === true) return true;
      await sleep(120);
    }
    return false;
  };
  const open = async (opts = {}, { seen = null, legacy = FROM, version = APP } = {}) => {
    b.resetPage();
    const ctx = await dn.makeContext(browser, b, { ...opts, appVersion: version });
    // The app reports `version` (fake Tauri boot value); the user had `legacy` / `seen` (first load only).
    await ctx.addInitScript(([s, l]) => {
      try {
        if (sessionStorage.getItem('__wn')) return;
        sessionStorage.setItem('__wn', '1');
        if (l) localStorage.setItem('descall:last-seen-version', l);
        if (s) localStorage.setItem('descall:tauri-whats-new-seen', s);
      } catch { /* storage off */ }
    }, [seen, legacy]);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
    if (DEBUG) page.on('console', (m) => { if (m.type() === 'error') log('console', m.text().slice(0, 200)); });
    await page.addInitScript(dn.pageHelpers);
    await page.goto(`${ORIGIN}/index.html`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    const t0 = Date.now();
    let ready = false;
    while (Date.now() - t0 < 45000) {
      ready = await page.evaluate(() => !document.getElementById('boot-splash') && !!document.querySelector('.app-root')).catch(() => false);
      if (ready) break;
      await sleep(150);
    }
    if (!ready) throw new Error(`app shell did not appear (${opts.kind || 'tauri'} ${opts.theme || 'dark'})`);
    return { ctx, page, errors };
  };
  const dialogUp = (page, ms = 8000) => waitFor(page, () => !!document.querySelector('.wn-card .wn-row'), null, ms);
  const rows = (page) => evalIn(page, () => [...document.querySelectorAll('.wn-card .wn-row')].map((r) => ({ v: r.dataset.version, on: r.getAttribute('aria-selected') === 'true' })));
  const heroTitle = (page) => evalIn(page, () => document.querySelector('.wn-card .wn-hero-title')?.textContent || '');
  const shot = async (page, name) => {
    await sleep(350);
    await page.screenshot({ path: path.join(OUT, name) });
  };
  const overflow = (page) => evalIn(page, () => {
    const card = document.querySelector('.wn-card');
    if (!card) return 'no card';
    const cr = card.getBoundingClientRect();
    const bad = [...card.querySelectorAll('.wn-row, .wn-hero, .wn-item, .wn-btn, .wn-ft, .wn-title')].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && (r.right > cr.right + 1 || r.left < cr.left - 1 || el.scrollWidth > el.clientWidth + 2);
    });
    const vw = innerWidth, vh = innerHeight;
    if (cr.right > vw || cr.bottom > vh || cr.left < 0 || cr.top < 0) return `card outside the window ${Math.round(cr.width)}x${Math.round(cr.height)}`;
    return bad.length ? bad.map((e) => e.className).slice(0, 4).join(', ') : '';
  });

  try {
    // ---- after an update: 4.5.8 -> 4.6.0
    {
      const { ctx, page, errors } = await open({ kind: 'tauri', theme: 'dark' });
      const up = await dialogUp(page, 10000);
      record('opens by itself after the update', up);
      const r = await rows(page);
      const order = Array.isArray(r) ? r.map((x) => x.v) : [];
      record('list: new version, then skipped newest first', JSON.stringify(order) === JSON.stringify([APP, ...SKIPPED]), order.join(' '));
      record('new version selected first', Array.isArray(r) && r[0]?.on === true);
      const groups = await evalIn(page, () => [...document.querySelectorAll('.wn-card .wn-grp')].map((g) => g.textContent.trim()));
      record(`groups: Yeni sürüm + Atladığın sürümler · ${SKIPPED.length}`, Array.isArray(groups) && groups[0] === 'Yeni sürüm' && groups[1] === `Atladığın sürümler · ${SKIPPED.length}`, JSON.stringify(groups));
      const sub = await evalIn(page, () => document.querySelector('.wn-card .wn-sub')?.textContent || '');
      record('says which update', /4\.5\.8.*4\.6\.0/.test(sub), sub);
      record('4.6.0 page', (await heroTitle(page)) === 'Güncelleme notları geldi', await heroTitle(page));
      record('no overflow (1440)', (await overflow(page)) === '', await overflow(page));
      await shot(page, 'built-b-new-dark.png');

      await page.click('.wn-card .wn-row[data-version="4.5.10"]');
      await sleep(200);
      record('click a skipped version opens its page', (await heroTitle(page)) === 'Yeni hikâye düzenleyici', await heroTitle(page));
      const eyebrow = await evalIn(page, () => document.querySelector('.wn-card .wn-eyebrow')?.textContent || '');
      record('skipped page says so', /^Atladığın sürüm · 16 Aralık 2026$/.test(eyebrow), eyebrow);
      const sections = await evalIn(page, () => [...document.querySelectorAll('.wn-card .wn-sec-h')].map((h) => h.textContent));
      record('items grouped Yeni / Düzeltmeler', JSON.stringify(sections) === JSON.stringify(['Yeni', 'Düzeltmeler']), JSON.stringify(sections));
      await page.mouse.move(10, 10);
      await shot(page, 'built-b-skip-dark.png');

      await page.focus('.wn-card .wn-row[data-version="4.5.10"]');
      await page.keyboard.press('ArrowDown');
      await sleep(150);
      let sel = (await rows(page)).find?.((x) => x.on)?.v;
      record('ArrowDown = older version', sel === '4.5.9', sel);
      await page.keyboard.press('ArrowUp');
      await page.keyboard.press('ArrowUp');
      await sleep(150);
      sel = (await rows(page)).find?.((x) => x.on)?.v;
      record('ArrowUp = newer version', sel === '4.5.11', sel);
      const nextTxt = await evalIn(page, () => [...document.querySelectorAll('.wn-card .wn-btn')].map((x) => x.textContent).join('|'));
      record('Sonraki button names the next version', /Sonraki: 4\.5\.10/.test(nextTxt), nextTxt);
      await page.click('.wn-card .wn-btn:not(.is-pri)');
      await sleep(150);
      sel = (await rows(page)).find?.((x) => x.on)?.v;
      record('Sonraki moves on', sel === '4.5.10', sel);

      await page.click('.wn-card .wn-btn.is-pri');
      const gone = await waitFor(page, () => !document.querySelector('.wn-card'), null, 3000);
      record('Tamam closes', gone);
      const stored = await evalIn(page, () => localStorage.getItem('descall:tauri-whats-new-seen'));
      record('seen version stored', stored === APP, stored);
      await page.reload({ waitUntil: 'domcontentloaded' });
      await waitFor(page, () => !document.getElementById('boot-splash') && !!document.querySelector('.app-root'), null, 45000);
      await sleep(5000);
      record('no second show after a reload', (await evalIn(page, () => !document.querySelector('.wn-card'))) === true);

      // Settings > Desktop app > Release notes (the pane dispatches this event). The host is a
      // lazy chunk: on a slow runner it can mount after the reload settles, and an event sent
      // before that is not heard (a real click in Settings comes much later), so send it again
      // until the dialog is up.
      let browse = false;
      for (let attempt = 0; attempt < 5 && !browse; attempt += 1) {
        await evalIn(page, () => window.dispatchEvent(new CustomEvent('descall:open-desktop-whats-new', { detail: { version: null } })));
        browse = await dialogUp(page, 3000);
      }
      const br = await rows(page);
      const title = await evalIn(page, () => document.querySelector('.wn-card .wn-title')?.textContent || '');
      record('settings opens the browse list', browse && title === 'Sürüm notları' && Array.isArray(br) && br[0]?.v === APP && br.length >= SKIPPED.length + 10, `${title} ${Array.isArray(br) ? br.length : br}`);
      const g2 = await evalIn(page, () => [...document.querySelectorAll('.wn-card .wn-grp')].map((g) => g.textContent.trim()));
      record('browse groups: Şu anki sürüm + Önceki sürümler', JSON.stringify(g2) === JSON.stringify(['Şu anki sürüm', 'Önceki sürümler']), JSON.stringify(g2));
      const listScroll = await evalIn(page, () => { const l = document.querySelector('.wn-card .wn-list'); return l ? l.scrollHeight > l.clientHeight && getComputedStyle(l).overflowY === 'auto' : false; });
      record('long version list scrolls', listScroll === true);
      await shot(page, 'built-b-browse-dark.png');
      await page.keyboard.press('Escape');
      record('Esc closes', await waitFor(page, () => !document.querySelector('.wn-card'), null, 3000));
      const sameSeen = await evalIn(page, () => localStorage.getItem('descall:tauri-whats-new-seen'));
      record('browse does not change the seen version', sameSeen === APP, sameSeen);
      record('no page errors', errors.length === 0, errors.join(' | '));
      await ctx.close();
    }

    // ---- light theme
    {
      const { ctx, page } = await open({ kind: 'tauri', theme: 'light' });
      const up = await dialogUp(page, 10000);
      record('light: opens', up);
      await shot(page, 'built-b-new-light.png');
      await ctx.close();
    }

    // ---- 1024 px window: still fits
    {
      const { ctx, page } = await open({ kind: 'tauri', theme: 'dark', viewport: { width: 1024, height: 700 } });
      await dialogUp(page, 10000);
      const pageScroll = await evalIn(page, () => { const p = document.querySelector('.wn-card .wn-page'); return p ? getComputedStyle(p).overflowY : ''; });
      record('1024: no overflow', (await overflow(page)) === '', await overflow(page));
      record('1024: page scrolls when long', pageScroll === 'auto', pageScroll);
      await shot(page, 'built-b-1024-dark.png');
      await ctx.close();
    }

    // ---- fresh install: nothing shows, version remembered
    {
      const { ctx, page } = await open({ kind: 'tauri', theme: 'dark' }, { legacy: null });
      await sleep(5000);
      record('fresh install: no dialog', (await evalIn(page, () => !document.querySelector('.wn-card'))) === true);
      record('fresh install: version remembered', (await evalIn(page, () => localStorage.getItem('descall:tauri-whats-new-seen'))) === APP);
      await ctx.close();
    }

    // ---- web: never
    {
      const { ctx, page } = await open({ kind: 'web', theme: 'dark' });
      await sleep(5000);
      record('web: no Tauri dialog', (await evalIn(page, () => !document.querySelector('.wn-card'))) === true);
      await ctx.close();
    }
  } catch (e) {
    record('harness', false, String(e && e.stack ? e.stack : e).slice(0, 400));
  }

  await browser.close();
  await b.close?.();
  const failed = results.filter((r) => !r.pass);
  fs.writeFileSync(path.join(OUT, 'whatsnew-report.json'), JSON.stringify({ results }, null, 2));
  log(`${results.length - failed.length}/${results.length} ok`);
  process.exit(STRICT && failed.length ? 1 : 0);
}

main().catch((e) => {
  console.error(e);
  process.exit(2);
});
