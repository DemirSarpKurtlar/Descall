'use strict';

/**
 * Toast "Cam kart" e2e (owner pick draft A, docs/design/toasts/draft-a.*).
 *
 * Same harness as typingStrip.e2e.cjs: the built dist plus an in-process mock API +
 * Socket.IO server on 127.0.0.1, every other URL aborted. The presence toast comes
 * from the real App path (socket `friend:accepted`); the other kinds are pushed
 * through the DEV-only `descall:glass-qa-toast` hook of ToastContext, so the build
 * must be a development build. Checks per device:
 *   - the stack sits top right, under the chat header pills (desktop) / under the
 *     status bar across the width (phone), never off screen;
 *   - one glass card per toast with its kind class, icon tile, close x, role
 *     status / alert and aria-live;
 *   - at most 3 visible, the rest folded into "+N bildirim daha", which expands;
 *   - the time line shrinks, stops while the pointer is on the card;
 *   - Esc closes the focused card, the action button is a focusable button and runs;
 *   - the in-app Reduce motion switch (html.reduce-motion) keeps the line still.
 * With DESCALL_E2E_SHOTS set it saves screenshots (docs/design/toasts/built-*.png).
 *
 * Run from frontend/ against a development build that points at the mock:
 *   NODE_ENV=development VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 \
 *     npx vite build --mode development --outDir dist-e2e
 *   node e2e/toastGlass.e2e.cjs
 * Env: PLAYWRIGHT_CORE, CHROME_PATH, DESCALL_E2E_DIST, DESCALL_E2E_SHOTS, DESCALL_E2E_PREFIX,
 *      DESCALL_E2E_DEVICES=desktop,desktop-light,iphone, DESCALL_E2E_PORT.
 * Prints "[e2e-toast] OK" and exits 0, or "[e2e-toast] FAIL <reason>" and exits 1.
 */

const fs = require('fs');
const path = require('path');
const http = require('http');

const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const { Server } = require(require.resolve('socket.io', { paths: [path.join(__dirname, '../backend/node_modules'), path.join(__dirname, '../node_modules'), __dirname] }));

const DIST = process.env.DESCALL_E2E_DIST || path.join(__dirname, '../dist-e2e');
const PORT = Number(process.env.DESCALL_E2E_PORT || 5361);
const SHOTS = process.env.DESCALL_E2E_SHOTS || '';
const PREFIX = process.env.DESCALL_E2E_PREFIX || 'built';
const DEVICES = (process.env.DESCALL_E2E_DEVICES || 'desktop,desktop-light,iphone').split(',').map((s) => s.trim()).filter(Boolean);
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const log = (...a) => console.log('[e2e-toast]', ...a);

const photo = (a, b) => `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="64" height="64" fill="url(#g)"/><circle cx="32" cy="25" r="11" fill="rgba(255,255,255,.82)"/><path d="M12 64c2-13 10-20 20-20s18 7 20 20z" fill="rgba(255,255,255,.82)"/></svg>`
)}`;

const ME = { id: '00000000-0000-4000-8000-0000000000f1', username: 'demir', displayName: 'Demir', display_name: 'Demir', birthDate: '2000-05-05', emailVerified: true, language: 'tr', blockedUsers: [], status: 'online' };
const mk = (n, username, displayName, avatarUrl) => ({ id: `00000000-0000-4000-8000-00000000f0${n}`, username, displayName, display_name: displayName, status: 'online', avatarUrl, createdAt: '2025-02-22T10:00:00.000Z' });
const AYSE = mk(1, 'ayse', 'Ayşe', photo('#f06292', '#8e244d'));
const MERT = mk(2, 'mert', 'Mert', photo('#5c8cff', '#27318f'));
const sender = (u) => ({ id: u.id, username: u.username, displayName: u.displayName, display_name: u.displayName, avatarUrl: u.avatarUrl });
const iso = (minAgo) => new Date(Date.now() - minAgo * 60000).toISOString();
const LINES = ['Bu akşam kim var? Saat 22\'de sesliye girelim.', 'Ben varım, on dakika gecikebilirim.', 'Yeni haritayı da deneriz bence.', 'Tamamdır, odayı ben açarım.', 'Kulaklığım şarjda, birazdan geliyorum.'];
function dmMessages() {
  return LINES.map((text, i) => {
    const mine = i % 2 === 1;
    return { id: `tg-d-${i + 1}`, from: sender(mine ? ME : AYSE), to: { id: mine ? AYSE.id : ME.id }, text, mediaUrl: null, mediaType: null, timestamp: iso(40 - i * 5), deliveredAt: iso(40 - i * 5), readAt: null, editHistory: [], reactions: [] };
  });
}

function api(p) {
  if (/\/auth\/me$/.test(p)) return { user: ME };
  if (/\/friends\/mutual\//.test(p)) return { mutualFriends: [], mutualServers: [] };
  if (/\/promo\/popup$/.test(p)) return { popup: null };
  if (/\/dm\/[^/]+\/messages$/.test(p)) return { withUserId: AYSE.id, messages: dmMessages(), hasMore: false };
  if (/\/dm\/previews$/.test(p)) return { dmPreviewsByPeer: { [AYSE.id]: 'Kulaklığım şarjda' }, dmLastActivityByPeer: { [AYSE.id]: iso(20) }, previews: {} };
  if (/\/friends(\/list)?$/.test(p)) return { friends: [AYSE, MERT] };
  const last = p.split('/').filter(Boolean).pop() || 'items';
  const out = { items: [], friends: [], requests: [], servers: [], groups: [], conversations: [], messages: [], notifications: [], prefs: {} };
  out[last] = Array.isArray(out[last]) ? out[last] : [];
  return out;
}
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.webm': 'video/webm', '.mp4': 'video/mp4' };
const API_RE = /^\/(api|auth|friends|groups|servers|calls|media|dm|reports|reactions|admin|health|maintenance|users|notifications|activity|analytics|store|shop|push|me|settings|blocks|presence)(\/|$)/;
function serve(req, res) {
  const url = new URL(req.url, 'http://127.0.0.1');
  res.setHeader('access-control-allow-origin', '*');
  res.setHeader('access-control-allow-headers', '*');
  res.setHeader('access-control-allow-methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
  if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }
  const file = path.join(DIST, decodeURIComponent(url.pathname));
  const accept = String(req.headers.accept || '');
  if (url.pathname !== '/' && file.startsWith(DIST) && fs.existsSync(file) && fs.statSync(file).isFile()) {
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream' });
    return fs.createReadStream(file).pipe(res);
  }
  if (API_RE.test(url.pathname) && !accept.startsWith('text/html')) {
    req.resume();
    req.on('end', () => {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(api(url.pathname)));
    });
    return undefined;
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  return fs.createReadStream(path.join(DIST, 'index.html')).pipe(res);
}
const sockets = new Set();
function startServer() {
  const server = http.createServer(serve);
  const io = new Server(server, { cors: { origin: '*' } });
  io.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('disconnect', () => sockets.delete(socket));
    socket.emit('connected', { user: ME, message: 'ok' });
    socket.emit('friend:list', [{ ...AYSE, lastMessage: 'Kulaklığım şarjda', lastActivity: iso(20) }, { ...MERT, lastActivity: iso(90) }]);
    socket.emit('friend:requests', []);
    socket.emit('users:update', [ME, AYSE, MERT].map((u) => ({ ...sender(u), status: 'online' })));
    socket.on('app:ping', (ack) => { if (typeof ack === 'function') ack(Date.now()); });
  });
  return new Promise((resolve) => server.listen(PORT, '127.0.0.1', () => resolve({ server, io, port: server.address().port })));
}
// Real App path: the requester's side hears who accepted (presence card).
const accepted = (u) => { for (const s of sockets) s.emit('friend:accepted', { by: sender(u) }); };

const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const DEV = {
  desktop: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, light: false },
  'desktop-light': { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, light: true },
  iphone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: IPHONE_UA, light: false, phone: true },
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(page, label, fn, arg, timeoutMs = 15000) {
  const t0 = Date.now();
  let last;
  while (Date.now() - t0 < timeoutMs) {
    try { last = await page.evaluate(fn, arg); } catch (err) { last = `ERR ${err.message}`; }
    if (last && last.ok) return last;
    await sleep(120);
  }
  throw new Error(`${label}: not reached (last ${JSON.stringify(last)})`);
}
async function shot(page, name, clip) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${PREFIX}-${name}.png`), ...(clip ? { clip } : {}) });
}
async function stackClip(page, pad = 16) {
  return page.evaluate((pad) => {
    const els = [...document.querySelectorAll('.t2-stack .t2, .t2-stack .t2-more')].map((e) => e.getBoundingClientRect()).filter((r) => r.height > 0);
    if (!els.length) return null;
    const top = Math.min(...els.map((r) => r.top));
    const bottom = Math.max(...els.map((r) => r.bottom));
    const left = Math.min(...els.map((r) => r.left));
    const right = Math.max(...els.map((r) => r.right));
    const x = Math.max(0, left - pad * 3);
    const y = Math.max(0, top - pad * 4);
    return { x, y, width: Math.min(window.innerWidth - x, right - x + pad), height: Math.min(window.innerHeight - y, bottom - y + pad) };
  }, pad);
}
async function dismissBanner(page) {
  await page.evaluate(() => { const b = document.querySelector('.app-notif-banner'); const btns = b ? b.querySelectorAll('button') : []; if (btns.length) btns[btns.length - 1].click(); });
  await sleep(300);
}
async function openDm(page, name) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const clicked = await page.evaluate((name) => {
      const el = [...document.querySelectorAll('.dm-name')].find((e) => e.textContent.trim() === name && e.getBoundingClientRect().width > 0);
      if (!el) return false;
      (el.closest('button, [role="button"], .dm-item') || el).click();
      return true;
    }, name);
    if (clicked) {
      const ok = await waitFor(page, `open ${name}`, () => ({ ok: document.querySelectorAll('.message-bubble[data-message-id]').length >= 3 }), null, 5000).then(() => true, () => false);
      if (ok) { await sleep(600); return; }
    }
    await sleep(600);
  }
  throw new Error(`could not open ${name}`);
}

// Push a toast through ToastContext's DEV hook. `action` adds a button that records a click.
const push = (page, message, type, meta = {}) => page.evaluate(([message, type, meta]) => {
  const m = { ...meta };
  if (m.__action) {
    const label = m.__action;
    delete m.__action;
    m.actionLabel = label;
    m.onOpen = () => { window.__toastActions = (window.__toastActions || 0) + 1; };
  }
  window.dispatchEvent(new CustomEvent('descall:glass-qa-toast', { detail: { message, type, meta: m } }));
}, [message, type, meta]);
const clearAll = async (page) => {
  for (let i = 0; i < 12; i += 1) {
    const left = await page.evaluate(() => {
      const x = document.querySelector('.t2-stack .t2 .t2-x');
      if (x) x.click();
      return document.querySelectorAll('.t2-stack .t2').length;
    });
    if (!left) break;
    await sleep(260);
  }
  await sleep(400);
};

const readStack = () => {
  const stack = document.querySelector('.t2-stack');
  const cards = [...document.querySelectorAll('.t2-stack .t2')];
  const sr = stack && stack.getBoundingClientRect();
  const rects = cards.map((c) => c.getBoundingClientRect());
  const header = [...document.querySelectorAll('.main-panel .chat-header, .main-panel .conversation-header, .main-panel header, .main-panel .header-identity')].map((e) => e.getBoundingClientRect()).filter((r) => r.height > 0 && r.top < 200);
  const more = document.querySelector('.t2-stack .t2-more');
  return {
    ok: cards.length > 0,
    count: cards.length,
    kinds: cards.map((c) => c.dataset.kind),
    roles: cards.map((c) => `${c.getAttribute('role')}/${c.getAttribute('aria-live')}`),
    icons: cards.filter((c) => c.querySelector('.t2-ic, .t2-av, .t2-lead')).length,
    closes: cards.filter((c) => c.querySelector('button.t2-x[aria-label]')).length,
    more: more ? more.textContent.trim() : '',
    moreExpanded: more ? more.getAttribute('aria-expanded') : null,
    right: sr ? Math.round(window.innerWidth - Math.max(...rects.map((r) => r.right))) : null,
    left: rects.length ? Math.round(Math.min(...rects.map((r) => r.left))) : null,
    top: rects.length ? Math.round(Math.min(...rects.map((r) => r.top))) : null,
    bottom: rects.length ? Math.round(Math.max(...rects.map((r) => r.bottom))) : null,
    headerBottom: header.length ? Math.round(Math.max(...header.map((r) => r.bottom))) : null,
    width: rects.length ? Math.round(rects[0].width) : 0,
    blur: cards[0] ? getComputedStyle(cards[0]).backdropFilter || getComputedStyle(cards[0]).webkitBackdropFilter || '' : '',
    bg: cards[0] ? getComputedStyle(cards[0]).backgroundColor : '',
  };
};
const lineScale = (i = 0) => {
  const line = document.querySelectorAll('.t2-stack .t2 .t2-time')[i];
  if (!line) return { ok: false };
  const t = getComputedStyle(line).transform;
  const m = /matrix\(([^,]+)/.exec(t);
  return { ok: true, scale: m ? Number(m[1]) : 1 };
};

async function runDevice(browser, base, dev) {
  const d = DEV[dev];
  const ctx = await browser.newContext({ viewport: d.viewport, deviceScaleFactor: d.deviceScaleFactor, isMobile: d.isMobile, hasTouch: d.hasTouch, ...(d.userAgent ? { userAgent: d.userAgent } : {}), locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: d.light ? 'light' : 'dark' });
  await ctx.route('**/*', (r) => {
    const u = r.request().url();
    if (/^(data|blob):/.test(u) || u.startsWith(base)) return r.continue();
    return r.abort();
  });
  await ctx.addInitScript(([api, me, light]) => {
    window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
    try { Object.defineProperty(Navigator.prototype, 'hardwareConcurrency', { get: () => 8 }); } catch { /* ignore */ }
    if (!sessionStorage.getItem('tg-init')) {
      sessionStorage.setItem('tg-init', '1');
      localStorage.setItem('descall_language', 'tr');
      localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
      localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
      localStorage.setItem('descall_token', 'e2e.fake.token');
      localStorage.setItem('descall_user', JSON.stringify(me));
      if (light) localStorage.setItem('descall_user_settings', JSON.stringify({ darkMode: false }));
    }
  }, [base, ME, d.light]);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  const problems = [];
  const check = (cond, msg) => { if (!cond) problems.push(`${dev}: ${msg}`); else log(`${dev}: ok - ${msg}`); };
  const LONG = { duration: 120000 };

  try {
    await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitFor(page, `${dev} chat list`, () => ({ ok: [...document.querySelectorAll('.dm-name')].some((e) => e.textContent.trim() === 'Ayşe' && e.getBoundingClientRect().width > 0) }), null, 30000);
    await waitFor(page, `${dev} splash gone`, () => ({ ok: !document.getElementById('boot-splash') }), null, 15000);
    await dismissBanner(page);
    await openDm(page, 'Ayşe');
    await clearAll(page);
    const cls = await page.evaluate(() => document.documentElement.className);
    log(`${dev}: html class = ${cls.split(' ').filter((c) => /glass|gd-|lite|solid|reduce/.test(c)).join(' ')}`);

    // 1. Presence from the real socket path, then four other kinds: 5 toasts, 3 shown.
    await push(page, 'Davet bağlantısı kopyalandı', 'success', LONG);
    await push(page, 'Profil ayarların kaydedildi', 'info', { ...LONG, subtitle: 'Değişiklikler tüm cihazlarında görünecek.' });
    await push(page, 'Sunucu sınırına yaklaştın', 'warning', { ...LONG, subtitle: '200 sunucudan 196 tanesindesin.' });
    await push(page, 'Mesaj gönderilemedi', 'error', { ...LONG, subtitle: 'Bağlantı koptu. İnternetin geri gelince tekrar dene.', __action: 'Tekrar dene', action: 'retry' });
    await sleep(300);
    accepted(MERT);
    await waitFor(page, 'presence toast', () => ({ ok: !!document.querySelector('.t2-stack .t2[data-kind="presence"]') }), null, 6000);
    // Keep the presence card (5 s) on screen for the shots: React reads mouseover as enter.
    await page.evaluate(() => document.querySelector('.t2-stack .t2[data-kind="presence"]')?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true })));
    await sleep(900);
    const s = await waitFor(page, 'stack of 5', readStack, null, 4000);
    check(s.count === 3, `at most 3 cards on screen (${s.count}, kinds ${s.kinds.join(',')})`);
    check(/\+2/.test(s.more) && s.moreExpanded === 'false', `the rest folds into "${s.more}"`);
    check(s.icons === s.count && s.closes === s.count, 'every card has its icon tile / photo and a labelled close x');
    check(s.kinds.join(',') === 'presence,error,warning', `newest first (${s.kinds.join(',')})`);
    check(s.roles.join(' ') === 'status/polite alert/assertive alert/assertive', `role / aria-live (${s.roles.join(' ')})`);
    if (d.phone) {
      check(s.left >= 6 && s.right >= 6 && s.left <= 14 && s.right <= 14, `phone: full width with side margins (left ${s.left}, right ${s.right})`);
      check(s.headerBottom == null ? (s.top >= 56 && s.top <= 120) : s.top >= s.headerBottom + 4, `phone: under the top buttons (card top ${s.top}, header bottom ${s.headerBottom})`);
    } else {
      check(s.right >= 16 && s.right <= 32, `desktop: on the right edge (${s.right}px in)`);
      check(s.width >= 320 && s.width <= 360, `desktop: card width ${s.width}`);
      check(s.headerBottom == null || s.top >= s.headerBottom - 2, `desktop: under the chat header pills (card top ${s.top}, header bottom ${s.headerBottom})`);
    }
    const lines = await page.evaluate(() => [...document.querySelectorAll('.t2-stack .t2')].map((c) => {
      const l = c.querySelector('.t2-time');
      if (!l) return 'none';
      const cs = getComputedStyle(l);
      const r = l.getBoundingClientRect();
      return `${c.dataset.kind}:${cs.transform}:${cs.backgroundColor}:${Math.round(r.width)}x${Math.round(r.height)}@${Math.round(r.top)}:${cs.opacity}:${cs.display}`;
    }));
    log(`${dev}: lines ${lines.join(' | ')}`);
    check(lines.every((l) => l !== 'none' && !/matrix\(0,/.test(l)), 'every card shows its time line');
    check(/blur/.test(s.blur), `glass material (backdrop ${s.blur || 'none'}, fill ${s.bg})`);
    const tag = dev === 'desktop' ? 'desktop-dark' : dev;
    await shot(page, tag);
    if (dev === 'desktop') {
      await shot(page, 'stack', await stackClip(page));
      await page.click('.t2-stack .t2-more');
      await sleep(600);
      const e = await page.evaluate(readStack);
      check(e.count === 5 && e.moreExpanded === 'true', `"+N" expands to all ${e.count}`);
      await shot(page, 'stack-expanded', await stackClip(page));
      await page.click('.t2-stack .t2-more');
      await sleep(500);
    }

    // 2. Action: focusable button that runs and closes the card; Esc closes the focused card.
    await clearAll(page);
    await push(page, 'Mesaj silindi', 'success', { ...LONG, __action: 'Geri al', action: 'undo' });
    await push(page, 'Dosya yükleniyor', 'progress', { progress: 0.62, subtitle: 'tatil-fotolari.zip · 12,4 MB' });
    await sleep(700);
    await page.mouse.move(5, 5);
    if (!d.phone) await shot(page, d.light ? 'action-light' : 'action', await stackClip(page));
    else await shot(page, 'iphone-action');
    const focus = await page.evaluate(() => {
      const btn = [...document.querySelectorAll('.t2-stack .t2 .t2-act')].find((b) => b.textContent.includes('Geri al'));
      if (!btn) return { ok: false };
      btn.focus();
      return { ok: document.activeElement === btn, tag: btn.tagName };
    });
    check(focus.ok && focus.tag === 'BUTTON', 'the action is a focusable button');
    await page.keyboard.press('Enter');
    await sleep(500);
    const afterAct = await page.evaluate(() => ({ ok: true, clicks: window.__toastActions || 0, undo: [...document.querySelectorAll('.t2-stack .t2')].some((c) => c.textContent.includes('Mesaj silindi')) }));
    check(afterAct.clicks === 1 && !afterAct.undo, 'Enter on "Geri al" runs it and closes the card');
    const prog = await page.evaluate(() => {
      const bar = document.querySelector('.t2-stack .t2 [role="progressbar"]');
      return { ok: !!bar, now: bar && bar.getAttribute('aria-valuenow') };
    });
    check(prog.ok && prog.now === '62', `progress card reports 62 % (${prog.now})`);
    await page.evaluate(() => document.querySelector('.t2-stack .t2[data-kind="progress"] .t2-x')?.focus());
    await page.keyboard.press('Escape');
    await sleep(500);
    const esc = await page.evaluate(() => ({ ok: true, left: document.querySelectorAll('.t2-stack .t2').length }));
    check(esc.left === 0, `Esc closes the focused card (${esc.left} left)`);

    // 3. Time line: shrinks, holds while hovered (desktop), still under html.reduce-motion.
    if (!d.phone) {
      await push(page, 'Ayarlar kaydedildi', 'success', { duration: 6000 });
      await sleep(1300);
      const a = await page.evaluate(lineScale);
      check(a.ok && a.scale < 0.95 && a.scale > 0.4, `time line shrinks (${a.scale && a.scale.toFixed(2)})`);
      const box = await page.evaluate(() => { const r = document.querySelector('.t2-stack .t2').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
      await page.mouse.move(box.x, box.y);
      await sleep(300);
      const h1 = await page.evaluate(lineScale);
      await sleep(1500);
      const h2 = await page.evaluate(lineScale);
      check(Math.abs(h1.scale - h2.scale) < 0.02, `hover holds the line (${h1.scale.toFixed(2)} -> ${h2.scale.toFixed(2)})`);
      await page.mouse.move(5, 5);
      await clearAll(page);

      // The card really leaves on its own: a lone toast (the newest card) and a refreshed
      // duplicate both used to stay forever ("takılı bildirim", the line moved, the timer did not).
      await push(page, 'Kıvanç Akkent\'i dürttün', 'success', { duration: 1500 });
      await sleep(2600);
      const lone = await page.evaluate(() => ({ ok: true, n: document.querySelectorAll('.t2-stack .t2').length }));
      check(lone.n === 0, `a lone toast closes by itself (${lone.n} left)`);
      await push(page, 'Bağlantı kopyalandı', 'success', { duration: 1500 });
      await sleep(700);
      await push(page, 'Bağlantı kopyalandı', 'success', { duration: 1500 });
      await sleep(2600);
      const dup = await page.evaluate(() => ({ ok: true, n: document.querySelectorAll('.t2-stack .t2').length }));
      check(dup.n === 0, `a refreshed duplicate closes by itself (${dup.n} left)`);
      await clearAll(page);

      await page.evaluate(() => document.documentElement.classList.add('reduce-motion'));
      await push(page, 'Hareket azaltıldı', 'info', { duration: 6000 });
      await sleep(1200);
      const r = await page.evaluate(lineScale);
      check(r.ok && r.scale > 0.98, `html.reduce-motion: the line stays full (${r.scale && r.scale.toFixed(2)})`);
      await page.evaluate(() => document.documentElement.classList.remove('reduce-motion'));
      await clearAll(page);
    }
  } catch (err) {
    await shot(page, `${dev}-fail`).catch(() => {});
    problems.push(`${dev}: ${err && err.message ? err.message : err}`);
  }
  if (errors.length) problems.push(`${dev}: page errors: ${errors.join(' | ')}`);
  await ctx.close();
  return problems;
}

(async () => {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) { console.error(`[e2e-toast] FAIL no ${DIST}/index.html (build it first, see the header)`); process.exit(1); }
  const { server, io, port } = await startServer();
  const base = `http://127.0.0.1:${port}`;
  const browser = await pw.chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--lang=tr-TR', '--font-render-hinting=none'] });
  const problems = [];
  try {
    for (const dev of DEVICES) {
      try { problems.push(...await runDevice(browser, base, dev)); } catch (err) { problems.push(`${dev}: ${err && err.stack ? err.stack.split('\n').slice(0, 3).join(' ') : err}`); }
    }
  } finally {
    await browser.close().catch(() => {});
    io.close(); server.close();
  }
  if (problems.length) { console.error(`[e2e-toast] FAIL ${problems.length} problem(s):\n  - ${problems.join('\n  - ')}`); process.exit(1); }
  log('OK');
  process.exit(0);
})().catch((err) => { console.error('[e2e-toast] FAIL', err && err.stack ? err.stack : err); process.exit(1); });
