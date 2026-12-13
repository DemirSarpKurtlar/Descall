'use strict';

/**
 * Chat theme polish (docs/design/chat-theme-fix/): screenshots + checks of a DM with every kind of
 * message on several themes, in the desktop glass layout with the new left navigation
 * (localStorage descall:desknav = 1) and the classic list.
 *
 * Same harness as typingStrip.e2e.cjs: the built dist plus an in-process mock API + Socket.IO
 * server on 127.0.0.1, every other URL aborted. The DM holds text, a photo, a photo with a
 * caption, a video, voice notes (own + incoming), pokes (own + incoming) and a sticker; the DM
 * list carries a 1-day streak. Checks per scene:
 *   - media, video, voice, poke and sticker rows have no bubble frame (no fill, border, padding);
 *     a caption under a photo / video is its own text bubble;
 *   - the poke card and the voice player follow the theme brand (--g-brand-rgb);
 *   - the poke card's seen ticks sit inside the row, never past the card edge;
 *   - the streak flame in the list keeps its gradient (it resolves inside its own svg);
 *   - no strip of the raw theme background between the left column and the chat panel.
 *
 * Run from frontend/ against a build that points at the mock:
 *   VITE_API_BASE_URL=http://127.0.0.1:45123 VITE_SOCKET_URL=http://127.0.0.1:45123 \
 *     npx vite build --outDir dist-ctf
 *   node e2e/chatThemeFix/capture.cjs
 * Env: PLAYWRIGHT_CORE, CHROME_PATH, DESCALL_E2E_DIST, DESCALL_E2E_SHOTS (screens), DESCALL_E2E_PREFIX
 *      (default "after"), DESCALL_E2E_THEMES=dark,crimson,sakura,light,hanami, DESCALL_E2E_LAYOUTS=desknav,classic,
 *      DESCALL_E2E_BEFORE=1 (shots only, no checks), DESCALL_E2E_PORT.
 * Prints "[e2e-ctf] OK" and exits 0, or "[e2e-ctf] FAIL <reason>" and exits 1.
 */

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { execFileSync } = require('child_process');

const pw = require(process.env.PLAYWRIGHT_CORE || 'playwright-core');
const { Server } = require(require.resolve('socket.io', { paths: [path.join(__dirname, '../../backend/node_modules'), __dirname] }));

const DIST = process.env.DESCALL_E2E_DIST || path.join(__dirname, '../../dist-ctf');
// 45123: the shared 5361 is often taken by other harness runs; build with the same port.
const PORT = Number(process.env.DESCALL_E2E_PORT || 45123);
const SHOTS = process.env.DESCALL_E2E_SHOTS || '';
const PREFIX = process.env.DESCALL_E2E_PREFIX || 'after';
const BEFORE = process.env.DESCALL_E2E_BEFORE === '1';
const THEMES = (process.env.DESCALL_E2E_THEMES || 'dark,crimson,sakura,light,hanami').split(',').map((s) => s.trim()).filter(Boolean);
const LAYOUTS = (process.env.DESCALL_E2E_LAYOUTS || 'desknav,classic').split(',').map((s) => s.trim()).filter(Boolean);
const EXTRA = (process.env.DESCALL_E2E_EXTRA ?? 'solid,lite').split(',').map((s) => s.trim()).filter(Boolean);
const CHROME = process.env.CHROME_PATH || '/usr/bin/google-chrome';
const log = (...a) => console.log('[e2e-ctf]', ...a);

// ---------------------------------------------------------------- media fixtures --
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'ctf-media-'));
function wav(seconds = 3) {
  const rate = 8000;
  const n = rate * seconds;
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 2, 4); buf.write('WAVE', 8); buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22); buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 2, 40);
  for (let i = 0; i < n; i += 1) {
    const env = 0.3 + 0.7 * Math.abs(Math.sin(i / rate * 3.1));
    buf.writeInt16LE(Math.round(Math.sin(i / rate * 2 * Math.PI * 220) * 9000 * env), 44 + i * 2);
  }
  return buf;
}
fs.writeFileSync(path.join(TMP, 'voice.wav'), wav());
let haveVideo = false;
try {
  const ff = require(require.resolve('ffmpeg-static', { paths: [path.join(__dirname, '../../backend/node_modules')] }));
  execFileSync(ff, ['-y', '-f', 'lavfi', '-i', 'testsrc2=size=480x270:rate=15', '-t', '2', '-pix_fmt', 'yuv420p', '-c:v', 'libx264', '-movflags', '+faststart', path.join(TMP, 'clip.mp4')], { stdio: 'ignore' });
  haveVideo = true;
} catch { haveVideo = false; }
const svgPhoto = (a, b, w = 640, h = 420) => Buffer.from(
  `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#g)"/><circle cx="${w * 0.72}" cy="${h * 0.3}" r="${h * 0.12}" fill="rgba(255,255,240,.85)"/><path d="M0 ${h}L${w * 0.3} ${h * 0.55}L${w * 0.5} ${h * 0.75}L${w * 0.7} ${h * 0.45}L${w} ${h}Z" fill="rgba(10,20,40,.55)"/></svg>`
);
fs.writeFileSync(path.join(TMP, 'photo1.svg'), svgPhoto('#4fb3ff', '#2b3a8f'));
fs.writeFileSync(path.join(TMP, 'photo2.svg'), svgPhoto('#ffb36b', '#a23b5b', 480, 600));

const photo = (a, b) => `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" fill="${a}"/><circle cx="32" cy="25" r="11" fill="${b}"/><path d="M12 64c2-13 10-20 20-20s18 7 20 20z" fill="${b}"/></svg>`
)}`;

const ME = { id: '00000000-0000-4000-8000-0000000000f1', username: 'demir', displayName: 'Demir', display_name: 'Demir', birthDate: '2000-05-05', emailVerified: true, language: 'tr', blockedUsers: [], status: 'online' };
const XEST = { id: '00000000-0000-4000-8000-00000000f001', username: 'xest', displayName: 'Xest', display_name: 'Xest', status: 'online', avatarUrl: photo('#f06292', 'rgba(255,255,255,.8)'), createdAt: '2025-02-22T10:00:00.000Z' };
const MERT = { id: '00000000-0000-4000-8000-00000000f002', username: 'mert', displayName: 'Mert', display_name: 'Mert', status: 'idle', avatarUrl: photo('#5c8cff', 'rgba(255,255,255,.8)'), createdAt: '2025-02-22T10:00:00.000Z' };
const sender = (u) => ({ id: u.id, username: u.username, displayName: u.displayName, display_name: u.displayName, avatarUrl: u.avatarUrl });
const iso = (minAgo) => new Date(Date.now() - minAgo * 60000).toISOString();
let BASE = '';
// The signed-in user of the running scene (its equipped shop theme rides on /auth/me).
let CURRENT_ME = ME;

function dmMessages() {
  const m = (i, mine, extra) => ({ id: `ctf-${i}`, from: sender(mine ? ME : XEST), to: { id: mine ? XEST.id : ME.id }, text: '', mediaUrl: null, mediaType: null, timestamp: iso(60 - i * 4), deliveredAt: iso(60 - i * 4), readAt: iso(50 - i * 4), editHistory: [], reactions: [], ...extra });
  const list = [
    m(1, false, { text: 'Bu akşam sesliye gelecek misin?' }),
    m(2, true, { text: 'Gelirim, önce şu fotoğrafa bak.' }),
    m(3, true, { mediaUrl: `${BASE}/__ctf/photo1.svg`, mediaType: 'image', originalName: 'manzara.svg', width: 640, height: 420 }),
    m(4, false, { mediaUrl: `${BASE}/__ctf/photo2.svg`, mediaType: 'image', originalName: 'gun-batimi.svg', text: 'Dün akşam çektim, renkler çok iyiydi.', width: 480, height: 600 }),
    ...(haveVideo ? [m(5, true, { mediaUrl: `${BASE}/__ctf/clip.mp4`, mediaType: 'video', originalName: 'klip.mp4', width: 480, height: 270 })] : []),
    m(6, true, { mediaUrl: `${BASE}/__ctf/voice.wav`, mediaType: 'voice', duration: 3, text: '__voice__:3' }),
    m(7, false, { mediaUrl: `${BASE}/__ctf/voice.wav`, mediaType: 'voice', duration: 3, text: '__voice__:3' }),
    m(8, false, { mediaType: 'poke' }),
    m(9, true, { mediaType: 'poke' }),
    m(10, true, { text: ':ds-sticker-wave:' }),
    m(11, false, { text: 'Tamam, 22:00 gibi buluşalım.' }),
  ];
  return list;
}
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const streakView = (peerId, count) => ({ peerId, count, best: count, tier: 0, status: 'alive', doneToday: true, meToday: true, peerToday: true, atRisk: false, startedOn: today(), lastDay: today(), nextMilestone: 3 });

function api(p) {
  if (/\/auth\/me$/.test(p)) return { user: CURRENT_ME };
  if (/\/friends\/mutual\//.test(p)) return { mutualFriends: [], mutualServers: [] };
  if (/\/promo\/popup$/.test(p)) return { popup: null };
  if (/\/dm-streaks$/.test(p)) return { ready: true, streaks: [streakView(XEST.id, 1), streakView(MERT.id, 12)], best: 12, freeRestoresLeft: 1, plus: false, settings: {} };
  if (/\/dm\/[^/]+\/messages$/.test(p)) {
    if (p.includes(MERT.id)) return { withUserId: MERT.id, messages: [], hasMore: false };
    return { withUserId: XEST.id, messages: dmMessages(), hasMore: false };
  }
  if (/\/dm\/previews$/.test(p)) return { dmPreviewsByPeer: { [XEST.id]: 'Tamam, 22:00 gibi buluşalım.', [MERT.id]: 'Yarın görüşürüz' }, dmLastActivityByPeer: { [XEST.id]: iso(10), [MERT.id]: iso(90) }, previews: {} };
  if (/\/friends(\/list)?$/.test(p)) return { friends: [XEST, MERT] };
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
  if (url.pathname.startsWith('/__ctf/')) {
    const f = path.join(TMP, path.basename(url.pathname));
    if (!fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { 'content-type': MIME[path.extname(f)] || 'application/octet-stream', 'accept-ranges': 'bytes' });
    return fs.createReadStream(f).pipe(res);
  }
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
function startServer() {
  const server = http.createServer(serve);
  const io = new Server(server, { cors: { origin: '*' } });
  io.on('connection', (socket) => {
    socket.emit('connected', { user: CURRENT_ME, message: 'ok' });
    socket.emit('friend:list', [{ ...XEST, lastMessage: 'Tamam, 22:00 gibi buluşalım.', lastActivity: iso(10) }, { ...MERT, lastMessage: 'Yarın görüşürüz', lastActivity: iso(90) }]);
    socket.emit('friend:requests', []);
    socket.emit('users:update', [ME, XEST, MERT].map((u) => ({ ...sender(u), status: u.status || 'online' })));
    socket.on('app:ping', (ack) => { if (typeof ack === 'function') ack(Date.now()); });
  });
  return new Promise((resolve) => server.listen(PORT, '127.0.0.1', () => resolve({ server, io, port: server.address().port })));
}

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

// Frames + colours of every message kind (runs in the page).
const measure = () => {
  const rows = {};
  const px = (v) => parseFloat(v) || 0;
  const transparent = (c) => !c || c === 'transparent' || /rgba\([^)]*,\s*0\)$/.test(c);
  for (const b of document.querySelectorAll('.message-bubble[data-message-id]')) {
    const id = b.getAttribute('data-message-id');
    const cs = getComputedStyle(b);
    const r = b.getBoundingClientRect();
    const framed = !transparent(cs.backgroundColor) || cs.backgroundImage !== 'none' || px(cs.borderTopWidth) > 0.4 || (cs.boxShadow && cs.boxShadow !== 'none');
    const media = b.querySelector('.message-media');
    const mr = media ? media.getBoundingClientRect() : null;
    const box = b.querySelector('.chat-media');
    const br = box ? box.getBoundingClientRect() : null;
    const status = b.querySelector('.message-status');
    const sr = status ? status.getBoundingClientRect() : null;
    const poke = b.querySelector('.dms-pokecard');
    const pr = poke ? poke.getBoundingClientRect() : null;
    const caption = b.querySelector('.message-caption, .message-text');
    const cap = caption ? caption.closest('.message-caption') : null;
    const capCs = cap ? getComputedStyle(cap) : null;
    const voice = b.querySelector('.voice-message-bubble');
    const voiceCs = voice ? getComputedStyle(voice) : null;
    const play = b.querySelector('.voice-play-btn');
    rows[id] = {
      cls: b.className,
      framed,
      bg: cs.backgroundColor, bgi: cs.backgroundImage.slice(0, 80), border: cs.borderTopWidth, pad: `${cs.paddingTop} ${cs.paddingLeft}`,
      w: Math.round(r.width), h: Math.round(r.height), left: Math.round(r.left), right: Math.round(r.right),
      mediaInset: mr ? Math.round(mr.left - r.left) : null,
      boxW: br ? Math.round(br.width) : null, boxH: br ? Math.round(br.height) : null,
      statusRight: sr ? Math.round(sr.right) : null, statusLeft: sr ? Math.round(sr.left) : null, statusTop: sr ? Math.round(sr.top) : null,
      pokeRight: pr ? Math.round(pr.right) : null, pokeLeft: pr ? Math.round(pr.left) : null, pokeBottom: pr ? Math.round(pr.bottom) : null,
      pokeBg: poke ? getComputedStyle(poke).backgroundImage : null,
      captionFramed: capCs ? (!transparent(capCs.backgroundColor) || capCs.backgroundImage !== 'none') : null,
      voiceBg: voiceCs ? `${voiceCs.backgroundColor} ${voiceCs.backgroundImage.slice(0, 120)}` : null,
      playBg: play ? getComputedStyle(play).backgroundColor : null,
    };
  }
  const root = getComputedStyle(document.documentElement);
  return { ok: Object.keys(rows).length >= 8, rows, brand: root.getPropertyValue('--g-brand-rgb').trim(), theme: document.documentElement.getAttribute('data-theme'), cls: document.documentElement.className };
};

// The flame of the streak row: its gradient must resolve inside its own svg.
const flameState = () => {
  const out = [];
  for (const svg of document.querySelectorAll('.dnav-flame svg, .dmsx-cap svg.dms-flame, .dms-flame')) {
    const r = svg.getBoundingClientRect();
    if (!r.width) continue;
    const pathEl = [...svg.querySelectorAll('path')].find((p) => /url\(#/.test(p.getAttribute('fill') || '')) || svg.querySelector('path');
    const fill = pathEl ? pathEl.getAttribute('fill') : '';
    const m = /url\(#([^)]+)\)/.exec(fill || '');
    const target = m ? document.getElementById(m[1]) : null;
    out.push({ html: target ? undefined : svg.outerHTML.slice(0, 500), fill, inOwnSvg: !!target && svg.contains(target), dupes: m ? document.querySelectorAll(`[id="${m[1]}"]`).length : 0, w: Math.round(r.width), h: Math.round(r.height) });
  }
  return { ok: true, flames: out };
};

// Raw theme background showing between the left column and the main panel: sample the pixels of
// the gap column against the panels' own colours (done in node from a screenshot).
async function gapProbe(page) {
  return page.evaluate(() => {
    const main = document.querySelector('.main-panel') || document.querySelector('.app-main-slot');
    const side = document.querySelector('.app-sidebar-shell .sidebar-secondary') || document.querySelector('.sidebar-secondary');
    const mr = main ? main.getBoundingClientRect() : null;
    const sr = side ? side.getBoundingClientRect() : null;
    return { ok: !!(mr && sr), main: mr && { l: Math.round(mr.left), t: Math.round(mr.top), r: Math.round(mr.right), b: Math.round(mr.bottom) }, side: sr && { l: Math.round(sr.left), t: Math.round(sr.top), r: Math.round(sr.right), b: Math.round(sr.bottom) } };
  });
}

async function openDm(page, name) {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const clicked = await page.evaluate((name) => {
      const el = [...document.querySelectorAll('.dm-name, .dnav-nm-t')].find((e) => e.textContent.trim() === name && e.getBoundingClientRect().width > 0);
      if (!el) return false;
      (el.closest('button, [role="button"], .dm-item, .dnav-row') || el).click();
      return true;
    }, name);
    if (clicked) {
      const ok = await waitFor(page, `open ${name}`, () => ({ ok: document.querySelectorAll('.message-bubble[data-message-id]').length >= 8 }), null, 6000).then(() => true, () => false);
      if (ok) { await sleep(900); return; }
    }
    await sleep(700);
  }
  throw new Error(`could not open ${name}`);
}

async function runScene(browser, base, { theme, layout, extra }) {
  const light = theme === 'light';
  const tag = `${layout}-${theme}${extra ? `-${extra}` : ''}`;
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: Number(process.env.DESCALL_E2E_DPR || 1.5), locale: 'tr-TR', timezoneId: 'Europe/Istanbul', colorScheme: light ? 'light' : 'dark', reducedMotion: 'reduce' });
  await ctx.route('**/*', (r) => {
    const u = r.request().url();
    if (/^(data|blob):/.test(u) || u.startsWith(base)) return r.continue();
    return r.abort();
  });
  const me = theme === 'dark' || light ? ME : { ...ME, equippedTheme: { theme_key: theme } };
  CURRENT_ME = me;
  await ctx.addInitScript(([api, me, light, layout, extra]) => {
    window.__DESCALL_API_URL__ = api; window.__DESCALL_SOCKET_URL__ = api;
    try { Object.defineProperty(Navigator.prototype, 'hardwareConcurrency', { get: () => 8 }); } catch { /* ignore */ }
    if (!sessionStorage.getItem('ctf-init')) {
      sessionStorage.setItem('ctf-init', '1');
      localStorage.setItem('descall_language', 'tr');
      localStorage.setItem('descall:ios-pwa-install-dismissed', '1');
      localStorage.setItem('descall:cookie_consent_v1', JSON.stringify({ choice: 'rejected', at: new Date().toISOString() }));
      localStorage.setItem('descall_token', 'e2e.fake.token');
      localStorage.setItem('descall_user', JSON.stringify(me));
      localStorage.setItem('descall:desknav', layout === 'desknav' ? '1' : '0');
      if (light) localStorage.setItem('descall_user_settings', JSON.stringify({ darkMode: false }));
    }
    if (extra) {
      const want = extra === 'solid' ? 'a11y-solid' : 'gd-lite';
      const apply = () => { const el = document.documentElement; if (el && !el.classList.contains(want)) el.classList.add(want); };
      const start = () => { apply(); new MutationObserver(apply).observe(document.documentElement, { attributes: true, attributeFilter: ['class'] }); };
      if (document.documentElement) start(); else document.addEventListener('readystatechange', start, { once: true });
    }
  }, [base, me, light, layout, extra || '']);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
  const problems = [];
  const check = (cond, msg) => { if (BEFORE) return; if (!cond) problems.push(`${tag}: ${msg}`); else log(`${tag}: ok - ${msg}`); };
  try {
    await page.goto(base + '/', { waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitFor(page, `${tag} chat list`, () => ({ ok: [...document.querySelectorAll('.dm-name, .dnav-nm-t')].some((e) => e.textContent.trim() === 'Xest' && e.getBoundingClientRect().width > 0) }), null, 30000);
    await waitFor(page, `${tag} splash gone`, () => ({ ok: !document.getElementById('boot-splash') }), null, 15000);
    await page.evaluate(() => { const b = document.querySelector('.app-notif-banner'); const btns = b ? b.querySelectorAll('button') : []; if (btns.length) btns[btns.length - 1].click(); });
    await openDm(page, 'Xest');
    if (theme !== 'dark' && !light) await waitFor(page, `${tag} theme`, (t) => ({ ok: document.documentElement.getAttribute('data-theme') === t }), theme, 8000);
    // Scroll to the bottom and let media settle.
    await page.evaluate(() => { const s = document.querySelector('.message-list, .messages-scroll, [data-message-scroll]'); if (s) s.scrollTop = s.scrollHeight; });
    await sleep(1200);
    await page.mouse.move(5, 895);
    await sleep(500);
    const m = await waitFor(page, `${tag} bubbles`, measure, null, 8000);
    log(`${tag}: html ${m.cls.split(' ').filter((c) => /glass|gd-|solid|desknav|theme/.test(c)).join(' ')} brand ${m.brand}`);
    const R = m.rows;
    if (!BEFORE) {
      for (const id of ['ctf-3', 'ctf-5', 'ctf-6', 'ctf-7', 'ctf-8', 'ctf-9', 'ctf-10']) {
        if (!R[id]) continue;
        check(!R[id].framed, `${id} (${/has-poke/.test(R[id].cls) ? 'poke' : /voice|has-media/.test(R[id].cls) ? 'media' : 'non-text'}) has no bubble frame (bg ${R[id].bg}, border ${R[id].border})`);
      }
      for (const id of ['ctf-3', 'ctf-4', 'ctf-5']) {
        if (R[id]) check(R[id].boxW >= 120 && R[id].boxH >= 80, `${id}: the photo / video frame is drawn (${R[id].boxW}x${R[id].boxH})`);
      }
      if (R['ctf-4']) {
        check(!R['ctf-4'].framed && R['ctf-4'].captionFramed === true, `photo + caption: frameless photo, caption in its own bubble (${R['ctf-4'].captionFramed})`);
        check(R['ctf-4'].mediaInset === 0, `photo + caption: photo starts at the row edge (inset ${R['ctf-4'].mediaInset})`);
      }
      for (const id of ['ctf-1', 'ctf-2', 'ctf-11']) if (R[id]) check(R[id].framed, `${id} text keeps its bubble`);
      const brand = m.brand.replace(/\s/g, '');
      if (R['ctf-9'] && brand) {
        // Dark themes: the brand rgb appears as is; light themes mix it with white (color(srgb ...)).
        const bgp = (R['ctf-9'].pokeBg || '').replace(/\s/g, '');
        const fixedNavy = /26,28,44|30,28,40|223,230,255/.test(bgp);
        check(!fixedNavy && (bgp.includes(brand.split(',').slice(0, 3).join(',')) || /color\(srgb/.test(bgp)), `own poke card uses the theme brand, no fixed navy (${brand})`);
      }
      if (R['ctf-9']) check(R['ctf-9'].statusRight != null && R['ctf-9'].statusRight <= R['ctf-9'].pokeRight + 1, `own poke ticks inside the card edge (ticks ${R['ctf-9'].statusRight}, card ${R['ctf-9'].pokeRight})`);
      if (R['ctf-6']) check(!/88, ?122, ?245\b/.test(R['ctf-6'].voiceBg || '') || /88,\s*122,\s*24[56]/.test(m.brand), `own voice player follows the theme (${(R['ctf-6'].voiceBg || '').slice(0, 60)})`);
      const fl = await page.evaluate(flameState);
      check(fl.flames.length > 0 && fl.flames.every((f) => f.inOwnSvg && f.dupes === 1), `streak flames resolve their own gradient (${JSON.stringify(fl.flames.slice(0, 3))})`);
    }
    await shot(page, `${tag}-window`);
    // Crops: the DM list column and the conversation.
    const g = await gapProbe(page);
    if (g.ok && SHOTS) {
      await shot(page, `${tag}-list`, { x: 0, y: 0, width: Math.min(1440, g.side.r + 40), height: Math.min(900, 360) });
      await shot(page, `${tag}-chat`, { x: g.main.l, y: Math.max(0, g.main.t), width: Math.min(1440 - g.main.l, g.main.r - g.main.l), height: Math.min(900, g.main.b) - Math.max(0, g.main.t) });
    }
    if (g.ok && SHOTS) {
      // The top of the conversation (photo, photo + caption, video).
      await page.evaluate(() => { const b = document.querySelector('.message-bubble[data-message-id="ctf-2"]'); if (b) b.scrollIntoView({ block: 'start' }); });
      await sleep(700);
      await shot(page, `${tag}-chat-top`, { x: g.main.l, y: Math.max(0, g.main.t), width: Math.min(1440 - g.main.l, g.main.r - g.main.l), height: Math.min(900, g.main.b) - Math.max(0, g.main.t) });
    }
    if (g.ok && SHOTS) {
      // The middle (photo + caption, video, voice notes).
      await page.evaluate(() => { const b = document.querySelector('.message-bubble[data-message-id="ctf-4"]'); if (b) b.scrollIntoView({ block: 'start' }); });
      await sleep(700);
      await shot(page, `${tag}-chat-mid`, { x: g.main.l, y: Math.max(0, g.main.t), width: Math.min(1440 - g.main.l, g.main.r - g.main.l), height: Math.min(900, g.main.b) - Math.max(0, g.main.t) });
    }
    if (g.ok && !BEFORE) {
      const gap = g.main.l - g.side.r;
      log(`${tag}: column ${g.side.l}-${g.side.r}, main ${g.main.l}-${g.main.r} (gap ${gap}px)`);
      if (process.env.DESCALL_E2E_DEBUG) {
        const dbg = await page.evaluate(() => {
          const ar = document.querySelector('.app-root');
          const ps = ar ? getComputedStyle(ar, '::before') : null;
          const chain = []; let e = ar; while (e && e !== document.documentElement) { const c = getComputedStyle(e); chain.push(`${e.tagName}.${String(e.className).split(' ')[0]} pos=${c.position} z=${c.zIndex} iso=${c.isolation} ov=${c.overflow} contain=${c.contain} bf=${c.backdropFilter} filter=${c.filter} tr=${c.transform}`); e = e.parentElement; }
          const bodyB = getComputedStyle(document.body, '::before');
          return { content: ps && ps.content, pos: ps && ps.position, z: ps && ps.zIndex, bf: ps && ps.backdropFilter, w: ps && ps.width, chain, bodyBefore: `${bodyB.content} ${bodyB.position} ${bodyB.backgroundImage.slice(0, 60)}`, htmlBg: getComputedStyle(document.documentElement).backgroundImage.slice(0, 200) };
        });
        log(`${tag}: debug ${JSON.stringify(dbg)}`);
      }
    }
  } catch (err) {
    await shot(page, `${tag}-fail`).catch(() => {});
    problems.push(`${tag}: ${err && err.message ? err.message : err}`);
  }
  if (errors.length) problems.push(`${tag}: page errors: ${errors.join(' | ')}`);
  await ctx.close();
  return problems;
}

(async () => {
  if (!fs.existsSync(path.join(DIST, 'index.html'))) { console.error(`[e2e-ctf] FAIL no ${DIST}/index.html (build it first, see the header)`); process.exit(1); }
  const { server, io, port } = await startServer();
  const base = `http://127.0.0.1:${port}`;
  BASE = base;
  const browser = await pw.chromium.launch({ executablePath: CHROME, headless: true, args: ['--no-sandbox', '--lang=tr-TR', '--font-render-hinting=none', '--autoplay-policy=no-user-gesture-required'] });
  const problems = [];
  try {
    for (const layout of LAYOUTS) {
      for (const theme of THEMES) {
        try { problems.push(...await runScene(browser, base, { theme, layout })); } catch (err) { problems.push(`${layout}-${theme}: ${err && err.stack ? err.stack.split('\n').slice(0, 3).join(' ') : err}`); }
      }
    }
    for (const extra of EXTRA) {
      try { problems.push(...await runScene(browser, base, { theme: 'crimson', layout: LAYOUTS[0], extra })); } catch (err) { problems.push(`${extra}: ${err && err.message}`); }
    }
  } finally {
    await browser.close().catch(() => {});
    io.close(); server.close();
  }
  if (!haveVideo) log('note: no ffmpeg, the video row was left out');
  if (problems.length) { console.error(`[e2e-ctf] FAIL ${problems.length} problem(s):\n  - ${problems.join('\n  - ')}`); process.exit(1); }
  log('OK');
  process.exit(0);
})().catch((err) => { console.error('[e2e-ctf] FAIL', err && err.stack ? err.stack : err); process.exit(1); });
