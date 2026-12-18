'use strict';

/**
 * In-app stories, core e2e (owner pick draft B "Tam ekran", docs/design/in-app-stories/draft-b-*.png).
 *
 * The built dist plus an in-process mock API + Socket.IO server on 127.0.0.1 (same harness as
 * typingStrip.e2e.cjs), every other URL aborted. Feed: Ayşe (2 unseen), Mert and Can (1 unseen),
 * Zeynep (seen), Elif (muted); I have no story ("+"). Checks per device:
 *   - the strip: "HİKÂYELER · 3 yeni" (desktop) / phone balloons, own balloon first ("Hikâyen" +),
 *     unseen before seen, muted last;
 *   - rings on DM rows (gradient for unseen, grey for seen, none for people without a story),
 *     the DM header ring + "Çevrimiçi · yeni hikâye", the hover card ring + "2 yeni hikâye",
 *     the profile sheet ring + "Hikâyeyi gör", the friends page rows, the own panel "+" and
 *     "Hikâye ekle";
 *   - a ring click dispatches descall:story-view { userId } and never opens the chat;
 *   - DM row right click: "Hikâyeyi aç · 2 yeni" + "Hikâyelerini sessize al" -> PUT /mutes, toast
 *     "Ayşe'nin hikâyeleri sessize alındı" with Geri al (-> DELETE /mutes);
 *   - DM story reply card ("Ayşe'nin hikâyesine yanıt verdin", mini story, "Fotoğraf · 07:21") and a
 *     reaction-only DM drawn as its card (no empty bubble);
 *   - Ayarlar > Gizlilik > Hikâyeler card + "Başkaları ne görüyor" rows, hide picker, replies seg;
 *   - feed ready:false: no strip, no ring, no "+".
 * DESCALL_E2E_SHOTS=../docs/design/in-app-stories writes built-b-rings-*.png / built-b-settings-*.png.
 *
 * Run from frontend/:
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir dist-e2e
 *   node e2e/storiesRings.e2e.cjs
 * Env: PLAYWRIGHT_CORE, CHROME_PATH, DESCALL_E2E_DIST, DESCALL_E2E_SHOTS, DESCALL_E2E_DEVICES
 *      (desktop,desktop-light,iphone,notready), DESCALL_E2E_PORT.
 * Prints "[e2e-stories] OK" and exits 0, or "[e2e-stories] FAIL <reason>" and exits 1.
 */

const fs = require('fs');
const path = require('path');
const http = require('http');

const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const { Server } = require(require.resolve('socket.io', { paths: [path.join(__dirname, '../backend/node_modules'), __dirname] }));

const DIST = process.env.DESCALL_E2E_DIST || path.join(__dirname, '../dist-e2e');
const PORT = Number(process.env.DESCALL_E2E_PORT || 5361);
const SHOTS = process.env.DESCALL_E2E_SHOTS || '';
const DEVICES = (process.env.DESCALL_E2E_DEVICES || 'desktop,desktop-light,iphone,notready').split(',').map((s) => s.trim()).filter(Boolean);
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const log = (...a) => console.log('[e2e-stories]', ...a);

const photo = (a, b) => `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="64" height="64" fill="url(#g)"/><circle cx="32" cy="25" r="11" fill="rgba(255,255,255,.82)"/><path d="M12 64c2-13 10-20 20-20s18 7 20 20z" fill="rgba(255,255,255,.82)"/></svg>`
)}`;
const scene = `data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 160"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#3e4c95"/><stop offset=".6" stop-color="#f29a6a"/><stop offset="1" stop-color="#2a2140"/></linearGradient></defs><rect width="90" height="160" fill="url(#s)"/><circle cx="45" cy="98" r="16" fill="#ffd27a"/></svg>')}`;

const ME = { id: '00000000-0000-4000-8000-0000000000f1', username: 'deniz', displayName: 'Deniz', display_name: 'Deniz', birthDate: '2000-05-05', emailVerified: true, language: 'tr', blockedUsers: [], status: 'online', avatarUrl: photo('#ffb07a', '#c25a3a') };
const mk = (n, username, displayName, a, b) => ({ id: `00000000-0000-4000-8000-00000000f0${n}`, username, displayName, display_name: displayName, status: 'online', avatarUrl: photo(a, b), createdAt: '2025-02-22T10:00:00.000Z' });
const AYSE = mk(1, 'ayse', 'Ayşe', '#f06292', '#8e244d');
const MERT = mk(2, 'mert', 'Mert', '#5c8cff', '#27318f');
const ZEYNEP = mk(3, 'zeynep', 'Zeynep', '#ffb74d', '#a35a12');
const CAN = mk(4, 'can', 'Can', '#4dd0a1', '#1b6b52');
const ELIF = mk(5, 'elif', 'Elif', '#ffd54f', '#9a6a00');
const BURAK = mk(6, 'burak', 'Burak', '#90a4ae', '#37474f');
const EMRE = mk(7, 'emre', 'Emre', '#7986cb', '#283593');
const FRIENDS = [AYSE, MERT, ZEYNEP, CAN, ELIF, BURAK, EMRE];
const iso = (minAgo) => new Date(Date.now() - minAgo * 60000).toISOString();
const pub = (u) => ({ id: u.id, username: u.username, displayName: u.displayName, avatarUrl: u.avatarUrl });
const story = (id, userId, minAgo, seen = false, kind = 'photo') => ({ id, userId, kind, body: {}, mediaUrl: scene, thumbUrl: scene, mediaType: 'image', createdAt: iso(minAgo), expiresAt: new Date(Date.now() + (1440 - minAgo) * 60000).toISOString(), seen, reaction: null });

let FEED_READY = true;
const muteCalls = [];
function feed() {
  if (!FEED_READY) return { ready: false };
  return {
    ready: true,
    me: { stories: [] },
    people: [
      { user: pub(AYSE), stories: [story('st-a1', AYSE.id, 200), story('st-a2', AYSE.id, 30)], latestAt: iso(30), allSeen: false, muted: false },
      { user: pub(MERT), stories: [story('st-m1', MERT.id, 60, false, 'streak')], latestAt: iso(60), allSeen: false, muted: false },
      { user: pub(CAN), stories: [story('st-c1', CAN.id, 90, false, 'badge')], latestAt: iso(90), allSeen: false, muted: false },
      { user: pub(ZEYNEP), stories: [story('st-z1', ZEYNEP.id, 300, true)], latestAt: iso(300), allSeen: true, muted: false },
      { user: pub(ELIF), stories: [story('st-e1', ELIF.id, 400)], latestAt: iso(400), allSeen: false, muted: true },
    ],
  };
}
function dmMessages(peer) {
  if (peer !== AYSE.id) return [];
  const base = (i, from, to, text, extra = {}) => ({ id: `st-d-${i}`, from: pub(from), to: { id: to.id }, text, mediaUrl: null, mediaType: null, timestamp: iso(40 - i * 4), deliveredAt: iso(40 - i * 4), readAt: null, editHistory: [], reactions: [], ...extra });
  return [
    base(1, AYSE, ME, 'Akşam sesli sohbete geliyor musun?'),
    base(2, ME, AYSE, 'Gelirim, 21:00 gibi.'),
    base(3, AYSE, ME, "Moda'daki fotoğrafı hikâyeme koydum, bakarsın."),
    base(4, ME, AYSE, 'Renkler çok güzel olmuş', { replyTo: { story: { id: 'st-a1', ownerId: AYSE.id, kind: 'photo', label: null, createdAt: iso(180) } } }),
    base(5, AYSE, ME, '', { replyTo: { story: { id: 'st-own-gone', ownerId: ME.id, kind: 'text', label: 'Gece', reaction: 'fire' } } }),
  ];
}
const SETTINGS = { ready: true, hideFrom: [BURAK.id, EMRE.id], replies: 'friends', notifyReplies: true, notifyNew: false, muted: [pub(ELIF)] };

function api(p, method) {
  if (/\/auth\/me$/.test(p)) return { user: ME };
  if (/\/auth\/users\/[^/]+$/.test(p)) {
    const id = p.split('/').pop();
    const u = FRIENDS.find((f) => f.id === id) || ME;
    return { user: { ...u, bio: 'Fotoğraf, kahve ve gece oyunları.' } };
  }
  if (/\/api\/stories\/feed$/.test(p)) return feed();
  if (/\/api\/stories\/settings$/.test(p)) return FEED_READY ? SETTINGS : { ready: false };
  if (/\/api\/stories\/mutes\//.test(p)) { muteCalls.push(`${method} ${p.split('/').pop()}`); return { ok: true, userId: p.split('/').pop(), muted: method === 'PUT' }; }
  if (/\/api\/stories\/st-a1\/thumb$/.test(p)) return { url: scene, kind: 'photo', expiresAt: iso(-60) };
  if (/\/api\/stories\/[^/]+\/thumb$/.test(p)) return { __status: 404, ok: false, error: 'not_found', code: 'not_found' };
  if (/\/api\/stories\/[^/]+\/view$/.test(p)) return { ok: true, created: true };
  if (/\/friends\/mutual\//.test(p)) return { mutualFriends: [], mutualServers: [] };
  if (/\/promo\/popup$/.test(p)) return { popup: null };
  if (/\/dm\/[^/]+\/messages$/.test(p)) {
    const peer = p.split('/').slice(-2, -1)[0];
    return { withUserId: peer, messages: dmMessages(peer), hasMore: false };
  }
  if (/\/dm\/previews$/.test(p)) {
    const prev = {}; const act = {};
    FRIENDS.slice(0, 5).forEach((f, i) => { prev[f.id] = ['Hikâyene tepki verdi', 'Seri kartını paylaştım, 30 gün', 'Yarın görüşürüz', 'Tamamdır', 'Oyuna giriyorum'][i]; act[f.id] = iso(10 + i * 30); });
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
      const status = body && body.__status ? body.__status : 200;
      if (body && body.__status) delete body.__status;
      res.writeHead(status, { 'content-type': 'application/json' });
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
    const LAST = ["Moda'daki fotoğrafı hikâyeme koydum", 'Seri kartını paylaştım, 30 gün', 'Yarın görüşürüz', 'Tamamdır, haber ver', 'Oyuna giriyorum, sonra yazarım'];
    socket.emit('friend:list', FRIENDS.slice(0, 5).map((f, i) => ({ ...f, lastMessage: LAST[i], lastActivity: iso(10 + i * 30) })));
    socket.emit('friend:requests', []);
    socket.emit('users:update', [ME, ...FRIENDS].map((u) => ({ ...pub(u), status: u.id === ZEYNEP.id ? 'idle' : 'online' })));
    socket.on('app:ping', (ack) => { if (typeof ack === 'function') ack(Date.now()); });
  });
  return new Promise((resolve) => server.listen(PORT, '127.0.0.1', () => resolve({ server, io, port: server.address().port })));
}

const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const DEV = {
  desktop: { viewport: { width: 1400, height: 900 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, light: false },
  'desktop-light': { viewport: { width: 1400, height: 900 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, light: true },
  iphone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: IPHONE_UA, light: false },
  notready: { viewport: { width: 1400, height: 900 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, light: false, notReady: true },
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The real story viewer / composer (StoryHost) opens on these events and makes the app inert:
// close it before the next step.
async function closeStoryWindows(page) {
  for (let i = 0; i < 4; i += 1) {
    if (!(await page.$('.stv-root'))) return;
    await page.keyboard.press('Escape');
    await sleep(250);
  }
}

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
  await page.screenshot({ path: path.join(SHOTS, `built-b-${name}.png`), ...(clip ? { clip } : {}) });
}
async function dismissBanner(page) {
  await page.evaluate(() => { const b = document.querySelector('.app-notif-banner'); const btns = b ? b.querySelectorAll('button') : []; if (btns.length) btns[btns.length - 1].click(); });
  await sleep(300);
}
const ringOf = (name) => {
  const rows = [...document.querySelectorAll('.dm-item, [data-conv-key], .conv-row')].filter((r) => r.getBoundingClientRect().width > 0 && (r.textContent || '').includes(name));
  const ring = rows.map((r) => r.querySelector('[data-story-ring]')).find(Boolean);
  return ring ? ring.getAttribute('data-story-ring') : 'none';
};

async function runDevice(browser, base, dev) {
  const d = DEV[dev];
  FEED_READY = !d.notReady;
  const ctx = await browser.newContext({ viewport: d.viewport, deviceScaleFactor: d.deviceScaleFactor, isMobile: d.isMobile, hasTouch: d.hasTouch, ...(d.userAgent ? { userAgent: d.userAgent } : {}), locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: d.light ? 'light' : 'dark' });
  await ctx.route('**/*', (r) => {
    const u = r.request().url();
    if (/^(data|blob):/.test(u) || u.startsWith(base)) return r.continue();
    return r.abort();
  });
  await ctx.addInitScript(([api, me, light, phone]) => {
    window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
    try { Object.defineProperty(Navigator.prototype, 'hardwareConcurrency', { get: () => 8 }); } catch { /* ignore */ }
    window.__storyEvents = [];
    window.addEventListener('descall:story-view', (e) => window.__storyEvents.push({ type: 'view', ...e.detail }));
    window.addEventListener('descall:story-compose', (e) => window.__storyEvents.push({ type: 'compose', ...e.detail }));
    if (!sessionStorage.getItem('st-init')) {
      sessionStorage.setItem('st-init', '1');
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
  const tag = dev === 'desktop-light' ? 'desktop-light' : dev;

  try {
    await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitFor(page, `${dev} chat list`, () => ({ ok: [...document.querySelectorAll('.dm-name, .dnav-row-name, .dnav-nm, b')].some((e) => e.textContent.trim().startsWith('Ayşe') && e.getBoundingClientRect().width > 0) }), null, 30000);
    await waitFor(page, `${dev} splash gone`, () => ({ ok: !document.getElementById('boot-splash') }), null, 15000);
    await dismissBanner(page);
    log(`${dev}: html = ${(await page.evaluate(() => document.documentElement.className)).split(' ').filter((c) => /glass|desknav|lite|solid/.test(c)).join(' ')}`);

    if (d.notReady) {
      await sleep(1500);
      const st = await page.evaluate(() => ({ strip: document.querySelectorAll('[data-testid^="sto-strip"]').length, rings: document.querySelectorAll('[data-story-ring]').length, add: document.querySelectorAll('[data-testid="sto-own-add"]').length }));
      check(st.strip === 0 && st.rings === 0 && st.add === 0, `ready:false = no strip, no ring, no "+" (${JSON.stringify(st)})`);
      await page.goto(base + '/settings/privacy', { waitUntil: 'domcontentloaded' });
      await waitFor(page, 'privacy tab', () => ({ ok: !!document.querySelector('[data-testid="s4g-privacy"]') }), null, 20000);
      await sleep(800);
      check(!(await page.$('[data-testid="sto-settings"]')), 'ready:false = no stories settings card');
      await ctx.close();
      return problems;
    }

    // --- strip
    const strip = await waitFor(page, 'strip', (variant) => {
      const s = document.querySelector(`[data-testid="sto-strip-${variant}"]`);
      if (!s) return { ok: false };
      const ids = [...s.querySelectorAll('[data-testid^="sto-strip-"]')].map((b) => b.getAttribute('data-testid'));
      return { ok: ids.length >= 5, ids, head: (s.querySelector('.sto-strip-h') || s).textContent.replace(/\s+/g, ' ').trim().slice(0, 40) };
    }, d.isMobile ? 'phone' : 'desk');
    check(strip.ids[0] === 'sto-strip-own', `own balloon first (${strip.ids.slice(0, 3).join(', ')})`);
    check(strip.ids.indexOf(`sto-strip-${AYSE.id}`) < strip.ids.indexOf(`sto-strip-${ZEYNEP.id}`) && strip.ids.indexOf(`sto-strip-${ZEYNEP.id}`) < strip.ids.indexOf(`sto-strip-${ELIF.id}`), 'unseen before seen, muted last');
    if (!d.isMobile) check(/Hikâyeler/i.test(strip.head) && /3 yeni/.test(strip.head), `strip header "${strip.head}"`);
    // The strip's "+" is a solid badge, never see-through (the desk sidebar resets every button's
    // background: `.dnav button { background: none }`).
    const plusBg = await page.evaluate((variant) => {
      const b = document.querySelector(`[data-testid="sto-strip-${variant}"] .sto-strip-addpos .sto-plus`);
      return b ? getComputedStyle(b).backgroundColor : 'missing';
    }, d.isMobile ? 'phone' : 'desk');
    check(/^rgb\(75, 104, 209\)$/.test(plusBg), `strip "+" has its solid blue fill (${plusBg})`);

    // --- DM row rings
    const rings = await page.evaluate((fn) => {
      const f = new Function(`return (${fn})`)();
      return { ayse: f('Ayşe'), zeynep: f('Zeynep'), can: f('Can') };
    }, ringOf.toString());
    check(rings.ayse === 'unseen' && rings.zeynep === 'seen', `DM rows: Ayşe ${rings.ayse}, Zeynep ${rings.zeynep}`);

    // --- own panel "+" / Hikâye ekle (desktop)
    if (!d.isMobile) {
      const own = await waitFor(page, 'own add', () => ({ ok: !!document.querySelector('[data-testid="sto-own-add"]'), plus: !!document.querySelector('.uvp-avatar .sto-plus') }), null, 5000).catch(() => ({ ok: false }));
      check(own.ok && own.plus, 'own panel: "+" on the avatar and "Hikâye ekle"');
    }
    await shot(page, `rings-${tag}`);

    // --- a ring click opens the viewer, not the chat
    const before = await page.evaluate(() => window.__storyEvents.length);
    await page.evaluate((id) => {
      const rows = [...document.querySelectorAll('.dm-item, [data-conv-key], .conv-row')].filter((r) => r.getBoundingClientRect().width > 0 && (r.textContent || '').includes('Mert'));
      const ring = rows.map((r) => r.querySelector('.sto-ring')).find(Boolean);
      ring.click();
      return id;
    }, MERT.id);
    await sleep(300);
    const ev = await page.evaluate(() => window.__storyEvents.slice(-1)[0]);
    check(ev && ev.type === 'view' && ev.userId === MERT.id && (await page.evaluate((n) => window.__storyEvents.length > n, before)), 'ring click dispatches descall:story-view { userId }');
    const chatOpen = await page.evaluate(() => (document.querySelector('.header-title-text') || {}).textContent || '');
    check(!/Mert/.test(chatOpen), `ring click did not open the chat ("${chatOpen.trim()}")`);
    await closeStoryWindows(page);

    // --- strip own balloon opens the composer
    await page.click('[data-testid="sto-strip-own"]');
    await sleep(200);
    const ev2 = await page.evaluate(() => window.__storyEvents.slice(-1)[0]);
    check(ev2 && ev2.type === 'compose', 'own balloon opens the composer');
    await closeStoryWindows(page);

    // --- iPhone: toolbar avatar "+" (no own story), status menu row, DM row long press menu
    if (d.isMobile) {
      const me = await page.evaluate(() => {
        const r = document.querySelector('.g-me-btn [data-testid="sto-ring-me"]');
        const st = document.querySelector('.g-me-btn .g-st');
        return { ring: r ? r.getAttribute('data-story-ring') : 'none', plus: !!(r && r.querySelector('.sto-plus')), dot: st ? getComputedStyle(st).display : 'none' };
      });
      check(me.ring === 'own-none' && me.plus && me.dot === 'none', `toolbar avatar "+" badge, no status dot (${JSON.stringify(me)})`);
      await page.click('.g-toolbar .g-me-btn');
      const row = await waitFor(page, 'status menu story row', () => {
        const b = document.querySelector('[data-testid="sto-status-row"]');
        return { ok: !!b, text: b ? b.textContent.trim() : '' };
      }, null, 5000).catch(() => ({ ok: false, text: '' }));
      check(row.ok && row.text === 'Hikâye ekle', `status menu row "${row.text}"`);
      await shot(page, `rings-${tag}-status`);
      const n0 = await page.evaluate(() => window.__storyEvents.length);
      if (row.ok) await page.click('[data-testid="sto-status-row"]');
      await sleep(400);
      const ev3 = await page.evaluate((n) => window.__storyEvents.slice(n), n0);
      check(ev3.some((e) => e.type === 'compose'), 'status menu "Hikâye ekle" opens the composer');
      // Long press on Ayşe's row.
      await page.evaluate(() => {
        const rows = [...document.querySelectorAll('.conv-group-wrap')].filter((r) => r.getBoundingClientRect().width > 0 && (r.textContent || '').includes('Ayşe'));
        const r = rows[0].getBoundingClientRect();
        rows[0].dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerType: 'touch', isPrimary: true, clientX: r.left + 120, clientY: r.top + 30, button: 0 }));
      });
      const lp = await waitFor(page, 'long press menu', () => {
        const m = document.querySelector('[data-testid="sto-lp-menu"]');
        if (!m) return { ok: false };
        const items = [...m.querySelectorAll('.grp-menu-item')].map((b) => ({ t: b.querySelector('.g-action-menu-label').childNodes[0].textContent.trim(), danger: b.classList.contains('is-danger') }));
        return { ok: items.length >= 5, items };
      }, null, 5000).catch((e) => ({ ok: false, items: [], why: e.message }));
      // Finger up on the row (the long-press guard then swallows that touch's click, as on a phone).
      await page.evaluate(() => {
        const rows = [...document.querySelectorAll('.conv-group-wrap')].filter((r) => r.getBoundingClientRect().width > 0 && (r.textContent || '').includes('Ayşe'));
        rows[0].dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'touch', isPrimary: true }));
        rows[0].dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
      });
      const labels = (lp.items || []).map((i) => i.t);
      const want = ['Hikâyeyi aç', 'Profili aç', 'Hikâyelerini sessize al', 'Sohbeti sabitle'];
      check(lp.ok && want.every((w, i) => labels[i] === w) && labels[labels.length - 1] === 'Engelle' && lp.items[lp.items.length - 1].danger, `long press menu: ${labels.join(' / ')}`);
      await sleep(300);
      await shot(page, `rings-${tag}-longpress`);
      await page.evaluate(() => { const b = document.querySelector('[data-testid="sto-lp-menu-profile"]'); if (b) b.click(); });
      const pr = await waitFor(page, 'profile from long press', () => ({ ok: !!document.querySelector('[data-testid="sto-ring-profile"]') }), null, 6000).catch(() => ({ ok: false }));
      check(pr.ok, '"Profili aç" opens the profile with its ring');
      await page.keyboard.press('Escape');
      await sleep(500);
      await page.evaluate(() => { const c = document.querySelector('.pfs-close, [aria-label="Kapat"]'); if (c && document.querySelector('[data-testid="sto-ring-profile"]')) c.click(); });
      await sleep(400);
    }

    // --- DM row context menu (desktop): Hikâyeyi aç / sessize al + toast + Geri al
    if (!d.isMobile) {
      await page.evaluate(() => {
        const rows = [...document.querySelectorAll('.dm-item, [data-conv-key], .conv-row')].filter((r) => r.getBoundingClientRect().width > 0 && (r.textContent || '').includes('Ayşe'));
        const r = rows[0].getBoundingClientRect();
        rows[0].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 40, clientY: r.top + 20 }));
      });
      const menu = await waitFor(page, 'row menu', () => {
        const open = document.querySelector('[data-testid="sto-menu-open"]');
        return { ok: !!open, text: open ? open.textContent.replace(/\s+/g, ' ').trim() : '', mute: (document.querySelector('[data-testid="sto-menu-mute"]') || {}).textContent || '' };
      }, null, 5000);
      check(/Hikâyeyi aç/.test(menu.text) && /2 yeni/.test(menu.text) && /sessize al/.test(menu.mute), `row menu: "${menu.text}" + "${menu.mute.trim()}"`);
      await shot(page, `rings-${tag}-menu`);
      await page.click('[data-testid="sto-menu-mute"]');
      const toast = await waitFor(page, 'mute toast', () => {
        const t = [...document.querySelectorAll('.t2')].find((n) => /sessize alındı/.test(n.textContent));
        return { ok: !!t, text: t ? t.textContent.replace(/\s+/g, ' ').trim() : '' };
      }, null, 5000);
      check(/Ayşe'nin hikâyeleri sessize alındı/.test(toast.text) && /Geri al/.test(toast.text), `toast "${toast.text.slice(0, 80)}"`);
      await sleep(300);
      check(muteCalls.includes(`PUT ${AYSE.id}`), 'PUT /api/stories/mutes/<id>');
      check((await page.evaluate((fn) => new Function(`return (${fn})`)()('Ayşe'), ringOf.toString())) === 'seen', 'muted = grey ring');
      await shot(page, `rings-${tag}-muted`);
      await page.evaluate(() => { const t = [...document.querySelectorAll('.t2')].find((n) => /sessize alındı/.test(n.textContent)); const b = [...t.querySelectorAll('button')].find((x) => /Geri al/.test(x.textContent)); b.click(); });
      await sleep(500);
      check(muteCalls.includes(`DELETE ${AYSE.id}`), 'Geri al = DELETE /api/stories/mutes/<id>');
    }

    // --- open the DM with Ayşe: header ring + "yeni hikâye", reply card, reaction card
    await page.evaluate(() => {
      const rows = [...document.querySelectorAll('.dm-item, [data-conv-key], .conv-row')].filter((r) => r.getBoundingClientRect().width > 0 && (r.textContent || '').includes('Ayşe'));
      const target = rows[0].querySelector('.dm-name, .dnav-row-name, b') || rows[0];
      target.click();
    });
    await waitFor(page, 'dm open', () => ({ ok: document.querySelectorAll('.message-bubble[data-message-id]').length >= 4 }), null, 10000);
    await sleep(800);
    const head = await page.evaluate(() => ({
      ring: (document.querySelector('[data-testid="sto-ring-header"]') || {}).getAttribute?.('data-story-ring') || 'none',
      sub: ((document.querySelector('.header-subtitle') || {}).textContent || '').trim(),
    }));
    check(head.ring === 'unseen' && /yeni hikâye/.test(head.sub), `DM header ring ${head.ring}, "${head.sub}"`);
    const cards = await waitFor(page, 'reply cards', () => {
      const all = [...document.querySelectorAll('[data-testid="sto-reply-card"]')];
      const img = all.some((c) => { const i = c.querySelector('img'); return i && i.complete && i.naturalWidth > 0; });
      const react = all.find((c) => c.getAttribute('data-reaction'));
      const bubble = react ? react.closest('.message-bubble') : null;
      return { ok: all.length === 2 && img, texts: all.map((c) => c.textContent.replace(/\s+/g, ' ').trim()), frameless: bubble ? bubble.classList.contains('is-frameless') : false, emptyText: bubble ? !bubble.querySelector('.message-text, .msg-text') : false };
    }, null, 8000).catch((e) => ({ ok: false, texts: [], why: e.message }));
    // Draft A "Mini hikâye" cards (storyDmCards.e2e.cjs covers them in depth): the story's own time, not "3 sa".
    check(cards.ok && /Ayşe'nin hikâyesine yanıt verdin/.test(cards.texts[0] || '') && /Fotoğraf · (?:[^\d·]+ )?\d{1,2}:\d{2}/.test(cards.texts[0] || ''), `reply card "${cards.texts[0]}"`);
    check(/Hikâyene tepki verdi/.test(cards.texts[1] || '') && /Süresi doldu/.test(cards.texts[1] || '') && cards.frameless, `reaction card "${cards.texts[1]}" (frameless ${cards.frameless})`);
    await shot(page, `rings-${tag}-chat`);

    // --- hover card (desktop)
    if (!d.isMobile) {
      const av = await page.$$('.message-avatar');
      let hovered = false;
      for (const a of av) {
        const isAyse = await a.evaluate((n) => (n.closest('[data-message-id]') || n.parentElement).textContent.includes('Ayşe'));
        if (isAyse) { await a.hover(); hovered = true; break; }
      }
      if (hovered) {
        const hc = await waitFor(page, 'hover card', () => ({ ok: !!document.querySelector('[data-testid="sto-ring-hover"]') && !!document.querySelector('[data-testid="sto-chip-new"]'), chip: ((document.querySelector('[data-testid="sto-chip-new"]') || {}).textContent || '').trim() }), null, 6000).catch(() => ({ ok: false }));
        check(hc.ok && /2 yeni hikâye/.test(hc.chip), `hover card ring + "${hc.chip}"`);
        await sleep(400);
        await shot(page, `rings-${tag}-hover`);
        await page.mouse.move(5, 5);
        await sleep(400);
      } else check(false, 'hover card: no message avatar of Ayşe');
    }

    // --- profile sheet: big ring + Hikâyeyi gör
    await page.evaluate(() => { const t = document.querySelector('.header-title-block'); if (t) t.click(); });
    const prof = await waitFor(page, 'profile', () => ({ ok: !!document.querySelector('[data-testid="sto-ring-profile"]') && !!document.querySelector('[data-testid="sto-see"]'), see: ((document.querySelector('[data-testid="sto-see"]') || {}).textContent || '').trim() }), null, 8000).catch(() => ({ ok: false }));
    check(prof.ok && prof.see === 'Hikâyeyi gör', `profile ring + "${prof.see}"`);
    await sleep(500);
    await shot(page, `rings-${tag}-profile`);
    await page.keyboard.press('Escape');
    await sleep(400);

    // --- friends page rows (desktop desk nav) / phone Arkadaşlar tab
    if (!d.isMobile) {
      await page.goto(base + '/friends', { waitUntil: 'domcontentloaded' });
      const fr = await waitFor(page, 'friends rows', () => {
        const row = document.querySelector(`[data-friend-id] .sto-ring`);
        const tagEl = document.querySelector('[data-testid="sto-new-tag"]');
        return { ok: !!row && !!tagEl, tag: tagEl ? tagEl.textContent.trim() : '' };
      }, null, 15000).catch(() => ({ ok: false }));
      check(fr.ok && /2 yeni hikâye/.test(fr.tag), `friends page rows ring + "${fr.tag}"`);
      await waitFor(page, 'splash gone 2', () => ({ ok: !document.getElementById('boot-splash') }), null, 15000);
      await sleep(600);
      await shot(page, `rings-${tag}-friends`);
    }

    // --- settings
    await page.goto(base + '/settings/privacy', { waitUntil: 'domcontentloaded' });
    await waitFor(page, 'splash gone 3', () => ({ ok: !document.getElementById('boot-splash') }), null, 15000);
    const set = await waitFor(page, 'stories settings', () => {
      const c = document.querySelector('[data-testid="sto-settings"]');
      const who = document.querySelector('[data-testid="sto-who"]');
      return { ok: !!c && !!who, text: c ? c.textContent.replace(/\s+/g, ' ') : '', who: who ? who.textContent.replace(/\s+/g, ' ') : '' };
    }, null, 20000).catch(() => ({ ok: false, text: '', who: '' }));
    check(set.ok && /Sadece arkadaşlar \(Önerilen\)/.test(set.text) && /Burak/.test(set.text) && /Elif/.test(set.text), `settings card "${set.text.slice(0, 120)}..."`);
    check(/Görür/.test(set.who) && /Göremez/.test(set.who), 'Başkaları ne görüyor: Görür / Göremez');
    await sleep(800);
    await page.evaluate(() => { const c = document.querySelector('[data-testid="sto-settings"]'); if (c) c.scrollIntoView({ block: 'start' }); });
    await sleep(400);
    await shot(page, `settings-${tag}`);
    // Hide picker
    const editSel = d.isMobile ? '[data-testid="sto-row-hide"]' : '[data-testid="sto-hide-edit"]';
    await page.click(editSel);
    const pick = await waitFor(page, 'hide picker', () => ({ ok: document.querySelectorAll('[data-testid^="sto-pick-0"]').length >= 5, on: document.querySelectorAll('.sto-pick-row.is-on').length }), null, 6000).catch(() => ({ ok: false }));
    check(pick.ok && pick.on === 2, `hide picker lists friends, 2 picked (${pick.on})`);
    await sleep(500);
    await shot(page, `settings-${tag}-picker`);
    await page.keyboard.press('Escape');
    await sleep(300);
  } catch (err) {
    await shot(page, `${tag}-fail`).catch(() => {});
    problems.push(`${dev}: ${err && err.message ? err.message : err}`);
  }
  if (errors.length) problems.push(`${dev}: page errors: ${errors.join(' | ')}`);
  await ctx.close();
  return problems;
}

(async () => {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) { console.error(`[e2e-stories] FAIL no ${DIST}/index.html (build it first, see the header)`); process.exit(1); }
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
  if (problems.length) { console.error(`[e2e-stories] FAIL ${problems.length} problem(s):\n  - ${problems.join('\n  - ')}`); process.exit(1); }
  log('OK');
  process.exit(0);
})().catch((err) => { console.error('[e2e-stories] FAIL', err && err.stack ? err.stack : err); process.exit(1); });
