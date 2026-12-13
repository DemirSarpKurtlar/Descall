'use strict';

/**
 * Message translation e2e (owner pick draft A "Yerinde çeviri", docs/design/message-translate/).
 *
 * Same harness as typingStrip.e2e.cjs: the built dist plus an in-process mock API +
 * Socket.IO server on 127.0.0.1, every other URL aborted. The mock answers
 * GET /api/translate/status and POST /api/translate/message like the real route
 * (one message fails with 502, one never answers so the loading state stays).
 * Checks:
 *   desktop dark (group): no Çevir on a Turkish message or on your own; Çevir on the
 *     toolbar turns the Russian bubble Turkish in place with "RU · Rusçadan çevrildi ·
 *     Orijinali göster"; the toggle shows the original and back; loading line "Türkçeye
 *     çevriliyor"; failure "Çevrilemedi · Tekrar dene" and the retry works; the tooltip
 *     "Türkçeye çevir / İngilizce yazılmış"; request bodies carry ids only;
 *     Settings › Dil "Mesaj çevirisi": button on, automatic off by default, switching it
 *     on translates a foreign message without a tap.
 *   desktop light (DM): right-click menu "Çevir · Almanca → Türkçe" translates in place.
 *   iPhone (glass, DM): long press menu "Çevir / Rusça → Türkçe", translated bubbles.
 * With DESCALL_E2E_SHOTS set it saves screenshots (docs/design/message-translate/built-*.png).
 *
 * Run from frontend/ against a build that points at the mock:
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 \
 *     npx vite build --outDir dist-e2e
 *   node e2e/messageTranslate.e2e.cjs
 * Env: PLAYWRIGHT_CORE, CHROME_PATH, DESCALL_E2E_DIST, DESCALL_E2E_SHOTS, DESCALL_E2E_PREFIX,
 *      DESCALL_E2E_DEVICES=desktop,desktop-light,iphone, DESCALL_E2E_PORT.
 * Prints "[e2e-mtr] OK" and exits 0, or "[e2e-mtr] FAIL <reason>" and exits 1.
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
const log = (...a) => console.log('[e2e-mtr]', ...a);

const ME = { id: '00000000-0000-4000-8000-0000000000f1', username: 'demir', displayName: 'Demir', display_name: 'Demir', birthDate: '2000-05-05', emailVerified: true, language: 'tr', blockedUsers: [], status: 'online' };
const mk = (n, username, displayName) => ({ id: `00000000-0000-4000-8000-00000000f0${n}`, username, displayName, display_name: displayName, status: 'online', avatarUrl: null, createdAt: '2025-02-22T10:00:00.000Z' });
const MERT = mk(1, 'mert', 'Mert');
const DMITRI = mk(2, 'dmitri', 'Dmitri');
const LENA = mk(3, 'lena', 'Lena Hoffmann');
const JAKE = mk(4, 'jake', 'Jake');
const SOFIA = mk(5, 'sofia', 'Sofia');
const PEOPLE = [MERT, DMITRI, LENA, JAKE, SOFIA];
const GROUP_ID = '00000000-0000-4000-8000-0000000000b1';
const sender = (u) => ({ id: u.id, username: u.username, displayName: u.displayName, display_name: u.displayName, avatarUrl: u.avatarUrl });
const iso = (minAgo) => new Date(Date.now() - minAgo * 60000).toISOString();

// Group: one Turkish, one own, four foreign messages (draft A desktop dark).
const G = [
  ['g-tr', MERT, 'Akşam kim var? Ben 21:00 gibi girerim.'],
  ['g-ru', DMITRI, 'Привет, @mert! Сегодня в 21:00 собираемся в голосовом канале, заходи. Правила турнира тут: https://descall.com/turnuva'],
  ['g-de', LENA, 'Kann mir jemand helfen? Seit dem letzten Update erkennt die App mein Mikrofon nicht mehr.'],
  ['g-en', JAKE, 'That boss fight was insane, we finally cleared it, thanks for carrying'],
  ['g-me', ME, 'Ben de varım, 21:00\'de sesteyim.'],
  ['g-es', SOFIA, '¿Alguien sabe a qué hora empieza el torneo del sábado?'],
];
const DM_LENA = [
  ['l-1', LENA, 'Hallo! Danke nochmal für gestern Abend, das Spiel hat wirklich viel Spaß gemacht.'],
  ['l-2', ME, 'Ben teşekkür ederim, bu akşam da oynayalım mı?'],
  ['l-3', LENA, 'Gerne! Ich schicke dir gleich den Link, warte kurz auf mich.'],
];
const DM_DMITRI = [
  ['d-1', DMITRI, 'Привет! Сегодня на турнире будешь?'],
  ['d-2', ME, 'Evet, 21:00\'de oradayım.'],
  ['d-3', DMITRI, 'Если да, возьми с собой @mert, нам нужен пятый игрок. Правила тут: https://descall.com/turnuva'],
  ['d-4', DMITRI, 'Отлично, тогда увидимся вечером!'],
];
const TRANSLATIONS = {
  'g-ru': { source: 'ru', text: 'Selam @mert! Bugün 21:00\'de sesli kanalda toplanıyoruz, gel. Turnuva kuralları burada: https://descall.com/turnuva' },
  'g-en': { source: 'en', text: 'O boss savaşı inanılmazdı, sonunda geçtik, taşıdığın için teşekkürler' },
  'g-es': { source: 'es', text: 'Cumartesi turnuvası saat kaçta başlıyor bilen var mı?' },
  'l-1': { source: 'de', text: 'Selam! Dün akşam için tekrar teşekkürler, oyun gerçekten çok eğlenceliydi.' },
  'l-3': { source: 'de', text: 'Seve seve! Bağlantıyı hemen gönderiyorum, beni biraz bekle.' },
  'd-1': { source: 'ru', text: 'Selam! Bugün turnuvada olacak mısın?' },
  'd-3': { source: 'ru', text: 'Gelirsen @mert\'i de getir, beşinci oyuncuya ihtiyacımız var. Kurallar burada: https://descall.com/turnuva' },
};
const HANG = new Set(['g-de', 'd-4']); // loading state stays on screen
const state = { esFails: 1, bodies: [] };

function groupMessages() {
  return G.map(([id, u, content], i) => ({ id, group_id: GROUP_ID, sender_id: u.id, sender: sender(u), content, created_at: iso(30 - i * 3), reactions: [] }));
}
function dmMessages(rows, peer) {
  return rows.map(([id, u, text], i) => {
    const mine = u.id === ME.id;
    return { id, from: sender(u), to: { id: mine ? peer.id : ME.id }, text, mediaUrl: null, mediaType: null, timestamp: iso(40 - i * 4), deliveredAt: iso(40 - i * 4), readAt: null, editHistory: [], reactions: [] };
  });
}
const GROUP = () => ({ id: GROUP_ID, name: 'Turnuva Ekibi', ownerId: ME.id, owner_id: ME.id, memberCount: 6, members: [ME, ...PEOPLE].map((u) => ({ ...sender(u), role: u.id === ME.id ? 'owner' : 'member' })), memberIds: [ME.id, ...PEOPLE.map((u) => u.id)], lastMessage: 'Sofia: ¿Alguien sabe…', lastActivity: iso(10) });

function api(p) {
  if (/\/auth\/me$/.test(p)) return { user: ME };
  if (/\/api\/translate\/status$/.test(p)) return { enabled: true, ready: true, limits: { perMinute: 30, perDay: 500 } };
  if (/\/friends\/mutual\//.test(p)) return { mutualFriends: [], mutualServers: [] };
  if (/\/promo\/popup$/.test(p)) return { popup: null };
  if (new RegExp(`/dm/${LENA.id}/messages$`).test(p)) return { withUserId: LENA.id, messages: dmMessages(DM_LENA, LENA), hasMore: false };
  if (new RegExp(`/dm/${DMITRI.id}/messages$`).test(p)) return { withUserId: DMITRI.id, messages: dmMessages(DM_DMITRI, DMITRI), hasMore: false };
  if (/\/dm\/previews$/.test(p)) return { dmPreviewsByPeer: { [LENA.id]: 'Gerne!', [DMITRI.id]: 'Отлично' }, dmLastActivityByPeer: { [LENA.id]: iso(20), [DMITRI.id]: iso(22) }, previews: {} };
  if (/\/groups\/my$/.test(p)) return { groups: [GROUP()] };
  if (/\/groups\/[^/]+\/messages$/.test(p)) return { messages: groupMessages(), hasMore: false };
  if (/\/api\/read-receipts\/groups\/[^/]+$/.test(p)) return { reads: [] };
  if (/\/friends(\/list)?$/.test(p)) return { friends: [LENA, DMITRI] };
  const last = p.split('/').filter(Boolean).pop() || 'items';
  const out = { items: [], friends: [], requests: [], servers: [], groups: [], conversations: [], messages: [], notifications: [], prefs: {} };
  out[last] = Array.isArray(out[last]) ? out[last] : [];
  return out;
}

function translate(body, res) {
  state.bodies.push(body);
  const send = (status, data) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
  const id = String(body.messageId || '');
  if (HANG.has(id)) return setTimeout(() => send(502, { error: 'x', code: 'TRANSLATE_FAILED' }), 120000).unref();
  if (id === 'g-es' && state.esFails > 0) {
    state.esFails -= 1;
    return setTimeout(() => send(502, { error: 'Could not translate this message.', code: 'TRANSLATE_FAILED' }), 300);
  }
  const t = TRANSLATIONS[id];
  if (!t) return send(422, { error: 'This message cannot be translated.', code: 'NOT_TRANSLATABLE' });
  return setTimeout(() => send(200, { id, kind: body.kind, text: t.text, source: t.source, target: body.target || 'tr', truncated: false, same: false }), 350);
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
      if (req.method === 'POST' && url.pathname === '/api/translate/message') {
        let body = {};
        try { body = JSON.parse(raw || '{}'); } catch { /* bad body */ }
        return translate(body, res);
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify(api(url.pathname)));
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
    socket.emit('friend:list', [{ ...LENA, lastMessage: 'Gerne!', lastActivity: iso(20) }, { ...DMITRI, lastMessage: 'Отлично', lastActivity: iso(22) }]);
    socket.emit('friend:requests', []);
    socket.emit('users:update', [ME, ...PEOPLE].map((u) => ({ ...sender(u), status: 'online' })));
    socket.on('app:ping', (ack) => { if (typeof ack === 'function') ack(Date.now()); });
  });
  return new Promise((resolve) => server.listen(PORT, '127.0.0.1', () => resolve({ server, io, port: server.address().port })));
}

const IPHONE_UA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const DEV = {
  desktop: { viewport: { width: 1280, height: 1000 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, light: false },
  'desktop-light': { viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false, light: true },
  iphone: { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, userAgent: IPHONE_UA, light: false },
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
async function openChat(page, name, minBubbles) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    await page.evaluate((name) => {
      const inList = [...document.querySelectorAll('.dm-name, .group-name')].some((e) => e.textContent.trim() === name && e.getBoundingClientRect().width > 0);
      if (inList) return;
      const want = name === 'Turnuva Ekibi' ? 'Gruplar' : 'Sohbetler';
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
      if (ok) { await sleep(700); return; }
    }
    await sleep(600);
  }
  throw new Error(`could not open ${name}`);
}

const bubbleBox = (page, id) => page.evaluate((id) => {
  const b = document.querySelector(`.message-bubble[data-message-id="${id}"]`);
  if (!b) return null;
  b.scrollIntoView({ block: 'center' });
  const r = b.getBoundingClientRect();
  return { l: r.left, t: r.top, w: r.width, h: r.height, x: r.left + Math.min(60, r.width / 2), y: r.top + r.height / 2 };
}, id);
const bubbleState = (id) => {
  const b = document.querySelector(`.message-bubble[data-message-id="${id}"]`);
  const body = b && b.querySelector('[data-testid="mtr-body"]');
  const foot = body && body.querySelector('.mtr-foot');
  return {
    ok: true,
    mode: body ? body.getAttribute('data-mode') : 'idle',
    text: b ? (b.querySelector('.mtr-msg > .message-content, .mtr-msg .message-text, .mtr-msg') || b).textContent.replace(/\s+/g, ' ').trim() : '',
    foot: foot ? foot.textContent.replace(/\s+/g, ' ').trim() : '',
    marker: b && b.querySelector('[data-testid="mtr-marker"]') ? b.querySelector('[data-testid="mtr-marker"]').getAttribute('data-lang') : '',
  };
};
async function hoverBubble(page, id) {
  const box = await bubbleBox(page, id);
  if (!box) throw new Error(`no bubble ${id}`);
  await page.mouse.move(box.x, box.y, { steps: 4 });
  await sleep(350);
  return box;
}
const toolState = (id) => {
  const b = document.querySelector(`.message-bubble[data-message-id="${id}"]`);
  const bar = b && b.querySelector('.message-hover-bar');
  return { ok: !!bar, tool: !!(bar && bar.querySelector('[data-testid="mtr-tool"]')) };
};
async function clickTool(page, id) {
  await hoverBubble(page, id);
  await waitFor(page, `${id} toolbar`, toolState, id, 3000);
  const ok = await page.evaluate((id) => {
    const btn = document.querySelector(`.message-bubble[data-message-id="${id}"] [data-testid="mtr-tool"]`);
    if (!btn) return false;
    btn.click();
    return true;
  }, id);
  if (!ok) throw new Error(`no Çevir on ${id}`);
}
async function waitMode(page, id, mode, ms = 5000) {
  return waitFor(page, `${id} ${mode}`, ([id, mode]) => {
    const b = document.querySelector(`.message-bubble[data-message-id="${id}"]`);
    const body = b && b.querySelector('[data-testid="mtr-body"]');
    return { ok: !!body && body.getAttribute('data-mode') === mode, mode: body && body.getAttribute('data-mode') };
  }, [id, mode], ms).then(() => page.evaluate(bubbleState, id));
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
const panelClip = (page) => page.evaluate(() => {
  const p = document.querySelector('.main-panel');
  if (!p) return null;
  const r = p.getBoundingClientRect();
  return { x: Math.max(0, r.left), y: Math.max(0, r.top), width: Math.min(r.width, window.innerWidth - r.left), height: Math.min(r.height, window.innerHeight - r.top) };
});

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
    if (!sessionStorage.getItem('mtr-init')) {
      sessionStorage.setItem('mtr-init', '1');
      localStorage.setItem('descall_language', 'tr');
      localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
      localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
      localStorage.setItem('descall_token', 'e2e.fake.token');
      localStorage.setItem('descall_user', JSON.stringify(me));
      localStorage.removeItem('descall:translate');
      if (light) localStorage.setItem('descall_user_settings', JSON.stringify({ darkMode: false }));
    }
  }, [base, ME, d.light]);
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  const problems = [];
  const check = (cond, msg) => { if (!cond) problems.push(`${dev}: ${msg}`); else log(`${dev}: ok - ${msg}`); };

  try {
    await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitFor(page, `${dev} chat list`, () => ({ ok: [...document.querySelectorAll('.dm-name')].some((e) => e.textContent.trim() === 'Lena Hoffmann' && e.getBoundingClientRect().width > 0) }), null, 30000);
    await waitFor(page, `${dev} splash gone`, () => ({ ok: !document.getElementById('boot-splash') }), null, 15000);
    await dismissBanner(page);

    if (dev === 'desktop') {
      await openChat(page, 'Turnuva Ekibi', 6);
      // No button on a Turkish message or on your own.
      await hoverBubble(page, 'g-tr');
      const trTool = await waitFor(page, 'g-tr toolbar', toolState, 'g-tr', 3000);
      check(trTool.ok && !trTool.tool, 'no Çevir on a message already in Turkish');
      await hoverBubble(page, 'g-me');
      const meTool = await page.evaluate(toolState, 'g-me');
      check(!meTool.tool, 'no Çevir on your own message');

      await clickTool(page, 'g-ru');
      const ru = await waitMode(page, 'g-ru', 'translated');
      check(ru.text.includes('Bugün 21:00\'de sesli kanalda toplanıyoruz'), `Russian bubble turns Turkish in place ("${ru.text.slice(0, 60)}")`);
      check(ru.marker === 'RU' && /Rusçadan çevrildi/.test(ru.foot) && /Orijinali göster/.test(ru.foot), `line under it: "${ru.foot}"`);
      await page.click('.message-bubble[data-message-id="g-ru"] [data-testid="mtr-toggle"]');
      const orig = await waitMode(page, 'g-ru', 'original');
      check(orig.text.includes('Привет') && /Rusça orijinal/.test(orig.foot) && /Çeviriyi göster/.test(orig.foot), `Orijinali göster: "${orig.foot}"`);
      await page.click('.message-bubble[data-message-id="g-ru"] [data-testid="mtr-toggle"]');
      await waitMode(page, 'g-ru', 'translated');

      await clickTool(page, 'g-de');
      const de = await waitMode(page, 'g-de', 'loading');
      check(/Türkçeye çevriliyor/.test(de.foot), `loading: "${de.foot}"`);
      await clickTool(page, 'g-es');
      const es = await waitMode(page, 'g-es', 'error');
      check(/Çevrilemedi/.test(es.foot) && /Tekrar dene/.test(es.foot) && es.text.includes('¿Alguien'), `failure keeps the original: "${es.foot}"`);

      // Tooltip on the English message.
      const jake = await hoverBubble(page, 'g-en');
      await waitFor(page, 'g-en toolbar', toolState, 'g-en', 3000);
      const tb = await page.evaluate(() => { const b = document.querySelector('.message-bubble[data-message-id="g-en"] [data-testid="mtr-tool"]'); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
      await page.mouse.move(tb.x, tb.y, { steps: 3 });
      await sleep(300);
      const tip = await page.evaluate(() => { const t = document.querySelector('.mtr-tip'); return t ? t.textContent.replace(/\s+/g, ' ').trim() : ''; });
      check(/Türkçeye çevir/.test(tip) && /İngilizce yazılmış/.test(tip), `tooltip "${tip}"`);
      void jake;
      await shot(page, 'desktop-dark', await panelClip(page));

      // Retry after the failure.
      await page.mouse.move(5, 400);
      await page.click('.message-bubble[data-message-id="g-es"] [data-testid="mtr-retry"]');
      const es2 = await waitMode(page, 'g-es', 'translated');
      check(es2.text.includes('Cumartesi turnuvası') && es2.marker === 'ES', 'Tekrar dene translates it');

      // Only ids leave the client.
      const allowed = new Set(['kind', 'peerId', 'groupId', 'serverId', 'channelId', 'messageId', 'target']);
      const extra = state.bodies.flatMap((b) => Object.keys(b).filter((k) => !allowed.has(k)));
      check(state.bodies.length >= 4 && extra.length === 0 && state.bodies.every((b) => b.target === 'tr' && b.kind === 'group' && b.groupId === GROUP_ID), `request bodies carry ids only (${state.bodies.length} calls, extra keys: ${extra.join(',') || 'none'})`);

      // Settings › Dil: Mesaj çevirisi (button on, automatic off by default).
      await page.evaluate(() => { window.history.pushState({}, '', '/settings/language'); window.dispatchEvent(new PopStateEvent('popstate')); });
      await waitFor(page, 'settings', () => ({ ok: !!document.querySelector('[data-testid="mtr-settings"]') }), null, 10000);
      await page.evaluate(() => document.querySelector('[data-testid="mtr-settings"]').scrollIntoView({ block: 'center' }));
      await sleep(500);
      const prefs = await page.evaluate(() => ({
        ok: true,
        button: document.querySelector('[data-testid="mtr-pref-button"]').getAttribute('aria-checked'),
        auto: document.querySelector('[data-testid="mtr-pref-auto"]').getAttribute('aria-checked'),
      }));
      check(prefs.button === 'true' && prefs.auto === 'false', `settings: button ${prefs.button}, automatic ${prefs.auto} (off by default)`);
      await page.click('[data-testid="mtr-add-lang"]');
      await sleep(200);
      await page.evaluate(() => { const b = [...document.querySelectorAll('.mtr-lang-pick .mtr-chip')].find((x) => x.textContent.trim() === 'İngilizce'); if (b) b.click(); });
      await sleep(300);
      const settingsClip = await page.evaluate(() => {
        const s = document.querySelector('[data-testid="mtr-settings"]');
        const r = s.getBoundingClientRect();
        return { x: Math.max(0, r.left - 16), y: Math.max(0, r.top - 16), width: Math.min(r.width + 32, window.innerWidth), height: Math.min(r.height + 32, window.innerHeight - Math.max(0, r.top - 16)) };
      });
      await shot(page, 'settings', settingsClip);
      const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('descall:translate') || '{}'));
      check(Array.isArray(stored.skip) && stored.skip.includes('en'), `"Bu dilleri çevirme" stores English (${JSON.stringify(stored)})`);
      // Remove English again, then switch automatic translation on.
      await page.evaluate(() => { const b = [...document.querySelectorAll('.mtr-chips .mtr-chip')].find((x) => x.textContent.trim().startsWith('İngilizce')); if (b) b.click(); });
      await page.click('[data-testid="mtr-pref-auto"]');
      await sleep(200);
      const auto = await page.evaluate(() => JSON.parse(localStorage.getItem('descall:translate') || '{}'));
      check(auto.auto === true && !(auto.skip || []).includes('en'), 'automatic translation switches on');
      await page.goBack();
      await sleep(800);
      await page.keyboard.press('Escape').catch(() => {});
      await openChat(page, 'Turnuva Ekibi', 6);
      const en = await waitMode(page, 'g-en', 'translated', 8000).catch(() => page.evaluate(bubbleState, 'g-en'));
      check(en.mode === 'translated' && en.marker === 'EN', `automatic: the English message is translated without a tap (${en.mode})`);
    }

    if (dev === 'desktop-light') {
      await openChat(page, 'Lena Hoffmann', 3);
      let box = await bubbleBox(page, 'l-1');
      await page.mouse.click(box.x, box.y, { button: 'right' });
      await waitFor(page, 'context menu', () => ({ ok: !!document.querySelector('[data-testid="menu-translate"]') }), null, 3000);
      const item = await page.evaluate(() => document.querySelector('[data-testid="menu-translate"]').textContent.replace(/\s+/g, ' ').trim());
      check(/Çevir/.test(item) && /Almanca → Türkçe/.test(item), `right-click menu: "${item}"`);
      await page.click('[data-testid="menu-translate"]');
      const l1 = await waitMode(page, 'l-1', 'translated');
      check(l1.marker === 'DE' && /Almancadan çevrildi/.test(l1.foot), `DM bubble translated: "${l1.foot}"`);
      box = await bubbleBox(page, 'l-3');
      // A real pointer reaches the message before it right-clicks: let the hover hand over from l-1
      // first (single active hover, 350 ms grace), or that hand-over closes the new menu.
      await page.mouse.move(box.x + 40, box.y, { steps: 4 });
      await sleep(700);
      await page.mouse.click(box.x + 40, box.y, { button: 'right' });
      await waitFor(page, 'context menu 2', () => ({ ok: !!document.querySelector('[data-testid="menu-translate"]') }), null, 3000);
      await sleep(300);
      const ctxOpen = await page.evaluate(() => !!document.querySelector('[data-testid="menu-translate"]'));
      check(ctxOpen, 'context menu still open for the shot');
      await shot(page, 'desktop-light');
      await page.keyboard.press('Escape');
    }

    if (dev === 'iphone') {
      await openChat(page, 'Dmitri', 4);
      for (const id of ['d-1', 'd-4']) {
        const box = await bubbleBox(page, id);
        await longPress(cdp, box.l + 20, box.t + box.h / 2);
        await waitFor(page, `${id} glass menu`, () => ({ ok: !!document.querySelector('.g-menu [data-testid="menu-translate"]') }), null, 4000);
        await sleep(500);
        const btn = await page.evaluate(() => { const b = document.querySelector('.g-menu [data-testid="menu-translate"]'); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
        await touchTap(cdp, btn.x, btn.y);
        await sleep(700);
      }
      await waitMode(page, 'd-1', 'translated');
      const box3 = await bubbleBox(page, 'd-3');
      await longPress(cdp, box3.l + 20, box3.t + 24);
      await waitFor(page, 'glass menu', () => ({ ok: !!document.querySelector('.g-menu [data-testid="menu-translate"]') }), null, 4000);
      await sleep(600);
      const item = await page.evaluate(() => document.querySelector('.g-menu [data-testid="menu-translate"]').textContent.replace(/\s+/g, ' ').trim());
      check(/Çevir/.test(item) && /Rusça → Türkçe/.test(item), `long-press menu: "${item}"`);
      await shot(page, 'iphone-menu');
      const btn = await page.evaluate(() => { const b = document.querySelector('.g-menu [data-testid="menu-translate"]'); const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
      await touchTap(cdp, btn.x, btn.y);
      const d3 = await waitMode(page, 'd-3', 'translated');
      check(d3.marker === 'RU' && /Rusçadan/.test(d3.foot) && d3.text.includes('beşinci oyuncuya'), `iPhone bubble translated: "${d3.foot}"`);
      const d4 = await page.evaluate(bubbleState, 'd-4');
      check(d4.mode === 'loading' && /Türkçeye çevriliyor/.test(d4.foot), `iPhone loading line: "${d4.foot}"`);
      await sleep(600);
      await shot(page, 'iphone-translated');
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
  if (!fs.existsSync(path.join(DIST, 'index.html'))) { console.error(`[e2e-mtr] FAIL no ${DIST}/index.html (build it first, see the header)`); process.exit(1); }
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
  if (problems.length) { console.error(`[e2e-mtr] FAIL ${problems.length} problem(s):\n  - ${problems.join('\n  - ')}`); process.exit(1); }
  log('OK');
  process.exit(0);
})().catch((err) => { console.error('[e2e-mtr] FAIL', err && err.stack ? err.stack : err); process.exit(1); });
