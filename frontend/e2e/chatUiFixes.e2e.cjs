'use strict';

/**
 * Chat UI fixes of 19 Dec 2026 (owner screenshots), one DM with Ayşe as "Admin":
 *   - two pictures sent one after the other, a phone screenshot (1170 x 2532) and a very wide
 *     banner (1920 x 196): each frameless frame takes its own aspect ratio (lib/mediaBox.js), no
 *     empty band above / under the banner, the ticks sit on the picture;
 *   - Admin wears the Eclipse chat bubble (Market 2.0 s2-eclipse): the corner disc sits on the
 *     bubble's rounded corner (as in the store preview), not outside it;
 *   - a reply to an expired photo story ("nice"): the story card stays outside the cosmetic
 *     bubble (cosmetic bubbles never frame media), only the text wears the skin.
 * Devices: desktop (1440 x 900 dark), desktop-light, iphone (393 x 852), iphone-light.
 *
 * Run from frontend/:
 *   VITE_API_BASE_URL=http://127.0.0.1:5361 VITE_SOCKET_URL=http://127.0.0.1:5361 npx vite build --outDir dist-e2e
 *   node e2e/chatUiFixes.e2e.cjs
 * Env: PLAYWRIGHT_CORE, CHROME_PATH, DESCALL_E2E_DIST, DESCALL_E2E_SHOTS, DESCALL_E2E_DEVICES,
 *      DESCALL_E2E_PORT. Prints "[e2e-cui] OK" and exits 0, or "[e2e-cui] FAIL <reason>".
 */

const fs = require('fs');
const path = require('path');
const http = require('http');

const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const nodePaths = [path.join(__dirname, '../backend/node_modules'), __dirname];
const { Server } = require(require.resolve('socket.io', { paths: nodePaths }));

const DIST = path.resolve(process.env.DESCALL_E2E_DIST || path.join(__dirname, '../dist-e2e'));
const PORT = Number(process.env.DESCALL_E2E_PORT || 5361);
const SHOTS = process.env.DESCALL_E2E_SHOTS || '';
const DEVICES = (process.env.DESCALL_E2E_DEVICES || 'desktop,desktop-light,iphone,iphone-light').split(',').map((s) => s.trim()).filter(Boolean);
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const log = (...a) => console.log('[e2e-cui]', ...a);

const face = (a, b) => `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${a}"/><circle cx="32" cy="25" r="11" fill="${b}"/><path d="M12 64c2-13 10-20 20-20s18 7 20 20z" fill="${b}"/></svg>`
)}`;
const TALL = '<svg xmlns="http://www.w3.org/2000/svg" width="1170" height="2532" viewBox="0 0 1170 2532"><rect width="1170" height="2532" fill="#20242f"/><rect y="0" width="1170" height="180" fill="#2c3242"/><rect x="60" y="260" width="1050" height="420" rx="40" fill="#587af6"/><rect x="60" y="740" width="700" height="120" rx="30" fill="#39404f"/><rect x="410" y="920" width="700" height="120" rx="30" fill="#587af6"/><rect x="60" y="1100" width="800" height="300" rx="30" fill="#39404f"/><rect x="0" y="2352" width="1170" height="180" fill="#2c3242"/></svg>';
const BANNER = '<svg xmlns="http://www.w3.org/2000/svg" width="1920" height="196" viewBox="0 0 1920 196"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#ff7a59"/><stop offset=".5" stop-color="#ffcf5a"/><stop offset="1" stop-color="#5ad1ff"/></linearGradient></defs><rect width="1920" height="196" fill="url(#g)"/><text x="960" y="128" font-size="96" font-family="sans-serif" font-weight="800" text-anchor="middle" fill="#14161f">DESCALL YILIN</text></svg>';

const ME = {
  id: '00000000-0000-4000-8000-0000000000e1', username: 'adminx', displayName: 'Admin', display_name: 'Admin', birthDate: '2000-05-05', emailVerified: true, language: 'tr', blockedUsers: [], status: 'online', avatarUrl: face('#587af6', '#dfe6ff'),
  equippedChatBubble: { id: 'shop2-bubble-eclipse', effect_key: 's2-eclipse', category: 'chat_bubble', name: 'Eclipse' },
};
const AYSE = { id: '00000000-0000-4000-8000-0000000000e2', username: 'ayse', displayName: 'Ayşe', display_name: 'Ayşe', status: 'online', avatarUrl: face('#f06292', '#ffe0ea'), createdAt: '2025-02-22T10:00:00.000Z' };
const pub = (u) => ({ id: u.id, username: u.username, displayName: u.displayName, avatarUrl: u.avatarUrl, ...(u.equippedChatBubble ? { equippedChatBubble: u.equippedChatBubble } : {}) });
const iso = (minAgo) => new Date(Date.now() - minAgo * 60000).toISOString();
let BASE = '';
const GONE = { id: 'st-a-gone', ownerId: AYSE.id, kind: 'photo', label: 'Fotoğraf', createdAt: iso(30 * 60), expiresAt: iso(6 * 60) };
function dmMessages() {
  const m = (i, from, text, minAgo, extra = {}) => ({ id: `cui-${i}`, from: pub(from), to: { id: from.id === ME.id ? AYSE.id : ME.id }, text, mediaUrl: null, mediaType: null, timestamp: iso(minAgo), deliveredAt: iso(minAgo), readAt: iso(minAgo - 1), editHistory: [], reactions: [], ...extra });
  return [
    m(0, AYSE, 'selam, nasılsın?', 40),
    m(1, ME, 'sa', 30),
    m(2, ME, 'sa', 30),
    m(3, ME, 'lsjsod', 29),
    m(4, ME, 'nice', 20, { replyTo: { story: GONE } }),
    m(5, AYSE, 'ekran görüntüsünü at', 12),
    m(6, ME, '', 10, { mediaUrl: `${BASE}/__cui/tall.svg`, mediaType: 'image', originalName: 'ekran.png', width: 1170, height: 2532 }),
    m(7, ME, '', 10, { mediaUrl: `${BASE}/__cui/banner.svg`, mediaType: 'image', originalName: 'banner.png', width: 1920, height: 196 }),
  ];
}
function api(p) {
  if (/\/auth\/me$/.test(p)) return { user: ME };
  if (/\/api\/stories\/feed$/.test(p)) return { ready: true, me: { stories: [] }, people: [] };
  if (/\/api\/stories\/[^/]+\/thumb$/.test(p)) return { __status: 404, ok: false, error: 'not_found', code: 'not_found' };
  if (/\/friends\/mutual\//.test(p)) return { mutualFriends: [], mutualServers: [] };
  if (/\/promo\/popup$/.test(p)) return { popup: null };
  if (/\/dm\/[^/]+\/messages$/.test(p)) return { withUserId: AYSE.id, messages: dmMessages(), hasMore: false };
  if (/\/dm\/previews$/.test(p)) return { dmPreviewsByPeer: { [AYSE.id]: 'Fotoğraf' }, dmLastActivityByPeer: { [AYSE.id]: iso(10) }, previews: {} };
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
  if (url.pathname === "/__cui/tall.svg" || url.pathname === "/__cui/banner.svg") { res.writeHead(200, { "content-type": "image/svg+xml" }); return res.end(url.pathname.endsWith("tall.svg") ? TALL : BANNER); }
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
    socket.emit('connected', { user: ME, message: 'ok' });
    socket.emit('friend:list', [{ ...AYSE, lastMessage: 'Fotoğraf', lastActivity: iso(10) }]);
    socket.emit('friend:requests', []);
    socket.emit('users:update', [ME, AYSE].map((u) => ({ ...pub(u), status: 'online' })));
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
async function shot(page, name, clip) {
  if (!SHOTS) return;
  fs.mkdirSync(SHOTS, { recursive: true });
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), ...(clip ? { clip } : {}) });
}

/** Everything the checks read, in page coordinates. */
const measure = () => {
  const bubble = (id) => document.querySelector(`.message-bubble[data-message-id="${id}"]`);
  const rect = (el) => { if (!el) return null; const r = el.getBoundingClientRect(); return { l: r.left, t: r.top, r: r.right, b: r.bottom, w: r.width, h: r.height }; };
  const media = (id) => {
    const b = bubble(id);
    const img = b && b.querySelector('img');
    if (!b || !img) return null;
    const frame = img.closest('.message-media, .chat-media') || img.parentElement;
    const fr = rect(frame);
    const ir = rect(img);
    // The painted picture inside the <img> box (object-fit contain / cover).
    const fit = getComputedStyle(img).objectFit;
    const nr = img.naturalWidth && img.naturalHeight ? img.naturalWidth / img.naturalHeight : 0;
    let cw = ir.w; let ch = ir.h;
    if (nr && fit === 'contain') { if (ir.w / ir.h > nr) cw = ir.h * nr; else ch = ir.w / nr; }
    const meta = b.querySelector('.message-media-meta');
    const bs = getComputedStyle(b);
    return {
      frameless: b.classList.contains('is-frameless'), cosmetic: b.classList.contains('cosmetic-chat-bubble'),
      bubbleBg: bs.backgroundImage !== 'none' || !/rgba\(0, 0, 0, 0\)|transparent/.test(bs.backgroundColor),
      frame: fr, img: ir, fit, painted: { w: cw, h: ch, t: ir.t + (ir.h - ch) / 2, b: ir.t + (ir.h + ch) / 2 },
      meta: rect(meta), ratio: fr ? fr.w / fr.h : 0, natural: nr, loaded: img.complete && img.naturalWidth > 0,
    };
  };
  const ornament = (id) => {
    const b = bubble(id);
    if (!b) return null;
    const cs = getComputedStyle(b);
    const a = getComputedStyle(b, '::after');
    const r = b.getBoundingClientRect();
    const w = parseFloat(a.width) || 0;
    // Disc centre relative to the bubble's top-right corner (x to the left, y down).
    const cx = (parseFloat(a.right) || 0) + w / 2;
    const cy = (parseFloat(a.top) || 0) + w / 2;
    const radius = Math.min(parseFloat(cs.borderTopRightRadius) || 0, r.height / 2, r.width / 2);
    // Distance from the disc centre to the rounded corner's arc (0 = on the edge).
    const off = Math.abs(Math.hypot(radius - cx, radius - cy) - radius);
    // The same distance for the plain square corner used in the store preview (radius 14).
    return { content: a.content, w, cx, cy, radius, off: Math.round(off * 10) / 10, cls: b.className.includes('bubble-s2-eclipse'), h: r.height };
  };
  const story = () => {
    const b = bubble('cui-4');
    if (!b) return null;
    const card = document.querySelector('[data-message-id="cui-4"] [data-testid="sto-reply-card"], .message-group [data-testid="sto-reply-card"]');
    const text = b.querySelector('.message-text, .msg-text');
    const cs = getComputedStyle(b);
    return {
      bubble: rect(b), card: rect(card), cardInBubble: Boolean(card && b.contains(card)), text: rect(text),
      textInBubble: Boolean(text && b.contains(text)), cosmetic: b.classList.contains('cosmetic-chat-bubble'),
      frameless: b.classList.contains('is-frameless'), bg: cs.backgroundImage.slice(0, 40),
      // Painted skins around the card (a frameless row keeps the class, not the paint).
      skinned: [...document.querySelectorAll('.cosmetic-chat-bubble')].filter((x) => card && x.contains(card) && getComputedStyle(x).backgroundImage !== 'none').length,
      textSkin: Boolean(text && text.closest('.cosmetic-chat-bubble') && getComputedStyle(text.closest('.cosmetic-chat-bubble')).backgroundImage !== 'none'),
      skinBox: rect(text && text.closest('.cosmetic-chat-bubble')),
    };
  };
  return { ok: true, tall: media('cui-6'), wide: media('cui-7'), orn: ['cui-1', 'cui-2', 'cui-3'].map(ornament), story: story() };
};

async function runDevice(browser, base, dev) {
  const d = DEV[dev];
  const ctx = await browser.newContext({ viewport: d.viewport, deviceScaleFactor: d.deviceScaleFactor, isMobile: d.isMobile, hasTouch: d.hasTouch, ...(d.userAgent ? { userAgent: d.userAgent } : {}), locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: d.light ? 'light' : 'dark', reducedMotion: 'reduce' });
  await ctx.route('**/*', (r) => {
    const u = r.request().url();
    if (/^(data|blob):/.test(u) || u.startsWith(base)) return r.continue();
    return r.abort();
  });
  await ctx.addInitScript(([api, me, light, phone]) => {
    window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
    try { Object.defineProperty(Navigator.prototype, 'hardwareConcurrency', { get: () => 8 }); } catch { /* ignore */ }
    if (!sessionStorage.getItem('cui-init')) {
      sessionStorage.setItem('cui-init', '1');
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
    await page.goto(`${base}/direct/${AYSE.username}`, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitFor(page, `${dev} splash gone`, () => ({ ok: !document.getElementById('boot-splash') }), null, 30000);
    const g = await waitFor(page, `${dev} messages`, (src) => {
      const st = (new Function(`return (${src})`))()();
      return { ...st, ok: Boolean(st.tall && st.tall.loaded && st.wide && st.wide.loaded && st.story && st.orn.every(Boolean)) };
    }, measure.toString(), 30000);
    await sleep(800);
    const m = await page.evaluate((src) => (new Function(`return (${src})`))()(), measure.toString());
    log(dev, JSON.stringify({ wide: m.wide, tall: { ratio: m.tall.ratio, natural: m.tall.natural }, orn: m.orn, story: m.story }));

    // 1. Two pictures: each frame has its own aspect ratio, no empty band, ticks on the picture.
    for (const [name, x] of [['screenshot', m.tall], ['banner', m.wide]]) {
      const band = Math.max(0, x.frame.h - x.painted.h);
      check(x.frameless && !x.bubbleBg, `${name}: frameless, the cosmetic skin does not frame it`);
      check(band <= 3, `${name}: no empty band in the frame (frame ${Math.round(x.frame.w)} x ${Math.round(x.frame.h)}, picture ${Math.round(x.painted.w)} x ${Math.round(x.painted.h)})`);
      if (x.fit === 'contain') check(Math.abs(x.ratio - x.natural) / x.natural <= 0.08, `${name}: frame ratio ${x.ratio.toFixed(2)} follows the picture ${x.natural.toFixed(2)}`);
      check(!x.meta || (x.meta.b <= x.painted.b + 1 && x.meta.t >= x.painted.t - 1), `${name}: ticks on the picture (${JSON.stringify(x.meta)} in ${JSON.stringify(x.painted)})`);
    }
    // 2. Eclipse corner disc on the rounded corner of every bubble.
    for (const o of m.orn) check(o.cls && o.w > 0 && o.off <= 3, `eclipse disc on the corner arc (off ${o.off} px, radius ${o.radius}, centre ${o.cx},${o.cy})`);
    // 3. Story reply: the card is not inside the cosmetic skin, the text is.
    const s = m.story;
    check(s.card && s.skinned === 0, `story card outside the cosmetic bubble (${JSON.stringify({ card: s.card, bubble: s.bubble })})`);
    check(s.textSkin, 'the reply text "nice" keeps the Eclipse skin');
    check(s.skinBox && s.skinBox.h <= 64, `the skinned bubble is only the text (${Math.round(s.skinBox ? s.skinBox.h : 0)} px high)`);

    if (SHOTS) {
      await page.evaluate(() => { const b = document.querySelector('.message-bubble[data-message-id="cui-1"]'); if (b) b.scrollIntoView({ block: 'start' }); });
      await sleep(500);
      await shot(page, `${dev}-top`);
      await page.evaluate(() => { const b = document.querySelector('.message-bubble[data-message-id="cui-7"]'); if (b) b.scrollIntoView({ block: 'center' }); });
      await sleep(500);
      await shot(page, `${dev}-media`);
    }
  } catch (err) {
    await shot(page, `${dev}-fail`).catch(() => {});
    problems.push(`${dev}: ${err && err.message ? err.message : err}`);
  }
  if (errors.length) problems.push(`${dev}: page errors: ${errors.join(' | ')}`);
  await ctx.close();
  return problems;
}

async function main() {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) throw new Error(`no build at ${DIST}`);
  const { server, io, port } = await startServer();
  const base = `http://127.0.0.1:${port}`;
  BASE = base;
  const browser = await pw.chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--lang=tr-TR', '--font-render-hinting=none'] });
  const problems = [];
  for (const dev of DEVICES) problems.push(...await runDevice(browser, base, dev));
  await browser.close();
  io.close();
  server.close();
  if (problems.length) { console.log(`[e2e-cui] FAIL ${problems.length}\n  ${problems.join('\n  ')}`); process.exit(1); }
  console.log('[e2e-cui] OK');
  process.exit(0);
}
main().catch((e) => { console.error('[e2e-cui] FAIL', e); process.exit(1); });
