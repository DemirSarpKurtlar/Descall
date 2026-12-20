'use strict';

/**
 * Descall Yılın e2e + screenshots (owner pick draft A "Gece Işıkları", docs/design/descall-year/).
 * The built dist plus an in-process mock API + Socket.IO server on 127.0.0.1 (same harness as
 * storiesRings.e2e.cjs); every other URL aborted. Account "Ayşe" with the draft's sample year.
 *   desktop / desktop-light (1440 x 900, desk nav): aurora banner under Mağaza, notice card
 *     bottom right, click -> the 9:16 story; each slide frozen at its end (seek) and shot; tap
 *     right = next, Space = pause, hold; summary "Paylaş" -> share sheet inside the stage
 *     (toggles, Kaydet makes a PNG / video through the real encoder), Esc closes.
 *   iphone (393 x 852): Sohbetler with the "Yılın" ring first in the strip + the closable card,
 *     the full-screen story, share sheet; the X on the card hides it (POST /dismiss).
 *   friend: a friend's Yılın story in the story viewer shows only "Ayşe'nin listesinde 1
 *     numarasın" (GET /about) + "Senin Yılın da hazır · Aç".
 *   notready: GET /api/year ready:false = no banner, ring or notice.
 * DESCALL_E2E_SHOTS=../docs/design/descall-year writes built-*.png.
 *
 * Run from frontend/:
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir dist-e2e
 *   node e2e/descallYear.e2e.cjs [--dist=dist-e2e] [--shots=../docs/design/descall-year]
 * Env: PLAYWRIGHT_CORE, CHROME_PATH, DESCALL_E2E_DIST, DESCALL_E2E_SHOTS, DESCALL_E2E_DEVICES, DESCALL_E2E_PORT.
 * Prints "[e2e-year] OK" and exits 0, or "[e2e-year] FAIL <reason>" and exits 1.
 */

const fs = require('fs');
const path = require('path');
const http = require('http');

const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const { Server } = require(require.resolve('socket.io', { paths: [path.join(__dirname, '../backend/node_modules'), __dirname] }));

const argOf = (k) => { const a = process.argv.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : ''; };
const DIST = argOf('dist') || process.env.DESCALL_E2E_DIST || path.join(__dirname, '../dist-e2e');
const PORT = Number(process.env.DESCALL_E2E_PORT || 5361);
const SHOTS = argOf('shots') || process.env.DESCALL_E2E_SHOTS || '';
const DEVICES = (process.env.DESCALL_E2E_DEVICES || 'desktop,desktop-light,iphone,friend,notready').split(',').map((s) => s.trim()).filter(Boolean);
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const log = (...a) => console.log('[e2e-year]', ...a);

const photo = (a, b) => `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="64" height="64" fill="url(#g)"/><circle cx="32" cy="25" r="11" fill="rgba(255,255,255,.82)"/><path d="M12 64c2-13 10-20 20-20s18 7 20 20z" fill="rgba(255,255,255,.82)"/></svg>`
)}`;
const U = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ME = { id: U(1), username: 'ayse', displayName: 'Ayşe', display_name: 'Ayşe', birthDate: '2000-05-05', emailVerified: true, language: 'tr', blockedUsers: [], status: 'online', avatarUrl: null };
const mk = (n, username, displayName) => ({ id: U(n), username, displayName, display_name: displayName, status: 'online', avatarUrl: null, createdAt: '2025-02-22T10:00:00.000Z' });
const MERT = mk(2, 'mert', 'Mert');
const ZEYNEP = mk(3, 'zeynep', 'Zeynep');
const CAN = mk(4, 'can', 'Can');
const ECE = mk(5, 'ece', 'Ece');
const FRIENDS = [MERT, ZEYNEP, CAN, ECE];
const iso = (minAgo) => new Date(Date.now() - minAgo * 60000).toISOString();
const pub = (u) => ({ id: u.id, username: u.username, displayName: u.displayName, avatarUrl: u.avatarUrl });

const SLIDES = ['intro', 'first', 'voice', 'messages', 'friends', 'streak', 'hour', 'reaction', 'servers', 'more', 'persona', 'summary'];
let YEAR_READY = true;
let YEAR_STATE = { seen: false, dismissed: false, shared: false };
const calls = [];
function yearView() {
  if (!YEAR_READY) return { ready: false, recap: null };
  return {
    ready: true, available: true, until: '2027-01-31T21:00:00.000Z', year: 2026, period: { from: '2026-01-01', to: '2026-12-14' },
    name: 'Ayşe', username: 'ayse', slides: SLIDES, durationMs: 69800,
    recap: {
      activeDays: 214,
      voice: { minutes: 18432, months: [980, 1120, 1430, 1610, 1890, 1540, 1320, 1210, 1580, 1760, 1940, 2052], longestMin: 192 },
      msg: { total: 24816, months: [1420, 1580, 1960, 2140, 2890, 2260, 1730, 1650, 2010, 2280, 2470, 2426], busyDay: '2026-05-18', busyCount: 612 },
      hours: [70, 44, 24, 11, 5, 2, 3, 8, 18, 30, 38, 44, 52, 50, 46, 48, 56, 64, 72, 80, 88, 94, 98, 100],
      week: [52, 48, 55, 61, 100, 86, 58], peakHour: 23, peakDay: 4, nightPct: 41,
      reactions: [{ e: '\u{1F602}', n: 1204 }, { e: '\u2764\uFE0F', n: 812 }, { e: '\u{1F525}', n: 530 }],
      badges: ['ilkarama', 'ekim29', 'gece', 'hergun'], coins: 8640,
      stories: { count: 42, bestViews: 31, bestDay: '2026-10-31' }, ranks: { voicePct: 3 },
    },
    friends: [
      { id: MERT.id, name: 'Mert', username: 'mert', avatarUrl: null, minutes: 4210, dm: 900, longestMin: 192 },
      { id: ZEYNEP.id, name: 'Zeynep', username: 'zeynep', avatarUrl: null, minutes: 2980, dm: 640, longestMin: 192 },
      { id: CAN.id, name: 'Can', username: 'can', avatarUrl: null, minutes: 1645, dm: 300, longestMin: 0 },
    ],
    first: { at: '2026-01-01T00:03', kind: 'dm', to: { id: MERT.id, name: 'Mert' } },
    streak: { days: 87, with: { id: MERT.id, name: 'Mert' }, from: '2026-03-03', to: '2026-05-28', next: { at: 100, left: 13 } },
    servers: { joined: 9, tiles: ['A', 'K', 'Y', 'M', 'O', 'D', 'S', 'T', 'N'].map((letter, i) => ({ letter, hue: (i * 40 + 190) % 360 })), top: { name: 'Akşam Ekibi', letter: 'A', hue: 190, hours: 112 } },
    persona: { key: 'night', vars: { pct: 41 }, runnerUp: 'talker' },
    ...YEAR_STATE, notified: true,
  };
}
const CARD_FILE = path.join(require('os').tmpdir(), 'descall-year-card.png');
const cardImage = () => (fs.existsSync(CARD_FILE) ? `data:image/png;base64,${fs.readFileSync(CARD_FILE).toString('base64')}` : CARD_PNG);
const CARD_PNG = `data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1080 1920"><rect width="1080" height="1920" fill="#0a0b22"/><circle cx="200" cy="300" r="600" fill="#587AF6" opacity=".45"/><circle cx="900" cy="1300" r="600" fill="#ff7cb5" opacity=".35"/></svg>')}`;
let FRIEND_MODE = false;
function feed() {
  if (!FRIEND_MODE) return { ready: true, me: { stories: [] }, people: [] };
  const owner = { id: U(9), username: 'ayse2', displayName: 'Ayşe', avatarUrl: null };
  return {
    ready: true, me: { stories: [] },
    people: [{ user: owner, stories: [{ id: 'yr-1', userId: owner.id, kind: 'photo', body: { year: 2026 }, mediaUrl: cardImage(), thumbUrl: cardImage(), mediaType: 'image', createdAt: iso(120), expiresAt: iso(-1200), seen: false, reaction: null }], latestAt: iso(120), allSeen: false, muted: false }],
  };
}

function api(p, method) {
  if (/\/auth\/me$/.test(p)) return { user: ME };
  if (/\/api\/year$/.test(p)) return yearView();
  if (/\/api\/year\/(seen|dismiss|shared)$/.test(p)) {
    const f = p.split('/').pop();
    calls.push(`${method} ${f}`);
    YEAR_STATE = { ...YEAR_STATE, [f === 'dismiss' ? 'dismissed' : f]: true };
    return { ok: true, changed: true };
  }
  if (/\/api\/year\/about\//.test(p)) return { ok: true, owner: { name: 'Ayşe', username: 'ayse2' }, rank: 1, minutes: 4210, dm: 900 };
  if (/\/api\/year\/prefs$/.test(p)) return YEAR_READY ? { ready: true, hideMe: false } : { ready: false, hideMe: false };
  if (/\/api\/stories\/feed$/.test(p)) return feed();
  const um = p.match(/\/api\/stories\/user\/([^/]+)$/);
  if (um) {
    const f = feed();
    const pr = f.people.find((x) => x.user.id === decodeURIComponent(um[1]));
    return pr ? { ready: true, user: pr.user, stories: pr.stories, muted: false } : { ready: true, user: ME, stories: [], muted: false };
  }
  if (/\/api\/stories\/settings$/.test(p)) return { ready: true, hideFrom: [], replies: 'friends', notifyReplies: true, notifyNew: false, muted: [] };
  if (/\/api\/stories\/[^/]+\/view$/.test(p)) return { ok: true, created: true };
  if (/\/promo\/popup$/.test(p)) return { popup: null };
  if (/\/dm\/previews$/.test(p)) {
    const prev = {}; const act = {};
    FRIENDS.forEach((f, i) => { prev[f.id] = ['Sesli arama · 42 dk', 'Yarın 21:00 uygun mu?', 'Fotoğraf', 'Görüşürüz'][i]; act[f.id] = iso(10 + i * 30); });
    return { dmPreviewsByPeer: prev, dmLastActivityByPeer: act, previews: {} };
  }
  if (/\/friends(\/list)?$/.test(p)) return { friends: FRIENDS };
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
      const body = api(url.pathname, req.method);
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    });
    return undefined;
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  return fs.createReadStream(path.join(DIST, 'index.html')).pipe(res);
}
function startServer() {
  const server = http.createServer(serve);
  const io = new Server(server, { cors: { origin: '*' } });
  io.on('connection', (socket) => {
    socket.emit('connected', { user: ME, message: 'ok' });
    socket.emit('friend:list', FRIENDS.map((f, i) => ({ ...f, lastMessage: ['Sesli arama · 42 dk', 'Yarın 21:00 uygun mu?', 'Fotoğraf', 'Görüşürüz'][i], lastActivity: iso(10 + i * 30) })));
    socket.emit('friend:requests', []);
    socket.emit('users:update', [ME, ...FRIENDS].map((u) => ({ ...pub(u), status: 'online' })));
    socket.on('app:ping', (ack) => { if (typeof ack === 'function') ack(Date.now()); });
  });
  return new Promise((resolve) => server.listen(PORT, '127.0.0.1', () => resolve({ server, io, port: server.address().port })));
}

const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const DEV = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, light: false },
  'desktop-light': { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, light: true },
  iphone: { viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: IPHONE_UA, light: false },
  friend: { viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: IPHONE_UA, light: false, friend: true },
  notready: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, light: false, notReady: true },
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
  await page.screenshot({ path: path.join(SHOTS, `built-${name}.png`), ...(clip ? { clip } : {}) });
}
const frameBox = (page) => page.evaluate(() => { const r = document.querySelector('.dyr-frame').getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height }; });

async function runDevice(browser, base, dev) {
  const d = DEV[dev];
  YEAR_READY = !d.notReady;
  YEAR_STATE = { seen: false, dismissed: false, shared: false };
  FRIEND_MODE = Boolean(d.friend);
  const ctx = await browser.newContext({ viewport: d.viewport, deviceScaleFactor: d.deviceScaleFactor, isMobile: d.isMobile, hasTouch: d.hasTouch, ...(d.userAgent ? { userAgent: d.userAgent } : {}), locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: d.light ? 'light' : 'dark', acceptDownloads: true });
  await ctx.route('**/*', (r) => {
    const u = r.request().url();
    if (/^(data|blob):/.test(u) || u.startsWith(base)) return r.continue();
    return r.abort();
  });
  await ctx.addInitScript(([api, me, light, phone]) => {
    window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
    if (!sessionStorage.getItem('yr-init')) {
      sessionStorage.setItem('yr-init', '1');
      localStorage.setItem('descall_language', 'tr');
      localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
      localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
      localStorage.setItem('descall_token', 'e2e.fake.token');
      localStorage.setItem('descall_user', JSON.stringify(me));
      if (!phone) localStorage.setItem('descall:desknav', 'on');
      if (light) localStorage.setItem('descall_user_settings', JSON.stringify({ darkMode: false }));
    }
  }, [base, ME, d.light, d.isMobile]);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  const reqs = [];
  page.on('request', (r) => { const u = r.url(); if (!/\/assets\/|^data:/.test(u)) reqs.push(u.replace(base, '')); });
  const problems = [];
  const check = (cond, msg) => { if (!cond) problems.push(`${dev}: ${msg}`); else log(`${dev}: ok - ${msg}`); };
  try {
    await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitFor(page, `${dev} chat list`, () => ({ ok: /\bMert\b/.test(document.body.innerText) }), null, 30000);
    await waitFor(page, `${dev} splash gone`, () => ({ ok: !document.getElementById('boot-splash') }), null, 15000);
    await page.evaluate(() => { const b = document.querySelector('.app-notif-banner'); const btns = b ? b.querySelectorAll('button') : []; if (btns.length) btns[btns.length - 1].click(); });
    await sleep(1200);

    if (d.notReady) {
      const st = await page.evaluate(() => ({ banner: document.querySelectorAll('[data-testid^="dyr-banner"]').length, ring: document.querySelectorAll('[data-testid="dyr-ring"]').length, notice: document.querySelectorAll('[data-testid="dyr-notice"]').length }));
      check(st.banner === 0 && st.ring === 0 && st.notice === 0, `ready:false = no banner, ring or notice (${JSON.stringify(st)})`);
      await ctx.close();
      return problems;
    }

    if (d.friend) {
      // Open the friend's ring in the phone strip (the story viewer is a lazy chunk).
      await waitFor(page, 'friend ring', () => ({ ok: [...document.querySelectorAll('.sto-strip-row > *')].some((c) => /Ayşe/.test(c.textContent)) }), null, 15000);
      await page.evaluate(() => { const c = [...document.querySelectorAll('.sto-strip-row > *')].find((x) => /Ayşe/.test(x.textContent)); (c.querySelector('button') || c).click(); });
      await waitFor(page, 'friend chip', () => ({ ok: !!document.querySelector('[data-testid="dyr-you"] .gl') }), null, 20000);
      const txt = await page.evaluate(() => document.querySelector('[data-testid="dyr-you"]').textContent);
      check(/Ayşe'nin listesinde 1 numarasın/.test(txt) && /4\.210 dakika/.test(txt), `friend line (${txt.slice(0, 120)})`);
      check(/Senin Yılın da hazır/.test(txt), 'own CTA shown');
      await sleep(600);
      await shot(page, 'friend-iphone');
      await page.click('[data-testid="dyr-you-cta"]');
      await waitFor(page, 'player from CTA', () => ({ ok: !!document.querySelector('[data-testid="dyr-player"]') }), null, 15000);
      check(true, 'CTA opens the own story');
      await ctx.close();
      return problems;
    }

    const tag = dev;
    const phone = d.isMobile;
    // entry points
    if (phone) {
      await waitFor(page, 'ring', () => ({ ok: !!document.querySelector('[data-testid="dyr-ring"]') }), null, 15000);
      const order = await page.evaluate(() => { const row = document.querySelector('.sto-strip-row'); return row ? [...row.children].map((c) => (c.querySelector('[data-testid]') || c).getAttribute('data-testid')) : []; });
      check(order[0] === 'dyr-ring', `"Yılın" ring first in the strip (${order.join(',')})`);
      check(!!(await page.$('[data-testid="dyr-banner-phone"]')), 'phone banner under the strip');
      const bt = await page.evaluate(() => document.querySelector('[data-testid="dyr-banner-phone"]').textContent);
      check(/18\.432 dakikanın hikâyesi hazır/.test(bt), `phone banner copy (${bt})`);
      await shot(page, 'phone-home');
    } else {
      await waitFor(page, 'desk banner', () => ({ ok: !!document.querySelector('[data-testid="dyr-banner-desk"]') }), null, 15000);
      const bt = await page.evaluate(() => document.querySelector('[data-testid="dyr-banner-desk"]').textContent);
      check(/Yılın hazır: 12 kare, 2 dakika/.test(bt), `desk banner copy (${bt})`);
      check(!!(await page.$('[data-testid="dyr-notice"]')), 'desktop notice card');
      await shot(page, `${tag}-entry`);
    }

    // open
    await page.click(phone ? '[data-testid="dyr-ring"]' : '[data-testid="dyr-banner-desk"] .ay-b');
    await waitFor(page, 'player', () => ({ ok: !!window.__descallYear && !!document.querySelector('.dyr .slide') }), null, 20000);
    check(calls.includes('POST seen'), 'opening marks seen');
    const keys = await page.evaluate(() => window.__descallYear.state.count);
    check(keys === 12, `12 slides (${keys})`);
    // tap right = next
    const fb = await frameBox(page);
    await page.mouse.click(fb.x + fb.width * 0.8, fb.y + fb.height * 0.5);
    await sleep(200);
    const i1 = await page.evaluate(() => window.__descallYear.state.i);
    check(i1 === 1, `tap right = next slide (${i1})`);
    await page.mouse.click(fb.x + fb.width * 0.1, fb.y + fb.height * 0.5);
    await sleep(200);
    check((await page.evaluate(() => window.__descallYear.state.i)) === 0, 'tap left = back');
    if (!phone) {
      await page.keyboard.press('Space');
      check(await page.evaluate(() => window.__descallYear.state.paused), 'Space pauses');
      await page.keyboard.press('Space');
    }
    // every slide at its end state
    const DUR = [5200, 5200, 5600, 5600, 6200, 5800, 5800, 5400, 5600, 6000, 6400, 7000];
    const shots = dev === 'desktop' || dev === 'iphone';
    for (let i = 0; i < 12; i += 1) {
      await page.evaluate(([i, t]) => window.__descallYear.seek(i, t), [i, DUR[i] - 1]);
      await sleep(i === 11 ? 500 : 180);
      const over = await page.evaluate(() => {
        const c = document.querySelector('.dyr .slide .a-c');
        const kids = [...c.children].filter((e) => e.offsetHeight && getComputedStyle(e).opacity !== '0' && !e.classList.contains('a-glow') && !e.classList.contains('a-float'));
        const boxes = kids.map((e) => ({ t: e.offsetTop, b: e.offsetTop + e.offsetHeight, cls: e.className }));
        const bad = [];
        boxes.sort((a, b) => a.t - b.t).forEach((x, j, a) => { if (j && a[j - 1].b > x.t + 2 && a[j - 1].cls !== 'a-sum' && x.cls !== 'a-sum') bad.push(`${a[j - 1].cls}>${x.cls}`); });
        const out = boxes.filter((x) => x.b > 852).map((x) => x.cls);
        return { bad, out };
      });
      check(!over.bad.length && !over.out.length, `slide ${i + 1}: no overlap / nothing off the stage (${JSON.stringify(over)})`);
      if (shots) await shot(page, `${phone ? 'phone' : 'desk'}-slide-${String(i + 1).padStart(2, '0')}`, phone ? null : await frameBox(page));
    }
    if (dev === 'desktop') await shot(page, 'desk-player');
    // share sheet
    await page.evaluate(() => { const b = document.querySelector('.dyr .a-btns [data-act="share"]'); b.click(); });
    await waitFor(page, 'sheet', () => ({ ok: !!document.querySelector('[data-testid="dyr-sheet"].open') }), null, 8000);
    await sleep(500);
    check(await page.evaluate(() => document.querySelector('[data-testid="dyr-opt-names"]').getAttribute('aria-checked') === 'true'), 'names shown by default');
    check(await page.evaluate(() => document.querySelector('[data-testid="dyr-opt-servers"]').getAttribute('aria-checked') === 'false'), 'server names hidden by default');
    await shot(page, `${phone ? 'phone' : 'desk'}-share${dev === 'desktop-light' ? '-light' : ''}`, phone ? null : await frameBox(page));
    if (dev === 'desktop') {
      const dl = page.waitForEvent('download', { timeout: 60000 }).catch(() => null);
      await page.click('[data-testid="dyr-share-save"]');
      const file = await dl;
      check(Boolean(file), 'Kaydet makes a file');
      if (file) log(`${dev}: file ${file.suggestedFilename()}`);
      // Görsel: the 1080 x 1920 PNG of the card's last frame (kept for the friend view below).
      await page.click('.dyr .sh-seg [role="radio"]:nth-child(2)');
      const dl2 = page.waitForEvent('download', { timeout: 60000 }).catch(() => null);
      await page.click('[data-testid="dyr-share-save"]');
      const png = await dl2;
      if (png) {
        await png.saveAs(CARD_FILE);
        const head = fs.readFileSync(CARD_FILE);
        const w = head.readUInt32BE(16); const h = head.readUInt32BE(20);
        check(head.slice(1, 4).toString() === 'PNG' && w === 1080 && h === 1920, `card PNG is 1080 x 1920 (${w} x ${h})`);
        if (SHOTS) fs.copyFileSync(CARD_FILE, path.join(SHOTS, 'built-card.png'));
      } else check(false, 'Görsel + Kaydet makes a PNG');
      await sleep(300);
      await page.keyboard.press('Escape');
      await sleep(400);
      check(!(await page.$('[data-testid="dyr-sheet"]')), 'Esc closes the sheet');
      await page.keyboard.press('Escape');
      await sleep(300);
      check(!(await page.$('[data-testid="dyr-player"]')), 'Esc closes the story');
    }
    if (phone) {
      await page.evaluate(() => document.querySelector('.dyr .phd-b[data-act="close"]').click());
      await sleep(400);
      await page.click('[data-testid="dyr-banner-close"]');
      await sleep(300);
      check(!(await page.$('[data-testid="dyr-banner-phone"]')) && calls.includes('POST dismiss'), 'X hides the phone card (POST /dismiss)');
      check(!!(await page.$('[data-testid="dyr-ring"]')), 'ring stays after the card is closed');
    }
    check(!errors.length, `no page errors (${errors.join(' | ')})`);
  } catch (err) {
    problems.push(`${dev}: ${err.message}`);
    if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `fail-${dev}.png`) }).catch(() => {});
    const txt = await page.evaluate(() => document.body.innerText.slice(0, 400)).catch(() => '');
    log(`${dev}: url ${page.url()} reqs ${reqs.slice(-25).join(' ')}`);
    log(`${dev}: page text: ${txt.replace(/\s+/g, ' ')}`);
    if (errors.length) log(`${dev}: page errors: ${errors.join(' | ')}`);
  }
  await ctx.close();
  return problems;
}

(async () => {
  const { server } = await startServer();
  const base = `http://127.0.0.1:${PORT}`;
  const browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
  const problems = [];
  try {
    for (const dev of DEVICES) problems.push(...(await runDevice(browser, base, dev)));
  } finally {
    await browser.close();
    server.close();
  }
  if (problems.length) {
    console.log('[e2e-year] FAIL', problems.join('\n'));
    process.exit(1);
  }
  console.log('[e2e-year] OK');
  process.exit(0);
})();
