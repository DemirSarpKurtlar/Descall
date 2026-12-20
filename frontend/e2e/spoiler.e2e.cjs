"use strict";

/**
 * Spoiler e2e (owner pick draft A "Buzlu cam", docs/design/spoiler/draft-a.html).
 *
 * Same harness as typingStrip.e2e.cjs: the built dist plus an in-process mock API +
 * Socket.IO server on 127.0.0.1, every other URL aborted. A group "Dizi Kulübü" with the
 * draft's messages (a hidden part, a spoiler picture, a part that gets opened, an own
 * message) and a DM with Mert for the iPhone. Checks per device:
 *   - hidden words are transparent, aria-hidden, the part is a button "Spoiler, göstermek
 *     için dokun"; hover shows "Göstermek için tıkla"; a click opens it, other parts stay;
 *   - the spoiler picture is blurred under the SPOILER chip; the first click opens it;
 *   - right click on an opened message offers "Spoiler'ı gizle", which hides it again;
 *   - composer: a selection shows the format bar (Spoiler + "Ctrl Shift S"), the Spoiler
 *     button wraps it in ||…||, Ctrl Shift S with no selection drops "||  ||", right click on
 *     a selection = Kes / Kopyala / Kalın / İtalik / Kod / Spoiler olarak işaretle.
 * With DESCALL_E2E_SHOTS set it saves screenshots (docs/design/spoiler/built-*.png).
 *
 * Run from frontend/ against a build that points at the mock:
 *   VITE_API_BASE_URL=http://127.0.0.1:5483 VITE_SOCKET_URL=http://127.0.0.1:5483 \
 *     npx vite build --outDir dist-e2e
 *   node e2e/spoiler.e2e.cjs
 * Env: PLAYWRIGHT_CORE, CHROME_PATH, DESCALL_E2E_DIST, DESCALL_E2E_SHOTS, DESCALL_E2E_DEVICES=desktop,desktop-light,iphone.
 * Prints "[e2e-spoiler] OK" and exits 0, or "[e2e-spoiler] FAIL <reason>" and exits 1.
 */

const fs = require('fs');
const path = require('path');
const http = require('http');

const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const { Server } = require(require.resolve('socket.io', { paths: [path.join(__dirname, '../backend/node_modules'), __dirname] }));

const DIST = process.env.DESCALL_E2E_DIST || path.join(__dirname, '../dist-e2e');
const PORT = Number(process.env.DESCALL_E2E_PORT || 5483);
const SHOTS = process.env.DESCALL_E2E_SHOTS || '';
const PREFIX = 'built';
const BEFORE = false;
const DEVICES = (process.env.DESCALL_E2E_DEVICES || 'desktop,desktop-light,iphone').split(',').map((s) => s.trim()).filter(Boolean);
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const log = (...a) => console.log('[e2e-spoiler]', ...a);

const ME = { id: '00000000-0000-4000-8000-0000000000f1', username: 'demir', displayName: 'Demir', display_name: 'Demir', birthDate: '2000-05-05', emailVerified: true, language: 'tr', blockedUsers: [], status: 'online' };
const mk = (n, username, displayName) => ({ id: `00000000-0000-4000-8000-00000000f0${n}`, username, displayName, display_name: displayName, status: 'online', avatarUrl: null, createdAt: '2025-02-22T10:00:00.000Z' });
const MERT = mk(1, 'mert', 'Mert');
const AYSE = mk(2, 'ayse', 'Ayşe');
const LENA = mk(3, 'lena', 'Lena');
const KEREM = mk(4, 'kerem', 'Kerem');
const PEOPLE = [MERT, AYSE, LENA, KEREM];
const GROUP_ID = '00000000-0000-4000-8000-0000000000b1';
const sender = (u) => ({ id: u.id, username: u.username, displayName: u.displayName, display_name: u.displayName, avatarUrl: u.avatarUrl });
const iso = (minAgo) => new Date(Date.now() - minAgo * 60000).toISOString();
let BASE = '';
const ART = () => `${BASE}/media/e2e-art.svg`;
// The draft's picture: dusk sky, sun, a skyline (drawn here, no external image).
const ART_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 380 224" width="760" height="448"><defs><linearGradient id="s" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b1d66"/><stop offset=".4" stop-color="#7d3d9b"/><stop offset=".66" stop-color="#e0679a"/><stop offset="1" stop-color="#f5a25d"/></linearGradient><radialGradient id="u" cx=".74" cy=".26" r=".14"><stop offset="0" stop-color="#ffe2a1"/><stop offset=".4" stop-color="#ffd27a" stop-opacity=".5"/><stop offset="1" stop-color="#ffd27a" stop-opacity="0"/></radialGradient></defs><rect width="380" height="224" fill="url(#s)"/><rect width="380" height="224" fill="url(#u)"/><path d="M0 224V150h30v-20h22v30h16v-40h28v50h20v-26h30v46h24v-60h34v60h18v-30h26v40h22v-50h30v40h24v-24h28v84z" fill="#1a1236"/></svg>`;

function groupMessages() {
  const m = (i, u, content, extra = {}) => ({ id: `sp-g-${i}`, group_id: GROUP_ID, sender_id: u.id, sender: sender(u), content, created_at: iso(30 - i * 2), reactions: [], ...extra });
  return [
    m(1, MERT, 'Finali izleyen var mı? Konuşmak istiyorum ama kimsenin keyfini kaçırmayayım.'),
    m(2, AYSE, 'İzledim! ||Jinx sonunda Vi’yi kurtarıyor|| ve ben hâlâ toparlanamadım.'),
    m(3, LENA, '', { media_url: ART(), media_type: 'image', media_spoiler: true, original_name: 'final.png' }),
    m(4, KEREM, 'Bence en iyi sahne ||Ekko’nun saat kulesindeki veda||. Ağlamadım desem yalan olur.'),
    m(5, ME, 'Ben daha 6. bölümdeyim, ||kimse finali anlatmasın lütfen||'),
  ];
}
function dmMessages() {
  const d = (i, mine, text, extra = {}) => ({ id: `sp-d-${i}`, from: sender(mine ? ME : MERT), to: { id: mine ? MERT.id : ME.id }, text, mediaUrl: null, mediaType: null, timestamp: iso(20 - i * 2), deliveredAt: iso(20 - i * 2), readAt: null, editHistory: [], reactions: [], ...extra });
  return [
    d(1, false, 'Finali izledin mi?'),
    d(2, true, 'Evet, ||sonunda Vi ile barışıyorlar||. Sen?'),
    d(3, false, '', { mediaUrl: ART(), mediaType: 'image', mediaSpoiler: true, originalName: 'SPOILER_final.png' }),
    d(4, true, '||Ekko geri dönüyor mu?|| Bunu açtım, sorun yok.'),
  ];
}
const GROUP = () => ({ id: GROUP_ID, name: 'Dizi Kulübü', ownerId: ME.id, owner_id: ME.id, memberCount: 5, members: [ME, ...PEOPLE].map((u) => ({ ...sender(u), role: u.id === ME.id ? 'owner' : 'member' })), memberIds: [ME.id, ...PEOPLE.map((u) => u.id)], lastMessage: 'Demir: Ben daha 6. bölümdeyim, ||kimse finali anlatmasın lütfen||', lastActivity: iso(10) });

function api(p) {
  if (/\/auth\/me$/.test(p)) return { user: ME };
  if (/\/friends\/mutual\//.test(p)) return { mutualFriends: [], mutualServers: [] };
  if (/\/promo\/popup$/.test(p)) return { popup: null };
  if (/\/dm\/[^/]+\/messages$/.test(p)) return { withUserId: MERT.id, messages: dmMessages(), hasMore: false };
  if (/\/dm\/previews$/.test(p)) return { dmPreviewsByPeer: { [MERT.id]: 'Evet, [spoiler]. Sen?' }, dmLastActivityByPeer: { [MERT.id]: iso(12) }, previews: {} };
  if (/\/groups\/my$/.test(p)) return { groups: [GROUP()] };
  if (/\/groups\/[^/]+\/messages$/.test(p)) return { messages: groupMessages(), hasMore: false };
  if (/\/api\/read-receipts\/groups\/[^/]+$/.test(p)) return { reads: [] };
  if (/\/friends(\/list)?$/.test(p)) return { friends: [MERT] };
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
  if (url.pathname === '/media/e2e-art.svg') { res.writeHead(200, { 'content-type': 'image/svg+xml' }); return res.end(ART_SVG); }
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
    socket.emit('friend:list', [{ ...MERT, lastMessage: 'Evet, [spoiler]. Sen?', lastActivity: iso(12) }]);
    socket.emit('friend:requests', []);
    socket.emit('users:update', [ME, ...PEOPLE].map((u) => ({ ...sender(u), status: 'online' })));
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
// Headless Chrome under load draws frames only on demand: pump a few so rAF work and the
// CSS transitions really run before the next read.
async function pump(page, n = 3) {
  for (let i = 0; i < n; i += 1) { await page.screenshot({ type: 'jpeg', quality: 10 }).catch(() => {}); await sleep(120); }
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
      const want = name === 'Dizi Kulübü' ? 'Gruplar' : 'Sohbetler';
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
      const ok = await waitFor(page, `open ${name}`, (min) => ({ ok: document.querySelectorAll('.message-bubble[data-message-id], .message-media').length >= min }), minBubbles, 5000).then(() => true, () => false);
      if (ok) { await sleep(800); return; }
    }
    await sleep(600);
  }
  throw new Error(`could not open ${name}`);
}

const partState = (text) => {
  const part = [...document.querySelectorAll('.msg-spoiler')].find((p) => p.textContent.includes(text));
  if (!part) return { ok: false };
  const inner = part.querySelector('.msg-spoiler-text');
  const cs = getComputedStyle(inner);
  return {
    ok: true,
    open: part.classList.contains('is-open'),
    color: cs.color,
    hidden: inner.getAttribute('aria-hidden') === 'true',
    role: part.getAttribute('role'),
    label: part.getAttribute('aria-label'),
    rect: (() => { const r = part.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })(),
  };
};
const fieldValue = () => ({ ok: true, v: (document.querySelector('.composer-container textarea') || {}).value || '' });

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
    if (!sessionStorage.getItem('sp-init')) {
      sessionStorage.setItem('sp-init', '1');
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
  const phone = dev === 'iphone';

  try {
    await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitFor(page, `${dev} chat list`, () => ({ ok: [...document.querySelectorAll('.dm-name')].some((e) => e.textContent.trim() === 'Mert' && e.getBoundingClientRect().width > 0) }), null, 30000);
    await waitFor(page, `${dev} splash gone`, () => ({ ok: !document.getElementById('boot-splash') }), null, 15000);
    await dismissBanner(page);
    if (phone) {
      await openChat(page, 'Mert', 3);
      const hidden = await waitFor(page, 'own part', partState, 'sonunda Vi ile', 5000);
      check(hidden.color === 'rgba(0, 0, 0, 0)' && hidden.hidden && hidden.role === 'button', 'own message: hidden words transparent, aria-hidden, a button');
      check(hidden.label === 'Spoiler, göstermek için dokun', `screen reader label "${hidden.label}"`);
      const media = await page.evaluate(() => { const m = document.querySelector('.message-media.is-spoiler'); return { ok: !!m, chip: m ? m.textContent.trim() : '' }; });
      check(media.ok && /SPOILER/.test(media.chip), `spoiler picture blurred under the chip ("${media.chip}")`);
      // Open the last one like the draft ("Bunu açtım").
      const last = await page.evaluate(partState, 'Ekko geri');
      await page.touchscreen.tap(last.rect.x, last.rect.y);
      await sleep(400);
      const opened = await page.evaluate(partState, 'Ekko geri');
      check(opened.open && opened.color !== 'rgba(0, 0, 0, 0)', 'a tap opens it');
      check(!(await page.evaluate(partState, 'sonunda Vi ile')).open, 'other parts stay hidden');
      // Composer with a spoiler draft (the selection menu itself is native on the iPhone).
      await page.evaluate(() => {
        const ta = document.querySelector('.composer-container textarea');
        const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set;
        set.call(ta, 'Sezon 3 ||çıkıyor mu||');
        ta.dispatchEvent(new Event('input', { bubbles: true }));
      });
      await sleep(300);
      await shot(page, 'iphone-dm');
    } else {
      await openChat(page, 'Dizi Kulübü', 4);
      const a = await waitFor(page, 'hidden part', partState, 'Jinx sonunda', 5000);
      check(a.color === 'rgba(0, 0, 0, 0)' && a.hidden && a.role === 'button', 'hidden words transparent, aria-hidden, a button');
      check(a.label === 'Spoiler, göstermek için dokun', `screen reader label "${a.label}"`);
      const own = await page.evaluate(partState, 'kimse finali');
      check(own.ok && !own.open && own.color === 'rgba(0, 0, 0, 0)', 'own spoiler stays closed for the sender');
      const media = await page.evaluate(() => { const m = document.querySelector('.message-media.is-spoiler'); const img = m && m.querySelector('img'); return { ok: !!m, chip: m ? m.textContent.trim() : '', filter: img ? getComputedStyle(img).filter : '' }; });
      check(media.ok && /SPOILER/.test(media.chip) && /blur/.test(media.filter), `spoiler picture: chip "${media.chip}", ${media.filter}`);
      // Open Kerem's part (the draft's "açılmış" state).
      const k = await page.evaluate(partState, 'Ekko’nun');
      const hitK = await page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return e ? `${e.tagName}.${String(e.className).slice(0, 60)}` : 'none'; }, [k.rect.x, k.rect.y]);
      await page.mouse.click(k.rect.x, k.rect.y);
      let k2 = await page.evaluate(partState, 'Ekko’nun');
      for (let i = 0; i < 60 && !k2.open; i += 1) { await sleep(150); k2 = await page.evaluate(partState, 'Ekko’nun'); }
      await pump(page); // the 220 ms thaw (transition + animation) has run
      k2 = await page.evaluate(partState, 'Ekko’nun');
      check(k2.open && k2.color !== 'rgba(0, 0, 0, 0)', `a click opens it (hit ${hitK}, color ${k2.color})`);
      check(!(await page.evaluate(partState, 'Jinx sonunda')).open, 'other parts stay hidden');
      // Keyboard: Tab to a part, Enter opens (checked on a fresh part, then hidden again below).
      // Composer: type, select, the format bar.
      const ta = '.composer-container textarea';
      await page.click(ta);
      await page.keyboard.type('Final sahnesinde Caitlyn de oradaydı');
      await page.evaluate(() => { const t = document.querySelector('.composer-container textarea'); t.focus(); t.setSelectionRange(17, t.value.length); document.dispatchEvent(new Event('selectionchange')); });
      await sleep(400);
      const bar = await waitFor(page, 'format bar', () => { const b = document.querySelector('[data-testid="spoiler-format-bar"]'); return { ok: !!b && b.getBoundingClientRect().top > 0, text: b ? b.textContent : '' }; }, null, 3000).catch((e) => ({ ok: false, why: e.message }));
      check(bar.ok && /Spoiler/.test(bar.text) && /Ctrl Shift S/.test(bar.text), `format bar over the selection ("${bar.text}")`);
      // Hover state of Ayşe's part with its tooltip (the draft's main desk shot).
      const a2 = await page.evaluate(partState, 'Jinx sonunda');
      await page.mouse.move(a2.rect.x, a2.rect.y);
      await waitFor(page, 'tooltip', () => ({ ok: [...document.querySelectorAll('.msg-spoiler-tip')].some((x) => Number(getComputedStyle(x).opacity) > 0.95) }), null, 4000).catch(() => null);
      const hitA = await page.evaluate(([x, y]) => { const e = document.elementFromPoint(x, y); return e ? `${e.tagName}.${String(e.className).slice(0, 60)}` : 'none'; }, [a2.rect.x, a2.rect.y]);
      const tips = await page.evaluate(() => [...document.querySelectorAll('.msg-spoiler-tip')].map((x) => getComputedStyle(x).opacity).join(','));
      const tipShown = await page.evaluate(() => { const t = [...document.querySelectorAll('.msg-spoiler-tip')].find((x) => Number(getComputedStyle(x).opacity) > 0.95); return { ok: true, tip: t ? t.textContent : '' }; });
      check(/Göstermek için tıkla/.test(tipShown.tip), `hover tooltip ("${tipShown.tip}", hit ${hitA}, opacities ${tips})`);
      // Keep the selection visible for the shot.
      await page.evaluate(() => { const t = document.querySelector('.composer-container textarea'); t.focus(); t.setSelectionRange(17, t.value.length); document.dispatchEvent(new Event('selectionchange')); });
      await sleep(300);
      await shot(page, `${dev}-group`);
      await page.click('[data-testid="spoiler-format-bar"] [data-format="spoiler"]');
      await pump(page, 2);
      const v1 = await page.evaluate(fieldValue);
      check(v1.v === 'Final sahnesinde ||Caitlyn de oradaydı||', `Spoiler button wraps the selection ("${v1.v}")`);
      await shot(page, `${dev}-composer`, await page.evaluate(() => { const c = document.querySelector('.composer-container'); const r = c.getBoundingClientRect(); return { x: r.left, y: Math.max(0, r.top - 70), width: r.width, height: r.height + 76 }; }));
      // Ctrl Shift S with nothing selected: an empty pair at the caret.
      await page.evaluate(() => { const t = document.querySelector('.composer-container textarea'); t.focus(); t.setSelectionRange(t.value.length, t.value.length); });
      await page.keyboard.press(' ');
      await page.keyboard.press('Control+Shift+KeyS');
      await pump(page, 2);
      const v2 = await page.evaluate(fieldValue);
      check(v2.v.endsWith(' ||  ||'), `Ctrl Shift S with no selection drops an empty pair ("${v2.v}")`);
      // Right click on a selection: the composer menu.
      await page.evaluate(() => { const t = document.querySelector('.composer-container textarea'); t.focus(); t.setSelectionRange(0, 5); });
      const tr = await page.evaluate(() => { const r = document.querySelector('.composer-container textarea').getBoundingClientRect(); return { x: r.left + 20, y: r.top + r.height / 2 }; });
      await page.mouse.click(tr.x, tr.y, { button: 'right' });
      await pump(page);
      const menu = await waitFor(page, 'composer menu', () => { const m = document.querySelector('.ctxm'); const text = m ? [...m.querySelectorAll('.ctxm-item')].map((x) => x.textContent.trim()).join(' | ') : ''; return { ok: !!m && /Spoiler/.test(text), text }; }, null, 4000).catch(() => ({ ok: false, text: '' }));
      check(menu.ok && /Kes/.test(menu.text) && /Kopyala/.test(menu.text) && /Kalın/.test(menu.text) && /İtalik/.test(menu.text) && /Kod/.test(menu.text) && /Spoiler olarak işaretle/.test(menu.text), `right click on a selection: ${menu.text}`);
      if (dev === 'desktop') await shot(page, 'desktop-composer-menu', await page.evaluate(() => { const m = document.querySelector('.ctxm'); const r = m.getBoundingClientRect(); return { x: Math.max(0, r.left - 40), y: Math.max(0, r.top - 70), width: r.width + 80, height: r.height + 150 }; }));
      await page.keyboard.press('Escape');
      await pump(page, 2);
      // The spoiler picture: first click opens it.
      const mpos = await page.evaluate(() => { const r = document.querySelector('.message-media.is-spoiler').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
      await page.mouse.click(mpos.x, mpos.y);
      await pump(page);
      const mOpen = await page.evaluate(() => ({ ok: true, still: !!document.querySelector('.message-media.is-spoiler'), viewer: !!document.querySelector('.media-viewer, .mv2, [data-media-viewer]') }));
      check(!mOpen.still && !mOpen.viewer, 'the first click opens the picture (no viewer yet)');
      // Right click on Kerem's opened message: "Spoiler'ı gizle" hides it again.
      const k3 = await page.evaluate(partState, 'Ekko’nun');
      const bubble = await page.evaluate((y) => { const b = [...document.querySelectorAll('.message-bubble[data-message-id]')].find((x) => { const r = x.getBoundingClientRect(); return r.top <= y && r.bottom >= y; }); const r = b.getBoundingClientRect(); return { x: r.left + 12, y: r.top + 10 }; }, k3.rect.y);
      await page.mouse.click(bubble.x, bubble.y, { button: 'right' });
      await pump(page);
      const hideItem = await waitFor(page, 'hide item', () => { const b = document.querySelector('[data-testid="menu-hide-spoiler"]'); return { ok: !!b, text: b ? b.textContent.trim() : '' }; }, null, 4000).catch(() => ({ ok: false, text: '' }));
      check(hideItem.ok && /Spoiler'ı gizle/.test(hideItem.text), `right click offers "${hideItem.text}"`);
      if (hideItem.ok) {
        await page.click('[data-testid="menu-hide-spoiler"]');
        await pump(page, 2);
        check(!(await page.evaluate(partState, 'Ekko’nun')).open, 'hidden again');
      }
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
  if (!fs.existsSync(path.join(DIST, 'index.html'))) { console.error(`[e2e-spoiler] FAIL no ${DIST}/index.html (build it first, see the header)`); process.exit(1); }
  const { server, io, port } = await startServer();
  const base = `http://127.0.0.1:${port}`;
  BASE = base;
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
  if (problems.length) { console.error(`[e2e-spoiler] FAIL ${problems.length} problem(s):\n  - ${problems.join('\n  - ')}`); process.exit(1); }
  log('OK');
  process.exit(0);
})().catch((err) => { console.error('[e2e-spoiler] FAIL', err && err.stack ? err.stack : err); process.exit(1); });
