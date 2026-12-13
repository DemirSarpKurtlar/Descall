'use strict';

/**
 * Wallet history drawer (Settings > Cüzdan ve kazanç > "Tümü", or a receipt) in the desktop
 * app, Tauri emulation like e2e/tauriShop.e2e.cjs: the ELECTRON_BUILD=1 build served at
 * https://tauri.localhost with the tauri.conf.json CSP and the shell shims, the API answered
 * by a mock with ledger rows of every kind. Owner screenshots (Dec 2026, Tauri, pink theme):
 * the header sat under the 40 px title bar, a 2 px brand line ran down the drawer's left edge,
 * the drawer was a flat grey slab, every row had the same icon, the detail line was cut.
 *
 * Checks, on the pink (sakura), default dark and light themes:
 *   - opened by real clicks; the header (icon, title, subtitle, close) is below the title
 *     bar and the close button is what a click at its centre hits;
 *   - the drawer has focus but no outline, and no brand-coloured column runs down its left
 *     edge (pixels of a strip across the edge);
 *   - the title bar is dimmed like for every other overlay, Tab stays inside, the close
 *     button gets a focus ring;
 *   - one icon per ledger kind (distinct glyphs), no text overflows its box, the detail line
 *     wraps to two lines at most, the balance sits under the amount, right aligned;
 *   - the drawer follows the theme (its brand wash is the theme's --g-brand-rgb);
 *   - sticky header while the list scrolls; Esc and an outside click close; a receipt opens
 *     with "Bu fiş" highlighted and in view; loading, empty and error states;
 *   - a 900 px window (desktop drawer) and a phone (bottom sheet, web, no title bar).
 *
 * Run from frontend/:
 *   ELECTRON_BUILD=1 npx vite build --outDir dist-tauri-e2e
 *   node e2e/walletHistoryDrawer.e2e.cjs
 * Env: DESCALL_E2E_DIST (dist-tauri-e2e), DESCALL_E2E_PORT (5373), DESCALL_E2E_SHOTS=<dir>
 *      (screens, e.g. ../docs/design/wallet-drawer), DESCALL_E2E_THEMES (sakura,dark,light),
 *      CHROME_PATH, PLAYWRIGHT_CORE.
 * Prints "[e2e-wallet-drawer] OK" and exits 0, or "[e2e-wallet-drawer] FAIL <reasons>" and exits 1.
 */

const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');

const FE = path.join(__dirname, '..');
const BK = path.join(FE, 'backend');
const DESKTOP = path.join(FE, '..', 'desktop');
const DIST = path.resolve(process.env.DESCALL_E2E_DIST || path.join(FE, 'dist-tauri-e2e'));
const PORT = Number(process.env.DESCALL_E2E_PORT || 5373);
const SHOTS = process.env.DESCALL_E2E_SHOTS || '';
const CHROME = process.env.CHROME_PATH || '';
const THEMES = (process.env.DESCALL_E2E_THEMES || 'sakura,dark,light').split(',').map((s) => s.trim()).filter(Boolean);
const ORIGIN = 'https://tauri.localhost';
const API = 'https://des-call.onrender.com';
const log = (...a) => console.log('[e2e-wallet-drawer]', ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-do-not-use-in-prod';
process.env.NODE_ENV = 'test';

const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const MIN = 60000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

/** Ledger rows of every kind, newest first, over four days, with a ten-digit balance. */
function ledger(now) {
  const rows = [];
  let balance = 1000011462;
  // The page runs in Europe/Istanbul (UTC+3, no DST): keep the newest row inside today's Istanbul day,
  // also right after midnight, so the first day head is always "Bugün".
  const sinceMidnight = (now + 3 * HOUR) % DAY;
  let at = now - Math.min(20 * MIN, Math.floor(sinceMidnight / 2));
  let id = 1000;
  const push = (amount, reason, meta = {}) => {
    rows.push({ id: id--, amount, reason, meta, created_at: new Date(at).toISOString(), balance_after: balance });
    balance -= amount;
    at -= 37 * MIN;
  };
  push(1, 'message_activity');
  push(-1120, 'shop_purchase');
  // A call with talking and screen share: one receipt row.
  push(2, 'screenshare_activity', { callSession: 'S-DM', receipt: 'DC-0C3D', context: 'dm' });
  push(17, 'voice_activity', { callSession: 'S-DM', receipt: 'DC-0C3D', context: 'dm' });
  push(25, 'reengage_task');
  push(40, 'daily_claim');
  push(15, 'streak_bonus');
  push(300, 'premium_gift');
  push(250, 'promo');
  push(9, 'voice_activity', { callSession: 'S-GRP', receipt: 'DC-7F3A', context: 'group' });
  at -= 14 * HOUR;
  push(6, 'voice_activity', { callSession: 'S-SRV', receipt: 'DC-91B2', context: 'server' });
  push(4, 'screenshare_activity', { callSession: 'S-SRV', receipt: 'DC-91B2', context: 'server' });
  push(600, 'shop_refund');
  push(-500, 'shop_purchase', { shop2: 'gift' });
  push(-40, 'shop_purchase', { shop2: 'refresh' });
  push(500, 'shop_refund', { shop2: 'gift_recall' });
  push(120, 'shop_refund', { shop2: 'gift_overlap' });
  push(300, 'shop_refund', { shop2: 'set_recall' });
  push(1000, 'admin_grant');
  push(-200, 'admin_revoke');
  at -= 10 * HOUR;
  push(100, 'referral_invite');
  push(50, 'referral_welcome');
  push(300, 'referral_milestone');
  push(-100, 'referral_revoke');
  push(160, 'onboarding_reward');
  push(500, 'bug_bounty');
  push(-500, 'bug_bounty_revoke');
  push(80, 'winback_gift');
  push(30, 'winback_call');
  at -= 12 * HOUR;
  push(70, 'dm_streak_milestone');
  push(-100, 'dm_streak_restore');
  push(-3, 'reconcile_adjust');
  push(12, 'some_future_reason');
  return rows;
}

function boot() {
  const state = { mode: 'rows', delayMs: 0, theme: 'dark' };
  const { signToken } = require(path.join(BK, 'config/jwt'));
  const token = signToken({ id: U(1), username: 'demir', sid: 's1' });
  const me = { id: U(1), username: 'demir', displayName: 'Demir', display_name: 'Demir', birthDate: '2000-05-05', emailVerified: true, language: 'tr', blockedUsers: [], status: 'online', descoinBalance: 1000011462 };
  const meNow = () => (state.theme === 'sakura' ? { ...me, equippedTheme: { theme_key: 'sakura', name: 'Sakura' } } : me);
  const express = require(require.resolve('express', { paths: [BK] }));
  const app = express();
  app.use((req, res, next) => {
    res.setHeader('access-control-allow-origin', ORIGIN);
    res.setHeader('access-control-allow-headers', '*');
    res.setHeader('access-control-allow-methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    return next();
  });
  app.use(express.json());
  app.get(/\/api\/shop\/ledger$/, async (req, res) => {
    if (state.delayMs) await sleep(state.delayMs);
    if (state.mode === 'error') return res.status(500).json({ error: 'boom' });
    return res.json({ entries: state.mode === 'empty' ? [] : ledger(Date.now()) });
  });
  app.get(/\/api\/shop\/daily$/, (req, res) => res.json({ daily: { earned: { voice_activity: 40, screenshare_activity: 6, message_activity: 12 }, caps: {}, total: 58, globalCap: 400, resetAt: new Date(Date.now() + 6 * HOUR).toISOString() } }));
  app.use((req, res) => {
    const p = req.path;
    if (/\/auth\/me$/.test(p)) return res.json({ user: meNow() });
    if (/\/promo\//.test(p)) return res.json({ popup: null, codes: [], items: [], unseen: 0, count: 0 });
    const last = p.split('/').filter(Boolean).pop() || 'items';
    const out = { items: [], friends: [], requests: [], servers: [], groups: [], conversations: [], messages: [], notifications: [], prefs: {}, inventory: [] };
    out[last] = Array.isArray(out[last]) ? out[last] : [];
    return res.json(out);
  });
  const server = http.createServer(app);
  const { Server } = require(require.resolve('socket.io', { paths: [BK] }));
  new Server(server, { cors: { origin: ORIGIN }, transports: ['polling'] }).on('connection', (s) => {
    s.emit('connected', { user: meNow(), message: 'ok' });
    s.emit('friend:list', []);
    s.on('app:ping', (ack) => typeof ack === 'function' && ack(Date.now()));
  });
  return new Promise((resolve) => server.listen(PORT, '127.0.0.1', () => resolve({ server, token, me, state })));
}

function cspHeader(html) {
  const conf = JSON.parse(fs.readFileSync(path.join(DESKTOP, 'app/src-tauri/tauri.conf.json'), 'utf8'));
  const csp = { ...conf.app.security.csp };
  const hashes = [];
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (/\bsrc\s*=/.test(m[1]) || /application\/ld\+json/i.test(m[1])) continue;
    hashes.push(`'sha256-${crypto.createHash('sha256').update(m[2].replace(/\r\n?/g, '\n')).digest('base64')}'`);
  }
  csp['script-src'] = `${csp['script-src']} ${hashes.join(' ')}`;
  csp['connect-src'] = `${csp['connect-src']} http://127.0.0.1:* ws://127.0.0.1:*`;
  return Object.entries(csp).map(([k, v]) => `${k} ${v}`).join('; ');
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.gif': 'image/gif', '.woff2': 'font/woff2', '.woff': 'font/woff', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.webm': 'video/webm', '.mp4': 'video/mp4', '.wasm': 'application/wasm', '.ico': 'image/x-icon', '.txt': 'text/plain' };

function fakeTauri(token) {
  window.__tauriCalls = [];
  window.__DESCALL_BOOT__ = Object.freeze({ version: '4.4.15', platform: 'win32', mode: 'main', token, reducedTransparency: false });
  const listeners = new Map();
  let cbId = 1;
  const answers = { app_version: '4.4.15', updates_status: { status: 'idle' }, window_content_box: { top: 0, right: 0, bottom: 0, left: 0 }, window_is_focused: true, screen_sources: [], processes_scan: [] };
  const invoke = async (cmd, args) => {
    window.__tauriCalls.push([cmd, args]);
    if (cmd === 'plugin:event|listen') return cbId++;
    return Object.prototype.hasOwnProperty.call(answers, cmd) ? answers[cmd] : null;
  };
  window.__TAURI_INTERNALS__ = {
    invoke,
    transformCallback: (cb) => { const id = cbId++; window[`_${id}`] = cb; return id; },
    metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main', windowLabel: 'main' } },
    ipc: () => {},
    plugins: {},
  };
  window.__TAURI__ = {
    core: { invoke },
    event: {
      listen: async (ev, cb) => { if (!listeners.has(ev)) listeners.set(ev, new Set()); listeners.get(ev).add(cb); return () => listeners.get(ev).delete(cb); },
      emit: async (ev, payload) => { for (const cb of listeners.get(ev) || []) cb({ event: ev, payload }); },
    },
  };
}

async function newContext(browser, b, { theme, width, height, tauri, mobile }) {
  const ctx = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: mobile ? 2 : 1,
    isMobile: !!mobile,
    hasTouch: !!mobile,
    locale: 'tr-TR',
    timezoneId: 'Europe/Istanbul',
    colorScheme: theme === 'light' ? 'light' : 'dark',
    ...(mobile ? { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36' } : {}),
  });
  const exists = (k) => { const f = path.join(DIST, k); return f.startsWith(DIST) && fs.existsSync(f) && fs.statSync(f).isFile(); };
  await ctx.route('**/*', async (rt) => {
    const url = rt.request().url();
    if (/^(data|blob):/.test(url)) return rt.continue();
    const u = new URL(url);
    if (u.origin === ORIGIN) {
      let key = decodeURIComponent(u.pathname).replace(/^\/+/, '');
      if (!exists(key)) {
        const segs = key.split('/').filter(Boolean);
        const ext = (segs[segs.length - 1] || '').split('.').slice(1).pop();
        let found = null;
        if (ext && !/^html?$/i.test(ext)) for (let i = 1; i < segs.length && !found; i++) if (exists(segs.slice(i).join('/'))) found = segs.slice(i).join('/');
        key = found || 'index.html';
      }
      const file = path.join(DIST, key);
      const ext = path.extname(file);
      const body = fs.readFileSync(file);
      const headers = { 'content-type': MIME[ext] || 'application/octet-stream' };
      if (ext === '.html') headers['content-security-policy'] = cspHeader(body.toString('utf8'));
      return rt.fulfill({ status: 200, headers, body });
    }
    if (u.origin === API) {
      try {
        const res = await rt.fetch({ url: `http://127.0.0.1:${PORT}${u.pathname}${u.search}`, headers: { ...rt.request().headers(), origin: ORIGIN, host: 'des-call.onrender.com', 'x-forwarded-proto': 'https' } });
        return rt.fulfill({ response: res });
      } catch {
        return rt.abort();
      }
    }
    return rt.abort();
  });
  await ctx.routeWebSocket(/^wss?:\/\//, (ws) => ws.close());
  if (tauri) {
    await ctx.addInitScript(fakeTauri, b.token);
    await ctx.addInitScript(() => { try { localStorage.setItem('descall:desknav', 'off'); } catch { /* storage off */ } });
    for (const s of ['premium-shim.js', 'electron-api-shim.js', 'premium-hud-shim.js', 'premium-launcher-shim.js', 'shell-notif.js', 'shell-overlay.js', 'tray-menu-shim.js', 'native-screen-share.js']) {
      await ctx.addInitScript({ content: fs.readFileSync(path.join(DESKTOP, 'app/shim', s), 'utf8') });
    }
  }
  await ctx.addInitScript(([me, token, dark]) => {
    window.__cspViolations = [];
    document.addEventListener('securitypolicyviolation', (e) => window.__cspViolations.push(`${e.violatedDirective} ${e.blockedURI}`));
    try {
      if (sessionStorage.getItem('__e2e')) return;
      sessionStorage.setItem('__e2e', '1');
    } catch { return; }
    localStorage.setItem('descall_language', 'tr');
    localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
    localStorage.setItem('descall_token', token);
    localStorage.setItem('descall_user', JSON.stringify(me));
    localStorage.setItem('descall_user_settings', JSON.stringify({ darkMode: dark, language: 'tr' }));
    // Full glass: headless Chrome would otherwise latch the opaque low-power mode.
    localStorage.setItem('descall:glass-desktop-lite', '0');
  }, [b.me, b.token, theme !== 'light']);
  return ctx;
}

/** Measurements of the open drawer (everything the checks need in one round trip). */
function measure() {
  const drawer = document.querySelector('.ccw-drawer');
  if (!drawer) return null;
  const r = (el) => { const x = el.getBoundingClientRect(); return { top: x.top, left: x.left, right: x.right, bottom: x.bottom, width: x.width, height: x.height }; };
  const bar = document.querySelector('.titlebar');
  const x = document.querySelector('.ccw-x');
  const xr = r(x);
  const hit = document.elementFromPoint(xr.left + xr.width / 2, xr.top + xr.height / 2);
  const rows = [...drawer.querySelectorAll('.ccw-row')];
  const overflow = [];
  for (const row of rows) {
    const rr = r(row);
    const t = row.querySelector('.ccw-t');
    const a = row.querySelector('.ccw-amt');
    if (r(t).right > r(a).left + 0.5) overflow.push(`${row.dataset.kind}: text column runs under the amount`);
    for (const el of row.querySelectorAll('.ccw-title b, .ccw-sub, .ccw-when, .ccw-amt em, .ccw-amt small, .ccw-chip')) {
      const er = r(el);
      if (er.left < rr.left - 0.5 || er.right > rr.right + 0.5) overflow.push(`${row.dataset.kind}: ${el.className || el.tagName} leaves its row`);
      if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== 'inline') overflow.push(`${row.dataset.kind}: ${el.className || el.tagName} overflows (${el.scrollWidth} > ${el.clientWidth})`);
      if (el.classList.contains('ccw-sub')) {
        const lh = parseFloat(getComputedStyle(el).lineHeight);
        if (er.height > lh * 2 + 1) overflow.push(`${row.dataset.kind}: detail line is taller than two lines (${er.height})`);
      }
    }
    const em = row.querySelector('.ccw-amt em');
    const bal = row.querySelector('.ccw-amt small');
    if (bal && !(r(bal).top >= r(em).bottom - 1 && Math.abs(r(bal).right - r(em).right) < 1.5)) overflow.push(`${row.dataset.kind}: balance is not under the amount, right aligned`);
  }
  const kinds = rows.map((row) => ({ kind: row.dataset.kind, icon: row.dataset.icon, glyph: (row.querySelector('.ccw-ic svg')?.innerHTML || '').replace(/\s+/g, '') }));
  const cs = getComputedStyle(drawer);
  const barAfter = bar ? getComputedStyle(bar, '::after') : null;
  const sub = document.querySelector('.ccw-row[data-kind="call"] .ccw-sub');
  return {
    drawer: r(drawer),
    header: r(document.querySelector('.ccw-hd')),
    title: r(document.querySelector('.ccw-hd h2')),
    subtitle: r(document.querySelector('.ccw-hd p')),
    icon: r(document.querySelector('.ccw-hd-ic')),
    close: xr,
    closeHit: !!(hit && (hit === x || x.contains(hit))),
    bar: bar ? r(bar) : null,
    barDim: barAfter ? Number(barAfter.opacity) : null,
    focused: document.activeElement === drawer,
    focusVisible: drawer.matches(':focus-visible'),
    outline: `${cs.outlineStyle} ${cs.outlineWidth}`,
    background: cs.backgroundImage,
    brandRgb: getComputedStyle(document.documentElement).getPropertyValue('--g-brand-rgb').trim(),
    brandHi: getComputedStyle(document.documentElement).getPropertyValue('--g-brand-hi').trim(),
    rows: rows.length,
    kinds,
    overflow,
    callSub: sub ? sub.textContent : '',
    dayHeads: [...drawer.querySelectorAll('.ccw-day-hd')].map((h) => h.textContent),
    electron: document.documentElement.classList.contains('electron-app'),
    glass: document.documentElement.classList.contains('glass-desktop'),
    dataTheme: document.documentElement.getAttribute('data-theme'),
  };
}

/** Rows of a vertical strip across the drawer's left edge that carry a brand-like colour. */
async function edgeColumnHits(page, dec, m) {
  const x0 = Math.max(0, Math.round(m.drawer.left) - 4);
  const y0 = Math.round(m.drawer.top + 30);
  const h = Math.round(m.drawer.height - 60);
  const buf = await page.screenshot({ clip: { x: x0, y: y0, width: 8, height: h }, type: 'png' });
  const target = (m.brandHi || '#A3B6FF').replace('#', '');
  const tr = parseInt(target.slice(0, 2), 16);
  const tg = parseInt(target.slice(2, 4), 16);
  const tb = parseInt(target.slice(4, 6), 16);
  // Decoded on a blank page of the same context: the app page's CSP and fetch wrapper refuse data: URLs.
  return dec.evaluate(async ([b64, t]) => {
    const img = new Image();
    img.src = `data:image/png;base64,${b64}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0);
    const d = g.getImageData(0, 0, img.width, img.height).data;
    let rowsHit = 0;
    for (let y = 0; y < img.height; y++) {
      let hit = false;
      for (let x = 0; x < img.width; x++) {
        const i = (y * img.width + x) * 4;
        const dist = Math.abs(d[i] - t[0]) + Math.abs(d[i + 1] - t[1]) + Math.abs(d[i + 2] - t[2]);
        // Saturated and close to the focus colour: an outline / border in the brand colour.
        const sat = Math.max(d[i], d[i + 1], d[i + 2]) - Math.min(d[i], d[i + 1], d[i + 2]);
        if (dist < 90 && sat > 60) hit = true;
      }
      if (hit) rowsHit++;
    }
    return { rowsHit, height: img.height };
  }, [buf.toString('base64'), [tr, tg, tb]]);
}

async function runDesktop(browser, b, theme, problems, { width = 1280, height = 800, full = true } = {}) {
  const tag = `${theme}${width !== 1280 ? `-${width}` : ''}`;
  const check = (cond, msg) => { if (!cond) problems.push(`[${tag}] ${msg}`); else log(`ok - [${tag}] ${msg}`); };
  b.state.theme = theme;
  b.state.mode = 'rows';
  b.state.delayMs = 0;
  const ctx = await newContext(browser, b, { theme, width, height, tauri: true });
  const dec = await ctx.newPage();
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  const shot = async (name) => {
    if (!SHOTS) return;
    fs.mkdirSync(SHOTS, { recursive: true });
    await page.screenshot({ path: path.join(SHOTS, `built-${tag}-${name}.png`), type: 'png' });
  };
  const waitFor = async (label, fn, ms = 30000) => {
    const t0 = Date.now();
    let last;
    while (Date.now() - t0 < ms) {
      try { last = await page.evaluate(fn); } catch (err) { last = `ERR ${err.message}`; }
      if (last === true) return true;
      await sleep(150);
    }
    throw new Error(`${label}: not reached (last ${JSON.stringify(last)})`);
  };
  const settle = async (ms = 450) => { await sleep(ms); await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))); };
  const openAll = async () => {
    await page.locator('.ccset-lab .ccs-link').first().click({ timeout: 10000 });
    await waitFor('drawer', () => !!document.querySelector('.ccw-drawer'));
  };
  try {
    await page.goto(`${ORIGIN}/index.html`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitFor('app shell', () => !!document.querySelector('.rail-btn') && !document.getElementById('boot-splash'));
    if (theme === 'sakura') await waitFor('sakura theme', () => document.documentElement.getAttribute('data-theme') === 'sakura');
    // Settings > Cüzdan ve kazanç, then "Tümü" next to "Son arama kazançları".
    await page.locator('.rail-btn[aria-label="Kullanıcı Ayarları"]').first().click({ timeout: 10000 });
    await page.locator('.s3-row[data-nav="wallet"]').first().click({ timeout: 10000 });
    await waitFor('wallet tab', () => !!document.querySelector('.ccset-lab .ccs-link') && !!document.querySelector('.ccset-hist'));
    await openAll();
    await waitFor('rows', () => document.querySelectorAll('.ccw-row').length > 20);
    await settle(600);
    let m = await page.evaluate(measure);
    check(m.electron && m.glass, `desktop app glass shell (html.electron-app ${m.electron}, glass-desktop ${m.glass}, theme ${m.dataTheme})`);
    check(m.bar && m.bar.bottom >= 39, `title bar present (${m.bar && m.bar.bottom}px)`);
    const barBottom = m.bar ? m.bar.bottom : 0;
    check(m.drawer.top >= barBottom && m.header.top >= barBottom && m.close.top >= barBottom && m.title.top >= barBottom && m.subtitle.top >= barBottom && m.icon.top >= barBottom,
      `the header is below the title bar (drawer ${m.drawer.top}, close ${m.close.top}, bar ${barBottom})`);
    check(m.closeHit, 'the close button is what a click at its centre hits');
    check(m.barDim === 1, `the title bar is dimmed while the drawer is open (::after opacity ${m.barDim})`);
    check(m.focused && (m.outline.startsWith('none') || m.outline.endsWith(' 0px')), `the drawer has focus and no outline (${m.outline}, focus-visible ${m.focusVisible})`);
    const edge = await edgeColumnHits(page, dec, m);
    check(edge.rowsHit < edge.height * 0.05, `no brand-coloured column on the left edge (${edge.rowsHit}/${edge.height} rows)`);
    // The probe sees the old bug: the glass focus ring (2 px brand outline, offset 2) is found.
    await page.evaluate(() => { const st = document.createElement('style'); st.id = 'e2e-ring'; st.textContent = '.ccw-drawer{outline:2px solid var(--gd-brand-hi) !important;outline-offset:2px !important}'; document.head.appendChild(st); });
    await settle(100);
    const ring = await edgeColumnHits(page, dec, m);
    await page.evaluate(() => document.getElementById('e2e-ring')?.remove());
    check(ring.rowsHit > ring.height * 0.9, `the edge probe finds the old focus ring when it is drawn (${ring.rowsHit}/${ring.height} rows)`);
    const brand = m.brandRgb.replace(/\s/g, '');
    check(brand && m.background.replace(/\s/g, '').includes(`rgba(${brand}`), `the drawer's wash is the theme brand (${brand})`);
    // One glyph per kind.
    const byKind = new Map(m.kinds.map((k) => [k.kind, k]));
    const iconNames = new Set([...byKind.values()].map((k) => k.icon));
    const glyphs = new Set([...byKind.values()].map((k) => k.glyph));
    const callIcons = new Set(m.kinds.filter((k) => k.kind === 'call').map((k) => k.icon));
    check(callIcons.size === 3, `DM, group and server calls have their own icons (${[...callIcons].join(', ')})`);
    const nonCall = [...byKind.values()].filter((k) => k.kind !== 'call');
    const nonCallIcons = new Set(nonCall.map((k) => k.icon));
    const nonCallGlyphs = new Set(nonCall.map((k) => k.glyph));
    check(nonCallIcons.size === nonCall.length && nonCallGlyphs.size === nonCall.length, `one icon per ledger kind (${nonCall.length} kinds, ${nonCallIcons.size} icons, ${nonCallGlyphs.size} glyphs)`);
    check(glyphs.size >= iconNames.size && !m.kinds.some((k) => !k.glyph), 'every row draws its glyph');
    for (const [kind, icon] of [['message_activity', 'MessageCircle'], ['daily_claim', 'Gift'], ['reengage_task', 'ListChecks'], ['shop_purchase', 'ShoppingBag'], ['premium_gift', 'Crown'], ['promo', 'Ticket']]) {
      check(byKind.get(kind)?.icon === icon, `${kind} shows ${icon}`);
    }
    check(m.overflow.length === 0, `no text overflow${m.overflow.length ? `: ${m.overflow.slice(0, 4).join('; ')}` : ''}`);
    check(/Fiş DC-0C3D · Konuşma \+17 · Ekran paylaşımı \+2/.test(m.callSub), `the call detail line is whole (${m.callSub})`);
    check(m.dayHeads[0] === 'Bugün' && m.dayHeads.length >= 3, `rows are grouped by day (${m.dayHeads.join(' | ')})`);
    check(m.drawer.width <= 421 && m.drawer.right <= width - 7, `drawer ${Math.round(m.drawer.width)} px wide on the right`);
    await shot('open');

    if (full) {
      // Sticky header while the list scrolls; the scrollbar is themed (thin).
      const scroll = await page.evaluate(() => {
        const l = document.querySelector('.ccw-list');
        const before = document.querySelector('.ccw-hd').getBoundingClientRect().top;
        l.scrollTop = 600;
        return { can: l.scrollHeight > l.clientHeight, top: l.scrollTop, before, after: document.querySelector('.ccw-hd').getBoundingClientRect().top, width: getComputedStyle(l).scrollbarWidth };
      });
      check(scroll.can && scroll.top > 0 && scroll.before === scroll.after, `the list scrolls under a fixed header (${scroll.top}px, header ${scroll.before} -> ${scroll.after})`);
      await settle(200);
      await shot('scrolled');
      // Tab stays inside; the close button shows a ring.
      await page.keyboard.press('Tab');
      const tab = await page.evaluate(() => ({ inside: !!document.activeElement?.closest('.ccw-drawer'), close: document.activeElement?.classList.contains('ccw-x'), outline: getComputedStyle(document.activeElement).outlineStyle }));
      check(tab.inside && tab.close && tab.outline === 'solid', `Tab moves to the close button with a focus ring (${JSON.stringify(tab)})`);
      await page.keyboard.press('Tab');
      check(await page.evaluate(() => !!document.activeElement?.closest('.ccw-drawer')), 'Tab stays inside the drawer');
      // Esc closes.
      await page.keyboard.press('Escape');
      await settle(300);
      check(await page.evaluate(() => !document.querySelector('.ccw-drawer') && !!document.querySelector('.ccset-lab')), 'Esc closes the drawer and keeps Settings open');
      // Opened from the keyboard, the drawer itself matches :focus-visible (the case of the
      // owner's screenshot): still no outline and no coloured edge.
      await page.locator('.ccset-lab .ccs-link').first().focus();
      await page.keyboard.press('Enter');
      await waitFor('drawer (keyboard)', () => document.querySelectorAll('.ccw-row').length > 20);
      await settle(500);
      const km = await page.evaluate(measure);
      check(km.focused && km.focusVisible && (km.outline.startsWith('none') || km.outline.endsWith(' 0px')), `keyboard open: the drawer matches :focus-visible and draws no outline (${km.outline}, focus-visible ${km.focusVisible})`);
      const kedge = await edgeColumnHits(page, dec, km);
      check(kedge.rowsHit < kedge.height * 0.05, `keyboard open: no brand-coloured column on the left edge (${kedge.rowsHit}/${kedge.height} rows)`);
      await shot('keyboard');
      await page.keyboard.press('Escape');
      await settle(300);
      // Outside click closes.
      await openAll();
      await settle(400);
      await page.mouse.click(120, Math.round(height / 2));
      await settle(300);
      check(await page.evaluate(() => !document.querySelector('.ccw-drawer')), 'a click outside closes the drawer');
      // The close button closes.
      await openAll();
      await settle(400);
      await page.locator('.ccw-x').click();
      await settle(300);
      check(await page.evaluate(() => !document.querySelector('.ccw-drawer')), 'the close button closes the drawer');
      // A receipt opens with "Bu fiş" in view.
      await page.locator('.ccset-hist').first().click({ timeout: 10000 });
      await waitFor('receipt', () => !!document.querySelector('.ccw-row.is-hit'));
      await settle(700);
      const rec = await page.evaluate(() => {
        const row = document.querySelector('.ccw-row.is-hit');
        const l = document.querySelector('.ccw-list').getBoundingClientRect();
        const r = row.getBoundingClientRect();
        return { chip: row.querySelector('.ccw-chip')?.textContent || '', inView: r.top >= l.top - 1 && r.bottom <= l.bottom + 1 };
      });
      check(rec.chip === 'Bu fiş' && rec.inView, `a receipt opens highlighted and in view (${JSON.stringify(rec)})`);
      await shot('receipt');
      await page.keyboard.press('Escape');
      await settle(300);
      // Loading, empty and error states.
      b.state.delayMs = 2500;
      await openAll();
      await waitFor('loading', () => !!document.querySelector('.ccw-skel[aria-busy="true"]'), 2000);
      await settle(300);
      await shot('loading');
      await waitFor('loaded', () => document.querySelectorAll('.ccw-row').length > 20);
      await page.keyboard.press('Escape');
      b.state.delayMs = 0;
      b.state.mode = 'empty';
      await settle(300);
      await openAll();
      await waitFor('empty', () => !!document.querySelector('.ccw-empty') && !document.querySelector('.ccw-row'));
      await settle(300);
      check(await page.evaluate(() => /Henüz bir hareket yok/.test(document.querySelector('.ccw-empty').textContent)), 'empty state');
      await shot('empty');
      await page.keyboard.press('Escape');
      b.state.mode = 'error';
      await settle(300);
      await openAll();
      await waitFor('error', () => !!document.querySelector('.ccw-retry'), 25000);
      await settle(300);
      await shot('error');
      b.state.mode = 'rows';
      await page.locator('.ccw-retry').click();
      await waitFor('retry', () => document.querySelectorAll('.ccw-row').length > 20);
      check(true, 'error state retries');
      await page.keyboard.press('Escape');
    }
    const csp = await page.evaluate(() => window.__cspViolations);
    check(csp.length === 0, `no CSP violation${csp.length ? `: ${csp.slice(0, 3).join(', ')}` : ''}`);
    check(errors.length === 0, `no page error${errors.length ? `: ${errors.slice(0, 3).join(' | ')}` : ''}`);
  } catch (err) {
    problems.push(`[${tag}] ${String(err && err.message || err)}`);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `failure-${tag}.png`) }).catch(() => {});
  }
  await ctx.close();
}

async function runPhone(browser, b, problems) {
  const tag = 'phone';
  const check = (cond, msg) => { if (!cond) problems.push(`[${tag}] ${msg}`); else log(`ok - [${tag}] ${msg}`); };
  b.state.theme = 'dark';
  b.state.mode = 'rows';
  b.state.delayMs = 0;
  const ctx = await newContext(browser, b, { theme: 'dark', width: 390, height: 844, tauri: false, mobile: true });
  const page = await ctx.newPage();
  try {
    await page.goto(`${ORIGIN}/index.html`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    const t0 = Date.now();
    while (Date.now() - t0 < 30000 && !(await page.evaluate(() => !document.getElementById('boot-splash') && !!document.querySelector('.app-root')))) await sleep(200);
    await sleep(1500);
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('descall:open-wallet-history', { detail: {} })));
    const t1 = Date.now();
    while (Date.now() - t1 < 15000 && !(await page.evaluate(() => document.querySelectorAll('.ccw-row').length > 20))) await sleep(200);
    await sleep(700);
    const m = await page.evaluate(measure);
    check(!!m, 'the drawer opens');
    if (m) {
      check(Math.abs(m.drawer.bottom - 844) < 1.5 && Math.abs(m.drawer.width - 390) < 1.5, `bottom sheet on a phone (${Math.round(m.drawer.width)} x ${Math.round(m.drawer.height)}, bottom ${m.drawer.bottom})`);
      check(m.header.top >= 0 && m.closeHit, 'header visible and the close button hit-testable');
      check(m.overflow.length === 0, `no text overflow${m.overflow.length ? `: ${m.overflow.slice(0, 4).join('; ')}` : ''}`);
      if (SHOTS) await page.screenshot({ path: path.join(SHOTS, 'built-phone-open.png'), type: 'png' });
    }
  } catch (err) {
    problems.push(`[${tag}] ${String(err && err.message || err)}`);
  }
  await ctx.close();
}

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) {
    log(`FAIL no build at ${DIST} (ELECTRON_BUILD=1 npx vite build --outDir dist-tauri-e2e)`);
    process.exit(1);
  }
  const b = await boot();
  const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright');
  const browser = await pw.chromium.launch({ ...(CHROME && fs.existsSync(CHROME) ? { executablePath: CHROME } : {}), headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--lang=tr-TR'] });
  const problems = [];
  for (const theme of THEMES) await runDesktop(browser, b, theme, problems, { full: theme === THEMES[0] });
  await runDesktop(browser, b, THEMES[0], problems, { width: 900, height: 700, full: false });
  await runPhone(browser, b, problems);
  await browser.close();
  b.server.close();
  if (problems.length) {
    log(`FAIL ${problems.join('; ')}`);
    process.exit(1);
  }
  log('OK');
  process.exit(0);
}

main().catch((err) => {
  log(`FAIL ${err && err.stack || err}`);
  process.exit(1);
});
