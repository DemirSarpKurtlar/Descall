'use strict';

/**
 * Typing strip e2e (typing-avatars draft A "Yığın ve balon", desktop web + iPhone glass).
 *
 * Same harness as messagingPhase4.e2e.cjs: the built dist plus an in-process mock
 * API + Socket.IO server on 127.0.0.1, every other URL aborted. A group with five
 * members (photos for three, initials for two) and a DM. The mock socket sends
 * `typing:update` like the real server (display name, no photo on the wire: photos
 * come from the group members, the model's fallback path). Checks per device:
 *   - 1 / 2 / 3 / 5 typers: photos in the stack (max 3, then "+2"), the sentence
 *     ("Ayşe yazıyor", "Ayşe ve Mert yazıyor", "Ayşe, Mert ve Zeynep yazıyor",
 *     "Ayşe, Mert ve 3 kişi daha yazıyor"), the dots bubble;
 *   - the strip sits between the last message and the composer: never over a
 *     message bubble, never over the composer, its left edge on the + button;
 *   - it clears itself 3.5 s after the last typing event;
 *   - DM: one photo.
 * With DESCALL_E2E_SHOTS set it saves screenshots (docs/design/typing-avatars/built-*.png).
 * DESCALL_E2E_BEFORE=1 only takes the same shots (for a build without the strip).
 *
 * Run from frontend/ against a build that points at the mock:
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 \
 *     npx vite build --outDir dist-e2e
 *   node e2e/typingStrip.e2e.cjs
 * Env: PLAYWRIGHT_CORE, CHROME_PATH, DESCALL_E2E_DIST, DESCALL_E2E_SHOTS, DESCALL_E2E_PREFIX,
 *      DESCALL_E2E_DEVICES=desktop,iphone,desktop-light,desktop-classic, DESCALL_E2E_PORT.
 * Prints "[e2e-typing] OK" and exits 0, or "[e2e-typing] FAIL <reason>" and exits 1.
 */

const fs = require('fs');
const path = require('path');
const http = require('http');

const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const { Server } = require(require.resolve('socket.io', { paths: [path.join(__dirname, '../backend/node_modules'), __dirname] }));

const DIST = process.env.DESCALL_E2E_DIST || path.join(__dirname, '../dist-e2e');
const PORT = Number(process.env.DESCALL_E2E_PORT || 5361);
const SHOTS = process.env.DESCALL_E2E_SHOTS || '';
const PREFIX = process.env.DESCALL_E2E_PREFIX || 'built';
const BEFORE = process.env.DESCALL_E2E_BEFORE === '1';
const DEVICES = (process.env.DESCALL_E2E_DEVICES || 'desktop,iphone,desktop-light,desktop-classic').split(',').map((s) => s.trim()).filter(Boolean);
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const log = (...a) => console.log('[e2e-typing]', ...a);

// Stand-in photos: a gradient with a head-and-shoulders silhouette (no external image).
const photo = (a, b) => `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="64" height="64" fill="url(#g)"/><circle cx="32" cy="25" r="11" fill="rgba(255,255,255,.82)"/><path d="M12 64c2-13 10-20 20-20s18 7 20 20z" fill="rgba(255,255,255,.82)"/></svg>`
)}`;

const ME = { id: '00000000-0000-4000-8000-0000000000f1', username: 'demir', displayName: 'Demir', display_name: 'Demir', birthDate: '2000-05-05', emailVerified: true, language: 'tr', blockedUsers: [], status: 'online' };
const mk = (n, username, displayName, avatarUrl) => ({ id: `00000000-0000-4000-8000-00000000f0${n}`, username, displayName, display_name: displayName, status: 'online', avatarUrl, createdAt: '2025-02-22T10:00:00.000Z' });
const AYSE = mk(1, 'ayse', 'Ayşe', photo('#f06292', '#8e244d'));
const MERT = mk(2, 'mert', 'Mert', photo('#5c8cff', '#27318f'));
const ZEYNEP = mk(3, 'zeynep', 'Zeynep', photo('#ffb74d', '#a35a12'));
const CAN = mk(4, 'can', 'Can', null);
const DENIZ = mk(5, 'deniz', 'Deniz', null);
const PEOPLE = [AYSE, MERT, ZEYNEP, CAN, DENIZ];
const GROUP_ID = '00000000-0000-4000-8000-0000000000b1';
const sender = (u) => ({ id: u.id, username: u.username, displayName: u.displayName, display_name: u.displayName, avatarUrl: u.avatarUrl });
// What the real server relays (lib/typingUser.js): display name, https photo only (none here).
const wire = (u) => ({ id: u.id, username: u.username, displayName: u.displayName });
const iso = (minAgo) => new Date(Date.now() - minAgo * 60000).toISOString();

const LINES = ['Bu akşam kim var? Saat 22\'de sesliye girelim.', 'Ben varım, on dakika gecikebilirim.', 'Yeni haritayı da deneriz bence.', 'Tamamdır, odayı ben açarım.', 'Kulaklığım şarjda, birazdan geliyorum.', 'Ekran paylaşımıyla haritayı gösterebilirim.'];
function groupMessages() {
  const who = [MERT, ZEYNEP, ZEYNEP, ME, CAN, AYSE];
  return LINES.map((content, i) => ({ id: `ty-g-${i + 1}`, group_id: GROUP_ID, sender_id: who[i].id, sender: sender(who[i]), content, created_at: iso(30 - i * 4), reactions: [] }));
}
function dmMessages() {
  return LINES.slice(0, 5).map((text, i) => {
    const mine = i % 2 === 1;
    return { id: `ty-d-${i + 1}`, from: sender(mine ? ME : AYSE), to: { id: mine ? AYSE.id : ME.id }, text, mediaUrl: null, mediaType: null, timestamp: iso(40 - i * 5), deliveredAt: iso(40 - i * 5), readAt: null, editHistory: [], reactions: [] };
  });
}
const GROUP = () => ({ id: GROUP_ID, name: 'Gece Ekibi', ownerId: ME.id, owner_id: ME.id, memberCount: 6, members: [ME, ...PEOPLE].map((u) => ({ ...sender(u), role: u.id === ME.id ? 'owner' : 'member' })), memberIds: [ME.id, ...PEOPLE.map((u) => u.id)], lastMessage: 'Ayşe: Ekran paylaşımıyla haritayı gösterebilirim.', lastActivity: iso(10) });

function api(p) {
  if (/\/auth\/me$/.test(p)) return { user: ME };
  if (/\/friends\/mutual\//.test(p)) return { mutualFriends: [], mutualServers: [] };
  if (/\/promo\/popup$/.test(p)) return { popup: null };
  if (/\/dm\/[^/]+\/messages$/.test(p)) return { withUserId: AYSE.id, messages: dmMessages(), hasMore: false };
  if (/\/dm\/previews$/.test(p)) return { dmPreviewsByPeer: { [AYSE.id]: 'Kulaklığım şarjda' }, dmLastActivityByPeer: { [AYSE.id]: iso(20) }, previews: {} };
  if (/\/groups\/my$/.test(p)) return { groups: [GROUP()] };
  if (/\/groups\/[^/]+\/messages$/.test(p)) return { messages: groupMessages(), hasMore: false };
  if (/\/api\/read-receipts\/groups\/[^/]+$/.test(p)) return { reads: [] };
  if (/\/friends(\/list)?$/.test(p)) return { friends: [AYSE] };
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
    socket.emit('friend:list', [{ ...AYSE, lastMessage: 'Kulaklığım şarjda', lastActivity: iso(20) }]);
    socket.emit('friend:requests', []);
    socket.emit('users:update', [ME, ...PEOPLE].map((u) => ({ ...sender(u), status: 'online' })));
    socket.on('app:ping', (ack) => { if (typeof ack === 'function') ack(Date.now()); });
  });
  return new Promise((resolve) => server.listen(PORT, '127.0.0.1', () => resolve({ server, io, port: server.address().port })));
}
const typing = (payload) => { for (const s of sockets) s.emit('typing:update', payload); };
const groupTyping = (users, on = true) => users.forEach((u) => typing({ context: 'group', groupId: GROUP_ID, fromUser: wire(u), typing: on }));

const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const DEV = {
  desktop: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, light: false },
  'desktop-light': { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, light: true },
  iphone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: IPHONE_UA, light: false },
  // Classic desktop layout (desktop glass switched off on this device).
  'desktop-classic': { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, light: false, classic: true },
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
// The composer area (last messages + strip + composer) as a crop.
async function composerClip(page, height = 190) {
  return page.evaluate((h) => {
    const c = document.querySelector('.composer-container');
    const panel = document.querySelector('.main-panel');
    if (!c || !panel) return null;
    const r = c.getBoundingClientRect();
    const pr = panel.getBoundingClientRect();
    const bottom = Math.min(window.innerHeight, r.bottom + 6);
    return { x: Math.max(0, pr.left), y: Math.max(0, bottom - h), width: Math.min(pr.width, window.innerWidth - pr.left), height: h };
  }, height);
}
async function dismissBanner(page) {
  await page.evaluate(() => { const b = document.querySelector('.app-notif-banner'); const btns = b ? b.querySelectorAll('button') : []; if (btns.length) btns[btns.length - 1].click(); });
  await sleep(300);
}
async function openChat(page, name, minBubbles) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    await page.evaluate((name) => {
      const inList = [...document.querySelectorAll('.dm-name, .group-name')].some((e) => e.textContent.trim() === name && e.getBoundingClientRect().width > 0);
      if (inList) return;
      const want = name === 'Gece Ekibi' ? 'Gruplar' : 'Sohbetler';
      const nav = [...document.querySelectorAll('button, a, [role="tab"]')].find((b) => (b.getAttribute('aria-label') || b.textContent || '').trim() === want && b.getBoundingClientRect().width > 0);
      if (nav) nav.click();
      else { const back = document.querySelector('[data-mobile-back="1"]'); if (back) back.click(); }
    }, name);
    await sleep(500);
    const clicked = await page.evaluate((name) => {
      const el = [...document.querySelectorAll('.dm-name, .group-name')].find((e) => e.textContent.trim() === name && e.getBoundingClientRect().width > 0);
      if (!el) return false;
      (el.closest('button, [role="button"], .dm-item, .group-item') || el).click();
      return true;
    }, name);
    if (clicked) {
      const ok = await waitFor(page, `open ${name}`, (min) => ({ ok: document.querySelectorAll('.message-bubble[data-message-id]').length >= min }), minBubbles, 5000).then(() => true, () => false);
      if (ok) { await sleep(600); return; }
    }
    await sleep(600);
  }
  throw new Error(`could not open ${name}`);
}

// Geometry of the strip against the messages and the composer.
const measure = () => {
  const bar = document.querySelector('.composer-container > .chat-typing-bar');
  const tya = bar && bar.querySelector('.tya');
  const field = document.querySelector('.composer-container .composer-input, .composer-container textarea');
  const plus = document.querySelector('.composer-container .composer-left .composer-action-btn, .composer-container .composer-left button, .composer-container button');
  const bubbles = [...document.querySelectorAll('.message-bubble[data-message-id]')].map((b) => b.getBoundingClientRect()).filter((r) => r.height > 0);
  const sr = tya && tya.getBoundingClientRect();
  const fr = field && field.getBoundingClientRect();
  const pr = plus && plus.getBoundingClientRect();
  const lastBottom = bubbles.length ? Math.max(...bubbles.map((r) => r.bottom)) : 0;
  const overBubble = sr ? bubbles.some((r) => r.bottom > sr.top + 1 && r.top < sr.bottom - 1 && r.right > sr.left && r.left < sr.right) : false;
  return {
    ok: !!tya,
    avatars: tya ? tya.querySelectorAll('.tya-av').length : 0,
    more: tya && tya.querySelector('.tya-more') ? tya.querySelector('.tya-more').textContent.trim() : '',
    label: tya ? tya.querySelector('.tya-label').textContent.trim() : '',
    aria: tya ? tya.getAttribute('aria-label') : '',
    imgs: tya ? [...tya.querySelectorAll('.tya-av img')].filter((i) => i.complete && i.naturalWidth > 0).length : 0,
    dots: tya ? tya.querySelectorAll('.tya-bubble .typing-dot').length : 0,
    stripTop: sr ? Math.round(sr.top) : null,
    stripBottom: sr ? Math.round(sr.bottom) : null,
    fieldTop: fr ? Math.round(fr.top) : null,
    lastBubbleBottom: Math.round(lastBottom),
    overBubble,
    leftDelta: sr && pr ? Math.round(sr.left - pr.left) : null,
  };
};

async function runDevice(browser, base, dev) {
  const d = DEV[dev];
  const ctx = await browser.newContext({ viewport: d.viewport, deviceScaleFactor: d.deviceScaleFactor, isMobile: d.isMobile, hasTouch: d.hasTouch, ...(d.userAgent ? { userAgent: d.userAgent } : {}), locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: d.light ? 'light' : 'dark' });
  await ctx.route('**/*', (r) => {
    const u = r.request().url();
    if (/^(data|blob):/.test(u) || u.startsWith(base)) return r.continue();
    return r.abort();
  });
  await ctx.addInitScript(([api, me, light, classic]) => {
    window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
    try { Object.defineProperty(Navigator.prototype, 'hardwareConcurrency', { get: () => 8 }); } catch { /* ignore */ }
    if (!sessionStorage.getItem('ty-init')) {
      sessionStorage.setItem('ty-init', '1');
      localStorage.setItem('descall_language', 'tr');
      localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
      localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
      localStorage.setItem('descall_token', 'e2e.fake.token');
      localStorage.setItem('descall_user', JSON.stringify(me));
      if (light) localStorage.setItem('descall_user_settings', JSON.stringify({ darkMode: false }));
      if (classic) localStorage.setItem('descall:glass-desktop', '0');
    }
  }, [base, ME, d.light, !!d.classic]);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  const problems = [];
  const check = (cond, msg) => { if (BEFORE) return; if (!cond) problems.push(`${dev}: ${msg}`); else log(`${dev}: ok - ${msg}`); };
  const crop = true;

  try {
    await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitFor(page, `${dev} chat list`, () => ({ ok: [...document.querySelectorAll('.dm-name')].some((e) => e.textContent.trim() === 'Ayşe' && e.getBoundingClientRect().width > 0) }), null, 30000);
    // The boot splash plays its one-shot over the app (up to ~4.5 s); shots wait for it.
    await waitFor(page, `${dev} splash gone`, () => ({ ok: !document.getElementById('boot-splash') }), null, 15000);
    await dismissBanner(page);
    await openChat(page, 'Gece Ekibi', 5);
    const layout = await page.evaluate(() => document.documentElement.className);
    log(`${dev}: html class = ${layout.split(' ').filter((c) => /glass|gd-|lite|solid/.test(c)).join(' ')}`);

    const cases = [
      { n: 1, users: [AYSE], label: 'Ayşe yazıyor', avatars: 1, more: '' },
      { n: 2, users: [AYSE, MERT], label: 'Ayşe ve Mert yazıyor', avatars: 2, more: '' },
      { n: 3, users: [AYSE, MERT, ZEYNEP], label: 'Ayşe, Mert ve Zeynep yazıyor', avatars: 3, more: '' },
      { n: 5, users: PEOPLE, label: 'Ayşe, Mert ve 3 kişi daha yazıyor', avatars: 3, more: '+2' },
    ];
    for (const c of cases) {
      if (dev === 'desktop-light' && c.n !== 2) continue;
      if (dev === 'desktop-classic' && c.n !== 5) continue;
      if (dev === 'iphone' && c.n === 1) continue;
      groupTyping(c.users);
      await sleep(700);
      const m = BEFORE ? null : await waitFor(page, `strip ${c.n}`, measure, null, 4000).catch((e) => ({ ok: false, why: e.message }));
      if (m) {
        check(m.ok && m.label === c.label && m.aria === c.label, `${c.n} typing: "${m.label}"`);
        check(m.avatars === c.avatars && m.more === c.more, `${c.n} typing: ${m.avatars} photos ${m.more ? `+ "${m.more}"` : ''}`);
        check(m.dots === 3, `${c.n} typing: the dots bubble (${m.dots})`);
        check(m.imgs === Math.min(c.avatars, c.users.filter((u) => u.avatarUrl).length), `${c.n} typing: photos from the member list (${m.imgs} loaded)`);
        check(!m.overBubble && m.stripTop >= m.lastBubbleBottom - 1, `${c.n} typing: never over a message (strip top ${m.stripTop}, last bubble ${m.lastBubbleBottom})`);
        check(m.stripBottom <= m.fieldTop, `${c.n} typing: above the composer (strip bottom ${m.stripBottom}, field ${m.fieldTop})`);
        check(m.leftDelta !== null && Math.abs(m.leftDelta) <= 8, `${c.n} typing: lined up with the + button (${m.leftDelta}px)`);
      }
      const clip = crop ? await composerClip(page) : null;
      await shot(page, `${dev}-group-${c.n}`, clip || undefined);
      if (c.n === 3 && dev !== 'desktop-light') await shot(page, `${dev}-window-group-3`);
      groupTyping(c.users, false);
      await sleep(400);
    }
    if (!BEFORE) {
      // Auto-clear: one typing:start and nothing after it.
      groupTyping([AYSE]);
      await waitFor(page, 'strip open', measure, null, 3000);
      const gone = await waitFor(page, 'auto clear', () => ({ ok: !document.querySelector('.composer-container > .chat-typing-bar') }), null, 6000).then(() => true, () => false);
      check(gone, 'the strip clears itself 3.5 s after the last typing event');
    }

    if (dev !== 'desktop-light') {
      await openChat(page, 'Ayşe', 3);
      typing({ context: 'dm', fromUser: wire(AYSE), typing: true });
      await sleep(700);
      if (!BEFORE) {
        const m = await waitFor(page, 'dm strip', measure, null, 4000).catch((e) => ({ ok: false, why: e.message }));
        check(m.ok && m.avatars === 1 && m.label === 'Ayşe yazıyor', `DM: one photo, "${m.label}"`);
        check(!m.overBubble && m.stripBottom <= m.fieldTop, 'DM: between the messages and the composer');
      }
      const clip = crop ? await composerClip(page) : null;
      await shot(page, `${dev}-dm`, clip || undefined);
      typing({ context: 'dm', fromUser: wire(AYSE), typing: false });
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
  if (!fs.existsSync(path.join(DIST, 'index.html'))) { console.error(`[e2e-typing] FAIL no ${DIST}/index.html (build it first, see the header)`); process.exit(1); }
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
  if (problems.length) { console.error(`[e2e-typing] FAIL ${problems.length} problem(s):\n  - ${problems.join('\n  - ')}`); process.exit(1); }
  log('OK');
  process.exit(0);
})().catch((err) => { console.error('[e2e-typing] FAIL', err && err.stack ? err.stack : err); process.exit(1); });
