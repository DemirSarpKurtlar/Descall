'use strict';

/**
 * "Okunmadı olarak işaretle" e2e (owner pick draft A "Çizgi taşınır", docs/design/mark-unread/).
 *
 * Same harness as messageTranslate.e2e.cjs: the built dist plus an in-process mock API +
 * Socket.IO server on 127.0.0.1, every other URL aborted. The mock keeps the marks like
 * GET|PUT|DELETE /api/unread-marks (count = others' messages from the marked one on).
 * Checks:
 *   desktop dark (new desktop nav, 1440 x 900): right click on Mert 20:41 shows
 *     "Okunmadı olarak işaretle" with "Alt + tık"; picking it moves the red YENİ MESAJLAR
 *     line above that message, the pill reads "4 yeni mesaj · 20:41’den beri · Okundu
 *     işaretle", Mert's row (open) shows 4, the PUT carries the message id only; the hover
 *     "⋯" menu has the item; a DM row right click has it as the first row; Okundu işaretle
 *     clears line, pill and badge (DELETE); Alt + click marks again.
 *   desktop light: the marked state.
 *   iPhone (glass): swipe a chat row right -> "Okunmadı" (88 pt); long press a message ->
 *     "Okunmadı olarak işaretle / Buradan itibaren yeni sayılır"; tapping it shows the
 *     banner "Okunmadı olarak işaretlendi · Sohbetten çıkınca rozet kalır · Geri al" and
 *     the line; back in the list Mert keeps the badge.
 * With DESCALL_E2E_SHOTS set it saves screenshots (docs/design/mark-unread/built-*.png).
 *
 * Run from frontend/ against a build that points at the mock:
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 \
 *     npx vite build --outDir dist-e2e
 *   node e2e/markUnread.e2e.cjs
 * Env: PLAYWRIGHT_CORE, CHROME_PATH, DESCALL_E2E_DIST, DESCALL_E2E_SHOTS, DESCALL_E2E_PREFIX,
 *      DESCALL_E2E_DEVICES=desktop,desktop-light,iphone, DESCALL_E2E_PORT.
 * Prints "[e2e-mku] OK" and exits 0, or "[e2e-mku] FAIL <reason>" and exits 1.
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
const DEVICES = (process.env.DESCALL_E2E_DEVICES || 'desktop,desktop-light,iphone').split(',').map((s) => s.trim()).filter(Boolean);
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const log = (...a) => console.log('[e2e-mku]', ...a);

const uid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ME = { id: uid(1), username: 'demir', displayName: 'Demir', display_name: 'Demir', birthDate: '2000-05-05', emailVerified: true, language: 'tr', blockedUsers: [], status: 'online' };
const mk = (n, username, displayName, status = 'online') => ({ id: uid(n), username, displayName, display_name: displayName, status, avatarUrl: null, createdAt: '2025-02-22T10:00:00.000Z' });
const MERT = mk(11, 'mert', 'Mert');
const AYSE = mk(12, 'ayse', 'Ayşe');
const LENA = mk(13, 'lena', 'Lena Hoffmann', 'idle');
const KEREM = mk(14, 'kerem', 'Kerem', 'offline');
const ZEYNEP = mk(15, 'zeynep', 'Zeynep');
const FRIENDS = [MERT, AYSE, LENA, KEREM, ZEYNEP];
const GROUP_ID = uid(90);
const sender = (u) => ({ id: u.id, username: u.username, displayName: u.displayName, display_name: u.displayName, avatarUrl: u.avatarUrl });

// Today at hh:mm in Istanbul (UTC+3), like the draft's 20:31 ... 20:46.
function at(hh, mm) {
  const now = new Date();
  const ist = new Date(now.getTime() + 3 * 3600000);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate(), hh - 3, mm)).toISOString();
}
const MID = (n) => `00000000-0000-4000-9000-${String(n).padStart(12, '0')}`;
const DM_MERT = [
  [MID(1), MERT, 'Akşam turnuvaya giriyor muyuz?', at(20, 31)],
  [MID(2), ME, 'Büyük ihtimalle, kayıt saati kaçta?', at(20, 33)],
  [MID(3), MERT, 'Kayıt 21:00’de kapanıyor. Takımı ben kaydediyorum, isimleri yazar mısın?', at(20, 41)],
  [MID(4), MERT, 'Kerem de gelecekmiş, beşinciyi bulmamız lazım.', at(20, 42)],
  [MID(5), MERT, 'Discord’dan bir arkadaşı var, onu çağırayım mı?', at(20, 44)],
  [MID(6), MERT, 'Saat 9 gibi girerim, sen?', at(20, 46)],
];
const MARKED = MID(3);
const state = { marks: {}, puts: [], deletes: 0 };

function dmMessages(rows, peer) {
  return rows.map(([id, u, text, ts]) => {
    const mine = u.id === ME.id;
    return { id, from: sender(u), to: { id: mine ? peer.id : ME.id }, text, mediaUrl: null, mediaType: null, timestamp: ts, deliveredAt: ts, readAt: mine ? ts : null, editHistory: [], reactions: [] };
  });
}
function countFrom(messageId) {
  const i = DM_MERT.findIndex(([id]) => id === messageId);
  if (i < 0) return 1;
  return Math.max(1, DM_MERT.slice(i).filter(([, u]) => u.id !== ME.id).length);
}
function putMark(body) {
  state.puts.push(body);
  if (body.kind !== 'dm') return { status: 404, data: { error: 'Not found', code: 'NOT_FOUND' } };
  const msgId = body.messageId || DM_MERT[DM_MERT.length - 1][0];
  const row = DM_MERT.find(([id]) => id === msgId);
  const mark = { key: `dm:${body.peerId}`, kind: 'dm', id: body.peerId, serverId: null, fromId: msgId, fromAt: row ? row[3] : at(20, 46), count: body.peerId === MERT.id ? countFrom(msgId) : 1, at: new Date().toISOString() };
  state.marks[mark.key] = mark;
  return { status: 200, data: { ok: true, mark } };
}
const GROUP = () => ({ id: GROUP_ID, name: 'Hafta sonu ekibi', ownerId: ME.id, owner_id: ME.id, memberCount: 4, members: [ME, MERT, AYSE, KEREM].map((u) => ({ ...sender(u), role: u.id === ME.id ? 'owner' : 'member' })), memberIds: [ME.id, MERT.id, AYSE.id, KEREM.id], lastMessage: 'Can: Pazar uygun mu?', lastActivity: at(20, 12) });

function api(p) {
  if (/\/auth\/me$/.test(p)) return { user: ME };
  if (/\/friends\/mutual\//.test(p)) return { mutualFriends: [], mutualServers: [] };
  if (/\/promo\/popup$/.test(p)) return { popup: null };
  if (/\/api\/translate\/status$/.test(p)) return { enabled: false, ready: true };
  if (new RegExp(`/dm/${MERT.id}/messages$`).test(p)) return { withUserId: MERT.id, messages: dmMessages(DM_MERT, MERT), hasMore: false };
  if (/\/dm\/[^/]+\/messages$/.test(p)) return { messages: [], hasMore: false };
  if (/\/dm\/previews$/.test(p)) {
    return {
      dmPreviewsByPeer: { [MERT.id]: 'Saat 9 gibi girerim, sen?', [AYSE.id]: 'Fotoğrafları attım', [LENA.id]: 'See you tonight!', [KEREM.id]: 'Ses kaydı · 0:14', [ZEYNEP.id]: 'Kitabı bitirdin mi?' },
      dmLastActivityByPeer: { [MERT.id]: at(20, 46), [AYSE.id]: at(20, 30), [LENA.id]: new Date(Date.now() - 86400000).toISOString(), [KEREM.id]: new Date(Date.now() - 90000000).toISOString(), [ZEYNEP.id]: new Date(Date.now() - 3 * 86400000).toISOString() },
      previews: {},
    };
  }
  if (/\/groups\/my$/.test(p)) return { groups: [GROUP()] };
  if (/\/groups\/[^/]+\/messages$/.test(p)) return { messages: [], hasMore: false };
  if (/\/api\/read-receipts\//.test(p)) return { reads: [] };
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
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const send = (status, data) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
      if (url.pathname === '/api/unread-marks') {
        let body = {};
        try { body = JSON.parse(raw || '{}'); } catch { /* bad body */ }
        if (req.method === 'GET') return send(200, { ready: true, marks: Object.values(state.marks) });
        if (req.method === 'PUT') { const r = putMark(body); return send(r.status, r.data); }
        if (req.method === 'DELETE') {
          state.deletes += 1;
          const key = body.kind === 'dm' ? `dm:${body.peerId}` : body.kind === 'group' ? `group:${body.groupId}` : `channel:${body.channelId}`;
          delete state.marks[key];
          return send(200, { ok: true });
        }
      }
      return send(200, api(url.pathname));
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
    socket.emit('friend:list', FRIENDS.map((f) => ({ ...f })));
    socket.emit('friend:requests', []);
    socket.emit('users:update', [ME, ...FRIENDS].filter((u) => u.status !== 'offline').map((u) => ({ ...sender(u), status: u.status })));
    socket.on('app:ping', (ack) => { if (typeof ack === 'function') ack(Date.now()); });
  });
  return new Promise((resolve) => server.listen(PORT, '127.0.0.1', () => resolve({ server, io, port: server.address().port })));
}

const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const DEV = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, light: false },
  'desktop-light': { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, light: true },
  iphone: { viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: IPHONE_UA, light: false },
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
async function dismissBanner(page) {
  await page.evaluate(() => { const b = document.querySelector('.app-notif-banner'); const btns = b ? b.querySelectorAll('button') : []; if (btns.length) btns[btns.length - 1].click(); });
  await sleep(300);
}
const ROW_NAME = '.dm-name, .group-name, .dnav-row .dnav-nm, .dnav-row-nm, [data-conv-name]';
async function rowOf(page, name) {
  return page.evaluate(([sel, name]) => {
    const el = [...document.querySelectorAll(sel)].find((e) => e.textContent.trim() === name && e.getBoundingClientRect().width > 0);
    const row = el && (el.closest('button, [role="button"], .dm-item, .group-item, .dnav-row') || el);
    if (!row) return null;
    const r = row.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, l: r.left, t: r.top, w: r.width, h: r.height, text: row.textContent.replace(/\s+/g, ' ').trim() };
  }, [ROW_NAME, name]);
}
async function openChat(page, name, minBubbles) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const row = await rowOf(page, name);
    if (row) {
      await page.mouse.click(row.x, row.y);
      const ok = await waitFor(page, `open ${name}`, (min) => ({ ok: document.querySelectorAll('.message-bubble[data-message-id]').length >= min }), minBubbles, 5000).then(() => true, () => false);
      if (ok) { await sleep(900); return; }
    } else {
      await page.evaluate(() => { const back = document.querySelector('[data-mobile-back="1"]'); if (back) back.click(); });
    }
    await sleep(600);
  }
  throw new Error(`could not open ${name}`);
}
const bubbleBox = (page, id) => page.evaluate((id) => {
  const b = document.querySelector(`.message-bubble[data-message-id="${id}"]`);
  if (!b) return null;
  const r = b.getBoundingClientRect();
  return { l: r.left, t: r.top, w: r.width, h: r.height, x: r.left + Math.min(60, r.width / 2), y: r.top + r.height / 2 };
}, id);
const markedState = (id) => {
  const line = document.querySelector('[data-testid="mku-line"]');
  const next = line && line.nextElementSibling;
  const pill = document.querySelector('[data-testid="mku-pill"]');
  return {
    ok: true,
    line: !!line,
    lineText: line ? line.textContent.trim() : '',
    lineAbove: !!(next && next.querySelector(`.message-bubble[data-message-id="${id}"]`)),
    pill: pill ? pill.textContent.replace(/\s+/g, ' ').trim() : '',
  };
};
async function badgeOf(page, name) {
  const row = await rowOf(page, name);
  if (!row) return '';
  return page.evaluate(([sel, name]) => {
    const el = [...document.querySelectorAll(sel)].find((e) => e.textContent.trim() === name && e.getBoundingClientRect().width > 0);
    const row = el && (el.closest('.dm-item, .group-item, .dnav-row, button') || el);
    const b = row && row.querySelector('.dnav-bdg, .unread-badge, .conv-unread, [class*="badge"]');
    return b ? b.textContent.trim() : '';
  }, [ROW_NAME, name]);
}
async function longPress(cdp, x, y, ms = 650) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
  await sleep(ms);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}
async function touchTap(cdp, x, y) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
  await sleep(40);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

async function runDevice(browser, base, dev) {
  const d = DEV[dev];
  state.marks = {}; state.puts = []; state.deletes = 0;
  const ctx = await browser.newContext({ viewport: d.viewport, deviceScaleFactor: d.deviceScaleFactor, isMobile: d.isMobile, hasTouch: d.hasTouch, ...(d.userAgent ? { userAgent: d.userAgent } : {}), locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: d.light ? 'light' : 'dark' });
  await ctx.route('**/*', (r) => {
    const u = r.request().url();
    if (/^(data|blob):/.test(u) || u.startsWith(base)) return r.continue();
    return r.abort();
  });
  await ctx.addInitScript(([api, me, light, desk]) => {
    window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
    try { Object.defineProperty(Navigator.prototype, 'hardwareConcurrency', { get: () => 8 }); } catch { /* ignore */ }
    if (!sessionStorage.getItem('mku-init')) {
      sessionStorage.setItem('mku-init', '1');
      localStorage.setItem('descall_language', 'tr');
      localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
      localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
      localStorage.setItem('descall_token', 'e2e.fake.token');
      localStorage.setItem('descall_user', JSON.stringify(me));
      if (desk) localStorage.setItem('descall:desknav', '1');
      if (light) localStorage.setItem('descall_user_settings', JSON.stringify({ darkMode: false }));
    }
  }, [base, ME, d.light, !d.isMobile]);
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  const problems = [];
  const check = (cond, msg) => { if (!cond) problems.push(`${dev}: ${msg}`); else log(`${dev}: ok - ${msg}`); };

  try {
    await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitFor(page, `${dev} chat list`, (sel) => ({ ok: [...document.querySelectorAll(sel)].some((e) => e.textContent.trim() === 'Mert' && e.getBoundingClientRect().width > 0) }), ROW_NAME, 90000);
    await waitFor(page, `${dev} splash gone`, () => ({ ok: !document.getElementById('boot-splash') }), null, 15000);
    await dismissBanner(page);

    if (dev === 'iphone') {
      // Swipe the Ayşe row right: the leading "Okunmadı" action (88 pt).
      const row = await rowOf(page, 'Ayşe');
      if (!row) throw new Error('no Ayşe row');
      const y = row.y;
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: row.l + 40, y, id: 1 }] });
      for (let i = 1; i <= 10; i += 1) {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: row.l + 40 + i * 9, y, id: 1 }] });
        await sleep(24);
      }
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      await sleep(700);
      // The Ayşe row's own leading strip (every row has one).
      const leadOf = `(() => { const n = [...document.querySelectorAll('.dm-name')].find((e) => e.textContent.trim() === 'Ayşe'); const v = n && n.closest('.group-swipe-viewport'); return v && v.querySelector('[data-testid="mku-swipe"]'); })()`;
      const sw = await page.evaluate((leadOf) => { const b = eval(leadOf); const v = b && b.closest('.group-swipe-viewport'); const r = b && b.getBoundingClientRect(); return { label: b ? b.textContent.trim() : '', reveal: v ? v.style.getPropertyValue('--swipe-lead') : '', left: r ? Math.round(r.left) : -1 }; }, leadOf);
      check(sw.label === 'Okunmadı' && parseFloat(sw.reveal) >= 80 && sw.left >= 0, `swipe action "${sw.label}" revealed ${sw.reveal} at x ${sw.left}`);
      await shot(page, 'iphone-swipe');
      // Tap the action: Ayşe is marked (whole chat, badge 1).
      const act = await page.evaluate((leadOf) => { const b = eval(leadOf); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width }; }, leadOf);
      if (act.w > 0) await touchTap(cdp, act.x, act.y);
      await sleep(900);
      check(state.puts.some((b) => b.peerId === AYSE.id && !b.messageId), `swipe marked the whole chat (${JSON.stringify(state.puts)})`);

      await openChat(page, 'Mert', 5);
      await sleep(1500); // the swipe's toast has gone, the open transition is over
      let opened = false;
      for (let tries = 0; tries < 3 && !opened; tries += 1) {
        const box = await bubbleBox(page, MARKED);
        await longPress(cdp, box.l + 20, box.t + box.h / 2);
        opened = await waitFor(page, 'glass menu', () => ({ ok: !!document.querySelector('.g-menu [data-testid="menu-mark-unread"]') }), null, 2500).then(() => true, () => false);
        if (!opened) { await page.keyboard.press('Escape'); await sleep(800); }
      }
      if (!opened) throw new Error('long press menu did not open');
      await sleep(600);
      const item = await page.evaluate(() => document.querySelector('.g-menu [data-testid="menu-mark-unread"]').textContent.replace(/\s+/g, ' ').trim());
      check(/Okunmadı olarak işaretle/.test(item) && /Buradan itibaren yeni sayılır/.test(item), `long-press item "${item}"`);
      await shot(page, 'iphone-menu');
      const btn = await page.evaluate(() => { const b = document.querySelector('.g-menu [data-testid="menu-mark-unread"]'); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
      await touchTap(cdp, btn.x, btn.y);
      const st = await waitFor(page, 'marked line', (id) => {
        const line = document.querySelector('[data-testid="mku-line"]');
        const next = line && line.nextElementSibling;
        return { ok: !!(next && next.querySelector(`.message-bubble[data-message-id="${id}"]`)), line: !!line };
      }, MARKED, 5000);
      check(st.ok, 'line above the marked message');
      const toast = await waitFor(page, 'banner', () => { const t = document.querySelector('.t2.mku-toast'); return { ok: !!t, text: t ? t.textContent.replace(/\s+/g, ' ').trim() : '' }; }, null, 4000);
      check(/Okunmadı olarak işaretlendi/.test(toast.text) && /Sohbetten çıkınca rozet kalır/.test(toast.text) && /Geri al/.test(toast.text), `banner "${toast.text}"`);
      await sleep(500);
      await shot(page, 'iphone-marked');
      // Back to the list: the badge stays ("Sohbetten çıkınca rozet kalır").
      await page.evaluate(() => { const back = document.querySelector('[data-mobile-back="1"]') || [...document.querySelectorAll('button')].find((x) => /Geri|Back/.test(x.getAttribute('aria-label') || '')); if (back) back.click(); });
      const listBadge = await waitFor(page, 'list badge', () => {
        const n = [...document.querySelectorAll('.dm-name')].find((e) => e.textContent.trim() === 'Mert' && e.getBoundingClientRect().width > 0);
        const row = n && n.closest('.dm-item, button');
        const b = row && row.querySelector('.conv-unread-badge');
        return { ok: !!(b && b.textContent.trim() === '4'), text: b ? b.textContent.trim() : '' };
      }, null, 5000).catch((e) => ({ ok: false, err: e.message }));
      check(listBadge.ok, `Mert keeps badge 4 in the list (${listBadge.text || listBadge.err || ''})`);
      await sleep(400);
      await shot(page, 'iphone-list');
      return problems;
    }

    await openChat(page, 'Mert', 5);
    // Right click on Mert 20:41.
    const box = await bubbleBox(page, MARKED);
    await page.mouse.click(box.x, box.y, { button: 'right' });
    await waitFor(page, 'context menu', () => ({ ok: !!document.querySelector('.mhb-ctx [data-testid="menu-mark-unread"]') }), null, 4000);
    const ctxItem = await page.evaluate(() => document.querySelector('.mhb-ctx [data-testid="menu-mark-unread"]').textContent.replace(/\s+/g, ' ').trim());
    check(/Okunmadı olarak işaretle/.test(ctxItem) && /Alt/.test(ctxItem) && /\+ tık/.test(ctxItem), `right-click item "${ctxItem}"`);
    if (!d.light) await shot(page, 'desktop-context');
    await page.click('.mhb-ctx [data-testid="menu-mark-unread"]');
    const st = await waitFor(page, 'marked', (id) => {
      const line = document.querySelector('[data-testid="mku-line"]');
      const next = line && line.nextElementSibling;
      const pill = document.querySelector('[data-testid="mku-pill"]');
      return { ok: !!(next && next.querySelector(`.message-bubble[data-message-id="${id}"]`)) && !!pill, lineText: line ? line.textContent.trim() : '', pill: pill ? pill.textContent.replace(/\s+/g, ' ').trim() : '' };
    }, MARKED, 5000);
    check(/Yeni mesajlar/i.test(st.lineText), `line "${st.lineText}"`);
    check(/4 yeni mesaj/.test(st.pill) && /20:41’den beri/.test(st.pill) && /Okundu işaretle/.test(st.pill), `pill "${st.pill}"`);
    const put = state.puts[state.puts.length - 1] || {};
    check(put.kind === 'dm' && put.peerId === MERT.id && put.messageId === MARKED && Object.keys(put).length === 3, `PUT body ${JSON.stringify(put)}`);
    await page.mouse.move(700, 120);
    await sleep(500);
    const badge = await badgeOf(page, 'Mert');
    check(badge === '4', `open Mert row badge "${badge}"`);
    await shot(page, d.light ? 'desktop-light' : 'desktop-dark');
    if (d.light) return problems;

    // Hover "⋯" menu has the item (with Yanıtla first).
    const b4 = await bubbleBox(page, MID(4));
    await page.mouse.move(b4.x, b4.y, { steps: 4 });
    await sleep(400);
    const more = await page.evaluate((id) => {
      const bar = document.querySelector(`.message-bubble[data-message-id="${id}"] .message-hover-bar`);
      const btns = bar ? [...bar.querySelectorAll('button')] : [];
      const m = btns.find((b) => /Daha fazla|More/.test(b.getAttribute('aria-label') || b.title || ''));
      if (!m) return false;
      m.click();
      return true;
    }, MID(4));
    if (more) {
      const items = await waitFor(page, 'more menu', () => { const m = document.querySelector('.mhb-more.is-ported'); return { ok: !!(m && m.querySelector('[data-testid="menu-mark-unread"]')), items: m ? [...m.querySelectorAll('.mhb-mi')].map((b) => b.textContent.replace(/\s+/g, ' ').trim()) : [] }; }, null, 4000).catch((e) => ({ ok: false, err: e.message }));
      check(items.ok && /Yanıtla/.test(items.items[0] || ''), `"⋯" menu ${JSON.stringify(items.items)}`);
      await sleep(700);
      await shot(page, 'desktop-more');
      await page.keyboard.press('Escape');
      await page.mouse.click(1100, 760);
      await waitFor(page, 'more menu closed', () => ({ ok: !document.querySelector('.mhb-more.is-ported') }), null, 3000).catch(() => {});
      await sleep(300);
    } else {
      check(false, 'no "⋯" button on the hover bar');
    }

    // DM row right click: "Okunmadı / Okundu olarak işaretle" first.
    await page.mouse.move(1000, 400);
    const ayse = await rowOf(page, 'Ayşe');
    await page.mouse.click(ayse.x, ayse.y, { button: 'right' });
    const rowMenu = await waitFor(page, 'row menu', () => { const b = document.querySelector('[data-testid="dm-menu-unread"]'); return { ok: !!b, text: b ? b.textContent.trim() : '' }; }, null, 4000);
    check(rowMenu.text === 'Okunmadı olarak işaretle', `row menu "${rowMenu.text}"`);
    await sleep(600);
    await shot(page, 'desktop-row-menu');
    await page.keyboard.press('Escape');
    await sleep(300);

    // Okundu işaretle clears everything.
    await page.click('[data-testid="mku-pill-read"]');
    await waitFor(page, 'cleared', () => ({ ok: !document.querySelector('[data-testid="mku-pill"]') && !document.querySelector('[data-testid="mku-line"]') }), null, 4000);
    await sleep(400);
    check(state.deletes >= 1 && !state.marks[`dm:${MERT.id}`], `DELETE sent (${state.deletes})`);
    check((await badgeOf(page, 'Mert')) === '', 'badge gone after Okundu işaretle');

    // Alt + click marks again from that message.
    const b5 = await bubbleBox(page, MID(5));
    await page.keyboard.down('Alt');
    await page.mouse.click(b5.x, b5.y);
    await page.keyboard.up('Alt');
    const alt = await waitFor(page, 'alt click', (id) => {
      const line = document.querySelector('[data-testid="mku-line"]');
      const next = line && line.nextElementSibling;
      return { ok: !!(next && next.querySelector(`.message-bubble[data-message-id="${id}"]`)) };
    }, MID(5), 4000).catch(() => ({ ok: false }));
    check(alt.ok, 'Alt + click moves the line to that message');
  } catch (err) {
    await shot(page, `${dev}-fail`).catch(() => {});
    problems.push(`${dev}: ${err && err.message ? err.message : err}`);
  }
  if (errors.length) problems.push(`${dev}: page errors: ${errors.join(' | ')}`);
  await ctx.close();
  return problems;
}

(async () => {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) { console.error(`[e2e-mku] FAIL no ${DIST}/index.html (build it first, see the header)`); process.exit(1); }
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
  if (problems.length) { console.error(`[e2e-mku] FAIL ${problems.length} problem(s):\n  - ${problems.join('\n  - ')}`); process.exit(1); }
  log('OK');
  process.exit(0);
})().catch((err) => { console.error('[e2e-mku] FAIL', err && err.stack ? err.stack : err); process.exit(1); });
