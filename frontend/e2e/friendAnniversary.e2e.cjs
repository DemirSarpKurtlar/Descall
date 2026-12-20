'use strict';

/**
 * Arkadaşlık yıl dönümü e2e (owner pick draft A "Sohbet içi anı kartı",
 * docs/design/friend-anniversary/draft-a.*).
 *
 * The built dist plus an in-process mock API + Socket.IO server on 127.0.0.1 (same harness as
 * storiesRings.e2e.cjs), every other URL aborted. Today Deniz (me) and Ayşe are friends for 1 year,
 * Zeynep for 1 month. Checks per device:
 *   - DM list chips "1 yıl" (Ayşe) and "1 ay" (Zeynep), none on Mert;
 *   - Ayşe's chat: header chip, the card right after "Bugün" (1 yıl, title, since line, 4 stats on
 *     desktop / 3 on the phone, first message, Kutla / Hikâyende paylaş / ...), the Kutla token drawn
 *     as "Deniz yıl dönümünüzü kutladı" + "Nice yıllara · HH:MM";
 *   - Kutla sends ":ds-anniv-y1:" over dm:send and the button turns into "Kutladın";
 *   - the socket notice "friend:anniversary" shows the 09:00 card ("Ayşe ile 1 yıl", Sohbeti aç / Sonra);
 *   - the "..." menu (Bugün gizle hides the card for today);
 *   - Ayarlar > Bildirimler: the anniversary section (6 rows, seg, hover preview) and a PUT on toggle;
 *   - the hover card / profile line "19 Aralık 2025'ten beri arkadaşsınız";
 *   - ready:false (before the migration): switches disabled, note shown.
 * DESCALL_E2E_SHOTS=../docs/design/friend-anniversary writes built-*.png.
 *
 * Run from frontend/:
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir dist-e2e
 *   node e2e/friendAnniversary.e2e.cjs
 * Env: PLAYWRIGHT_CORE, CHROME_PATH, DESCALL_E2E_DIST, DESCALL_E2E_SHOTS, DESCALL_E2E_DEVICES
 *      (desktop,desktop-light,iphone,iphone-light,notready), DESCALL_E2E_PORT.
 * Prints "[e2e-fan] OK" and exits 0, or "[e2e-fan] FAIL <reason>" and exits 1.
 */

const fs = require('fs');
const path = require('path');
const http = require('http');

const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const { Server } = require(require.resolve('socket.io', { paths: [path.join(__dirname, '../backend/node_modules'), __dirname] }));

const DIST = process.env.DESCALL_E2E_DIST || path.join(__dirname, '../dist-e2e');
const PORT = Number(process.env.DESCALL_E2E_PORT || 5361);
const SHOTS = process.env.DESCALL_E2E_SHOTS || '';
const DEVICES = (process.env.DESCALL_E2E_DEVICES || 'desktop,desktop-light,iphone,iphone-light,notready').split(',').map((s) => s.trim()).filter(Boolean);
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const log = (...a) => console.log('[e2e-fan]', ...a);

// Istanbul "today" and the friendship start days.
const IST = 3 * 3600000;
const istDay = (ms) => new Date(ms + IST).toISOString().slice(0, 10);
const TODAY = istDay(Date.now());
const [TY, TM, TD] = TODAY.split('-').map(Number);
const pad = (n) => String(n).padStart(2, '0');
const AYSE_SINCE = `${TY - 1}-${pad(TM)}-${pad(TD)}`;
const prevMonth = TM === 1 ? { y: TY - 1, m: 12 } : { y: TY, m: TM - 1 };
const ZEYNEP_SINCE = `${prevMonth.y}-${pad(prevMonth.m)}-${pad(Math.min(TD, new Date(Date.UTC(prevMonth.y, prevMonth.m, 0)).getUTCDate()))}`;
const istAt = (day, hh, mm) => new Date(Date.parse(`${day}T${pad(hh)}:${pad(mm)}:00Z`) - IST).toISOString();
const YESTERDAY = istDay(Date.now() - 86400000);

const ME = { id: '00000000-0000-4000-8000-0000000000d1', username: 'deniz', displayName: 'Deniz', display_name: 'Deniz', birthDate: '2000-05-05', emailVerified: true, language: 'tr', blockedUsers: [], status: 'online', avatarUrl: null };
const mk = (n, username, displayName, extra = {}) => ({ id: `00000000-0000-4000-8000-00000000d0${n}`, username, displayName, display_name: displayName, status: 'online', avatarUrl: null, createdAt: '2025-02-22T10:00:00.000Z', ...extra });
const AYSE = mk(1, 'ayse', 'Ayşe');
const MERT = mk(2, 'mert', 'Mert');
const ZEYNEP = mk(3, 'zeynep', 'Zeynep');
const CAN = mk(4, 'can', 'Can');
const ELIF = mk(5, 'elif', 'Elif');
const BURAK = mk(6, 'burak', 'Burak');
const FRIENDS = [AYSE, MERT, ZEYNEP, CAN, ELIF, BURAK];
const pub = (u) => ({ id: u.id, username: u.username, displayName: u.displayName, avatarUrl: u.avatarUrl });

let READY = true;
let CELEBRATED = false;
const sent = [];
const puts = [];
let SETTINGS = { cards: true, which: 'year', notify: true, stats: true, firstMessage: true, profileLine: true };

function detail(peer) {
  const since = peer === AYSE.id ? AYSE_SINCE : peer === ZEYNEP.id ? ZEYNEP_SINCE : '2024-03-02';
  const isAyse = peer === AYSE.id;
  const isZeynep = peer === ZEYNEP.id;
  const today = isAyse
    ? {
      key: 'y1', kind: 'year', n: 1, celebrated: CELEBRATED, statsHidden: false, firstHidden: false,
      stats: { messages: 4812, voiceSeconds: 63 * 3600, longestStreak: 31, sharedServers: 3 },
      first: { id: 'm-first', fromId: AYSE.id, at: istAt(AYSE_SINCE, 21, 14), kind: 'text', text: 'Selam, sunucudaki gün batımı fotoğrafı senin miydi?' },
    }
    : isZeynep ? { key: 'm1', kind: 'month', n: 1, celebrated: false, statsHidden: false, firstHidden: false, stats: { messages: 212, voiceSeconds: 5 * 3600, longestStreak: 9, sharedServers: 1 }, first: null } : null;
  const elapsed = isAyse ? { years: 1, months: 0, total: 12 } : isZeynep ? { years: 0, months: 1, total: 1 } : { years: 2, months: 9, total: 33 };
  const next = isAyse ? { kind: 'year', n: 2, key: 'y2' } : isZeynep ? { kind: 'month', n: 6, key: 'm6' } : { kind: 'year', n: 3, key: 'y3' };
  return { ready: READY, peerId: peer, day: TODAY, since, elapsed, next, profileLine: true, today };
}

function dmMessages(peer) {
  if (peer !== AYSE.id) return [];
  const m = (i, from, to, text, at) => ({ id: `fan-d-${i}`, from: pub(from), to: { id: to.id }, text, mediaUrl: null, mediaType: null, timestamp: at, deliveredAt: at, readAt: null, editHistory: [], reactions: [] });
  return [
    m(1, AYSE, ME, 'İyi geceler, yarın konuşuruz.', istAt(YESTERDAY, 23, 12)),
    m(2, ME, AYSE, ':ds-anniv-y1:', istAt(TODAY, 18, 46)),
    m(3, AYSE, ME, 'Bir yıl olmuş, inanamıyorum. Nice yıllara.', istAt(TODAY, 18, 47)),
  ];
}

function api(p, method, body) {
  if (/\/auth\/me$/.test(p)) return { user: ME };
  if (/\/auth\/users\/[^/]+$/.test(p)) {
    const id = p.split('/').pop();
    const u = FRIENDS.find((f) => f.id === id) || ME;
    return { user: { ...u, bio: 'Gece oyunları ve kod.' } };
  }
  if (/\/api\/friend-anniversary\/today$/.test(p)) {
    if (!READY) return { ready: false, day: TODAY, items: [] };
    return { ready: true, day: TODAY, items: [{ peerId: AYSE.id, key: 'y1', kind: 'year', n: 1 }, { peerId: ZEYNEP.id, key: 'm1', kind: 'month', n: 1 }] };
  }
  if (/\/api\/friend-anniversary\/settings$/.test(p)) {
    if (method === 'PUT') {
      puts.push(body);
      if (!READY) return { __status: 503, ok: false, error: 'not_ready', code: 'not_ready' };
      SETTINGS = { ...SETTINGS, ...(body || {}) };
      return { ready: true, ...SETTINGS };
    }
    return { ready: READY, ...SETTINGS };
  }
  if (/\/api\/friend-anniversary\/[^/]+$/.test(p)) {
    const id = p.split('/').pop();
    if (!FRIENDS.some((f) => f.id === id)) return { __status: 404, ok: false, error: 'not_found', code: 'not_found' };
    return detail(id);
  }
  if (/\/api\/stories\/feed$/.test(p)) return { ready: false };
  if (/\/friends\/mutual\//.test(p)) return { mutualFriends: [], mutualServers: [] };
  if (/\/promo\/popup$/.test(p)) return { popup: null };
  if (/\/dm\/[^/]+\/messages$/.test(p)) {
    const peer = p.split('/').slice(-2, -1)[0];
    return { withUserId: peer, messages: dmMessages(peer), hasMore: false };
  }
  if (/\/dm\/previews$/.test(p)) {
    const prev = {}; const act = {};
    const LAST = ["Moda'daki fotoğrafı gördün mü?", 'Akşam 21:00 gibi girerim', 'Yarın görüşürüz', 'Sesli odaya geliyor musun?', 'Oyuna giriyorum, sonra yazarım', 'Tamamdır, haber ver'];
    FRIENDS.forEach((f, i) => { prev[f.id] = LAST[i]; act[f.id] = new Date(Date.now() - (5 + i * 40) * 60000).toISOString(); });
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
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      let body = null;
      try { body = raw ? JSON.parse(raw) : null; } catch { body = null; }
      const out = api(url.pathname, req.method, body);
      const status = out && out.__status ? out.__status : 200;
      if (out && out.__status) delete out.__status;
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(out));
    });
    return undefined;
  }
  res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
  return fs.createReadStream(path.join(DIST, 'index.html')).pipe(res);
}
let IO = null;
function startServer() {
  const server = http.createServer(serve);
  const io = new Server(server, { cors: { origin: '*' } });
  IO = io;
  io.on('connection', (socket) => {
    socket.emit('connected', { user: ME, message: 'ok' });
    const LAST = ["Moda'daki fotoğrafı gördün mü?", 'Akşam 21:00 gibi girerim', 'Yarın görüşürüz', 'Sesli odaya geliyor musun?', 'Oyuna giriyorum, sonra yazarım', 'Tamamdır, haber ver'];
    socket.emit('friend:list', FRIENDS.map((f, i) => ({ ...f, lastMessage: LAST[i], lastActivity: new Date(Date.now() - (5 + i * 40) * 60000).toISOString() })));
    socket.emit('friend:requests', []);
    socket.emit('users:update', [ME, ...FRIENDS].map((u) => ({ ...pub(u), status: 'online' })));
    socket.on('app:ping', (ack) => { if (typeof ack === 'function') ack(Date.now()); });
    socket.on('dm:send', (p = {}) => {
      sent.push(p);
      if (typeof p.text === 'string' && /^:ds-anniv-/.test(p.text)) CELEBRATED = true;
    });
  });
  return new Promise((resolve) => server.listen(PORT, '127.0.0.1', () => resolve({ server, io, port: server.address().port })));
}

const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const DEV = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, light: false },
  'desktop-light': { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, light: true },
  iphone: { viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: IPHONE_UA, light: false },
  'iphone-light': { viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: IPHONE_UA, light: true },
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
async function shot(page, name) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `built-${name}.png`) });
}
async function dismissBanner(page) {
  await page.evaluate(() => { const b = document.querySelector('.app-notif-banner'); const btns = b ? b.querySelectorAll('button') : []; if (btns.length) btns[btns.length - 1].click(); });
  await sleep(300);
}
const chipOf = (name) => {
  const rows = [...document.querySelectorAll('.dm-item, [data-conv-key], .conv-row, .dnav-row')].filter((r) => r.getBoundingClientRect().width > 0 && (r.textContent || '').includes(name));
  const c = rows.map((r) => r.querySelector('[data-testid="fan-chip"]')).find(Boolean);
  return c ? c.textContent.trim() : '';
};

async function runDevice(browser, base, dev) {
  const d = DEV[dev];
  READY = !d.notReady;
  CELEBRATED = false;
  SETTINGS = { cards: true, which: 'year', notify: true, stats: true, firstMessage: true, profileLine: true };
  const ctx = await browser.newContext({ viewport: d.viewport, deviceScaleFactor: d.deviceScaleFactor, isMobile: d.isMobile, hasTouch: d.hasTouch, ...(d.userAgent ? { userAgent: d.userAgent } : {}), locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: d.light ? 'light' : 'dark' });
  await ctx.route('**/*', (r) => {
    const u = r.request().url();
    if (/^(data|blob):/.test(u) || u.startsWith(base)) return r.continue();
    return r.abort();
  });
  await ctx.addInitScript(([api, me, light, phone]) => {
    window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
    window.__fanStory = [];
    window.addEventListener('descall:story-share', (e) => window.__fanStory.push(e.detail));
    if (!sessionStorage.getItem('fan-init')) {
      sessionStorage.setItem('fan-init', '1');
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
  const problems = [];
  const check = (cond, msg) => { if (!cond) problems.push(`${dev}: ${msg}`); else log(`${dev}: ok - ${msg}`); };

  try {
    await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitFor(page, `${dev} chat list`, () => ({ ok: [...document.querySelectorAll('.dm-name, .dnav-nm-t, b')].some((e) => e.textContent.trim().startsWith('Ayşe') && e.getBoundingClientRect().width > 0) }), null, 30000);
    await waitFor(page, `${dev} splash gone`, () => ({ ok: !document.getElementById('boot-splash') }), null, 15000);
    await dismissBanner(page);

    if (d.notReady) {
      await sleep(1200);
      const n = await page.evaluate(() => document.querySelectorAll('[data-testid="fan-chip"]').length);
      check(n === 0, `ready:false = no chips (${n})`);
      await page.goto(base + '/direct/ayse', { waitUntil: 'domcontentloaded' });
      await sleep(2500);
      const cards = await page.evaluate(() => document.querySelectorAll('[data-testid="fan-card"]').length);
      check(cards === 0, `ready:false today list = no card (${cards})`);
      // Under load the first navigation can land on home before the router settles: try twice.
      for (let i = 0; i < 2; i += 1) {
        await page.goto(base + '/settings/notifications', { waitUntil: 'domcontentloaded' });
        const seen = await waitFor(page, 'settings open', () => ({ ok: !!document.querySelector('[data-testid="fan-settings"]') }), null, 20000).catch(() => null);
        if (seen) break;
      }
      const st = await waitFor(page, 'settings', () => {
        const s = document.querySelector('[data-testid="fan-settings"]');
        return { ok: !!(s && s.querySelector('.fan-set-note')), disabled: s ? [...s.querySelectorAll('.fan-tog')].every((b) => b.disabled) : false, note: s ? !!s.querySelector('.fan-set-note') : false };
      }, null, 20000);
      check(st.disabled && st.note, `ready:false = switches disabled + note (${JSON.stringify(st)})`);
      await ctx.close();
      return problems;
    }

    // --- DM list chips
    const chips = await waitFor(page, 'list chips', (fn) => {
      const f = new Function(`return (${fn})`)();
      const r = { ayse: f('Ayşe'), zeynep: f('Zeynep'), mert: f('Mert') };
      return { ok: r.ayse && r.zeynep, ...r };
    }, chipOf.toString(), 15000).catch((e) => ({ ok: false, err: e.message }));
    check(chips.ayse === '1 yıl' && chips.zeynep === '1 ay' && !chips.mert, `list chips Ayşe "${chips.ayse}", Zeynep "${chips.zeynep}", Mert "${chips.mert || ''}"`);

    // --- open Ayşe's chat
    await page.goto(base + '/direct/ayse', { waitUntil: 'domcontentloaded' });
    const card = await waitFor(page, 'card', () => {
      const c = document.querySelector('[data-testid="fan-card"]');
      if (!c) return { ok: false };
      const prev = c.previousElementSibling;
      return {
        ok: true,
        afterToday: !!(prev && prev.classList.contains('message-day-sep') && /Bugün/.test(prev.textContent)),
        big: (c.querySelector('.fan-big') || {}).textContent,
        title: (c.querySelector('.fan-h3') || {}).textContent,
        since: (c.querySelector('.fan-s') || {}).textContent,
        stats: [...c.querySelectorAll('.fan-stat')].map((s) => s.textContent.replace(/\s+/g, ' ').trim()),
        first: (c.querySelector('.fan-first') || {}).textContent,
      };
    }, null, 20000);
    check(card.afterToday, 'card sits right after the "Bugün" separator');
    check(card.big === '1 yıl' && card.title === 'Ayşe ile arkadaşlığınız bugün 1 yaşında', `card head "${card.big}" / "${card.title}"`);
    check(/'ten beri|'den beri|'dan beri|'tan beri/.test(card.since || ''), `since line "${card.since}"`);
    check(card.stats.length === (d.isMobile ? 3 : 4) && /4\.812/.test(card.stats[0]), `stats ${JSON.stringify(card.stats)}`);
    check(/Selam, sunucudaki gün batımı/.test(card.first || ''), 'first message shown');
    const head = await page.evaluate(() => { const c = document.querySelector('.panel-header [data-testid="fan-chip"]'); return c ? c.textContent.trim() : ''; });
    check(head === '1 yıl', `header chip "${head}"`);
    const sentRow = await page.evaluate(() => { const r = document.querySelector('[data-testid="fan-sent"]'); return r ? r.textContent.replace(/\s+/g, ' ').trim() : ''; });
    check(/Deniz yıl dönümünüzü kutladı/.test(sentRow) && /Nice yıllara · 18:46/.test(sentRow), `token row "${sentRow}"`);
    const tokenText = await page.evaluate(() => document.body.innerText.includes(':ds-anniv-'));
    check(!tokenText, 'the raw token is never shown');

    // --- the 09:00 notice
    IO.emit('friend:anniversary', { peerId: AYSE.id, key: 'y1', kind: 'year', n: 1, day: TODAY, at: istAt(TODAY, 9, 0) });
    const ntf = await waitFor(page, 'notice', () => {
      const n = document.querySelector('[data-testid="fan-notice"]');
      return { ok: !!n, text: n ? n.textContent.replace(/\s+/g, ' ').trim() : '' };
    }, null, 8000).catch(() => ({ ok: false, text: '' }));
    check(/Ayşe ile 1 yıl/.test(ntf.text) && /Kutlamak ister misin\?/.test(ntf.text) && /09:00/.test(ntf.text), `notice "${ntf.text}"`);
    await page.evaluate(() => { const c = document.querySelector('[data-testid="fan-card"]'); if (c) c.scrollIntoView({ block: 'center' }); });
    await sleep(500);
    await shot(page, `chat-${dev}`);
    // Sonra closes it.
    await page.evaluate(() => { const n = document.querySelector('[data-testid="fan-notice"]'); const b = n && n.querySelectorAll('button')[1]; if (b) b.click(); });
    await sleep(300);
    check(!(await page.$('[data-testid="fan-notice"]')), '"Sonra" closes the notice');

    // --- story share event
    await page.click('[data-testid="fan-share"]');
    await sleep(300);
    const ev = await page.evaluate(() => window.__fanStory.slice(-1)[0] || null);
    check(ev && ev.kind === 'anniversary' && ev.peerId === AYSE.id && ev.key === 'y1', `share dispatches the anniversary story (${JSON.stringify(ev)})`);
    const win = await waitFor(page, 'story window', () => ({ ok: !!document.querySelector('.sts-win') }), null, 8000).catch(() => ({ ok: false }));
    check(win.ok, 'story share window opens');
    if (win.ok) {
      await sleep(1200);
      await shot(page, `story-${dev}`);
      await page.keyboard.press('Escape');
      await sleep(400);
    }

    // --- Kutla
    await page.click('[data-testid="fan-celebrate"]');
    await sleep(500);
    const after = await page.evaluate(() => { const b = document.querySelector('[data-testid="fan-celebrate"]'); return b ? { text: b.textContent.trim(), disabled: b.disabled } : null; });
    check(sent.some((p) => p.toUserId === AYSE.id && p.text === ':ds-anniv-y1:'), 'Kutla sends :ds-anniv-y1: over dm:send');
    check(after && after.text === 'Kutladın' && after.disabled, `button after Kutla ${JSON.stringify(after)}`);

    // --- "..." menu: Bugün gizle (desktop)
    if (!d.isMobile) {
      await page.click('[data-testid="fan-more"]');
      const menu = await waitFor(page, 'menu', () => {
        const m = document.querySelector('.ctxm');
        return { ok: !!m, text: m ? m.textContent.replace(/\s+/g, ' ').trim() : '' };
      }, null, 5000).catch(() => ({ ok: false, text: '' }));
      check(/Bugün gizle/.test(menu.text) && /Yıl dönümü ayarları/.test(menu.text), `menu "${menu.text}"`);
      if (menu.ok) {
        await shot(page, `menu-${dev}`);
        const clicked = await page.evaluate(() => { const r = [...document.querySelectorAll('.ctxm [role="menuitem"], .ctxm button')].find((b) => /Bugün gizle/.test(b.textContent)); if (r) r.click(); return r ? r.tagName + ':' + r.textContent.trim() : null; });
        const gone = await waitFor(page, 'card hidden', () => ({ ok: !document.querySelector('[data-testid="fan-card"]') }), null, 4000).catch(() => null);
        const why = gone ? '' : JSON.stringify(await page.evaluate(() => ({ menu: !!document.querySelector('.ctxm'), keys: Object.keys(localStorage).filter((k) => /anniv|fan/i.test(k)) })));
        check(!!gone, `Bugün gizle hides the card (clicked ${clicked}) ${why}`);
      }
    }

    // --- profile line
    if (d.isMobile) {
      await page.evaluate(() => { const t = document.querySelector('.header-title-block'); if (t) t.click(); });
      const line = await waitFor(page, 'profile line', () => {
        const s = document.querySelector('[data-testid="fan-since"]');
        return { ok: !!s, text: s ? s.textContent.replace(/\s+/g, ' ').trim() : '' };
      }, null, 10000).catch(() => ({ ok: false, text: '' }));
      check(/beri arkadaşsınız/.test(line.text) && /yalnızca ikiniz görürsünüz/.test(line.text), `profile line "${line.text}"`);
      await sleep(700);
      await shot(page, `profile-${dev}`);
    } else {
      const box = await page.evaluate(() => {
        const n = [...document.querySelectorAll('.message-author, .message-username, .msg-author, .message-header b, .message-header span')].find((e) => e.textContent.trim() === 'Ayşe' && e.getBoundingClientRect().width > 0);
        if (!n) return null;
        const r = n.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      });
      if (box) {
        const readLine = (ms) => waitFor(page, 'hover line', () => {
          const s = document.querySelector('.user-hover-card [data-testid="fan-since"]');
          return { ok: !!s, text: s ? s.textContent.replace(/\s+/g, ' ').trim() : '' };
        }, null, ms).catch(() => ({ ok: false, text: '' }));
        // The app's hover card opens on a real pointer path; a single jump can be missed under load.
        let line = { ok: false, text: '' };
        for (let i = 0; i < 3 && !line.ok; i += 1) {
          await page.mouse.move(box.x - 40, box.y + 30);
          await page.mouse.move(box.x, box.y, { steps: 8 });
          line = await readLine(i < 2 ? 4000 : 8000);
        }
        const hcWhy = line.ok ? '' : JSON.stringify(await page.evaluate(() => ({ card: !!document.querySelector('.user-hover-card') })));
        check(/beri arkadaşsınız/.test(line.text) && /sıradaki: 2 yıl/.test(line.text), `hover line "${line.text}" ${hcWhy}`);
        if (line.ok) await shot(page, `hover-${dev}`);
        await page.mouse.move(5, 5);
      } else {
        check(false, 'hover target for Ayşe not found');
      }
    }

    // --- settings
    await page.goto(base + '/settings/notifications', { waitUntil: 'domcontentloaded' });
    const st = await waitFor(page, 'settings', () => {
      const s = document.querySelector('[data-testid="fan-settings"]');
      if (!s || s.querySelector('.fan-tog').disabled) return { ok: false };
      return { ok: true, rows: s.querySelectorAll('.fan-lrow').length, seg: [...s.querySelectorAll('.fan-seg button')].map((b) => `${b.textContent}${b.getAttribute('aria-checked') === 'true' ? '*' : ''}`), preview: !!s.querySelector('.fan-hc [data-testid="fan-since"]') };
    }, null, 20000);
    check(st.rows === 6 && st.seg.join('|') === '1 ay|6 ay|Her yıl*', `settings rows ${st.rows}, seg ${st.seg.join('|')}`);
    if (!d.isMobile) check(st.preview, 'hover card preview with the since line');
    await page.evaluate(() => { const s = document.querySelector('[data-testid="fan-settings"]'); if (s) s.scrollIntoView({ block: 'start' }); });
    await waitFor(page, 'splash gone', () => ({ ok: !document.getElementById('boot-splash') }), null, 8000).catch(() => null);
    await sleep(600);
    await shot(page, `settings-${dev}`);
    await page.evaluate(() => { const b = document.querySelectorAll('[data-testid="fan-settings"] .fan-tog')[1]; if (b) b.click(); });
    await sleep(500);
    check(puts.some((b) => b && b.notify === false), 'toggling "Sabah bildirimi" PUTs notify:false');

    check(!errors.length, `no page errors (${errors.join(' | ')})`);
  } catch (err) {
    problems.push(`${dev}: ${err.message}`);
    try { await shot(page, `fail-${dev}`); } catch { /* ignore */ }
  }
  await ctx.close();
  return problems;
}

(async () => {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) {
    console.log(`[e2e-fan] FAIL no build at ${DIST}`);
    process.exit(1);
  }
  const { server } = await startServer();
  const base = `http://127.0.0.1:${PORT}`;
  const browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-gpu', '--font-render-hinting=none'] });
  const problems = [];
  try {
    for (const dev of DEVICES) problems.push(...(await runDevice(browser, base, dev)));
  } finally {
    await browser.close();
    server.close();
  }
  if (problems.length) {
    console.log(`[e2e-fan] FAIL ${problems.join('; ')}`);
    process.exit(1);
  }
  console.log('[e2e-fan] OK');
  process.exit(0);
})();
