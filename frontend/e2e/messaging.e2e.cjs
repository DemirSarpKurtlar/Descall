'use strict';

/**
 * Messaging e2e (Master Update A2) on iPhone, iPad and desktop viewports.
 *
 * Serves the built dist/ and an in-process mock API + Socket.IO server on
 * 127.0.0.1 (every other URL is aborted, nothing leaves the machine), signs in
 * a mock user and opens a long DM. Checks, per device:
 *   - double tap (touch) / double click on the bubble padding toggles ❤️, the
 *     server receives reaction:add then reaction:remove; double click on the
 *     text selects the word and adds no heart (desktop);
 *   - a rejected reaction rolls back and shows "Tepki gönderilemedi";
 *   - long press → emoji closes the menu at once and the chip shows (iPhone);
 *   - jump to bottom: opening lands at the newest message; scrolled up, a new
 *     message or a reaction never moves the list, the jump button shows with
 *     the unseen count and brings you down; pinned at the bottom, new
 *     messages keep you there;
 *   - sending (multi-line, then a grouped single line) stays on the newest
 *     message in every painted frame, and a growing composer keeps it in view;
 *   - desktop again with the opening pin's scroll event delivered late, after
 *     the list grew above it (lateScrollInit): still opens at the newest
 *     message (DESCALL_E2E_LATE_SCROLL=0 skips this pass).
 *
 * Run from frontend/ against a build that points at the mock (never production):
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 \
 *     npx vite build --outDir dist-e2e
 *   node e2e/messaging.e2e.cjs
 * Env: PLAYWRIGHT_CORE=<path to playwright-core> (else require('playwright-core')),
 *      CHROME_PATH (default /usr/bin/google-chrome), DESCALL_E2E_SHOTS=<dir>,
 *      DESCALL_E2E_DEVICES=iphone,ipad,desktop.
 * Prints "[e2e-msg] OK" and exits 0, or "[e2e-msg] FAIL <reason>" and exits 1.
 */

const fs = require('fs');
const path = require('path');
const http = require('http');

const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const { Server } = require(require.resolve('socket.io', { paths: [path.join(__dirname, '../backend/node_modules'), __dirname] }));

const DIST = process.env.DESCALL_E2E_DIST || path.join(__dirname, '../dist-e2e');
const PORT = Number(process.env.DESCALL_E2E_PORT || 5361);
const SHOTS = process.env.DESCALL_E2E_SHOTS || '';
const DEVICES = (process.env.DESCALL_E2E_DEVICES || 'iphone,ipad,desktop').split(',').map((s) => s.trim()).filter(Boolean);
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const log = (...a) => console.log('[e2e-msg]', ...a);

const ME = { id: '00000000-0000-4000-8000-0000000000e1', username: 'demir', displayName: 'Demir', display_name: 'Demir', birthDate: '2000-05-05', emailVerified: true, language: 'tr', blockedUsers: [], status: 'online' };
const PEER = { id: '00000000-0000-4000-8000-0000000000e2', username: 'ayse', displayName: 'Ayşe', display_name: 'Ayşe', status: 'online', avatarUrl: null, createdAt: '2025-02-22T10:00:00.000Z', equippedCountry: { category: 'countries', country_code: 'TR', name: '🇹🇷 Türkiye' } };
const MUTUAL_FRIENDS = [
  { id: '00000000-0000-4000-8000-0000000000f1', username: 'mert', displayName: 'Mert' },
  { id: '00000000-0000-4000-8000-0000000000f2', username: 'zeynep', displayName: 'Zeynep' },
  { id: '00000000-0000-4000-8000-0000000000f3', username: 'can', displayName: 'Can' },
];
const MUTUAL_SERVERS = [{ id: 's-e2e-1', name: 'Oyun Gecesi', iconUrl: null }, { id: 's-e2e-2', name: 'Kampüs', iconUrl: null }];
const sender = (u) => ({ id: u.id, username: u.username, displayName: u.displayName, display_name: u.displayName, avatarUrl: null });
const LINES = ['Bu akşam oyun gecesine geliyor musun?', 'Tabii, saat kaçta?', "21:00'de, önce sesli kanalda toplanırız.", 'Tamam 👍', 'Mert ve Zeynep de gelecek.', 'Süper!', 'Geçen haftaki klibi gördün mü?', 'Gördüm, efsaneydi 😂', 'Bu sefer takımları ben kurayım mı?', 'Olur, sen kur.'];
let seq = 0;
const dm = (from, text, minAgo) => ({ id: `e2e-m-${String(++seq).padStart(3, '0')}`, from: sender(from), to: { id: (from === ME ? PEER : ME).id }, text, mediaUrl: null, mediaType: null, timestamp: new Date(Date.now() - minAgo * 60000).toISOString(), deliveredAt: new Date(Date.now() - minAgo * 60000).toISOString(), readAt: new Date(Date.now() - minAgo * 60000).toISOString(), editHistory: [], reactions: [] });
// A history long enough (>= 48 rows) that far-off rows are skipped
// (hooks/useOffscreenRows) like in a real chat; the reader / composer / send
// scroll checks below depend on it.
const HISTORY = 80;
function freshMessages() {
  seq = 0;
  const out = [];
  for (let i = 0; i < HISTORY; i++) out.push(dm(i % 3 === 1 ? ME : PEER, LINES[i % LINES.length], (HISTORY - i) * 2));
  return out;
}

// ---- mock server ------------------------------------------------------------------------
const state = { failReactions: false, events: [], sockets: new Set() };
function api(p, method = 'GET') {
  if (/\/auth\/me$/.test(p)) return { user: ME };
  if (/\/friends\/mutual\//.test(p)) return { mutualFriends: MUTUAL_FRIENDS, mutualServers: MUTUAL_SERVERS };
  if (method === 'POST' && /\/api\/reports$/.test(p)) { state.events.push({ kind: 'report' }); return { ok: true, id: 'r-e2e-1' }; }
  if (method === 'POST' && /\/friends\/block$/.test(p)) { state.events.push({ kind: 'block' }); return { ok: true, blockedUsers: [PEER.id] }; }
  if (method === 'POST' && /\/friends\/unblock$/.test(p)) { state.events.push({ kind: 'unblock' }); return { ok: true, blockedUsers: [] }; }
  if (/\/promo\/popup$/.test(p)) return { popup: null };
  if (/\/dm\/[^/]+\/messages$/.test(p)) return { withUserId: PEER.id, messages: state.messages, hasMore: false };
  if (/\/dm\/previews$/.test(p)) return { dmPreviewsByPeer: { [PEER.id]: 'Olur, sen kur.' }, dmLastActivityByPeer: { [PEER.id]: new Date().toISOString() }, previews: {} };
  if (/\/friends(\/list)?$/.test(p)) return { friends: [PEER] };
  if (/\/users\/[^/]+$/.test(p) || /profile/.test(p)) return { user: PEER, ...PEER };
  const last = p.split('/').filter(Boolean).pop() || 'items';
  const out = { items: [], friends: [], requests: [], servers: [], groups: [], conversations: [], messages: [], notifications: [], prefs: {} };
  out[last] = Array.isArray(out[last]) ? out[last] : [];
  return out;
}
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain', '.mp3': 'audio/mpeg', '.wav': 'audio/wav' };
const API_RE = /^\/(api|auth|friends|groups|servers|calls|media|dm|reports|reactions|admin|health|maintenance|users|notifications|activity|analytics|store|shop|push|me|settings|blocks|presence)(\/|$)/;
function serve(req, res) {
  const url = new URL(req.url, 'http://127.0.0.1');
  if (process.env.DESCALL_E2E_DEBUG && !/\.(js|css|png|svg|woff2|webp|jpg)$/.test(url.pathname)) log('req', req.method, url.pathname);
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
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(JSON.stringify(api(url.pathname, req.method)));
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  fs.createReadStream(path.join(DIST, 'index.html')).pipe(res);
}
function startServer() {
  const server = http.createServer(serve);
  const io = new Server(server, { cors: { origin: '*' } });
  io.on('connection', (socket) => {
    if (process.env.DESCALL_E2E_DEBUG) { log('socket connect'); socket.onAny((ev) => log('sock<-', ev)); }
    state.sockets.add(socket);
    socket.on('disconnect', () => state.sockets.delete(socket));
    socket.emit('connected', { user: ME, message: 'ok' });
    socket.emit('friend:list', [{ ...PEER, lastMessage: 'Olur, sen kur.', lastActivity: new Date().toISOString() }]);
    socket.emit('friend:requests', []);
    socket.emit('users:update', [sender(ME), sender(PEER)].map((u) => ({ ...u, status: 'online' })));
    socket.on('app:ping', (ack) => { if (typeof ack === 'function') ack(Date.now()); });
    const react = (kind) => (p = {}, ack) => {
      state.events.push({ kind, ...p });
      // The rejection comes late enough that the optimistic chip can be seen before it, also on a loaded runner.
      if (state.failReactions) { if (typeof ack === 'function') setTimeout(() => ack({ ok: false, error: 'failed' }), 1500); return; }
      setTimeout(() => {
        socket.emit('reaction:update', { messageId: p.messageId, emoji: p.emoji, userId: ME.id, username: ME.username, conversationType: p.conversationType, conversationId: p.conversationId, removed: kind === 'remove', clientReqId: p.clientReqId });
        if (typeof ack === 'function') ack({ ok: true });
      }, 60);
    };
    socket.on('reaction:add', react('add'));
    socket.on('reaction:remove', react('remove'));
    socket.on('dm:send', (p = {}) => {
      state.events.push({ kind: 'send', ...p });
      const m = { ...dm(ME, p.text || '', 0), tempId: p.tempId, convWith: PEER.id };
      socket.emit('dm:message', m);
    });
  });
  return new Promise((resolve) => server.listen(PORT, '127.0.0.1', () => resolve({ server, io, port: server.address().port })));
}
function peerSays(text) {
  const m = { ...dm(PEER, text, 0), convWith: PEER.id };
  for (const s of state.sockets) s.emit('dm:message', m);
  return m;
}
function peerReacts(messageId, emoji) {
  for (const s of state.sockets) s.emit('reaction:update', { messageId, emoji, userId: PEER.id, username: PEER.username, conversationType: 'dm', conversationId: PEER.id, removed: false });
}

// ---- devices ----------------------------------------------------------------------------
const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const IPAD_UA = 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const DEV = {
  iphone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, userAgent: IPHONE_UA, touch: true },
  ipad: { viewport: { width: 1024, height: 1366 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: IPAD_UA, touch: true },
  // Landscape iPad (the size of mockup #29's iPad frame); opt-in via DESCALL_E2E_DEVICES.
  'ipad-land': { viewport: { width: 1180, height: 820 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: IPAD_UA, touch: true },
  desktop: { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, touch: false },
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function waitFor(page, label, fn, arg, timeoutMs = 20000) {
  const t0 = Date.now();
  let last;
  while (Date.now() - t0 < timeoutMs) {
    try { last = await page.evaluate(fn, arg); } catch (err) { last = `ERR ${err.message}`; }
    if (last && last.ok) return last;
    await sleep(120);
  }
  throw new Error(`${label}: not reached (last ${JSON.stringify(last)})`);
}
async function shot(page, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}

// In-page probes.
const SCROLLER = `(() => { const l = document.querySelector('.message-list'); let el = l && l.parentElement; while (el && el !== document.body) { const s = getComputedStyle(el); if (/(auto|scroll)/.test(s.overflowY) && el.scrollHeight > el.clientHeight + 1) return el; el = el.parentElement; } return document.querySelector('.messages-container'); })()`;
const metrics = new Function(`const sc = ${SCROLLER}; if (!sc) return { ok: false, why: 'no scroller' };
  const btn = document.querySelector('.msg-jump-btn, .msg-jump-pill'); const cnt = document.querySelector('.msg-jump-count');
  const pillCount = (() => { const l = document.querySelector('.msg-jump-pill-label'); const mm = l && /^(\\d+\\+?)/.exec(l.textContent.trim()); return mm ? mm[1] : ''; })();
  return { ok: true, top: Math.round(sc.scrollTop), dist: Math.round(sc.scrollHeight - sc.clientHeight - sc.scrollTop), h: sc.clientHeight,
    jump: !!btn && getComputedStyle(btn).opacity !== '0', count: cnt ? cnt.textContent.trim() : pillCount,
    rows: document.querySelectorAll('.message-bubble').length };`);

async function dumpRects(page, label, sels) {
  if (!process.env.DESCALL_E2E_RECTS) return;
  const out = await page.evaluate((sels) => sels.map((s) => [s, [...document.querySelectorAll(s)].slice(0, 12).map((e) => { const r = e.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)].join(' '); })]), sels);
  for (const [s, rs] of out) log(`rects ${label} ${s.padEnd(12)} ${rs.join(' | ')}`);
}
async function bubbleBox(page, id) {
  return page.evaluate((id) => {
    const b = [...document.querySelectorAll('.message-bubble[data-message-id]')].find((n) => n.getAttribute('data-message-id') === id);
    if (!b) return null;
    b.scrollIntoView({ block: 'center' });
    const r = b.getBoundingClientRect();
    const t = b.querySelector('.message-text');
    const tr = t ? t.getBoundingClientRect() : null;
    return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height, text: tr && { l: tr.left, t: tr.top, r: tr.right, b: tr.bottom } };
  }, id);
}
async function reactionsOf(page, id) {
  return page.evaluate((id) => {
    const root = [...document.querySelectorAll('.message-bubble[data-message-id]')].find((n) => n.getAttribute('data-message-id') === id);
    if (!root) return null;
    return [...root.querySelectorAll('.reaction-chip')].map((c) => `${c.querySelector('.reaction-emoji')?.textContent || ''}${c.querySelector('.reaction-count')?.textContent || ''}${c.classList.contains('reaction-mine') ? '*' : ''}`);
  }, id);
}

// `at` (seconds since epoch) stamps the events like a real finger did them: the double-tap
// detector reads event.timeStamp, so a loaded runner whose CDP round trips stretch the gap
// past DOUBLE_TAP_MS no longer splits one double tap into two single taps.
async function touchTap(cdp, x, y, at) {
  const ts = (dt) => (at ? { timestamp: at + dt } : {});
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }], ...ts(0) });
  await sleep(40);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [], ...ts(0.04) });
}
async function touchDoubleTap(cdp, x, y) {
  const at = Date.now() / 1000;
  await touchTap(cdp, x, y, at);
  await sleep(110);
  await touchTap(cdp, x + 2, y + 1, at + 0.15);
}
async function longPress(cdp, x, y, ms = 650) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] });
  await sleep(ms);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}
async function userScroll(page, cdp, dev, dy) {
  const vp = DEV[dev].viewport;
  const x = Math.round(vp.width / 2), y = Math.round(vp.height / 2); // eslint-disable-line no-unused-vars
  if (DEV[dev].touch) {
    // A real finger drag: down, 24 moves, a short hold (no fling), up.
    const y0 = Math.round(vp.height * 0.25), steps = 24;
    for (let done = 0; done < dy;) {
      const span = Math.min(dy - done, Math.round(vp.height * 0.5));
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: y0, id: 1 }] });
      for (let i = 1; i <= steps; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y0 + Math.round((span * i) / steps), id: 1 }] }); await sleep(16); }
      await sleep(120);
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      done += span;
      await sleep(150);
    }
  }
  else { await page.mouse.move(x, y); for (let left = -dy; Math.abs(left) > 0;) { const step = Math.sign(left) * Math.min(Math.abs(left), 120); await page.mouse.wheel(0, step); left -= step; await sleep(16); } }
  await sleep(700);
  if (process.env.DESCALL_E2E_DEBUG) log('after scroll', JSON.stringify(await page.evaluate(metrics)), JSON.stringify(await page.evaluate(() => { const sc = document.querySelector('.messages-container'); const e = document.elementFromPoint(innerWidth / 2, innerHeight / 2); return { sc: sc && sc.className.slice(0, 60), ov: sc && getComputedStyle(sc).overflowY, ta: sc && getComputedStyle(sc).touchAction, hit: e && String(e.className).slice(0, 60) }; })));
}

// ---- checks -----------------------------------------------------------------------------
// Late scroll event (CI flake, Nov 2026): the scroll event of the opening pin
// is delivered a frame later, and on a busy runner more than 50 ms later,
// after the older history (tail-first open) had already been added above.
// The controller read that event against the taller list, took it for the
// reader scrolling up and unpinned, and the list stayed at the old position
// (desktop distance 5085 = the height of the older rows). This variant
// forces that order: right after the first write to the scroller it blocks
// the page for 90 ms and grows the list above the viewport, before the
// browser can deliver the scroll event.
function lateScrollInit() {
  const desc = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop');
  let armed = true;
  Object.defineProperty(Element.prototype, 'scrollTop', {
    configurable: true,
    get() { return desc.get.call(this); },
    set(v) {
      const before = desc.get.call(this);
      desc.set.call(this, v);
      if (!armed || !this.classList || !this.classList.contains('messages-container')) return;
      if (desc.get.call(this) === before || this.querySelectorAll('.message-group').length < 10) return;
      armed = false;
      const list = this.querySelector('.message-list');
      queueMicrotask(() => {
        for (const until = performance.now() + 90; performance.now() < until;) { /* busy page */ }
        const spacer = document.createElement('div');
        spacer.className = 'e2e-late-scroll-spacer';
        spacer.style.height = '2400px';
        if (list) list.insertBefore(spacer, list.firstChild);
        window.__e2eLateScroll = true;
      });
    },
  });
}

async function runDevice(browser, base, dev, opts = {}) {
  state.messages = freshMessages();
  state.events = [];
  state.failReactions = false;
  const d = DEV[dev];
  const ctx = await browser.newContext({ viewport: d.viewport, deviceScaleFactor: d.deviceScaleFactor, isMobile: d.isMobile, hasTouch: d.hasTouch, ...(d.userAgent ? { userAgent: d.userAgent } : {}), locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: 'dark', reducedMotion: 'reduce' });
  await ctx.route('**/*', (r) => (/^(data|blob):/.test(r.request().url()) || r.request().url().startsWith(base) ? r.continue() : r.abort()));
  await ctx.addInitScript(([api, me]) => {
    window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
    // CI runners have 2-4 cores, which turns on the opaque glass-lite fallback
    // (gd-lite); report a real device's core count so the frosted path is tested.
    try { Object.defineProperty(Navigator.prototype, 'hardwareConcurrency', { get: () => 8 }); } catch { /* ignore */ }
    localStorage.setItem('descall_language', 'tr');
    localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
    localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
    localStorage.setItem('descall_token', 'e2e.fake.token');
    localStorage.setItem('descall_user', JSON.stringify(me));
  }, [base, ME]);
  if (opts.lateScroll) await ctx.addInitScript(lateScrollInit);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  const cdp = await ctx.newCDPSession(page);
  // DESCALL_E2E_CPU_THROTTLE=4 slows the page like a loaded CI runner (timing checks).
  if (Number(process.env.DESCALL_E2E_CPU_THROTTLE) > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: Number(process.env.DESCALL_E2E_CPU_THROTTLE) });
  const problems = [];
  const tag = opts.lateScroll ? `${dev} (late scroll event)` : dev;
  const check = (cond, msg) => { if (!cond) problems.push(`${tag}: ${msg}`); else log(`${tag}: ok - ${msg}`); };

  try {
  await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
  // Open the DM. A tap that lands before the list hydrates does nothing (slow
  // CI runners), so tap again until the conversation shows.
  const tapDmRow = () => page.evaluate(() => {
    const el = [...document.querySelectorAll('.dm-name, .dm-item, .dnav-nm-t, button, [role="button"]')].find((e) => e.textContent.trim().startsWith('Ayşe') && e.getBoundingClientRect().width > 0);
    if (!el) return false;
    (el.closest('button, [role="button"], .dm-item') || el).click();
    return true;
  });
  await waitFor(page, `${dev} DM row`, () => ({ ok: [...document.querySelectorAll('.dm-name, .dm-item, .dnav-nm-t, button, [role="button"]')].some((e) => e.textContent.trim().startsWith('Ayşe') && e.getBoundingClientRect().width > 0) }), null, 30000);
  let opened = false;
  for (let attempt = 0; attempt < 5 && !opened; attempt += 1) {
    await tapDmRow();
    // Loaded is not enough: on a cold start the iPhone list can stay on top of
    // the loaded chat, so also require the newest bubble to be hit-testable.
    opened = await waitFor(page, `${dev} messages`, () => {
      const bs = document.querySelectorAll('.message-bubble[data-message-id]');
      if (bs.length < 30) return { ok: false };
      const b = bs[bs.length - 1];
      const r = b.getBoundingClientRect();
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 10));
      return { ok: !!hit && b.contains(hit) };
    }, null, 6000).then(() => true, () => false);
  }
  if (!opened) await waitFor(page, `${dev} messages`, () => ({ ok: document.querySelectorAll('.message-bubble').length >= 30 }), null, 2000);
  // On iPhone the chat slides in over the list; wait until the newest bubble
  // is actually on top (hit-testable) before touching anything.
  await waitFor(page, `${dev} chat on top`, () => {
    const bs = document.querySelectorAll('.message-bubble[data-message-id]');
    const b = bs[bs.length - 1];
    if (!b) return { ok: false };
    const r = b.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + Math.min(r.height / 2, 10));
    return { ok: !!hit && b.contains(hit) };
  }, null, 8000).catch(() => null);
  await sleep(900);
  let m = await page.evaluate(metrics);
  check(m.dist <= 4, `opens at the newest message (distance ${m.dist})`);
  check(!m.jump, 'no jump button at the bottom');
  if (opts.lateScroll) {
    check(await page.evaluate(() => window.__e2eLateScroll === true), 'the late scroll event was forced');
    await ctx.close();
    return problems;
  }
  await shot(page, `${dev}-01-open`);

  // --- heart ---
  const ids = state.messages.map((x) => x.id);
  const peerId = state.messages[state.messages.length - 2].from.id === PEER.id ? ids[ids.length - 2] : ids[ids.length - 3];
  let box = await bubbleBox(page, peerId);
  if (!box) { problems.push(`${dev}: bubble ${peerId} not found`); }
  else {
    await sleep(300);
    box = await bubbleBox(page, peerId);
    const px = box.r - 5, py = box.t + box.h / 2;
    const before = state.events.length;
    if (d.touch) await touchDoubleTap(cdp, px, py);
    else await page.mouse.dblclick(px, py);
    await sleep(150);
    let r = await reactionsOf(page, peerId);
    check(r && r.includes('❤️1*'), `double ${d.touch ? 'tap' : 'click'} on padding adds ❤️ at once (${JSON.stringify(r)})`);
    await sleep(400);
    check(state.events.slice(before).some((e) => e.kind === 'add' && e.emoji === '❤️' && e.messageId === peerId), 'server got reaction:add ❤️');
    // The pill hangs off the bubble's bottom edge and never widens it (#16).
    const pill = await page.evaluate(([id, touch]) => {
      const b = [...document.querySelectorAll('.message-bubble[data-message-id]')].find((n) => n.getAttribute('data-message-id') === id);
      const row = b && b.querySelector(':scope > .message-reactions');
      if (!row) return null;
      const br = b.getBoundingClientRect();
      const chips = [...row.querySelectorAll('.reaction-chip')].map((c) => c.getBoundingClientRect());
      const add = row.querySelector('.reaction-add-btn');
      const addShown = !!add && add.getBoundingClientRect().width > 0;
      const cs = getComputedStyle(row.querySelector('.reaction-chip'));
      return { bw: Math.round(br.width), left: Math.round(chips[0].left - br.left), top: Math.round(chips[0].top - br.bottom), bottom: Math.round(chips[0].bottom - br.bottom), oneRow: chips.every((c) => Math.abs(c.top - chips[0].top) < 1), addShown, touch, shadow: cs.boxShadow };
    }, [peerId, !!d.touch]);
    check(pill && Math.abs(pill.bw - Math.round(box.w)) <= 1, `a reaction does not widen the bubble (${box && Math.round(box.w)} → ${pill && pill.bw}px)`);
    check(pill && pill.top < 0 && pill.bottom > 8 && pill.left >= 4 && pill.left <= 16 && pill.oneRow, `the pill hangs off the bubble's bottom-left edge in one row (${JSON.stringify(pill)})`);
    check(pill && (d.touch ? !pill.addShown : true), `no always-on add-reaction smiley on touch (${pill && pill.addShown})`);
    check(pill && !/255, 214, 10|250, 204, 21/.test(pill.shadow), `no lingering gold burst outline (${pill && pill.shadow})`);
    await shot(page, `${dev}-02-heart`);
    await sleep(500);
    // The pill adds room under the bubble, so a list pinned to the bottom
    // shifts up a little: aim at where the bubble is now.
    box = await bubbleBox(page, peerId);
    if (d.touch) await touchDoubleTap(cdp, box.r - 5, box.t + box.h / 2);
    else await page.mouse.dblclick(box.r - 5, box.t + box.h / 2);
    // A loaded runner can take a few hundred ms to paint the removal: poll, then stay a
    // while longer, because the browser's synthesised dblclick from those taps can arrive
    // seconds later and must not put the heart back (iPad, Dec 2026).
    for (let i = 0; i < 30; i += 1) {
      await sleep(100);
      r = await reactionsOf(page, peerId);
      if (r && !r.some((x) => x.startsWith('❤️'))) break;
    }
    if (r && !r.some((x) => x.startsWith('❤️'))) {
      await sleep(d.touch ? 3000 : 600);
      r = await reactionsOf(page, peerId);
    }
    check(r && !r.some((x) => x.startsWith('❤️')), `second double ${d.touch ? 'tap' : 'click'} removes my ❤️ and it stays off (${JSON.stringify(r)})`);
    check(state.events.slice(before).some((e) => e.kind === 'remove' && e.emoji === '❤️'), 'server got reaction:remove ❤️');

    if (!d.touch && box.text) {
      // Double click on the word selects it and adds no heart.
      await page.evaluate(() => getSelection().removeAllRanges());
      const n0 = state.events.length;
      box = await bubbleBox(page, peerId);
      await page.mouse.dblclick(box.text.l + 12, (box.text.t + box.text.b) / 2);
      await sleep(500);
      const sel = await page.evaluate(() => String(getSelection()));
      if (process.env.DESCALL_E2E_DEBUG) log('text probe', JSON.stringify(await page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return { tag: e && e.className, us: e && getComputedStyle(e).userSelect, wus: e && getComputedStyle(e).webkitUserSelect }; }, [box.text.l + 12, (box.text.t + box.text.b) / 2])));
      r = await reactionsOf(page, peerId);
      check(sel.trim().length > 0, `double click on text selects a word ("${sel.trim()}")`);
      check(state.events.length === n0 && !(r || []).some((x) => x.startsWith('❤️')), 'double click on text adds no heart');
      await page.evaluate(() => getSelection().removeAllRanges());
    }

    // Rollback + toast.
    state.failReactions = true;
    await sleep(500);
    box = await bubbleBox(page, peerId);
    if (d.touch) await touchDoubleTap(cdp, box.r - 5, box.t + box.h / 2);
    else await page.mouse.dblclick(box.r - 5, box.t + box.h / 2);
    // Polled until the (1.5 s late) rejection: the chip must show before the ack, not at one instant.
    let optimistic = null;
    for (const until = Date.now() + 1200; Date.now() < until;) {
      optimistic = await reactionsOf(page, peerId);
      if (optimistic && optimistic.includes('❤️1*')) break;
      await sleep(40);
    }
    const t = await waitFor(page, `${dev} toast`, () => {
      const el = [...document.querySelectorAll('[role="status"], [role="alert"], .toast, [class*="toast"]')].find((e) => /Tepki gönderilemedi/.test(e.textContent));
      return { ok: !!el };
    }, null, 7000).catch((e) => ({ ok: false, err: e.message }));
    // The rolled-back chip leaves with its exit animation (MessageReactions CHIP_OUT,
    // 140 ms): on a busy runner it can still be in the DOM 200 ms later (PR #508 run,
    // Dec 2026), so wait for it to go instead of reading once.
    for (let i = 0; i < 20; i += 1) {
      await sleep(100);
      r = await reactionsOf(page, peerId);
      if (r && !r.some((x) => x.startsWith('❤️'))) break;
    }
    check(optimistic && optimistic.includes('❤️1*'), `optimistic chip shows before the ack (${JSON.stringify(optimistic)})`);
    check(t.ok, 'rejected reaction shows "Tepki gönderilemedi"');
    check(r && !r.some((x) => x.startsWith('❤️')), `rejected reaction rolls back (${JSON.stringify(r)})`);
    await shot(page, `${dev}-03-rollback`);
    state.failReactions = false;
    await sleep(2800);
  }

  // Long press → emoji: the menu closes at once (glass phone menu).
  if (dev === 'iphone' && box) {
    box = await bubbleBox(page, peerId);
    await longPress(cdp, box.l + 20, box.t + box.h / 2);
    const menu = await waitFor(page, 'glass menu', () => ({ ok: !!document.querySelector('.g-react-bar') }), null, 4000).catch(() => ({ ok: false }));
    check(menu.ok, 'long press opens the glass menu');
    if (menu.ok) {
      await sleep(500);
      const chip = await page.evaluate(() => { const c = [...document.querySelectorAll('.g-react-bar .emoji-chip')].find((x) => x.textContent.includes('😂')) || document.querySelectorAll('.g-react-bar .emoji-chip')[1]; if (!c) return null; const r = c.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, e: c.textContent.trim() }; });
      if (chip) {
        await touchTap(cdp, chip.x, chip.y);
        await sleep(60);
        const r = await reactionsOf(page, peerId);
        check(r && r.some((x) => x.startsWith(chip.e)), `picked ${chip.e} shows at once (${JSON.stringify(r)})`);
        const closed = await waitFor(page, 'menu closed', () => ({ ok: !document.querySelector('.g-react-bar') }), null, 1500).catch(() => ({ ok: false }));
        check(closed.ok, 'the menu closes right after the pick');
      } else problems.push(`${dev}: no emoji chip in the glass menu`);
    }
    await sleep(600);
  }

  // --- jump to bottom ---
  await page.evaluate(() => { const b = document.querySelector('.msg-jump-btn, .msg-jump-pill'); if (b) b.click(); });
  await sleep(600);
  await userScroll(page, cdp, dev, 900);
  m = await page.evaluate(metrics);
  const upTop = m.top;
  check(m.dist > 300, `user scrolled up (${m.dist}px from the bottom)`);
  check(m.jump, 'jump button shows when scrolled up');
  peerSays('Yeni mesaj: hazır mısın?');
  await sleep(900);
  m = await page.evaluate(metrics);
  check(Math.abs(m.top - upTop) <= 2, `a new message does not move a reader (scrollTop ${upTop} → ${m.top})`);
  check(m.count === '1', `jump button counts 1 unseen (${JSON.stringify(m.count)})`);
  const visibleId = await page.evaluate((sel) => {
    const sc = eval(sel); const top = sc.getBoundingClientRect().top + sc.clientHeight / 2;
    let best = null, bestD = Infinity;
    for (const x of document.querySelectorAll('.message-bubble[data-message-id]')) { const r = x.getBoundingClientRect(); const dd = Math.abs((r.top + r.bottom) / 2 - top); if (dd < bestD) { bestD = dd; best = x; } }
    return best ? best.getAttribute('data-message-id') : null;
  }, SCROLLER);
  if (visibleId) {
    peerReacts(visibleId, '🔥');
    await sleep(700);
    const m2 = await page.evaluate(metrics);
    check(Math.abs(m2.top - m.top) <= 2, `a reaction does not move the list (scrollTop ${m.top} → ${m2.top})`);
  }
  await shot(page, `${dev}-04-jump`);
  if (process.env.DESCALL_E2E_DEBUG) log('dock', JSON.stringify(await page.evaluate(() => { const d = document.querySelector('.msg-jump-dock'); const b = document.querySelector('.msg-jump-btn'); const l = document.querySelector('.message-list'); const r = (e) => e && JSON.stringify(e.getBoundingClientRect()); const cs = b && getComputedStyle(b); return { dock: r(d), btn: r(b), list: r(l), right: cs && cs.right, left: cs && cs.left, pos: cs && cs.position, tr: cs && cs.transform, ldisp: l && getComputedStyle(l).display }; })));
  // Desktop glass floating composer: the pill above the composer (draft A, lib/jumpPill.js).
  const jb = await page.evaluate(() => { const b = document.querySelector('.msg-jump-btn, .msg-jump-pill'); if (!b) return null; const r = b.getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, top: hit && b.contains(hit), inView: r.bottom <= innerHeight && r.top >= 0 }; });
  check(jb && jb.w >= 44, `jump button is a 44pt target (${jb && jb.w})`);
  check(jb && jb.top && jb.inView, 'jump button is visible and not covered');
  if (jb) {
    if (d.touch) await touchTap(cdp, jb.x, jb.y); else await page.mouse.click(jb.x, jb.y);
    await sleep(1200);
    m = await page.evaluate(metrics);
    check(m.dist <= 4, `jump button brings you to the newest message (distance ${m.dist})`);
    check(!m.jump, 'jump button hides at the bottom');
  }
  peerSays('Bir tane daha 🙂');
  await sleep(900);
  m = await page.evaluate(metrics);
  check(m.dist <= 4, `pinned at the bottom, a new message keeps you there (distance ${m.dist})`);

  // --- composer: no autofocus, enterkeyhint, grow, Enter / Shift+Enter, IME ---
  const TA = '.composer-input';
  await page.evaluate(() => { if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); });
  const tapSel = async (sel, text) => {
    const pt = await page.evaluate(([sel, text]) => {
      const el = [...document.querySelectorAll(sel)].find((e) => (!text || e.textContent.trim() === text) && e.getBoundingClientRect().width > 0);
      if (!el) return null; const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }, [sel, text || '']);
    if (!pt) return false;
    if (d.touch) await touchTap(cdp, pt.x, pt.y); else await page.mouse.click(pt.x, pt.y);
    return true;
  };
  const taInfo = () => page.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const cs = getComputedStyle(e); return { h: Math.round(e.getBoundingClientRect().height), lh: parseFloat(cs.lineHeight), py: parseFloat(cs.paddingTop) + parseFloat(cs.paddingBottom), by: parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth), scroll: e.scrollHeight > e.clientHeight + 1, oy: cs.overflowY, val: e.value, focused: document.activeElement === e, ek: e.getAttribute('enterkeyhint') }; }, TA);
  let ti = await taInfo();
  check(ti && !ti.focused, 'the composer does not take focus by itself');
  check(ti && ti.ek === 'send', `composer has enterkeyhint="send" (${ti && ti.ek})`);
  await page.focus(TA);
  const hs = [];
  for (let i = 1; i <= 11; i++) {
    await page.keyboard.type(`Satır ${i}`);
    if (i < 11) { await page.keyboard.down('Shift'); await page.keyboard.press('Enter'); await page.keyboard.up('Shift'); }
    await sleep(40);
    hs.push((await taInfo()).h);
  }
  ti = await taInfo();
  const lines = dev === 'iphone' ? 5 : dev.startsWith('ipad') ? 8 : null;
  const cap = lines ? Math.round(ti.lh * lines + ti.py + ti.by) : 120;
  check(ti.val.split('\n').length === 11, `Shift+Enter adds a line (${ti.val.split('\n').length} lines)`);
  check(hs[1] > hs[0] && hs[2] > hs[1], `composer grows with the text (${hs.slice(0, 4).join(',')})`);
  check(Math.abs(ti.h - cap) <= 3, `composer stops at ${lines ? `${lines} lines` : '120px'} (${ti.h}px, cap ${cap}px, heights ${hs.join(',')})`);
  check(ti.scroll && /auto|scroll/.test(ti.oy), `past the cap it scrolls inside (${ti.oy})`);
  await sleep(300);
  m = await page.evaluate(metrics);
  check(m.dist <= 1, `the growing composer keeps the newest message in view (distance ${m.dist})`);
  await shot(page, `${dev}-05-composer`);
  // IME: Enter during composition does not send.
  const sends0 = state.events.filter((e) => e.kind === 'send').length;
  await page.evaluate((s) => { const e = document.querySelector(s); e.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', keyCode: 229, isComposing: true, bubbles: true, cancelable: true })); }, TA);
  await sleep(250);
  check(state.events.filter((e) => e.kind === 'send').length === sends0 && (await taInfo()).val.length > 0, 'Enter inside an IME composition does not send');
  // Sending keeps the conversation on the newest message in every painted
  // frame (owner report Nov 2026: "after Enter the chat sometimes scrolls up a
  // little"): optimistic row, server echo, composer back to one line.
  const sendFrames = async (press) => {
    const rec = page.evaluate(([sel, ms]) => new Promise((resolve) => {
      // One sample per painted frame: the state after this frame's layout and
      // ResizeObserver fix-ups (this observer runs after the app's), or, when
      // nothing resized, the state the frame started with.
      const sc = eval(sel); const out = []; const t0 = performance.now();
      const first = document.querySelectorAll('.message-bubble[data-message-id]').length;
      const sample = () => {
        const bs = document.querySelectorAll('.message-bubble[data-message-id]');
        const comp = document.querySelector('.composer-container');
        const last = bs[bs.length - 1];
        return { added: bs.length > first, d: Math.round(sc.scrollHeight - sc.clientHeight - sc.scrollTop),
          hidden: last && comp ? Math.round(last.getBoundingClientRect().bottom - comp.getBoundingClientRect().top) : 0 };
      };
      let cur = null;
      const ro = new ResizeObserver(() => { cur = sample(); });
      [sc, document.querySelector('.message-list'), document.querySelector('.composer-container')].forEach((e) => e && ro.observe(e));
      const tick = () => {
        if (cur) out.push(cur);
        cur = sample();
        if (performance.now() - t0 < ms) requestAnimationFrame(tick); else { ro.disconnect(); resolve(out); }
      };
      requestAnimationFrame(tick);
    }), [SCROLLER, 1400]);
    await sleep(30);
    await press();
    return (await rec).filter((f) => f.added);
  };
  const sendCheck = (label, frames) => {
    const off = frames.filter((f) => f.d > 1);
    const last = frames[frames.length - 1];
    check(frames.length > 0 && off.length === 0, `${label}: on the newest message in every frame after the send (${frames.length} frames, off-bottom ${JSON.stringify(off.slice(0, 4))})`);
    check(last && last.d <= 1 && last.hidden <= 0, `${label}: the sent message ends fully above the composer (distance ${last && last.d}, overlap ${last && last.hidden}px)`);
  };
  sendCheck('multi-line send', await sendFrames(() => page.keyboard.press('Enter')));
  await sleep(500);
  const sent = state.events.filter((e) => e.kind === 'send');
  check(sent.length === sends0 + 1 && /Satır 1\nSatır 2/.test(sent[sent.length - 1].text || ''), 'Enter sends the multi-line message');
  ti = await taInfo();
  check(ti.val === '' && ti.h <= hs[0] + 2, `after send the composer is empty and back to one line (${ti.h}px)`);
  await page.keyboard.type('Tek satır, aynı gruba.');
  sendCheck('single-line send (grouped)', await sendFrames(() => page.keyboard.press('Enter')));
  await sleep(400);
  await page.evaluate(() => document.activeElement && document.activeElement.blur());
  await sleep(300);

  // --- "Yanıtla" focuses the composer ---
  box = await bubbleBox(page, peerId);
  await sleep(300);
  box = (await bubbleBox(page, peerId)) || box;
  if (box) {
    // iPhone: long-press opens the glass message menu. iPad/desktop: the
    // hover toolbar (tap on iPad, hover on desktop) carries the reply button.
    if (dev === 'iphone') await longPress(cdp, box.l + 20, box.t + box.h / 2);
    else if (d.touch) await touchTap(cdp, box.l + 20, box.t + box.h / 2);
    else await page.mouse.move(box.l + 20, box.t + box.h / 2);
    await sleep(500);
    const replied = dev === 'iphone'
      ? await tapSel('button, [role="menuitem"]', 'Yanıtla')
      : await tapSel('button[aria-label="Yanıtla"]');
    if (!replied) log(`${dev}: menu texts: ${JSON.stringify(await page.evaluate(() => [...document.querySelectorAll('button, [role="menuitem"]')].filter((e) => e.getBoundingClientRect().width > 0).map((e) => e.textContent.trim()).filter(Boolean).slice(-30)))}`);
    check(replied, '"Yanıtla" is in the message menu');
    await sleep(600);
    ti = await taInfo();
    check(ti && ti.focused, '"Yanıtla" puts the cursor in the composer');
    await page.evaluate(() => { const x = document.querySelector('.reply-preview-close, .reply-bar button, [aria-label="Yanıtı iptal et"]'); if (x) x.click(); });
    await page.evaluate(() => document.activeElement && document.activeElement.blur());
    await page.keyboard.press('Escape');
    await sleep(400);
  }

  // --- header action pill (mockup #29/#30): search, pin, call, video, block; no ⋯ ---
  const hp = await page.evaluate(() => {
    const vis = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
    const right = [...document.querySelectorAll('.header-right')].find(vis);
    if (!right) return null;
    const btns = [...right.querySelectorAll('button')].filter(vis);
    const tops = btns.map((e) => Math.round(e.getBoundingClientRect().top));
    return {
      labels: btns.map((e) => e.getAttribute('aria-label')),
      rows: new Set(tops).size,
      seps: [...right.querySelectorAll('.header-actions-sep')].filter(vis).length,
      more: !!document.querySelector('[data-testid="dm-header-more"], .header-more-btn'),
      blockColor: (() => { const e = right.querySelector('.header-block-btn'); const s = right.querySelector('button'); return e && s ? [getComputedStyle(e).color, getComputedStyle(s).color] : null; })(),
    };
  });
  // Phone DM bar (owner, Dec 2026): video + block live in the profile sheet so the name fits.
  const wantLabels = dev === 'iphone'
    ? ['Ara', 'Sabitlenmiş mesajlar', 'Dürt', 'Sesli Arama']
    : ['Ara', 'Sabitlenmiş mesajlar', 'Dürt', 'Sesli Arama', 'Görüntülü Arama', 'Engelle'];
  check(hp && JSON.stringify(hp.labels) === JSON.stringify(wantLabels), `header pill is ${wantLabels.join(', ')} (${JSON.stringify(hp && hp.labels)})`);
  if (dev === 'iphone') {
    const nm = await page.evaluate(() => { const e = [...document.querySelectorAll('.g-peer-name-text')].find((x) => x.getBoundingClientRect().width > 0); return e ? { sw: e.scrollWidth, cw: e.clientWidth } : null; });
    check(nm && nm.sw <= nm.cw + 1, `phone DM header shows the whole peer name (${JSON.stringify(nm)})`);
  }
  check(hp && hp.rows === 1 && hp.seps === 0, `header pill is one row with no separators (rows ${hp && hp.rows}, seps ${hp && hp.seps})`);
  check(hp && !hp.more, 'no separate ⋯ button in the DM header');
  if (dev !== 'iphone') check(hp && hp.blockColor && hp.blockColor[0] === hp.blockColor[1], `block icon has the same tone as the others (${JSON.stringify(hp && hp.blockColor)})`);
  await shot(page, `${dev}-06-header`);
  if (await tapSel('.header-right button[aria-label="Sabitlenmiş mesajlar"]')) {
    await sleep(500);
    const pp = await page.evaluate(() => !!document.querySelector('.pinned-popover, [data-testid="pinned-popover"], [role="dialog"][aria-label="Sabitlenmiş mesajlar"]'));
    check(pp, 'header pin opens the pinned messages popover');
    await page.keyboard.press('Escape');
    await sleep(400);
  }
  if (await tapSel('.header-right button[aria-label="Engelle"]')) {
    const cf = await waitFor(page, 'block confirm', () => ({ ok: [...document.querySelectorAll('button')].some((e) => e.getBoundingClientRect().width > 0 && /^(İptal|Vazgeç)$/.test(e.textContent.trim())) }), null, 2500).then(() => true, () => false);
    check(cf, 'header block asks for confirmation first');
    await tapSel('button', 'İptal') || await tapSel('button', 'Vazgeç');
    await sleep(500);
  }

  // --- profile sheet (#29) ---
  const openProfile = async () => {
    await tapSel('.header-title-block.is-dm');
    return waitFor(page, 'profile sheet', () => ({ ok: !!document.querySelector('[data-testid="profile-sheet"]') }), null, 4000).then(() => true, () => false);
  };
  if (await openProfile()) {
    await sleep(700);
    const pf = await page.evaluate(() => {
      const s = document.querySelector('[data-testid="profile-sheet"]'); const txt = (q) => [...s.querySelectorAll(q)].map((x) => x.textContent.trim());
      const cs = getComputedStyle(s);
      return { name: txt('[data-testid="profile-name"]')[0], acts: txt('[data-testid="profile-actions"] .pfs-act'), about: txt('[data-testid="profile-about"] .pfs-row'), safety: txt('[data-testid="profile-safety"] .pfs-row'), foot: txt('.pfs-foot')[0], bf: cs.backdropFilter || cs.webkitBackdropFilter, bg: cs.backgroundColor, lite: document.documentElement.classList.contains('gd-lite') || document.documentElement.classList.contains('a11y-solid'), closeLeft: (() => { const c = s.querySelector('[data-testid="profile-close"]').getBoundingClientRect(); const m = s.querySelector('[data-testid="profile-more"]').getBoundingClientRect(); return c.left < m.left; })(), focused: document.activeElement && document.activeElement.tagName };
    });
    check(pf.name === 'Ayşe', `profile shows the name (${pf.name})`);
    check(JSON.stringify(pf.acts) === JSON.stringify(['Mesaj', 'Ara', 'Görüntülü', 'Arkadaş']), `profile tiles Mesaj/Ara/Görüntülü/Arkadaş (${JSON.stringify(pf.acts)})`);
    check(pf.about.some((x) => /Üyelik tarihi.*22 Şub 2025/.test(x)) && pf.about.some((x) => /Ortak sunucular\s*2/.test(x)) && pf.about.some((x) => /Ortak arkadaşlar\s*3/.test(x)), `HAKKINDA rows (${JSON.stringify(pf.about)})`);
    check(JSON.stringify(pf.safety) === JSON.stringify(['Şikayet et', "Ayşe'yi engelle"]), `bottom buttons Şikayet et / Ayşe'yi engelle (${JSON.stringify(pf.safety)})`);
    check(/Ayşe'ye bildirim gitmez/.test(pf.foot || ''), `block footnote (${pf.foot})`);
    // Frosted (blur 40px) normally; the lite / solid fallback (slow GPU, reduced
    // transparency) must still be fully opaque, never see-through.
    check(pf.lite ? /^rgb\(/.test(pf.bg || '') : /blur\(40px\)/.test(pf.bf || ''), `heavy frosted glass (${pf.lite ? 'lite fallback, ' : ''}backdrop ${pf.bf}, bg ${pf.bg})`);
    check(pf.closeLeft, 'close on the left, ⋯ on the right');
    // The sheet follows the live viewport height (--vv-height), so a short keyboard-time
    // viewport iOS keeps after the keyboard closes can never leave it stopped mid-screen.
    // The override goes on the sheet itself, not on <html>: useMobileKeyboard owns the root
    // value and rewrites it 40 / 120 / 320 / 700 ms after a focus change, which raced this
    // probe (it read the full height again on some CI runs).
    const vvFit = await page.evaluate(async () => {
      const s = document.querySelector('[data-testid="profile-sheet"]');
      if (!s || !s.classList.contains('pfs-sheet')) return { skip: true };
      const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
      const full = Math.round(s.getBoundingClientRect().bottom);
      s.style.setProperty('--vv-height', `${window.innerHeight - 250}px`);
      await frame();
      const short = Math.round(s.getBoundingClientRect().bottom);
      s.style.removeProperty('--vv-height');
      await frame();
      const back = Math.round(s.getBoundingClientRect().bottom);
      return { full, short, back, h: window.innerHeight };
    });
    if (!vvFit.skip) {
      check(Math.abs(vvFit.full - vvFit.h) <= 1, `profile sheet reaches the bottom edge (${vvFit.full} / ${vvFit.h})`);
      check(Math.abs(vvFit.short - (vvFit.h - 250)) <= 1 && Math.abs(vvFit.back - vvFit.h) <= 1, `profile sheet follows --vv-height (${JSON.stringify(vvFit)})`);
    }
    await shot(page, `${dev}-07-profile`);
    await dumpRects(page, 'profile', ['.pfs-hero', '.pfs-av', '.pfs-name', '.pfs-h', '.pfs-badges', '.cosmetic-country-badge', '.pfs-acts', '.pfs-sec', '.pfs-group', '.pfs-row', '.pfs-foot', '.pfs-sheet', '.pfs-form', '.pfs-cb']);
    // Mutual servers sub-page and back.
    if (await tapSel('[data-testid="profile-row-servers"]')) {
      const sub = await waitFor(page, 'servers page', () => { const s = document.querySelector('[data-testid="profile-sheet"]'); const t = s && s.textContent; return { ok: !!t && /Oyun Gecesi/.test(t) && /Kampüs/.test(t) }; }, null, 2500).then(() => true, () => false);
      check(sub, 'Ortak sunucular opens the list');
      await tapSel('[data-testid="profile-sub-back"]');
      await sleep(400);
    }
    // ⋯ menu.
    await tapSel('[data-testid="profile-more"]');
    const pm = await waitFor(page, 'profile menu', () => { const m = document.querySelector('[data-testid="profile-menu"]'); return { ok: !!m, items: m ? [...m.querySelectorAll('[role="menuitem"]')].map((x) => x.textContent.trim()) : [], ios: m && m.classList.contains('g-action-menu--ios'), on: document.querySelector('[data-testid="profile-more"]').classList.contains('is-on') }; }, null, 3000).catch(() => ({ ok: false, items: [] }));
    check(JSON.stringify(pm.items) === JSON.stringify(['Profili paylaş', 'Kullanıcı adını kopyala', 'Takma ad ver', 'Şikayet et', 'Engelle']), `profile ⋯ menu items (${JSON.stringify(pm.items)})`);
    check(pm.ios && pm.on, 'menu uses the iOS style and ⋯ shows pressed');
    await sleep(350);
    await shot(page, `${dev}-08-profile-menu`);
    await dumpRects(page, 'menu', ['[data-testid="profile-menu"]', '[data-testid="profile-menu"] [role="menuitem"]']);
    // Report from the menu → #30 sheet.
    await tapSel('[data-testid="profile-menu"] [role="menuitem"]', 'Şikayet et');
    const rs = await waitFor(page, 'report sheet', () => { const s = document.querySelector('[data-testid="report-sheet"]'); return { ok: !!s, txt: s && s.textContent }; }, null, 3000).catch(() => ({ ok: false }));
    check(rs.ok && /Ayşe'yi neden şikayet ediyorsun\?/.test(rs.txt) && /Ayşe kimin şikayet ettiğini görmez\./.test(rs.txt), 'report sheet asks "Ayşe\'yi neden şikayet ediyorsun?"');
    const reasons = await page.evaluate(() => [...document.querySelectorAll('[data-testid="report-sheet"] [role="radio"]')].map((x) => `${x.textContent.trim()}${x.getAttribute('aria-checked') === 'true' ? '*' : ''}`));
    check(JSON.stringify(reasons) === JSON.stringify(['Taciz veya zorbalık*', 'Nefret söylemi', 'Tehdit', 'Spam veya dolandırıcılık', 'Başkasını taklit ediyor', 'Cinsel içerik', 'Kişisel bilgilerimi paylaştı', 'Başka bir şey']), `eight reasons, first picked (${JSON.stringify(reasons)})`);
    const rf = await page.evaluate(() => document.activeElement && document.activeElement.tagName);
    check(rf !== 'TEXTAREA', 'report sheet does not pop the keyboard');
    await sleep(400);
    await shot(page, `${dev}-09-report`);
    await dumpRects(page, 'report', ['[data-testid="report-sheet"]', '.pfs-grab', '.pfs-nav', '.rps-head', '.rps-head .av', '.rps-head .ttl', '.rps-head .sub', '.pfs-sec', '.pfs-group', '.pfs-row', '.rps-field']);
    await tapSel('[data-testid="report-reason-spam"]');
    await sleep(150);
    const picked = await page.evaluate(() => document.querySelector('[data-testid="report-reason-spam"]').getAttribute('aria-checked'));
    check(picked === 'true', 'tapping a reason picks it');
    const reports0 = state.events.filter((e) => e.kind === 'report').length;
    await tapSel('[data-testid="report-submit"]');
    const done = await waitFor(page, 'report done', () => { const s = document.querySelector('[data-testid="report-sheet"]'); const a = document.querySelector('[data-testid="report-block-offer"]'); return { ok: !!s && /Şikayetin alındı/.test(s.textContent) && !!a, alert: a && a.textContent }; }, null, 4000).catch(() => ({ ok: false }));
    check(state.events.filter((e) => e.kind === 'report').length === reports0 + 1, 'Gönder posts the report');
    check(done.ok && /Bu kişiyi engellemek ister misin\?/.test(done.alert) && /Şimdi değil/.test(done.alert), `done sheet + "Bu kişiyi engellemek ister misin?" (${done.alert})`);
    await sleep(450);
    await shot(page, `${dev}-10-report-block`);
    await dumpRects(page, 'done', ['[data-testid="report-sheet"]', '.pfs-nav', '.rps-done', '.rps-done .ck', '.rps-done h3', '.rps-done p', '.rps-alert', '.rps-alert .bd', '.rps-alert .bt']);
    const blocks0 = state.events.filter((e) => e.kind === 'block').length;
    await tapSel('[data-testid="report-block-confirm"]');
    await sleep(700);
    check(state.events.filter((e) => e.kind === 'block').length === blocks0 + 1, 'Engelle in the alert blocks');
    const after = await page.evaluate(() => ({ alert: !!document.querySelector('[data-testid="report-block-offer"]'), done: !!document.querySelector('[data-testid="report-done"]') }));
    check(!after.alert && after.done, 'alert closes, the done sheet stays');
    await tapSel('[data-testid="report-done"]');
    await sleep(500);
    const unb = await page.evaluate(() => [...document.querySelectorAll('[data-testid="profile-safety"] .pfs-row')].map((x) => x.textContent.trim()));
    check(unb.some((x) => /engelini kaldır/.test(x)), `profile now offers "Ayşe'nin engelini kaldır" (${JSON.stringify(unb)})`);
    // The report overlay fades out (0.2 s, slower on the iPad runner); wait until it is gone.
    await waitFor(page, 'report overlay gone', () => ({ ok: !document.querySelector('[data-testid="report-overlay"]') }), null, 3000).catch(() => {});
    const hit = await page.evaluate(() => { const b = document.querySelector('[data-testid="profile-close"]'); const r = b.getBoundingClientRect(); const h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); if (b.contains(h)) return 'ok'; const path = []; for (let e = h; e && path.length < 6; e = e.parentElement) path.push(`${e.tagName.toLowerCase()}.${String(e.className || '').split(' ').join('.')}${e.dataset && e.dataset.testid ? `[${e.dataset.testid}]` : ''}`); return path.join(' < ').slice(0, 300); });
    check(hit === 'ok', `close button is not covered (${hit})`);
    await tapSel('[data-testid="profile-close"]');
    await sleep(900);
    check(await page.evaluate(() => !document.querySelector('[data-testid="profile-sheet"]')), 'close button dismisses the profile');
  } else problems.push(`${dev}: profile sheet did not open`);

  } catch (err) {
    await shot(page, `${dev}-fail`).catch(() => {});
    problems.push(`${dev}: ${err && err.message ? err.message : err}`);
  }
  if (errors.length) problems.push(`${dev}: page errors: ${errors.join(' | ')}`);
  await ctx.close();
  return problems;
}

(async () => {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) { console.error(`[e2e-msg] FAIL no ${DIST}/index.html (build it first, see the header)`); process.exit(1); }
  const { server, io, port } = await startServer();
  const base = `http://127.0.0.1:${port}`;
  const browser = await pw.chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--lang=tr-TR', '--font-render-hinting=none'] });
  const problems = [];
  try {
    for (const dev of DEVICES) {
      try { problems.push(...await runDevice(browser, base, dev)); } catch (err) { problems.push(`${dev}: ${err && err.stack ? err.stack.split('\n').slice(0, 3).join(' ') : err}`); }
    }
    if (DEVICES.includes('desktop') && process.env.DESCALL_E2E_LATE_SCROLL !== '0') {
      try { problems.push(...await runDevice(browser, base, 'desktop', { lateScroll: true })); } catch (err) { problems.push(`desktop (late scroll event): ${err && err.stack ? err.stack.split('\n').slice(0, 3).join(' ') : err}`); }
    }
  } finally {
    await browser.close().catch(() => {});
    io.close(); server.close();
  }
  if (problems.length) { console.error(`[e2e-msg] FAIL ${problems.length} problem(s):\n  - ${problems.join('\n  - ')}`); process.exit(1); }
  log('OK');
  process.exit(0);
})().catch((err) => { console.error('[e2e-msg] FAIL', err && err.stack ? err.stack : err); process.exit(1); });
