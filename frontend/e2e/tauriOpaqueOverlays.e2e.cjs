'use strict';

/**
 * Desktop shells never show the OS desktop, and their menus and windows are opaque.
 *
 * Owner report (Nov 2026, Windows app): with Settings open, the dimmed area and parts of the
 * Settings card looked see-through. The rule is "opak menüler ve pencereler": heavy glass,
 * but opaque; a modal's backdrop dims the app, never what is behind the window.
 *
 * Same harness as tauriUpdates.e2e.cjs (Tauri origin, tauri.conf.json CSP, the shell shims as
 * init scripts after fake __TAURI_INTERNALS__ / __TAURI__, every other host aborted), full
 * glass (the low-power mode is opaque by design), dark and light theme. Checks:
 *
 *   - the window: a screenshot without a default background has no pixel with alpha < 255, at
 *     rest and with each overlay open (a transparent page would show the OS desktop through a
 *     transparent shell window);
 *   - behind Settings the app stays mounted and visible (the scrim dims it, it does not replace
 *     it with an empty transparent page);
 *   - every overlay surface is opaque: everything outside the surface is hidden and the page
 *     background is painted magenta, then green; a see-through surface shows the difference
 *     (a 0.86 frost over its own 0.86 colour layer is 0.98 and still fails).
 *     Surfaces: Settings (Hesabım, Görünüm, Mağaza), the confirm dialog, the status menu, the
 *     DM row context menu, the update card, the image viewer bar and the profile sheet.
 *
 * Run from frontend/:
 *   ELECTRON_BUILD=1 npx vite build --outDir dist-tauri-e2e
 *   node e2e/tauriOpaqueOverlays.e2e.cjs
 * Prints "[e2e-tauri-opaque] OK" and exits 0, or "[e2e-tauri-opaque] FAIL <reasons>" and exits 1.
 * DESCALL_E2E_SHOTS=<dir> saves a PNG of each state.
 */

const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');

const FE = path.join(__dirname, '..');
const BK = path.join(FE, 'backend');
const DESKTOP = path.join(FE, '..', 'desktop');
const DIST = path.resolve(process.env.DESCALL_E2E_DIST || path.join(FE, 'dist-tauri-e2e'));
const PORT = Number(process.env.DESCALL_E2E_PORT || 5374);
const SHOTS = process.env.DESCALL_E2E_SHOTS || '';
const CHROME = process.env.CHROME_PATH || '';
const ORIGIN = 'https://tauri.localhost';
const API = 'https://des-call.onrender.com';
const log = (...a) => console.log('[e2e-tauri-opaque]', ...a);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-do-not-use-in-prod';
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'https://placeholder.supabase.co';
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'placeholder-key';
process.env.NODE_ENV = 'test';

const DAY = 86400000;
const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const iso = (t) => new Date(t).toISOString();
// Friend photo (opens the image viewer from the profile card). data: is in the img-src CSP.
const AVATAR = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ff8a3d"/><stop offset="1" stop-color="#d6249f"/></linearGradient></defs><rect width="128" height="128" fill="url(#g)"/><circle cx="64" cy="50" r="24" fill="#fff"/></svg>')}`;
// A photo in the first DM (opens the image viewer), served by the mock API host.
const PHOTO_PATH = '/e2e-media/photo.svg';
const PHOTO_SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffb46b"/><stop offset="1" stop-color="#6b4cff"/></linearGradient></defs><rect width="1200" height="800" fill="url(#s)"/><circle cx="860" cy="300" r="110" fill="#fff4c2"/></svg>';

function boot() {
  const now = Date.now();
  const { catalogRows } = require(path.join(BK, 'lib/shop2/catalogSeed'));
  const rows = catalogRows().map((r, i) => ({ id: `20000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`, created_at: iso(now - 20 * DAY), ...r }));
  const users = [1, 2, 3, 4].map((n) => ({ id: U(n), username: n === 1 ? 'demir' : `arkadas${n}`, display_name: n === 1 ? 'Demir' : `Arkadaş ${n}`, active_sessions: [{ id: `s${n}` }], descoin_balance: n === 1 ? 42000 : 5000, created_at: iso(now - 90 * DAY) }));
  const { createFakeSupabase } = require(path.join(BK, 'test/fakeSupabase.cjs'));
  const fake = createFakeSupabase({
    users,
    friendships: [2, 3, 4].map((n) => ({ id: `f${n}`, user_id: U(1), friend_id: U(n), status: 'accepted' })),
    shop_items: rows,
    user_inventory: [],
    shop_purchases: [],
    descoin_ledger: [],
  }, {});
  const sbPath = require.resolve(path.join(BK, 'db/supabase'));
  require.cache[sbPath] = { id: sbPath, filename: sbPath, loaded: true, exports: fake };
  const express = require(require.resolve('express', { paths: [BK] }));
  const { signToken } = require(path.join(BK, 'config/jwt'));
  const token = signToken({ id: U(1), username: 'demir', sid: 's1' });
  const me = { id: U(1), username: 'demir', displayName: 'Demir', display_name: 'Demir', birthDate: '2000-05-05', emailVerified: true, language: 'tr', blockedUsers: [], status: 'online', descoinBalance: 42000 };
  const friends = users.slice(1).map((u) => ({ id: u.id, username: u.username, displayName: u.display_name, status: 'online', avatarUrl: AVATAR }));
  const app = express();
  app.use((req, res, next) => {
    res.setHeader('access-control-allow-origin', ORIGIN);
    res.setHeader('access-control-allow-headers', '*');
    res.setHeader('access-control-allow-methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    return next();
  });
  app.use(express.json());
  app.set('io', { emit() {}, to: () => ({ emit() {} }), sockets: { adapter: { rooms: new Map() }, sockets: new Map() } });
  app.use('/api/shop2', require(path.join(BK, 'routes/shop2')));
  app.get(PHOTO_PATH, (req, res) => res.type('image/svg+xml').send(PHOTO_SVG));
  app.use((req, res) => {
    const p = req.path;
    if (/\/auth\/me$/.test(p)) return res.json({ user: me });
    const dm = p.match(/\/dm\/([^/]+)\/messages$/);
    if (dm) {
      const peer = friends.find((f) => f.id === decodeURIComponent(dm[1])) || friends[0];
      const messages = [{
        id: 'e2e-photo', from: { id: peer.id, username: peer.username, displayName: peer.displayName, display_name: peer.displayName, avatarUrl: null },
        to: { id: me.id }, text: '', mediaUrl: `${API}${PHOTO_PATH}`, mediaType: 'image', timestamp: iso(now - 60000), editHistory: [], reactions: [],
      }];
      return res.json({ withUserId: peer.id, messages, hasMore: false });
    }
    if (/\/friends(\/list)?$/.test(p)) return res.json({ friends });
    const prof = p.match(/\/users\/([0-9a-f-]{36})(\/profile)?$/);
    if (prof) {
      const u = friends.find((f) => f.id === prof[1]);
      if (u) return res.json({ user: { ...u, display_name: u.displayName, avatar_url: AVATAR }, profile: { ...u, avatar_url: AVATAR } });
    }
    if (/\/promo\//.test(p)) return res.json({ popup: null, codes: [], items: [], unseen: 0, count: 0 });
    const last = p.split('/').filter(Boolean).pop() || 'items';
    const out = { items: [], friends: [], requests: [], servers: [], groups: [], conversations: [], messages: [], notifications: [], prefs: {}, inventory: [] };
    out[last] = Array.isArray(out[last]) ? out[last] : [];
    return res.json(out);
  });
  const server = http.createServer(app);
  const { Server } = require(require.resolve('socket.io', { paths: [BK] }));
  new Server(server, { cors: { origin: ORIGIN }, transports: ['polling'] }).on('connection', (s) => {
    s.emit('connected', { user: me, message: 'ok' });
    s.emit('friend:list', friends);
    s.on('app:ping', (ack) => typeof ack === 'function' && ack(Date.now()));
  });
  return new Promise((resolve) => server.listen(PORT, '127.0.0.1', () => resolve({ server, token, me })));
}

/** tauri.conf.json CSP plus the sha256 of every inline script, as Tauri serves index.html. */
function cspHeader(html) {
  const conf = JSON.parse(fs.readFileSync(path.join(DESKTOP, 'app/src-tauri/tauri.conf.json'), 'utf8'));
  const csp = { ...conf.app.security.csp };
  const hashes = [];
  for (const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (/\bsrc\s*=/.test(m[1]) || /application\/ld\+json/i.test(m[1])) continue;
    hashes.push(`'sha256-${crypto.createHash('sha256').update(m[2].replace(/\r\n?/g, '\n')).digest('base64')}'`);
  }
  csp['script-src'] = `${csp['script-src']} ${hashes.join(' ')}`;
  // dist-e2e bakes a loopback mock API in place of the production origin (see tauriUpdates).
  csp['connect-src'] = `${csp['connect-src']} http://127.0.0.1:* ws://127.0.0.1:*`;
  return Object.entries(csp).map(([k, v]) => `${k} ${v}`).join('; ');
}

const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.gif': 'image/gif', '.woff2': 'font/woff2', '.woff': 'font/woff', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.webm': 'video/webm', '.mp4': 'video/mp4', '.wasm': 'application/wasm', '.ico': 'image/x-icon', '.txt': 'text/plain' };

/** Init script: the Tauri globals the shims expect. */
function fakeTauri(token) {
  window.__DESCALL_BOOT__ = Object.freeze({ version: '4.2.2', platform: 'win32', mode: 'main', token, reducedTransparency: false });
  const listeners = new Map();
  let cbId = 1;
  const answers = { app_version: '4.2.2', updates_status: { updateReady: false, updateVersion: null }, window_content_box: { top: 0, right: 0, bottom: 0, left: 0 }, window_is_focused: true, screen_sources: [], processes_scan: [] };
  const invoke = async (cmd) => {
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

/** Decodes PNG screenshots in a blank page (no image library in the repo); only counts leave it. */
async function decoder(ctx) {
  const page = await ctx.newPage();
  await page.evaluate(() => {
    window.__px = async (b64) => {
      const img = new Image();
      img.src = `data:image/png;base64,${b64}`;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const x = c.getContext('2d', { willReadFrequently: true });
      x.drawImage(img, 0, 0);
      return x.getImageData(0, 0, c.width, c.height).data;
    };
  });
  /** Pixels with alpha < 255. */
  const clear = (buf) => page.evaluate(async (b64) => {
    const d = await window.__px(b64);
    let n = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] < 255) n += 1;
    return n;
  }, buf.toString('base64'));
  /**
   * Share of pixels that differ by more than 2 levels between shots a and b (a 0.98 base still
   * leaks 5) while a and a2, taken the same way before and after b, agree: a live countdown or a
   * running animation is not "what is behind".
   */
  const changed = (a, b, a2) => page.evaluate(async ([x, y, z]) => {
    const p = await window.__px(x);
    const q = await window.__px(y);
    const r = await window.__px(z);
    const far = (u, v, i) => Math.max(Math.abs(u[i] - v[i]), Math.abs(u[i + 1] - v[i + 1]), Math.abs(u[i + 2] - v[i + 2])) > 2;
    let n = 0;
    for (let i = 0; i < p.length; i += 4) if (far(p, q, i) && !far(p, r, i)) n += 1;
    return n / (p.length / 4);
  }, [a.toString('base64'), b.toString('base64'), a2.toString('base64')]);
  return { page, clear, changed };
}

async function run(browser, b, theme, problems) {
  const check = (cond, msg) => { if (!cond) problems.push(`[${theme}] ${msg}`); else log(`ok - [${theme}] ${msg}`); };
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: theme });
  const exists = (k) => { const f = path.join(DIST, k); return f.startsWith(DIST) && fs.existsSync(f) && fs.statSync(f).isFile(); };
  await ctx.route('**/*', async (rt) => {
    const url = rt.request().url();
    if (/^(data|blob|about):/.test(url)) return rt.continue();
    const u = new URL(url);
    if (u.origin === ORIGIN) {
      let key = decodeURIComponent(u.pathname).replace(/^\/+/, '');
      if (!exists(key)) {
        const segs = key.split('/').filter(Boolean);
        const ext = (segs[segs.length - 1] || '').split('.').slice(1).pop();
        let found = null;
        if (ext && !/^html?$/i.test(ext)) for (let i = 1; i < segs.length && !found; i++) if (exists(segs.slice(i).join('/'))) found = segs.slice(i).join('/');
        key = found || 'index.html'; // Tauri's SPA fallback
      }
      const file = path.join(DIST, key);
      const ext = path.extname(file);
      const body = fs.readFileSync(file);
      const headers = { 'content-type': MIME[ext] || 'application/octet-stream' };
      if (ext === '.html') headers['content-security-policy'] = cspHeader(body.toString('utf8'));
      return rt.fulfill({ status: 200, headers, body });
    }
    // The production API, or the loopback API baked into the CI build (dist-e2e).
    if (u.origin === API || (u.hostname === '127.0.0.1' && u.port !== String(PORT))) {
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
  await ctx.addInitScript(fakeTauri, b.token);
  // This file drives the old rail buttons; the new desktop nav (on by itself in Tauri) has its own e2e (e2e/deskNav*).
  await ctx.addInitScript(() => { try { localStorage.setItem('descall:desknav', 'off'); } catch { /* storage off */ } });
  for (const s of ['premium-shim.js', 'electron-api-shim.js', 'premium-hud-shim.js', 'premium-launcher-shim.js', 'shell-notif.js', 'shell-overlay.js', 'tray-menu-shim.js', 'native-screen-share.js']) {
    await ctx.addInitScript({ content: fs.readFileSync(path.join(DESKTOP, 'app/shim', s), 'utf8') });
  }
  await ctx.addInitScript(([me, token, dark]) => {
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
  }, [b.me, b.token, theme === 'dark']);

  const page = await ctx.newPage();
  const dec = await decoder(ctx);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  const shot = async (name, opts = {}) => {
    const buf = await page.screenshot({ type: 'png', timeout: 20000, ...opts });
    if (SHOTS) {
      fs.mkdirSync(SHOTS, { recursive: true });
      fs.writeFileSync(path.join(SHOTS, `${theme}-${name}.png`), buf);
    }
    return buf;
  };
  const settle = async (ms = 700) => {
    await sleep(ms);
    await page.evaluate(() => new Promise((r) => { requestAnimationFrame(() => requestAnimationFrame(r)); setTimeout(r, 500); }));
  };

  /** Every pixel of the window is opaque (screenshot without Chromium's default white). */
  const windowOpaque = async (name) => {
    const clear = await dec.clear(await shot(name, { omitBackground: true }));
    check(clear === 0, `${name}: the window paints every pixel (${clear} see-through pixels)`);
  };

  /**
   * Share of the surface's pixels that change when only the page background changes.
   * Everything but `sel` and its ancestors is hidden; the ancestors (scrim, shell, app root)
   * lose their own paint, CSS animations hold still; html / body are painted magenta, green,
   * then magenta again (pixels that move between the two magenta shots are live content).
   */
  const seeThrough = async (name, sel, inset = 18) => {
    const rect = await page.evaluate(([s, pad]) => {
      const el = document.querySelector(s);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      if (r.width < 2 * pad + 4 || r.height < 2 * pad + 4) return null;
      const marked = [];
      const mark = (n, k, v) => { marked.push([n, k, n.style.getPropertyValue(k), n.style.getPropertyPriority(k)]); n.style.setProperty(k, v, 'important'); };
      for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
        for (const sib of n.parentElement ? n.parentElement.children : []) if (sib !== n) mark(sib, 'opacity', '0');
        if (n !== el && n !== document.body) {
          mark(n, 'background', 'transparent');
          mark(n, 'backdrop-filter', 'none');
          mark(n, '-webkit-backdrop-filter', 'none');
          mark(n, 'box-shadow', 'none');
          mark(n, 'opacity', '1');
          n.setAttribute('data-e2e-anc', '');
        }
      }
      const st = document.createElement('style');
      st.id = 'e2e-anc-style';
      st.textContent = '[data-e2e-anc]::before,[data-e2e-anc]::after{display:none!important}*,*::before,*::after{animation-play-state:paused!important;transition:none!important}';
      document.head.appendChild(st);
      window.__e2eUndo = () => {
        for (const [n, k, v, p] of marked.reverse()) { if (v) n.style.setProperty(k, v, p); else n.style.removeProperty(k); }
        document.querySelectorAll('[data-e2e-anc]').forEach((n) => n.removeAttribute('data-e2e-anc'));
        st.remove();
        for (const n of [document.documentElement, document.body]) n.style.removeProperty('background');
      };
      return { x: Math.round(r.x + pad), y: Math.round(r.y + pad), width: Math.round(r.width - 2 * pad), height: Math.round(r.height - 2 * pad) };
    }, [sel, inset]);
    if (!rect) {
      problems.push(`[${theme}] ${name}: ${sel} is not on screen`);
      return;
    }
    const paint = async (c, tag) => {
      await page.evaluate((col) => { for (const n of [document.documentElement, document.body]) n.style.setProperty('background', col, 'important'); }, c);
      await settle(120);
      return shot(`${name}-${tag}`, { clip: rect });
    };
    // A see-through surface shows the colour in every round. The shop replays its reaction
    // preview every 1.8 s from a timer, and a replay that hit only the green shot read as 0.7 %
    // see-through, so a round that differs is measured again (three rounds at most).
    let share = 1;
    for (let round = 0; round < 3 && share > 0; round += 1) {
      if (round) await settle(700);
      const a = await paint('#ff00ff', 'magenta');
      const g = await paint('#00ff00', 'green');
      const a2 = await paint('#ff00ff', 'magenta-again');
      share = Math.min(share, await dec.changed(a, g, a2));
    }
    await page.evaluate(() => window.__e2eUndo && window.__e2eUndo());
    check(share === 0, `${name}: ${sel} is opaque (${(share * 100).toFixed(1)}% of it shows what is behind)`);
  };

  try {
    await page.goto(`${ORIGIN}/index.html`, { waitUntil: 'domcontentloaded', timeout: 60000 });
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
    await waitFor('app shell', () => !!document.querySelector('.rail-btn') && !document.getElementById('boot-splash'));
    const cls = await page.evaluate(() => document.documentElement.className);
    check(/tauri-app/.test(cls) && /glass-desktop/.test(cls) && !/gd-lite/.test(cls), `Tauri shell with full glass (${cls})`);
    await settle(800);
    await windowOpaque('main');

    // Settings (Hesabım).
    await page.locator('.rail-btn[aria-label="Kullanıcı Ayarları"]').first().click({ timeout: 10000 });
    await page.locator('.s3-row[data-nav="desktop"]').first().waitFor({ state: 'visible', timeout: 15000 });
    await settle(900);
    await windowOpaque('settings');
    const behind = await page.evaluate(() => {
      const root = document.querySelector('.app-root');
      const rail = document.querySelector('.nav-rail');
      const vis = (n) => { if (!n) return false; const s = getComputedStyle(n); const r = n.getBoundingClientRect(); return s.visibility === 'visible' && s.display !== 'none' && Number(s.opacity) > 0.9 && r.width > 0 && r.height > 0; };
      return { root: vis(root), rail: vis(rail) };
    });
    check(behind.root && behind.rail, `the app stays visible behind Settings (${JSON.stringify(behind)})`);
    await seeThrough('settings-account', '.user-settings.is-desktop');
    await page.locator('.s3-row[data-nav="appearance"]').first().click({ timeout: 10000 });
    await settle(700);
    await seeThrough('settings-appearance', '.user-settings.is-desktop');
    const shopRow = page.locator('.s3-row[data-nav="shop"]');
    if (await shopRow.count()) {
      await shopRow.first().click({ timeout: 10000 });
      await settle(1500);
      await seeThrough('settings-shop', '.user-settings.is-desktop');
    }

    // Confirm dialog over Settings (log out).
    await page.locator('.s3-side-out .s3-row').first().click({ timeout: 10000 });
    await page.locator('.g-alert').first().waitFor({ state: 'visible', timeout: 10000 });
    await settle(600);
    await windowOpaque('confirm');
    await seeThrough('confirm', '.g-alert', 12);
    await page.locator('.g-alert .g-alert-btn.is-cancel').first().click({ timeout: 5000 });
    await settle(500);
    // Close Settings with its own button (the shop tab keeps Escape for its search).
    await page.evaluate(() => {
      const btns = [...document.querySelectorAll('.user-settings .us-icon-btn')];
      (btns.find((b) => b.offsetParent) || btns[0])?.click();
    });
    await page.waitForFunction(() => !document.querySelector('.user-settings-shell'), null, { timeout: 10000 });
    await settle(400);

    // Status menu (user panel avatar).
    const statusOpened = await page.evaluate(() => {
      const el = document.querySelector('.uvp-avatar, .uvp-me button, .user-voice-panel .uvp-user, [data-status-trigger]');
      if (!el) return false;
      el.click();
      return true;
    });
    if (statusOpened) {
      await settle(500);
      if (await page.locator('.status-picker').count()) {
        await windowOpaque('status-menu');
        await seeThrough('status-menu', '.status-picker', 8);
      } else {
        problems.push(`[${theme}] status menu did not open`);
      }
      await page.keyboard.press('Escape');
      await settle(300);
    } else {
      problems.push(`[${theme}] no user panel avatar`);
    }

    // DM row context menu.
    const row = page.locator('.conv-row, .dm-row, .dm-item, .sidebar-conversation, [data-conv-id]').first();
    if (await row.count()) {
      await row.click({ button: 'right', timeout: 5000 });
      await settle(500);
      const menu = await page.evaluate(() => ['.gd-row-menu', '.g-menu', '.grp-menu', '.context-menu'].find((s) => document.querySelector(s)) || null);
      if (menu) {
        await windowOpaque('context-menu');
        await seeThrough('context-menu', menu, 6);
      } else {
        problems.push(`[${theme}] the DM row context menu did not open`);
      }
      await page.keyboard.press('Escape');
      await settle(300);
    } else {
      problems.push(`[${theme}] no DM row`);
    }

    // Update card.
    await page.evaluate(() => window.__TAURI__.event.emit('update:ready', { version: '4.3.0', deferred: false }));
    await waitFor('update card', () => !!document.querySelector('.electron-update-toast'));
    // Input wakes an idle window (app-backgrounded.css pauses the card's entrance while idle).
    await page.mouse.move(640, 420);
    await page.mouse.move(660, 430);
    await waitFor('update card entrance', () => { const c = document.querySelector('.electron-update-toast .eut-card'); return !!c && getComputedStyle(c).opacity === '1' && c.getAnimations().every((a) => a.playState !== 'running'); }, 10000);
    await settle(300);
    await seeThrough('update-card', '.electron-update-toast .eut-card', 10);
    await page.evaluate(() => document.querySelector('.electron-update-toast')?.remove());

    // A DM: the photo opens the image viewer; its author's avatar opens the profile sheet.
    await row.click({ timeout: 5000 });
    await waitFor('photo in the DM', () => {
      const im = document.querySelector('[data-message-id="e2e-photo"] .message-image');
      return !!(im && im.complete && im.naturalWidth > 0);
    });
    await settle(600);
    await page.locator('[data-message-id="e2e-photo"] .message-image').first().click({ timeout: 10000 });
    await page.locator('.mv-root .mv-top').first().waitFor({ state: 'visible', timeout: 10000 });
    await settle(800);
    await windowOpaque('image-viewer');
    await seeThrough('image-viewer-bar', '.mv-root .mv-top', 10);
    await page.keyboard.press('Escape');
    await page.waitForFunction(() => !document.querySelector('.mv-root'), null, { timeout: 10000 });
    await settle(400);
    await page.evaluate(() => document.querySelector('.message-group .message-avatar')?.click());
    await page.locator('.pfs-heavy').first().waitFor({ state: 'visible', timeout: 8000 }).catch(() => {});
    if (await page.locator('.pfs-heavy').count()) {
      await settle(900);
      await windowOpaque('profile');
      await seeThrough('profile', '.pfs-heavy', 16);
      await page.keyboard.press('Escape');
      await settle(400);
    } else {
      problems.push(`[${theme}] the profile sheet did not open`);
    }

    check(errors.length === 0, `no page error${errors.length ? `: ${errors.slice(0, 3).join(' | ')}` : ''}`);
  } catch (err) {
    problems.push(`[${theme}] ${String(err && err.message || err)}`);
    await shot('failure').catch(() => {});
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
  for (const theme of (process.env.DESCALL_E2E_THEMES || 'dark,light').split(',')) await run(browser, b, theme, problems);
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
