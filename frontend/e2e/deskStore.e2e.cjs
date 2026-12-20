'use strict';

/**
 * Desktop Store, draft A "Vitrin rafları" (docs/design/desk-store/draft-a.*): functional +
 * visual harness for the full-page store of the new desktop navigation (/store).
 *
 * Reuses the desk nav harness (e2e/deskNav/run.cjs): the Tauri emulation (ELECTRON_BUILD served
 * at https://tauri.localhost with the shipped CSP and the shell shims), the stand-in API (real
 * servers router on a fake Supabase, Socket.IO stand-in, the draft's people and conversations)
 * and the image diff. On top of it this file answers /api/shop2/* with the CURRENT OFFER only,
 * built from the real Market 2.0 catalog rows (backend/lib/shop2/catalogSeed.js): 4 storefront
 * cards (new at the next Istanbul midnight), the 2 rotation sets of the period with their pieces,
 * a closed night market. Countries and the rest of the catalog are never served, and the checks
 * prove the page lists nothing else.
 *
 * Checks (each printed "ok -" / "FAIL -"): Mağaza row opens /store in the main area (rail +
 * column stay, row active), only offer items on screen, no hidden category, no catalog count,
 * no category chips / shelves / Kategoriler, Günün ürünleri = the 4 storefront cards in slot
 * order (4 categories), Envanter opens in the store (not Settings),
 * refresh time shown, Ctrl K focuses the search, arrow keys walk the cards, search "mor kedi" =
 * empty state with suggestions, buy (dialog, balance after, optimistic owned, server call),
 * equip from the owned dialog, insufficient balance (short + Kazan), Esc closes the dialog,
 * rail click leaves the store and Back returns, Alt+ArrowDown still walks the conversations,
 * 1024 px window, iPad (touch, desk nav override) opens the store, web desktop (no desk nav)
 * keeps Mağaza -> /settings/shop and /store -> /settings/shop, iPhone unchanged.
 *
 * Scene "fill" (desk-store-fill draft A "Set panoları", docs/design/desk-store-fill/): the offer
 * of the draft (Derin Işıltı + Kar Feneri, 13 gün 6 sa left, the clock at 17:33 Istanbul, night
 * market closed until 22:00 with 6 cards / 3 flips / up to 60 %): both set panels with their 9
 * pieces, offer only, piece click = buy dialog, Seti incele = set page, Üzerimde dene = set
 * dialog, owned piece state, the closed night strip (gone once the night opens), side by side at
 * 2000 px and stacked at 1440 px, nothing overflows, badge / frame art whole and centred; shots
 * built-a.png / built-a-1440.png (+ built-a-light.png) next to draft-a.png / draft-a-1440.png.
 *
 * Scene "hero" (owner report 20 Dec 2026: with the Günlük çark card beside it the chat preview
 * covered the price row and "Üzerimde dene"): /api/daily-wheel answers a ready spin, the rotation
 * is Kapadokya Şafağı + Kar Feneri, windows 1024 / 1280 / 1440 / 1600 / 1800 / 2000 with the wheel
 * card (dark + light) and 820-2000 without it, both slides each: no try-on card / chat line box
 * touches the eyebrow, title, tagline, price row or buttons, the arrows touch none of them, every
 * button and price piece is topmost at its centre (elementFromPoint), and the bubble's corner
 * ornament is clipped by no overflow / contain / clip-path ancestor and keeps its glow inside the
 * chat card. DESCALL_E2E_HERO_SHOTS=<dir> writes a crop of the hero row per step.
 *
 * Visual: built-a-home-dark.png, built-a-home-light.png, built-a-home-dark-1024.png,
 * built-a-buy-dark.png, built-a-loading-dark.png, built-a-empty-dark.png next to the drafts
 * (--out, default docs/design/desk-store; also built-a-buy-light / buy-chat-light / short-dark /
 * ipad for review), compare-<name>-heat.png (difference painted on a dimmed copy of the built screen) and
 * deskstore-report.json with the difference per region; compare-<name>.png (draft | built) when
 * --out is elsewhere or DESCALL_E2E_SIDE=1.
 *
 * Run from frontend/ (the build is not made here):
 *   ELECTRON_BUILD=1 npx vite build --outDir dist-tauri-e2e
 *   PLAYWRIGHT_CORE=<path to playwright-core> CHROME_PATH=/usr/bin/google-chrome \
 *     node e2e/deskStore.e2e.cjs [--dist=dist-tauri-e2e] [--out=../docs/design/desk-store]
 * Env: DESCALL_E2E_PORT (5382), DESCALL_E2E_STRICT=1 (exit 1 when a check fails),
 *      DESCALL_E2E_SCENES=dark,fill,hero,loading,light,narrow,web,ipad,iphone, DESCALL_E2E_DEBUG=1,
 *      DESCALL_E2E_HERO_SHOTS=<dir> (hero row crops of scene hero).
 */

const fs = require('fs');
const path = require('path');

process.env.DESCALL_E2E_PORT = process.env.DESCALL_E2E_PORT || '5382';
const dn = require('./deskNav/run.cjs');

const FE = path.join(__dirname, '..');
const BK = path.join(FE, 'backend');
const argv = Object.fromEntries(process.argv.slice(2).map((a) => { const [k, v] = a.replace(/^--/, '').split('='); return [k, v ?? true]; }));
const DRAFTS = path.join(FE, '..', 'docs', 'design', 'desk-store');
const OUT = path.resolve(FE, argv.out || process.env.DESCALL_E2E_SHOTS || DRAFTS);
const CHROME = process.env.CHROME_PATH || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : '');
const STRICT = !!process.env.DESCALL_E2E_STRICT;
const DEBUG = !!process.env.DESCALL_E2E_DEBUG;
const SCENES = (process.env.DESCALL_E2E_SCENES || 'dark,fill,hero,loading,light,narrow,web,ipad,iphone').split(',').map((x) => x.trim());
const scene = (n) => SCENES.includes(n);
const { ORIGIN, IPHONE_UA, IPAD_UA, fixtures } = dn;
const log = (...a) => console.log('[deskstore]', ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nowMs = () => (dn.FIXED_NOW == null ? Date.now() : dn.FIXED_NOW);

// Regions of the 1440x900 draft (x0, y0, x1, y1), end exclusive.
const REGIONS = {
  titleBar: [0, 0, 1440, 40],
  nav: [8, 48, 384, 892],
  storeHeader: [400, 52, 1428, 142],
  hero: [412, 150, 1412, 430],
  featured: [412, 440, 1412, 712],
  shelf: [412, 720, 1412, 892],
};
const REGIONS_1024 = { titleBar: [0, 0, 1024, 40], store: [380, 48, 1016, 760] };
// desk-store-fill draft A: 2000 x 1240 (panels side by side) and 1440 x 900 (stacked).
const FILL_DRAFTS = path.join(FE, '..', 'docs', 'design', 'desk-store-fill');
const REGIONS_FILL = { titleBar: [0, 0, 2000, 40], nav: [8, 48, 384, 1232], hero: [412, 150, 1972, 430], today: [412, 440, 1972, 722], boards: [412, 740, 1972, 1124], night: [412, 1136, 1972, 1208] };
const REGIONS_FILL_1440 = { titleBar: [0, 0, 1440, 40], nav: [8, 48, 384, 892], hero: [412, 150, 1412, 430], today: [412, 440, 1412, 722], boards: [412, 740, 1412, 892] };

// ---- the current offer (Market 2.0 rows) ---------------------------------------------------
const catalog = require(path.join(BK, 'lib/shop2/catalogSeed.js')).catalogRows();
const { THEME_BY_KEY } = require(path.join(BK, 'lib/shop2/themes.js'));
const ROW = new Map(catalog.map((r) => [r.sku, r]));
const WHEEL = require(path.join(BK, 'lib/dailyWheel/model.js'));
const itemOf = (sku) => {
  const r = ROW.get(sku);
  if (!r) throw new Error(`no catalog row ${sku}`);
  return { ...r, id: sku };
};
const DAY = 86400000;
/** Next 00:00 Istanbul after `t`. */
const nextIstanbulMidnight = (t) => {
  const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));
  return Date.parse(`${ymd}T00:00:00+03:00`) + DAY;
};

/**
 * Badge / frame art of every card in one store view: whole inside its thumb and centred
 * (owner report 14 Dec 2026: the badge sat low and was cut off at the bottom of the card).
 */
const artFit = (page, view) => page.evaluate((v) => [...document.querySelectorAll(`[data-store-view="${v}"] .dst-thumb`)].flatMap((t) => {
  const art = t.querySelector('.s2-art.is-cat-profile_badge > *, .s2-art.is-cat-avatar_frame > *');
  if (!art) return [];
  const a = t.getBoundingClientRect();
  const c = art.getBoundingClientRect();
  const ok = c.top >= a.top - 1 && c.bottom <= a.bottom + 1 && Math.abs((c.top + c.bottom) / 2 - (a.top + a.bottom) / 2) <= 3;
  return [{ id: t.closest('[data-store-item]')?.getAttribute('data-store-item'), ok, thumb: [a.top, a.bottom].map(Math.round), art: [c.top, c.bottom].map(Math.round) }];
}), view).catch((e) => `ERR ${String(e.message).split('\n')[0]}`);

function buildShop(now) {
  const resetsAt = nextIstanbulMidnight(now);
  // Storefront: today's 4 personal cards (sale, new, sale, sale), 4 different categories.
  const slots = [
    { sku: 's2-theme-kutup-gecesi', off: 0.3, badges: [] },
    { sku: 's2-profile_badge-heartbeat', off: 0, badges: ['new_item'] },
    { sku: 's2-profile_aura-altin-varak', off: 0.25, badges: [] },
    { sku: 's2-banner-altin-hasat', off: 0.25, badges: [] },
  ];
  // Rotation: 2 sets, this period ends in 6 days 4 hours.
  const rotationEnd = now + 6 * DAY + 4 * 3600000;
  const setKeys = ['kar-feneri', 'yildiz-tozu'];
  const pieces = (key) => catalog.filter((r) => r.set_key === key).map((r) => itemOf(r.sku));
  return {
    resetsAt,
    rotationEnd,
    slots,
    setKeys,
    pieces,
    // Everything the store may show: the 4 cards + the pieces of the 2 sets (set pages only).
    offerIds() {
      const ids = new Set(slots.map((s) => s.sku));
      for (const k of setKeys) for (const p of pieces(k)) ids.add(p.id);
      return ids;
    },
  };
}

/** The offer of desk-store-fill draft A, at 17:33 Istanbul on the harness day. */
function buildFillShop(now) {
  const resetsAt = nextIstanbulMidnight(now);
  const slots = [
    { sku: 's2-profile_badge-heartbeat', off: 0, badges: [] },
    { sku: 's2-profile_badge-derin-isilti', off: 80 / 300, badges: ['new_item'] },
    { sku: 's2-profile_badge-guardian', off: 0, badges: [] },
    { sku: 's2-profile_badge-atom', off: 0, badges: [] },
  ];
  const rotationEnd = now + 13 * DAY + 6 * 3600000;
  const setKeys = ['derin-isilti', 'kar-feneri'];
  const pieces = (key) => catalog.filter((r) => r.set_key === key).map((r) => itemOf(r.sku));
  return {
    now,
    resetsAt,
    rotationEnd,
    slots,
    setKeys,
    pieces,
    offerIds() {
      const ids = new Set(slots.map((x) => x.sku));
      for (const k of setKeys) for (const p of pieces(k)) ids.add(p.id);
      return ids;
    },
  };
}
const istanbulAt = (t, hhmm) => {
  const ymd = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));
  return Date.parse(`${ymd}T${hhmm}:00+03:00`);
};

function shopState() {
  return { balance: 4280, earnedToday: 60, owned: new Set(['s2-banner-yildiz-tozu', 's2-profile_color-set-kar-feneri']), equipped: { banner: 's2-banner-yildiz-tozu' }, hang: false, calls: [] };
}

const EQUIP_FIELD = { avatar_frame: 'equippedAvatarFrame', banner: 'equippedBanner', profile_color: 'equippedProfileColor', avatar_effect: 'equippedAvatarEffect', chat_bubble: 'equippedChatBubble', voice_tile: 'equippedVoiceTile', join_sound: 'equippedJoinSound', name_effect: 'equippedNameEffect', profile_aura: 'equippedProfileAura', theme: 'equippedTheme' };

function shopApi(shop, st, world) {
  return (app) => {
    const holdQueue = [];
    const answer = (res, body) => {
      if (st.hang) { holdQueue.push(() => res.json(body)); return; }
      res.json(body);
    };
    st.release = () => { st.hang = false; while (holdQueue.length) holdQueue.shift()(); };
    const setSummary = (key) => {
      const ps = shop.pieces(key);
      const sum = ps.reduce((s, p) => s + p.price_descoin, 0);
      const setPrice = Math.round(sum * 0.75);
      const owned = ps.filter((p) => st.owned.has(p.id));
      const yourPrice = Math.max(0, setPrice - owned.reduce((s, p) => s + Math.round(p.price_descoin * 0.75), 0));
      const theme = THEME_BY_KEY.get(key) || {};
      return {
        key,
        name: theme.name || key,
        palette: theme.palette || [],
        pieceCount: ps.length,
        owned: owned.length,
        sum,
        setPrice,
        yourPrice,
        discountPct: 25,
        endsAt: new Date(shop.rotationEnd).toISOString(),
        startsAt: new Date(shop.rotationEnd - 21 * DAY).toISOString(),
        inRotation: true,
        onSale: true,
        cover: ps.find((p) => p.category === 'banner') || null,
      };
    };
    const me = () => {
      const base = world().me;
      const out = { ...base, descoinBalance: st.balance };
      for (const [cat, sku] of Object.entries(st.equipped)) if (sku && EQUIP_FIELD[cat]) out[EQUIP_FIELD[cat]] = itemOf(sku);
      return out;
    };
    app.get(/\/auth\/me$/, (req, res) => res.json({ user: me() }));
    const r = (p) => new RegExp(`^(/api)?/shop2${p}$`);
    app.get(r('/storefront'), (req, res) => answer(res, {
      storefront: {
        day: new Date(shop.now || nowMs()).toISOString().slice(0, 10),
        serverTime: new Date(shop.now || nowMs()).toISOString(),
        resetsAt: new Date(shop.resetsAt).toISOString(),
        slots: shop.slots.map((s, i) => {
          const it = itemOf(s.sku);
          return { slot: i + 1, item: it, basePrice: it.price_descoin, price: Math.round(it.price_descoin * (1 - s.off)), owned: st.owned.has(s.sku), available: true, badges: s.badges };
        }),
        balance: st.balance,
        earnedToday: st.earnedToday,
        earnCap: 400,
        nightMarket: { open: false },
      },
    }));
    app.get(r('/sets'), (req, res) => answer(res, {
      sets: shop.setKeys.map(setSummary),
      ownedSets: [],
      rotation: { period: 2, periods: 12, startsAt: new Date(shop.rotationEnd - 21 * DAY).toISOString(), endsAt: new Date(shop.rotationEnd).toISOString(), perPeriod: 2, periodDays: 21 },
    }));
    app.get(r('/sets/([a-z0-9-]+)'), (req, res) => {
      const key = req.params[1] || req.path.split('/').pop();
      if (!shop.setKeys.includes(key)) return res.status(404).json({ error: 'not found' });
      const sum = setSummary(key);
      return answer(res, { set: { ...sum, pieces: shop.pieces(key).map((p) => ({ item: p, owned: st.owned.has(p.id), equipped: st.equipped[p.category] === p.id, priceNow: p.price_descoin, mode: 'set' })) } });
    });
    app.get(r('/night-market'), (req, res) => answer(res, st.night || { open: false, cards: [] }));
    app.post(r('/items/([^/]+)/buy'), (req, res) => {
      const id = decodeURIComponent(req.path.split('/').slice(-2)[0]);
      st.calls.push({ kind: 'buy', id, body: req.body });
      const slot = shop.slots.find((s) => s.sku === id);
      if (!slot) return res.status(410).json({ error: 'not_in_storefront', code: 'not_in_storefront' });
      const it = itemOf(id);
      const price = Math.round(it.price_descoin * (1 - slot.off));
      if (st.owned.has(id)) return res.status(409).json({ error: 'owned', code: 'owned' });
      if (st.balance < price) return res.status(402).json({ error: 'Yetersiz DesCoin', code: 'insufficient' });
      st.balance -= price;
      st.owned.add(id);
      if (req.body && req.body.equip) st.equipped[it.category] = id;
      return res.json({ ok: true, balance: st.balance, item: it });
    });
    app.post(r('/sets/([a-z0-9-]+)/buy'), (req, res) => {
      st.calls.push({ kind: 'buySet', path: req.path, body: req.body });
      res.status(409).json({ error: 'price changed', code: 'price_changed' });
    });
    app.post(r('/equip'), (req, res) => {
      const ids = (req.body && req.body.itemIds) || [];
      st.calls.push({ kind: 'equip', ids });
      for (const id of ids) { const it = itemOf(id); st.equipped[it.category] = id; }
      res.json({ ok: true });
    });
    app.post(r('/look'), (req, res) => {
      st.calls.push({ kind: 'look', look: req.body && req.body.look });
      for (const [cat, v] of Object.entries((req.body && req.body.look) || {})) if (v == null) delete st.equipped[cat];
      res.json({ ok: true });
    });
    // Günlük çark: off unless a scene turns it on (st.wheel), so the drafts' 1440 shots keep
    // their full-width hero. On = a ready spin from the real rules (card beside the hero).
    app.get(/^(\/api)?\/daily-wheel$/, (req, res) => {
      if (!st.wheel) return res.json({ ready: false });
      const t = shop.now || nowMs();
      return res.json({ ready: true, odds: WHEEL.oddsPayload(), today: WHEEL.todayState([], { plus: false, now: t }), plus: false, frozen: false, banned: false, history: [], month: null, coupon: null, shields: 0, tries: [], items: {}, settings: { notifyReady: false }, serverTime: new Date(t).toISOString() });
    });
    // The classic catalog must never be read by the store page: record any call.
    app.use(/^(\/api)?\/shop\//, (req, res, next) => { st.calls.push({ kind: 'classic', path: req.path }); next(); });
  };
}

// ---- main ------------------------------------------------------------------------------------
async function main() {
  if (!fs.existsSync(path.join(dn.DIST, 'index.html'))) {
    log(`FAIL no build at ${dn.DIST} (from frontend/: ELECTRON_BUILD=1 npx vite build --outDir dist-tauri-e2e)`);
    process.exit(2);
  }
  fs.mkdirSync(OUT, { recursive: true });
  const shop = buildShop(nowMs());
  const st = shopState();
  let worldRef = null;
  const b = await dn.boot({ extraApi: (app) => shopApi(shop, st, () => worldRef())(app) });
  worldRef = b.world;
  // The cached profile carries the same balance as the storefront (the wallet falls back to it).
  b.world().me.descoinBalance = st.balance;
  let pw;
  try { pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core'); } catch { pw = require('playwright'); }
  const browser = await pw.chromium.launch({ ...(CHROME && fs.existsSync(CHROME) ? { executablePath: CHROME } : {}), headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--lang=tr-TR', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', '--font-render-hinting=none'] });

  const results = [];
  const harnessErrors = [];
  const visuals = {};
  const record = (id, pass, detail = '') => {
    results.push({ id, pass: Boolean(pass), detail: String(detail || '') });
    log(`${pass ? 'ok  ' : 'FAIL'} - ${id}${detail ? ` (${detail})` : ''}`);
  };
  const open = async (opts = {}) => {
    b.resetPage();
    const ctx = await dn.makeContext(browser, b, opts);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
    if (DEBUG) page.on('console', (m) => { if (m.type() === 'error') log('console', m.text().slice(0, 200)); });
    await page.addInitScript(dn.pageHelpers);
    await page.goto(`${ORIGIN}${opts.path || '/index.html'}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    const t0 = Date.now();
    let ready = false;
    while (Date.now() - t0 < 45000) {
      ready = await page.evaluate(() => !document.getElementById('boot-splash') && !!document.querySelector('.app-root') && !!window.__dn).catch(() => false);
      if (ready && b.state.unreadServedAt) break;
      await sleep(150);
    }
    if (!ready) throw new Error(`app shell did not appear (${opts.kind || 'tauri'} ${opts.theme || 'dark'})`);
    await sleep(900);
    b.sendMentions();
    await sleep(1000);
    return { ctx, page, errors };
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
  const go = async (page, url) => {
    await page.evaluate((u) => { window.history.pushState({}, '', u); window.dispatchEvent(new PopStateEvent('popstate', { state: {} })); }, url);
    await sleep(900);
  };
  const pathName = (page) => evalIn(page, () => location.pathname);
  /** Real mouse click on the element `pick` returns (a function body run in the page). */
  const clickEl = async (page, pick, arg, { button = 'left' } = {}) => {
    const c = await page.evaluate(([f, a]) => {
      // eslint-disable-next-line no-new-func
      const el = new Function('arg', `return (${f})(arg);`)(a);
      if (!el) return null;
      el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
      return window.__dn.centre(el);
    }, [pick.toString(), arg]).catch(() => null);
    if (!c) return false;
    await page.mouse.click(c.x, c.y, { button });
    return true;
  };
  const shopRow = () => window.__dn.byLabel(window.__dn.first(['.dnav-home', '.sidebar-secondary.dnav-home', '[data-dnav="home"]']), '^mağaza(\\s|$)');
  const storeReady = (page) => waitFor(page, () => Boolean(document.querySelector('[data-testid="desk-store"] [data-store-hero], [data-testid="desk-store"] [data-store-today]')) && !document.querySelector('[data-store-loading]'), null, 12000);
  const shot = async (page, name) => {
    const file = path.join(OUT, `${name}.png`);
    await page.mouse.move(2, 600);
    await sleep(250);
    await page.screenshot({ path: file, type: 'png' });
    return file;
  };
  const compare = (name, draft, built, regions = REGIONS) => {
    if (!dn.hasPng()) { visuals[name] = { error: 'pngjs not available' }; return; }
    const draftFile = path.join(DRAFTS, draft);
    if (!fs.existsSync(draftFile)) { visuals[name] = { error: `no draft ${draft}` }; return; }
    const d = dn.diffImages(dn.readPng(draftFile), dn.readPng(built), regions);
    // Side-by-side copies are large: written next to the drafts only on request (CI / --out elsewhere always).
    if (OUT !== DRAFTS || process.env.DESCALL_E2E_SIDE) dn.writePng(path.join(OUT, `compare-${name}.png`), d.side);
    dn.writePng(path.join(OUT, `compare-${name}-heat.png`), d.heat);
    visuals[name] = { draft, built: path.basename(built), regions: d.regions };
    log(`visual ${name}: ${Object.entries(d.regions).map(([k, v]) => `${k} ${v.meanDelta}%/${v.pctPixelsOff}%`).join(', ')}`);
  };
  const openStoreFromRow = async (page) => {
    await go(page, '/direct');
    const clicked = await clickEl(page, shopRow);
    await sleep(900);
    const ready = await storeReady(page);
    return { clicked, ready };
  };
  const offerIds = shop.offerIds();
  /** Hero parts that must never cover each other (text + buttons, try-on card, chat line). */
  const heroOverlap = (page) => evalIn(page, () => {
    const box = (el, sel) => { if (!el || !window.__dn.visible(el)) return null; const r = el.getBoundingClientRect(); return { sel, l: r.left, r: r.right, t: r.top, b: r.bottom }; };
    // The price row and the buttons are measured one by one (their rows are wider than what they draw).
    const hero = document.querySelector('.dst-hero');
    const pieces = hero ? [...hero.querySelectorAll('.dst-hero-buy > *, .dst-hero-acts > *')].map((el, i) => box(el, `hero-tx#${i}`)) : [];
    const parts = [...pieces, box(document.querySelector('.dst-hero-look'), '.dst-hero-look'), box(document.querySelector('.dst-hero-chat'), '.dst-hero-chat')].filter(Boolean);
    const hits = [];
    for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
      const a = parts[i]; const c = parts[j];
      if (a.sel.startsWith('hero-tx') && c.sel.startsWith('hero-tx')) continue;
      if (a.l < c.r - 1 && c.l < a.r - 1 && a.t < c.b - 1 && c.t < a.b - 1) hits.push(`${a.sel} x ${c.sel}`);
    }
    return hits;
  });

  try {
    // ===== 1. Tauri dark 1440: open, home, keyboard, search, buy, equip, short =================
    if (scene('dark')) {
      const { ctx, page, errors } = await open({ kind: 'tauri', theme: 'dark' });
      const { clicked, ready } = await openStoreFromRow(page);
      const opened = await evalIn(page, () => {
        const row = window.__dn.byLabel(window.__dn.first(['.dnav-home']), '^mağaza(\\s|$)');
        return {
          url: location.pathname,
          store: Boolean(document.querySelector('.main-panel [data-testid="desk-store"], [data-testid="desk-store"]')),
          rail: Boolean(window.__dn.first(['.dnav-rail'])),
          column: Boolean(window.__dn.first(['.dnav-home'])),
          rowActive: Boolean(row && (row.classList.contains('is-act') || row.getAttribute('aria-current'))),
          settings: Boolean(document.querySelector('.s3-row[data-nav]')),
        };
      });
      record('open:row-opens-store-in-main', clicked && ready && opened.url === '/store' && opened.store && opened.rail && opened.column && !opened.settings, JSON.stringify(opened));
      record('open:row-active', opened.rowActive === true);
      compare('home-dark', 'draft-a-home-dark.png', await shot(page, 'built-a-home-dark'));
      const ov = await heroOverlap(page);
      record('layout:hero-parts-apart', Array.isArray(ov) && !ov.length, Array.isArray(ov) ? ov.join(', ') : ov);

      const listed = await evalIn(page, () => [...document.querySelectorAll('[data-store-item]')].map((el) => el.getAttribute('data-store-item')));
      const outside = Array.isArray(listed) ? [...new Set(listed)].filter((id) => !offerIds.has(id)) : ['ERR'];
      record('offer:only-current-offer', Array.isArray(listed) && listed.length > 0 && !outside.length, `cards ${Array.isArray(listed) ? listed.length : listed}, outside ${outside.join(', ') || 'none'}`);
      record('offer:no-hidden-category', Array.isArray(listed) && !listed.some((id) => /profile_background|profile_title|countries|sound_pack/.test(id)));
      const chips = await evalIn(page, () => ({
        all: (document.querySelector('.dst-cats-row [role="tab"]')?.innerText || '').trim(),
        tabs: [...document.querySelectorAll('.dst-cats-row [role="tab"]')].map((el) => (el.innerText || '').replace(/\s+/g, ' ').trim()),
        cats: [...document.querySelectorAll('[data-store-chip]')].map((el) => el.getAttribute('data-store-chip')),
        refresh: (document.querySelector('[data-store-refresh]')?.innerText || '').trim(),
        wallet: document.querySelector('[data-store-wallet]')?.getAttribute('data-store-wallet'),
        shelves: document.querySelectorAll('[data-store-shelf]').length,
        kategoriler: [...document.querySelectorAll('[data-testid="desk-store"] button')].some((el) => /^Kategoriler$/i.test((el.innerText || '').trim())),
        home: [...document.querySelectorAll('[data-store-view="home"] [data-store-item]')].map((el) => el.getAttribute('data-store-item')),
        today: [...document.querySelectorAll('[data-store-today] [data-store-item]')].map((el) => el.getAttribute('data-store-item')),
      }));
      record('offer:all-chip-has-no-count', chips.all && !/\d/.test(chips.all), JSON.stringify(chips.all));
      // Owner rule (13 Dec): no category chips, shelves or "Kategoriler": only sets, today's 4 and the night market.
      record('offer:no-category-browsing', Array.isArray(chips.cats) && !chips.cats.length && chips.shelves === 0 && chips.kategoriler === false && chips.tabs.length === 2, JSON.stringify({ tabs: chips.tabs, cats: chips.cats, shelves: chips.shelves }));
      const sfIds = shop.slots.map((x) => x.sku);
      record('offer:today-four-cards-in-slot-order', JSON.stringify(chips.today) === JSON.stringify(sfIds), (chips.today || []).join(','));
      const todayCats = (chips.today || []).map((id) => ROW.get(id)?.category);
      record('offer:today-four-categories', todayCats.length === 4 && new Set(todayCats).size === 4, todayCats.join(','));
      // The "4 farklı kategoriden" line only when the 4 cards really are 4 categories (they are here).
      const sub = await evalIn(page, () => document.querySelector('[data-store-today-sub]')?.textContent || '');
      record('offer:today-sub-truthful', /^4 farklı kategoriden/.test(String(sub)), String(sub));
      // A wide window makes wide cards: that is where the badge slid down (owner, 2000 px window).
      const fits = [];
      for (const width of [1440, 2000]) {
        if (width !== 1440) { await page.setViewportSize({ width, height: 900 }); await sleep(600); }
        fits.push({ width, cards: await artFit(page, 'home') });
      }
      await page.setViewportSize({ width: 1440, height: 900 });
      await sleep(600);
      record('cards:today-badge-whole-and-centred', fits.every((f) => Array.isArray(f.cards) && f.cards.length >= 1 && f.cards.every((r) => r.ok)), JSON.stringify(fits));
      record('offer:home-lists-only-today', Array.isArray(chips.home) && chips.home.length === 4 && chips.home.every((id) => sfIds.includes(id)), (chips.home || []).join(','));
      record('offer:refresh-time-shown', /\d/.test(chips.refresh || ''), chips.refresh);
      record('offer:balance-from-storefront', chips.wallet === '4280', chips.wallet);
      record('offer:no-classic-catalog-call', !st.calls.some((c) => c.kind === 'classic'), st.calls.filter((c) => c.kind === 'classic').map((c) => c.path).join(','));

      // -- keyboard: Ctrl K focuses the search; arrows walk a shelf
      // A click on the store title (nothing interactive), then Ctrl K.
      await page.mouse.click(470, 77).catch(() => {});
      await page.keyboard.press('Control+k');
      await sleep(400);
      const focused = await evalIn(page, () => document.activeElement?.hasAttribute('data-store-search') || `${document.activeElement?.tagName}.${document.activeElement?.className}`);
      record('keys:ctrl-k-focuses-search', focused === true, focused === true ? '' : focused);
      await page.keyboard.type('mor kedi', { delay: 30 });
      await sleep(600);
      const empty = await evalIn(page, () => ({ empty: Boolean(document.querySelector('[data-store-empty]')), chips: document.querySelectorAll('[data-store-empty] button').length }));
      record('search:empty-state', empty.empty === true && empty.chips > 0, JSON.stringify(empty));
      compare('empty-dark', 'draft-a-empty-dark.png', await shot(page, 'built-a-empty-dark'));
      await page.keyboard.press('Escape');
      await sleep(300);
      await page.keyboard.type('fener', { delay: 30 });
      await sleep(500);
      const found = await evalIn(page, () => [...document.querySelectorAll('[data-store-view="search"] [data-store-item]')].map((el) => el.getAttribute('data-store-item')));
      record('search:finds-offer-only', Array.isArray(found) && found.length > 0 && found.every((id) => offerIds.has(id)), Array.isArray(found) ? found.join(',') : found);
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await sleep(300);
      const shelfFirst = await evalIn(page, () => {
        const card = document.querySelector('[data-store-today] [data-store-item]');
        if (!card) return null;
        card.focus();
        return card.getAttribute('data-store-item');
      });
      await page.keyboard.press('ArrowRight');
      await sleep(250);
      const shelfNext = await evalIn(page, () => document.activeElement?.getAttribute('data-store-item'));
      record('keys:arrows-walk-shelf', shelfFirst && shelfNext && shelfFirst !== shelfNext, `${shelfFirst} -> ${shelfNext}`);
      const ring = await evalIn(page, () => getComputedStyle(document.activeElement).outlineStyle !== 'none' || getComputedStyle(document.activeElement).boxShadow !== 'none');
      record('keys:focus-ring-visible', ring === true);

      // -- buy (Altın Tarla, storefront card at -25 %)
      const target = 's2-banner-altin-hasat';
      const card = await clickEl(page, (id) => document.querySelector(`[data-store-item="${id}"]`), target);
      await waitFor(page, () => Boolean(document.querySelector('[data-store-dialog]')), null, 4000);
      await sleep(500);
      const dlg = await evalIn(page, () => ({ kind: document.querySelector('[data-store-dialog]')?.getAttribute('data-store-dialog'), bal: document.querySelector('[data-store-balance]')?.getAttribute('data-store-balance'), text: (document.querySelector('[data-store-balance]')?.innerText || '').replace(/\s+/g, ' ') }));
      record('buy:dialog-opens', card && dlg.kind === 'buy' && dlg.bal === 'ok', JSON.stringify(dlg));
      compare('buy-dark', 'draft-a-buy-dark.png', await shot(page, 'built-a-buy-dark'));
      await page.keyboard.press('Escape');
      await sleep(400);
      const closed = await evalIn(page, () => !document.querySelector('[data-store-dialog]'));
      record('keys:esc-closes-dialog', closed === true && (await pathName(page)) === '/store');
      await clickEl(page, (id) => document.querySelector(`[data-store-item="${id}"]`), target);
      await waitFor(page, () => Boolean(document.querySelector('[data-store-confirm]')), null, 4000);
      const balBefore = st.balance;
      await clickEl(page, () => document.querySelector('[data-store-confirm]'));
      await waitFor(page, () => !document.querySelector('[data-store-dialog]'), null, 6000);
      await sleep(800);
      const bought = await evalIn(page, (id) => ({
        wallet: document.querySelector('[data-store-wallet]')?.getAttribute('data-store-wallet'),
        owned: document.querySelector(`[data-store-item="${id}"]`)?.className || '',
        toast: (document.querySelector('.t2')?.innerText || '').replace(/\s+/g, ' '),
      }), target);
      const call = st.calls.find((c) => c.kind === 'buy' && c.id === target);
      record('buy:server-call', Boolean(call) && st.owned.has(target) && st.balance < balBefore, call ? JSON.stringify(call.body) : 'no call');
      record('buy:ui-updates', bought.wallet === String(st.balance) && /Altın Tarla/.test(bought.toast), JSON.stringify(bought));

      // -- owned dialog: bought with "Hemen kuşan" = worn, so Çıkar first, then Kuşan again
      const ownedBtn = async (re) => {
        await clickEl(page, (id) => document.querySelector(`[data-store-item="${id}"]`), target);
        await waitFor(page, () => document.querySelector('[data-store-dialog]')?.getAttribute('data-store-dialog') === 'owned', null, 4000);
        await sleep(300);
        const hit = await clickEl(page, (src) => [...document.querySelectorAll('[data-store-dialog] button')].find((b) => new RegExp(src, 'iu').test((b.innerText || '').trim())), re);
        await sleep(1200);
        return hit;
      };
      const offClicked = await ownedBtn('^çıkar$');
      const off = st.calls.find((c) => c.kind === 'look' && c.look && c.look.banner === null);
      record('equip:owned-dialog-unequips', offClicked && Boolean(off) && !st.equipped.banner, `clicked=${offClicked}, equipped=${st.equipped.banner}`);
      const onClicked = await ownedBtn('^kuşan$');
      const eq = st.calls.find((c) => c.kind === 'equip' && c.ids.includes(target));
      record('equip:owned-dialog-equips', onClicked && Boolean(eq) && st.equipped.banner === target, `clicked=${onClicked}, equipped=${st.equipped.banner}`);
      await page.keyboard.press('Escape');
      await sleep(300);

      // -- insufficient balance
      st.balance = 120;
      await page.evaluate(() => window.dispatchEvent(new CustomEvent('descall:shop2-storefront')));
      await waitFor(page, () => document.querySelector('[data-store-wallet]')?.getAttribute('data-store-wallet') === '120', null, 5000);
      await clickEl(page, () => document.querySelector('[data-store-item="s2-theme-kutup-gecesi"]'));
      await waitFor(page, () => Boolean(document.querySelector('[data-store-dialog]')), null, 4000);
      const short = await evalIn(page, () => ({ bal: document.querySelector('[data-store-balance]')?.getAttribute('data-store-balance'), earn: Boolean(document.querySelector('[data-store-earn]')), confirm: Boolean(document.querySelector('[data-store-confirm]')) }));
      record('buy:insufficient-balance', short.bal === 'short' && short.earn && !short.confirm, JSON.stringify(short));
      await shot(page, 'built-a-short-dark');
      await page.keyboard.press('Escape');
      await sleep(300);
      st.balance = 4280;

      // -- navigation: rail server click leaves, Back returns, Alt+ArrowDown walks the list
      const railClick = await clickEl(page, () => window.__dn.byLabel(window.__dn.first(['.dnav-rail']), '^Kamp Ateşi(,|$)'));
      await sleep(900);
      const left = await pathName(page);
      await page.goBack().catch(() => {});
      await sleep(1000);
      const back = await pathName(page);
      const storeAgain = await waitFor(page, () => Boolean(document.querySelector('[data-testid="desk-store"]')), null, 4000);
      record('nav:rail-leaves-and-back-returns', railClick && /^\/servers\//.test(String(left)) && back === '/store' && storeAgain, `${left} -> ${back}`);
      await page.mouse.click(900, 860).catch(() => {});
      await page.keyboard.press('Alt+ArrowDown');
      await sleep(700);
      const walked = await pathName(page);
      record('keys:alt-down-still-walks-list', /^\/(direct|groups)\//.test(String(walked)), walked);
      const audit = await evalIn(page, dn.tauri.audit);
      record('titlebar:nothing-clickable-under-bar', Array.isArray(audit) && audit.length === 0, Array.isArray(audit) ? audit.slice(0, 3).join(' | ') : audit);
      const csp = await evalIn(page, () => window.__cspViolations);
      if (Array.isArray(csp) && csp.length) harnessErrors.push(`CSP: ${csp.slice(0, 3).join(', ')}`);
      record('page:no-errors', !errors.length, errors.slice(0, 2).join(' | '));

      // -- Envanter opens the inventory in the store itself (owner rule 13 Dec), not Settings
      await go(page, '/store');
      await storeReady(page);
      // Owner report 14 Dec: Envanter first showed "Envanterin boş" before the list arrived.
      // Hold the inventory answer back a moment: the loading view shows, never the empty state.
      let holdInv = true;
      const slowInv = async (route) => { if (holdInv) await sleep(1500); await route.fallback(); };
      await page.route('**/shop/inventory**', slowInv);
      const invClicked = await clickEl(page, () => document.querySelector('[data-store-inventory]'));
      const invOpen = await waitFor(page, () => Boolean(document.querySelector('[data-testid="desk-store"] [data-store-view="inventory"]')), null, 6000);
      await sleep(500);
      const invEarly = await evalIn(page, () => ({ loading: Boolean(document.querySelector('[data-store-view="inventory"] [data-inventory-loading]')), empty: Boolean(document.querySelector('[data-store-view="inventory"] .s2-empty')) }));
      record('inventory:loading-not-empty-first', invEarly.loading === true && invEarly.empty === false, JSON.stringify(invEarly));
      holdInv = false;
      await waitFor(page, () => !document.querySelector('[data-store-view="inventory"] [data-inventory-loading]'), null, 6000);
      await sleep(700);
      const inv = await evalIn(page, () => ({ url: location.pathname, settings: Boolean(document.querySelector('.s3-row[data-nav]')), tabs: document.querySelectorAll('[data-store-view="inventory"] .s2-tabs').length, root: Boolean(document.querySelector('[data-store-view="inventory"] .s2-root.is-only')) }));
      record('inventory:opens-in-store', invClicked && invOpen && inv.url === '/store' && !inv.settings && inv.tabs === 0 && inv.root, JSON.stringify(inv));
      // Owner report 16 Dec: Envanter in the store could not be scrolled. The market panel was a
      // scroll box that never scrolled (no height bound) with overscroll-behavior: contain, so it
      // swallowed the wheel. In the store the page (.dst-scroll) scrolls; the panel only grows.
      const invScroll = await evalIn(page, () => {
        const p = document.querySelector('[data-store-view="inventory"] .shop-panel.is-shop2');
        const sc = document.querySelector('.dst-scroll');
        if (!p || !sc) return { ok: false, why: 'missing' };
        const cs = getComputedStyle(p);
        return { ok: cs.overflowY === 'visible' && cs.overscrollBehaviorY === 'auto' && getComputedStyle(sc).overflowY === 'auto', oy: cs.overflowY, ob: cs.overscrollBehaviorY };
      });
      record('inventory:page-scrolls-not-panel', invScroll.ok === true, JSON.stringify(invScroll));
      // Owner report 14 Dec: the store's button reset took the padding off "Vitrine göz at".
      const invBtn = await evalIn(page, () => {
        const b = document.querySelector('[data-store-view="inventory"] .s2-empty .s2-btn');
        if (!b) return { ok: true, why: 'no empty state (inventory has items)' };
        const cs = getComputedStyle(b);
        return { ok: b.scrollWidth <= b.clientWidth && parseFloat(cs.paddingLeft) >= 10, sw: b.scrollWidth, cw: b.clientWidth, pad: cs.paddingLeft };
      });
      record('inventory:empty-button-fits', invBtn.ok === true, JSON.stringify(invBtn));
      await shot(page, 'built-a-inventory-dark');
      await clickEl(page, () => document.querySelector('.dst-cats-row [role="tab"]'));
      record('inventory:back-to-store', await storeReady(page));
      await ctx.close();
    }

    // ===== 1b. desk-store-fill draft A "Set panoları": set panels + closed night strip ==========
    if (scene('fill')) {
      const fillNow = istanbulAt(nowMs(), '17:33');
      const savedShop = { ...shop };
      const savedOwned = st.owned;
      const savedEquipped = st.equipped;
      Object.assign(shop, buildFillShop(fillNow));
      st.owned = new Set();
      st.equipped = {};
      const nightStart = istanbulAt(fillNow, '22:00');
      const closedNight = { open: false, next: { id: 'auto-fill', startsAt: new Date(nightStart).toISOString(), endsAt: new Date(nightStart + 4 * 3600000).toISOString(), cards: 6, flips: 3, discountMax: 60 }, notify: false };
      st.night = closedNight;
      const fillOffer = shop.offerIds();
      const fillDir = path.resolve(FE, argv.fillOut || FILL_DRAFTS);
      fs.mkdirSync(fillDir, { recursive: true });
      const fillShot = async (page, name) => {
        await evalIn(page, () => { const sc = document.querySelector('.dst-scroll'); if (sc) sc.scrollTop = 0; return true; });
        await page.mouse.move(2, 600);
        await sleep(400);
        const file = path.join(fillDir, `${name}.png`);
        await page.screenshot({ path: file, type: 'png' });
        return file;
      };
      const compareFill = (name, draft, built, regions) => {
        if (!dn.hasPng()) { visuals[name] = { error: 'pngjs not available' }; return; }
        const draftFile = path.join(FILL_DRAFTS, draft);
        if (!fs.existsSync(draftFile)) { visuals[name] = { error: `no draft ${draft}` }; return; }
        const d = dn.diffImages(dn.readPng(draftFile), dn.readPng(built), regions);
        if (process.env.DESCALL_E2E_SIDE) dn.writePng(path.join(fillDir, `compare-${name}.png`), d.side);
        dn.writePng(path.join(fillDir, `compare-${name}-heat.png`), d.heat);
        visuals[name] = { draft: `desk-store-fill/${draft}`, built: path.basename(built), regions: d.regions };
        log(`visual ${name}: ${Object.entries(d.regions).map(([k, v]) => `${k} ${v.meanDelta}%/${v.pctPixelsOff}%`).join(', ')}`);
      };
      const boardsOf = (page) => evalIn(page, () => [...document.querySelectorAll('[data-store-view="home"] [data-store-board]')].map((b) => {
        const r = b.getBoundingClientRect();
        return { key: b.getAttribute('data-store-board'), l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom), pieces: [...b.querySelectorAll('[data-store-piece]')].map((p) => p.getAttribute('data-store-piece')) };
      }));
      /** Boxes that leave their parent: panels / strip outside the store, piece text outside its row, footer outside its panel. */
      const overflowOf = (page) => evalIn(page, () => {
        const bad = [];
        const sc = document.querySelector('.dst-scroll');
        const store = document.querySelector('[data-testid="desk-store"]');
        if (!sc || !store) return ['no store'];
        if (sc.scrollWidth > sc.clientWidth + 1) bad.push(`scroll-x ${sc.scrollWidth}>${sc.clientWidth}`);
        const inner = document.querySelector('[data-store-view="home"]').getBoundingClientRect();
        const out = (el, box, tag) => { const r = el.getBoundingClientRect(); if (r.width && (r.left < box.left - 1 || r.right > box.right + 1 || r.top < box.top - 1 || r.bottom > box.bottom + 1)) bad.push(`${tag} ${Math.round(r.left)}-${Math.round(r.right)} in ${Math.round(box.left)}-${Math.round(box.right)}`); };
        for (const el of document.querySelectorAll('[data-store-board], [data-store-night-closed]')) out(el, inner, el.getAttribute('data-store-board') || 'night');
        for (const b of document.querySelectorAll('[data-store-board]')) {
          const br = b.getBoundingClientRect();
          for (const c of b.querySelectorAll('.dst-board-foot > *, .dst-board-eye, .dst-board-tx h3')) out(c, br, `${b.getAttribute('data-store-board')} ${c.className || c.tagName}`);
        }
        for (const p of document.querySelectorAll('[data-store-piece]')) {
          const pr = p.getBoundingClientRect();
          for (const c of p.querySelectorAll('.dst-pc-art, .dst-pc-nm, .dst-pc-meta > *')) out(c, pr, `${p.getAttribute('data-store-piece')} ${c.className}`);
          const nm = p.querySelector('.dst-pc-nm');
          if (nm && nm.scrollWidth > nm.clientWidth + 1 && !nm.textContent.trim()) bad.push(`${p.getAttribute('data-store-piece')} empty name`);
        }
        const strip = document.querySelector('[data-store-night-closed]');
        if (strip) { const sr = strip.getBoundingClientRect(); for (const c of strip.children) out(c, sr, `night ${c.className}`); }
        return bad.slice(0, 6);
      });
      /** Badge and frame art of the pieces: whole inside the 58 x 44 thumb and centred in it. */
      const pieceArtFit = (page) => evalIn(page, () => [...document.querySelectorAll('[data-store-piece] .dst-pc-art')].flatMap((t) => {
        const art = t.querySelector('.s2-art.is-cat-profile_badge .s2-art-stage > *, .s2-art.is-cat-avatar_frame .s2-art-stage > *');
        if (!art) return [];
        const a = t.getBoundingClientRect();
        const c = art.getBoundingClientRect();
        const ok = c.top >= a.top - 1 && c.bottom <= a.bottom + 1 && c.left >= a.left - 1 && c.right <= a.right + 1
          && Math.abs((c.top + c.bottom) / 2 - (a.top + a.bottom) / 2) <= 3 && Math.abs((c.left + c.right) / 2 - (a.left + a.right) / 2) <= 3;
        return [{ id: t.closest('[data-store-piece]').getAttribute('data-store-piece'), ok, thumb: [a.left, a.top, a.right, a.bottom].map(Math.round), art: [c.left, c.top, c.right, c.bottom].map(Math.round) }];
      }));
      try {
        const { ctx, page, errors } = await open({ kind: 'tauri', theme: 'dark', viewport: { width: 2000, height: 1240 } });
        if (ctx.clock) await ctx.clock.setFixedTime(new Date(fillNow));
        const { ready } = await openStoreFromRow(page);
        const boardsReady = await waitFor(page, () => document.querySelectorAll('[data-store-board] [data-store-piece]').length >= 18, null, 8000);
        await sleep(1500);
        record('fill:store-ready', ready && boardsReady);
        const boards = await boardsOf(page);
        const want = Object.fromEntries(shop.setKeys.map((k) => [k, shop.pieces(k).map((p) => p.id).sort()]));
        record('fill:two-set-panels-nine-pieces', Array.isArray(boards) && boards.length === 2 && boards.map((b) => b.key).join(',') === shop.setKeys.join(',') && boards.every((b) => b.pieces.length === 9 && JSON.stringify([...b.pieces].sort()) === JSON.stringify(want[b.key])), JSON.stringify(Array.isArray(boards) ? boards.map((b) => [b.key, b.pieces.length]) : boards));
        const allPieces = Array.isArray(boards) ? boards.flatMap((b) => b.pieces) : [];
        record('fill:pieces-only-offer', allPieces.length === 18 && allPieces.every((id) => fillOffer.has(id)), allPieces.filter((id) => !fillOffer.has(id)).join(',') || `${allPieces.length} pieces`);
        record('fill:side-by-side-2000', Array.isArray(boards) && boards.length === 2 && Math.abs(boards[0].t - boards[1].t) <= 1 && boards[1].l >= boards[0].r, JSON.stringify(boards && boards.map && boards.map((b) => [b.l, b.t, b.r, b.b])));
        const head = await evalIn(page, () => ({
          title: (document.querySelector('#dst-boards-h')?.textContent || '').trim(),
          sub: (document.querySelector('.dst-boards-sub')?.textContent || '').trim(),
          ends: (document.querySelector('[data-store-boards-ends]')?.textContent || '').replace(/\s+/g, ' ').trim(),
          // The hero shares its row with the daily wheel card (.dwh-herorow).
          order: [...document.querySelectorAll('[data-store-view="home"] > *')].map((el) => (el.hasAttribute('data-store-hero') || el.querySelector(':scope > [data-store-hero]') ? 'hero' : el.hasAttribute('data-store-today') ? 'today' : el.hasAttribute('data-store-boards') ? 'boards' : el.hasAttribute('data-store-night-closed') ? 'night' : el.tagName)),
          panel: [...document.querySelectorAll('[data-store-board="derin-isilti"] .dst-board-eye, [data-store-board="derin-isilti"] .dst-board-tx h3, [data-store-board="derin-isilti"] .dst-board-foot')].map((el) => (el.innerText || '').replace(/\s+/g, ' ').trim()),
        }));
        record('fill:section-head', head.title === 'Bu dönemin setleri' && /^2 set · 18 parça, hepsi tek tek de satışta$/.test(head.sub) && /13 gün 6 sa sonra yeni setler/.test(head.ends), JSON.stringify(head));
        record('fill:home-order', JSON.stringify(head.order) === JSON.stringify(['hero', 'today', 'boards', 'night']), JSON.stringify(head.order));
        record('fill:panel-parts', /^SET 9 parça 13 gün 6 sa kaldı$/.test(head.panel[0] || '') && head.panel[1] === 'Derin Işıltı' && /%25 set indirimi/.test(head.panel[2] || '') && /Üzerimde dene/.test(head.panel[2] || '') && /Seti incele/.test(head.panel[2] || ''), JSON.stringify(head.panel));
        const strip = await evalIn(page, () => (document.querySelector('[data-store-night-closed]')?.innerText || '').replace(/\s+/g, ' ').trim());
        record('fill:night-strip-closed', /Gece pazarı 22:00'de açılır/.test(strip) && /Bu gece 22:00 - 02:00 · 6 kapalı kart, 3 açma hakkı, %60'a varan gizli indirim\. Kartlar sadece sana özel\./.test(strip) && /4 sa 27 dk/.test(strip) && String(strip).toLocaleLowerCase('tr').includes('açılmasına'), strip);
        const ov = await overflowOf(page);
        record('fill:no-overflow-2000', Array.isArray(ov) && !ov.length, Array.isArray(ov) ? ov.join(' | ') : ov);
        const fit = await pieceArtFit(page);
        record('fill:piece-art-whole-and-centred', Array.isArray(fit) && fit.length >= 4 && fit.every((r) => r.ok), JSON.stringify(Array.isArray(fit) ? fit.filter((r) => !r.ok).slice(0, 3) : fit));
        compareFill('fill-2000', 'draft-a.png', await fillShot(page, 'built-a'), REGIONS_FILL);

        // Piece -> buy dialog for that piece; Seti incele -> set page; Üzerimde dene -> set dialog.
        const piece = 's2-avatar_frame-derin-isilti';
        await clickEl(page, (id) => document.querySelector(`[data-store-board] [data-store-piece="${id}"]`), piece);
        const pDlg = await waitFor(page, () => document.querySelector('[data-store-dialog]')?.getAttribute('data-store-dialog') === 'buy', null, 4000);
        const pName = await evalIn(page, () => (document.querySelector('[data-store-dialog]')?.innerText || '').replace(/\s+/g, ' ').slice(0, 160));
        record('fill:piece-opens-buy-dialog', pDlg && /Denizanası Halkası/.test(String(pName)), pName);
        await sleep(500);
        await page.keyboard.press('Escape');
        await sleep(400);
        await clickEl(page, () => document.querySelector('[data-store-board="derin-isilti"] [data-store-board-try]'));
        const tDlg = await waitFor(page, () => document.querySelector('[data-store-dialog]')?.getAttribute('data-store-dialog') === 'set', null, 4000);
        record('fill:try-opens-set-dialog', tDlg);
        // Owner report 16 Dec: sounds could not be heard in the store. The set dialog carries the
        // set's join sound player, a join sound piece's dialog too, and pressing it really plays.
        record('fill:set-dialog-sound-player', await waitFor(page, () => Boolean(document.querySelector('[data-store-dialog="set"] [data-store-sound] .js2-play')), null, 3000));
        await sleep(300);
        await page.keyboard.press('Escape');
        await sleep(400);
        await page.evaluate(() => {
          window.__plays = [];
          if (!HTMLMediaElement.prototype.__dstOrigPlay) {
            HTMLMediaElement.prototype.__dstOrigPlay = HTMLMediaElement.prototype.play;
            HTMLMediaElement.prototype.play = function play() { window.__plays.push(this.currentSrc || this.src || ''); return Promise.resolve(); };
          }
        });
        const soundPiece = await clickEl(page, () => document.querySelector('[data-store-board] [data-store-piece^="s2-join_sound"]'));
        const sDlg = await waitFor(page, () => Boolean(document.querySelector('[data-store-dialog] [data-store-sound] .js2-play')), null, 4000);
        if (sDlg) await clickEl(page, () => document.querySelector('[data-store-dialog] [data-store-sound] .js2-play'));
        const played = sDlg ? await waitFor(page, () => (window.__plays || []).length > 0, null, 6000) : false;
        record('fill:join-sound-plays', soundPiece && sDlg && played, JSON.stringify(await evalIn(page, () => window.__plays)));
        await page.evaluate(() => { const o = HTMLMediaElement.prototype.__dstOrigPlay; if (o) { HTMLMediaElement.prototype.play = o; delete HTMLMediaElement.prototype.__dstOrigPlay; } });
        await page.keyboard.press('Escape');
        await sleep(400);
        await clickEl(page, () => document.querySelector('[data-store-board="kar-feneri"] [data-store-board-inspect]'));
        const setPage = await waitFor(page, () => Boolean(document.querySelector('[data-store-view="set:kar-feneri"]')), null, 4000);
        record('fill:inspect-opens-set-page', setPage);
        await clickEl(page, () => document.querySelector('.dst-cats-row [role="tab"]'));
        await waitFor(page, () => Boolean(document.querySelector('[data-store-board]')), null, 4000);

        // Owned piece: the panel shows the owned state instead of the price.
        st.owned.add('s2-banner-kar-feneri');
        await page.evaluate(() => window.dispatchEvent(new CustomEvent('descall:shop2-storefront')));
        const ownedOk = await waitFor(page, () => {
          const p = document.querySelector('[data-store-board] [data-store-piece="s2-banner-kar-feneri"]');
          return Boolean(p) && /, Sende$/.test(p.getAttribute('aria-label') || '') && !p.querySelector('.dst-price') && /Sende/.test(p.innerText || '');
        }, null, 5000);
        record('fill:owned-piece-state', ownedOk);
        st.owned.delete('s2-banner-kar-feneri');

        // 1440 x 900: panels stacked, nothing overflows.
        await page.setViewportSize({ width: 1440, height: 900 });
        await page.evaluate(() => window.dispatchEvent(new CustomEvent('descall:shop2-storefront')));
        await sleep(1200);
        const stacked = await boardsOf(page);
        record('fill:stacked-1440', Array.isArray(stacked) && stacked.length === 2 && stacked[1].t >= stacked[0].b && Math.abs(stacked[0].l - stacked[1].l) <= 1, JSON.stringify(stacked && stacked.map && stacked.map((b) => [b.l, b.t, b.r, b.b])));
        const ov2 = await overflowOf(page);
        record('fill:no-overflow-1440', Array.isArray(ov2) && !ov2.length, Array.isArray(ov2) ? ov2.join(' | ') : ov2);
        const fit2 = await pieceArtFit(page);
        record('fill:piece-art-whole-and-centred-1440', Array.isArray(fit2) && fit2.length >= 4 && fit2.every((r) => r.ok), JSON.stringify(Array.isArray(fit2) ? fit2.filter((r) => !r.ok).slice(0, 3) : fit2));
        compareFill('fill-1440', 'draft-a-1440.png', await fillShot(page, 'built-a-1440'), REGIONS_FILL_1440);

        // The night opens: the strip gives way to the open night section.
        st.night = { open: true, eligible: true, night: { id: 'auto-fill', startsAt: new Date(fillNow - 60000).toISOString(), endsAt: new Date(fillNow + 3 * 3600000).toISOString() }, flips: { total: 3, used: 0, left: 3, coOpenBonus: 0 }, keepMax: 2, cards: [0, 1, 2, 3, 4, 5].map((index) => ({ index, flipped: false, hint: 'banner' })), savings: 0, log: [], notify: false, next: null };
        await page.evaluate(() => window.dispatchEvent(new CustomEvent('descall:shop2-storefront')));
        const opened = await waitFor(page, () => !document.querySelector('[data-store-night-closed]') && Boolean(document.querySelector('[data-store-night]')), null, 5000);
        record('fill:strip-hides-when-night-open', opened);
        record('fill:page-no-errors', !errors.length, errors.slice(0, 2).join(' | '));
        await ctx.close();

        // Light theme at 2000 px (review shot).
        st.night = closedNight;
        const lt = await open({ kind: 'tauri', theme: 'light', viewport: { width: 2000, height: 1240 } });
        if (lt.ctx.clock) await lt.ctx.clock.setFixedTime(new Date(fillNow));
        const ltReady = await openStoreFromRow(lt.page);
        await waitFor(lt.page, () => document.querySelectorAll('[data-store-board] [data-store-piece]').length >= 18, null, 8000);
        await sleep(1500);
        const ltInk = await evalIn(lt.page, () => getComputedStyle(document.querySelector('.dst-pc-nm')).color);
        record('fill:light-panels', ltReady.ready && /\b(10|22|28), (12|26|32), (22|42|48)\b/.test(String(ltInk)), String(ltInk));
        await fillShot(lt.page, 'built-a-light');
        await lt.ctx.close();
      } finally {
        Object.assign(shop, savedShop);
        delete shop.now;
        st.owned = savedOwned;
        st.equipped = savedEquipped;
        st.night = null;
      }
    }

    // ===== 1c. Hero geometry with the Günlük çark card beside it ===============================
    // Owner report 20 Dec 2026 (Tauri, Kapadokya Şafağı): the hero shares its row with the 360 px
    // wheel card, the chat preview covered the price row and "Üzerimde dene", and the bubble's
    // balloon ornament was cut off. Every width x both sets x dark / light, wheel on and off.
    if (scene('hero')) {
      const savedShop = { ...shop };
      const heroShop = buildShop(nowMs());
      Object.assign(shop, heroShop, { setKeys: ['kapadokya-safagi', 'kar-feneri'] });
      const heroShots = process.env.DESCALL_E2E_HERO_SHOTS ? path.resolve(process.env.DESCALL_E2E_HERO_SHOTS) : '';
      if (heroShots) fs.mkdirSync(heroShots, { recursive: true });
      /** Problems of the hero at its current width (empty = fine). */
      const heroGeometry = (page) => evalIn(page, () => {
        const vis = (el) => Boolean(el) && window.__dn.visible(el);
        const rect = (el) => el.getBoundingClientRect();
        const name = (el) => (el.className && typeof el.className === 'string' ? `.${el.className.trim().split(/\s+/).join('.')}` : el.tagName.toLowerCase());
        const hit = (a, c) => a.left < c.right - 0.5 && c.left < a.right - 0.5 && a.top < c.bottom - 0.5 && c.top < a.bottom - 0.5;
        const hero = document.querySelector('.dst-hero');
        if (!hero) return { problems: ['no hero'] };
        const hr = rect(hero);
        const problems = [];
        const text = [...hero.querySelectorAll('.dst-eyebrow, .dst-hero-tx h2, .dst-hero-tx p, .dst-hero-buy > *, .dst-hero-acts > *')].filter(vis);
        const look = hero.querySelector('.dst-hero-look');
        const chat = hero.querySelector('.dst-hero-chat');
        const nav = hero.querySelector('.dst-hero-nav');
        const previews = [look, chat].filter(vis);
        for (const pv of previews) {
          const pr = rect(pv);
          for (const t of text) if (hit(pr, rect(t))) problems.push(`${name(pv)} covers ${name(t)}`);
          if (pr.left < hr.left - 0.5 || pr.right > hr.right + 0.5 || pr.top < hr.top - 0.5 || pr.bottom > hr.bottom + 0.5) problems.push(`${name(pv)} outside the hero`);
        }
        if (previews.length === 2 && hit(rect(look), rect(chat))) problems.push('chat x look');
        if (vis(nav)) {
          const nr = rect(nav);
          for (const t of [...text, ...previews]) if (hit(nr, rect(t))) problems.push(`nav x ${name(t)}`);
        }
        // Buttons and the price row are what the pointer reaches at their centre.
        for (const el of [...hero.querySelectorAll('.dst-hero-acts > button, .dst-hero-nav button, .dst-hero-buy > *')].filter(vis)) {
          const r = rect(el);
          const top = document.elementFromPoint((r.left + r.right) / 2, (r.top + r.bottom) / 2);
          if (!top || !(top === el || el.contains(top))) problems.push(`${name(el)} under ${top ? name(top) : 'nothing'}`);
        }
        // Cosmetic bubble ornaments (::after / ::before outside the bubble) are never clipped.
        const ornaments = [];
        for (const b of [...hero.querySelectorAll('.cosmetic-chat-bubble')].filter(vis)) {
          const br = rect(b);
          for (const pseudo of ['::after', '::before']) {
            const cs = getComputedStyle(b, pseudo);
            if (!cs.content || cs.content === 'none' || cs.display === 'none' || cs.position !== 'absolute') continue;
            const w = parseFloat(cs.width); const h = parseFloat(cs.height);
            if (!(w > 0 && h > 0)) continue;
            const padW = b.clientWidth; const padH = b.clientHeight;
            const num = (v) => (/px$/.test(v) ? parseFloat(v) : NaN);
            let x = num(cs.left); if (!Number.isFinite(x)) x = padW - num(cs.right) - w;
            let y = num(cs.top); if (!Number.isFinite(y)) y = padH - num(cs.bottom) - h;
            if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
            const o = { left: br.left + b.clientLeft + x, top: br.top + b.clientTop + y };
            o.right = o.left + w; o.bottom = o.top + h;
            // Only ornaments that reach outside the bubble can be cut by something around it.
            if (o.left >= br.left && o.right <= br.right && o.top >= br.top && o.bottom <= br.bottom) continue;
            ornaments.push(pseudo);
            for (let a = b.parentElement; a && a !== document.documentElement; a = a.parentElement) {
              const as = getComputedStyle(a);
              const clips = as.overflowX !== 'visible' || as.overflowY !== 'visible' || /paint|strict|content/.test(as.contain) || as.clipPath !== 'none';
              if (!clips) continue;
              const ar = rect(a);
              const c = { left: ar.left + a.clientLeft, top: ar.top + a.clientTop };
              c.right = c.left + a.clientWidth; c.bottom = c.top + a.clientHeight;
              if (o.left < c.left - 0.5 || o.right > c.right + 0.5 || o.top < c.top - 0.5 || o.bottom > c.bottom + 0.5) problems.push(`ornament ${pseudo} clipped by ${name(a)}`);
            }
            if (vis(look) && hit(o, rect(look))) problems.push(`ornament ${pseudo} under the try-on card`);
            // The chat card is the visible box around it: the ornament and its ~4 px glow stay inside.
            const card = b.closest('.dst-hero-chat');
            if (card) {
              const cr = rect(card);
              if (o.left - 4 < cr.left || o.right + 4 > cr.right || o.top - 4 < cr.top || o.bottom + 4 > cr.bottom) problems.push(`ornament ${pseudo} at the chat card edge (${Math.round(cr.right - o.right)} px right, ${Math.round(o.top - cr.top)} px top)`);
            }
          }
        }
        return {
          problems,
          heroW: Math.round(hr.width),
          chat: vis(chat),
          look: vis(look),
          wheel: Boolean(document.querySelector('[data-wheel-card]')),
          set: hero.getAttribute('data-store-hero'),
          ornaments,
        };
      });
      const runHero = async (theme, wheel) => {
        st.wheel = wheel;
        const { ctx, page, errors } = await open({ kind: 'tauri', theme, viewport: { width: 1440, height: 900 } });
        const { ready } = await openStoreFromRow(page);
        const dressed = await waitFor(page, (w) => Boolean(document.querySelector('.dst-hero-look')) && Boolean(document.querySelector('[data-wheel-card]')) === w, wheel, 10000);
        record(`hero:${theme}-${wheel ? 'wheel' : 'nowheel'}-ready`, ready && dressed);
        let chatSeen = false;
        let ornamentSeen = false;
        for (const width of wheel ? [1024, 1280, 1440, 1600, 1800, 2000] : [820, 1024, 1280, 1440, 2000]) {
          await page.setViewportSize({ width, height: 900 });
          await sleep(700);
          for (let i = 0; i < shop.setKeys.length; i++) {
            if (i > 0) { await clickEl(page, () => document.querySelector('.dst-hero-nav .dst-round:last-child')); await sleep(700); }
            await waitFor(page, () => Boolean(document.querySelector('.dst-hero-look')), null, 4000);
            await page.mouse.move(2, 600);
            const g = await heroGeometry(page);
            const ok = g && Array.isArray(g.problems) && !g.problems.length && (!wheel || width < 1280 || g.wheel);
            chatSeen = chatSeen || Boolean(g && g.chat);
            ornamentSeen = ornamentSeen || Boolean(g && g.ornaments && g.ornaments.length);
            record(`hero:${theme}-${wheel ? 'wheel' : 'nowheel'}-${width}-${g && g.set}`, ok, JSON.stringify(g));
            if (heroShots) await page.screenshot({ path: path.join(heroShots, `hero-${theme}-${wheel ? 'wheel' : 'nowheel'}-${width}-${i}.png`), clip: await page.evaluate(() => { const r = document.querySelector('.dwh-herorow').getBoundingClientRect(); return { x: Math.max(0, r.left - 8), y: Math.max(0, r.top - 8), width: r.width + 16, height: r.height + 16 }; }) });
          }
          // Back to the first set for the next width.
          await clickEl(page, () => document.querySelector('.dst-hero-nav .dst-round:last-child'));
          await sleep(500);
        }
        // The chat preview still shows where there is room (wide window), with its ornament.
        record(`hero:${theme}-${wheel ? 'wheel' : 'nowheel'}-chat-shown-somewhere`, chatSeen);
        if (theme === 'dark' && wheel) record('hero:kapadokya-ornament-measured', ornamentSeen);
        record(`hero:${theme}-${wheel ? 'wheel' : 'nowheel'}-no-errors`, !errors.length, errors.slice(0, 2).join(' | '));
        await ctx.close();
      };
      try {
        await runHero('dark', true);
        await runHero('light', true);
        await runHero('dark', false);
      } finally {
        Object.assign(shop, savedShop);
        st.wheel = false;
      }
    }

    // ===== 2. Loading state =====================================================================
    if (scene('loading')) {
      const { ctx, page } = await open({ kind: 'tauri', theme: 'dark' });
      st.hang = true;
      await clickEl(page, shopRow);
      const loading = await waitFor(page, () => Boolean(document.querySelector('[data-store-loading]')), null, 5000);
      await sleep(600);
      record('state:loading-skeleton', loading);
      compare('loading-dark', 'draft-a-loading-dark.png', await shot(page, 'built-a-loading-dark'));
      st.release();
      record('state:loads-after-wait', await storeReady(page));
      await ctx.close();
    }

    // ===== 3. Light theme =======================================================================
    if (scene('light')) {
      const { ctx, page } = await open({ kind: 'tauri', theme: 'light' });
      const { ready } = await openStoreFromRow(page);
      record('light:store-ready', ready);
      compare('home-light', 'draft-a-home-light.png', await shot(page, 'built-a-home-light'));
      // The buy dialog in the light theme (no draft of its own: checked by eye).
      await clickEl(page, () => document.querySelector('[data-store-item="s2-profile_aura-altin-varak"]'));
      const lightDlg = await waitFor(page, () => Boolean(document.querySelector('[data-store-dialog="buy"]')), null, 4000);
      await sleep(500);
      record('light:buy-dialog', lightDlg);
      await shot(page, 'built-a-buy-light');
      await page.keyboard.press('Escape');
      await sleep(400);
      // Set pieces live on the set pages (Setler), not on the home page.
      await clickEl(page, () => [...document.querySelectorAll('.dst-cats-row [role="tab"]')].find((el) => /^Setler/.test((el.innerText || '').trim())));
      await waitFor(page, () => Boolean(document.querySelector('[data-store-view="sets"] [data-store-item="s2-chat_bubble-set-kar-feneri"]')), null, 4000);
      await sleep(400);
      // Badges and frames sit whole and centred in their thumb (owner report 14 Dec: the badge
      // was pushed down and cut off at the bottom of the card).
      const fit = await artFit(page, 'sets');
      record('cards:set-badge-frame-whole-and-centred', Array.isArray(fit) && fit.length >= 2 && fit.every((r) => r.ok), JSON.stringify(fit));
      await clickEl(page, () => document.querySelector('[data-store-item="s2-chat_bubble-set-kar-feneri"]'));
      const chatDlg = await waitFor(page, () => Boolean(document.querySelector('[data-store-dialog="buy"] .dst-pv-stage .s2-msg')), null, 4000);
      await sleep(500);
      const ink = await evalIn(page, () => getComputedStyle(document.querySelector('.dst-pv-stage .s2-msg') || document.body).color);
      record('light:chat-preview-readable', chatDlg && /255, 255, 255/.test(String(ink)), String(ink));
      // Owner report 14 Dec: in the dialog's small thumb the chat bubble ran past the right edge.
      const thumbFit = await evalIn(page, () => {
        const th = document.querySelector('[data-store-dialog] .dst-it .dst-thumb');
        const b = th?.querySelector('.message-bubble');
        if (!th || !b) return { ok: false, why: 'no thumb / bubble' };
        const t = th.getBoundingClientRect();
        const r = b.getBoundingClientRect();
        const ok = r.left >= t.left - 0.5 && r.right <= t.right + 0.5 && r.top >= t.top - 0.5 && r.bottom <= t.bottom + 0.5;
        return { ok, thumb: [t.left, t.top, t.right, t.bottom].map(Math.round), bubble: [r.left, r.top, r.right, r.bottom].map(Math.round) };
      });
      record('light:dialog-thumb-bubble-whole', thumbFit.ok === true, JSON.stringify(thumbFit));
      await shot(page, 'built-a-buy-chat-light');
      await page.keyboard.press('Escape');
      await ctx.close();
    }

    // ===== 4. 1024 px window ===================================================================
    if (scene('narrow')) {
      const { ctx, page } = await open({ kind: 'tauri', theme: 'dark', viewport: { width: 1024, height: 768 } });
      const { ready } = await openStoreFromRow(page);
      const fit = await evalIn(page, () => {
        const s = document.querySelector('[data-testid="desk-store"]');
        const r = s ? s.getBoundingClientRect() : null;
        const over = [...document.querySelectorAll('.dst-top > *')].filter((el) => { const b = el.getBoundingClientRect(); return b.width > 0 && (b.right > (r ? r.right + 1 : innerWidth)); }).length;
        return { right: r && Math.round(r.right), width: innerWidth, overflowX: s ? s.scrollWidth > s.clientWidth + 1 : null, over };
      });
      record('narrow:store-fits-1024', ready && fit.right <= 1024 && fit.overflowX === false && fit.over === 0, JSON.stringify(fit));
      const ovn = await heroOverlap(page);
      record('narrow:hero-parts-apart', Array.isArray(ovn) && !ovn.length, Array.isArray(ovn) ? ovn.join(', ') : ovn);
      compare('home-dark-1024', 'draft-a-home-dark-1024.png', await shot(page, 'built-a-home-dark-1024'), REGIONS_1024);
      await ctx.close();
    }

    // ===== 5. Web desktop (no desk nav): Mağaza keeps opening Settings > Mağaza ================
    if (scene('web')) {
      const { ctx, page } = await open({ kind: 'web', theme: 'dark' });
      const on = await evalIn(page, () => document.documentElement.classList.contains('desknav'));
      await go(page, '/store');
      await sleep(800);
      const r = await evalIn(page, () => ({ url: location.pathname, store: Boolean(document.querySelector('[data-testid="desk-store"]')) }));
      record('web:store-url-goes-to-settings-shop', on === false && /\/settings\/shop/.test(r.url) && !r.store, JSON.stringify({ desknav: on, ...r }));
      await ctx.close();
    }

    // ===== 6. iPad (touch, desk nav override): store opens ======================================
    if (scene('ipad')) {
      const { ctx, page } = await open({ kind: 'web', theme: 'dark', viewport: { width: 1180, height: 820 }, device: { isMobile: true, hasTouch: true, userAgent: IPAD_UA }, deskNavOverride: '1' });
      await go(page, '/direct');
      const c = await page.evaluate((f) => {
        // eslint-disable-next-line no-new-func
        const el = new Function(`return (${f})();`)();
        return el ? window.__dn.centre(el) : null;
      }, shopRow.toString()).catch(() => null);
      if (c) await page.touchscreen.tap(c.x, c.y);
      await sleep(900);
      const ready = await storeReady(page);
      const url = await pathName(page);
      record('ipad:row-opens-store', Boolean(c) && ready && url === '/store', `url=${url}`);
      const ovi = await heroOverlap(page);
      record('ipad:hero-parts-apart', Array.isArray(ovi) && !ovi.length, Array.isArray(ovi) ? ovi.join(', ') : ovi);
      await shot(page, 'built-a-ipad');
      await ctx.close();
    }

    // ===== 7. iPhone: unchanged ================================================================
    if (scene('iphone')) {
      const { ctx, page } = await open({ kind: 'web', theme: 'dark', viewport: { width: 390, height: 844 }, device: { isMobile: true, hasTouch: true, userAgent: IPHONE_UA } });
      await go(page, '/store');
      await sleep(900);
      const r = await evalIn(page, () => ({ url: location.pathname, desknav: document.documentElement.classList.contains('desknav'), store: Boolean(document.querySelector('[data-testid="desk-store"]')) }));
      record('iphone:unchanged', !r.desknav && !r.store && r.url !== '/store', JSON.stringify(r));
      await ctx.close();
    }
  } catch (err) {
    harnessErrors.push(String(err && err.stack || err).split('\n').slice(0, 3).join(' '));
  }

  await browser.close().catch(() => {});
  b.server.close();
  const passed = results.filter((r) => r.pass).length;
  const report = { generatedAt: new Date().toISOString(), dist: path.relative(FE, dn.DIST), regions: REGIONS, visuals, checks: results, summary: { passed, total: results.length, harnessErrors } };
  fs.writeFileSync(path.join(OUT, 'deskstore-report.json'), `${JSON.stringify(report, null, 2)}\n`);
  if (harnessErrors.length) log(`HARNESS ERRORS\n  - ${harnessErrors.join('\n  - ')}`);
  log(`SUMMARY ${passed}/${results.length} checks passed`);
  process.exit(harnessErrors.length ? 2 : STRICT && passed < results.length ? 1 : 0);
}

main().catch((err) => {
  log(`FAIL ${err && err.stack || err}`);
  process.exit(2);
});
