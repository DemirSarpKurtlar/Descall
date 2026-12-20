'use strict';

/**
 * Günlük çark, draft A "Olasılık çarkı" (docs/design/daily-wheel/draft-a.*): functional +
 * visual capture on the desk nav harness (e2e/deskNav/run.cjs: Tauri emulation of the
 * ELECTRON_BUILD bundle, stand-in API). /api/daily-wheel is answered from the real server rules
 * (backend/lib/dailyWheel/model.js: odds, rows, views, today state); /api/shop2/* serves a small
 * current offer from the real Market 2.0 catalog rows.
 *
 * Checks (printed "ok -" / "FAIL -"): store card beside the set hero, column row "Hazır" under
 * Mağaza, the card opens the window, 8 slices whose angles equal the odds, the odds list sums to
 * 100, a spin (full motion) lands under the pointer on the server's slice and shows its card,
 * the column row turns into the countdown, today's cards show the coupon tag and price, the
 * tomorrow view has the live countdown + "Hazır olunca bildir", Esc closes; phone sheet: ready,
 * rare result (Reduce Motion: no spin, card at once), tomorrow, Descall+ second spin, history;
 * Ayarlar > Mağaza card on the phone; wallet rows.
 *
 * Run from frontend/ (the build is not made here):
 *   ELECTRON_BUILD=1 npx vite build --outDir dist-tauri-e2e
 *   PLAYWRIGHT_CORE=<playwright-core> CHROME_PATH=/usr/bin/google-chrome \
 *     node e2e/dailyWheel.e2e.cjs [--dist=dist-tauri-e2e] [--out=/tmp/daily-wheel-shots]
 * Env: DESCALL_E2E_PORT (5391), DESCALL_E2E_STRICT=1 (exit 1 on a failed check).
 */

const fs = require('fs');
const path = require('path');

process.env.DESCALL_E2E_PORT = process.env.DESCALL_E2E_PORT || '5391';
const dn = require('./deskNav/run.cjs');

const FE = path.join(__dirname, '..');
const BK = path.join(FE, 'backend');
const argv = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const OUT = path.resolve(FE, argv.out || process.env.DESCALL_E2E_SHOTS || '/tmp/daily-wheel-shots');
const CHROME = process.env.CHROME_PATH || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '');
const STRICT = !!process.env.DESCALL_E2E_STRICT;
const { ORIGIN, IPHONE_UA } = dn;
const log = (...a) => console.log('[daily-wheel]', ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const M = require(path.join(BK, 'lib/dailyWheel/model.js'));
const DAY = 86400000;

// ---- Market 2.0 offer (real catalog rows) ---------------------------------------------------
const catalog = require(path.join(BK, 'lib/shop2/catalogSeed.js')).catalogRows();
const { THEME_BY_KEY } = require(path.join(BK, 'lib/shop2/themes.js'));
const ROW = new Map(catalog.map((r) => [r.sku, r]));
const itemOf = (sku) => ({ ...ROW.get(sku), id: sku });
const SLOTS = ['s2-profile_badge-heartbeat', 's2-theme-kutup-gecesi', 's2-profile_aura-altin-varak', 's2-banner-altin-hasat'];
const SETS = ['derin-isilti', 'kar-feneri'];
const pieces = (key) => catalog.filter((r) => r.set_key === key).map((r) => itemOf(r.sku));

function shopApi(wheel) {
  return (app) => {
    const now = () => Date.now();
    const resetsAt = () => M.nextResetMs(now());
    const r = (p) => new RegExp(`^(/api)?/shop2${p}$`);
    app.get(r('/storefront'), (req, res) => res.json({
      storefront: {
        day: M.istDay(now()),
        serverTime: new Date(now()).toISOString(),
        resetsAt: new Date(resetsAt()).toISOString(),
        slots: SLOTS.map((sku, i) => { const it = itemOf(sku); return { slot: i + 1, item: it, basePrice: it.price_descoin, price: it.price_descoin, owned: false, available: true, badges: [] }; }),
        balance: 4280,
        earnedToday: 60,
        earnCap: 400,
        nightMarket: { open: false },
      },
    }));
    const end = now() + 13 * DAY;
    const summary = (key) => {
      const ps = pieces(key);
      const sum = ps.reduce((s, p) => s + p.price_descoin, 0);
      const theme = THEME_BY_KEY.get(key) || {};
      return { key, name: theme.name || key, palette: theme.palette || [], pieceCount: ps.length, owned: 0, sum, setPrice: Math.round(sum * 0.75), yourPrice: Math.round(sum * 0.75), discountPct: 25, endsAt: new Date(end).toISOString(), startsAt: new Date(end - 21 * DAY).toISOString(), inRotation: true, onSale: true, cover: ps.find((p) => p.category === 'banner') || null };
    };
    app.get(r('/sets'), (req, res) => res.json({ sets: SETS.map(summary), ownedSets: [], rotation: { period: 2, periods: 12, startsAt: new Date(end - 21 * DAY).toISOString(), endsAt: new Date(end).toISOString(), perPeriod: 2, periodDays: 21 } }));
    app.get(r('/sets/([a-z0-9-]+)'), (req, res) => {
      const key = req.path.split('/').pop();
      if (!SETS.includes(key)) return res.status(404).json({ error: 'not found' });
      return res.json({ set: { ...summary(key), pieces: pieces(key).map((p) => ({ item: p, owned: false, equipped: false, priceNow: p.price_descoin, mode: 'set' })) } });
    });
    app.get(r('/night-market'), (req, res) => res.json({ open: false, cards: [] }));
    app.post(r('/equip'), (req, res) => res.json({ ok: true }));
    app.get(/^(\/api)?\/shop\/daily$/, (req, res) => res.json({ daily: { balance: 4280, streak: 4, claimedToday: true, claimAmount: 0, baseAmount: 40, streakBonus: 0, goals: { voice: { earned: 20, cap: 200 }, screenshare: { earned: 0, cap: 100 }, message: { earned: 12, cap: 60, hourEarned: 3, hourCap: 30 }, global: { earned: 32, cap: 400 } } } }));
    app.get(/^(\/api)?\/shop\/ledger$/, (req, res) => res.json({ entries: [] }));

    // ---- Günlük çark from the real rules -----------------------------------------------------
    const status = () => {
      const t = now();
      const day = M.istDay(t);
      const rows = wheel.rows.map((x) => ({ ...x }));
      const todayRows = rows.filter((x) => x.day === day);
      const views = rows.map((x) => M.viewOf(x, t)).filter(Boolean);
      const coupon = views.find((v) => v.reward === 'cpn' && v.state === 'waiting') || null;
      const items = {};
      for (const x of rows) if (x.item_id) { const it = itemOf(x.item_id); items[x.item_id] = { id: it.id, name: it.name, i18n: it.i18n, category: it.category, rarity: it.rarity, preview: it.preview, price_descoin: it.price_descoin, set_key: it.set_key }; }
      return {
        ready: true,
        odds: M.oddsPayload(),
        today: M.todayState(todayRows, { plus: wheel.plus, now: t }),
        plus: wheel.plus,
        frozen: false,
        banned: false,
        history: views,
        month: M.monthSummary(rows, t),
        coupon: coupon ? { spinId: coupon.id, pct: 15, expiresAt: coupon.expiresAt } : null,
        shields: 0,
        tries: [],
        items,
        settings: { notifyReady: wheel.notify },
        serverTime: new Date(t).toISOString(),
      };
    };
    app.get(/^(\/api)?\/daily-wheel$/, (req, res) => res.json(status()));
    app.get(/^(\/api)?\/daily-wheel\/try-options$/, (req, res) => res.json({ ready: true, items: [] }));
    app.put(/^(\/api)?\/daily-wheel\/settings$/, (req, res) => { wheel.notify = Boolean(req.body && req.body.notifyReady); res.json({ ok: true, notifyReady: wheel.notify }); });
    app.post(/^(\/api)?\/daily-wheel\/spin$/, (req, res) => {
      const t = now();
      const day = M.istDay(t);
      const st = M.todayState(wheel.rows.filter((x) => x.day === day), { plus: wheel.plus, now: t });
      if (st.nextSeq == null) return res.status(409).json({ ok: false, error: 'no_spins_left', code: 'no_spins_left' });
      const reward = wheel.next || 'c30';
      wheel.calls.push(reward);
      const row = { id: `00000000-0000-4000-8000-${String(900 + wheel.rows.length).padStart(12, '0')}`, user_id: 'me', day, seq: st.nextSeq, reward, odds_version: 1, plus: st.nextSeq > 1, ...M.initialRowFields(reward, t), item_id: reward === 'rare' ? pieces('derin-isilti')[0].id : null, meta: {}, created_at: new Date(t).toISOString(), used_at: null, trial_until: null };
      if (row.status === 'pending') row.status = 'done';
      wheel.rows.unshift(row);
      const out = status();
      res.json({ ok: true, duplicate: false, spin: out.history.find((h) => h.id === row.id), item: row.item_id ? out.items[row.item_id] : null, today: out.today, status: out, balance: 4310 });
    });
  };
}

/** History of the draft: coupon today, 30 yesterday, shield, 15, try-on, 60. */
function draftHistory(t, { today = true } = {}) {
  const day = (n) => M.istDay(t - n * DAY);
  const at = (n, h) => new Date(t - n * DAY - h * 3600000).toISOString();
  const row = (id, n, reward, extra = {}) => ({ id: `00000000-0000-4000-8000-${String(id).padStart(12, '0')}`, user_id: 'me', day: day(n), seq: 1, reward, odds_version: 1, plus: false, amount: M.BY_ID[reward].amount, item_id: null, status: 'done', expires_at: null, used_at: null, trial_until: null, meta: {}, created_at: at(n, 1), ...extra });
  const rows = [
    row(801, 1, 'c30'),
    row(802, 2, 'shd', { status: 'used', expires_at: new Date(t + 20 * DAY).toISOString(), meta: { usedWith: 'Ece' } }),
    row(803, 3, 'c15'),
    row(804, 4, 'try', { status: 'used', item_id: pieces('derin-isilti')[0].id, trial_until: new Date(t - 3 * DAY).toISOString() }),
    row(805, 5, 'c60'),
  ];
  if (today) rows.unshift(row(800, 0, 'cpn', { status: 'ready', amount: 0, expires_at: new Date(t + 47 * 3600000).toISOString(), created_at: new Date(t - 60000).toISOString() }));
  return rows;
}

async function main() {
  if (!fs.existsSync(path.join(dn.DIST, 'index.html'))) {
    log(`FAIL no build at ${dn.DIST}`);
    process.exit(2);
  }
  fs.mkdirSync(OUT, { recursive: true });
  const wheel = { rows: [], plus: false, next: 'cpn', notify: false, calls: [] };
  const b = await dn.boot({ extraApi: shopApi(wheel) });
  let pw;
  try { pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core'); } catch { pw = require('playwright'); }
  const browser = await pw.chromium.launch({ ...(CHROME && fs.existsSync(CHROME) ? { executablePath: CHROME } : {}), headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--lang=tr-TR', '--font-render-hinting=none'] });
  const results = [];
  const harnessErrors = [];
  const record = (id, pass, detail = '') => {
    results.push({ id, pass: Boolean(pass), detail: String(detail || '') });
    log(`${pass ? 'ok  ' : 'FAIL'} - ${id}${detail ? ` (${detail})` : ''}`);
  };
  const evalIn = (page, fn, arg) => page.evaluate(fn, arg).catch((e) => `ERR ${String(e.message).split('\n')[0]}`);
  const waitFor = async (page, fn, arg, ms = 10000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      if ((await evalIn(page, fn, arg)) === true) return true;
      await sleep(120);
    }
    return false;
  };
  const open = async (opts = {}) => {
    b.resetPage();
    const ctx = await dn.makeContext(browser, b, opts);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
    await page.addInitScript(dn.pageHelpers);
    await page.goto(`${ORIGIN}/index.html`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    const ok = await waitFor(page, () => !document.getElementById('boot-splash') && !!document.querySelector('.app-root'), null, 45000);
    if (!ok) throw new Error('app shell did not appear');
    await sleep(1500);
    return { ctx, page, errors };
  };
  const go = async (page, url) => {
    await page.evaluate((u) => { window.history.pushState({}, '', u); window.dispatchEvent(new PopStateEvent('popstate', { state: {} })); }, url);
    await sleep(1200);
  };
  const shot = async (page, name) => {
    await page.mouse.move(2, 600);
    await sleep(300);
    const file = path.join(OUT, `${name}.png`);
    await page.screenshot({ path: file, type: 'png' });
    log('shot', file);
  };
  const click = async (page, sel) => {
    const c = await evalIn(page, (s) => { const el = document.querySelector(s); if (!el) return null; el.scrollIntoView({ block: 'nearest' }); const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel);
    if (!c || typeof c !== 'object') return false;
    await page.mouse.click(c.x, c.y);
    return true;
  };
  const openWheel = (page, tab = 'odds') => evalIn(page, (t) => window.dispatchEvent(new CustomEvent('descall:daily-wheel-open', { detail: { tab: t, at: Date.now() } })), tab);
  const dialogOpen = (page) => waitFor(page, () => Boolean(document.querySelector('[data-testid="daily-wheel"] [data-wheel-stage], [data-testid="daily-wheel"] [data-wheel-history]')), null, 10000);
  const sliceGeometry = (page) => evalIn(page, () => {
    const disc = document.querySelector('[data-testid="daily-wheel"] .dwh-disc');
    if (!disc) return null;
    return [...disc.querySelectorAll(':scope > g > path:nth-child(2)')].length;
  });
  const pointerSlice = (page) => evalIn(page, () => {
    const rot = document.querySelector('[data-testid="daily-wheel"] .dwh-rot');
    const m = /rotate\(([-\d.e]+)deg\)/.exec(rot?.style.transform || '');
    return m ? Number(m[1]) : null;
  });
  const sliceAt = (angle) => {
    const order = M.WHEEL_ORDER;
    let a = 0;
    const pa = (((360 - (angle % 360)) % 360) + 360) % 360;
    for (const id of order) { const a1 = a + M.BY_ID[id].odds * 3.6; if (pa >= a && pa < a1) return id; a = a1; }
    return order[order.length - 1];
  };

  try {
    // ===== desktop dark ======================================================================
    {
      wheel.rows = draftHistory(Date.now(), { today: false });
      wheel.plus = false;
      wheel.next = 'cpn';
      const { ctx, page, errors } = await open({ kind: 'tauri', theme: 'dark' });
      await go(page, '/store');
      const storeOk = await waitFor(page, () => Boolean(document.querySelector('[data-wheel-card]')) && Boolean(document.querySelector('[data-store-today]')), null, 15000);
      const geo = await evalIn(page, () => {
        const card = document.querySelector('[data-wheel-card]')?.getBoundingClientRect();
        const hero = document.querySelector('.dst-hero')?.getBoundingClientRect();
        const row = document.querySelector('[data-wheel-row]');
        const shop = document.querySelector('[data-testid="dnav-shop"]');
        return { card: card && [card.left, card.top, card.width], hero: hero && [hero.right, hero.top], row: row?.getAttribute('data-wheel-row'), rowText: row?.textContent, afterShop: Boolean(shop && row && shop.compareDocumentPosition(row) & 4) };
      });
      record('store:card-beside-hero', storeOk && geo.card && geo.hero && geo.card[0] > geo.hero[0] && Math.abs(geo.card[1] - geo.hero[1]) < 4 && Math.abs(geo.card[2] - 360) < 2, JSON.stringify(geo));
      record('column:row-ready-under-store', geo.row === 'ready' && geo.afterShop && /Hazır/.test(geo.rowText || ''), JSON.stringify(geo));
      await shot(page, 'built-store-dark');
      await page.emulateMedia({ reducedMotion: 'no-preference' });
      await evalIn(page, () => document.documentElement.classList.remove('reduce-motion'));
      await click(page, '[data-wheel-card-open]');
      const opened = await dialogOpen(page);
      const slices = await sliceGeometry(page);
      const odds = await evalIn(page, () => [...document.querySelectorAll('[data-wheel-odd]')].map((r) => Number(r.querySelector('.dwh-p').textContent.replace(/\D/g, ''))));
      record('dialog:opens-from-card', opened);
      record('dialog:8-slices', slices === 8, String(slices));
      record('dialog:odds-sum-100', Array.isArray(odds) && odds.length === 8 && odds.reduce((a, n) => a + n, 0) === 100, JSON.stringify(odds));
      await shot(page, 'built-desktop-ready-dark');
      const t0 = Date.now();
      await click(page, '[data-wheel-spin]');
      await sleep(1500);
      const mid = await pointerSlice(page);
      const landed = await waitFor(page, () => Boolean(document.querySelector('[data-wheel-result].is-on')), null, 10000);
      const took = Date.now() - t0;
      const endAngle = await pointerSlice(page);
      record('spin:moving', typeof mid === 'number' && mid > 360, String(mid));
      record('spin:lands-on-server-slice', landed && sliceAt(endAngle) === 'cpn' && wheel.calls.at(-1) === 'cpn', `${endAngle} -> ${sliceAt(endAngle)}`);
      record('spin:about-5s', took > 5000 && took < 9000, `${took} ms`);
      await shot(page, 'built-desktop-result-dark');
      await click(page, '[data-wheel-ok]');
      await sleep(800);
      const tom = await evalIn(page, () => ({ lock: Boolean(document.querySelector('[data-wheel-lock]')), cd: document.querySelector('.dwh-lockbox-v')?.textContent, notify: Boolean(document.querySelector('[data-wheel-notify]')), btn: document.querySelector('[data-wheel-spin]')?.disabled }));
      record('tomorrow:countdown-and-notify', tom.lock && /^\d\d:\d\d:\d\d$/.test(tom.cd || '') && tom.notify && tom.btn === true, JSON.stringify(tom));
      await click(page, '[data-wheel-tab="history"]');
      await sleep(400);
      await shot(page, 'built-desktop-history-dark');
      await click(page, '[data-wheel-tab="odds"]');
      await sleep(300);
      await shot(page, 'built-desktop-tomorrow-dark');
      await page.keyboard.press('Escape');
      await sleep(600);
      const closed = await evalIn(page, () => !document.querySelector('[data-testid="daily-wheel"]'));
      record('dialog:esc-closes', closed === true);
      await sleep(800);
      const after = await evalIn(page, () => ({ row: document.querySelector('[data-wheel-row]')?.getAttribute('data-wheel-row'), tags: document.querySelectorAll('[data-store-coupon]').length, card: document.querySelector('[data-wheel-card]')?.getAttribute('data-wheel-card') }));
      record('after-spin:row-countdown', after.row === 'wait', JSON.stringify(after));
      record('after-spin:coupon-tags-on-today', after.tags >= 3, JSON.stringify(after));
      await shot(page, 'built-store-coupon-dark');
      await go(page, '/settings/wallet');
      await waitFor(page, () => Boolean(document.querySelector('[data-wheel-wallet-row]')), null, 10000);
      await shot(page, 'built-wallet-dark');
      record('wallet:rows', await evalIn(page, () => Boolean(document.querySelector('[data-wheel-wallet] .dwh-dcrow')) && /400/.test(document.querySelector('[data-wheel-wallet] .dwh-note')?.textContent || '')));
      record('desktop-dark:no-page-errors', !errors.length, errors.join(' | '));
      await ctx.close();
    }

    // ===== desktop light =====================================================================
    {
      wheel.rows = draftHistory(Date.now(), { today: false });
      wheel.plus = false;
      const { ctx, page } = await open({ kind: 'tauri', theme: 'light' });
      await go(page, '/store');
      await waitFor(page, () => Boolean(document.querySelector('[data-wheel-card]')), null, 15000);
      await shot(page, 'built-store-light');
      await openWheel(page);
      await dialogOpen(page);
      await sleep(500);
      await shot(page, 'built-desktop-ready-light');
      await ctx.close();
    }

    // ===== iPhone ============================================================================
    const phone = { kind: 'web', viewport: { width: 393, height: 852 }, device: { isMobile: true, hasTouch: true, userAgent: IPHONE_UA } };
    for (const theme of ['dark', 'light']) {
      wheel.rows = draftHistory(Date.now(), { today: false });
      wheel.plus = false;
      wheel.next = 'rare';
      const { ctx, page, errors } = await open({ ...phone, theme });
      await openWheel(page);
      const ok = await dialogOpen(page);
      await sleep(500);
      record(`phone-${theme}:sheet-opens`, ok);
      await shot(page, `built-phone-ready-${theme}`);
      if (theme === 'dark') {
        const full = await evalIn(page, () => { const r = document.querySelector('.dwh-psheet')?.getBoundingClientRect(); return r && [r.left, r.top, r.width, r.height]; });
        record('phone:full-screen-sheet', Array.isArray(full) && full[0] === 0 && full[1] === 0 && full[2] === 393, JSON.stringify(full));
        await click(page, '[data-wheel-spin]');
        const t0 = Date.now();
        const landed = await waitFor(page, () => Boolean(document.querySelector('[data-wheel-result].is-on')), null, 6000);
        record('phone:reduce-motion-no-spin', landed && Date.now() - t0 < 2500, `${Date.now() - t0} ms`);
        await sleep(600);
        await shot(page, 'built-phone-rare-dark');
        await click(page, '[data-wheel-result] .dwh-acts .dwh-btn:not(.is-pri)');
        await sleep(700);
        await shot(page, 'built-phone-tomorrow-dark');
        await page.keyboard.press('Escape');
        await sleep(400);
        // Descall+: first spin used (coupon), second ready.
        wheel.rows = draftHistory(Date.now(), { today: true });
        wheel.plus = true;
        await evalIn(page, () => window.dispatchEvent(new CustomEvent('descall:shop-inventory-changed')));
        await sleep(300);
        await openWheel(page);
        await dialogOpen(page);
        await waitFor(page, () => Boolean(document.querySelector('.dwh-spinbtn.is-plus')), null, 6000);
        await sleep(400);
        record('phone:plus-second-spin', await evalIn(page, () => Boolean(document.querySelector('.dwh-spinbtn.is-plus'))));
        await shot(page, 'built-phone-plus-dark');
        await click(page, '[data-wheel-tab="history"]');
        await sleep(500);
        await shot(page, 'built-phone-history-dark');
        await page.keyboard.press('Escape');
        await sleep(400);
        wheel.rows = draftHistory(Date.now(), { today: false });
        wheel.plus = false;
        await go(page, '/settings/shop');
        const card = await waitFor(page, () => Boolean(document.querySelector('[data-wheel-card]')), null, 15000);
        record('phone:settings-store-card', card);
        await shot(page, 'built-phone-store-dark');
      }
      record(`phone-${theme}:no-page-errors`, !errors.length, errors.join(' | '));
      await ctx.close();
    }
  } catch (err) {
    harnessErrors.push(String(err && err.stack || err).split('\n').slice(0, 3).join(' '));
  }
  await browser.close().catch(() => {});
  b.server.close();
  const passed = results.filter((r) => r.pass).length;
  if (harnessErrors.length) log(`HARNESS ERRORS\n  - ${harnessErrors.join('\n  - ')}`);
  log(`SUMMARY ${passed}/${results.length} checks passed`);
  process.exit(harnessErrors.length ? 2 : STRICT && passed < results.length ? 1 : 0);
}

main().catch((err) => {
  log(`FAIL ${err && err.stack || err}`);
  process.exit(2);
});
