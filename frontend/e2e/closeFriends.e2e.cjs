'use strict';

/**
 * Close friends list e2e (owner pick draft A "Instagram gibi", docs/design/close-friends/draft-a.*).
 *
 * The built dist plus an in-process mock API + Socket.IO server on 127.0.0.1 (same harness as
 * storiesRings.e2e.cjs), every other URL aborted. Feed: Ayşe and Zeynep share a close-friends story
 * with me (unseen, green ring), Mert shares with everyone (unseen, gradient), Can is seen (grey).
 * Checks per device:
 *   - rings: Ayşe / Zeynep `close`, Mert `unseen`, Can `seen` in the strip and the DM rows, the green
 *     legend under the strip, the DM header "Çevrimiçi · yakın arkadaş hikâyesi";
 *   - desktop hover card: "Yakın arkadaş" chip, green "Hikâyeyi gör", "Seni yakın arkadaşı yaptı"
 *     line and the "…" menu with the green "Yakın arkadaşlardan çıkar" row;
 *   - DM row right click on Mert: "Yakın arkadaşlara ekle" -> PUT /api/close-friends/<id>, toast with
 *     Geri al -> DELETE;
 *   - composer: desktop "Paylaş" opens "Kimler görsün?" (Herkes / Yakın arkadaşlar, green frame,
 *     "Yakın arkadaşlarla paylaş") and posts audience "close"; phone = the Hikâyen / Yakın arkadaşlar
 *     pills;
 *   - list window: Listen / Öneriler / Tümü tabs, checks, Bitti -> PUT /api/close-friends {ids};
 *   - viewer on a close story: green progress + "Yakın arkadaşlar" pill.
 * DESCALL_E2E_SHOTS=../docs/design/close-friends writes built-*.png (convert to WebP before commit).
 *
 * Run from frontend/:
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir dist-e2e
 *   node e2e/closeFriends.e2e.cjs
 * Env: PLAYWRIGHT_CORE, CHROME_PATH, DESCALL_E2E_DIST, DESCALL_E2E_SHOTS, DESCALL_E2E_DEVICES
 *      (desktop,desktop-light,iphone,iphone-light), DESCALL_E2E_PORT.
 * Prints "[e2e-clf] OK" and exits 0, or "[e2e-clf] FAIL <reason>" and exits 1.
 */

const fs = require('fs');
const path = require('path');
const http = require('http');

const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const { Server } = require(require.resolve('socket.io', { paths: [path.join(__dirname, '../backend/node_modules'), __dirname] }));

const DIST = process.env.DESCALL_E2E_DIST || path.join(__dirname, '../dist-e2e');
const PORT = Number(process.env.DESCALL_E2E_PORT || 5361);
const SHOTS = process.env.DESCALL_E2E_SHOTS || '';
const DEVICES = (process.env.DESCALL_E2E_DEVICES || 'desktop,desktop-light,iphone,iphone-light').split(',').map((s) => s.trim()).filter(Boolean);
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const log = (...a) => console.log('[e2e-clf]', ...a);

const photo = (a, b) => `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="64" height="64" fill="url(#g)"/><circle cx="32" cy="25" r="11" fill="rgba(255,255,255,.82)"/><path d="M12 64c2-13 10-20 20-20s18 7 20 20z" fill="rgba(255,255,255,.82)"/></svg>`
)}`;
const scene = `data:image/svg+xml;utf8,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 90 160"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a3a8f"/><stop offset=".55" stop-color="#d9708c"/><stop offset="1" stop-color="#2a2140"/></linearGradient></defs><rect width="90" height="160" fill="url(#s)"/><circle cx="62" cy="88" r="15" fill="#ffd29a"/><path d="M0 120 L28 92 L50 112 L70 86 L90 104 L90 160 L0 160z" fill="#4b2f6e"/></svg>')}`;

const ME = { id: '00000000-0000-4000-8000-0000000000f1', username: 'deniz', displayName: 'Deniz', display_name: 'Deniz', birthDate: '2000-05-05', emailVerified: true, language: 'tr', blockedUsers: [], status: 'online', avatarUrl: photo('#7d8cff', '#3b3fa6') };
const mk = (n, username, displayName, a, b) => ({ id: `00000000-0000-4000-8000-00000000f0${n}`, username, displayName, display_name: displayName, status: 'online', avatarUrl: photo(a, b), createdAt: '2025-02-22T10:00:00.000Z' });
const AYSE = mk(1, 'ayse', 'Ayşe Yılmaz', '#f06292', '#8e244d');
const MERT = mk(2, 'mert', 'Mert Kaya', '#5c8cff', '#27318f');
const ZEYNEP = mk(3, 'zeynep', 'Zeynep Demir', '#c77dff', '#6a2c91');
const CAN = mk(4, 'can', 'Can Öztürk', '#4dd0a1', '#1b6b52');
const ELIF = mk(5, 'elif', 'Elif Şahin', '#ffd54f', '#9a6a00');
const KEREM = mk(6, 'kerem', 'Kerem Koç', '#64b5f6', '#1e5a99');
const SELIN = mk(7, 'selin', 'Selin Aydın', '#f48fb1', '#a33a6c');
const FRIENDS = [AYSE, MERT, ZEYNEP, CAN, ELIF, KEREM, SELIN];
const iso = (minAgo) => new Date(Date.now() - minAgo * 60000).toISOString();
const pub = (u) => ({ id: u.id, username: u.username, displayName: u.displayName, avatarUrl: u.avatarUrl });
const story = (id, userId, minAgo, { seen = false, audience = 'all', caption = '' } = {}) => ({
  id, userId, kind: 'photo', audience, body: caption ? { caption } : {}, mediaUrl: scene, thumbUrl: scene, mediaType: 'image',
  createdAt: iso(minAgo), expiresAt: new Date(Date.now() + (1440 - minAgo) * 60000).toISOString(), seen, reaction: null,
});

// My list (owner view): Ayşe, Zeynep, Can, Kerem, Selin.
let LIST = [AYSE.id, ZEYNEP.id, CAN.id, KEREM.id, SELIN.id];
const calls = [];
function feed() {
  return {
    ready: true,
    me: { stories: [] },
    people: [
      { user: pub(AYSE), stories: [story('cf-a1', AYSE.id, 120, { audience: 'close', caption: "Moda'da gün batımı" })], latestAt: iso(120), allSeen: false, muted: false },
      { user: pub(ZEYNEP), stories: [story('cf-z1', ZEYNEP.id, 150, { audience: 'close' })], latestAt: iso(150), allSeen: false, muted: false },
      { user: pub(MERT), stories: [story('cf-m1', MERT.id, 200)], latestAt: iso(200), allSeen: false, muted: false },
      { user: pub(CAN), stories: [story('cf-c1', CAN.id, 300, { seen: true })], latestAt: iso(300), allSeen: true, muted: false },
    ],
  };
}
const row = (u, extra = {}) => ({ ...pub(u), onList: LIST.includes(u.id), ...extra });
function manage() {
  const sorted = [...FRIENDS].sort((a, b) => a.displayName.localeCompare(b.displayName, 'tr'));
  return {
    ready: true,
    max: 50,
    list: LIST.map((id) => FRIENDS.find((f) => f.id === id)).filter(Boolean).map((u) => row(u)),
    friends: sorted.map((u) => row(u)),
    suggestions: [row(MERT, { messages: 214 }), row(ELIF, { messages: 37 })].filter((s) => !s.onList),
  };
}
const status = () => ({ ready: true, max: 50, ids: [...LIST], count: LIST.length, friendIds: FRIENDS.map((f) => f.id) });

function dmMessages(peer) {
  if (peer !== AYSE.id) return [];
  const base = (i, from, to, text) => ({ id: `cf-d-${i}`, from: pub(from), to: { id: to.id }, text, mediaUrl: null, mediaType: null, timestamp: iso(40 - i * 4), deliveredAt: iso(40 - i * 4), readAt: null, editHistory: [], reactions: [] });
  return [
    base(1, AYSE, ME, 'Akşam sesli sohbete geliyor musun?'),
    base(2, ME, AYSE, 'Gelirim. 21:00 gibi girerim.'),
    base(3, AYSE, ME, "Bu arada Moda'daki fotoğrafı hikâyeme koydum, yalnızca yakın arkadaşlarıma."),
  ];
}

function api(p, method, body) {
  if (/\/auth\/me$/.test(p)) return { user: ME };
  if (/\/auth\/users\/[^/]+$/.test(p)) {
    const id = p.split('/').pop();
    const u = FRIENDS.find((f) => f.id === id) || ME;
    return { user: { ...u, bio: 'Fotoğraf, kahve ve gece oyunları.' } };
  }
  if (/\/api\/close-friends$/.test(p)) {
    if (method === 'PUT') {
      calls.push({ kind: 'put-list', ids: body && body.ids });
      LIST = Array.isArray(body && body.ids) ? body.ids.map(String) : LIST;
      return { ok: true, ...status() };
    }
    return status();
  }
  if (/\/api\/close-friends\/manage$/.test(p)) return manage();
  if (/\/api\/close-friends\/[^/]+$/.test(p)) {
    const id = p.split('/').pop();
    if (method === 'PUT') { calls.push({ kind: 'add', id }); if (!LIST.includes(id)) LIST = [...LIST, id]; }
    if (method === 'DELETE') { calls.push({ kind: 'remove', id }); LIST = LIST.filter((x) => x !== id); }
    return { ok: true, ...status(), onList: LIST.includes(id) };
  }
  if (/\/api\/stories\/feed$/.test(p)) return feed();
  if (/\/api\/stories\/user\//.test(p)) {
    const id = decodeURIComponent(p.split('/').pop());
    const pr = feed().people.find((x) => x.user.id === id);
    return pr ? { ready: true, user: pr.user, stories: pr.stories, muted: false } : { __status: 404, ok: false, code: 'not_found' };
  }
  if (/\/api\/stories\/settings$/.test(p)) return { ready: true, hideFrom: [], replies: 'friends', notifyReplies: true, notifyNew: false, muted: [] };
  if (/\/api\/stories\/[^/]+\/view$/.test(p)) return { ok: true, created: true };
  if (/\/api\/stories\/[^/]+\/stickers$/.test(p)) return { ready: true, owner: false, results: {} };
  if (/\/api\/stories\/?$/.test(p) && method === 'POST') {
    const text = (body && body.__raw) || '';
    const metaM = text.match(/name="meta"\r\n\r\n([\s\S]*?)\r\n--/);
    let meta = null;
    try { meta = JSON.parse(Buffer.from(metaM ? metaM[1] : 'null', 'latin1').toString('utf8')); } catch { meta = null; }
    calls.push({ kind: 'create', meta });
    return { id: `new-${calls.length}`, userId: ME.id, kind: meta && meta.kind, audience: (meta && meta.audience) || 'all', body: (meta && meta.body) || {}, mediaUrl: null, thumbUrl: null, createdAt: new Date().toISOString(), expiresAt: iso(-1440), seen: false, reaction: null, viewCount: 0 };
  }
  if (/\/friends\/mutual\//.test(p)) return { mutualFriends: [], mutualServers: [] };
  if (/\/promo\/popup$/.test(p)) return { popup: null };
  if (/\/dm\/[^/]+\/messages$/.test(p)) {
    const peer = p.split('/').slice(-2, -1)[0];
    return { withUserId: peer, messages: dmMessages(peer), hasMore: false };
  }
  if (/\/dm\/previews$/.test(p)) {
    const prev = {}; const act = {};
    FRIENDS.slice(0, 5).forEach((f, i) => { prev[f.id] = ["Moda'daki fotoğrafı hikâyeme koydum", 'Seri kartını paylaştım, 30 gün', 'Yarın görüşürüz', 'Tamamdır', 'Oyuna giriyorum'][i]; act[f.id] = iso(10 + i * 30); });
    return { dmPreviewsByPeer: prev, dmLastActivityByPeer: act, previews: {} };
  }
  if (/\/friends(\/list)?$/.test(p)) return { friends: FRIENDS };
  const last = p.split('/').filter(Boolean).pop() || 'items';
  const out = { items: [], friends: [], requests: [], servers: [], groups: [], conversations: [], messages: [], notifications: [], prefs: {} };
  out[last] = Array.isArray(out[last]) ? out[last] : [];
  return out;
}
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.webmanifest': 'application/manifest+json', '.txt': 'text/plain', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.webm': 'video/webm', '.mp4': 'video/mp4', '.wasm': 'application/wasm' };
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
    const parts = [];
    req.on('data', (c) => parts.push(c));
    req.on('end', () => {
      const buf = Buffer.concat(parts);
      let body = null;
      const ct = String(req.headers['content-type'] || '');
      if (ct.includes('json')) { try { body = JSON.parse(buf.toString('utf8') || 'null'); } catch { body = null; } } else if (buf.length) body = { __raw: buf.toString('latin1') };
      const out = api(url.pathname, req.method, body);
      const code = out && out.__status ? out.__status : 200;
      if (out && out.__status) delete out.__status;
      res.writeHead(code, { 'content-type': 'application/json' });
      res.end(JSON.stringify(out));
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
    socket.emit('users:update', [ME, ...FRIENDS].map((u) => ({ ...pub(u), status: 'online' })));
    socket.on('app:ping', (ack) => { if (typeof ack === 'function') ack(Date.now()); });
  });
  return new Promise((resolve) => server.listen(PORT, '127.0.0.1', () => resolve({ server, io })));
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
async function closeLayers(page) {
  for (let i = 0; i < 4; i += 1) {
    if (!(await page.$('.stv-root, [data-testid="clf-window"], .ctxm, [data-testid="sto-menu-open"]'))) return;
    await page.keyboard.press('Escape');
    await sleep(300);
  }
}
async function dismissBanner(page) {
  await page.evaluate(() => { const b = document.querySelector('.app-notif-banner'); const btns = b ? b.querySelectorAll('button') : []; if (btns.length) btns[btns.length - 1].click(); });
  await sleep(300);
}
const ringOf = (name) => {
  const rows = [...document.querySelectorAll('.dm-item, [data-conv-key], .conv-row, .conv-group-wrap')].filter((r) => r.getBoundingClientRect().width > 0 && (r.textContent || '').includes(name));
  const ring = rows.map((r) => r.querySelector('[data-story-ring]')).find(Boolean);
  return ring ? ring.getAttribute('data-story-ring') : 'none';
};
const lastCall = (kind) => [...calls].reverse().find((c) => c.kind === kind) || null;

async function runDevice(browser, base, dev) {
  const d = DEV[dev];
  LIST = [AYSE.id, ZEYNEP.id, CAN.id, KEREM.id, SELIN.id];
  const ctx = await browser.newContext({ viewport: d.viewport, deviceScaleFactor: d.deviceScaleFactor, isMobile: d.isMobile, hasTouch: d.hasTouch, ...(d.userAgent ? { userAgent: d.userAgent } : {}), locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: d.light ? 'light' : 'dark' });
  await ctx.route('**/*', (r) => {
    const u = r.request().url();
    if (/^(data|blob):/.test(u) || u.startsWith(base)) return r.continue();
    return r.abort();
  });
  await ctx.addInitScript(([apiBase, me, light, phone]) => {
    window.__DESCALL_API_URL__ = apiBase; window.__DESCALL_SOCKET_URL__ = apiBase;
    try { Object.defineProperty(Navigator.prototype, 'hardwareConcurrency', { get: () => 8 }); } catch { /* ignore */ }
    if (!sessionStorage.getItem('cf-init')) {
      sessionStorage.setItem('cf-init', '1');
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
  const tag = dev;

  try {
    await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitFor(page, `${dev} chat list`, () => ({ ok: [...document.querySelectorAll('.dm-name, .dnav-row-name, .dnav-nm, b')].some((e) => e.textContent.trim().startsWith('Ayşe') && e.getBoundingClientRect().width > 0) }), null, 30000);
    await waitFor(page, `${dev} splash gone`, () => ({ ok: !document.getElementById('boot-splash') }), null, 15000);
    await dismissBanner(page);

    // --- rings
    const rings = await waitFor(page, 'rings', (fn) => {
      const f = new Function(`return (${fn})`)();
      const r = { ayse: f('Ayşe'), zeynep: f('Zeynep'), mert: f('Mert'), can: f('Can') };
      return { ok: r.ayse === 'close', ...r };
    }, ringOf.toString(), 10000).catch((e) => ({ ok: false, why: e.message }));
    check(rings.ayse === 'close' && rings.zeynep === 'close' && rings.mert === 'unseen' && rings.can === 'seen', `DM rows: Ayşe ${rings.ayse}, Zeynep ${rings.zeynep}, Mert ${rings.mert}, Can ${rings.can}`);
    const strip = await page.evaluate((variant) => {
      const s = document.querySelector(`[data-testid="sto-strip-${variant}"]`);
      const ring = (id) => { const b = s && s.querySelector(`[data-testid="sto-strip-${id}"] [data-story-ring]`); return b ? b.getAttribute('data-story-ring') : 'none'; };
      const lg = document.querySelector('[data-testid="clf-legend"]');
      return { ok: !!s, legend: lg ? lg.textContent.replace(/\s+/g, ' ').trim() : '' };
    }, d.isMobile ? 'phone' : 'desk');
    check(strip.ok, 'stories strip shown');
    if (!d.isMobile) check(/Yakın arkadaşlar/.test(strip.legend) && /Tüm arkadaşlar/.test(strip.legend), `legend "${strip.legend}"`);
    // The green ring really is green (first gradient stop).
    const stop = await page.evaluate(() => {
      const r = document.querySelector('[data-story-ring="close"]');
      const s = r && r.querySelector('stop');
      return s ? (s.getAttribute('stop-color') || getComputedStyle(s).stopColor) : '';
    });
    check(/7CF2A6/i.test(stop) || /124, 242, 166/.test(stop), `green ring stop (${stop})`);
    await shot(page, `rings-${tag}`);

    // --- right click on Mert's row (desktop): add to close friends + undo
    if (!d.isMobile) {
      await page.evaluate(() => {
        const rows = [...document.querySelectorAll('.dm-item, [data-conv-key], .conv-row')].filter((r) => r.getBoundingClientRect().width > 0 && (r.textContent || '').includes('Mert'));
        const r = rows[0].getBoundingClientRect();
        rows[0].dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 40, clientY: r.top + 20 }));
      });
      const menu = await waitFor(page, 'row menu', () => {
        const b = document.querySelector('[data-testid="sto-menu-close"]');
        return { ok: !!b && /Yakın arkadaşlara ekle/.test(b.textContent), text: b ? b.textContent.replace(/\s+/g, ' ').trim() : '' };
      }, null, 6000).catch((e) => ({ ok: false, why: e.message }));
      check(menu.ok, `row menu has "Yakın arkadaşlara ekle" (${menu.text || menu.why})`);
      await sleep(450);
      await shot(page, `menu-${tag}`);
      if (menu.ok) {
        await page.click('[data-testid="sto-menu-close"]');
        await sleep(600);
        check(lastCall('add') && lastCall('add').id === MERT.id, 'PUT /api/close-friends/<Mert>');
        const toast = await waitFor(page, 'add toast', () => {
          const t = [...document.querySelectorAll('.t2')].find((n) => /yakın arkadaş/i.test(n.textContent));
          return { ok: !!t, text: t ? t.textContent.replace(/\s+/g, ' ').trim() : '' };
        }, null, 5000).catch(() => ({ ok: false, text: '' }));
        check(toast.ok && /Geri al/.test(toast.text), `toast "${toast.text.slice(0, 90)}"`);
        if (toast.ok) {
          await page.evaluate(() => { const t = [...document.querySelectorAll('.t2')].find((n) => /yakın arkadaş/i.test(n.textContent)); const b = [...t.querySelectorAll('button')].find((x) => /Geri al/.test(x.textContent)); if (b) b.click(); });
          await sleep(600);
          check(lastCall('remove') && lastCall('remove').id === MERT.id, 'Geri al = DELETE /api/close-friends/<Mert>');
        }
      }
      await closeLayers(page);
    }

    // --- open the DM with Ayşe: header line
    await page.evaluate(() => {
      const rows = [...document.querySelectorAll('.dm-item, [data-conv-key], .conv-row, .conv-group-wrap')].filter((r) => r.getBoundingClientRect().width > 0 && (r.textContent || '').includes('Ayşe'));
      const target = rows[0].querySelector('.dm-name, .dnav-row-name, b') || rows[0];
      target.click();
    });
    await waitFor(page, 'dm open', () => ({ ok: document.querySelectorAll('.message-bubble[data-message-id]').length >= 3 }), null, 10000);
    await sleep(700);
    const head = await page.evaluate(() => ({
      ring: (document.querySelector('[data-testid="sto-ring-header"]') || { getAttribute: () => 'none' }).getAttribute('data-story-ring'),
      sub: ((document.querySelector('.header-subtitle') || {}).textContent || '').trim(),
    }));
    check(head.ring === 'close' && /yakın arkadaş hikâyesi/.test(head.sub), `DM header ring ${head.ring}, "${head.sub}"`);

    // --- hover card (desktop)
    if (!d.isMobile) {
      const avs = await page.$$('.message-avatar');
      let hovered = false;
      for (const a of avs) {
        const isAyse = await a.evaluate((n) => (n.closest('[data-message-id]') || n.parentElement).textContent.includes('Ayşe'));
        if (isAyse) { await a.hover(); hovered = true; break; }
      }
      const hc = hovered ? await waitFor(page, 'hover card', () => {
        const c = document.querySelector('[data-testid="clf-hover"]');
        const chip = document.querySelector('[data-testid="clf-chip"]');
        const see = document.querySelector('[data-testid="clf-hover-see"]');
        return { ok: !!c && !!chip, chip: chip ? chip.textContent.trim() : '', see: see ? see.className : '', text: c ? c.textContent.replace(/\s+/g, ' ') : '' };
      }, null, 6000).catch((e) => ({ ok: false, why: e.message })) : { ok: false, why: 'no avatar' };
      check(hc.ok && /Yakın arkadaş/.test(hc.chip) && /grn/.test(hc.see) && /Seni yakın arkadaşı yaptı/.test(hc.text), `hover card chip "${hc.chip}", see ${hc.see}`);
      if (hc.ok) {
        await page.click('[data-testid="clf-hover-more"]');
        const more = await waitFor(page, 'hover menu', () => {
          const m = document.querySelector('.clf-hc-menu');
          if (!m) return { ok: false };
          const items = [...m.querySelectorAll('button, [role="menuitem"]')].map((b) => b.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean);
          const green = m.querySelector('.is-green');
          return { ok: items.length >= 4, items, green: green ? green.textContent.trim() : '' };
        }, null, 5000).catch((e) => ({ ok: false, items: [], why: e.message }));
        check(more.ok && /Yakın arkadaşlardan çıkar/.test(more.green), `hover "…" menu: ${(more.items || []).join(' / ')}`);
        await sleep(350);
        const still = await page.evaluate(() => ({ card: !!document.querySelector('[data-testid="clf-hover"]'), menu: !!document.querySelector('.clf-hc-menu') }));
        check(still.card && still.menu, `hover card and its menu stay open (${JSON.stringify(still)})`);
        await shot(page, `hover-${tag}`);
      }
      await page.keyboard.press('Escape');
      await page.mouse.move(5, 5);
      await sleep(500);
    } else {
      await shot(page, `chat-${tag}`);
    }

    // --- viewer on Ayşe's close story
    await page.evaluate((id) => window.dispatchEvent(new CustomEvent('descall:story-view', { detail: { userId: id } })), AYSE.id);
    const vw = await waitFor(page, 'viewer', () => {
      const pill = document.querySelector('[data-testid="clf-pill"]');
      const prog = document.querySelector('.clf-prog');
      return { ok: !!pill && !!prog, pill: pill ? pill.textContent.trim() : '' };
    }, null, 10000).catch((e) => ({ ok: false, why: e.message }));
    check(vw.ok && /Yakın arkadaşlar/.test(vw.pill), `viewer pill "${vw.pill || vw.why}" + green progress`);
    await sleep(1200);
    await shot(page, `viewer-${tag}`);
    await closeLayers(page);

    // --- composer: audience
    await page.evaluate(() => window.dispatchEvent(new CustomEvent('descall:story-compose', { detail: { kind: 'text' } })));
    await waitFor(page, 'text mode', () => ({ ok: !!document.querySelector('[data-testid="stv-text-input"]') }), null, 10000);
    await page.fill('[data-testid="stv-text-input"]', "Moda'da gün batımı");
    if (d.isMobile) {
      await page.click('[data-testid="ste-text-done"]').catch(() => {});
      const bar = await waitFor(page, 'phone share bar', () => ({ ok: !!document.querySelector('[data-testid="clf-pbar"]') && !!document.querySelector('[data-testid="clf-pbar-close"]') }), null, 6000).catch((e) => ({ ok: false, why: e.message }));
      check(bar.ok, 'phone: Hikâyen / Yakın arkadaşlar pills');
      await sleep(300);
      await shot(page, `composer-${tag}`);
      if (bar.ok) {
        await page.click('[data-testid="clf-pbar-close"]');
        await sleep(900);
        const c = lastCall('create');
        check(c && c.meta && c.meta.audience === 'close', `phone close pill posts audience "close" (${c && c.meta && c.meta.audience})`);
      }
    } else {
      await page.click('[data-testid="stv-share"]');
      const step = await waitFor(page, 'audience step', () => {
        const s = document.querySelector('[data-testid="clf-aud-step"]');
        return { ok: !!s, text: s ? s.textContent.replace(/\s+/g, ' ').trim().slice(0, 160) : '' };
      }, null, 6000).catch((e) => ({ ok: false, why: e.message }));
      check(step.ok && /Kimler görsün/.test(step.text), `audience step "${(step.text || step.why || '').slice(0, 60)}"`);
      if (step.ok) {
        await page.click('[data-testid="clf-aud-close"]');
        await sleep(400);
        const sel = await page.evaluate(() => ({
          share: ((document.querySelector('[data-testid="clf-aud-share"]') || {}).textContent || '').trim(),
          row: (document.querySelector('[data-testid="clf-aud-close"]') || {}).className || '',
          all: (document.querySelector('[data-testid="clf-aud-all"]') || {}).className || '',
          frame: (document.querySelector('.clf-frame') || {}).className || '',
          css: (() => { const q = (x) => document.querySelector(x); const cs = (x, k) => (q(x) ? getComputedStyle(q(x))[k] : 'none'); return { focus: (document.activeElement && document.activeElement.getAttribute('data-testid')) || (document.activeElement && document.activeElement.className) || '', abg: cs('[data-testid="clf-aud-all"]', 'backgroundColor'), ash: cs('[data-testid="clf-aud-all"]', 'boxShadow'), aol: cs('[data-testid="clf-aud-all"]', 'outlineStyle'), rc: cs('[data-testid="clf-aud-close"] .clf-radio', 'boxShadow'), ra: cs('[data-testid="clf-aud-all"] .clf-radio', 'boxShadow'), fr: cs('.clf-frame', 'boxShadow'), steps: document.querySelectorAll('[data-testid="clf-aud-step"]').length }; })(),
          rowH: Math.round((document.querySelector('[data-testid="clf-aud-close"]') || { getBoundingClientRect: () => ({ height: 0 }) }).getBoundingClientRect().height),
        }));
        check(/\bon\b/.test(sel.row) && /\bg\b/.test(sel.row) && !/\bon\b/.test(sel.all) && /\bg\b/.test(sel.frame) && /37, 201, 120/.test(sel.css.rc) && /47, 210, 122/.test(sel.css.fr) && !/7px/.test(sel.css.ra) && !/0\.12\)/.test(sel.css.abg), `close row picked + green frame (${JSON.stringify(sel)})`);
        check(/Yakın arkadaşlarla paylaş/.test(sel.share), `share button "${sel.share}"`);
        await shot(page, `composer-${tag}`);
        await page.click('[data-testid="clf-aud-share"]');
        await sleep(900);
        const c = lastCall('create');
        check(c && c.meta && c.meta.audience === 'close', `desktop share posts audience "close" (${c && c.meta && c.meta.audience})`);
      }
    }
    await closeLayers(page);
    await sleep(600);

    // --- list window
    if (!d.isMobile) {
      await page.goto(base + '/friends', { waitUntil: 'domcontentloaded' });
      await waitFor(page, 'friends page', () => ({ ok: !!document.querySelector('[data-testid="clf-open"]') }), null, 30000).catch(() => null);
      await dismissBanner(page);
      const btn = await page.$('[data-testid="clf-open"]');
      check(!!btn, 'friends page header "Yakın arkadaşlar" button');
      if (btn) await btn.click();
      else await page.evaluate(() => window.dispatchEvent(new CustomEvent('descall:close-friends-open', { detail: {} })));
    } else {
      await dismissBanner(page);
      await page.evaluate(() => window.dispatchEvent(new CustomEvent('descall:close-friends-open', { detail: {} })));
    }
    const win = await waitFor(page, 'list window', () => {
      const w = document.querySelector('[data-testid="clf-window"]');
      if (!w) return { ok: false };
      const tabs = [...w.querySelectorAll('[data-testid^="clf-tab-"]')].map((b) => b.textContent.replace(/\s+/g, ' ').trim());
      const rows = [...w.querySelectorAll('[data-testid^="clf-row-"]')].map((r) => r.getAttribute('data-testid'));
      return { ok: rows.length >= 5, tabs, rows };
    }, null, 8000).catch((e) => ({ ok: false, tabs: [], rows: [], why: e.message }));
    check(win.ok && win.tabs.length === 3 && /Listen · 5/.test(win.tabs[0] || ''), `list window tabs ${win.tabs.join(' / ')}`);
    check(win.rows.includes('clf-row-mert'), 'Mert in the suggestions');
    await sleep(400);
    await shot(page, `list-${tag}`);
    if (win.ok) {
      await page.click('[data-testid="clf-row-mert"]');
      await sleep(200);
      await page.click('[data-testid="clf-done"]');
      await sleep(700);
      const put = lastCall('put-list');
      check(put && Array.isArray(put.ids) && put.ids.includes(MERT.id) && put.ids.length === 6, `Bitti = PUT /api/close-friends with 6 ids (${put && put.ids && put.ids.length})`);
    }
    await closeLayers(page);

    if (errors.length) check(false, `page errors: ${errors.slice(0, 3).join(' | ')}`);
  } catch (err) {
    problems.push(`${dev}: ${err.message}`);
    await shot(page, `fail-${tag}`).catch(() => {});
  }
  await ctx.close();
  return problems;
}

(async () => {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) { console.log('[e2e-clf] FAIL no dist at', DIST); process.exit(1); }
  const { server, io } = await startServer();
  const base = `http://127.0.0.1:${PORT}`;
  const browser = await pw.chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--disable-gpu'] });
  const problems = [];
  for (const dev of DEVICES) {
    log(`--- ${dev}`);
    problems.push(...(await runDevice(browser, base, dev)));
  }
  await browser.close();
  io.close();
  server.close();
  if (problems.length) { console.log('[e2e-clf] FAIL', problems.join('\n  ')); process.exit(1); }
  console.log('[e2e-clf] OK');
  process.exit(0);
})().catch((e) => { console.log('[e2e-clf] FAIL', e && e.stack); process.exit(1); });
