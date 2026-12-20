'use strict';

/**
 * Doğum günü e2e, owner pick draft B "Kutlama kartı" (docs/design/birthday/draft-b.html,
 * built screens docs/design/birthday/built-*.webp). Same harness as storyDmCards.e2e.cjs: the
 * built dist + an in-process mock API / Socket.IO on 127.0.0.1, every other URL aborted.
 *
 * Scene "friend" (Deniz looks at Ayşe's birthday):
 *   desk nav "Doğum günleri" (Ayşe today with Kutla, Mert in 3 days, Zeynep later, bells),
 *   the gold "Bugün doğum günü" DM preview and cake badge, header ring + "Doğum günü" chip,
 *   the in-DM card (gold ring, "Bugün Ayşe'nin doğum günü", who celebrated, three real Market
 *   2.0 gifts with prices), "Kutlama kartı gönder" -> POST /card, the sent card arrives over
 *   dm:message and the button turns "Gönderildi"; a gift tile opens Ayarlar > Mağaza with the
 *   gift composer request. Phone: stacked buttons, "Hediye seç" sheet with the three gifts.
 * Scene "owner" (Ayşe on her day): desktop toast "Doğum günün kutlu olsun", the "Bugün senin
 *   günün" row opens the celebration page (ribbon, gold ring, gelen kutlamalar). Phone: the
 *   first-open privacy sheet (Arkadaşlar preselected, year off) -> PUT /settings, then the toast
 *   and its "Gör" opens the full-screen page.
 * Devices: desktop (1440 x 900 dark), desktop-light, iphone (393 x 852), iphone-light.
 *
 * Run from frontend/:
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir dist-e2e
 *   node e2e/birthday.e2e.cjs
 * Env: PLAYWRIGHT_CORE, CHROME_PATH, DESCALL_E2E_DIST, DESCALL_E2E_SHOTS, DESCALL_E2E_DEVICES,
 *      DESCALL_E2E_PORT. Prints "[e2e-bday] OK" and exits 0, or "[e2e-bday] FAIL <reason>".
 */

const fs = require('fs');
const path = require('path');
const http = require('http');

process.env.JWT_SECRET = process.env.JWT_SECRET || 'e2e';
process.env.SUPABASE_URL = process.env.SUPABASE_URL || 'http://127.0.0.1:1';
process.env.SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || 'e2e';

const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const nodePaths = [path.join(__dirname, '../backend/node_modules'), __dirname];
const { Server } = require(require.resolve('socket.io', { paths: nodePaths }));

const BK = path.join(__dirname, '../backend');
const DIST = process.env.DESCALL_E2E_DIST || path.join(__dirname, '../dist-e2e');
const PORT = Number(process.env.DESCALL_E2E_PORT || 5361);
const SHOTS = process.env.DESCALL_E2E_SHOTS || '';
const DEVICES = (process.env.DESCALL_E2E_DEVICES || 'desktop,desktop-light,iphone,iphone-light').split(',').map((s) => s.trim()).filter(Boolean);
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const log = (...a) => console.log('[e2e-bday]', ...a);

const face = (a, b) => `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="64" height="64" fill="url(#g)"/><circle cx="32" cy="25" r="11" fill="rgba(255,255,255,.82)"/><path d="M12 64c2-13 10-20 20-20s18 7 20 20z" fill="rgba(255,255,255,.82)"/></svg>`
)}`;

// Today in Istanbul (the friend's birthday is today).
const DAY = new Date(Date.now() + 3 * 3600000).toISOString().slice(0, 10);
const [YY, MM, DD] = DAY.split('-').map(Number);
const plus = (n) => {
  const d = new Date(Date.UTC(YY, MM - 1, DD + n));
  return { month: d.getUTCMonth() + 1, day: d.getUTCDate(), date: d.toISOString().slice(0, 10), daysUntil: n, today: n === 0 };
};

const mk = (n, username, displayName, a, b, extra = {}) => ({ id: `00000000-0000-4000-8000-0000000000b${n}`, username, displayName, display_name: displayName, status: 'online', avatarUrl: face(a, b), createdAt: '2025-02-22T10:00:00.000Z', ...extra });
const DENIZ = mk(1, 'deniz', 'Deniz', '#8b7cff', '#3a2f9e');
const AYSE = mk(2, 'ayse', 'Ayşe', '#f06292', '#8e244d', { bio: 'Fotoğraf, kahve ve gece oyunları.' });
const MERT = mk(3, 'mert', 'Mert', '#5c8cff', '#27318f');
const ZEYNEP = mk(4, 'zeynep', 'Zeynep', '#b98cff', '#5a2fa8');
const CAN = mk(5, 'can', 'Can', '#4dd0a1', '#1b6b52');
const ELIF = mk(6, 'elif', 'Elif', '#ffb648', '#b0561c');
const SELIN = mk(7, 'selin', 'Selin', '#ff7aa8', '#9a2d5c');
const KEREM = mk(8, 'kerem', 'Kerem', '#7ad0ff', '#2a6f9a');
const pub = (u) => ({ id: u.id, username: u.username, displayName: u.displayName, avatarUrl: u.avatarUrl });
const iso = (minAgo) => new Date(Date.now() - minAgo * 60000).toISOString();

// Real Market 2.0 rows for the three suggestions (banner, avatar effect, card colour).
const catalogRows = require(path.join(BK, 'lib/shop2/catalogSeed.js')).catalogRows();
const shopCatalog = require(path.join(BK, 'lib/shop2/catalog'));
const pick = (cat) => catalogRows.find((r) => r.category === cat);
let GIFTS = [];
let MINE_ITEMS = [];

/** Per-run state (reset per device). */
const st = { scene: 'friend', asked: true, visibility: 'friends', cardSent: false, cardPosts: 0, settingsPuts: [], calls: [] };
const ME = () => (st.scene === 'owner' ? AYSE : DENIZ);
const FRIENDS = () => (st.scene === 'owner' ? [MERT, ZEYNEP, CAN, DENIZ, ELIF, SELIN] : [AYSE, MERT, ZEYNEP, CAN, ELIF]);

function feed() {
  if (st.scene === 'owner') {
    const today = st.visibility === 'friends';
    return {
      ready: true,
      day: DAY,
      settings: { visibility: st.visibility, showYear: false, asked: st.asked },
      me: { date: { ...plus(0), year: 1999 }, today, celebrated: today ? 6 : 0, gifts: today ? 2 : 0, names: today ? ['Mert', 'Zeynep'] : [] },
      friends: [{ user: pub(MERT), birthday: plus(40), muted: false }],
    };
  }
  return {
    ready: true,
    day: DAY,
    settings: { visibility: 'friends', showYear: false, asked: true },
    me: { date: { ...plus(137), year: 2000 }, today: false, celebrated: 0, gifts: 0, names: [] },
    friends: [
      { user: pub(AYSE), birthday: plus(0), muted: false, celebrated: st.cardSent ? 7 : 6, sent: { card: st.cardSent, message: false, gift: false } },
      { user: pub(MERT), birthday: plus(3), muted: false },
      { user: pub(ZEYNEP), birthday: plus(15), muted: false },
    ],
  };
}
function today() {
  const people = [MERT, ZEYNEP, CAN, ELIF].map(pub);
  return {
    ready: true,
    day: DAY,
    user: pub(AYSE),
    birthday: plus(0),
    celebrated: st.cardSent ? 7 : 6,
    people: st.cardSent ? [pub(DENIZ), ...people].slice(0, 6) : people,
    named: st.cardSent ? ['Deniz', 'Mert'] : ['Mert', 'Zeynep'],
    sent: { card: st.cardSent, message: false, gift: false },
    gifts: GIFTS,
  };
}
function mine() {
  return { ready: true, today: true, day: DAY, items: MINE_ITEMS, celebrated: 6, gifts: 2, names: ['Mert', 'Zeynep'] };
}
const msg = (id, from, to, text, minAgo, extra = {}) => ({ id, from: pub(from), to: { id: to.id }, text, mediaUrl: null, mediaType: null, timestamp: iso(minAgo), deliveredAt: iso(minAgo), readAt: null, editHistory: [], reactions: [], ...extra });
function dmMessages(peer) {
  if (st.scene === 'friend' && peer === AYSE.id) {
    return [
      msg('bd-1', AYSE, DENIZ, 'Herkese teşekkürler, çok mutlu oldum.', 160),
      msg('bd-2', DENIZ, AYSE, 'Yeni yaşın kutlu olsun, akşam pasta bizden.', 120),
    ];
  }
  return [];
}
const cardMessage = () => msg('bd-card', DENIZ, AYSE, 'İyi ki doğdun Ayşe', 0, { mediaType: 'birthday_card', replyTo: { birthday: { ownerId: AYSE.id, day: DAY, name: 'Ayşe' } } });

function api(p, method, body) {
  st.calls.push(`${method} ${p}`);
  if (/\/auth\/me$/.test(p)) return { user: { ...ME(), emailVerified: true, language: 'tr', blockedUsers: [], birthDate: '2000-05-05' } };
  if (/\/api\/birthdays$/.test(p)) return feed();
  if (/\/api\/birthdays\/settings$/.test(p)) {
    if (method === 'PUT') {
      st.settingsPuts.push(body);
      st.asked = true;
      st.visibility = body && body.visibility === 'friends' ? 'friends' : 'none';
      return { ready: true, settings: { visibility: st.visibility, showYear: Boolean(body && body.showYear), asked: true }, date: plus(0) };
    }
    return { ready: true, settings: { visibility: st.visibility, showYear: false, asked: st.asked }, date: plus(0) };
  }
  if (/\/api\/birthdays\/mine$/.test(p)) return mine();
  let m;
  if ((m = p.match(/\/api\/birthdays\/mute\/([^/]+)$/))) return { muted: Boolean(body && body.muted) };
  if ((m = p.match(/\/api\/birthdays\/([^/]+)\/today$/))) return m[1] === AYSE.id && st.scene === 'friend' ? today() : { __status: 404, error: 'not_found', code: 'not_found' };
  if ((m = p.match(/\/api\/birthdays\/([^/]+)\/card$/)) && method === 'POST') {
    st.cardPosts += 1;
    if (st.cardSent) return { __status: 409, error: 'already_sent', code: 'already_sent' };
    st.cardSent = true;
    setTimeout(() => {
      if (!ioRef) return;
      ioRef.emit('dm:message', { ...cardMessage(), convWith: AYSE.id });
      ioRef.emit('birthday:sent', { ownerId: AYSE.id, kind: 'card' });
    }, 120);
    return { __status: 201, sent: true, messageId: 'bd-card' };
  }
  if (/\/api\/stories\/feed$/.test(p)) return { ready: true, me: { stories: [] }, people: [] };
  if (/\/friends\/mutual\//.test(p)) return { mutualFriends: [], mutualServers: [] };
  if (/\/promo\/popup$/.test(p)) return { popup: null };
  if (/\/dm\/[^/]+\/messages$/.test(p)) {
    const peer = p.split('/').slice(-2, -1)[0];
    return { withUserId: peer, messages: dmMessages(peer), hasMore: false };
  }
  if (/\/dm\/previews$/.test(p)) {
    const prev = st.scene === 'friend'
      ? { [AYSE.id]: 'Yeni yaşın kutlu olsun, akşam pasta bizden.', [MERT.id]: 'Akşam 21:00 gibi girerim', [ZEYNEP.id]: 'Yarın görüşürüz', [CAN.id]: 'Sesli odaya geliyor musun?', [ELIF.id]: 'Oyuna giriyorum, sonra yazarım' }
      : { [MERT.id]: 'Sana bir hediye gönderdi', [ZEYNEP.id]: 'Kutlama kartı', [CAN.id]: 'Kutlama kartı', [DENIZ.id]: 'İyi ki doğdun Ayşe', [ELIF.id]: 'Sana bir hediye gönderdi', [SELIN.id]: 'Nice yıllara' };
    const act = Object.fromEntries(Object.keys(prev).map((id, i) => [id, iso(10 + i * 8)]));
    return { dmPreviewsByPeer: prev, dmLastActivityByPeer: act, previews: {} };
  }
  if (/\/friends(\/list)?$/.test(p)) return { friends: FRIENDS() };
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
let ioRef = null;
function startServer() {
  const server = http.createServer(serve);
  const io = new Server(server, { cors: { origin: '*' } });
  ioRef = io;
  io.on('connection', (socket) => {
    const me = ME();
    socket.emit('connected', { user: me, message: 'ok' });
    socket.emit('friend:list', FRIENDS().map((u, i) => ({ ...u, lastActivity: iso(10 + i * 8) })));
    socket.emit('friend:requests', []);
    socket.emit('users:update', [me, ...FRIENDS()].map((u) => ({ ...pub(u), status: 'online' })));
    socket.on('app:ping', (ack) => { if (typeof ack === 'function') ack(Date.now()); });
  });
  return new Promise((resolve) => server.listen(PORT, '127.0.0.1', () => resolve({ server, io, port: server.address().port })));
}

const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const DEV = {
  desktop: { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, light: false },
  'desktop-light': { viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, light: true },
  iphone: { viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: IPHONE_UA, light: false },
  'iphone-light': { viewport: { width: 393, height: 852 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: IPHONE_UA, light: true },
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
async function openDm(page, name) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const clicked = await page.evaluate((name) => {
      const rows = [...document.querySelectorAll('.dm-item, [data-conv-key], .conv-row, .conv-group-wrap, .dnav-row')].filter((r) => r.getBoundingClientRect().width > 0 && (r.textContent || '').includes(name) && !r.closest('.bday-sec'));
      if (!rows.length) {
        const back = document.querySelector('[data-mobile-back="1"]');
        if (back) back.click();
        return false;
      }
      const target = rows[0].querySelector('.dm-name, .dnav-row-name, .dnav-nm, b') || rows[0];
      target.click();
      return true;
    }, name);
    if (clicked) {
      const ok = await waitFor(page, `open ${name}`, () => ({ ok: !!document.querySelector('[data-testid="bday-card"]') }), null, 6000).then(() => true, () => false);
      if (ok) { await sleep(900); return; }
    }
    await sleep(600);
  }
  throw new Error(`could not open ${name}`);
}

async function newPage(browser, base, dev, scene) {
  const d = DEV[dev];
  Object.assign(st, { scene, asked: !(scene === 'owner' && d.isMobile), visibility: scene === 'owner' && d.isMobile ? 'none' : 'friends', cardSent: false, cardPosts: 0, settingsPuts: [], calls: [] });
  const ctx = await browser.newContext({ viewport: d.viewport, deviceScaleFactor: d.deviceScaleFactor, isMobile: d.isMobile, hasTouch: d.hasTouch, ...(d.userAgent ? { userAgent: d.userAgent } : {}), locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: d.light ? 'light' : 'dark' });
  await ctx.route('**/*', (r) => {
    const u = r.request().url();
    if (/^(data|blob):/.test(u) || u.startsWith(base)) return r.continue();
    return r.abort();
  });
  const me = { ...ME(), emailVerified: true, language: 'tr', blockedUsers: [], birthDate: '2000-05-05' };
  await ctx.addInitScript(([api, me, light, phone]) => {
    window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
    try { Object.defineProperty(Navigator.prototype, 'hardwareConcurrency', { get: () => 8 }); } catch { /* ignore */ }
    window.__shop2Focus = [];
    if (!sessionStorage.getItem('bday-init')) {
      sessionStorage.setItem('bday-init', '1');
      localStorage.setItem('descall_language', 'tr');
      localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
      localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
      localStorage.setItem('descall_token', 'e2e.fake.token');
      localStorage.setItem('descall_user', JSON.stringify(me));
      if (!phone) localStorage.setItem('descall:desknav', 'on');
      if (light) localStorage.setItem('descall_user_settings', JSON.stringify({ darkMode: false }));
    }
  }, [base, me, d.light, d.isMobile]);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  if (process.env.BDAY_DEBUG) page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') log('console', m.type(), m.text().slice(0, 300)); });
  return { ctx, page, errors, d };
}

async function boot(page, dev, name) {
  await page.goto(page.__base + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
  await waitFor(page, `${dev} chat list`, (n) => ({ ok: [...document.querySelectorAll('.dm-name, .dnav-row-name, .dnav-nm, b')].some((e) => e.textContent.trim().startsWith(n) && e.getBoundingClientRect().width > 0) }), name, 30000);
  await waitFor(page, `${dev} splash gone`, () => ({ ok: !document.getElementById('boot-splash') }), null, 15000);
  await dismissBanner(page);
}

async function friendScene(browser, base, dev) {
  const { ctx, page, errors, d } = await newPage(browser, base, dev, 'friend');
  page.__base = base;
  const problems = [];
  const check = (cond, msg) => { if (!cond) problems.push(`${dev}/friend: ${msg}`); else log(`${dev}/friend: ok - ${msg}`); };
  try {
    await boot(page, dev, 'Ayşe');
    if (!d.isMobile) {
      const sec = await waitFor(page, 'birthday section', () => {
        const s = document.querySelector('[data-testid="bday-section"]');
        if (!s) return { ok: false };
        const rows = [...s.querySelectorAll('.bday-row')].map((r) => ({ today: r.classList.contains('is-today'), text: r.textContent.replace(/\s+/g, ' ').trim() }));
        const dms = document.querySelector('.dnav-sec');
        return { ok: rows.length === 3, rows, title: (s.querySelector('.bday-shd') || {}).textContent, above: dms ? s.getBoundingClientRect().bottom <= dms.getBoundingClientRect().top + 1 : false };
      }, null, 10000).catch((e) => ({ ok: false, why: e.message }));
      check(sec.ok && sec.rows[0].today && /Ayşe/.test(sec.rows[0].text) && /6 kişi kutladı/.test(sec.rows[0].text) && /Kutla/.test(sec.rows[0].text), `today row first with "Kutla": ${JSON.stringify(sec.rows && sec.rows[0])}`);
      check(sec.ok && /3 gün sonra/.test(sec.rows[1].text) && /Mert/.test(sec.rows[1].text), `next row "3 gün sonra": ${JSON.stringify(sec.rows && sec.rows[1])}`);
      check(sec.ok && sec.above, 'section sits above DİREKT MESAJLAR');
      const dmRow = await page.evaluate((id) => {
        const r = [...document.querySelectorAll('.dnav-row')].find((x) => (x.textContent || '').includes('Ayşe') && !x.closest('.bday-sec'));
        return r ? { pv: (r.querySelector('.bday-dms') || {}).textContent || '', badge: !!r.querySelector('.bday-cbadge') } : null;
      }, AYSE.id);
      check(dmRow && dmRow.pv === 'Bugün doğum günü' && dmRow.badge, `DM row gold preview + cake badge: ${JSON.stringify(dmRow)}`);
    }
    await openDm(page, 'Ayşe');
    const card = await page.evaluate(() => {
      const c = document.querySelector('[data-testid="bday-card"]');
      const r = c.getBoundingClientRect();
      return {
        title: (c.querySelector('h3') || {}).textContent,
        sub: (c.querySelector('.bday-card-s') || {}).textContent || '',
        who: (c.querySelector('.bday-who') || {}).textContent.trim(),
        gifts: [...c.querySelectorAll('[data-testid="bday-gift"]')].map((g) => g.textContent.replace(/\s+/g, ' ').trim()),
        w: Math.round(r.width),
        chip: !!document.querySelector('[data-testid="bday-chip"]'),
        ring: !!document.querySelector('.bday-hring'),
        send: (c.querySelector('[data-testid="bday-send"]') || {}).textContent,
      };
    });
    check(card.title === "Bugün Ayşe'nin doğum günü", `card title "${card.title}"`);
    check(card.chip && card.ring, 'header chip + gold ring');
    if (!d.isMobile) {
      check(/Ona güzel bir gün dile/.test(card.sub) && /Mert, Zeynep ve 4 kişi kutladı/.test(card.who), `card sub + who: ${card.sub} / ${card.who}`);
      check(card.w === 560, `card 560 px wide (${card.w})`);
      check(card.gifts.length === 3, `three gifts: ${card.gifts.join(' | ')}`);
    } else {
      check(/6 kişi kutladı/.test(card.who) && card.gifts.length === 0, `phone card: ${card.who}`);
    }
    await shot(page, `${dev}-card`);
    await page.click('[data-testid="bday-send"]');
    const sent = await waitFor(page, 'card sent', () => {
      const b = document.querySelector('[data-testid="bday-send"]');
      const s = document.querySelector('[data-testid="bday-sent"]');
      return { ok: !!b && /gönderildi/i.test(b.textContent) && !!s, btn: b && b.textContent, card: s && s.textContent };
    }, null, 8000).catch((e) => ({ ok: false, why: e.message }));
    check(sent.ok && st.cardPosts === 1 && /İyi ki doğdun Ayşe/.test(sent.card || ''), `send -> POST /card once, sent card arrives: ${JSON.stringify(sent)}`);
    await page.evaluate(() => { const s = document.querySelector('[data-testid="bday-sent"]'); if (s) s.scrollIntoView({ block: 'end' }); });
    await sleep(500);
    await shot(page, `${dev}-sent`);
    if (d.isMobile) {
      await page.click('[data-testid="bday-pick"]');
      const sh = await waitFor(page, 'gift sheet', () => {
        const s = document.querySelector('.bday-gift-sheet');
        return { ok: !!s && s.querySelectorAll('[data-testid="bday-gift"]').length === 3, title: s && (s.querySelector('.bday-sheet-hd b') || {}).textContent };
      }, null, 6000).catch((e) => ({ ok: false, why: e.message }));
      check(sh.ok && /Ayşe'ye/.test(sh.title || ''), `"Hediye seç" sheet with 3 gifts: ${sh.title}`);
      await sleep(400);
      await shot(page, `${dev}-gifts`);
    }
    // A gift opens Ayarlar > Mağaza with the gift composer for Ayşe.
    await page.click('[data-testid="bday-gift"]');
    const nav = await waitFor(page, 'shop', () => ({ ok: /\/settings\/shop/.test(location.pathname), path: location.pathname }), null, 8000).catch((e) => ({ ok: false, why: e.message }));
    check(nav.ok, `gift tile -> /settings/shop (${nav.path || nav.why})`);
  } catch (err) {
    await shot(page, `${dev}-friend-fail`).catch(() => {});
    if (process.env.BDAY_DEBUG) log('calls', st.calls.filter((c) => /birthday|dm\//.test(c)).join(' , '));
    problems.push(`${dev}/friend: ${err && err.message ? err.message : err}`);
  }
  if (errors.length) problems.push(`${dev}/friend: page errors: ${errors.join(' | ')}`);
  await ctx.close();
  return problems;
}

async function ownerScene(browser, base, dev) {
  const { ctx, page, errors, d } = await newPage(browser, base, dev, 'owner');
  page.__base = base;
  const problems = [];
  const check = (cond, msg) => { if (!cond) problems.push(`${dev}/owner: ${msg}`); else log(`${dev}/owner: ok - ${msg}`); };
  try {
    await boot(page, dev, 'Mert');
    if (d.isMobile) {
      const ask = await waitFor(page, 'privacy sheet', () => {
        const s = document.querySelector('[data-testid="bday-ask"]');
        if (!s) return { ok: false };
        return { ok: true, title: (s.querySelector('h2') || {}).textContent, sub: (s.querySelector('.bday-ask-sub') || {}).textContent, on: (s.querySelector('.bday-opt.is-on') || {}).textContent, year: (s.querySelector('[data-testid="bday-ask-year"]') || {}).getAttribute('aria-checked') };
      }, null, 12000).catch((e) => ({ ok: false, why: e.message }));
      check(ask.ok && ask.title === 'Doğum gününü kimler görsün?' && /Arkadaşlar/.test(ask.on || '') && ask.year === 'false' && !/\b(19|20)\d\d\b/.test(ask.sub || ''), `first-open sheet: ${JSON.stringify(ask)}`);
      await sleep(500);
      await shot(page, `${dev}-ask`);
      await page.click('[data-testid="bday-ask-save"]');
      await waitFor(page, 'sheet closed', () => ({ ok: !document.querySelector('[data-testid="bday-ask"]') }), null, 6000);
      check(st.settingsPuts.length === 1 && st.settingsPuts[0].visibility === 'friends' && st.settingsPuts[0].showYear === false, `PUT /settings ${JSON.stringify(st.settingsPuts)}`);
    } else {
      check(!(await page.$('[data-testid="bday-ask"]')), 'no privacy sheet once answered');
    }
    const toast = await waitFor(page, 'greeting toast', () => {
      const t = [...document.querySelectorAll('.t2')].find((x) => /Doğum günün kutlu olsun/.test(x.textContent));
      return { ok: !!t, text: t && t.textContent };
    }, null, 10000).catch((e) => ({ ok: false, why: e.message }));
    check(toast.ok && /Ayşe/.test(toast.text || ''), `toast "Doğum günün kutlu olsun, Ayşe": ${toast.text || toast.why}`);
    if (!d.isMobile) {
      await page.click('[data-testid="bday-owner-row"]');
    } else {
      await page.evaluate(() => { const t = [...document.querySelectorAll('.t2')].find((x) => /Doğum günün kutlu olsun/.test(x.textContent)); const b = t && [...t.querySelectorAll('button')].find((x) => /Gör/.test(x.textContent)); if (b) b.click(); });
    }
    const pg = await waitFor(page, 'owner page', () => {
      const p = document.querySelector('[data-testid="bday-owner-page"]');
      if (!p) return { ok: false };
      return { ok: p.querySelectorAll('.bday-it').length >= 4, ribbon: (p.querySelector('.bday-ribbon') || {}).textContent, items: [...p.querySelectorAll('.bday-it')].map((i) => i.textContent.replace(/\s+/g, ' ').trim()), wish: (p.querySelector('.bday-wish') || {}).textContent };
    }, null, 10000).catch((e) => ({ ok: false, why: e.message }));
    check(pg.ok && /DOĞUM GÜNÜ/.test(pg.ribbon || '') && /Bugün senin günün/.test(pg.wish || ''), `owner page: ${JSON.stringify(pg)}`);
    check(pg.ok && pg.items.some((x) => /Mert sana .* hediye etti/.test(x) && /Kuşan/.test(x)) && pg.items.some((x) => /Zeynep bir kutlama kartı gönderdi/.test(x) && /Yanıtla/.test(x)) && pg.items.some((x) => /Selin ve Kerem kutladı/.test(x)), 'gift / card / grouped wishes rows');
    await sleep(500);
    await shot(page, `${dev}-owner`);
  } catch (err) {
    await shot(page, `${dev}-owner-fail`).catch(() => {});
    problems.push(`${dev}/owner: ${err && err.message ? err.message : err}`);
  }
  if (errors.length) problems.push(`${dev}/owner: page errors: ${errors.join(' | ')}`);
  await ctx.close();
  return problems;
}

(async () => {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) { console.error(`[e2e-bday] FAIL no ${DIST}/index.html (build it first, see the header)`); process.exit(1); }
  const { server, io, port } = await startServer();
  const base = `http://127.0.0.1:${port}`;
  const item = (cat) => shopCatalog.publicItem({ ...pick(cat), id: pick(cat).sku }, base);
  GIFTS = [
    { item: item('banner'), price: 450, setKey: null },
    { item: item('avatar_effect'), price: 600, setKey: null },
    { item: item('profile_color'), price: 300, setKey: null },
  ];
  MINE_ITEMS = [
    { id: 'w1', kind: 'gift', from: pub(MERT), item: item('avatar_effect'), note: null, createdAt: iso(40) },
    { id: 'w2', kind: 'card', from: pub(ZEYNEP), item: null, note: 'Nice mutlu yıllara, seni çok seviyoruz.', createdAt: iso(46) },
    { id: 'w3', kind: 'card', from: pub(CAN), item: null, note: null, createdAt: iso(52) },
    { id: 'w4', kind: 'gift', from: pub(ELIF), item: item('banner'), note: null, createdAt: iso(60) },
    { id: 'w5', kind: 'message', from: pub(SELIN), createdAt: iso(70) },
    { id: 'w6', kind: 'message', from: pub(KEREM), createdAt: iso(75) },
  ];
  const browser = await pw.chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--lang=tr-TR', '--font-render-hinting=none'] });
  const problems = [];
  try {
    for (const dev of DEVICES) {
      // The renderer can crash on a loaded machine (Target crashed): retry a scene up to 3 times.
      for (const scene of [friendScene, ownerScene]) {
        let out = [];
        for (let attempt = 0; attempt < 3; attempt += 1) {
          try { out = await scene(browser, base, dev); } catch (err) { out = [`${dev}: ${err && err.message}`]; }
          if (!out.some((x) => /Target crashed|not reached \(last \{"ok":false\}\)$|chat list: not reached/.test(x))) break;
          log(`${dev}: retry after: ${out.join(' | ').slice(0, 200)}`);
        }
        problems.push(...out);
      }
    }
  } finally {
    await browser.close().catch(() => {});
    io.close(); server.close();
  }
  if (problems.length) { console.error(`[e2e-bday] FAIL ${problems.length} problem(s):\n  - ${problems.join('\n  - ')}`); process.exit(1); }
  log('OK');
  process.exit(0);
})().catch((err) => { console.error('[e2e-bday] FAIL', err && err.stack ? err.stack : err); process.exit(1); });
